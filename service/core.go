package service

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"sync"
	"sync/atomic"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
)

type Core struct {
	Store      *model.Store
	Mu         sync.Mutex
	cancel     context.CancelFunc
	done       chan struct{}
	clientOnce sync.Once
	httpClient *http.Client
	transport  atomic.Pointer[http.Transport]
}

func (c *Core) client() *http.Client {
	c.clientOnce.Do(func() {
		tr := &http.Transport{
			Proxy:               nil,
			MaxIdleConns:        4,
			MaxIdleConnsPerHost: 4,
			IdleConnTimeout:     30 * time.Second,
		}
		c.transport.Store(tr)
		c.httpClient = &http.Client{Timeout: 10 * time.Second, Transport: tr}
	})
	return c.httpClient
}

func (c *Core) closeIdleConnections() {
	if tr := c.transport.Load(); tr != nil {
		tr.CloseIdleConnections()
	}
}

func (c *Core) Request(ctx context.Context, path, method string, body any, result any) error {
	cfg, err := c.Store.Config()
	if err != nil {
		return err
	}
	var data io.Reader
	if body != nil {
		b, _ := json.Marshal(body)
		data = bytes.NewReader(b)
	}
	req, err := http.NewRequestWithContext(ctx, method, fmt.Sprintf("http://127.0.0.1:%d%s", cfg.ControllerPort, path), data)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+cfg.ControllerSecret)
	req.Header.Set("Content-Type", "application/json")
	resp, err := c.client().Do(req)
	if err != nil {
		return err
	}
	defer func() {
		_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, 64*1024))
		resp.Body.Close()
	}()
	if resp.StatusCode >= 400 {
		return fmt.Errorf("proxy controller returned HTTP %d", resp.StatusCode)
	}
	if result != nil {
		return json.NewDecoder(resp.Body).Decode(result)
	}
	return nil
}

// closeGroupConnections terminates active tunnels belonging to group that are still
// pinned to a previous node so long-lived HTTP/2/gRPC clients reconnect on the new exit.
func (c *Core) closeGroupConnections(group, keepNode string) {
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var snapshot struct {
		Connections []struct {
			ID     string   `json:"id"`
			Chains []string `json:"chains"`
		} `json:"connections"`
	}
	if err := c.Request(ctx, "/connections", "GET", nil, &snapshot); err != nil {
		return
	}
	for _, conn := range snapshot.Connections {
		if conn.ID == "" || !slices.Contains(conn.Chains, group) {
			continue
		}
		if keepNode != "" && slices.Contains(conn.Chains, keepNode) {
			continue
		}
		_ = c.Request(ctx, "/connections/"+url.PathEscape(conn.ID), "DELETE", nil, nil)
	}
}
func (c *Core) Ready() bool {
	ctx, cancel := context.WithTimeout(context.Background(), 500*time.Millisecond)
	defer cancel()
	var result map[string]any
	return c.Request(ctx, "/version", "GET", nil, &result) == nil
}
func (c *Core) Config(nodes []model.Node, cfg common.Config, selected string, port int, controller bool) ([]byte, error) {
	var slots []model.Slot
	if controller {
		var err error
		slots, err = c.Store.Slots()
		if err != nil {
			return nil, err
		}
	}
	return c.ConfigWithSlots(nodes, cfg, selected, port, controller, slots)
}
func (c *Core) ConfigWithSlots(nodes []model.Node, cfg common.Config, selected string, port int, controller bool, slots []model.Slot) ([]byte, error) {
	keys := []string{}
	proxies := []map[string]any{}
	for _, node := range nodes {
		var raw map[string]any
		if err := json.Unmarshal([]byte(node.Raw), &raw); err != nil {
			return nil, err
		}
		raw["name"] = node.Key
		if dialer, ok := raw["dialer-proxy"].(string); ok && dialer != "" {
			raw["dialer-proxy"] = node.Subscription + " / " + dialer
		}
		proxies = append(proxies, raw)
		if node.Key == selected {
			keys = append([]string{node.Key}, keys...)
		} else {
			keys = append(keys, node.Key)
		}
	}
	if len(keys) == 0 {
		return nil, fmt.Errorf("no nodes imported")
	}
	config := map[string]any{"mixed-port": port, "bind-address": cfg.ProxyBind, "allow-lan": cfg.ProxyBind != "127.0.0.1", "mode": "rule", "log-level": "info", "proxies": proxies, "profile": map[string]any{"store-selected": true}, "proxy-groups": []any{map[string]any{"name": "AGY", "type": "select", "proxies": keys}}, "rules": []string{"MATCH,AGY"}}
	if controller {
		groups := config["proxy-groups"].([]any)
		listeners := []any{}
		for _, slot := range slots {
			if slot.Port == cfg.Port || slot.Port == cfg.ControllerPort {
				return nil, fmt.Errorf("slot port conflicts with proxy/controller port")
			}
			choices := []string{slotNode(slot, nodes)}
			for _, key := range keys {
				if key != choices[0] {
					choices = append(choices, key)
				}
			}
			if choices[0] != "REJECT" {
				choices = append(choices, "REJECT")
			}
			groups = append(groups, map[string]any{"name": slotGroup(slot.Name), "type": "select", "proxies": choices})
			listeners = append(listeners, map[string]any{"name": slot.Name, "type": "mixed", "listen": "127.0.0.1", "port": slot.Port, "proxy": slotGroup(slot.Name)})
		}
		config["proxy-groups"] = groups
		config["listeners"] = listeners
		config["external-controller"] = fmt.Sprintf("127.0.0.1:%d", cfg.ControllerPort)
		config["secret"] = cfg.ControllerSecret
	} else {
		config["log-level"] = "silent"
	}
	return yaml.Marshal(config)
}
func (c *Core) Validate(data []byte) error {
	cfg, err := c.Store.Config()
	if err != nil {
		return err
	}
	core, err := cfg.Executable("core")
	if err != nil {
		return err
	}
	dir, err := os.MkdirTemp(c.Store.Dir, "validate-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(dir)
	file := filepath.Join(dir, "config.yaml")
	if err = common.PrivateWrite(file, data); err != nil {
		return err
	}
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Second)
	defer cancel()
	cmd := exec.CommandContext(ctx, core, "-t", "-d", dir, "-f", file)
	if err = cmd.Run(); err != nil {
		return fmt.Errorf("Mihomo rejected the configuration; existing nodes were preserved")
	}
	return nil
}
func (c *Core) Save() error {
	nodes, err := c.Store.Nodes()
	if err != nil {
		return err
	}
	cfg, err := c.Store.Config()
	if err != nil {
		return err
	}
	selected := c.Store.Selected()
	if selected == "" && len(nodes) > 0 {
		selected = nodes[0].Key
		if err = c.Store.Select(selected); err != nil {
			return err
		}
	}
	data, err := c.Config(nodes, cfg, selected, cfg.Port, true)
	if err != nil {
		return err
	}
	if err = c.Validate(data); err != nil {
		return err
	}
	return common.PrivateWrite(filepath.Join(c.Store.Dir, "config.yaml"), data)
}
func (c *Core) Start() error {
	c.Mu.Lock()
	defer c.Mu.Unlock()
	if c.Ready() {
		return c.restoreSelection()
	}
	if c.cancel != nil {
		return fmt.Errorf("proxy is already starting")
	}
	cfg, err := c.Store.Config()
	if err != nil {
		return err
	}
	core, err := cfg.Executable("core")
	if err != nil {
		return err
	}
	if _, err = os.Stat(filepath.Join(c.Store.Dir, "config.yaml")); err != nil {
		return fmt.Errorf("import nodes before starting the proxy")
	}
	for _, port := range []int{cfg.Port, cfg.ControllerPort} {
		listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
		if err != nil {
			return fmt.Errorf("port %d is occupied by another process", port)
		}
		listener.Close()
	}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	c.cancel = cancel
	c.done = done
	go func() {
		defer close(done)
		for ctx.Err() == nil {
			log, err := os.OpenFile(filepath.Join(c.Store.Dir, "core.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
			if err != nil {
				return
			}
			cmd := exec.CommandContext(ctx, core, "-d", c.Store.Dir, "-f", filepath.Join(c.Store.Dir, "config.yaml"))
			cmd.Stdout = log
			cmd.Stderr = log
			_ = cmd.Run()
			log.Close()
			select {
			case <-ctx.Done():
				return
			case <-time.After(3 * time.Second):
			}
		}
	}()
	for range 100 {
		if c.Ready() {
			return c.restoreSelection()
		}
		time.Sleep(100 * time.Millisecond)
	}
	cancel()
	<-done
	c.cancel = nil
	return fmt.Errorf("proxy startup failed; inspect core.log")
}
func (c *Core) Stop() error {
	c.Mu.Lock()
	defer c.Mu.Unlock()
	defer c.closeIdleConnections()
	if c.cancel == nil {
		if c.Ready() {
			return fmt.Errorf("proxy is owned by a different process; stop its service first")
		}
		return nil
	}
	c.cancel()
	<-c.done
	c.cancel = nil
	return nil
}
func (c *Core) Switch(key string) error {
	var node model.Node
	if err := c.Store.DB.First(&node, "id = ? OR key = ?", key, key).Error; err != nil {
		return fmt.Errorf("node not found")
	}
	if !c.Ready() {
		if err := c.Start(); err != nil {
			return err
		}
	}
	previous := c.Store.Selected()
	if err := c.Request(context.Background(), "/proxies/AGY", "PUT", map[string]any{"name": node.Key}, nil); err != nil {
		return err
	}
	if err := c.Store.Select(node.Key); err != nil {
		return err
	}
	if err := c.Save(); err != nil {
		_ = c.Store.Select(previous)
		_ = c.Request(context.Background(), "/proxies/AGY", "PUT", map[string]any{"name": previous}, nil)
		c.closeGroupConnections("AGY", previous)
		return err
	}
	c.closeGroupConnections("AGY", node.Key)
	return nil
}
func (c *Core) Delay(ctx context.Context, node model.Node) (int, error) {
	cfg, err := c.Store.Config()
	if err != nil {
		return 0, err
	}
	query := url.Values{"timeout": []string{"5000"}, "url": []string{cfg.ProbeURL}}
	var result struct {
		Delay int `json:"delay"`
	}
	err = c.Request(ctx, "/proxies/"+url.PathEscape(node.Key)+"/delay?"+query.Encode(), "GET", nil, &result)
	return result.Delay, err
}

func (c *Core) restoreSelection() error {
	selected := c.Store.Selected()
	if selected == "" {
		return nil
	}
	if err := c.Request(context.Background(), "/proxies/AGY", "PUT", map[string]any{"name": selected}, nil); err != nil {
		return err
	}
	c.closeGroupConnections("AGY", selected)
	return c.restoreSlots()
}

package service

import (
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
	"gorm.io/gorm"
)

type ImportInput struct {
	Name           string `json:"name"`
	URL            string `json:"url"`
	Content        string `json:"content"`
	ExcludePattern string `json:"exclude_pattern"`
}
type Importer struct {
	Store *model.Store
	Core  *Core
}

func fetch(ctx context.Context, address string) (string, error) {
	u, err := url.Parse(address)
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") {
		return "", fmt.Errorf("subscription URL must use HTTP or HTTPS")
	}
	req, err := http.NewRequestWithContext(ctx, "GET", address, nil)
	if err != nil {
		return "", fmt.Errorf("invalid subscription URL")
	}
	req.Header.Set("User-Agent", "clash.meta/agy-proxy-manager")
	client := &http.Client{Timeout: 25 * time.Second, Transport: &http.Transport{Proxy: nil}}
	response, err := client.Do(req)
	if err != nil {
		return "", fmt.Errorf("subscription download failed; check its URL and network")
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return "", fmt.Errorf("subscription download returned HTTP %d", response.StatusCode)
	}
	data, err := io.ReadAll(io.LimitReader(response.Body, 8*1024*1024+1))
	if err != nil {
		return "", fmt.Errorf("subscription download failed")
	}
	if len(data) > 8*1024*1024 {
		return "", fmt.Errorf("subscription exceeds 8 MiB")
	}
	return string(data), nil
}
func decodeBase64(value string) ([]byte, error) {
	for _, enc := range []*base64.Encoding{base64.RawURLEncoding, base64.RawStdEncoding, base64.URLEncoding, base64.StdEncoding} {
		if result, err := enc.DecodeString(value); err == nil {
			return result, nil
		}
	}
	return nil, fmt.Errorf("invalid base64 node data")
}
func Decode(ctx context.Context, text string, origin string, depth int) ([]map[string]any, error) {
	if depth > 5 {
		return nil, fmt.Errorf("nested subscriptions exceed the import limit")
	}
	text = strings.TrimSpace(strings.TrimPrefix(text, "\ufeff"))
	if regexp.MustCompile(`^(ss|vmess|vless|trojan|hysteria2|hy2)://`).MatchString(text) {
		result := []map[string]any{}
		for _, line := range strings.Split(text, "\n") {
			if strings.TrimSpace(line) == "" {
				continue
			}
			node, err := DecodeURI(strings.TrimSpace(line))
			if err != nil {
				return nil, err
			}
			result = append(result, node)
		}
		return result, nil
	}
	var document struct {
		Proxies   []map[string]any `yaml:"proxies"`
		Providers map[string]struct {
			Type    string           `yaml:"type"`
			URL     string           `yaml:"url"`
			Path    string           `yaml:"path"`
			Payload []map[string]any `yaml:"payload"`
		} `yaml:"proxy-providers"`
	}
	if yaml.Unmarshal([]byte(text), &document) == nil && (len(document.Proxies) > 0 || len(document.Providers) > 0) {
		nodes := document.Proxies
		for _, provider := range document.Providers {
			var content string
			var err error
			switch provider.Type {
			case "http":
				content, err = fetch(ctx, provider.URL)
			case "file":
				if origin == "" {
					return nil, fmt.Errorf("file providers require a local configuration file")
				}
				data, e := os.ReadFile(filepath.Join(filepath.Dir(origin), provider.Path))
				content, err = string(data), e
			case "inline":
				nodes = append(nodes, provider.Payload...)
				continue
			default:
				return nil, fmt.Errorf("unsupported proxy provider")
			}
			if err != nil {
				return nil, err
			}
			more, err := Decode(ctx, content, origin, depth+1)
			if err != nil {
				return nil, err
			}
			nodes = append(nodes, more...)
		}
		return validateNodes(nodes)
	}
	var list []map[string]any
	if yaml.Unmarshal([]byte(text), &list) == nil && len(list) > 0 {
		return validateNodes(list)
	}
	decoded, err := decodeBase64(strings.Join(strings.Fields(text), ""))
	if err != nil {
		return nil, fmt.Errorf("unsupported import format; use Clash YAML or a supported node URI")
	}
	return Decode(ctx, string(decoded), origin, depth+1)
}
func validateNodes(nodes []map[string]any) ([]map[string]any, error) {
	for _, node := range nodes {
		if name, ok := node["name"].(string); !ok || name == "" {
			return nil, fmt.Errorf("node name is missing")
		}
		if kind, ok := node["type"].(string); !ok || kind == "" {
			return nil, fmt.Errorf("node type is missing")
		}
	}
	return nodes, nil
}
func DecodeURI(line string) (map[string]any, error) {
	if strings.HasPrefix(line, "vmess://") {
		raw, err := decodeBase64(strings.TrimPrefix(line, "vmess://"))
		if err != nil {
			return nil, err
		}
		var d map[string]any
		if err = json.Unmarshal(raw, &d); err != nil {
			return nil, fmt.Errorf("invalid VMess URI")
		}
		get := func(k string) string {
			if d[k] == nil {
				return ""
			}
			return fmt.Sprint(d[k])
		}
		port, err := strconv.Atoi(get("port"))
		if err != nil {
			return nil, fmt.Errorf("invalid VMess port")
		}
		aid, _ := strconv.Atoi(get("aid"))
		name := get("ps")
		if name == "" {
			name = get("add")
		}
		node := map[string]any{"name": name, "type": "vmess", "server": get("add"), "port": port, "uuid": get("id"), "alterId": aid, "cipher": "auto", "udp": true}
		if get("scy") != "" {
			node["cipher"] = get("scy")
		}
		host := get("host")
		if host == "" {
			host = get("add")
		}
		if get("tls") == "tls" {
			node["tls"] = true
			sni := get("sni")
			if sni == "" {
				sni = host
			}
			node["servername"] = sni
		}
		switch get("net") {
		case "ws":
			node["network"] = "ws"
			node["ws-opts"] = map[string]any{"path": get("path"), "headers": map[string]any{"Host": host}}
		case "grpc":
			node["network"] = "grpc"
			node["grpc-opts"] = map[string]any{"grpc-service-name": get("path")}
		case "", "tcp":
		default:
			return nil, fmt.Errorf("unsupported VMess transport; use native YAML")
		}
		return node, nil
	}
	if strings.HasPrefix(line, "ss://") {
		rest := strings.TrimPrefix(line, "ss://")
		authority := strings.Split(strings.Split(rest, "#")[0], "?")[0]
		if !strings.Contains(authority, "@") {
			decoded, err := decodeBase64(authority)
			if err != nil {
				return nil, err
			}
			line = strings.Replace(line, authority, string(decoded), 1)
		} else {
			auth := strings.Split(authority, "@")[0]
			if !strings.Contains(auth, ":") {
				decoded, err := decodeBase64(auth)
				if err != nil {
					return nil, err
				}
				line = strings.Replace(line, auth, string(decoded), 1)
			}
		}
	}
	u, err := url.Parse(line)
	if err != nil || u.User == nil || u.Hostname() == "" {
		return nil, fmt.Errorf("invalid node URI")
	}
	port, err := strconv.Atoi(u.Port())
	if err != nil || port < 1 || port > 65535 {
		return nil, fmt.Errorf("invalid node port")
	}
	name := u.Fragment
	if name == "" {
		name = u.Hostname()
	}
	query := u.Query()
	node := map[string]any{"name": name, "server": u.Hostname(), "port": port, "udp": true}
	password, _ := u.User.Password()
	switch u.Scheme {
	case "ss":
		node["type"] = "ss"
		node["cipher"] = u.User.Username()
		node["password"] = password
		if query.Get("plugin") != "" {
			return nil, fmt.Errorf("SS plugins require native YAML")
		}
		return node, nil
	case "hy2", "hysteria2":
		node["type"] = "hysteria2"
		auth := u.User.Username()
		if password != "" {
			auth += ":" + password
		}
		node["password"] = auth
		node["sni"] = query.Get("sni")
		if query.Get("insecure") == "1" {
			node["skip-cert-verify"] = true
		}
		if query.Get("obfs") != "" {
			node["obfs"] = query.Get("obfs")
			node["obfs-password"] = query.Get("obfs-password")
		}
		return node, nil
	case "vless":
		node["type"] = "vless"
		node["uuid"] = u.User.Username()
	case "trojan":
		node["type"] = "trojan"
		node["password"] = u.User.Username()
	default:
		return nil, fmt.Errorf("unsupported node URI; use native YAML")
	}
	security := query.Get("security")
	if security == "" && u.Scheme == "trojan" {
		security = "tls"
	}
	if security != "" && security != "none" {
		node["tls"] = true
		sni := query.Get("sni")
		if sni == "" {
			sni = u.Hostname()
		}
		key := "servername"
		if u.Scheme == "trojan" {
			key = "sni"
		}
		node[key] = sni
		if query.Get("fp") != "" {
			node["client-fingerprint"] = query.Get("fp")
		}
		if security == "reality" {
			node["reality-opts"] = map[string]any{"public-key": query.Get("pbk"), "short-id": query.Get("sid")}
		} else if security != "tls" {
			return nil, fmt.Errorf("unsupported URI security")
		}
	}
	if query.Get("allowInsecure") == "1" {
		node["skip-cert-verify"] = true
	}
	if query.Get("flow") != "" {
		node["flow"] = query.Get("flow")
	}
	if query.Get("alpn") != "" {
		node["alpn"] = strings.Split(query.Get("alpn"), ",")
	}
	switch query.Get("type") {
	case "", "tcp":
	case "ws":
		node["network"] = "ws"
		path := query.Get("path")
		if path == "" {
			path = "/"
		}
		host := query.Get("host")
		if host == "" {
			host = u.Hostname()
		}
		node["ws-opts"] = map[string]any{"path": path, "headers": map[string]any{"Host": host}}
	case "grpc":
		node["network"] = "grpc"
		node["grpc-opts"] = map[string]any{"grpc-service-name": query.Get("serviceName")}
	default:
		return nil, fmt.Errorf("unsupported URI transport; use native YAML")
	}
	return node, nil
}
func (i *Importer) Apply(ctx context.Context, input ImportInput) error {
	if strings.TrimSpace(input.Name) == "" || strings.ContainsAny(input.Name, "\r\n") {
		return fmt.Errorf("source name is required")
	}
	text := input.Content
	var err error
	if input.URL != "" {
		text, err = fetch(ctx, input.URL)
		if err != nil {
			return err
		}
	}
	raw, err := Decode(ctx, text, "", 0)
	if err != nil {
		return err
	}
	return i.Replace(ctx, input, raw)
}
func (i *Importer) Replace(ctx context.Context, input ImportInput, raw []map[string]any) error {
	var filter *regexp.Regexp
	var err error
	if input.ExcludePattern != "" {
		filter, err = regexp.Compile(input.ExcludePattern)
		if err != nil {
			return fmt.Errorf("invalid exclusion pattern")
		}
	}
	all, err := i.Store.Nodes()
	if err != nil {
		return err
	}
	old := map[string]model.Node{}
	prospective := []model.Node{}
	for _, node := range all {
		if node.Subscription == input.Name {
			old[node.Key] = node
		} else {
			prospective = append(prospective, node)
		}
	}
	imported := []model.Node{}
	seen := map[string]bool{}
	for _, entry := range raw {
		name, ok := entry["name"].(string)
		if !ok || name == "" {
			return fmt.Errorf("node name is missing")
		}
		if filter != nil && filter.MatchString(name) {
			continue
		}
		key := input.Name + " / " + name
		if seen[key] {
			return fmt.Errorf("duplicate node name")
		}
		seen[key] = true
		sum := sha256.Sum256([]byte(key))
		node := model.Node{ID: hex.EncodeToString(sum[:4]), Key: key, Name: name, Subscription: input.Name, Raw: common.JSON(entry), Status: "untested"}
		if previous, ok := old[key]; ok && previous.Raw == node.Raw {
			node = previous
		}
		imported = append(imported, node)
		prospective = append(prospective, node)
	}
	if len(imported) == 0 {
		return fmt.Errorf("no nodes remain after filtering")
	}
	cfg, err := i.Store.Config()
	if err != nil {
		return err
	}
	selected := i.Store.Selected()
	exists := false
	for _, node := range prospective {
		exists = exists || node.Key == selected
	}
	if !exists {
		selected = prospective[0].Key
	}
	data, err := i.Core.Config(prospective, cfg, selected, cfg.Port, true)
	if err != nil {
		return err
	}
	if err = i.Core.Validate(data); err != nil {
		return err
	}
	configFile := filepath.Join(i.Store.Dir, "config.yaml")
	previous, _ := os.ReadFile(configFile)
	var oldSource model.Source
	_ = i.Store.DB.First(&oldSource, "name = ?", input.Name).Error
	wasRunning := i.Core.Ready()
	err = i.Store.DB.Transaction(func(tx *gorm.DB) error {
		source := model.Source{ID: oldSource.ID, Name: input.Name, URL: input.URL, ExcludePattern: input.ExcludePattern, UpdatedAt: time.Now().UTC()}
		if err := tx.Save(&source).Error; err != nil {
			return err
		}
		if err := tx.Where("source_id = ?", source.ID).Delete(&model.Node{}).Error; err != nil {
			return err
		}
		for k := range imported {
			imported[k].SourceID = source.ID
		}
		if err := tx.Create(&imported).Error; err != nil {
			return err
		}
		if err := tx.Save(&model.Setting{Key: "selected", Value: selected}).Error; err != nil {
			return err
		}
		return common.PrivateWrite(configFile, data)
	})
	if err != nil {
		if previous != nil {
			_ = common.PrivateWrite(configFile, previous)
		}
		return err
	}
	if wasRunning {
		if err = i.Core.Stop(); err == nil {
			err = i.Core.Start()
		}
		if err != nil {
			_ = i.Store.DB.Transaction(func(tx *gorm.DB) error {
				var source model.Source
				_ = tx.First(&source, "name = ?", input.Name).Error
				tx.Where("source_id = ?", source.ID).Delete(&model.Node{})
				tx.Delete(&source)
				if oldSource.ID != 0 {
					tx.Create(&oldSource)
					for _, node := range old {
						copy := node
						tx.Create(&copy)
					}
				}
				return tx.Save(&model.Setting{Key: "selected", Value: i.selectedBefore(all)}).Error
			})
			if previous != nil {
				_ = common.PrivateWrite(configFile, previous)
			}
			_ = i.Core.Start()
			return fmt.Errorf("import rolled back because proxy restart failed")
		}
	}
	return nil
}
func (i *Importer) selectedBefore(nodes []model.Node) string {
	for _, n := range nodes {
		if n.Selected {
			return n.Key
		}
	}
	return ""
}
func (i *Importer) Update(ctx context.Context, id uint) error {
	var source model.Source
	if err := i.Store.DB.First(&source, id).Error; err != nil {
		return fmt.Errorf("source not found")
	}
	if source.URL == "" {
		return fmt.Errorf("local sources must be imported again")
	}
	return i.Apply(ctx, ImportInput{Name: source.Name, URL: source.URL, ExcludePattern: source.ExcludePattern})
}

// Remove deletes a source and regenerates routing, stopping the proxy when empty.
func (i *Importer) Remove(id uint) error {
	var source model.Source
	if err := i.Store.DB.First(&source, id).Error; err != nil {
		return fmt.Errorf("source not found")
	}
	all, err := i.Store.Nodes()
	if err != nil {
		return err
	}
	remaining := []model.Node{}
	removed := []model.Node{}
	for _, n := range all {
		if n.SourceID == id {
			removed = append(removed, n)
		} else {
			remaining = append(remaining, n)
		}
	}
	return i.remove(remaining, removed, &source)
}

// RemoveNodes validates the entire selection before removing any nodes.
func (i *Importer) RemoveNodes(ids []string) error {
	if len(ids) == 0 {
		return fmt.Errorf("select at least one node to delete")
	}
	wanted := make(map[string]bool, len(ids))
	for _, id := range ids {
		wanted[id] = true
	}
	all, err := i.Store.Nodes()
	if err != nil {
		return err
	}
	remaining := []model.Node{}
	removed := []model.Node{}
	for _, node := range all {
		if wanted[node.ID] {
			removed = append(removed, node)
			delete(wanted, node.ID)
		} else {
			remaining = append(remaining, node)
		}
	}
	if len(wanted) > 0 {
		return fmt.Errorf("one or more node IDs do not exist")
	}
	return i.remove(remaining, removed, nil)
}

func (i *Importer) remove(remaining, removed []model.Node, source *model.Source) error {
	removedKeys := make(map[string]bool, len(removed))
	ids := make([]string, 0, len(removed))
	for _, node := range removed {
		removedKeys[node.Key] = true
		ids = append(ids, node.ID)
	}
	for _, node := range remaining {
		var raw map[string]any
		if err := json.Unmarshal([]byte(node.Raw), &raw); err != nil {
			return err
		}
		if dialer, ok := raw["dialer-proxy"].(string); ok && removedKeys[node.Subscription+" / "+dialer] {
			return fmt.Errorf("node %q depends on a node selected for deletion; delete dependent nodes together", node.Name)
		}
	}
	previousSelected := i.Store.Selected()
	selected := ""
	exists := false
	for _, n := range remaining {
		exists = exists || n.Key == previousSelected
	}
	if exists {
		selected = previousSelected
	} else if len(remaining) > 0 {
		selected = remaining[0].Key
	}
	var data []byte
	if len(remaining) > 0 {
		cfg, err := i.Store.Config()
		if err != nil {
			return err
		}
		data, err = i.Core.Config(remaining, cfg, selected, cfg.Port, true)
		if err != nil {
			return err
		}
		if err = i.Core.Validate(data); err != nil {
			return err
		}
	}
	file := filepath.Join(i.Store.Dir, "config.yaml")
	previous, err := os.ReadFile(file)
	if err != nil && !errors.Is(err, os.ErrNotExist) {
		return err
	}
	writeConfig := func(content []byte) error {
		if content != nil {
			return common.PrivateWrite(file, content)
		}
		err := os.Remove(file)
		if errors.Is(err, os.ErrNotExist) {
			return nil
		}
		return err
	}
	i.Core.Mu.Lock()
	wasManaged := i.Core.cancel != nil
	i.Core.Mu.Unlock()
	wasRunning := wasManaged || i.Core.Ready()
	if err = i.Core.Stop(); err != nil {
		return err
	}
	err = i.Store.DB.Transaction(func(tx *gorm.DB) error {
		if len(ids) > 0 {
			if err := tx.Where("id IN ?", ids).Delete(&model.Node{}).Error; err != nil {
				return err
			}
		}
		if source != nil {
			if err := tx.Delete(source).Error; err != nil {
				return err
			}
		}
		if err := tx.Save(&model.Setting{Key: "selected", Value: selected}).Error; err != nil {
			return err
		}
		return writeConfig(data)
	})
	if err != nil {
		restoreErr := writeConfig(previous)
		var restartErr error
		if wasRunning {
			restartErr = i.Core.Start()
		}
		return errors.Join(err, restoreErr, restartErr)
	}
	if wasRunning && len(remaining) > 0 {
		if err = i.Core.Start(); err != nil {
			stopErr := i.Core.Stop()
			rollbackErr := i.Store.DB.Transaction(func(tx *gorm.DB) error {
				if source != nil {
					if err := tx.Create(source).Error; err != nil {
						return err
					}
				}
				if len(removed) > 0 {
					if err := tx.Create(&removed).Error; err != nil {
						return err
					}
				}
				return tx.Save(&model.Setting{Key: "selected", Value: previousSelected}).Error
			})
			restoreErr := writeConfig(previous)
			restartErr := i.Core.Start()
			return errors.Join(fmt.Errorf("deletion failed because proxy restart failed: %w", err), stopErr, rollbackErr, restoreErr, restartErr)
		}
	}
	return nil
}

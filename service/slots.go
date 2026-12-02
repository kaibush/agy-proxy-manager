package service

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/url"
	"os"
	"path/filepath"
	"regexp"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
)

func slotGroup(name string) string { return "AGY-SLOT-" + name }

// Unassigned or removed nodes fail closed instead of silently using another account's exit.
func slotNode(slot model.Slot, nodes []model.Node) string {
	for _, n := range nodes {
		if n.Key == slot.Node {
			return n.Key
		}
	}
	return "REJECT"
}
func (c *Core) restoreSlots() error {
	slots, err := c.Store.Slots()
	if err != nil {
		return err
	}
	nodes, err := c.Store.Nodes()
	if err != nil {
		return err
	}
	for _, slot := range slots {
		if err = c.selectSlot(slot.Name, slotNode(slot, nodes)); err != nil {
			return err
		}
	}
	return nil
}
func (c *Core) selectSlot(name, node string) error {
	group := slotGroup(name)
	if err := c.Request(context.Background(), "/proxies/"+url.PathEscape(group), "PUT", map[string]string{"name": node}, nil); err != nil {
		return err
	}
	c.closeGroupConnections(group, node)
	return nil
}

// SetSlots uses controller selection for node-only changes; listener edits reload configuration.
func (e *Engine) SetSlots(next []model.Slot) error {
	return e.Mutate(func() error { return e.setSlots(next) })
}
func (e *Engine) setSlots(next []model.Slot) error {
	old, err := e.Store.Slots()
	if err != nil {
		return err
	}
	cfg, err := e.Store.Config()
	if err != nil {
		return err
	}
	nodes, err := e.Store.Nodes()
	if err != nil {
		return err
	}
	names, ports := map[string]bool{}, map[int]bool{cfg.Port: true, cfg.ControllerPort: true}
	previous := map[string]model.Slot{}
	for _, s := range old {
		previous[s.Name] = s
	}
	// A running or boot-enabled daemon still uses its unit's original HOME and port.
	for _, s := range old {
		unchanged := false
		for _, n := range next {
			if n.Name == s.Name && n.Port == s.Port {
				unchanged = true
				break
			}
		}
		if unchanged {
			continue
		}
		_, home, err := e.Remote.profile(s.Name)
		if err != nil {
			continue
		}
		if _, err := e.Remote.unit(home, s.Name); os.IsNotExist(err) {
			continue
		}
		state := e.Remote.Status(context.Background(), s.Name, home)
		if state.State != "stopped" || state.Enabled {
			return fmt.Errorf("请先停止 %s 的远程服务，再删除账号或修改名称、端口", s.Name)
		}
	}
	structural := len(old) != len(next)
	for _, s := range next {
		if !regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,31}$`).MatchString(s.Name) || names[s.Name] {
			return fmt.Errorf("slot names must be unique, 1–32 letters/digits/_/- starting with a letter")
		}
		if s.Port < 1 || s.Port > 65535 || ports[s.Port] {
			return fmt.Errorf("slot ports must be unique and distinct from proxy/controller ports")
		}
		if s.Node != "" && slotNode(s, nodes) == "REJECT" {
			return fmt.Errorf("slot %s: node no longer exists", s.Name)
		}
		names[s.Name], ports[s.Port] = true, true
		if p, ok := previous[s.Name]; !ok || p.Port != s.Port {
			structural = true
			// A port already owned by another slot is reusable during reload.
			owned := false
			for _, o := range old {
				owned = owned || o.Port == s.Port
			}
			if !owned {
				l, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", s.Port))
				if err != nil {
					return fmt.Errorf("port %d is occupied", s.Port)
				}
				l.Close()
			}
		}
	}
	file := filepath.Join(e.Store.Dir, "config.yaml")
	backup, readErr := os.ReadFile(file)
	if readErr != nil && !os.IsNotExist(readErr) {
		return readErr
	}
	running := e.Core.Ready()
	if err = e.Store.SaveSlots(next); err != nil {
		return err
	}
	reload := func() error {
		return e.Core.Request(context.Background(), "/configs?force=true", "PUT", map[string]string{"path": file}, nil)
	}
	apply := func(slots []model.Slot) error {
		for _, s := range slots {
			if err := e.Core.selectSlot(s.Name, slotNode(s, nodes)); err != nil {
				return err
			}
		}
		return nil
	}
	err = e.Core.Save()
	if err == nil && running {
		if structural {
			err = reload()
		}
		if err == nil {
			if structural {
				err = e.Core.restoreSelection()
			} else {
				changed := []model.Slot{}
				for _, slot := range next {
					if previous[slot.Name].Node != slot.Node {
						changed = append(changed, slot)
					}
				}
				err = apply(changed)
			}
		}
	}
	if err != nil {
		rollback := e.Store.SaveSlots(old)
		if backup != nil {
			rollback = errors.Join(rollback, common.PrivateWrite(file, backup))
		} else {
			_ = os.Remove(file)
		}
		if running {
			if structural {
				rollback = errors.Join(rollback, reload())
			}
			rollback = errors.Join(rollback, apply(old))
		}
		return errors.Join(err, rollback)
	}
	return nil
}
func (e *Engine) AssignSlots() error {
	return e.Mutate(func() error {
		slots, err := e.Store.Slots()
		if err != nil {
			return err
		}
		var nodes []model.Node
		if err = e.Store.DB.Where("status = ?", "verified").Order("CASE WHEN delay_ms > 0 THEN delay_ms ELSE 2147483647 END, key").Find(&nodes).Error; err != nil {
			return err
		}
		if len(nodes) < len(slots) {
			return fmt.Errorf("need %d distinct verified nodes, found %d", len(slots), len(nodes))
		}
		for i := range slots {
			slots[i].Node = nodes[i].Key
		}
		return e.setSlots(slots)
	})
}

// SelectSlot updates one account under the operation lock, preserving other slots.
func (e *Engine) SelectSlot(name, node string) error {
	return e.Mutate(func() error {
		slots, err := e.Store.Slots()
		if err != nil {
			return err
		}
		if node == "" {
			return fmt.Errorf("select a node")
		}
		for i := range slots {
			if slots[i].Name == name {
				slots[i].Node = node
				return e.setSlots(slots)
			}
		}
		return fmt.Errorf("account endpoint not found")
	})
}

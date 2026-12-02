package service

import (
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"slices"
	"strconv"
	"strings"
	"sync/atomic"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
)

func TestSlotIsolationAndHotSwitch(t *testing.T) {
	e := fixture(t)
	raw := []map[string]any{{"name": "A", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}, {"name": "B", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "example"}, raw); err != nil {
		t.Fatal(err)
	}
	nodes, _ := e.Store.Nodes()
	slots := []model.Slot{{Name: "agy1", Port: 27901, Node: nodes[0].Key}, {Name: "agy2", Port: 27902, Node: nodes[1].Key}}
	if err := e.SetSlots(slots); err != nil {
		t.Fatal(err)
	}
	cfg, _ := e.Store.Config()
	data, err := e.Core.Config(nodes, cfg, nodes[0].Key, cfg.Port, true)
	if err != nil {
		t.Fatal(err)
	}
	var config map[string]any
	yaml.Unmarshal(data, &config)
	listeners := config["listeners"].([]any)
	if len(listeners) != 2 || listeners[0].(map[string]any)["proxy"] != "AGY-SLOT-agy1" {
		t.Fatal("missing isolated listeners")
	}
	data, _ = e.Core.Config(nodes, cfg, nodes[0].Key, 27903, false)
	yaml.Unmarshal(data, &config)
	var worker map[string]any
	yaml.Unmarshal(data, &worker)
	if _, ok := worker["listeners"]; ok {
		t.Fatal("verification workers must not bind account ports")
	}
	selections := map[string]string{}
	closed := []string{}
	reloads := 0
	rejectNode := ""
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/version" {
			w.Write([]byte(`{"version":"test"}`))
			return
		}
		if r.URL.Path == "/configs" {
			reloads++
			w.WriteHeader(204)
			return
		}
		if r.URL.Path == "/connections" && r.Method == http.MethodGet {
			json.NewEncoder(w).Encode(map[string]any{
				"connections": []map[string]any{
					{"id": "agy2-old", "chains": []string{nodes[1].Key, "AGY-SLOT-agy2"}},
					{"id": "agy2-already-new", "chains": []string{nodes[0].Key, "AGY-SLOT-agy2"}},
					{"id": "agy1-active", "chains": []string{nodes[0].Key, "AGY-SLOT-agy1"}},
					{"id": "default-active", "chains": []string{nodes[1].Key, "AGY"}},
				},
			})
			return
		}
		if strings.HasPrefix(r.URL.Path, "/connections/") && r.Method == http.MethodDelete {
			closed = append(closed, strings.TrimPrefix(r.URL.Path, "/connections/"))
			w.WriteHeader(204)
			return
		}
		var body map[string]string
		json.NewDecoder(r.Body).Decode(&body)
		if body["name"] == rejectNode {
			w.WriteHeader(500)
			return
		}
		selections[r.URL.Path] = body["name"]
		w.WriteHeader(204)
	}))
	defer server.Close()
	u, _ := url.Parse(server.URL)
	cfg.ControllerPort, _ = strconv.Atoi(u.Port())
	e.Store.SaveConfig(cfg)
	slots[1].Node = nodes[0].Key
	if err := e.SelectSlot("agy2", nodes[0].Key); err != nil {
		t.Fatal(err)
	}
	if reloads != 0 || selections["/proxies/AGY-SLOT-agy2"] != nodes[0].Key || e.Store.Selected() != nodes[0].Key {
		t.Fatal("switch reloaded or changed default exit")
	}
	if !slices.Equal(closed, []string{"agy2-old"}) {
		t.Fatalf("expected only agy2-old connection closed, got %v", closed)
	}
	closed = nil
	if err := e.Core.Switch(nodes[0].Key); err != nil {
		t.Fatal(err)
	}
	if !slices.Equal(closed, []string{"default-active"}) {
		t.Fatalf("expected only default-active connection closed on default switch, got %v", closed)
	}
	if slotNode(model.Slot{Node: "removed"}, nodes) != "REJECT" {
		t.Fatal("missing node must fail closed")
	}
	before, _ := os.ReadFile(filepath.Join(e.Store.Dir, "config.yaml"))
	rejectNode = nodes[1].Key
	slots[1].Node = nodes[1].Key
	if e.SetSlots(slots) == nil {
		t.Fatal("controller failure accepted")
	}
	after, _ := os.ReadFile(filepath.Join(e.Store.Dir, "config.yaml"))
	rollback, _ := e.Store.Slots()
	if string(before) != string(after) || rollback[1].Node != nodes[0].Key {
		t.Fatal("failed switch did not roll back")
	}
	rejectNode = ""
	slots[1].Node = nodes[0].Key
	slots[1].Port = slots[0].Port
	if e.SetSlots(slots) == nil {
		t.Fatal("duplicate port accepted")
	}
	saved, _ := e.Store.Slots()
	if saved[1].Port == slots[0].Port {
		t.Fatal("invalid update changed saved slots")
	}
	if e.AssignSlots() == nil {
		t.Fatal("unverified nodes assigned")
	}
}

func TestCoreRequestReusesControllerConnection(t *testing.T) {
	e := fixture(t)
	var opened atomic.Int32
	server := httptest.NewUnstartedServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		w.Write([]byte(`{"version":"test"}`))
	}))
	server.Config.ConnState = func(_ net.Conn, state http.ConnState) {
		if state == http.StateNew {
			opened.Add(1)
		}
	}
	server.Start()
	defer server.Close()
	cfg, _ := e.Store.Config()
	u, _ := url.Parse(server.URL)
	cfg.ControllerPort, _ = strconv.Atoi(u.Port())
	e.Store.SaveConfig(cfg)
	for range 12 {
		if !e.Core.Ready() {
			t.Fatal("controller request failed")
		}
		if err := e.Core.Request(context.Background(), "/proxies/AGY", http.MethodPut, map[string]string{"name": "A"}, nil); err != nil {
			t.Fatal(err)
		}
	}
	if got := opened.Load(); got != 1 {
		t.Fatalf("expected controller client to reuse 1 TCP connection, opened %d", got)
	}
}

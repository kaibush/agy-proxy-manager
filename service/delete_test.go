package service

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
)

func importDeletionNodes(t *testing.T, e *Engine, source string, names ...string) []model.Node {
	t.Helper()
	raw := make([]map[string]any, 0, len(names))
	for _, name := range names {
		raw = append(raw, map[string]any{"name": name, "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"})
	}
	data, err := yaml.Marshal(map[string]any{"proxies": raw})
	if err != nil {
		t.Fatal(err)
	}
	if err := e.Import(context.Background(), ImportInput{Name: source, Content: string(data)}); err != nil {
		t.Fatal(err)
	}
	nodes, err := e.Store.Nodes()
	if err != nil {
		t.Fatal(err)
	}
	return nodes
}

func deletionConfig(t *testing.T, e *Engine) string {
	t.Helper()
	data, err := os.ReadFile(filepath.Join(e.Store.Dir, "config.yaml"))
	if err != nil {
		t.Fatal(err)
	}
	return string(data)
}

func TestNodeRemovalPreservesOtherNodesAndSources(t *testing.T) {
	e := fixture(t)
	importDeletionNodes(t, e, "first", "A", "B", "C")
	nodes := importDeletionNodes(t, e, "second", "Z")
	delay := 123
	nodes[1].Status = "verified"
	nodes[1].DelayMS = &delay
	nodes[1].Attempts = `[{"ok":true,"response":"fixture"}]`
	if err := e.Store.DB.Save(&nodes[1]).Error; err != nil {
		t.Fatal(err)
	}
	if err := e.Importer.RemoveNodes([]string{nodes[2].ID}); err != nil {
		t.Fatal(err)
	}
	if e.Store.Selected() != nodes[0].Key {
		t.Fatal("deleting an unused node changed the current exit")
	}
	if err := e.Importer.RemoveNodes([]string{nodes[0].ID, nodes[0].ID}); err != nil {
		t.Fatal(err)
	}
	remaining, _ := e.Store.Nodes()
	sources, _ := e.Store.Sources()
	if len(remaining) != 2 || len(sources) != 2 || sources[0].Count != 1 || sources[1].Count != 1 || e.Store.Selected() != nodes[1].Key {
		t.Fatalf("remaining nodes, sources or selection are inconsistent: %+v, %+v", remaining, sources)
	}
	if remaining[0].Status != "verified" || remaining[0].Attempts != nodes[1].Attempts || *remaining[0].DelayMS != delay {
		t.Fatal("deletion lost another node's verification results")
	}
	config := deletionConfig(t, e)
	for _, removed := range []model.Node{nodes[0], nodes[2]} {
		if strings.Contains(config, removed.Key) {
			t.Fatal("removed node remains in routing configuration")
		}
	}
}

func TestNodeRemovalRejectsInvalidIDsAndDialerDependencies(t *testing.T) {
	e := fixture(t)
	raw := []map[string]any{
		{"name": "A", "type": "ss", "server": "example.test", "port": 443},
		{"name": "B", "type": "ss", "server": "example.test", "port": 443, "dialer-proxy": "A"},
		{"name": "C", "type": "ss", "server": "example.test", "port": 443},
	}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "example"}, raw); err != nil {
		t.Fatal(err)
	}
	nodes, _ := e.Store.Nodes()
	before := deletionConfig(t, e)
	for _, ids := range [][]string{nil, {nodes[0].ID, "missing"}, {nodes[0].ID}} {
		if err := e.Importer.RemoveNodes(ids); err == nil {
			t.Fatalf("invalid deletion accepted: %v", ids)
		}
		current, _ := e.Store.Nodes()
		if len(current) != 3 || e.Store.Selected() != nodes[0].Key || deletionConfig(t, e) != before {
			t.Fatal("rejected deletion changed existing state")
		}
	}
	if err := e.Importer.RemoveNodes([]string{nodes[0].ID, nodes[1].ID}); err != nil {
		t.Fatalf("cannot delete a dialer and its dependent together: %v", err)
	}
	if err := e.Importer.RemoveNodes([]string{nodes[2].ID}); err != nil {
		t.Fatal(err)
	}
	sources, _ := e.Store.Sources()
	if len(sources) != 1 || sources[0].Count != 0 || e.Store.Selected() != "" {
		t.Fatal("node deletion unexpectedly removed its source or kept a stale selection")
	}
	if err := e.Importer.Remove(sources[0].ID); err != nil {
		t.Fatalf("cannot delete an empty source: %v", err)
	}
}

func TestDeletionFailuresPreserveDatabaseAndConfiguration(t *testing.T) {
	e := fixture(t)
	nodes := importDeletionNodes(t, e, "example", "A", "B")
	before := deletionConfig(t, e)
	cfg, _ := e.Store.Config()
	originalCore := cfg.Core
	cfg.Core = filepath.Join(t.TempDir(), "missing-core")
	if err := e.Store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	if err := e.Importer.RemoveNodes([]string{nodes[0].ID}); err == nil {
		t.Fatal("deletion accepted without validating the remaining routing configuration")
	}
	cfg.Core = originalCore
	if err := e.Store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	if err := e.Store.DB.Exec(`CREATE TRIGGER reject_source_delete BEFORE DELETE ON sources BEGIN SELECT RAISE(ABORT, 'fixture failure'); END`).Error; err != nil {
		t.Fatal(err)
	}
	sources, _ := e.Store.Sources()
	if err := e.Importer.Remove(sources[0].ID); err == nil {
		t.Fatal("database failure was ignored")
	}
	current, _ := e.Store.Nodes()
	sources, _ = e.Store.Sources()
	if len(current) != 2 || len(sources) != 1 || e.Store.Selected() != nodes[0].Key || deletionConfig(t, e) != before {
		t.Fatal("failed deletion lost database or configuration state")
	}
	e.Ops.Lock()
	err := e.Mutate(func() error { return e.Importer.RemoveNodes([]string{nodes[0].ID}) })
	e.Ops.Unlock()
	if err == nil {
		t.Fatal("deletion was allowed during another operation")
	}
}

func startDeletionProxy(t *testing.T, e *Engine) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	cfg, _ := e.Store.Config()
	cfg.Port = listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	if err := e.Store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	if err := e.Core.Save(); err != nil {
		t.Fatal(err)
	}
	if err := e.Core.Start(); err != nil {
		t.Fatal(err)
	}
}

func TestDeletionRestartsRemainingProxyAndStopsWhenEmpty(t *testing.T) {
	e := fixture(t)
	nodes := importDeletionNodes(t, e, "example", "A", "B")
	startDeletionProxy(t, e)
	if err := e.Importer.RemoveNodes([]string{nodes[0].ID}); err != nil {
		t.Fatal(err)
	}
	if !e.Core.Ready() || e.Store.Selected() != nodes[1].Key {
		t.Fatal("proxy did not restart with the remaining exit")
	}
	sources, _ := e.Store.Sources()
	if err := e.Importer.Remove(sources[0].ID); err != nil {
		t.Fatal(err)
	}
	if e.Core.Ready() || e.Store.Selected() != "" {
		t.Fatal("empty proxy did not stop")
	}
	i := e.Core
	i.Mu.Lock()
	managed := i.cancel != nil
	i.Mu.Unlock()
	if managed {
		t.Fatal("empty proxy still has a managed process")
	}
}

func TestDeletionRestartFailureRestoresPreviousProxy(t *testing.T) {
	for _, kind := range []string{"node", "source"} {
		t.Run(kind, func(t *testing.T) {
			e := fixture(t)
			importDeletionNodes(t, e, "first", "A")
			nodes := importDeletionNodes(t, e, "second", "B")
			startDeletionProxy(t, e)
			before := deletionConfig(t, e)
			t.Setenv("AGY_HELPER_FAIL_SINGLE_NODE", "1")
			var err error
			if kind == "node" {
				err = e.Importer.RemoveNodes([]string{nodes[0].ID})
			} else {
				err = e.Importer.Remove(nodes[0].SourceID)
			}
			if err == nil {
				t.Fatal("proxy restart failure was ignored")
			}
			current, _ := e.Store.Nodes()
			sources, _ := e.Store.Sources()
			if len(current) != 2 || len(sources) != 2 || sources[0].Count != 1 || e.Store.Selected() != nodes[0].Key || deletionConfig(t, e) != before || !e.Core.Ready() {
				t.Fatalf("failed restart did not restore the previous proxy: %v", err)
			}
		})
	}
}

func TestTaskHistoryDeletionPreservesActiveTasksAndNodeResults(t *testing.T) {
	e := fixture(t)
	nodes := importDeletionNodes(t, e, "example", "A")
	nodes[0].Status = "verified"
	nodes[0].Attempts = `[{"ok":true}]`
	if err := e.Store.DB.Save(&nodes[0]).Error; err != nil {
		t.Fatal(err)
	}
	jobs := []model.Job{}
	for _, status := range []string{"queued", "running", "succeeded", "failed", "cancelled", "interrupted"} {
		jobs = append(jobs, model.Job{ID: status, Status: status})
	}
	for n := range 105 {
		jobs = append(jobs, model.Job{ID: fmt.Sprintf("old-%d", n), Status: "succeeded"})
	}
	if err := e.Store.DB.Create(&jobs).Error; err != nil {
		t.Fatal(err)
	}
	for _, id := range []string{"queued", "running", "missing"} {
		if err := e.Jobs.Remove(id); err == nil {
			t.Fatalf("invalid task deletion accepted: %s", id)
		}
	}
	if err := e.Jobs.Remove("succeeded"); err != nil {
		t.Fatal(err)
	}
	e.Ops.Lock()
	count, err := e.Jobs.ClearFinished()
	e.Ops.Unlock()
	if err != nil || count != 108 {
		t.Fatalf("history beyond the first page was not cleared: %d, %v", count, err)
	}
	var remaining []model.Job
	e.Store.DB.Order("id").Find(&remaining)
	if len(remaining) != 2 || remaining[0].Status != "queued" || remaining[1].Status != "running" {
		t.Fatal("clearing history removed an active task")
	}
	current, _ := e.Store.Nodes()
	if current[0].Status != "verified" || current[0].Attempts != nodes[0].Attempts {
		t.Fatal("clearing task history removed node verification results")
	}
}

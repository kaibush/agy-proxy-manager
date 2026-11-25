package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
)

func TestMain(m *testing.M) {
	if os.Getenv("AGY_HELPER_PROCESS") == "1" && len(os.Args) > 1 {
		if os.Args[1] == "--model" {
			time.Sleep(150 * time.Millisecond)
			fmt.Println("Hello via", os.Getenv("HTTPS_PROXY"), "HOME", os.Getenv("HOME"))
			os.Exit(0)
		}
		if os.Args[1] == "-t" || os.Args[1] == "-d" {
			var file string
			for i, arg := range os.Args {
				if arg == "-f" && i+1 < len(os.Args) {
					file = os.Args[i+1]
				}
			}
			data, err := os.ReadFile(file)
			if err != nil {
				os.Exit(1)
			}
			var cfg map[string]any
			if yaml.Unmarshal(data, &cfg) != nil {
				os.Exit(1)
			}
			if strings.Contains(string(data), "unknown-protocol") {
				os.Exit(1)
			}
			if os.Args[1] == "-t" {
				os.Exit(0)
			}
			port := cfg["mixed-port"].(int)
			listener, err := net.Listen("tcp", fmt.Sprintf("127.0.0.1:%d", port))
			if err != nil {
				os.Exit(1)
			}
			if address, ok := cfg["external-controller"].(string); ok {
				mux := http.NewServeMux()
				mux.HandleFunc("/version", func(w http.ResponseWriter, r *http.Request) {
					fmt.Fprint(w, `{"version":"fixture"}`)
				})
				mux.HandleFunc("/proxies/AGY", func(w http.ResponseWriter, r *http.Request) {
					if os.Getenv("AGY_HELPER_FAIL_SINGLE_NODE") == "1" && len(cfg["proxies"].([]any)) == 1 {
						w.WriteHeader(http.StatusInternalServerError)
						return
					}
					w.WriteHeader(http.StatusNoContent)
				})
				go func() {
					if http.ListenAndServe(address, mux) != nil {
						os.Exit(1)
					}
				}()
			}
			for {
				conn, err := listener.Accept()
				if err != nil {
					os.Exit(0)
				}
				conn.Close()
			}
		}
	}
	os.Exit(m.Run())
}
func fixture(t *testing.T) *Engine {
	t.Helper()
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cfg, _ := store.Config()
	cfg.Core = os.Args[0]
	cfg.Agy = os.Args[0]
	cfg.Model = "fixture"
	cfg.Timeout = 3
	listener, _ := net.Listen("tcp", "127.0.0.1:0")
	cfg.ControllerPort = listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	store.SaveConfig(cfg)
	e := NewEngine(store)
	t.Cleanup(e.Close)
	t.Setenv("AGY_HELPER_PROCESS", "1")
	return e
}
func TestImportRollback(t *testing.T) {
	e := fixture(t)
	valid := []map[string]any{{"name": "A", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "example"}, valid); err != nil {
		t.Fatal(err)
	}
	before, _ := os.ReadFile(filepath.Join(e.Store.Dir, "config.yaml"))
	nodes, _ := e.Store.Nodes()
	invalid := []map[string]any{{"name": "B", "type": "unknown-protocol"}}
	if e.Importer.Replace(context.Background(), ImportInput{Name: "example"}, invalid) == nil {
		t.Fatal("invalid config accepted")
	}
	after, _ := os.ReadFile(filepath.Join(e.Store.Dir, "config.yaml"))
	current, _ := e.Store.Nodes()
	if string(before) != string(after) || len(current) != 1 || current[0].ID != nodes[0].ID {
		t.Fatal("rollback lost state")
	}
}
func TestConcurrentWorkersUseDifferentPortsAndPreserveSelection(t *testing.T) {
	e := fixture(t)
	raw := []map[string]any{{"name": "A", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}, {"name": "B", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "example"}, raw); err != nil {
		t.Fatal(err)
	}
	selected := e.Store.Selected()
	job, err := e.Jobs.Submit(JobInput{Type: "test", Concurrency: 2})
	if err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(10 * time.Second)
	for time.Now().Before(deadline) {
		var current model.Job
		e.Store.DB.First(&current, "id = ?", job.ID)
		if current.Status == "succeeded" {
			if current.Passed != 2 {
				t.Fatalf("only %d passed: %s", current.Passed, current.Error)
			}
			break
		}
		time.Sleep(20 * time.Millisecond)
	}
	var done model.Job
	e.Store.DB.First(&done, "id = ?", job.ID)
	done.Hydrate()
	if done.Status != "succeeded" {
		t.Fatalf("job failed: %+v", done)
	}
	if len(done.Sources) != 1 || done.Sources[0] != "example" {
		t.Fatalf("job sources not recorded: %+v", done.Sources)
	}
	if items := done.Items(); len(items) != 2 || !items[0].OK || len(items[0].Attempts) != 2 {
		t.Fatalf("job details not recorded: %+v", items)
	}
	nodes, _ := e.Store.Nodes()
	ports := map[string]bool{}
	for _, node := range nodes {
		var attempts []model.Attempt
		json.Unmarshal([]byte(node.Attempts), &attempts)
		if len(attempts) != 2 || !attempts[0].OK || attempts[0].Response != attempts[1].Response {
			t.Fatal("node verification inconsistent")
		}
		ports[attempts[0].Response] = true
	}
	if len(ports) != 2 || e.Store.Selected() != selected {
		t.Fatal("workers mixed exits or switched active proxy")
	}
}
func TestURIDecoders(t *testing.T) {
	node, err := DecodeURI("vless://uuid@example.test:443?security=reality&pbk=key&sid=ab&type=ws&path=%2Fchat#Node")
	if err != nil {
		t.Fatal(err)
	}
	if node["type"] != "vless" || node["network"] != "ws" {
		t.Fatal("wrong conversion")
	}
	nodes, err := Decode(context.Background(), "proxies:\n- {name: A, type: ss, server: example.test, port: 443}", "", 0)
	if err != nil || len(nodes) != 1 {
		t.Fatal("YAML import failed")
	}
	if _, err = DecodeURI("vless://uuid@example.test:443?type=unsupported"); err == nil {
		t.Fatal("unsupported transport accepted")
	}
}
func TestWindowsStartupQuotesAndUnlimitedRuntime(t *testing.T) {
	t.Setenv("USERNAME", "Example")
	t.Setenv("USERDOMAIN", "Desktop")
	document := WindowsTaskXML([]string{`C:\Program Files\agy.exe`, "--data-dir", `C:\Users\Example User\Data`, "--web"}, "user")
	if !strings.Contains(document, "LogonTrigger") || !strings.Contains(document, "PT0S") || !strings.Contains(document, "Example User") {
		t.Fatal("invalid user task")
	}
	system := WindowsTaskXML([]string{"agy.exe", "--web"}, "system")
	if !strings.Contains(system, "BootTrigger") || !strings.Contains(system, "S-1-5-18") {
		t.Fatal("invalid system task")
	}
}

var _ = common.Version

func TestSourceRemovalPreservesOtherSources(t *testing.T) {
	e := fixture(t)
	raw := []map[string]any{{"name": "A", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}}
	for _, name := range []string{"first", "second"} {
		if err := e.Importer.Replace(context.Background(), ImportInput{Name: name}, raw); err != nil {
			t.Fatal(err)
		}
	}
	rows, _ := e.Store.Sources()
	if err := e.Importer.Remove(rows[0].ID); err != nil {
		t.Fatal(err)
	}
	nodes, _ := e.Store.Nodes()
	if len(nodes) != 1 || nodes[0].Subscription != "second" || e.Store.Selected() != nodes[0].Key {
		t.Fatal("deletion failed to preserve remaining selection")
	}
	if err := e.Importer.Remove(rows[1].ID); err != nil {
		t.Fatal(err)
	}
	nodes, _ = e.Store.Nodes()
	sources, _ := e.Store.Sources()
	if len(nodes) != 0 || len(sources) != 0 || e.Store.Selected() != "" {
		t.Fatal("last subscription deletion left stale state")
	}
	if _, err := os.Stat(filepath.Join(e.Store.Dir, "config.yaml")); !os.IsNotExist(err) {
		t.Fatal("empty workspace retained a proxy configuration")
	}
	if err := e.Core.Start(); err == nil {
		t.Fatal("empty workspace started a stale proxy")
	}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "new"}, raw); err != nil {
		t.Fatalf("cannot import after deleting all sources: %v", err)
	}
}

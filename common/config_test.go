package common

import (
	"encoding/json"
	"os"
	"reflect"
	"runtime"
	"strings"
	"testing"
)

func TestEnvironmentIsChildOnly(t *testing.T) {
	t.Setenv("HTTPS_PROXY", "existing")
	cfg := DefaultConfig()
	values := cfg.Environment(12345)
	if os.Getenv("HTTPS_PROXY") != "existing" {
		t.Fatal("parent environment changed")
	}
	seen := false
	for _, v := range values {
		if v == "HTTPS_PROXY=http://127.0.0.1:12345" {
			seen = true
		}
	}
	if !seen {
		t.Fatal("child proxy missing")
	}
}
func TestConfigValidationAndSecretRedaction(t *testing.T) {
	cfg := DefaultConfig()
	cfg.ControllerSecret = "private-secret"
	data, _ := json.Marshal(cfg)
	if strings.Contains(string(data), cfg.ControllerSecret) {
		t.Fatal("secret leaked in JSON")
	}
	cfg.ControllerPort = cfg.Port
	if cfg.Validate() == nil {
		t.Fatal("same port accepted")
	}
	cfg = DefaultConfig()
	cfg.Jobs = 9
	if cfg.Validate() == nil {
		t.Fatal("unsafe concurrency accepted")
	}
}
func TestFlagsAfterPositionals(t *testing.T) {
	got := NormalizeFlags([]string{"node-a", "node-b", "--jobs", "2", "--all"}, map[string]bool{"all": true})
	want := []string{"--jobs", "2", "--all", "node-a", "node-b"}
	if !reflect.DeepEqual(got, want) {
		t.Fatalf("got %v", got)
	}
}

func TestChildEnvironmentRestoresServiceHome(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Windows uses USERPROFILE")
	}
	t.Setenv("HOME", "")
	found := false
	for _, entry := range DefaultConfig().Environment(7900) {
		if strings.HasPrefix(entry, "HOME=") && len(entry) > 5 {
			found = true
		}
	}
	if !found {
		t.Fatal("service child has no account home")
	}
}

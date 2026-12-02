package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"

	"github.com/kaibush/agy-proxy-manager/model"
)

type remoteFixture struct {
	e       *Engine
	root    string
	calls   [][]string
	states  map[string]string
	enabled map[string]bool
	fail    string
}

func newRemoteFixture(t *testing.T) *remoteFixture {
	t.Helper()
	f := &remoteFixture{e: fixture(t), root: t.TempDir(), states: map[string]string{}, enabled: map[string]bool{}}
	t.Setenv("AGY_PROFILES_ROOT", f.root)
	f.e.Remote.unitDir = t.TempDir()
	f.e.Remote.ready = func() error { return nil }
	f.e.Remote.run = func(ctx context.Context, args ...string) ([]byte, error) {
		if err := ctx.Err(); err != nil {
			return nil, err
		}
		f.calls = append(f.calls, append([]string{}, args...))
		if args[0] == f.fail {
			return nil, fmt.Errorf("fixture failure")
		}
		unit := ""
		if len(args) > 1 {
			unit = args[len(args)-1]
		}
		switch args[0] {
		case "start", "restart":
			f.states[unit] = "active"
		case "enable":
			f.enabled[unit] = true
		case "disable":
			f.states[unit] = "inactive"
			f.enabled[unit] = false
		case "show":
			unit = args[1]
			state := f.states[unit]
			if state == "" {
				return []byte("LoadState=not-found\nActiveState=inactive\nUnitFileState=\n"), nil
			}
			enabled := "disabled"
			if f.enabled[unit] {
				enabled = "enabled"
			}
			return []byte("LoadState=loaded\nActiveState=" + state + "\nUnitFileState=" + enabled + "\n"), nil
		}
		return nil, nil
	}
	node := model.Node{ID: "remote-node", Key: "remote / node", Name: "node", Raw: `{}`}
	if err := f.e.Store.DB.Create(&node).Error; err != nil {
		t.Fatal(err)
	}
	slots := []model.Slot{}
	for _, name := range []string{"agy1", "agy2", "agy3"} {
		home := filepath.Join(f.root, name)
		state := filepath.Join(home, ".gemini", "antigravity-cli")
		if err := os.MkdirAll(state, 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.MkdirAll(filepath.Join(home, ".gemini", "config"), 0700); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(filepath.Join(state, "antigravity-oauth-token"), []byte("fixture-secret-token"), 0600); err != nil {
			t.Fatal(err)
		}
		if err := os.WriteFile(remoteConfigPath(home), []byte(`{"plugins":{"keep":{"enabled":true}},"userSettings":{"themeMode":"dark","cliRemoteControlHostname":"original-`+name+`","globalPermissionGrants":["keep"]}}`), 0600); err != nil {
			t.Fatal(err)
		}
		listener, err := net.Listen("tcp", "127.0.0.1:0")
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { listener.Close() })
		slots = append(slots, model.Slot{Name: name, Port: listener.Addr().(*net.TCPAddr).Port, Node: node.Key})
	}
	if err := f.e.Store.SaveSlots(slots); err != nil {
		t.Fatal(err)
	}
	return f
}

func TestRemoteControlSeparatesProfilesAndPreservesConfiguration(t *testing.T) {
	f := newRemoteFixture(t)
	for _, profile := range []string{"agy1", "agy2", "agy3"} {
		status, err := f.e.Remote.Apply(context.Background(), profile, "start", RemoteControlInput{Name: "我的服务 " + profile})
		if err != nil {
			t.Fatal(err)
		}
		if status.Name != "我的服务 "+profile || !status.Managed || !status.Enabled || status.State != "running" {
			t.Fatalf("bad start status: %+v", status)
		}
		home := filepath.Join(f.root, profile)
		data, err := os.ReadFile(remoteConfigPath(home))
		if err != nil {
			t.Fatal(err)
		}
		var config map[string]any
		if json.Unmarshal(data, &config) != nil || config["plugins"].(map[string]any)["keep"] == nil {
			t.Fatal("plugins were lost")
		}
		settings := config["userSettings"].(map[string]any)
		if settings["themeMode"] != "dark" || len(settings["globalPermissionGrants"].([]any)) != 1 {
			t.Fatal("permissions/settings were lost")
		}
		unit, err := os.ReadFile(filepath.Join(f.e.Remote.unitDir, status.Unit))
		if err != nil {
			t.Fatal(err)
		}
		if !strings.Contains(string(unit), "remote-control serve") || !strings.Contains(string(unit), "Environment="+quoteRemoteUnit("HOME="+home, false)) || strings.Contains(string(unit), "fixture-secret-token") || strings.Contains(string(unit), "--session") {
			t.Fatalf("invalid daemon unit: %s", unit)
		}
		if strings.Contains(string(unit), "guacamole") || strings.Contains(string(unit), "PartOf=") {
			t.Fatal("daemon tied to desktop")
		}
	}
	status, err := f.e.Remote.Apply(context.Background(), "agy2", "stop", RemoteControlInput{})
	if err != nil || status.State != "stopped" || status.Enabled {
		t.Fatalf("stop: %+v %v", status, err)
	}
	if f.states[remoteUnit("agy1")] != "active" || f.states[remoteUnit("agy3")] != "active" {
		t.Fatal("stopping agy2 affected other profiles")
	}
	data, err := os.ReadFile(filepath.Join(f.root, "agy2", ".gemini", "antigravity-cli", "antigravity-oauth-token"))
	if err != nil || string(data) != "fixture-secret-token" {
		t.Fatal("stop changed login credentials")
	}
	status, err = f.e.Remote.Apply(context.Background(), "agy2", "restart", RemoteControlInput{Name: "重命名"})
	if err != nil || status.Name != "重命名" || status.State != "running" || !status.Enabled {
		t.Fatalf("restart: %+v %v", status, err)
	}
}

func TestRemoteControlRejectsInvalidAndUnmanagedInputs(t *testing.T) {
	f := newRemoteFixture(t)
	for _, tc := range []struct{ profile, action, name string }{
		{"../agy1", "start", "name"}, {"missing", "start", "name"}, {"agy1", "remove", "name"},
		{"agy1", "start", ""}, {"agy1", "start", "a\n"}, {"agy1", "start", strings.Repeat("中", 101)},
	} {
		if _, err := f.e.Remote.Apply(context.Background(), tc.profile, tc.action, RemoteControlInput{Name: tc.name}); err == nil {
			t.Fatalf("accepted %+v", tc)
		}
	}
	if len(f.calls) != 0 {
		t.Fatal("invalid payload reached systemctl")
	}
	unitFile := filepath.Join(f.e.Remote.unitDir, remoteUnit("agy1"))
	original := []byte("[Service]\nExecStart=/bin/false\n")
	if err := os.WriteFile(unitFile, original, 0600); err != nil {
		t.Fatal(err)
	}
	if _, err := f.e.Remote.Apply(context.Background(), "agy1", "start", RemoteControlInput{Name: "name"}); err == nil {
		t.Fatal("unmanaged unit overwritten")
	}
	data, _ := os.ReadFile(unitFile)
	if string(data) != string(original) {
		t.Fatal("unmanaged unit modified")
	}
	s := f.e.Remote.Status(context.Background(), "agy1", filepath.Join(f.root, "agy1"))
	if s.Available || s.Managed || s.Reason == "" {
		t.Fatalf("unmanaged state: %+v", s)
	}
}

func TestRemoteControlPreconditionsAndRollback(t *testing.T) {
	for _, condition := range []string{"credential", "proxy", "config", "symlink", "reload", "wrapper", "node"} {
		t.Run(condition, func(t *testing.T) {
			f := newRemoteFixture(t)
			home := filepath.Join(f.root, "agy1")
			before, _ := os.ReadFile(remoteConfigPath(home))
			switch condition {
			case "credential":
				os.Remove(filepath.Join(home, ".gemini", "antigravity-cli", "antigravity-oauth-token"))
			case "proxy":
				listener, err := net.Listen("tcp", "127.0.0.1:0")
				if err != nil {
					t.Fatal(err)
				}
				port := listener.Addr().(*net.TCPAddr).Port
				listener.Close()
				slots, _ := f.e.Store.Slots()
				slots[0].Port = port
				f.e.Store.SaveSlots(slots)
			case "node":
				slots, _ := f.e.Store.Slots()
				slots[0].Node = "removed node"
				f.e.Store.SaveSlots(slots)
			case "config":
				os.WriteFile(remoteConfigPath(home), []byte(`{"userSettings":[]}`), 0600)
			case "symlink":
				target := filepath.Join(t.TempDir(), "shared")
				os.MkdirAll(target, 0700)
				os.Rename(filepath.Join(home, ".gemini", "config"), target+"-original")
				if err := os.Symlink(target, filepath.Join(home, ".gemini", "config")); err != nil {
					if runtime.GOOS == "windows" {
						t.Skip("Windows symlink privilege unavailable")
					}
					t.Fatal(err)
				}
			case "reload":
				f.fail = "daemon-reload"
			case "wrapper":
				wrapper := filepath.Join(t.TempDir(), "agy2")
				os.WriteFile(wrapper, []byte("#!/bin/sh\n# Managed by install-agy-profiles.sh\nexit 0\n"), 0700)
				cfg, _ := f.e.Store.Config()
				cfg.Agy = wrapper
				f.e.Store.SaveConfig(cfg)
			}
			if _, err := f.e.Remote.Apply(context.Background(), "agy1", "start", RemoteControlInput{Name: "new-name"}); err == nil {
				t.Fatal("precondition not enforced")
			}
			if _, err := os.Stat(filepath.Join(f.e.Remote.unitDir, remoteUnit("agy1"))); !os.IsNotExist(err) {
				t.Fatal("failed setup left a unit")
			}
			if condition == "reload" {
				after, _ := os.ReadFile(remoteConfigPath(home))
				if string(after) != string(before) {
					t.Fatal("failed reload lost original config")
				}
			}
		})
	}
}

func TestRemoteControlStateAndLaunchFailure(t *testing.T) {
	for _, tc := range []struct {
		input, state string
		enabled      bool
	}{
		{"LoadState=not-found\nActiveState=inactive\n", "stopped", false},
		{"LoadState=loaded\nActiveState=active\nUnitFileState=enabled\n", "running", true},
		{"LoadState=loaded\nActiveState=activating\nUnitFileState=enabled\n", "activating", true},
		{"LoadState=loaded\nActiveState=failed\nUnitFileState=disabled\n", "failed", false},
		{"unexpected output", "unknown", false},
	} {
		var status RemoteControlStatus
		parseRemoteState([]byte(tc.input), &status)
		if status.State != tc.state || status.Enabled != tc.enabled {
			t.Fatalf("state: %+v", status)
		}
	}
	f := newRemoteFixture(t)
	f.fail = "start"
	if _, err := f.e.Remote.Apply(context.Background(), "agy1", "start", RemoteControlInput{Name: "retry-name"}); err == nil {
		t.Fatal("launch failure reported success")
	}
	if name, _ := remoteInstanceName(filepath.Join(f.root, "agy1")); name != "retry-name" {
		t.Fatal("launch failure lost desired name")
	}
	f.fail = ""
	f.states[remoteUnit("agy1")] = "failed"
	s := f.e.Remote.Status(context.Background(), "agy1", filepath.Join(f.root, "agy1"))
	if !s.Managed || !s.Enabled || s.State != "failed" {
		t.Fatalf("failure state: %+v", s)
	}
	f.fail = "show"
	s = f.e.Remote.Status(context.Background(), "agy1", filepath.Join(f.root, "agy1"))
	if s.Available || s.State != "unknown" {
		t.Fatalf("bus failure reported stopped: %+v", s)
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := f.e.Remote.Apply(ctx, "agy2", "start", RemoteControlInput{Name: "cancel"}); err == nil {
		t.Fatal("cancelled command reported success")
	}
}

func TestRemoteControlCanStopAfterProfileHomeDisappears(t *testing.T) {
	f := newRemoteFixture(t)
	if _, err := f.e.Remote.Apply(context.Background(), "agy1", "start", RemoteControlInput{Name: "name"}); err != nil {
		t.Fatal(err)
	}
	if err := os.RemoveAll(filepath.Join(f.root, "agy1")); err != nil {
		t.Fatal(err)
	}
	status, err := f.e.Remote.Apply(context.Background(), "agy1", "stop", RemoteControlInput{})
	if err != nil || status.State != "stopped" || status.Enabled {
		t.Fatalf("cannot stop orphaned service: %+v %v", status, err)
	}
}

func TestRemoteControlRecognizesOnlyItsOwnCgroup(t *testing.T) {
	for _, tc := range []struct {
		cgroup  string
		managed bool
	}{
		{"0::/system.slice/agy-remote-agy1.service\n", true},
		{"1:memory:/system.slice/agy-remote-agy1.service/worker\n", true},
		{"0::/system.slice/agy-remote-agy2.service\n", false},
		{"0::/system.slice/guacamole-root-desktop.service\n", false},
		{"0::/system.slice/agy-remote-agy1.service-other\n", false},
		{"", false},
	} {
		if managedRemoteProcess("agy1", profileProcess{cgroup: tc.cgroup}) != tc.managed {
			t.Fatalf("wrong ownership for %q", tc.cgroup)
		}
	}
}

func TestRemoteControlBlocksSlotChangesUntilStopped(t *testing.T) {
	f := newRemoteFixture(t)
	if _, err := f.e.Remote.Apply(context.Background(), "agy1", "start", RemoteControlInput{Name: "name"}); err != nil {
		t.Fatal(err)
	}
	slots, _ := f.e.Store.Slots()
	for _, next := range [][]model.Slot{slots[1:], append([]model.Slot{{Name: "renamed", Port: slots[0].Port, Node: slots[0].Node}}, slots[1:]...)} {
		if err := f.e.SetSlots(next); err == nil || !strings.Contains(err.Error(), "请先停止") {
			t.Fatalf("active daemon config changed: %v", err)
		}
	}
	if _, err := f.e.Remote.Apply(context.Background(), "agy1", "stop", RemoteControlInput{}); err != nil {
		t.Fatal(err)
	}
	if err := f.e.SetSlots(slots[1:]); err != nil {
		t.Fatal(err)
	}
}

func TestRemoteControlUnitEscaping(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("systemd unit syntax")
	}
	f := newRemoteFixture(t)
	unit := f.e.Remote.renderUnit(model.Slot{Name: "agy1", Port: 7901}, "/tmp/profile %n $value", "/bin/echo")
	if !strings.Contains(unit, `"HOME=/tmp/profile %%n $value"`) || quoteRemoteUnit("/tmp/a $VALUE %n", true) != `"/tmp/a $$VALUE %%n"` {
		t.Fatal("specifier/variable escaping incorrect")
	}
	file := filepath.Join(t.TempDir(), "agy-remote-agy1.service")
	if err := os.WriteFile(file, []byte(unit), 0600); err != nil {
		t.Fatal(err)
	}
	if analyzer, err := exec.LookPath("systemd-analyze"); err == nil {
		if output, err := exec.Command(analyzer, "verify", file).CombinedOutput(); err != nil {
			t.Fatalf("invalid systemd syntax: %v %s", err, output)
		}
	}
}

// Opt-in host integration: use only disposable profiles and a harmless fake AGY.
func TestRemoteControlSystemdIntegration(t *testing.T) {
	if os.Getenv("AGY_REMOTE_SYSTEMD_TEST") != "1" {
		t.Skip("set AGY_REMOTE_SYSTEMD_TEST=1 on a root Linux systemd host")
	}
	if runtime.GOOS != "linux" || os.Geteuid() != 0 {
		t.Fatal("requires a root Linux systemd host")
	}
	f := newRemoteFixture(t)
	f.e.Remote = newProfileRemoteControl(f.e)
	stub := filepath.Join(t.TempDir(), "agy")
	if err := os.WriteFile(stub, []byte("#!/bin/sh\nprintf '%s\\n' \"$HOME\" \"$HTTPS_PROXY\" > \"$HOME/remote-env\"\nexec /bin/sleep 180\n"), 0700); err != nil {
		t.Fatal(err)
	}
	cfg, _ := f.e.Store.Config()
	cfg.Agy = stub
	if err := f.e.Store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	slots, _ := f.e.Store.Slots()
	for i := range slots {
		name := fmt.Sprintf("agycheck%d%d", i, time.Now().UnixNano())
		if err := os.Rename(filepath.Join(f.root, slots[i].Name), filepath.Join(f.root, name)); err != nil {
			t.Fatal(err)
		}
		slots[i].Name = name
	}
	if err := f.e.Store.SaveSlots(slots); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		for _, slot := range slots {
			ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
			_, _ = f.e.Remote.run(ctx, "disable", "--now", remoteUnit(slot.Name))
			cancel()
			_ = os.Remove(filepath.Join(f.e.Remote.unitDir, remoteUnit(slot.Name)))
		}
		ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = f.e.Remote.run(ctx, "daemon-reload")
	})
	for _, slot := range slots {
		status, err := f.e.Remote.Apply(context.Background(), slot.Name, "start", RemoteControlInput{Name: "test " + slot.Name})
		if err != nil || status.State != "running" {
			t.Fatalf("start: %+v %v", status, err)
		}
		data, err := exec.Command("systemctl", "show", remoteUnit(slot.Name), "--property=ControlGroup", "--value").Output()
		if err != nil || strings.TrimSpace(string(data)) != "/system.slice/"+remoteUnit(slot.Name) {
			t.Fatalf("daemon not isolated: %s %v", data, err)
		}
		envFile := filepath.Join(f.root, slot.Name, "remote-env")
		deadline := time.Now().Add(2 * time.Second)
		for {
			data, err = os.ReadFile(envFile)
			if err == nil || time.Now().After(deadline) {
				break
			}
			time.Sleep(20 * time.Millisecond)
		}
		if err != nil || string(data) != filepath.Join(f.root, slot.Name)+"\n"+fmt.Sprintf("http://127.0.0.1:%d\n", slot.Port) {
			t.Fatalf("wrong daemon environment: %q %v", data, err)
		}
	}
	if _, err := f.e.Remote.Apply(context.Background(), slots[1].Name, "stop", RemoteControlInput{}); err != nil {
		t.Fatal(err)
	}
	for _, index := range []int{0, 2} {
		status := f.e.Remote.Status(context.Background(), slots[index].Name, filepath.Join(f.root, slots[index].Name))
		if status.State != "running" {
			t.Fatalf("stopping middle profile affected another: %+v", status)
		}
	}
}

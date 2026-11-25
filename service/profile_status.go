package service

import (
	"context"
	"fmt"
	"net"
	"os"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"

	"github.com/kaibush/agy-proxy-manager/model"
)

type ProfileStatus struct {
	model.Slot
	Home                string              `json:"home"`
	CurrentNode         string              `json:"current_node"`
	ControllerAvailable bool                `json:"controller_available"`
	Listening           bool                `json:"listening"`
	Credential          string              `json:"credential"`
	ProcessObservable   bool                `json:"process_observable"`
	Sessions            int                 `json:"sessions"`
	Daemons             int                 `json:"daemons"`
	ProxyMismatches     int                 `json:"proxy_mismatches"`
	RemoteControl       RemoteControlStatus `json:"remote_control"`
}

type profileProcess struct {
	home, proxy string
	daemon      bool
	cgroup      string
}

// Inspect only AGY processes, never return their environment or token contents.
func profileProcesses(procRoot, executable string) ([]profileProcess, bool) {
	rows := []profileProcess{}
	entries, err := os.ReadDir(procRoot)
	if err != nil {
		return rows, false
	}
	observable := true
	for _, entry := range entries {
		if _, err := strconv.Atoi(entry.Name()); err != nil {
			continue
		}
		dir := filepath.Join(procRoot, entry.Name())
		exe, err := os.Readlink(filepath.Join(dir, "exe"))
		if err != nil {
			if os.IsPermission(err) {
				observable = false
			}
			continue
		}
		if strings.TrimSuffix(exe, " (deleted)") != executable {
			continue
		}
		args, err := os.ReadFile(filepath.Join(dir, "cmdline"))
		if err != nil {
			observable = false
			continue
		}
		fields := strings.Split(string(args), "\x00")
		updater, daemon := false, false
		for i, arg := range fields {
			if arg == "--bg-updater" {
				updater = true
			}
			if arg == "remote-control" && i+1 < len(fields) && fields[i+1] == "serve" {
				daemon = true
			}
		}
		if updater {
			continue
		}
		data, err := os.ReadFile(filepath.Join(dir, "environ"))
		if err != nil {
			observable = false
			continue
		}
		env := map[string]string{}
		for _, item := range strings.Split(string(data), "\x00") {
			k, v, ok := strings.Cut(item, "=")
			if ok {
				env[k] = v
			}
		}
		if env["AGY_PROXY_VERIFICATION"] == "1" {
			continue
		}
		proxy := env["HTTPS_PROXY"]
		if proxy == "" {
			proxy = env["https_proxy"]
		}
		cgroup, _ := os.ReadFile(filepath.Join(dir, "cgroup"))
		rows = append(rows, profileProcess{home: env["HOME"], proxy: proxy, daemon: daemon, cgroup: string(cgroup)})
	}
	return rows, observable
}

func (e *Engine) ProfileStatuses(ctx context.Context) ([]ProfileStatus, error) {
	slots, err := e.Store.Slots()
	if err != nil {
		return nil, err
	}
	cfg, err := e.Store.Config()
	if err != nil {
		return nil, err
	}
	root := os.Getenv("AGY_PROFILES_ROOT")
	if root == "" {
		root = "/var/lib/agy-profiles"
	}
	root, err = filepath.Abs(root)
	if err != nil {
		return nil, err
	}
	executable, exeErr := cfg.Executable("agy")
	if exeErr == nil {
		executable, _ = filepath.EvalSymlinks(executable)
	}
	processes, observable := profileProcesses("/proc", executable)
	observable = observable && runtime.GOOS == "linux" && exeErr == nil
	// A container sees its own PID namespace, not necessarily the host profiles.
	for _, marker := range []string{"/.dockerenv", "/run/.containerenv"} {
		if _, err := os.Stat(marker); err == nil {
			observable = false
		}
	}
	var live struct {
		Proxies map[string]struct {
			Now string `json:"now"`
		} `json:"proxies"`
	}
	controllerCtx, cancel := context.WithTimeout(ctx, time.Second)
	defer cancel()
	controllerOK := e.Core.Request(controllerCtx, "/proxies", "GET", nil, &live) == nil
	result := make([]ProfileStatus, 0, len(slots))
	for _, slot := range slots {
		// Slots are validated on write. Guard persisted data before accessing profile paths too.
		if filepath.Base(slot.Name) != slot.Name || slot.Name == "." || slot.Name == ".." {
			continue
		}
		s := ProfileStatus{Slot: slot, Home: filepath.Join(root, slot.Name), Credential: "missing", ProcessObservable: observable}
		group, ok := live.Proxies[slotGroup(slot.Name)]
		s.ControllerAvailable = controllerOK && ok
		if s.ControllerAvailable {
			s.CurrentNode = group.Now
		}
		dialer := net.Dialer{Timeout: 200 * time.Millisecond}
		conn, err := dialer.DialContext(ctx, "tcp", fmt.Sprintf("127.0.0.1:%d", slot.Port))
		if err == nil {
			s.Listening = true
			conn.Close()
		}
		info, err := os.Stat(filepath.Join(s.Home, ".gemini", "antigravity-cli", "antigravity-oauth-token"))
		if err == nil && info.Mode().IsRegular() && info.Size() > 0 {
			s.Credential = "present"
		} else if err != nil && !os.IsNotExist(err) {
			s.Credential = "unknown"
		}
		for _, p := range processes {
			if filepath.Clean(p.home) != s.Home {
				continue
			}
			if p.daemon {
				s.Daemons++
			} else {
				s.Sessions++
			}
			if p.proxy != fmt.Sprintf("http://127.0.0.1:%d", slot.Port) {
				s.ProxyMismatches++
			}
		}
		s.RemoteControl = e.Remote.Status(ctx, slot.Name, s.Home)
		for _, p := range processes {
			if p.daemon && filepath.Clean(p.home) == s.Home && !managedRemoteProcess(slot.Name, p) && s.RemoteControl.State != "unknown" {
				s.RemoteControl.State = "external"
			}
		}
		result = append(result, s)
	}
	return result, nil
}

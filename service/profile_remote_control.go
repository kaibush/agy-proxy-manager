package service

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
)

var remoteProfileName = regexp.MustCompile(`^[a-zA-Z][a-zA-Z0-9_-]{0,31}$`)

type RemoteControlStatus struct {
	Name      string `json:"name"`
	Unit      string `json:"unit"`
	State     string `json:"state"`
	Managed   bool   `json:"managed"`
	Available bool   `json:"available"`
	Enabled   bool   `json:"enabled"`
	Reason    string `json:"reason,omitempty"`
}

type RemoteControlInput struct {
	Name string `json:"name"`
}

// AGY's native Linux start command uses a single user unit for every HOME.
// Dedicated system units run its serve entry point without that shared lifecycle.
type ProfileRemoteControl struct {
	e       *Engine
	unitDir string
	run     func(context.Context, ...string) ([]byte, error)
	ready   func() error
}

func newProfileRemoteControl(e *Engine) *ProfileRemoteControl {
	return &ProfileRemoteControl{e: e, unitDir: "/etc/systemd/system", run: func(ctx context.Context, args ...string) ([]byte, error) {
		return exec.CommandContext(ctx, "systemctl", args...).CombinedOutput()
	}, ready: func() error {
		if runtime.GOOS != "linux" || os.Geteuid() != 0 {
			return fmt.Errorf("远程服务管理需要在 Linux 宿主机以 root 运行管理器")
		}
		if _, err := os.Stat("/run/systemd/system"); err != nil {
			return fmt.Errorf("当前环境没有可用的系统级 systemd")
		}
		if _, err := exec.LookPath("systemctl"); err != nil {
			return fmt.Errorf("未找到 systemctl")
		}
		return nil
	}}
}

func remoteUnit(profile string) string { return "agy-remote-" + profile + ".service" }

func managedRemoteProcess(profile string, process profileProcess) bool {
	for _, line := range strings.Split(process.cgroup, "\n") {
		if strings.HasSuffix(line, "/"+remoteUnit(profile)) || strings.Contains(line, "/"+remoteUnit(profile)+"/") {
			return true
		}
	}
	return false
}

func (r *ProfileRemoteControl) marker(home string) string {
	sum := sha256.Sum256([]byte(r.e.Store.Dir + "\x00" + home))
	return fmt.Sprintf("# Managed by agy-proxy-manager: %x\n", sum[:16])
}

func (r *ProfileRemoteControl) unit(home, profile string) ([]byte, error) {
	file := filepath.Join(r.unitDir, remoteUnit(profile))
	info, err := os.Lstat(file)
	if err != nil {
		return nil, err
	}
	if !info.Mode().IsRegular() {
		return nil, fmt.Errorf("拒绝覆盖不属于当前管理器的远程服务")
	}
	data, err := os.ReadFile(file)
	if err == nil && !strings.HasPrefix(string(data), r.marker(home)) {
		err = fmt.Errorf("远程服务已由其他程序管理，拒绝覆盖")
	}
	return data, err
}

func remoteConfigPath(home string) string {
	return filepath.Join(home, ".gemini", "config", "config.json")
}

func readRemoteConfig(home string) (map[string]json.RawMessage, []byte, error) {
	file := remoteConfigPath(home)
	info, err := os.Lstat(file)
	if os.IsNotExist(err) {
		return map[string]json.RawMessage{}, nil, nil
	}
	if err != nil || !info.Mode().IsRegular() || info.Size() > 1024*1024 {
		return nil, nil, fmt.Errorf("无法读取 AGY 远程名称配置")
	}
	f, err := os.Open(file)
	if err != nil {
		return nil, nil, fmt.Errorf("无法读取 AGY 远程名称配置")
	}
	defer f.Close()
	data, err := io.ReadAll(io.LimitReader(f, 1024*1024+1))
	var config map[string]json.RawMessage
	if err != nil || len(data) > 1024*1024 || json.Unmarshal(data, &config) != nil || config == nil {
		return nil, nil, fmt.Errorf("AGY 配置格式错误，请先修复配置")
	}
	return config, data, nil
}

func remoteInstanceName(home string) (string, error) {
	config, _, err := readRemoteConfig(home)
	if err != nil {
		return "", err
	}
	var settings struct {
		Name string `json:"cliRemoteControlHostname"`
	}
	if raw, ok := config["userSettings"]; ok && json.Unmarshal(raw, &settings) != nil {
		return "", fmt.Errorf("AGY 用户配置格式错误")
	}
	if settings.Name == "" {
		return "", nil
	}
	return validateRemoteName(settings.Name)
}

func validateRemoteName(name string) (string, error) {
	for _, ch := range name {
		if unicode.IsControl(ch) {
			return "", fmt.Errorf("服务名称不能包含控制字符或换行")
		}
	}
	name = strings.TrimSpace(name)
	if name == "" || !utf8.ValidString(name) || utf8.RuneCountInString(name) > 100 {
		return "", fmt.Errorf("服务名称须为 1–100 个字符")
	}
	return name, nil
}

func writeRemoteName(home, name string) ([]byte, error) {
	config, backup, err := readRemoteConfig(home)
	if err != nil {
		return nil, err
	}
	settings := map[string]json.RawMessage{}
	if raw, ok := config["userSettings"]; ok {
		if json.Unmarshal(raw, &settings) != nil || settings == nil {
			return nil, fmt.Errorf("AGY 用户配置格式错误")
		}
	}
	settings["cliRemoteControlHostname"], _ = json.Marshal(name)
	config["userSettings"], _ = json.Marshal(settings)
	data, err := json.MarshalIndent(config, "", "  ")
	if err == nil {
		err = common.PrivateWrite(remoteConfigPath(home), append(data, '\n'))
	}
	return backup, err
}

func parseRemoteState(data []byte, status *RemoteControlStatus) {
	props := map[string]string{}
	for _, line := range strings.Split(string(data), "\n") {
		key, value, ok := strings.Cut(line, "=")
		if ok {
			props[key] = value
		}
	}
	status.Enabled = props["UnitFileState"] == "enabled"
	switch props["ActiveState"] {
	case "active":
		status.State = "running"
	case "activating", "deactivating":
		status.State = props["ActiveState"]
	case "failed":
		status.State = "failed"
	case "inactive":
		status.State = "stopped"
	default:
		status.State = "unknown"
	}
	if props["LoadState"] == "not-found" {
		status.State = "stopped"
	}
}

func (r *ProfileRemoteControl) Status(ctx context.Context, profile, home string) RemoteControlStatus {
	s := RemoteControlStatus{Unit: remoteUnit(profile), State: "unknown"}
	s.Name, _ = remoteInstanceName(home)
	if err := r.ready(); err != nil {
		s.Reason = err.Error()
		return s
	}
	s.Available = true
	if !remoteProfileName.MatchString(profile) {
		return s
	}
	if _, err := r.unit(home, profile); err == nil {
		s.Managed = true
	} else if !os.IsNotExist(err) {
		s.Available = false
		s.Reason = err.Error()
		return s
	}
	queryCtx, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	data, err := r.run(queryCtx, "show", s.Unit, "--property=LoadState,ActiveState,SubState,UnitFileState", "--no-pager")
	if err != nil && !strings.Contains(string(data), "LoadState=not-found") {
		s.Available = false
		s.Reason = "无法查询系统级远程服务状态"
		return s
	}
	parseRemoteState(data, &s)
	if s.State == "unknown" {
		s.Available = false
		s.Reason = "无法识别系统级远程服务状态"
	}
	return s
}

func (r *ProfileRemoteControl) profile(profile string) (model.Slot, string, error) {
	if !remoteProfileName.MatchString(profile) {
		return model.Slot{}, "", fmt.Errorf("无效的 Profile 名称")
	}
	slots, err := r.e.Store.Slots()
	if err != nil {
		return model.Slot{}, "", err
	}
	root := os.Getenv("AGY_PROFILES_ROOT")
	if root == "" {
		root = "/var/lib/agy-profiles"
	}
	root, err = filepath.Abs(root)
	if err != nil {
		return model.Slot{}, "", err
	}
	for _, ch := range root {
		if unicode.IsControl(ch) {
			return model.Slot{}, "", fmt.Errorf("Profile 根目录不能包含控制字符")
		}
	}
	for _, slot := range slots {
		if slot.Name != profile {
			continue
		}
		home := filepath.Join(root, profile)
		return slot, home, nil
	}
	return model.Slot{}, "", fmt.Errorf("未配置此 Profile")
}

func validateRemoteHome(home string) error {
	info, err := os.Lstat(home)
	if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
		return fmt.Errorf("Profile HOME 不存在或不是独立目录")
	}
	// A shared/symlinked config would change another profile's instance name.
	for _, rel := range []string{".gemini", ".gemini/config"} {
		info, err := os.Lstat(filepath.Join(home, rel))
		if os.IsNotExist(err) {
			continue
		}
		if err != nil || !info.IsDir() || info.Mode()&os.ModeSymlink != 0 {
			return fmt.Errorf("Profile 配置目录必须独立，不能使用符号链接")
		}
	}
	return nil
}

// systemd expands specifiers in all quoted fields and environment variables in ExecStart.
func quoteRemoteUnit(value string, execArg bool) string {
	value = strings.ReplaceAll(value, "%", "%%")
	if execArg {
		value = strings.ReplaceAll(value, "$", "$$")
	}
	return strconv.Quote(value)
}

func (r *ProfileRemoteControl) renderUnit(slot model.Slot, home, executable string) string {
	env := map[string]string{
		"HOME": home, "XDG_CONFIG_HOME": filepath.Join(home, ".config"),
		"XDG_DATA_HOME": filepath.Join(home, ".local/share"), "XDG_CACHE_HOME": filepath.Join(home, ".cache"),
		"XDG_STATE_HOME": filepath.Join(home, ".local/state"),
		"HTTP_PROXY":     fmt.Sprintf("http://127.0.0.1:%d", slot.Port), "HTTPS_PROXY": fmt.Sprintf("http://127.0.0.1:%d", slot.Port),
		"ALL_PROXY": fmt.Sprintf("socks5h://127.0.0.1:%d", slot.Port), "NO_PROXY": "127.0.0.1,localhost,::1",
	}
	for _, key := range []string{"HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "NO_PROXY"} {
		env[strings.ToLower(key)] = env[key]
	}
	// Preserve installed tool locations while replacing HOME, as the profile launchers do.
	for _, key := range []string{"PATH", "GOPATH", "CARGO_HOME", "RUSTUP_HOME"} {
		if value := os.Getenv(key); value != "" {
			env[key] = value
		}
	}
	var unit strings.Builder
	unit.WriteString(r.marker(home))
	unit.WriteString("[Unit]\nDescription=AGY Remote Control " + slot.Name + "\nWants=network-online.target\nAfter=network-online.target\n\n[Service]\nType=simple\n")
	// WorkingDirectory takes a literal path, unlike the word lists in ExecStart/Environment.
	unit.WriteString("WorkingDirectory=" + strings.ReplaceAll(home, "%", "%%") + "\n")
	unit.WriteString("ExecStart=" + quoteRemoteUnit(executable, true) + " remote-control serve\n")
	for key, value := range env {
		unit.WriteString("Environment=" + quoteRemoteUnit(key+"="+value, false) + "\n")
	}
	unit.WriteString("Restart=always\nRestartSec=5\nTimeoutStopSec=20\nKillMode=control-group\nUMask=0077\n\n[Install]\nWantedBy=multi-user.target\n")
	return unit.String()
}

func (r *ProfileRemoteControl) Apply(ctx context.Context, profile, action string, input RemoteControlInput) (RemoteControlStatus, error) {
	var result RemoteControlStatus
	if action != "start" && action != "stop" && action != "restart" {
		return result, fmt.Errorf("无效的远程服务操作")
	}
	err := r.e.Mutate(func() error {
		if err := r.ready(); err != nil {
			return err
		}
		slot, home, err := r.profile(profile)
		if err != nil {
			return err
		}
		oldUnit, unitErr := r.unit(home, profile)
		if unitErr != nil && !os.IsNotExist(unitErr) {
			return unitErr
		}
		opCtx, cancel := context.WithTimeout(ctx, 30*time.Second)
		defer cancel()
		if action == "stop" {
			if os.IsNotExist(unitErr) {
				return fmt.Errorf("此 Profile 没有由面板管理的远程服务")
			}
			if _, err := r.run(opCtx, "disable", "--now", remoteUnit(profile)); err != nil {
				return fmt.Errorf("停止远程服务失败，请检查 systemd 服务状态")
			}
			result = r.Status(ctx, profile, home)
			if result.State != "stopped" || result.Enabled {
				return fmt.Errorf("未能确认远程服务已停止，请检查 systemd 状态")
			}
			return nil
		}
		name, err := validateRemoteName(input.Name)
		if err != nil {
			return err
		}
		if err := validateRemoteHome(home); err != nil {
			return err
		}
		cfg, err := r.e.Store.Config()
		if err != nil {
			return err
		}
		executable, err := cfg.Executable("agy")
		if err != nil {
			return err
		}
		// Calling an agyN wrapper here could replace the explicit HOME/port again.
		if file, err := os.Open(executable); err == nil {
			header, _ := io.ReadAll(io.LimitReader(file, 256))
			file.Close()
			if strings.Contains(string(header), "# Managed by install-agy-profiles.sh") {
				return fmt.Errorf("请将 AGY 可执行文件设置为原始 agy 程序路径")
			}
		}
		resolved, err := filepath.EvalSymlinks(executable)
		if err != nil {
			return err
		}
		processes, _ := profileProcesses("/proc", resolved)
		for _, p := range processes {
			if p.daemon && filepath.Clean(p.home) == home && (!managedRemoteProcess(profile, p) || oldUnit == nil) {
				return fmt.Errorf("此 Profile 已有面板外启动的远程服务，请先通过原启动方式停止")
			}
		}
		info, err := os.Stat(filepath.Join(home, ".gemini", "antigravity-cli", "antigravity-oauth-token"))
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return fmt.Errorf("请先使用对应 Profile 命令登录 AGY")
		}
		dialer := net.Dialer{Timeout: time.Second}
		conn, err := dialer.DialContext(opCtx, "tcp", fmt.Sprintf("127.0.0.1:%d", slot.Port))
		if err != nil {
			return fmt.Errorf("此 Profile 的代理端口未监听，请先启动代理")
		}
		conn.Close()
		nodes, err := r.e.Store.Nodes()
		if err != nil {
			return err
		}
		if slotNode(slot, nodes) == "REJECT" {
			return fmt.Errorf("请先为此 Profile 分配有效的代理节点")
		}
		backup, err := writeRemoteName(home, name)
		if err != nil {
			return err
		}
		file := filepath.Join(r.unitDir, remoteUnit(profile))
		rollback := func() {
			if backup == nil {
				_ = os.Remove(remoteConfigPath(home))
			} else {
				_ = common.PrivateWrite(remoteConfigPath(home), backup)
			}
			if oldUnit == nil {
				_ = os.Remove(file)
			} else {
				_ = common.PrivateWrite(file, oldUnit)
			}
			rollbackCtx, rollbackCancel := context.WithTimeout(context.Background(), 3*time.Second)
			defer rollbackCancel()
			_, _ = r.run(rollbackCtx, "daemon-reload")
		}
		if err := common.PrivateWrite(file, []byte(r.renderUnit(slot, home, executable))); err != nil {
			rollback()
			return fmt.Errorf("无法写入独立远程服务")
		}
		if _, err := r.run(opCtx, "daemon-reload"); err != nil {
			rollback()
			return fmt.Errorf("systemd 重新加载失败")
		}
		if _, err := r.run(opCtx, "enable", remoteUnit(profile)); err != nil {
			rollback()
			return fmt.Errorf("无法启用远程服务的开机启动")
		}
		command := action
		if action == "start" && oldUnit != nil {
			command = "restart"
		}
		if _, err := r.run(opCtx, command, remoteUnit(profile)); err != nil {
			// Keep the desired name/unit for inspection and retry after a launch failure.
			return fmt.Errorf("远程服务启动失败，请检查 %s 的 systemd 状态", remoteUnit(profile))
		}
		result = r.Status(ctx, profile, home)
		if result.State != "running" && result.State != "activating" {
			return fmt.Errorf("远程服务尚未运行，请检查 %s 的 systemd 状态", remoteUnit(profile))
		}
		return nil
	})
	return result, err
}

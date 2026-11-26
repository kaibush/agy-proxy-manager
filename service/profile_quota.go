package service

import (
	"context"
	_ "embed"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
)

//go:embed quota_capture.py
var quotaCapture string

type QuotaBucket struct {
	RemainingFraction *float64 `json:"remaining_fraction,omitempty"`
	RemainingAmount   *float64 `json:"remaining_amount,omitempty"`
	ResetTime         string   `json:"reset_time,omitempty"`
	ResetInSeconds    int64    `json:"reset_in_seconds,omitempty"`
	Disabled          bool     `json:"disabled,omitempty"`
}
type ProfileQuota struct {
	Name      string                 `json:"name"`
	Email     string                 `json:"email,omitempty"`
	PlanTier  string                 `json:"plan_tier,omitempty"`
	Quota     map[string]QuotaBucket `json:"quota"`
	CheckedAt time.Time              `json:"checked_at"`
	Freshness string                 `json:"freshness"`
}

func (e *Engine) ProfileQuota(ctx context.Context, name string) (ProfileQuota, error) {
	result := ProfileQuota{Name: name}
	if !e.quotaMu.TryLock() {
		return result, fmt.Errorf("额度查询正在进行，请稍后重试")
	}
	defer e.quotaMu.Unlock()
	if runtime.GOOS != "linux" {
		return result, fmt.Errorf("额度查询需要 Linux、Python 3 和系统级 systemd")
	}
	if _, err := os.Stat("/run/systemd/system"); err != nil {
		return result, fmt.Errorf("额度查询需要系统级 systemd，以隔离并清理临时进程")
	}
	slot, home, err := e.Remote.profile(name)
	if err != nil {
		return result, err
	}
	if err = validateRemoteHome(home); err != nil {
		return result, err
	}
	if _, err = e.Jobs.profileHome(name); err != nil {
		return result, err
	}
	cfg, err := e.Store.Config()
	if err != nil {
		return result, err
	}
	executable, err := cfg.Executable("agy")
	if err != nil {
		return result, err
	}
	if file, openErr := os.Open(executable); openErr == nil {
		header, _ := io.ReadAll(io.LimitReader(file, 256))
		file.Close()
		if strings.Contains(string(header), "# Managed by install-agy-profiles.sh") {
			return result, fmt.Errorf("请将 AGY 可执行文件设置为原始 agy 程序路径")
		}
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		return result, fmt.Errorf("请安装 Python 3")
	}
	unit := "agy-quota-" + common.RandomID()
	// No shell interpolation; env arguments carry only HOME/XDG, proxies and tool paths.
	args := []string{"--quiet", "--wait", "--pipe", "--collect", "--unit=" + unit,
		"--property=KillMode=control-group", "--property=RuntimeMaxSec=35s", "--property=TimeoutStopSec=2s", "--property=SendSIGKILL=yes", "--property=PrivateTmp=yes", "/usr/bin/env", "-i"}
	for _, entry := range verificationEnvironment(cfg.Environment(slot.Port), home, slot.Port) {
		key, _, _ := strings.Cut(entry, "=")
		switch key {
		case "HOME", "PATH", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME", "XDG_STATE_HOME", "HTTP_PROXY", "HTTPS_PROXY", "ALL_PROXY", "http_proxy", "https_proxy", "all_proxy", "NO_PROXY", "no_proxy":
			args = append(args, entry)
		}
	}
	args = append(args, "TERM=xterm-256color", "LANG=C.UTF-8", python, "-c", quotaCapture, executable)
	queryCtx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	// Even if the manager is killed, RuntimeMaxSec stops the entire temporary cgroup.
	defer func() {
		stopCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		_ = exec.CommandContext(stopCtx, "systemctl", "stop", unit+".service").Run()
	}()
	data, err := exec.CommandContext(queryCtx, "systemd-run", args...).Output()
	if err != nil {
		return result, fmt.Errorf("额度查询失败或超时；请检查 systemd 权限、账号登录和代理出口")
	}
	if err = json.Unmarshal(data, &result); err != nil || len(result.Quota) == 0 {
		return result, fmt.Errorf("未收到有效额度数据")
	}
	result.Name = name
	result.CheckedAt = time.Now().UTC()
	result.Freshness = "unconfirmed"

	saved, err := json.Marshal(result)
	if err != nil {
		return result, err
	}
	if err = e.Store.SaveQuotaSnapshot(name, string(saved)); err != nil {
		return result, fmt.Errorf("额度已读取，但保存失败：%w", err)
	}
	return result, nil
}

// SavedProfileQuota never starts AGY or requests a backend refresh.
func (e *Engine) SavedProfileQuota(name string) (*ProfileQuota, error) {
	_, home, err := e.Remote.profile(name)
	if err != nil {
		return nil, err
	}
	data, err := e.Store.QuotaSnapshot(name)
	if err != nil || data == "" {
		return nil, err
	}
	var result ProfileQuota
	if err = json.Unmarshal([]byte(data), &result); err != nil {
		return nil, err
	}
	credential, email, _ := readProfileAccount(filepath.Join(home, ".gemini/antigravity-cli/antigravity-oauth-token"))
	if credential != "present" || (email != "" && result.Email != "" && !strings.EqualFold(email, result.Email)) {
		return nil, nil
	}
	return &result, nil
}

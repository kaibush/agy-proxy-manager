package service

import (
	"fmt"
	"github.com/kaibush/agy-proxy-manager/model"
	"os"
	"path/filepath"
	"strings"
	"time"
)

func (j *Jobs) profileHome(profile string) (string, error) {
	if profile == "" {
		return "", nil
	}
	slots, err := j.e.Store.Slots()
	if err != nil {
		return "", err
	}
	for _, s := range slots {
		if s.Name != profile {
			continue
		}
		if filepath.Base(profile) != profile || profile == "." || profile == ".." {
			break
		}
		root := os.Getenv("AGY_PROFILES_ROOT")
		if root == "" {
			root = "/var/lib/agy-profiles"
		}
		home := filepath.Join(root, profile)
		info, err := os.Stat(filepath.Join(home, ".gemini/antigravity-cli/antigravity-oauth-token"))
		if err != nil || !info.Mode().IsRegular() || info.Size() == 0 {
			return "", fmt.Errorf("%s has no login credentials; log in first", profile)
		}
		return home, nil
	}
	return "", fmt.Errorf("unknown verification profile")
}
func verificationEnvironment(env []string, home string, port int) []string {
	values := map[string]string{"AGY_PROXY_VERIFICATION": "1", "ALL_PROXY": fmt.Sprintf("socks5h://127.0.0.1:%d", port), "all_proxy": fmt.Sprintf("socks5h://127.0.0.1:%d", port)}
	if home != "" {
		values["HOME"] = home
		for k, v := range map[string]string{"XDG_CONFIG_HOME": ".config", "XDG_DATA_HOME": ".local/share", "XDG_CACHE_HOME": ".cache", "XDG_STATE_HOME": ".local/state"} {
			values[k] = filepath.Join(home, v)
		}
	}
	out := []string{}
	for _, entry := range env {
		k, _, _ := strings.Cut(entry, "=")
		if _, ok := values[k]; !ok {
			out = append(out, entry)
		}
	}
	for k, v := range values {
		out = append(out, k+"="+v)
	}
	return out
}
func (j *Jobs) saveVerification(node, profile, modelID, status string, now time.Time) {
	j.e.Store.DB.Save(&model.Verification{NodeID: node, Profile: profile, Model: modelID, Status: status, CheckedAt: now})
}

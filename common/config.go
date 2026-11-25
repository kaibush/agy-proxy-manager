package common

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"os/user"
	"path/filepath"
	"runtime"
)

const Version = "0.3.0"

func RandomID() string {
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		panic(err)
	}
	return hex.EncodeToString(b)
}
func DefaultDataDir() string {
	if v := os.Getenv("AGY_PROXY_DATA_DIR"); v != "" {
		return v
	}
	home, _ := os.UserHomeDir()
	switch runtime.GOOS {
	case "windows":
		if v := os.Getenv("LOCALAPPDATA"); v != "" {
			return filepath.Join(v, "agy-proxy-manager")
		}
		return filepath.Join(home, "AppData", "Local", "agy-proxy-manager")
	case "darwin":
		return filepath.Join(home, "Library", "Application Support", "agy-proxy-manager")
	default:
		base := os.Getenv("XDG_DATA_HOME")
		if base == "" {
			base = filepath.Join(home, ".local", "share")
		}
		return filepath.Join(base, "agy-proxy-manager")
	}
}

type Config struct {
	ProxyBind        string `json:"proxy_bind"`
	Core             string `json:"core"`
	Agy              string `json:"agy"`
	Model            string `json:"model"`
	Port             int    `json:"port"`
	ControllerPort   int    `json:"controller_port"`
	ControllerSecret string `json:"-"`
	Jobs             int    `json:"jobs"`
	Timeout          int    `json:"timeout"`
	ProbeURL         string `json:"probe_url"`
}

func DefaultConfig() Config {
	return Config{ProxyBind: "127.0.0.1", Core: "mihomo", Agy: "agy", Port: 7900, ControllerPort: 17901, Jobs: 4, Timeout: 40, ProbeURL: "https://www.gstatic.com/generate_204"}
}
func (c Config) Validate() error {
	if net.ParseIP(c.ProxyBind) == nil {
		return fmt.Errorf("proxy bind address must be an IP address")
	}
	if c.Port < 1 || c.Port > 65535 || c.ControllerPort < 1 || c.ControllerPort > 65535 || c.Port == c.ControllerPort {
		return fmt.Errorf("proxy and controller ports must be distinct, between 1 and 65535")
	}
	if c.Jobs < 1 || c.Jobs > 8 || c.Timeout < 1 || c.Timeout > 300 {
		return fmt.Errorf("concurrency must be 1–8; timeout must be 1–300 seconds")
	}
	return nil
}
func (c Config) Executable(kind string) (string, error) {
	v := c.Core
	if kind == "agy" {
		v = c.Agy
	}
	p, err := exec.LookPath(v)
	if err != nil {
		return "", fmt.Errorf("%s executable not found; configure its path first", kind)
	}
	return filepath.Abs(p)
}
func (c Config) Environment(port int) []string {
	values := map[string]string{"http_proxy": fmt.Sprintf("http://127.0.0.1:%d", port), "https_proxy": fmt.Sprintf("http://127.0.0.1:%d", port), "HTTP_PROXY": fmt.Sprintf("http://127.0.0.1:%d", port), "HTTPS_PROXY": fmt.Sprintf("http://127.0.0.1:%d", port), "NO_PROXY": "localhost,127.0.0.1,::1", "no_proxy": "localhost,127.0.0.1,::1"}
	// System services may not receive HOME; AGY needs its account directory.
	if runtime.GOOS != "windows" && os.Getenv("HOME") == "" {
		if account, err := user.Current(); err == nil && account.HomeDir != "" {
			values["HOME"] = account.HomeDir
		}
	}
	result := []string{}
	for _, entry := range os.Environ() {
		key := ""
		for i, r := range entry {
			if r == '=' {
				key = entry[:i]
				break
			}
		}
		if _, ok := values[key]; !ok {
			result = append(result, entry)
		}
	}
	for k, v := range values {
		result = append(result, k+"="+v)
	}
	return result
}
func PrivateWrite(path string, data []byte) error {
	if err := os.MkdirAll(filepath.Dir(path), 0700); err != nil {
		return err
	}
	f, err := os.CreateTemp(filepath.Dir(path), ".write-*")
	if err != nil {
		return err
	}
	name := f.Name()
	defer os.Remove(name)
	if err = f.Chmod(0600); err == nil {
		_, err = f.Write(data)
	}
	if err == nil {
		err = f.Sync()
	}
	closeErr := f.Close()
	if err != nil {
		return err
	}
	if closeErr != nil {
		return closeErr
	}
	return os.Rename(name, path)
}
func JSON(value any) string { data, _ := json.Marshal(value); return string(data) }

package service

import (
	"encoding/xml"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"

	"github.com/kaibush/agy-proxy-manager/common"
)

func InstallStartup(dir, address, scope string) error {
	if scope != "user" && scope != "system" {
		return fmt.Errorf("scope must be user or system")
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	exe, err = filepath.Abs(exe)
	if err != nil {
		return err
	}
	args := []string{exe, "--data-dir", dir, "--listen", address, "--web"}
	switch runtime.GOOS {
	case "linux":
		home, _ := os.UserHomeDir()
		folder := filepath.Join(home, ".config", "systemd", "user")
		prefix := []string{"--user"}
		target := "default.target"
		if scope == "system" {
			folder = "/etc/systemd/system"
			prefix = nil
			target = "multi-user.target"
		}
		if err = os.MkdirAll(folder, 0755); err != nil {
			return err
		}
		quoted := []string{}
		for _, arg := range args {
			quoted = append(quoted, `"`+strings.ReplaceAll(strings.ReplaceAll(strings.ReplaceAll(arg, `\`, `\\`), `"`, `\"`), "%", "%%")+`"`)
		}
		unit := "[Unit]\nDescription=AGY Proxy Manager Web and proxy\nWants=network-online.target\nAfter=network-online.target\nStartLimitIntervalSec=0\n\n[Service]\nExecStart=" + strings.Join(quoted, " ") + "\nRestart=always\nRestartSec=3\nUMask=0077\n\n[Install]\nWantedBy=" + target + "\n"
		if err = os.WriteFile(filepath.Join(folder, "agy-proxy-manager.service"), []byte(unit), 0644); err != nil {
			return err
		}
		for _, command := range [][]string{{"daemon-reload"}, {"enable", "agy-proxy-manager.service"}, {"restart", "agy-proxy-manager.service"}} {
			if err = exec.Command("systemctl", append(prefix, command...)...).Run(); err != nil {
				return fmt.Errorf("systemd installation failed; system scope requires root: %w", err)
			}
		}
	case "windows":
		document := WindowsTaskXML(args, scope)
		file := filepath.Join(dir, "startup-task.xml")
		if err = common.PrivateWrite(file, []byte(document)); err != nil {
			return err
		}
		defer os.Remove(file)
		if output, err := exec.Command("schtasks", "/Create", "/F", "/TN", "agy-proxy-manager", "/XML", file).CombinedOutput(); err != nil {
			return fmt.Errorf("task registration failed: %s", output)
		}
		return exec.Command("schtasks", "/Run", "/TN", "agy-proxy-manager").Run()
	case "darwin":
		if scope != "user" {
			return fmt.Errorf("macOS supports user startup only")
		}
		home, _ := os.UserHomeDir()
		folder := filepath.Join(home, "Library", "LaunchAgents")
		if err = os.MkdirAll(folder, 0755); err != nil {
			return err
		}
		values := ""
		for _, arg := range args {
			values += "<string>" + xmlEscape(arg) + "</string>"
		}
		plist := `<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key><string>agy-proxy-manager</string><key>ProgramArguments</key><array>` + values + `</array><key>RunAtLoad</key><true/><key>KeepAlive</key><true/><key>StandardOutPath</key><string>` + xmlEscape(filepath.Join(dir, "web.log")) + `</string><key>StandardErrorPath</key><string>` + xmlEscape(filepath.Join(dir, "web.log")) + `</string></dict></plist>`
		file := filepath.Join(folder, "agy-proxy-manager.plist")
		if err = os.WriteFile(file, []byte(plist), 0600); err != nil {
			return err
		}
		uid := os.Getuid()
		domain := fmt.Sprintf("gui/%d", uid)
		_ = exec.Command("launchctl", "bootout", domain, file).Run()
		return exec.Command("launchctl", "bootstrap", domain, file).Run()
	default:
		return fmt.Errorf("native startup is not supported on this platform")
	}
	return nil
}
func xmlEscape(text string) string {
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(text))
	return b.String()
}
func WindowsTaskXML(args []string, scope string) string {
	system := scope == "system"
	user := os.Getenv("USERNAME")
	if domain := os.Getenv("USERDOMAIN"); domain != "" {
		user = domain + `\` + user
	}
	trigger := `<LogonTrigger><Enabled>true</Enabled><UserId>` + xmlEscape(user) + `</UserId></LogonTrigger>`
	logon := "InteractiveToken"
	if system {
		user = "S-1-5-18"
		trigger = `<BootTrigger><Enabled>true</Enabled></BootTrigger>`
		logon = "ServiceAccount"
	}
	arguments := []string{}
	for _, arg := range args[1:] {
		arguments = append(arguments, `"`+strings.ReplaceAll(arg, `"`, `\"`)+`"`)
	}
	return `<?xml version="1.0" encoding="UTF-8"?><Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task"><Triggers>` + trigger + `</Triggers><Principals><Principal id="Author"><UserId>` + xmlEscape(user) + `</UserId><LogonType>` + logon + `</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals><Settings><MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy><DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries><StopIfGoingOnBatteries>false</StopIfGoingOnBatteries><AllowStartOnDemand>true</AllowStartOnDemand><ExecutionTimeLimit>PT0S</ExecutionTimeLimit><RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure></Settings><Actions Context="Author"><Exec><Command>` + xmlEscape(args[0]) + `</Command><Arguments>` + xmlEscape(strings.Join(arguments, " ")) + `</Arguments></Exec></Actions></Task>`
}

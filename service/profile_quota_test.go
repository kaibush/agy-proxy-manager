package service

import (
	"context"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
	"time"
)

func TestQuotaCaptureRefreshAndCleanup(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux PTY helper")
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("Python 3 unavailable")
	}
	dir := t.TempDir()
	fake := filepath.Join(dir, "agy")
	// Emit identical quotas before/after /usage: unchanged values still count as a callback.
	fixture := `#!/usr/bin/python3
import json, subprocess, sys, tty, os
settings=json.loads(sys.argv[2])
cmd=settings['statusLine']['command']
subprocess.run(cmd, shell=True, input=json.dumps({'quota':{'gemini-5h':{'remaining_fraction':0}},'email':'fixture@example.com','secret':'must-not-leak'}).encode())
tty.setraw(0)
b=b''
while True:
 b+=os.read(0,1)
 if b.endswith(b'/usage\r'):
  subprocess.run(cmd,shell=True,input=json.dumps({'quota':{'gemini-5h':{'remaining_fraction':0}},'email':'fixture@example.com','secret':'must-not-leak'}).encode())
  b=b''
`
	// Raw Python fixture needs a literal CR escape, not a double escaped one.
	fixture = strings.ReplaceAll(fixture, `\\r`, `\r`)
	if err := os.WriteFile(fake, []byte(fixture), 0700); err != nil {
		t.Fatal(err)
	}
	script := quotaCapture + `
result=capture(sys.argv[1],timeout=3,refresh_delay=.1)
assert result['quota']['gemini-5h']['remaining_fraction']==0
assert 'secret' not in result
assert not os.path.exists('/proc/self/task/%s/children'%os.getpid()) or not open('/proc/self/task/%s/children'%os.getpid()).read().strip()
`
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	// Avoid the helper's production __main__ block for direct function tests.
	script = "__name__='test'\n" + script
	if out, err := exec.CommandContext(ctx, python, "-c", script, fake).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
}

func TestQuotaCaptureTimeoutAndFailedStart(t *testing.T) {
	if runtime.GOOS != "linux" {
		t.Skip("Linux PTY helper")
	}
	python, err := exec.LookPath("python3")
	if err != nil {
		t.Skip("Python 3 unavailable")
	}
	dir := t.TempDir()
	fake := filepath.Join(dir, "agy")
	if err := os.WriteFile(fake, []byte("#!/bin/sh\nexec sleep 60\n"), 0700); err != nil {
		t.Fatal(err)
	}
	script := "__name__='test'\n" + quotaCapture + `
for executable in (sys.argv[1],'/nonexistent/agy'):
 try:
  capture(executable,timeout=.2)
  raise AssertionError('expected failure')
 except (RuntimeError,FileNotFoundError):
  pass
assert not open('/proc/self/task/%s/children'%os.getpid()).read().strip()
`
	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()
	if out, err := exec.CommandContext(ctx, python, "-c", script, fake).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
}

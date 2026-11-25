package service

import (
	"os"
	"path/filepath"
	"testing"
)

func TestProfileProcessesExcludeUpdaterAndSeparateHomes(t *testing.T) {
	root := t.TempDir()
	fixtures := []struct{ id, args, home, proxy string }{
		{"101", "agy\x00--print\x00hello\x00", "/profiles/agy1", "http://127.0.0.1:7901"},
		{"102", "agy\x00remote-control\x00serve\x00", "/profiles/agy2", "http://127.0.0.1:7902"},
		{"103", "agy\x00--bg-updater\x00", "/profiles/agy1", "http://127.0.0.1:7901"},
	}
	for _, f := range fixtures {
		dir := filepath.Join(root, f.id)
		os.Mkdir(dir, 0700)
		os.Symlink("/bin/agy", filepath.Join(dir, "exe"))
		os.WriteFile(filepath.Join(dir, "cmdline"), []byte(f.args), 0600)
		os.WriteFile(filepath.Join(dir, "environ"), []byte("HOME="+f.home+"\x00HTTPS_PROXY="+f.proxy+"\x00SECRET=not-returned\x00"), 0600)
	}
	worker := filepath.Join(root, "104")
	os.Mkdir(worker, 0700)
	os.Symlink("/bin/agy", filepath.Join(worker, "exe"))
	os.WriteFile(filepath.Join(worker, "cmdline"), []byte("agy\x00-p\x00hi\x00"), 0600)
	os.WriteFile(filepath.Join(worker, "environ"), []byte("HOME=/profiles/agy1\x00AGY_PROXY_VERIFICATION=1\x00"), 0600)
	rows, ok := profileProcesses(root, "/bin/agy")
	if !ok || len(rows) != 2 || rows[0].home != "/profiles/agy1" || rows[0].daemon || !rows[1].daemon || rows[1].proxy != "http://127.0.0.1:7902" {
		t.Fatalf("incorrect processes: %+v", rows)
	}
	if _, ok = profileProcesses(filepath.Join(root, "missing"), "/bin/agy"); ok {
		t.Fatal("missing proc reported as observable")
	}
}

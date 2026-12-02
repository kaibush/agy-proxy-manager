package service

import (
	"encoding/json"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"
)

func TestReadProfileAccountExtractsMetadataWithoutSecrets(t *testing.T) {
	dir := t.TempDir()
	valid := filepath.Join(dir, "valid-token")
	payload := `{"token":{"access_token":"secret-access","refresh_token":"secret-refresh"},"auth_method":"consumer","id_token_email":"alice@example.com","writer_id":"w1"}`
	if err := os.WriteFile(valid, []byte(payload), 0600); err != nil {
		t.Fatal(err)
	}
	cred, email, method := readProfileAccount(valid)
	if cred != "present" || email != "alice@example.com" || method != "consumer" {
		t.Fatalf("unexpected metadata: cred=%q email=%q method=%q", cred, email, method)
	}
	encoded, err := json.Marshal(ProfileStatus{Credential: cred, AccountEmail: email, AuthMethod: method})
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(encoded), "secret-access") || strings.Contains(string(encoded), "secret-refresh") {
		t.Fatal("secret tokens leaked into ProfileStatus JSON")
	}

	malformed := filepath.Join(dir, "malformed-token")
	if err := os.WriteFile(malformed, []byte("not-json"), 0600); err != nil {
		t.Fatal(err)
	}
	cred, email, method = readProfileAccount(malformed)
	if cred != "present" || email != "" || method != "" {
		t.Fatalf("malformed token should stay present without metadata: %q %q %q", cred, email, method)
	}

	cred, email, method = readProfileAccount(filepath.Join(dir, "missing-token"))
	if cred != "missing" || email != "" || method != "" {
		t.Fatalf("missing token mismatch: %q %q %q", cred, email, method)
	}
}

func TestProfileProcessesExcludeUpdaterAndSeparateHomes(t *testing.T) {
	if runtime.GOOS == "windows" {
		t.Skip("Linux /proc symlink fixture")
	}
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

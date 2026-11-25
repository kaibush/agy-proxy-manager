package service

import (
	"context"
	"github.com/kaibush/agy-proxy-manager/model"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestAccountVerificationIsolation(t *testing.T) {
	e := fixture(t)
	root := t.TempDir()
	t.Setenv("AGY_PROFILES_ROOT", root)
	for _, name := range []string{"agy1", "agy2"} {
		dir := filepath.Join(root, name, ".gemini/antigravity-cli")
		os.MkdirAll(dir, 0700)
		os.WriteFile(filepath.Join(dir, "antigravity-oauth-token"), []byte("fixture"), 0600)
	}
	if err := e.Importer.Replace(context.Background(), ImportInput{Name: "fixture"}, []map[string]any{{"name": "A", "type": "ss", "server": "example.test", "port": 443, "cipher": "aes-128-gcm", "password": "fixture"}}); err != nil {
		t.Fatal(err)
	}
	nodes, _ := e.Store.Nodes()
	e.Store.SaveSlots([]model.Slot{{Name: "agy1", Port: 7901, Node: nodes[0].Key}, {Name: "agy2", Port: 7902, Node: nodes[0].Key}})
	for _, profile := range []string{"agy1", "agy2"} {
		job, err := e.Jobs.Submit(JobInput{Type: "test", Profile: profile, Concurrency: 1})
		if err != nil {
			t.Fatal(err)
		}
		deadline := time.Now().Add(10 * time.Second)
		for time.Now().Before(deadline) {
			e.Store.DB.First(&job, "id = ?", job.ID)
			if job.Status == "succeeded" || job.Status == "failed" {
				break
			}
			time.Sleep(20 * time.Millisecond)
		}
		if job.Status != "succeeded" || job.Passed != 1 || job.Profile != profile {
			t.Fatalf("bad job: %+v", job)
		}
		if !strings.Contains(job.Items()[0].Attempts[0].Response, filepath.Join(root, profile)) {
			t.Fatal("CLI used wrong HOME")
		}
	}
	current, _ := e.Store.Nodes()
	if len(current[0].Verifications) != 2 {
		t.Fatal("account results overwritten")
	}
	for _, profile := range []string{"missing", "../agy1"} {
		if _, err := e.Jobs.Submit(JobInput{Type: "test", Profile: profile}); err == nil {
			t.Fatal("invalid profile accepted")
		}
	}
	env := verificationEnvironment([]string{"HOME=/old", "XDG_CONFIG_HOME=/old/config", "ALL_PROXY=http://127.0.0.1:7901", "HTTPS_PROXY=http://127.0.0.1:28001", "PATH=/bin"}, filepath.Join(root, "agy2"), 28001)
	joined := strings.Join(env, "\n")
	if strings.Contains(joined, "/old") || strings.Contains(joined, ":7901") || !strings.Contains(joined, "HTTPS_PROXY=http://127.0.0.1:28001") || !strings.Contains(joined, "ALL_PROXY=socks5h://127.0.0.1:28001") {
		t.Fatal("worker environment leaked profile proxy", joined)
	}
}

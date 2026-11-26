package service

import (
	"encoding/json"
	"github.com/kaibush/agy-proxy-manager/model"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestSavedQuotaPreservesTimeAndRejectsChangedAccount(t *testing.T) {
	root := t.TempDir()
	t.Setenv("AGY_PROFILES_ROOT", root)
	token := filepath.Join(root, "agy1/.gemini/antigravity-cli/antigravity-oauth-token")
	if err := os.MkdirAll(filepath.Dir(token), 0700); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(token, []byte(`{"id_token_email":"first@example.com"}`), 0600); err != nil {
		t.Fatal(err)
	}
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	e := NewEngine(store)
	defer e.Close()
	if err = store.SaveSlots([]model.Slot{{Name: "agy1", Port: 7901}}); err != nil {
		t.Fatal(err)
	}
	missing, err := e.SavedProfileQuota("agy1")
	if err != nil || missing != nil {
		t.Fatal("missing cache should be null", err)
	}
	checked := time.Date(2026, 11, 26, 0, 0, 0, 0, time.UTC)
	fraction := 0.0
	row := ProfileQuota{Name: "agy1", Email: "first@example.com", CheckedAt: checked, Freshness: "unconfirmed", Quota: map[string]QuotaBucket{"gemini-5h": {RemainingFraction: &fraction}}}
	data, _ := json.Marshal(row)
	if err = store.SaveQuotaSnapshot("agy1", string(data)); err != nil {
		t.Fatal(err)
	}
	saved, err := e.SavedProfileQuota("agy1")
	if err != nil || saved == nil || !saved.CheckedAt.Equal(checked) || *saved.Quota["gemini-5h"].RemainingFraction != 0 {
		t.Fatal("lost cached quota or query time", err)
	}
	if err = os.WriteFile(token, []byte(`{"id_token_email":"second@example.com"}`), 0600); err != nil {
		t.Fatal(err)
	}
	saved, err = e.SavedProfileQuota("agy1")
	if err != nil || saved != nil {
		t.Fatal("old account quota must not be displayed", err)
	}
	if _, err = e.SavedProfileQuota("unknown"); err == nil {
		t.Fatal("unknown profile accepted")
	}
}

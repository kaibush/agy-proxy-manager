package model

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestPersistenceAndRedaction(t *testing.T) {
	dir := t.TempDir()
	store, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	cfg, _ := store.Config()
	secret := cfg.ControllerSecret
	if secret == "" {
		t.Fatal("missing secret")
	}
	cfg.Model = "fixture-model"
	if err = store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}
	if err = store.Select("example / A"); err != nil {
		t.Fatal(err)
	}
	store.Close()
	store, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer store.Close()
	cfg, _ = store.Config()
	if cfg.ControllerSecret != secret || cfg.Model != "fixture-model" || store.Selected() != "example / A" {
		t.Fatal("state not persisted")
	}
	data, _ := json.Marshal(Node{Raw: "private-uuid", Attempts: "private-response"})
	if string(data) == "" || contains(string(data), "private-uuid") {
		t.Fatal("node credentials leaked")
	}
}
func contains(text, value string) bool { return strings.Contains(text, value) }

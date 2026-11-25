package service

import (
	"context"
	"database/sql"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"gopkg.in/yaml.v3"
)

// MigratePython reads the previous SQLite document store, without Python.
func (e *Engine) MigratePython(ctx context.Context, dir string) error {
	db, err := sql.Open("sqlite", filepath.Join(dir, "state.sqlite3"))
	if err != nil {
		return err
	}
	defer db.Close()
	read := func(name string, target any) error {
		var value string
		if err := db.QueryRow("SELECT value FROM documents WHERE name=?", name).Scan(&value); err != nil {
			return err
		}
		return json.Unmarshal([]byte(value), target)
	}
	var saved struct {
		Core           string `json:"core"`
		Agy            string `json:"agy"`
		Model          string `json:"model"`
		Port           int    `json:"port"`
		ControllerPort int    `json:"controller_port"`
		Jobs           int    `json:"jobs"`
		Timeout        int    `json:"test_timeout"`
		ProbeURL       string `json:"probe_url"`
	}
	if err = read("settings.json", &saved); err != nil {
		return fmt.Errorf("legacy settings not found")
	}
	cfg, _ := e.Store.Config()
	cfg.Core = saved.Core
	cfg.Agy = saved.Agy
	cfg.Model = saved.Model
	if saved.Port > 0 {
		cfg.Port = saved.Port
	}
	if saved.ControllerPort > 0 {
		cfg.ControllerPort = saved.ControllerPort
	}
	if saved.Jobs > 0 {
		cfg.Jobs = saved.Jobs
	}
	if saved.Timeout > 0 {
		cfg.Timeout = saved.Timeout
	}
	if saved.ProbeURL != "" {
		cfg.ProbeURL = saved.ProbeURL
	}
	if err = e.Store.SaveConfig(cfg); err != nil {
		return err
	}
	var sources []struct {
		ID             string `json:"id"`
		Name           string `json:"name"`
		URL            string `json:"url"`
		ExcludePattern string `json:"exclude_pattern"`
	}
	if err = read("sources.json", &sources); err != nil {
		return err
	}
	for _, source := range sources {
		var raw []map[string]any
		if err = read("source-"+source.ID+".json", &raw); err != nil {
			return err
		}
		if err = e.Importer.Replace(ctx, ImportInput{Name: source.Name, URL: source.URL, ExcludePattern: source.ExcludePattern}, raw); err != nil {
			return err
		}
	}
	var state map[string]any
	_ = read("state.json", &state)
	if selected, ok := state["selected"].(string); ok {
		_ = e.Store.Select(selected)
	}
	var checks map[string]struct {
		OK        bool            `json:"ok"`
		Status    string          `json:"status"`
		Model     string          `json:"model"`
		CheckedAt string          `json:"checked_at"`
		Attempts  []model.Attempt `json:"attempts"`
	}
	_ = read("checks.json", &checks)
	for key, result := range checks {
		status := result.Status
		if result.OK {
			status = "verified"
		}
		if strings.Contains(status, "地区") {
			status = "location_restricted"
		}
		now, err := time.Parse(time.RFC3339, result.CheckedAt)
		if err != nil {
			now = time.Now().UTC()
		}
		e.Store.DB.Model(&model.Node{}).Where("key = ?", key).Updates(map[string]any{"status": status, "model": result.Model, "checked_at": now, "attempts": common.JSON(result.Attempts)})
	}
	var delays map[string]struct {
		MS        *int   `json:"ms"`
		CheckedAt string `json:"checked_at"`
	}
	_ = read("delays.json", &delays)
	for key, result := range delays {
		now, _ := time.Parse(time.RFC3339, result.CheckedAt)
		e.Store.DB.Model(&model.Node{}).Where("key = ?", key).Updates(map[string]any{"delay_ms": result.MS, "probed_at": now})
	}
	return e.Core.Save()
}
func (e *Engine) ImportClash(ctx context.Context, dir, pattern string) error {
	type profile struct {
		Type string `yaml:"type"`
		Name string `yaml:"name"`
		File string `yaml:"file"`
		URL  string `yaml:"url"`
	}
	var manifest struct {
		Items []profile `yaml:"items"`
	}
	data, err := os.ReadFile(filepath.Join(dir, "profiles.yaml"))
	if err != nil {
		return err
	}
	if err = yaml.Unmarshal(data, &manifest); err != nil {
		return err
	}
	for _, p := range manifest.Items {
		if p.Type != "remote" && p.Type != "local" {
			continue
		}
		path := filepath.Join(dir, "profiles", p.File)
		rel, err := filepath.Rel(dir, path)
		if err != nil || strings.HasPrefix(rel, "..") {
			return fmt.Errorf("profile references a path outside its directory")
		}
		raw, err := os.ReadFile(path)
		if err != nil {
			return err
		}
		nodes, err := Decode(ctx, string(raw), path, 0)
		if err != nil {
			return err
		}
		if err = e.Importer.Replace(ctx, ImportInput{Name: p.Name, URL: p.URL, ExcludePattern: pattern}, nodes); err != nil {
			return err
		}
	}
	return nil
}

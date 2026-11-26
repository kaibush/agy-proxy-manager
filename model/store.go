package model

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"

	"github.com/glebarez/sqlite"
	"github.com/kaibush/agy-proxy-manager/common"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"
)

type Store struct {
	DB  *gorm.DB
	Dir string
}

func Open(dir string) (*Store, error) {
	abs, err := filepath.Abs(dir)
	if err != nil {
		return nil, err
	}
	if err = os.MkdirAll(abs, 0700); err != nil {
		return nil, err
	}
	db, err := gorm.Open(sqlite.Open(filepath.Join(abs, "manager.sqlite3")), &gorm.Config{Logger: logger.Default.LogMode(logger.Silent)})
	if err != nil {
		return nil, err
	}
	sql, err := db.DB()
	if err != nil {
		return nil, err
	}
	sql.SetMaxOpenConns(1)
	for _, query := range []string{"PRAGMA journal_mode=WAL", "PRAGMA busy_timeout=5000", "PRAGMA foreign_keys=ON"} {
		if err = db.Exec(query).Error; err != nil {
			return nil, err
		}
	}
	if err = db.AutoMigrate(&Administrator{}, &Setting{}, &Source{}, &Node{}, &Job{}, &Verification{}, &QuotaSnapshot{}); err != nil {
		return nil, err
	}
	_ = os.Chmod(filepath.Join(abs, "manager.sqlite3"), 0600)
	store := &Store{DB: db, Dir: abs}
	var row Setting
	if err = db.First(&row, "key = ?", "config").Error; errors.Is(err, gorm.ErrRecordNotFound) {
		c := common.DefaultConfig()
		c.ControllerSecret = common.RandomID()
		if err = store.SaveConfig(c); err != nil {
			return nil, err
		}
	} else if err != nil {
		return nil, err
	}
	db.Model(&Job{}).Where("status IN ?", []string{"queued", "running"}).Updates(map[string]any{"status": "interrupted", "error": "service restarted before completion"})
	return store, nil
}
func (s *Store) Close() error {
	db, err := s.DB.DB()
	if err != nil {
		return err
	}
	return db.Close()
}
func (s *Store) Config() (common.Config, error) {
	var row Setting
	if err := s.DB.First(&row, "key = ?", "config").Error; err != nil {
		return common.Config{}, err
	}
	var c common.Config
	var saved struct {
		common.Config
		Secret string `json:"secret"`
	}
	if err := json.Unmarshal([]byte(row.Value), &saved); err != nil {
		return c, err
	}
	c = saved.Config
	c.ControllerSecret = saved.Secret
	return c, c.Validate()
}
func (s *Store) SaveConfig(c common.Config) error {
	if err := c.Validate(); err != nil {
		return err
	}
	return s.DB.Save(&Setting{Key: "config", Value: common.JSON(struct {
		common.Config
		Secret string `json:"secret"`
	}{c, c.ControllerSecret})}).Error
}
func (s *Store) Selected() string {
	var row Setting
	if s.DB.First(&row, "key = ?", "selected").Error != nil {
		return ""
	}
	return row.Value
}
func (s *Store) Select(key string) error {
	return s.DB.Save(&Setting{Key: "selected", Value: key}).Error
}
func (s *Store) Nodes() ([]Node, error) {
	var rows []Node
	err := s.DB.Order("subscription, name").Find(&rows).Error
	selected := s.Selected()
	var checks []Verification
	if checkErr := s.DB.Find(&checks).Error; checkErr != nil {
		return nil, checkErr
	}
	byNode := map[string][]Verification{}
	for _, check := range checks {
		byNode[check.NodeID] = append(byNode[check.NodeID], check)
	}
	for i := range rows {
		rows[i].Verifications = byNode[rows[i].ID]
		rows[i].Selected = rows[i].Key == selected
		rows[i].HydrateProtocol()
	}
	return rows, err
}
func (s *Store) Sources() ([]Source, error) {
	var rows []Source
	err := s.DB.Order("name").Find(&rows).Error
	if err != nil {
		return nil, err
	}
	for i := range rows {
		rows[i].Remote = rows[i].URL != ""
		s.DB.Model(&Node{}).Where("source_id = ?", rows[i].ID).Count(&rows[i].Count)
	}
	return rows, nil
}

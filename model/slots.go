package model

import (
	"encoding/json"
	"errors"
	"github.com/kaibush/agy-proxy-manager/common"
	"gorm.io/gorm"
)

type Slot struct {
	Name string `json:"name"`
	Port int    `json:"port"`
	Node string `json:"node"`
}

func (s *Store) Slots() ([]Slot, error) {
	rows := []Slot{}
	var setting Setting
	err := s.DB.First(&setting, "key = ?", "slots").Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return rows, nil
	}
	if err != nil {
		return nil, err
	}
	err = json.Unmarshal([]byte(setting.Value), &rows)
	return rows, err
}
func (s *Store) SaveSlots(rows []Slot) error {
	return s.DB.Save(&Setting{Key: "slots", Value: common.JSON(rows)}).Error
}

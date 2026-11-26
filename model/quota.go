package model

import (
	"errors"
	"gorm.io/gorm"
)

// QuotaSnapshot stores only the sanitized last successful quota response.
type QuotaSnapshot struct {
	Name string `gorm:"primaryKey"`
	Data string `gorm:"not null"`
}

func (s *Store) SaveQuotaSnapshot(name, data string) error {
	return s.DB.Save(&QuotaSnapshot{Name: name, Data: data}).Error
}
func (s *Store) QuotaSnapshot(name string) (string, error) {
	var row QuotaSnapshot
	err := s.DB.First(&row, "name = ?", name).Error
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return "", nil
	}
	return row.Data, err
}

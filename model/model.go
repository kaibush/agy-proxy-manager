package model

import (
	"encoding/json"
	"strings"
	"time"
)

// Administrator is a singleton; ID 1 prevents concurrent initialization.
type Administrator struct {
	ID           uint      `gorm:"primaryKey;autoIncrement:false" json:"-"`
	Username     string    `gorm:"not null" json:"username"`
	PasswordHash string    `gorm:"not null" json:"-"`
	CreatedAt    time.Time `json:"-"`
}

type Setting struct {
	Key   string `gorm:"primaryKey"`
	Value string `gorm:"type:text"`
}
type Source struct {
	ID             uint      `gorm:"primaryKey" json:"id"`
	Name           string    `gorm:"uniqueIndex;not null" json:"name"`
	URL            string    `json:"-"`
	ExcludePattern string    `json:"exclude_pattern"`
	UpdatedAt      time.Time `json:"updated_at"`
	Remote         bool      `gorm:"-" json:"remote"`
	Count          int64     `gorm:"-" json:"count"`
}
type Verification struct {
	NodeID    string    `gorm:"primaryKey" json:"node_id"`
	Profile   string    `gorm:"primaryKey" json:"profile"`
	Model     string    `json:"model"`
	Status    string    `json:"status"`
	CheckedAt time.Time `json:"checked_at"`
}
type Node struct {
	VerifiedProfile string         `json:"verified_profile"`
	Verifications   []Verification `gorm:"-" json:"verifications"`
	ID              string         `gorm:"primaryKey;size:16" json:"id"`
	SourceID        uint           `gorm:"index;not null" json:"source_id"`
	Key             string         `gorm:"uniqueIndex;not null" json:"key"`
	Name            string         `json:"name"`
	Subscription    string         `json:"subscription"`
	Protocol        string         `gorm:"-" json:"protocol,omitempty"`
	Raw             string         `gorm:"type:text" json:"-"`
	DelayMS         *int           `json:"delay_ms"`
	ProbedAt        *time.Time     `json:"probed_at"`
	Status          string         `json:"status"`
	Model           string         `json:"model"`
	CheckedAt       *time.Time     `json:"checked_at"`
	Attempts        string         `gorm:"type:text" json:"-"`
	Selected        bool           `gorm:"-" json:"selected"`
}
type Job struct {
	Profile     string     `json:"profile"`
	ID          string     `gorm:"primaryKey" json:"id"`
	Type        string     `json:"type"`
	Status      string     `json:"status"`
	Total       int        `json:"total"`
	Completed   int        `json:"completed"`
	Passed      int        `json:"passed"`
	Model       string     `json:"model"`
	Concurrency int        `json:"concurrency"`
	SourcesJSON string     `gorm:"column:sources;type:text" json:"-"`
	Sources     []string   `gorm:"-" json:"sources"`
	DetailsJSON string     `gorm:"column:details;type:text" json:"-"`
	Error       string     `json:"error"`
	CreatedAt   time.Time  `json:"created_at"`
	FinishedAt  *time.Time `json:"finished_at"`
}
type JobItem struct {
	NodeID       string    `json:"node_id"`
	Name         string    `json:"name"`
	Subscription string    `json:"subscription"`
	State        string    `json:"state"`
	OK           bool      `json:"ok"`
	DelayMS      *int      `json:"delay_ms,omitempty"`
	Error        string    `json:"error,omitempty"`
	Attempts     []Attempt `json:"attempts,omitempty"`
	UpdatedAt    string    `json:"updated_at,omitempty"`
}
type Attempt struct {
	OK       bool    `json:"ok"`
	Status   string  `json:"status"`
	Seconds  float64 `json:"seconds"`
	Response string  `json:"response"`
}

func (n *Node) HydrateProtocol() {
	n.Protocol = ""
	if n.Raw == "" {
		return
	}
	var meta struct {
		Type string `json:"type"`
	}
	if json.Unmarshal([]byte(n.Raw), &meta) != nil {
		return
	}
	p := strings.ToLower(strings.TrimSpace(meta.Type))
	if p == "" || len(p) > 24 {
		return
	}
	for _, r := range p {
		if !((r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') || r == '-' || r == '_') {
			return
		}
	}
	n.Protocol = p
}

func (j *Job) Hydrate() {
	j.Sources = []string{}
	if j.SourcesJSON != "" {
		_ = json.Unmarshal([]byte(j.SourcesJSON), &j.Sources)
	}
}

func (j *Job) Items() []JobItem {
	items := []JobItem{}
	if j.DetailsJSON != "" {
		_ = json.Unmarshal([]byte(j.DetailsJSON), &items)
	}
	return items
}

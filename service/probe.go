package service

import (
	"context"
	"errors"
	"time"

	"github.com/kaibush/agy-proxy-manager/model"
)

var ErrNodeNotFound = errors.New("node not found")

type ProbeResult struct {
	ID       string    `json:"id"`
	DelayMS  *int      `json:"delay_ms"`
	ProbedAt time.Time `json:"probed_at"`
	OK       bool      `json:"ok"`
	Error    string    `json:"error,omitempty"`
}

// ProbeNode measures a single node's latency directly via Mihomo without creating a background Job.
func (e *Engine) ProbeNode(ctx context.Context, id string) (ProbeResult, error) {
	var node model.Node
	if err := e.Store.DB.First(&node, "id = ?", id).Error; err != nil {
		return ProbeResult{}, ErrNodeNotFound
	}
	if !e.Core.Ready() {
		if err := e.Core.Start(); err != nil {
			return ProbeResult{}, err
		}
	}
	probeCtx, cancel := context.WithTimeout(ctx, 6*time.Second)
	defer cancel()
	ms, err := e.Core.Delay(probeCtx, node)
	now := time.Now().UTC()
	var delay *int
	errMsg := ""
	if err == nil && ms > 0 {
		delay = &ms
	} else if err != nil {
		errMsg = err.Error()
	}
	if dbErr := e.Store.DB.Model(&model.Node{}).Where("id = ?", node.ID).Updates(map[string]any{
		"delay_ms":  delay,
		"probed_at": now,
	}).Error; dbErr != nil {
		return ProbeResult{}, dbErr
	}
	e.Events.Publish("changed")
	return ProbeResult{
		ID:       node.ID,
		DelayMS:  delay,
		ProbedAt: now,
		OK:       delay != nil,
		Error:    errMsg,
	}, nil
}

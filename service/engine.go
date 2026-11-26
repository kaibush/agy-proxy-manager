package service

import (
	"context"
	"fmt"
	"net"
	"sync"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
)

type Engine struct {
	Store    *model.Store
	Core     *Core
	Importer *Importer
	Jobs     *Jobs
	Ops      sync.Mutex
	quotaMu  sync.Mutex
	Events   *Events
	Remote   *ProfileRemoteControl
}

func NewEngine(store *model.Store) *Engine {
	core := &Core{Store: store}
	e := &Engine{Store: store, Core: core, Importer: &Importer{Store: store, Core: core}, Events: NewEvents()}
	e.Jobs = NewJobs(e)
	e.Remote = newProfileRemoteControl(e)
	return e
}
func (e *Engine) Mutate(fn func() error) error {
	if !e.Ops.TryLock() {
		return fmt.Errorf("another operation is running; retry after the current job finishes")
	}
	defer e.Ops.Unlock()
	err := fn()
	if err == nil {
		e.Events.Publish("changed")
	}
	return err
}
func (e *Engine) Configure(cfg common.Config) error {
	return e.Mutate(func() error {
		old, err := e.Store.Config()
		if err != nil {
			return err
		}
		cfg.ControllerSecret = old.ControllerSecret
		if err = cfg.Validate(); err != nil {
			return err
		}
		if e.Core.Ready() {
			return fmt.Errorf("stop the proxy before changing settings")
		}
		for _, address := range []string{net.JoinHostPort(cfg.ProxyBind, fmt.Sprint(cfg.Port)), net.JoinHostPort("127.0.0.1", fmt.Sprint(cfg.ControllerPort))} {
			listener, err := net.Listen("tcp", address)
			if err != nil {
				return fmt.Errorf("configured port is occupied by another service")
			}
			listener.Close()
		}
		if err = e.Store.SaveConfig(cfg); err != nil {
			return err
		}
		nodes, _ := e.Store.Nodes()
		if len(nodes) > 0 {
			if err = e.Core.Save(); err != nil {
				_ = e.Store.SaveConfig(old)
				return err
			}
		}
		return nil
	})
}
func (e *Engine) Import(ctx context.Context, input ImportInput) error {
	return e.Mutate(func() error { return e.Importer.Apply(ctx, input) })
}
func (e *Engine) Close() { e.Jobs.Close(); _ = e.Core.Stop(); e.Store.Close() }

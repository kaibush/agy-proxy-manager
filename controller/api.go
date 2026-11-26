package controller

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strconv"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"github.com/kaibush/agy-proxy-manager/service"
)

type API struct{ Engine *service.Engine }

func failure(c *gin.Context, err error) { c.JSON(http.StatusBadRequest, gin.H{"error": err.Error()}) }
func (a *API) Status(c *gin.Context) {
	nodes, _ := a.Engine.Store.Nodes()
	sources, _ := a.Engine.Store.Sources()
	verified := 0
	selected := ""
	for _, n := range nodes {
		if n.Status == "verified" {
			verified++
		}
		if n.Selected {
			selected = n.Key
		}
	}
	cfg, _ := a.Engine.Store.Config()
	var active int64
	a.Engine.Store.DB.Model(&model.Job{}).Where("status IN ?", []string{"queued", "running"}).Count(&active)
	c.JSON(200, gin.H{"version": common.Version, "running": a.Engine.Core.Ready(), "nodes": len(nodes), "sources": len(sources), "verified": verified, "selected": selected, "port": cfg.Port, "active_jobs": active})
}
func (a *API) Nodes(c *gin.Context) {
	nodes, err := a.Engine.Store.Nodes()
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, nodes)
}
func (a *API) Node(c *gin.Context) {
	var n model.Node
	if a.Engine.Store.DB.First(&n, "id = ?", c.Param("id")).Error != nil {
		c.JSON(404, gin.H{"error": "node not found"})
		return
	}
	n.HydrateProtocol()
	var attempts []model.Attempt
	_ = json.Unmarshal([]byte(n.Attempts), &attempts)
	c.JSON(200, gin.H{"node": n, "attempts": attempts})
}
func (a *API) ProbeNode(c *gin.Context) {
	result, err := a.Engine.ProbeNode(c.Request.Context(), c.Param("id"))
	if err != nil {
		if errors.Is(err, service.ErrNodeNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
			return
		}
		failure(c, err)
		return
	}
	c.JSON(http.StatusOK, result)
}
func (a *API) RemoveNode(c *gin.Context) {
	if err := a.Engine.Mutate(func() error { return a.Engine.Importer.RemoveNodes([]string{c.Param("id")}) }); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) RemoveNodes(c *gin.Context) {
	var input struct {
		IDs []string `json:"ids"`
	}
	if c.ShouldBindJSON(&input) != nil {
		failure(c, fmt.Errorf("invalid node selection"))
		return
	}
	if err := a.Engine.Mutate(func() error { return a.Engine.Importer.RemoveNodes(input.IDs) }); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Sources(c *gin.Context) {
	rows, err := a.Engine.Store.Sources()
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, rows)
}
func (a *API) Source(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id < 1 {
		failure(c, fmt.Errorf("invalid source ID"))
		return
	}
	detail, err := a.Engine.Importer.Detail(uint(id))
	if err != nil {
		if errors.Is(err, service.ErrSourceNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
			return
		}
		failure(c, err)
		return
	}
	c.JSON(200, detail)
}
func (a *API) Import(c *gin.Context) {
	var input service.ImportInput
	if err := c.ShouldBindJSON(&input); err != nil {
		failure(c, fmt.Errorf("invalid import payload"))
		return
	}
	if err := a.Engine.Import(c.Request.Context(), input); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) EditSource(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id < 1 {
		failure(c, fmt.Errorf("invalid source ID"))
		return
	}
	var input service.SourceEditInput
	if err := c.ShouldBindJSON(&input); err != nil {
		failure(c, fmt.Errorf("invalid source edit payload"))
		return
	}
	if err := a.Engine.Mutate(func() error { return a.Engine.Importer.Edit(c.Request.Context(), uint(id), input) }); err != nil {
		if errors.Is(err, service.ErrSourceNotFound) {
			c.JSON(http.StatusNotFound, gin.H{"error": err.Error()})
			return
		}
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Update(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id < 1 {
		failure(c, fmt.Errorf("invalid source ID"))
		return
	}
	if err = a.Engine.Mutate(func() error { return a.Engine.Importer.Update(c.Request.Context(), uint(id)) }); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Remove(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	if err != nil || id < 1 {
		failure(c, fmt.Errorf("invalid source ID"))
		return
	}
	if err = a.Engine.Mutate(func() error { return a.Engine.Importer.Remove(uint(id)) }); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Settings(c *gin.Context) {
	cfg, err := a.Engine.Store.Config()
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, cfg)
}
func (a *API) SaveSettings(c *gin.Context) {
	var cfg common.Config
	if c.ShouldBindJSON(&cfg) != nil {
		failure(c, fmt.Errorf("invalid settings"))
		return
	}
	if err := a.Engine.Configure(cfg); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Switch(c *gin.Context) {
	if err := a.Engine.Mutate(func() error { return a.Engine.Core.Switch(c.Param("id")) }); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Start(c *gin.Context) {
	if err := a.Engine.Mutate(a.Engine.Core.Start); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Stop(c *gin.Context) {
	if err := a.Engine.Mutate(a.Engine.Core.Stop); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) Jobs(c *gin.Context) {
	var jobs []model.Job
	a.Engine.Store.DB.Order("created_at DESC").Limit(100).Find(&jobs)
	for i := range jobs {
		jobs[i].Hydrate()
	}
	c.JSON(200, jobs)
}
func (a *API) Job(c *gin.Context) {
	var job model.Job
	if a.Engine.Store.DB.First(&job, "id = ?", c.Param("id")).Error != nil {
		c.JSON(404, gin.H{"error": "job not found"})
		return
	}
	job.Hydrate()
	c.JSON(200, gin.H{"job": job, "items": job.Items()})
}
func (a *API) Submit(c *gin.Context) {
	var input service.JobInput
	if c.ShouldBindJSON(&input) != nil {
		failure(c, fmt.Errorf("invalid task"))
		return
	}
	job, err := a.Engine.Jobs.Submit(input)
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(202, job)
}
func (a *API) Cancel(c *gin.Context) {
	if err := a.Engine.Jobs.Cancel(c.Param("id")); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) RemoveJob(c *gin.Context) {
	if err := a.Engine.Jobs.Remove(c.Param("id")); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) ClearJobs(c *gin.Context) {
	count, err := a.Engine.Jobs.ClearFinished()
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true, "deleted": count})
}
func (a *API) Events(c *gin.Context) {
	c.Header("Content-Type", "text/event-stream")
	c.Header("Cache-Control", "no-cache")
	c.Header("X-Accel-Buffering", "no")
	ch, unsubscribe := a.Engine.Events.Subscribe()
	defer unsubscribe()
	ticker := time.NewTicker(15 * time.Second)
	defer ticker.Stop()
	c.Writer.WriteHeader(200)
	c.Writer.Flush()
	for {
		select {
		case <-c.Request.Context().Done():
			return
		case event := <-ch:
			_, _ = fmt.Fprintf(c.Writer, "event: changed\ndata: %s\n\n", common.JSON(event))
			c.Writer.Flush()
		case <-ticker.C:
			_, _ = fmt.Fprint(c.Writer, ": heartbeat\n\n")
			c.Writer.Flush()
		}
	}
}

func (a *API) Slots(c *gin.Context) {
	rows, err := a.Engine.Store.Slots()
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, rows)
}
func (a *API) SaveSlots(c *gin.Context) {
	var rows []model.Slot
	if c.ShouldBindJSON(&rows) != nil || rows == nil {
		failure(c, fmt.Errorf("expected slot array"))
		return
	}
	if err := a.Engine.SetSlots(rows); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}
func (a *API) AssignSlots(c *gin.Context) {
	if err := a.Engine.AssignSlots(); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}

func (a *API) ProfileStatuses(c *gin.Context) {
	rows, err := a.Engine.ProfileStatuses(c.Request.Context())
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, rows)
}

func (a *API) ProfileRemoteControl(c *gin.Context) {
	var input service.RemoteControlInput
	if c.ShouldBindJSON(&input) != nil {
		failure(c, fmt.Errorf("无效的远程服务请求"))
		return
	}
	status, err := a.Engine.Remote.Apply(c.Request.Context(), c.Param("name"), c.Param("action"), input)
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, status)
}

func (a *API) SelectSlot(c *gin.Context) {
	var input struct {
		Node string `json:"node"`
	}
	if c.ShouldBindJSON(&input) != nil {
		failure(c, fmt.Errorf("invalid node selection"))
		return
	}
	if err := a.Engine.SelectSlot(c.Param("name"), input.Node); err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, gin.H{"ok": true})
}

func (a *API) ProfileUsages(c *gin.Context) {
	rows, err := a.Engine.ProfileUsages(c.Request.Context())
	if err != nil {
		failure(c, err)
		return
	}
	c.JSON(200, rows)
}

func (a *API) ProfileQuota(c *gin.Context) {
	row, err := a.Engine.ProfileQuota(c.Request.Context(), c.Param("name"))
	if err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, row)
}

func (a *API) SavedProfileQuota(c *gin.Context) {
	row, err := a.Engine.SavedProfileQuota(c.Param("name"))
	if err != nil {
		c.JSON(400, gin.H{"error": err.Error()})
		return
	}
	c.JSON(200, row)
}

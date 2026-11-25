package service

import (
	"context"
	"encoding/json"
	"fmt"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
)

type Events struct {
	mu      sync.Mutex
	clients map[chan string]bool
}

func NewEvents() *Events { return &Events{clients: map[chan string]bool{}} }
func (e *Events) Subscribe() (chan string, func()) {
	e.mu.Lock()
	defer e.mu.Unlock()
	ch := make(chan string, 1)
	e.clients[ch] = true
	return ch, func() { e.mu.Lock(); delete(e.clients, ch); e.mu.Unlock() }
}
func (e *Events) Publish(kind string) {
	e.mu.Lock()
	defer e.mu.Unlock()
	for ch := range e.clients {
		select {
		case ch <- kind:
		default:
		}
	}
}

type JobInput struct {
	Profile     string   `json:"profile"`
	Type        string   `json:"type"`
	IDs         []string `json:"ids"`
	SourceID    uint     `json:"source_id"`
	Model       string   `json:"model"`
	Concurrency int      `json:"concurrency"`
}
type task struct {
	job    model.Job
	input  JobInput
	ctx    context.Context
	cancel context.CancelFunc
}
type Jobs struct {
	e       *Engine
	ctx     context.Context
	cancel  context.CancelFunc
	queue   chan task
	mu      sync.Mutex
	cancels map[string]context.CancelFunc
	wg      sync.WaitGroup
}

func NewJobs(e *Engine) *Jobs {
	ctx, cancel := context.WithCancel(context.Background())
	j := &Jobs{e: e, ctx: ctx, cancel: cancel, queue: make(chan task, 32), cancels: map[string]context.CancelFunc{}}
	j.wg.Add(1)
	go j.loop()
	return j
}
func (j *Jobs) Submit(input JobInput) (model.Job, error) {
	if input.Type != "test" && input.Type != "probe" && input.Type != "best" {
		return model.Job{}, fmt.Errorf("invalid job type")
	}
	cfg, err := j.e.Store.Config()
	if err != nil {
		return model.Job{}, err
	}
	if input.Model == "" {
		input.Model = cfg.Model
	}
	if input.Type != "probe" && input.Model == "" {
		return model.Job{}, fmt.Errorf("configure or provide a model before testing")
	}
	if input.Type != "probe" {
		if input.Profile == "" {
			slots, _ := j.e.Store.Slots()
			root := os.Getenv("AGY_PROFILES_ROOT")
			if root == "" {
				root = "/var/lib/agy-profiles"
			}
			for _, slot := range slots {
				if os.Getenv("HOME") == filepath.Join(root, slot.Name) {
					input.Profile = slot.Name
					break
				}
			}
		}
		if _, err := j.profileHome(input.Profile); err != nil {
			return model.Job{}, err
		}
		if _, err := cfg.Executable("core"); err != nil {
			return model.Job{}, err
		}
		if _, err := cfg.Executable("agy"); err != nil {
			return model.Job{}, err
		}
	}
	if input.Concurrency == 0 {
		input.Concurrency = cfg.Jobs
	}
	if input.Concurrency < 1 || input.Concurrency > 8 {
		return model.Job{}, fmt.Errorf("concurrency must be 1–8")
	}
	nodes, err := j.targets(input.IDs, input.SourceID)
	if err != nil {
		return model.Job{}, err
	}
	if len(nodes) == 0 {
		return model.Job{}, fmt.Errorf("no nodes to test")
	}
	sources := distinctSources(nodes)
	initialItems := make([]model.JobItem, 0, len(nodes))
	for _, node := range nodes {
		initialItems = append(initialItems, model.JobItem{
			NodeID:       node.ID,
			Name:         node.Name,
			Subscription: node.Subscription,
			State:        "queued",
			DelayMS:      node.DelayMS,
		})
	}
	job := model.Job{
		ID:          common.RandomID()[:16],
		Type:        input.Type,
		Profile:     input.Profile,
		Status:      "queued",
		Total:       len(nodes),
		Model:       input.Model,
		Concurrency: input.Concurrency,
		SourcesJSON: common.JSON(sources),
		Sources:     sources,
		DetailsJSON: common.JSON(initialItems),
		CreatedAt:   time.Now().UTC(),
	}
	if err = j.e.Store.DB.Create(&job).Error; err != nil {
		return job, err
	}
	ctx, cancel := context.WithCancel(j.ctx)
	j.mu.Lock()
	j.cancels[job.ID] = cancel
	j.mu.Unlock()
	select {
	case j.queue <- task{job, input, ctx, cancel}:
		j.e.Events.Publish("job")
		return job, nil
	default:
		cancel()
		j.mu.Lock()
		delete(j.cancels, job.ID)
		j.mu.Unlock()
		j.e.Store.DB.Delete(&job)
		return job, fmt.Errorf("job queue is full")
	}
}
func distinctSources(nodes []model.Node) []string {
	seen := map[string]bool{}
	out := make([]string, 0)
	for _, n := range nodes {
		if n.Subscription != "" && !seen[n.Subscription] {
			seen[n.Subscription] = true
			out = append(out, n.Subscription)
		}
	}
	sort.Strings(out)
	return out
}
func (j *Jobs) targets(ids []string, sourceID uint) ([]model.Node, error) {
	nodes, err := j.e.Store.Nodes()
	if err != nil {
		return nil, err
	}
	if sourceID > 0 {
		filtered := make([]model.Node, 0, len(nodes))
		for _, node := range nodes {
			if node.SourceID == sourceID {
				filtered = append(filtered, node)
			}
		}
		nodes = filtered
	}
	if len(ids) == 0 {
		return nodes, nil
	}
	wanted := map[string]bool{}
	for _, id := range ids {
		wanted[id] = true
	}
	result := []model.Node{}
	for _, node := range nodes {
		if wanted[node.ID] {
			result = append(result, node)
			delete(wanted, node.ID)
		}
	}
	if len(wanted) > 0 {
		return nil, fmt.Errorf("one or more node IDs do not exist")
	}
	return result, nil
}
func (j *Jobs) Cancel(id string) error {
	j.mu.Lock()
	defer j.mu.Unlock()
	cancel, ok := j.cancels[id]
	if !ok {
		return fmt.Errorf("job is no longer running")
	}
	cancel()
	return nil
}

func (j *Jobs) Remove(id string) error {
	var job model.Job
	if err := j.e.Store.DB.First(&job, "id = ?", id).Error; err != nil {
		return fmt.Errorf("job not found")
	}
	if job.Status == "queued" || job.Status == "running" {
		return fmt.Errorf("cancel the task and wait for it to finish before deleting it")
	}
	if err := j.e.Store.DB.Delete(&job).Error; err != nil {
		return err
	}
	j.e.Events.Publish("job")
	return nil
}

func (j *Jobs) ClearFinished() (int64, error) {
	result := j.e.Store.DB.Where("status NOT IN ?", []string{"queued", "running"}).Delete(&model.Job{})
	if result.Error == nil {
		j.e.Events.Publish("job")
	}
	return result.RowsAffected, result.Error
}

func (j *Jobs) Close() { j.cancel(); j.wg.Wait() }
func (j *Jobs) loop() {
	defer j.wg.Done()
	for {
		select {
		case <-j.ctx.Done():
			return
		case t := <-j.queue:
			j.execute(t)
		}
	}
}
func (j *Jobs) execute(t task) {
	defer t.cancel()
	defer func() { j.mu.Lock(); delete(j.cancels, t.job.ID); j.mu.Unlock() }()
	job := t.job
	if t.ctx.Err() != nil {
		job.Status = "cancelled"
		now := time.Now().UTC()
		job.FinishedAt = &now
		j.e.Store.DB.Save(&job)
		j.e.Events.Publish("job")
		return
	}
	j.e.Ops.Lock()
	defer j.e.Ops.Unlock()
	job.Status = "running"
	j.e.Store.DB.Save(&job)
	j.e.Events.Publish("job")
	nodes, err := j.targets(t.input.IDs, t.input.SourceID)
	tracker := newJobTracker(j, &job, nodes)
	if err == nil {
		switch t.input.Type {
		case "test":
			err = j.test(t.ctx, tracker, nodes, t.input)
		case "probe":
			err = j.probe(t.ctx, tracker, nodes, t.input.Concurrency, true)
		case "best":
			err = j.best(t.ctx, tracker, nodes, t.input)
		}
	}
	now := time.Now().UTC()
	job.FinishedAt = &now
	job.Status = "succeeded"
	if err != nil {
		job.Status = "failed"
		job.Error = err.Error()
	}
	if t.ctx.Err() != nil {
		job.Status = "cancelled"
		job.Error = "cancelled by user"
	}
	tracker.finalize()
	j.e.Store.DB.Save(&job)
	j.e.Events.Publish("job")
}

type jobTracker struct {
	mu    sync.Mutex
	jobs  *Jobs
	job   *model.Job
	items []model.JobItem
	index map[string]int
}

func newJobTracker(jobs *Jobs, job *model.Job, nodes []model.Node) *jobTracker {
	items := make([]model.JobItem, 0, len(nodes))
	index := make(map[string]int, len(nodes))
	for i, n := range nodes {
		index[n.ID] = i
		items = append(items, model.JobItem{
			NodeID:       n.ID,
			Name:         n.Name,
			Subscription: n.Subscription,
			State:        "queued",
			DelayMS:      n.DelayMS,
		})
	}
	sources := distinctSources(nodes)
	job.Total = len(nodes)
	job.SourcesJSON = common.JSON(sources)
	job.Sources = sources
	job.DetailsJSON = common.JSON(items)
	return &jobTracker{jobs: jobs, job: job, items: items, index: index}
}

func (tr *jobTracker) markRunning(nodeID string) {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	if i, ok := tr.index[nodeID]; ok {
		tr.items[i].State = "running"
		tr.items[i].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
		tr.job.DetailsJSON = common.JSON(tr.items)
		tr.jobs.e.Store.DB.Model(&model.Job{}).Where("id = ?", tr.job.ID).Update("details", tr.job.DetailsJSON)
		tr.jobs.e.Events.Publish("changed")
	}
}

func (tr *jobTracker) record(nodeID string, fn func(*model.JobItem), advance bool, passed bool) {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	if i, ok := tr.index[nodeID]; ok {
		fn(&tr.items[i])
		tr.items[i].UpdatedAt = time.Now().UTC().Format(time.RFC3339)
	}
	if advance {
		tr.job.Completed++
		if passed {
			tr.job.Passed++
		}
	}
	tr.job.DetailsJSON = common.JSON(tr.items)
	tr.jobs.e.Store.DB.Save(tr.job)
	tr.jobs.e.Events.Publish("changed")
}

func (tr *jobTracker) resetCounts(total int) {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	tr.job.Total = total
	tr.job.Completed = 0
	tr.job.Passed = 0
	tr.job.DetailsJSON = common.JSON(tr.items)
	tr.jobs.e.Store.DB.Save(tr.job)
	tr.jobs.e.Events.Publish("changed")
}

func (tr *jobTracker) finalize() {
	tr.mu.Lock()
	defer tr.mu.Unlock()
	for i := range tr.items {
		if tr.items[i].State == "running" {
			tr.items[i].State = "cancelled"
		}
	}
	tr.job.DetailsJSON = common.JSON(tr.items)
}

type testResult struct {
	node     model.Node
	attempts []model.Attempt
	err      error
}

func (j *Jobs) test(ctx context.Context, tr *jobTracker, nodes []model.Node, input JobInput) error {
	work := make(chan model.Node)
	results := make(chan testResult, input.Concurrency)
	var wg sync.WaitGroup
	for range input.Concurrency {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for node := range work {
				tr.markRunning(node.ID)
				attempts, err := j.verify(ctx, node, input.Model, input.Profile)
				select {
				case results <- testResult{node, attempts, err}:
				case <-ctx.Done():
					return
				}
			}
		}()
	}
	go func() {
		defer close(work)
		for _, node := range nodes {
			select {
			case work <- node:
			case <-ctx.Done():
				return
			}
		}
	}()
	go func() { wg.Wait(); close(results) }()
	for result := range results {
		passed := len(result.attempts) == 2 && result.attempts[0].OK && result.attempts[1].OK
		status := "verified"
		errMsg := ""
		if !passed {
			status = "request_failed"
			if len(result.attempts) > 0 {
				status = result.attempts[len(result.attempts)-1].Status
			}
			if result.err != nil {
				status = "test_failed"
				errMsg = result.err.Error()
			}
		}
		now := time.Now().UTC()
		j.e.Store.DB.Model(&model.Node{}).Where("id = ?", result.node.ID).Updates(map[string]any{"status": status, "model": input.Model, "verified_profile": input.Profile, "checked_at": now, "attempts": common.JSON(result.attempts)})
		j.saveVerification(result.node.ID, input.Profile, input.Model, status, now)
		tr.record(result.node.ID, func(item *model.JobItem) {
			item.State = status
			item.OK = passed
			item.Error = errMsg
			item.Attempts = result.attempts
		}, true, passed)
	}
	return ctx.Err()
}
func (j *Jobs) verify(ctx context.Context, node model.Node, modelID, profile string) ([]model.Attempt, error) {
	home, err := j.profileHome(profile)
	if err != nil {
		return nil, err
	}
	cfg, err := j.e.Store.Config()
	if err != nil {
		return nil, err
	}
	core, err := cfg.Executable("core")
	if err != nil {
		return nil, err
	}
	agy, err := cfg.Executable("agy")
	if err != nil {
		return nil, err
	}
	all, err := j.e.Store.Nodes()
	if err != nil {
		return nil, err
	}
	byKey := map[string]model.Node{}
	for _, n := range all {
		byKey[n.Key] = n
	}
	required := []model.Node{}
	visiting := map[string]bool{}
	included := map[string]bool{}
	var include func(string) error
	include = func(key string) error {
		if visiting[key] {
			return fmt.Errorf("cyclic dialer dependency")
		}
		if included[key] {
			return nil
		}
		n, ok := byKey[key]
		if !ok {
			return fmt.Errorf("missing dialer dependency")
		}
		visiting[key] = true
		var raw map[string]any
		_ = json.Unmarshal([]byte(n.Raw), &raw)
		if dialer, ok := raw["dialer-proxy"].(string); ok && dialer != "" {
			if err := include(n.Subscription + " / " + dialer); err != nil {
				return err
			}
		}
		visiting[key] = false
		included[key] = true
		required = append(required, n)
		return nil
	}
	if err = include(node.Key); err != nil {
		return nil, err
	}
	dir, err := os.MkdirTemp(j.e.Store.Dir, "test-")
	if err != nil {
		return nil, err
	}
	defer os.RemoveAll(dir)
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, err
	}
	port := listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	cfg.ProxyBind = "127.0.0.1"
	data, err := j.e.Core.Config(required, cfg, node.Key, port, false)
	if err != nil {
		return nil, err
	}
	file := filepath.Join(dir, "config.yaml")
	if err = common.PrivateWrite(file, data); err != nil {
		return nil, err
	}
	coreCtx, stop := context.WithCancel(ctx)
	defer stop()
	cmd := exec.CommandContext(coreCtx, core, "-d", dir, "-f", file)
	if err = cmd.Start(); err != nil {
		return nil, fmt.Errorf("test proxy failed to start")
	}
	defer func() { stop(); _ = cmd.Wait() }()
	ready := false
	for range 100 {
		if ctx.Err() != nil {
			return nil, ctx.Err()
		}
		conn, err := net.DialTimeout("tcp", fmt.Sprintf("127.0.0.1:%d", port), 100*time.Millisecond)
		if err == nil {
			conn.Close()
			ready = true
			break
		}
		time.Sleep(50 * time.Millisecond)
	}
	if !ready {
		return nil, fmt.Errorf("test proxy startup timed out")
	}
	attempts := []model.Attempt{}
	for range 2 {
		if ctx.Err() != nil {
			return attempts, ctx.Err()
		}
		begin := time.Now()
		callCtx, cancel := context.WithTimeout(ctx, time.Duration(cfg.Timeout)*time.Second)
		request := exec.CommandContext(callCtx, agy, "--model", modelID, "--print-timeout", fmt.Sprintf("%ds", cfg.Timeout), "-p", "hi")
		request.Env = verificationEnvironment(cfg.Environment(port), home, port)
		output, err := request.CombinedOutput()
		elapsed := time.Since(begin).Seconds()
		status := "success"
		ok := err == nil && strings.TrimSpace(string(output)) != ""
		if !ok {
			status = "request_failed"
			if strings.Contains(string(output), "User location is not supported") {
				status = "location_restricted"
			}
			if callCtx.Err() != nil {
				status = "timeout"
			}
		}
		cancel()
		if len(output) > 16000 {
			output = output[len(output)-16000:]
		}
		attempts = append(attempts, model.Attempt{OK: ok, Status: status, Seconds: elapsed, Response: string(output)})
		if !ok {
			break
		}
	}
	return attempts, nil
}
func (j *Jobs) probe(ctx context.Context, tr *jobTracker, nodes []model.Node, concurrency int, countProgress bool) error {
	if err := j.e.Core.Start(); err != nil {
		return err
	}
	work := make(chan model.Node)
	results := make(chan struct {
		node model.Node
		ms   int
		err  error
	}, concurrency)
	var wg sync.WaitGroup
	for range concurrency {
		wg.Add(1)
		go func() {
			defer wg.Done()
			for n := range work {
				tr.markRunning(n.ID)
				ms, err := j.e.Core.Delay(ctx, n)
				select {
				case results <- struct {
					node model.Node
					ms   int
					err  error
				}{n, ms, err}:
				case <-ctx.Done():
					return
				}
			}
		}()
	}
	go func() {
		defer close(work)
		for _, n := range nodes {
			select {
			case work <- n:
			case <-ctx.Done():
				return
			}
		}
	}()
	go func() { wg.Wait(); close(results) }()
	for result := range results {
		now := time.Now().UTC()
		var ms *int
		if result.err == nil && result.ms > 0 {
			ms = &result.ms
		}
		j.e.Store.DB.Model(&model.Node{}).Where("id = ?", result.node.ID).Updates(map[string]any{"delay_ms": ms, "probed_at": now})
		errMsg := ""
		if result.err != nil {
			errMsg = result.err.Error()
		}
		tr.record(result.node.ID, func(item *model.JobItem) {
			item.DelayMS = ms
			item.OK = ms != nil
			if ms != nil {
				item.State = "reachable"
				item.Error = ""
			} else {
				item.State = "unreachable"
				item.Error = errMsg
			}
		}, countProgress, ms != nil)
	}
	return ctx.Err()
}
func (j *Jobs) best(ctx context.Context, tr *jobTracker, nodes []model.Node, input JobInput) error {
	if err := j.probe(ctx, tr, nodes, input.Concurrency, false); err != nil {
		return err
	}
	current, err := j.targets(input.IDs, input.SourceID)
	if err != nil {
		return err
	}
	nodes = nil
	for _, n := range current {
		if n.DelayMS != nil && *n.DelayMS > 0 {
			nodes = append(nodes, n)
		}
	}
	sort.SliceStable(nodes, func(a, b int) bool {
		av := nodes[a].Status == "verified" && nodes[a].Model == input.Model && nodes[a].VerifiedProfile == input.Profile
		bv := nodes[b].Status == "verified" && nodes[b].Model == input.Model && nodes[b].VerifiedProfile == input.Profile
		if av != bv {
			return av
		}
		return *nodes[a].DelayMS < *nodes[b].DelayMS
	})
	tr.resetCounts(len(nodes))
	for _, node := range nodes {
		tr.markRunning(node.ID)
		attempts, err := j.verify(ctx, node, input.Model, input.Profile)
		passed := err == nil && len(attempts) == 2 && attempts[0].OK && attempts[1].OK
		status := "request_failed"
		errMsg := ""
		if passed {
			status = "verified"
		} else if len(attempts) > 0 {
			status = attempts[len(attempts)-1].Status
		}
		if err != nil {
			status = "test_failed"
			errMsg = err.Error()
		}
		now := time.Now().UTC()
		j.e.Store.DB.Model(&model.Node{}).Where("id = ?", node.ID).Updates(map[string]any{"status": status, "model": input.Model, "verified_profile": input.Profile, "checked_at": now, "attempts": common.JSON(attempts)})
		j.saveVerification(node.ID, input.Profile, input.Model, status, now)
		tr.record(node.ID, func(item *model.JobItem) {
			item.State = status
			item.OK = passed
			item.Error = errMsg
			item.Attempts = attempts
		}, true, passed)
		if passed {
			if input.Profile != "" {
				slots, err := j.e.Store.Slots()
				if err != nil {
					return err
				}
				for i := range slots {
					if slots[i].Name == input.Profile {
						slots[i].Node = node.Key
						return j.e.setSlots(slots)
					}
				}
				return fmt.Errorf("profile endpoint no longer exists")
			}
			return j.e.Core.Switch(node.ID)
		}
		if ctx.Err() != nil {
			return ctx.Err()
		}
	}
	return fmt.Errorf("no candidate passed two AGY requests; current node was preserved")
}

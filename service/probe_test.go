package service

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
)

func TestProbeNodeMeasuresWithoutCreatingJobAndExtractsProtocol(t *testing.T) {
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = store.Close() })

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		switch {
		case r.URL.Path == "/version":
			_, _ = w.Write([]byte(`{"version":"test"}`))
		case strings.HasSuffix(r.URL.Path, "/delay"):
			if strings.Contains(r.URL.Path, "TimeoutNode") {
				w.WriteHeader(http.StatusGatewayTimeout)
				return
			}
			_, _ = w.Write([]byte(`{"delay":142}`))
		default:
			w.WriteHeader(http.StatusNotFound)
		}
	}))
	t.Cleanup(srv.Close)

	parsed, err := url.Parse(srv.URL)
	if err != nil {
		t.Fatal(err)
	}
	port, err := strconv.Atoi(parsed.Port())
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := store.Config()
	if err != nil {
		t.Fatal(err)
	}
	cfg.ControllerPort = port
	if err := store.SaveConfig(cfg); err != nil {
		t.Fatal(err)
	}

	e := NewEngine(store)
	t.Cleanup(e.Close)

	src := model.Source{Name: "SubA"}
	if err := store.DB.Create(&src).Error; err != nil {
		t.Fatal(err)
	}
	okNode := model.Node{
		ID:           "node-ok",
		SourceID:     src.ID,
		Key:          "SubA / FastNode",
		Name:         "FastNode",
		Subscription: "SubA",
		Raw:          `{"name":"FastNode","type":"VLESS","server":"secret.example","uuid":"secret-uuid"}`,
		Status:       "untested",
	}
	timeoutNode := model.Node{
		ID:           "node-timeout",
		SourceID:     src.ID,
		Key:          "SubA / TimeoutNode",
		Name:         "TimeoutNode",
		Subscription: "SubA",
		Raw:          `{"name":"TimeoutNode","type":"hysteria2","password":"secret-password"}`,
		Status:       "untested",
	}
	if err := store.DB.Create(&okNode).Error; err != nil {
		t.Fatal(err)
	}
	if err := store.DB.Create(&timeoutNode).Error; err != nil {
		t.Fatal(err)
	}

	// Verify protocol extraction does not leak raw secrets.
	nodes, err := store.Nodes()
	if err != nil || len(nodes) != 2 {
		t.Fatalf("unexpected nodes: %v %+v", err, nodes)
	}
	encoded, _ := json.Marshal(nodes)
	if strings.Contains(string(encoded), "secret-uuid") || strings.Contains(string(encoded), "secret-password") || strings.Contains(string(encoded), "secret.example") {
		t.Fatal("raw proxy secrets leaked into Node JSON")
	}
	protocols := map[string]string{}
	for _, n := range nodes {
		protocols[n.ID] = n.Protocol
	}
	if protocols["node-ok"] != "vless" || protocols["node-timeout"] != "hysteria2" {
		t.Fatalf("unexpected protocols: %+v", protocols)
	}

	// Probe reachable node.
	res, err := e.ProbeNode(context.Background(), "node-ok")
	if err != nil {
		t.Fatalf("ProbeNode failed: %v", err)
	}
	if !res.OK || res.DelayMS == nil || *res.DelayMS != 142 {
		t.Fatalf("unexpected probe result: %+v", res)
	}

	// Probe unreachable node: clears delay_ms without erroring out the request.
	resTimeout, err := e.ProbeNode(context.Background(), "node-timeout")
	if err != nil {
		t.Fatalf("ProbeNode timeout returned error: %v", err)
	}
	if resTimeout.OK || resTimeout.DelayMS != nil {
		t.Fatalf("expected timeout result with nil delay: %+v", resTimeout)
	}

	// Ensure no background Job was created.
	var jobCount int64
	store.DB.Model(&model.Job{}).Count(&jobCount)
	if jobCount != 0 {
		t.Fatalf("expected 0 jobs created by instant probe, got %d", jobCount)
	}

	// Missing node returns ErrNodeNotFound.
	if _, err := e.ProbeNode(context.Background(), "does-not-exist"); !errors.Is(err, ErrNodeNotFound) {
		t.Fatalf("expected ErrNodeNotFound, got %v", err)
	}
}

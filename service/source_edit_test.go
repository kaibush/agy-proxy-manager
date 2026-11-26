package service

import (
	"context"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/kaibush/agy-proxy-manager/model"
)

func TestSourceDetailAndEditPreservesVerificationsAndSlotBindings(t *testing.T) {
	e := fixture(t)
	ctx := context.Background()

	initialYAML := `proxies:
  - name: HK-01
    type: socks5
    server: 127.0.0.1
    port: 1080
  - name: Notice-Expire
    type: socks5
    server: 127.0.0.1
    port: 1081
`
	if err := e.Import(ctx, ImportInput{Name: "MainSub", Content: initialYAML}); err != nil {
		t.Fatalf("import failed: %v", err)
	}
	sources, err := e.Store.Sources()
	if err != nil || len(sources) != 1 {
		t.Fatalf("expected 1 source, got %+v (%v)", sources, err)
	}
	srcID := sources[0].ID

	nodes, err := e.Store.Nodes()
	if err != nil || len(nodes) != 2 {
		t.Fatalf("expected 2 nodes, got %d (%v)", len(nodes), err)
	}
	var hkNode model.Node
	for _, n := range nodes {
		if n.Name == "HK-01" {
			hkNode = n
		}
	}
	delay := 42
	now := time.Now().UTC()
	hkNode.Status = "verified"
	hkNode.DelayMS = &delay
	hkNode.CheckedAt = &now
	hkNode.VerifiedProfile = "agy1"
	if err := e.Store.DB.Save(&hkNode).Error; err != nil {
		t.Fatal(err)
	}
	if err := e.Store.DB.Create(&model.Verification{
		NodeID:    hkNode.ID,
		Profile:   "agy1",
		Model:     "fixture",
		Status:    "verified",
		CheckedAt: now,
	}).Error; err != nil {
		t.Fatal(err)
	}
	if err := e.Store.Select(hkNode.Key); err != nil {
		t.Fatal(err)
	}
	if err := e.Store.SaveSlots([]model.Slot{{Name: "agy1", Port: 7901, Node: hkNode.Key}}); err != nil {
		t.Fatal(err)
	}

	// 1. Inspect detail YAML
	detail, err := e.Importer.Detail(srcID)
	if err != nil {
		t.Fatalf("detail failed: %v", err)
	}
	if detail.Name != "MainSub" || detail.Count != 2 || !strings.Contains(detail.Content, "HK-01") {
		t.Fatalf("unexpected detail: %+v", detail)
	}

	// 2. Rename source AND add exclude_pattern to filter out Notice-Expire without re-importing content
	err = e.Importer.Edit(ctx, srcID, SourceEditInput{
		Name:           "PrimarySub",
		ExcludePattern: "Notice-",
	})
	if err != nil {
		t.Fatalf("edit rename+exclude failed: %v", err)
	}

	updatedNodes, err := e.Store.Nodes()
	if err != nil || len(updatedNodes) != 1 {
		t.Fatalf("expected 1 remaining node after exclude filter, got %+v (%v)", updatedNodes, err)
	}
	if updatedNodes[0].Key != "PrimarySub / HK-01" || updatedNodes[0].Status != "verified" || updatedNodes[0].DelayMS == nil || *updatedNodes[0].DelayMS != 42 {
		t.Fatalf("node state or rename not preserved: %+v", updatedNodes[0])
	}
	if len(updatedNodes[0].Verifications) != 1 || updatedNodes[0].Verifications[0].Profile != "agy1" {
		t.Fatalf("verifications not migrated on rename: %+v", updatedNodes[0].Verifications)
	}
	if got := e.Store.Selected(); got != "PrimarySub / HK-01" {
		t.Fatalf("default selected not updated on rename: %q", got)
	}
	slots, _ := e.Store.Slots()
	if len(slots) != 1 || slots[0].Node != "PrimarySub / HK-01" {
		t.Fatalf("slot binding not updated on rename: %+v", slots)
	}

	// 3. Edit by switching to a remote subscription URL with refresh=true
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = w.Write([]byte(`proxies:
  - name: HK-01
    type: socks5
    server: 127.0.0.1
    port: 1080
  - name: JP-02
    type: socks5
    server: 127.0.0.1
    port: 1082
`))
	}))
	defer srv.Close()

	err = e.Importer.Edit(ctx, srcID, SourceEditInput{
		Name:    "PrimarySub",
		URL:     srv.URL + "/sub.yaml",
		Refresh: true,
	})
	if err != nil {
		t.Fatalf("edit switch to remote URL failed: %v", err)
	}
	refreshedDetail, err := e.Importer.Detail(srcID)
	if err != nil {
		t.Fatal(err)
	}
	if !refreshedDetail.Remote || refreshedDetail.URL != srv.URL+"/sub.yaml" || refreshedDetail.Count != 2 {
		t.Fatalf("unexpected refreshed detail: %+v", refreshedDetail)
	}
	refreshedNodes, _ := e.Store.Nodes()
	var keptHK bool
	for _, n := range refreshedNodes {
		if n.Name == "HK-01" && n.Status == "verified" && n.DelayMS != nil && *n.DelayMS == 42 {
			keptHK = true
		}
	}
	if !keptHK {
		t.Fatalf("expected HK-01 verification to be preserved across refresh, got %+v", refreshedNodes)
	}
}

package router

import (
	"encoding/json"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
	"github.com/kaibush/agy-proxy-manager/service"
)

func TestSourceDetailAndEditEndpointsRequireAuthAndWork(t *testing.T) {
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	e := service.NewEngine(store)
	defer e.Close()
	app, err := New(e)
	if err != nil {
		t.Fatal(err)
	}
	tokenBytes, err := os.ReadFile(filepath.Join(store.Dir, "admin-token"))
	if err != nil {
		t.Fatal(err)
	}
	token := strings.TrimSpace(string(tokenBytes))

	src := model.Source{
		Name:           "Airport",
		URL:            "https://sub.example.test/secret-token",
		ExcludePattern: "Expire",
	}
	if err := store.DB.Create(&src).Error; err != nil {
		t.Fatal(err)
	}
	node := model.Node{
		ID:           "node0001",
		SourceID:     src.ID,
		Key:          "Airport / HK-01",
		Name:         "HK-01",
		Subscription: "Airport",
		Raw:          `{"name":"HK-01","type":"socks5","server":"127.0.0.1","port":1080}`,
		Status:       "verified",
	}
	if err := store.DB.Create(&node).Error; err != nil {
		t.Fatal(err)
	}

	// Unauthenticated GET/PUT must return 401
	for _, method := range []string{"GET", "PUT"} {
		req := httptest.NewRequest(method, "/api/sources/1", strings.NewReader(`{}`))
		rec := httptest.NewRecorder()
		app.ServeHTTP(rec, req)
		if rec.Code != 401 {
			t.Fatalf("unauthenticated %s /api/sources/1 expected 401, got %d", method, rec.Code)
		}
	}

	// Cross-origin PUT must return 403
	evil := httptest.NewRequest("PUT", "/api/sources/1", strings.NewReader(`{"name":"Hacked"}`))
	evil.Header.Set("Authorization", "Bearer "+token)
	evil.Header.Set("Origin", "https://evil.example")
	evilRec := httptest.NewRecorder()
	app.ServeHTTP(evilRec, evil)
	if evilRec.Code != 403 {
		t.Fatalf("cross-origin PUT expected 403, got %d", evilRec.Code)
	}

	// List endpoint still omits URL
	listReq := httptest.NewRequest("GET", "/api/sources", nil)
	listReq.Header.Set("Authorization", "Bearer "+token)
	listRec := httptest.NewRecorder()
	app.ServeHTTP(listRec, listReq)
	if listRec.Code != 200 || strings.Contains(listRec.Body.String(), "secret-token") {
		t.Fatalf("GET /api/sources should not expose URL in list view: %d %s", listRec.Code, listRec.Body.String())
	}

	// Detail endpoint returns URL, exclude_pattern, and reconstructed YAML content
	detailReq := httptest.NewRequest("GET", "/api/sources/1", nil)
	detailReq.Header.Set("Authorization", "Bearer "+token)
	detailRec := httptest.NewRecorder()
	app.ServeHTTP(detailRec, detailReq)
	if detailRec.Code != 200 {
		t.Fatalf("GET /api/sources/1 expected 200, got %d: %s", detailRec.Code, detailRec.Body.String())
	}
	var detail service.SourceDetail
	if err := json.Unmarshal(detailRec.Body.Bytes(), &detail); err != nil {
		t.Fatal(err)
	}
	if detail.URL != "https://sub.example.test/secret-token" || detail.ExcludePattern != "Expire" || !strings.Contains(detail.Content, "HK-01") {
		t.Fatalf("unexpected source detail response: %+v", detail)
	}

	// Unknown ID returns 404
	missReq := httptest.NewRequest("GET", "/api/sources/999", nil)
	missReq.Header.Set("Authorization", "Bearer "+token)
	missRec := httptest.NewRecorder()
	app.ServeHTTP(missRec, missReq)
	if missRec.Code != 404 {
		t.Fatalf("GET /api/sources/999 expected 404, got %d", missRec.Code)
	}
}

package router

import (
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
	"github.com/kaibush/agy-proxy-manager/service"
)

func TestDeletionEndpointsRequireAuthenticationAndPreserveActiveJobs(t *testing.T) {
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
	token, err := os.ReadFile(filepath.Join(store.Dir, "admin-token"))
	if err != nil {
		t.Fatal(err)
	}
	request := func(path, body string, authenticated bool, origin string, expected int) {
		t.Helper()
		req := httptest.NewRequest("DELETE", path, strings.NewReader(body))
		req.Header.Set("Content-Type", "application/json")
		if authenticated {
			req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
		}
		if origin != "" {
			req.Header.Set("Origin", origin)
		}
		result := httptest.NewRecorder()
		app.ServeHTTP(result, req)
		if result.Code != expected {
			t.Fatalf("DELETE %s returned %d: %s", path, result.Code, result.Body.String())
		}
	}
	for _, path := range []string{"/api/nodes/a", "/api/nodes", "/api/sources/1", "/api/jobs/done", "/api/jobs"} {
		request(path, `{}`, false, "", 401)
		request(path, `{}`, true, "https://evil.example", 403)
	}
	source := model.Source{Name: "example"}
	if err := store.DB.Create(&source).Error; err != nil {
		t.Fatal(err)
	}
	node := model.Node{ID: "a", SourceID: source.ID, Key: "example / A", Name: "A", Raw: `{}`, Status: "verified"}
	if err := store.DB.Create(&node).Error; err != nil {
		t.Fatal(err)
	}
	store.Select(node.Key)
	jobs := []model.Job{{ID: "done", Status: "succeeded"}, {ID: "old", Status: "interrupted"}, {ID: "active", Status: "running"}}
	if err := store.DB.Create(&jobs).Error; err != nil {
		t.Fatal(err)
	}
	request("/api/jobs/active", "", true, "", 400)
	request("/api/jobs/done", "", true, "", 200)
	request("/api/jobs", "", true, "", 200)
	var remaining []model.Job
	store.DB.Find(&remaining)
	if len(remaining) != 1 || remaining[0].ID != "active" {
		t.Fatal("task cleanup removed an active task")
	}
	for _, body := range []string{`{`, `{}`, `{"ids":[]}`, `{"ids":["a","missing"]}`} {
		request("/api/nodes", body, true, "", 400)
	}
	current, _ := store.Nodes()
	if len(current) != 1 || current[0].Status != "verified" {
		t.Fatal("rejected deletion or task cleanup changed a node")
	}
	request("/api/nodes", `{"ids":["a"]}`, true, "", 200)
	request("/api/nodes/a", "", true, "", 400)
	if err := store.DB.Create(&node).Error; err != nil {
		t.Fatal(err)
	}
	request("/api/nodes/a", "", true, "", 200)
	request("/api/sources/1", "", true, "", 200)
	current, _ = store.Nodes()
	sources, _ := store.Sources()
	if len(current) != 0 || len(sources) != 0 || store.Selected() != "" {
		t.Fatal("deletion endpoints left stale workspace state")
	}
}

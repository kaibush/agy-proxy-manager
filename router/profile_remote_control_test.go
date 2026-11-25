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

func TestRemoteControlEndpointsRequireAuthenticationAndValidPayload(t *testing.T) {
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
	for _, action := range []string{"start", "stop", "restart"} {
		path := "/api/slots/agy1/remote-control/" + action
		for _, tc := range []struct {
			auth         bool
			origin, body string
			code         int
		}{
			{false, "", `{"name":"test"}`, 401},
			{true, "https://evil.example", `{"name":"test"}`, 403},
			{true, "", `{`, 400},
			{true, "", `{"name":123}`, 400},
			{true, "", `{}`, 400}, // Unconfigured profile cannot reach systemctl.
		} {
			req := httptest.NewRequest("POST", path, strings.NewReader(tc.body))
			req.Header.Set("Content-Type", "application/json")
			if tc.auth {
				req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
			}
			if tc.origin != "" {
				req.Header.Set("Origin", tc.origin)
			}
			response := httptest.NewRecorder()
			app.ServeHTTP(response, req)
			if response.Code != tc.code {
				t.Fatalf("%s: got %d, body %s", action, response.Code, response.Body.String())
			}
		}
	}
}

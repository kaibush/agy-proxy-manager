package router

import (
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/kaibush/agy-proxy-manager/model"
	"github.com/kaibush/agy-proxy-manager/service"
)

func TestAuthenticationOriginsAndSPA(t *testing.T) {
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	cfg, _ := store.Config()
	listener, _ := net.Listen("tcp", "127.0.0.1:0")
	cfg.ControllerPort = listener.Addr().(*net.TCPAddr).Port
	listener.Close()
	store.SaveConfig(cfg)
	e := service.NewEngine(store)
	defer e.Close()
	app, err := New(e)
	if err != nil {
		t.Fatal(err)
	}
	server := httptest.NewServer(app)
	defer server.Close()
	client := server.Client()
	response, err := client.Get(server.URL + "/api/nodes")
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 401 {
		t.Fatal("unauthenticated nodes exposed")
	}
	token, _ := os.ReadFile(filepath.Join(store.Dir, "admin-token"))
	setup, _ := http.NewRequest("POST", server.URL+"/api/auth/setup", strings.NewReader(`{"username":"admin","password":"test-password-123","token":"`+strings.TrimSpace(string(token))+`"}`))
	setup.Header.Set("Content-Type", "application/json")
	response, err = client.Do(setup)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 200 {
		t.Fatal("setup failed")
	}
	request, _ := http.NewRequest("POST", server.URL+"/api/login", strings.NewReader(`{"username":"admin","password":"test-password-123"}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Origin", "https://evil.example")
	response, err = client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	response.Body.Close()
	if response.StatusCode != 403 {
		t.Fatal("cross-origin login allowed")
	}
	request.Header.Set("Origin", server.URL)
	response, err = client.Do(requestClone(request, token))
	if err != nil {
		t.Fatal(err)
	}
	cookie := response.Cookies()
	response.Body.Close()
	if response.StatusCode != 200 || len(cookie) != 1 || !cookie[0].HttpOnly || cookie[0].SameSite != http.SameSiteStrictMode {
		t.Fatal("session cookie controls missing")
	}
	request, _ = http.NewRequest("GET", server.URL+"/api/settings", nil)
	request.AddCookie(cookie[0])
	response, err = client.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	data, _ := io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || strings.Contains(string(data), cfg.ControllerSecret) {
		t.Fatal("settings leaked controller secret")
	}
	for _, tc := range []struct{ remote, prefix, base string }{
		{"127.0.0.1:1234", "/agy-proxy", "/agy-proxy/"},
		{"127.0.0.1:1234", "/agy-proxy/", "/agy-proxy/"},
		{"192.0.2.1:1234", "/agy-proxy", "/"},
		{"127.0.0.1:1234", `/bad"path`, "/"},
	} {
		req := httptest.NewRequest("GET", "/nodes", nil)
		req.RemoteAddr = tc.remote
		req.Header.Set("X-Forwarded-Prefix", tc.prefix)
		result := httptest.NewRecorder()
		app.ServeHTTP(result, req)
		if !strings.Contains(result.Body.String(), `<base href="`+tc.base+`" />`) {
			t.Fatalf("unexpected base for %+v", tc)
		}
	}
	response, err = client.Get(server.URL + "/nodes")
	if err != nil {
		t.Fatal(err)
	}
	data, _ = io.ReadAll(response.Body)
	response.Body.Close()
	if response.StatusCode != 200 || !strings.Contains(string(data), "AGY Proxy Manager") {
		t.Fatal("SPA deep link failed")
	}
}
func requestClone(previous *http.Request, token []byte) *http.Request {
	request, _ := http.NewRequest("POST", previous.URL.String(), strings.NewReader(`{"username":"admin","password":"test-password-123"}`))
	request.Header = previous.Header.Clone()
	return request
}

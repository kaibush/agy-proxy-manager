package middleware

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/kaibush/agy-proxy-manager/model"
	"golang.org/x/crypto/bcrypt"
)

func authFixture(t *testing.T) (*Auth, *gin.Engine, *model.Store, string) {
	t.Helper()
	store, err := model.Open(t.TempDir())
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { store.Close() })
	auth, err := NewAuth(store)
	if err != nil {
		t.Fatal(err)
	}
	return auth, authRoutes(auth), store, auth.token()
}
func authRoutes(a *Auth) *gin.Engine {
	gin.SetMode(gin.TestMode)
	r := gin.New()
	r.Use(OriginProtection())
	r.GET("/api/auth/status", a.Status)
	r.POST("/api/auth/setup", a.Setup)
	r.POST("/api/login", a.Login)
	r.GET("/api/private", a.Middleware(), func(c *gin.Context) { c.Status(200) })
	r.POST("/api/logout", a.Middleware(), a.Logout)
	return r
}
func authRequest(r *gin.Engine, method, path string, body any, headers map[string]string) *httptest.ResponseRecorder {
	data, _ := json.Marshal(body)
	req := httptest.NewRequest(method, path, strings.NewReader(string(data)))
	req.RemoteAddr = "127.0.0.1:12345"
	req.Header.Set("Content-Type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, v)
	}
	result := httptest.NewRecorder()
	r.ServeHTTP(result, req)
	return result
}
func setupBody(token string) map[string]string {
	return map[string]string{"username": "admin", "password": "unique-test-password-123", "token": token}
}
func TestAdministratorLifecycle(t *testing.T) {
	a, r, store, token := authFixture(t)
	if result := authRequest(r, "GET", "/api/auth/status", nil, nil); !strings.Contains(result.Body.String(), `"initialized":false`) {
		t.Fatal(result.Body.String())
	}
	if result := authRequest(r, "POST", "/api/auth/setup", setupBody("wrong"), nil); result.Code != 401 {
		t.Fatal(result.Code)
	}
	weak := setupBody(token)
	weak["password"] = "short"
	if result := authRequest(r, "POST", "/api/auth/setup", weak, nil); result.Code != 400 {
		t.Fatal(result.Code)
	}
	result := authRequest(r, "POST", "/api/auth/setup", setupBody(token), map[string]string{"X-Forwarded-Proto": "https"})
	if result.Code != 200 {
		t.Fatal(result.Body.String())
	}
	cookies := result.Result().Cookies()
	if len(cookies) != 1 || !cookies[0].HttpOnly || !cookies[0].Secure || cookies[0].SameSite != http.SameSiteStrictMode {
		t.Fatal("unsafe cookie")
	}
	var admin model.Administrator
	if err := store.DB.First(&admin, 1).Error; err != nil {
		t.Fatal(err)
	}
	if admin.PasswordHash == setupBody(token)["password"] || bcrypt.CompareHashAndPassword([]byte(admin.PasswordHash), []byte(setupBody(token)["password"])) != nil {
		t.Fatal("password not hashed")
	}
	cookieHeaders := map[string]string{"Cookie": cookies[0].Name + "=" + cookies[0].Value}
	if result := authRequest(r, "GET", "/api/private", nil, cookieHeaders); result.Code != 200 {
		t.Fatal(result.Code)
	}
	if result := authRequest(r, "POST", "/api/auth/setup", setupBody(token), nil); result.Code != 409 {
		t.Fatal("reinitialization allowed")
	}
	// Reload from the same directory, as on a service restart.
	restarted, err := NewAuth(store)
	if err != nil {
		t.Fatal(err)
	}
	restartedRoutes := authRoutes(restarted)
	if result := authRequest(restartedRoutes, "GET", "/api/auth/status", nil, nil); !strings.Contains(result.Body.String(), `"initialized":true`) {
		t.Fatal(result.Body.String())
	}
	if result := authRequest(restartedRoutes, "GET", "/api/private", nil, cookieHeaders); result.Code != 401 {
		t.Fatal("old session survived restart")
	}
	if result := authRequest(restartedRoutes, "POST", "/api/login", map[string]string{"token": token}, nil); result.Code != 401 {
		t.Fatal("token browser login still enabled")
	}
	good := map[string]string{"username": "admin", "password": setupBody(token)["password"]}
	login := authRequest(restartedRoutes, "POST", "/api/login", good, nil)
	if login.Code != 200 {
		t.Fatal(login.Body.String())
	}
	logoutCookie := login.Result().Cookies()[0]
	h := map[string]string{"Cookie": logoutCookie.Name + "=" + logoutCookie.Value}
	if result := authRequest(restartedRoutes, "POST", "/api/logout", nil, h); result.Code != 200 {
		t.Fatal(result.Code)
	}
	if result := authRequest(restartedRoutes, "GET", "/api/private", nil, h); result.Code != 401 {
		t.Fatal("logout did not revoke session")
	}
	if result := authRequest(r, "GET", "/api/private", nil, map[string]string{"Authorization": "Bearer " + token}); result.Code != 200 {
		t.Fatal("CLI bearer compatibility lost")
	}
	if err := a.Rotate(); err != nil {
		t.Fatal(err)
	}
	if result := authRequest(r, "GET", "/api/private", nil, map[string]string{"Authorization": "Bearer " + token}); result.Code != 401 {
		t.Fatal("old token not revoked")
	}
	data, err := os.ReadFile(filepath.Join(store.Dir, "admin-token"))
	if err != nil || strings.TrimSpace(string(data)) == token {
		t.Fatal("rotation failed")
	}
}
func TestSetupRaceAndOrigin(t *testing.T) {
	_, r, store, token := authFixture(t)
	if result := authRequest(r, "POST", "/api/auth/setup", setupBody(token), map[string]string{"Origin": "https://evil.example"}); result.Code != 403 {
		t.Fatal("cross-origin setup allowed")
	}
	codes := make(chan int, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			codes <- authRequest(r, "POST", "/api/auth/setup", setupBody(token), nil).Code
		}()
	}
	wg.Wait()
	close(codes)
	success, conflict := 0, 0
	for code := range codes {
		if code == 200 {
			success++
		}
		if code == 409 {
			conflict++
		}
	}
	var count int64
	store.DB.Model(&model.Administrator{}).Count(&count)
	if success != 1 || conflict != 1 || count != 1 {
		t.Fatalf("race: success=%d conflict=%d rows=%d", success, conflict, count)
	}
}
func TestLoginThrottlingAndUniformErrors(t *testing.T) {
	a, r, _, token := authFixture(t)
	if result := authRequest(r, "POST", "/api/auth/setup", setupBody(token), nil); result.Code != 200 {
		t.Fatal(result.Body.String())
	}
	a.limits = map[string]bucket{}
	var message string
	for i := 0; i < 8; i++ {
		user := "admin"
		if i%2 == 1 {
			user = "unknown"
		}
		result := authRequest(r, "POST", "/api/login", map[string]string{"username": user, "password": "wrong-password"}, map[string]string{"X-Forwarded-For": "192.0.2.10"})
		if result.Code != 401 {
			t.Fatal(result.Code)
		}
		if message == "" {
			message = result.Body.String()
		} else if message != result.Body.String() {
			t.Fatal("username enumeration")
		}
	}
	blocked := authRequest(r, "POST", "/api/login", nil, map[string]string{"X-Forwarded-For": "192.0.2.10"})
	if blocked.Code != 429 || blocked.Header().Get("Retry-After") == "" {
		t.Fatal("login brute-force not limited")
	}
	other := authRequest(r, "POST", "/api/login", map[string]string{"username": "admin", "password": setupBody(token)["password"]}, map[string]string{"X-Forwarded-For": "192.0.2.11"})
	if other.Code != 200 {
		t.Fatal("proxy collapsed all visitors into one IP")
	}
	req := httptest.NewRequest("GET", "/", nil)
	req.RemoteAddr = "192.0.2.99:1234"
	req.Header.Set("X-Forwarded-For", "192.0.2.10")
	c, _ := gin.CreateTestContext(httptest.NewRecorder())
	c.Request = req
	if clientIP(c) != "192.0.2.99" {
		t.Fatal("untrusted forwarding header accepted")
	}
	a.limits = map[string]bucket{"global": {count: 60, since: time.Now()}}
	if result := authRequest(r, "POST", "/api/login", nil, map[string]string{"X-Forwarded-For": "192.0.2.12"}); result.Code != 429 {
		t.Fatal("distributed attempts not limited")
	}
}

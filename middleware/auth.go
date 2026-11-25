package middleware

import (
	"crypto/subtle"
	"errors"
	"fmt"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/gin-gonic/gin"
	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
)

type session struct {
	expires     time.Time
	fingerprint string
}
type bucket struct {
	count int
	since time.Time
}
type Auth struct {
	store     *model.Store
	dummyHash []byte
	file      string
	mu        sync.Mutex
	sessions  map[string]session
	limits    map[string]bucket
}

func NewAuth(store *model.Store) (*Auth, error) {
	file := filepath.Join(store.Dir, "admin-token")
	if _, err := os.Stat(file); os.IsNotExist(err) {
		if err = common.PrivateWrite(file, []byte(common.RandomID()+"\n")); err != nil {
			return nil, err
		}
	}
	dummy, err := bcrypt.GenerateFromPassword([]byte(common.RandomID()), 12)
	if err != nil {
		return nil, err
	}
	return &Auth{store: store, dummyHash: dummy, file: file, sessions: map[string]session{}, limits: map[string]bucket{}}, nil
}
func (a *Auth) token() string {
	data, err := os.ReadFile(a.file)
	if err != nil {
		return ""
	}
	return strings.TrimSpace(string(data))
}
func same(a, b string) bool { return a != "" && subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }
func (a *Auth) Middleware() gin.HandlerFunc {
	return func(c *gin.Context) {
		token := a.token()
		bearer := strings.TrimPrefix(c.GetHeader("Authorization"), "Bearer ")
		if c.GetHeader("Authorization") != "" && same(token, bearer) {
			c.Next()
			return
		}
		value, err := c.Cookie("agy_session")
		if err == nil {
			a.mu.Lock()
			s, ok := a.sessions[value]
			a.mu.Unlock()
			if ok && time.Now().Before(s.expires) && same(s.fingerprint, token) {
				c.Next()
				return
			}
		}
		c.AbortWithStatusJSON(http.StatusUnauthorized, gin.H{"error": "authentication required"})
	}
}
func OriginProtection() gin.HandlerFunc {
	return func(c *gin.Context) {
		if c.Request.Method != "GET" && c.Request.Method != "HEAD" && c.Request.Method != "OPTIONS" {
			if origin := c.GetHeader("Origin"); origin != "" {
				u, err := url.Parse(origin)
				if err != nil || u.Host != c.Request.Host || (u.Scheme != "http" && u.Scheme != "https") {
					c.AbortWithStatusJSON(403, gin.H{"error": "cross-origin request rejected"})
					return
				}
			}
		}
		c.Next()
	}
}

// clientIP accepts forwarding information only from the local reverse proxy.
func clientIP(c *gin.Context) string {
	ip, _, _ := net.SplitHostPort(c.Request.RemoteAddr)
	if parsed := net.ParseIP(ip); parsed != nil && parsed.IsLoopback() {
		chain := strings.Split(c.GetHeader("X-Forwarded-For"), ",")
		if candidate := net.ParseIP(strings.TrimSpace(chain[len(chain)-1])); candidate != nil {
			return candidate.String()
		}
	}
	return ip
}
func (a *Auth) limited(c *gin.Context) bool {
	a.mu.Lock()
	defer a.mu.Unlock()
	now := time.Now()
	for k, v := range a.limits {
		if now.Sub(v.since) >= time.Minute {
			delete(a.limits, k)
		}
	}
	for _, key := range []string{"global", "ip:" + clientIP(c)} {
		b := a.limits[key]
		max := 8
		if key == "global" {
			max = 60
		}
		if b.count >= max {
			c.Header("Retry-After", "60")
			c.JSON(429, gin.H{"error": "登录尝试过于频繁，请一分钟后重试 / Too many attempts; retry in one minute"})
			return true
		}
	}
	for _, key := range []string{"global", "ip:" + clientIP(c)} {
		b := a.limits[key]
		if b.since.IsZero() {
			b.since = now
		}
		b.count++
		a.limits[key] = b
	}
	return false
}
func (a *Auth) administrator() (model.Administrator, error) {
	var admin model.Administrator
	err := a.store.DB.First(&admin, 1).Error
	return admin, err
}
func (a *Auth) Status(c *gin.Context) {
	_, err := a.administrator()
	if err != nil && !errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(503, gin.H{"error": "authentication storage unavailable"})
		return
	}
	c.JSON(200, gin.H{"initialized": err == nil})
}

var usernamePattern = regexp.MustCompile(`^[A-Za-z0-9_.-]{3,64}$`)

func (a *Auth) Setup(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	if a.limited(c) {
		return
	}
	var input struct {
		Username string `json:"username"`
		Password string `json:"password"`
		Token    string `json:"token"`
	}
	if c.ShouldBindJSON(&input) != nil {
		c.JSON(400, gin.H{"error": "invalid setup request"})
		return
	}
	_, err := a.administrator()
	if err == nil {
		c.JSON(409, gin.H{"error": "管理员已初始化 / Administrator already initialized"})
		return
	}
	if !errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(503, gin.H{"error": "authentication storage unavailable"})
		return
	}
	if !same(a.token(), input.Token) {
		c.JSON(401, gin.H{"error": "初始化令牌无效 / Invalid initialization token"})
		return
	}
	if !usernamePattern.MatchString(input.Username) || len(input.Password) < 12 || len(input.Password) > 72 {
		c.JSON(400, gin.H{"error": "账号须为 3–64 位字母、数字、点、下划线或短横线；密码须为 12–72 字节 / Invalid username or password length"})
		return
	}
	hash, err := bcrypt.GenerateFromPassword([]byte(input.Password), 12)
	if err != nil {
		c.JSON(500, gin.H{"error": "password hashing failed"})
		return
	}
	admin := model.Administrator{ID: 1, Username: input.Username, PasswordHash: string(hash), CreatedAt: time.Now()}
	if err = a.store.DB.Create(&admin).Error; err != nil {
		if _, readErr := a.administrator(); readErr == nil {
			c.JSON(409, gin.H{"error": "管理员已初始化 / Administrator already initialized"})
		} else {
			c.JSON(500, gin.H{"error": "initialization failed"})
		}
		return
	}
	a.issueSession(c)
}
func (a *Auth) Login(c *gin.Context) {
	c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 4096)
	if a.limited(c) {
		return
	}
	var input struct {
		Username string `json:"username"`
		Password string `json:"password"`
	}
	if c.ShouldBindJSON(&input) != nil {
		c.JSON(400, gin.H{"error": "invalid login request"})
		return
	}
	admin, err := a.administrator()
	if errors.Is(err, gorm.ErrRecordNotFound) {
		c.JSON(409, gin.H{"error": "请先初始化管理员 / Initialize the administrator first"})
		return
	}
	if err != nil {
		c.JSON(503, gin.H{"error": "authentication storage unavailable"})
		return
	}
	hash := []byte(admin.PasswordHash)
	if input.Username != admin.Username {
		hash = a.dummyHash
	}
	matched := bcrypt.CompareHashAndPassword(hash, []byte(input.Password)) == nil
	if !matched || input.Username != admin.Username {
		c.JSON(401, gin.H{"error": "账号或密码错误 / Invalid username or password"})
		return
	}
	a.issueSession(c)
}
func (a *Auth) issueSession(c *gin.Context) {
	id := common.RandomID()
	a.mu.Lock()
	now := time.Now()
	for k, s := range a.sessions {
		if now.After(s.expires) {
			delete(a.sessions, k)
		}
	}
	a.sessions[id] = session{expires: now.Add(8 * time.Hour), fingerprint: a.token()}
	a.mu.Unlock()
	ip, _, _ := net.SplitHostPort(c.Request.RemoteAddr)
	secure := c.Request.TLS != nil
	if parsed := net.ParseIP(ip); parsed != nil && parsed.IsLoopback() && c.GetHeader("X-Forwarded-Proto") == "https" {
		secure = true
	}
	http.SetCookie(c.Writer, &http.Cookie{Name: "agy_session", Value: id, Path: "/", HttpOnly: true, Secure: secure, SameSite: http.SameSiteStrictMode, MaxAge: 8 * 3600})
	c.JSON(200, gin.H{"ok": true})
}
func (a *Auth) Logout(c *gin.Context) {
	value, _ := c.Cookie("agy_session")
	a.mu.Lock()
	delete(a.sessions, value)
	a.mu.Unlock()
	http.SetCookie(c.Writer, &http.Cookie{Name: "agy_session", Path: "/", MaxAge: -1, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	c.JSON(200, gin.H{"ok": true})
}
func SecurityHeaders() gin.HandlerFunc {
	return func(c *gin.Context) {
		c.Header("X-Content-Type-Options", "nosniff")
		c.Header("X-Frame-Options", "DENY")
		c.Header("Referrer-Policy", "same-origin")
		c.Header("Content-Security-Policy", "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'")
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			c.Header("Cache-Control", "no-store")
		}
		c.Request.Body = http.MaxBytesReader(c.Writer, c.Request.Body, 8*1024*1024)
		c.Next()
	}
}
func (a *Auth) Rotate() error {
	a.mu.Lock()
	defer a.mu.Unlock()
	if err := common.PrivateWrite(a.file, []byte(common.RandomID()+"\n")); err != nil {
		return fmt.Errorf("failed to rotate access token")
	}
	a.sessions = map[string]session{}
	return nil
}

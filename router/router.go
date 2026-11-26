package router

import (
	"io/fs"
	"net"
	"net/http"
	"path"
	"regexp"
	"strings"

	"github.com/gin-gonic/gin"
	"github.com/kaibush/agy-proxy-manager/controller"
	"github.com/kaibush/agy-proxy-manager/middleware"
	"github.com/kaibush/agy-proxy-manager/service"
	"github.com/kaibush/agy-proxy-manager/web"
)

func New(engine *service.Engine) (*gin.Engine, error) {
	auth, err := middleware.NewAuth(engine.Store)
	if err != nil {
		return nil, err
	}
	gin.SetMode(gin.ReleaseMode)
	r := gin.New()
	r.Use(gin.Recovery(), middleware.SecurityHeaders(), middleware.OriginProtection())
	_ = r.SetTrustedProxies(nil)
	r.GET("/healthz", func(c *gin.Context) { c.JSON(200, gin.H{"ok": true}) })
	r.GET("/api/auth/status", auth.Status)
	r.POST("/api/auth/setup", auth.Setup)
	r.POST("/api/login", auth.Login)
	api := &controller.API{Engine: engine}
	group := r.Group("/api", auth.Middleware())
	group.POST("/logout", auth.Logout)
	group.GET("/status", api.Status)
	group.GET("/nodes", api.Nodes)
	group.GET("/nodes/:id", api.Node)
	group.DELETE("/nodes/:id", api.RemoveNode)
	group.DELETE("/nodes", api.RemoveNodes)
	group.POST("/nodes/:id/select", api.Switch)
	group.POST("/nodes/:id/probe", api.ProbeNode)
	group.GET("/sources", api.Sources)
	group.GET("/sources/:id", api.Source)
	group.POST("/sources", api.Import)
	group.PUT("/sources/:id", api.EditSource)
	group.POST("/sources/:id/update", api.Update)
	group.DELETE("/sources/:id", api.Remove)
	group.GET("/slots", api.Slots)
	group.GET("/slots/status", api.ProfileStatuses)
	group.GET("/slots/usage", api.ProfileUsages)
	group.PUT("/slots", api.SaveSlots)
	group.POST("/slots/assign", api.AssignSlots)
	group.GET("/slots/:name/quota", api.SavedProfileQuota)
	group.POST("/slots/:name/quota", api.ProfileQuota)
	group.POST("/slots/:name/select", api.SelectSlot)
	group.POST("/slots/:name/remote-control/:action", api.ProfileRemoteControl)
	group.GET("/settings", api.Settings)
	group.PUT("/settings", api.SaveSettings)
	group.POST("/proxy/start", api.Start)
	group.POST("/proxy/stop", api.Stop)
	group.GET("/jobs", api.Jobs)
	group.GET("/jobs/:id", api.Job)
	group.POST("/jobs", api.Submit)
	group.POST("/jobs/:id/cancel", api.Cancel)
	group.DELETE("/jobs/:id", api.RemoveJob)
	group.DELETE("/jobs", api.ClearJobs)
	group.GET("/events", api.Events)
	assets, err := fs.Sub(web.Assets, "dist")
	if err != nil {
		return nil, err
	}
	files := http.FileServer(http.FS(assets))
	r.NoRoute(func(c *gin.Context) {
		if strings.HasPrefix(c.Request.URL.Path, "/api/") {
			c.JSON(404, gin.H{"error": "endpoint not found"})
			return
		}
		if c.Request.Method != "GET" && c.Request.Method != "HEAD" {
			c.Status(405)
			return
		}
		name := strings.TrimPrefix(path.Clean(c.Request.URL.Path), "/")
		if name != "" {
			if file, err := assets.Open(name); err == nil {
				file.Close()
				files.ServeHTTP(c.Writer, c.Request)
				return
			}
		}
		index, err := fs.ReadFile(assets, "index.html")
		if err != nil {
			c.Data(200, "text/html; charset=utf-8", []byte("<html><title>AGY Proxy Manager</title><body>Frontend not built. Run npm ci and npm run build in web/ before compiling.</body></html>"))
			return
		}
		// Only a local reverse proxy may supply a base path. Keep root access working.
		base := "/"
		ip, _, _ := net.SplitHostPort(c.Request.RemoteAddr)
		prefix := c.GetHeader("X-Forwarded-Prefix")
		if parsed := net.ParseIP(ip); parsed != nil && parsed.IsLoopback() && regexp.MustCompile(`^(/[A-Za-z0-9_-]+)+/?$`).MatchString(prefix) {
			base = strings.TrimRight(prefix, "/") + "/"
		}
		index = []byte(strings.Replace(string(index), `<base href="/" />`, `<base href="`+base+`" />`, 1))
		c.Header("Cache-Control", "no-store")
		c.Data(200, "text/html; charset=utf-8", index)
	})
	return r, nil
}

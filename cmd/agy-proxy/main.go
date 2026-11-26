package main

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io"
	"log"
	"net"
	"net/http"
	"os"
	"os/exec"
	"os/signal"
	"path/filepath"
	"sort"
	"strings"
	"syscall"
	"text/tabwriter"
	"time"

	"github.com/kaibush/agy-proxy-manager/common"
	"github.com/kaibush/agy-proxy-manager/model"
	"github.com/kaibush/agy-proxy-manager/router"
	"github.com/kaibush/agy-proxy-manager/service"
)

type client struct{ dir, address string }

func (c client) request(method, path string, input any, output any) error {
	token, err := os.ReadFile(filepath.Join(c.dir, "admin-token"))
	if err != nil {
		return fmt.Errorf("manager is not initialized; run agy-proxy --web first")
	}
	var body io.Reader
	if input != nil {
		data, _ := json.Marshal(input)
		body = bytes.NewReader(data)
	}
	req, err := http.NewRequest(method, "http://"+c.address+"/api"+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+strings.TrimSpace(string(token)))
	req.Header.Set("Content-Type", "application/json")
	httpClient := &http.Client{Timeout: 60 * time.Second, Transport: &http.Transport{Proxy: nil}}
	resp, err := httpClient.Do(req)
	if err != nil {
		return fmt.Errorf("manager is offline; run agy-proxy --web or agy-proxy start")
	}
	defer resp.Body.Close()
	if resp.StatusCode >= 400 {
		var failure struct {
			Error string `json:"error"`
		}
		_ = json.NewDecoder(resp.Body).Decode(&failure)
		if failure.Error == "" {
			failure.Error = resp.Status
		}
		return fmt.Errorf("%s", failure.Error)
	}
	if output != nil {
		return json.NewDecoder(resp.Body).Decode(output)
	}
	return nil
}
func (c client) available() bool { return c.request("GET", "/status", nil, &map[string]any{}) == nil }
func (c client) background() error {
	if c.available() {
		return nil
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	logFile, err := os.OpenFile(filepath.Join(c.dir, "web.log"), os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0600)
	if err != nil {
		return err
	}
	defer logFile.Close()
	cmd := exec.Command(exe, "--data-dir", c.dir, "--listen", c.address, "--web")
	cmd.Stdout = logFile
	cmd.Stderr = logFile
	common.Detach(cmd)
	if err = cmd.Start(); err != nil {
		return err
	}
	_ = cmd.Process.Release()
	for range 100 {
		if c.available() {
			return nil
		}
		time.Sleep(100 * time.Millisecond)
	}
	return fmt.Errorf("background startup failed; inspect web.log")
}
func serve(dir, address string) error {
	listener, err := net.Listen("tcp", address)
	if err != nil {
		return err
	}
	defer listener.Close()
	store, err := model.Open(dir)
	if err != nil {
		return err
	}
	engine := service.NewEngine(store)
	defer engine.Close()
	app, err := router.New(engine)
	if err != nil {
		return err
	}
	_ = common.PrivateWrite(filepath.Join(store.Dir, "web-address"), []byte(address))
	nodes, _ := store.Nodes()
	if len(nodes) > 0 {
		if err = engine.Core.Start(); err != nil {
			log.Printf("Proxy startup: %v", err)
		}
	}
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	server := &http.Server{Handler: app, ReadHeaderTimeout: 10 * time.Second, IdleTimeout: 60 * time.Second, BaseContext: func(net.Listener) context.Context { return ctx }}
	defer stop()
	go func() {
		<-ctx.Done()
		shutdown, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if server.Shutdown(shutdown) != nil {
			_ = server.Close()
		}
	}()
	fmt.Printf("AGY Proxy Manager %s\nWeb: http://%s\nInitialization / CLI token file: %s\nUse 'agy-proxy token' for first-time setup; then sign in with your administrator account.\n", common.Version, address, filepath.Join(store.Dir, "admin-token"))
	err = server.Serve(listener)
	if err == http.ErrServerClosed {
		return nil
	}
	return err
}
func run() error {
	global := flag.NewFlagSet("agy-proxy", flag.ContinueOnError)
	dir := global.String("data-dir", common.DefaultDataDir(), "private application data directory")
	listen := global.String("listen", "", "Web listen address (default 127.0.0.1:7910)")
	web := global.Bool("web", false, "start Web dashboard and API")
	version := global.Bool("version", false, "show version")
	if err := global.Parse(os.Args[1:]); err != nil {
		return err
	}
	if *version {
		fmt.Println(common.Version)
		return nil
	}
	abs, err := filepath.Abs(*dir)
	if err != nil {
		return err
	}
	*dir = abs
	_ = os.MkdirAll(*dir, 0700)
	args := global.Args()
	address := *listen
	if address == "" {
		data, _ := os.ReadFile(filepath.Join(*dir, "web-address"))
		address = strings.TrimSpace(string(data))
		if address == "" {
			address = "127.0.0.1:7910"
		}
	}
	host, port, err := net.SplitHostPort(address)
	if err != nil {
		return fmt.Errorf("listen address must be host:port")
	}
	if host == "0.0.0.0" || host == "::" || host == "" {
		host = "127.0.0.1"
	}
	cli := client{*dir, net.JoinHostPort(host, port)}
	if *web || (len(args) > 0 && args[0] == "serve") {
		return serve(*dir, address)
	}
	if len(args) == 0 {
		fmt.Println("AGY Proxy Manager: --web | start | stop | status | quota | nodes | sources | import | test | probe | best | use | run | configure | install | token | admin-reset | migrate | import-clash")
		return nil
	}
	command := args[0]
	args = args[1:]
	if command == "health" {
		response, err := (&http.Client{Timeout: 3 * time.Second}).Get("http://" + cli.address + "/healthz")
		if err != nil {
			return err
		}
		response.Body.Close()
		if response.StatusCode != 200 {
			return fmt.Errorf("unhealthy")
		}
		return nil
	}
	if command == "admin-reset" {
		if conn, dialErr := net.DialTimeout("tcp", cli.address, 3*time.Second); dialErr == nil {
			conn.Close()
			return fmt.Errorf("stop the Web service before resetting the administrator")
		}
		store, err := model.Open(*dir)
		if err != nil {
			return err
		}
		defer store.Close()
		// Rotate first: a partial failure never leaves old bootstrap credentials valid.
		if err = common.PrivateWrite(filepath.Join(*dir, "admin-token"), []byte(common.RandomID()+"\n")); err != nil {
			return err
		}
		if err = store.DB.Delete(&model.Administrator{}, 1).Error; err != nil {
			return err
		}
		fmt.Println("Administrator reset. Restart the service, run 'agy-proxy token', and initialize a new account.")
		return nil
	}
	if command == "token" {
		data, err := os.ReadFile(filepath.Join(*dir, "admin-token"))
		if err != nil {
			return err
		}
		fmt.Print(string(data))
		return nil
	}
	if command == "migrate" || command == "import-clash" {
		if cli.available() {
			return fmt.Errorf("stop the Web service before migrating its data")
		}
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		from := flags.String("from", "", "source data directory")
		pattern := flags.String("exclude-pattern", "", "node exclusion regex")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"all": true, "json": true, "available": true})); err != nil {
			return err
		}
		if *from == "" && len(flags.Args()) > 0 {
			*from = flags.Args()[0]
		}
		store, err := model.Open(*dir)
		if err != nil {
			return err
		}
		engine := service.NewEngine(store)
		defer engine.Close()
		if command == "migrate" {
			err = engine.MigratePython(context.Background(), *from)
		} else {
			err = engine.ImportClash(context.Background(), *from, *pattern)
		}
		if err != nil {
			return err
		}
		nodes, _ := store.Nodes()
		fmt.Printf("Imported %d nodes\n", len(nodes))
		return nil
	}
	if command == "install" {
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		scope := flags.String("scope", "user", "user or system startup")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"all": true, "json": true, "available": true})); err != nil {
			return err
		}
		return service.InstallStartup(*dir, address, *scope)
	}
	if command == "start" || command == "run" {
		if err = cli.background(); err != nil {
			return err
		}
	}
	switch command {
	case "quota":
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		profile := flags.String("profile", "", "configured profile name (e.g. agy1)")
		asJSON := flags.Bool("json", false, "JSON output")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"json": true})); err != nil {
			return err
		}
		if *profile == "" && len(flags.Args()) == 1 {
			*profile = flags.Args()[0]
		}
		if *profile == "" {
			return fmt.Errorf("usage: agy-proxy quota --profile agy1 [--json]")
		}
		var row service.ProfileQuota
		if err = cli.request("POST", "/slots/"+*profile+"/quota", nil, &row); err != nil {
			return err
		}
		if *asJSON {
			data, _ := json.MarshalIndent(row, "", "  ")
			fmt.Println(string(data))
			return nil
		}
		fmt.Printf("%s · %s · %s\n刷新已请求，后端实时性未确认；读取于 %s\n", row.Name, row.Email, row.PlanTier, row.CheckedAt.Format(time.RFC3339))
		w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		fmt.Fprintln(w, "额度组\t剩余\t重置时间")
		keys := make([]string, 0, len(row.Quota))
		for key := range row.Quota {
			keys = append(keys, key)
		}
		sort.Strings(keys)
		for _, key := range keys {
			bucket := row.Quota[key]
			remaining := "—"
			if bucket.RemainingFraction != nil {
				remaining = fmt.Sprintf("%.2f%%", *bucket.RemainingFraction*100)
			} else if bucket.RemainingAmount != nil {
				remaining = fmt.Sprintf("%g", *bucket.RemainingAmount)
			}
			if bucket.Disabled {
				remaining = "不可用"
			}
			reset := bucket.ResetTime
			if strings.HasPrefix(reset, "1970-01-01") || reset == "" {
				reset = "—"
			}
			fmt.Fprintf(w, "%s\t%s\t%s\n", key, remaining, reset)
		}
		return w.Flush()
	case "start":
		return cli.request("POST", "/proxy/start", nil, nil)
	case "stop":
		return cli.request("POST", "/proxy/stop", nil, nil)
	case "nodes":
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		available := flags.Bool("available", false, "only AGY-verified nodes")
		asJSON := flags.Bool("json", false, "JSON output")
		if err = flags.Parse(args); err != nil {
			return err
		}
		var rows []model.Node
		if err = cli.request("GET", "/nodes", nil, &rows); err != nil {
			return err
		}
		filtered := []model.Node{}
		for _, n := range rows {
			if !*available || n.Status == "verified" {
				filtered = append(filtered, n)
			}
		}
		sort.SliceStable(filtered, func(i, j int) bool {
			if filtered[i].DelayMS == nil {
				return false
			}
			if filtered[j].DelayMS == nil {
				return true
			}
			return *filtered[i].DelayMS < *filtered[j].DelayMS
		})
		if *asJSON {
			data, _ := json.MarshalIndent(filtered, "", "  ")
			fmt.Println(string(data))
			return nil
		}
		w := tabwriter.NewWriter(os.Stdout, 0, 4, 2, ' ', 0)
		fmt.Fprintln(w, "ID\tNODE\tSTATUS\tDELAY\tSELECTED")
		for _, n := range filtered {
			delay := "—"
			if n.DelayMS != nil {
				delay = fmt.Sprintf("%d ms", *n.DelayMS)
			}
			selected := ""
			if n.Selected {
				selected = "*"
			}
			fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%s\n", n.ID, n.Key, n.Status, delay, selected)
		}
		return w.Flush()
	case "status", "sources":
		var value any
		if err = cli.request("GET", "/"+command, nil, &value); err != nil {
			return err
		}
		data, _ := json.MarshalIndent(value, "", "  ")
		fmt.Println(string(data))
		return nil
	case "use":
		if len(args) != 1 {
			return fmt.Errorf("use requires a node ID")
		}
		return cli.request("POST", "/nodes/"+args[0]+"/select", nil, nil)
	case "import":
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		name := flags.String("name", "", "source name")
		pattern := flags.String("exclude-pattern", "", "exclusion regex")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"all": true, "json": true, "available": true})); err != nil {
			return err
		}
		if len(flags.Args()) != 1 {
			return fmt.Errorf("import --name NAME URL_OR_FILE_OR_URI")
		}
		source := flags.Args()[0]
		input := service.ImportInput{Name: *name, ExcludePattern: *pattern}
		if strings.HasPrefix(source, "https://") || strings.HasPrefix(source, "http://") {
			input.URL = source
		} else if strings.Contains(source, "://") {
			input.Content = source
		} else {
			data, err := os.ReadFile(source)
			if err != nil {
				return err
			}
			input.Content = string(data)
		}
		return cli.request("POST", "/sources", input, nil)
	case "configure":
		var cfg common.Config
		if cli.available() {
			if err = cli.request("GET", "/settings", nil, &cfg); err != nil {
				return err
			}
		} else {
			store, e := model.Open(*dir)
			if e != nil {
				return e
			}
			cfg, e = store.Config()
			store.Close()
			if e != nil {
				return e
			}
		}
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		flags.StringVar(&cfg.Core, "core", cfg.Core, "Mihomo executable")
		flags.StringVar(&cfg.Agy, "agy", cfg.Agy, "AGY executable")
		flags.StringVar(&cfg.Model, "model", cfg.Model, "model ID")
		flags.StringVar(&cfg.ProxyBind, "proxy-bind", cfg.ProxyBind, "proxy listen IP")
		flags.IntVar(&cfg.Port, "port", cfg.Port, "proxy port")
		flags.IntVar(&cfg.ControllerPort, "controller-port", cfg.ControllerPort, "controller port")
		flags.IntVar(&cfg.Jobs, "jobs", cfg.Jobs, "test concurrency")
		flags.IntVar(&cfg.Timeout, "timeout", cfg.Timeout, "test timeout seconds")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"all": true, "json": true, "available": true})); err != nil {
			return err
		}
		if cli.available() {
			return cli.request("PUT", "/settings", cfg, nil)
		}
		store, err := model.Open(*dir)
		if err != nil {
			return err
		}
		engine := service.NewEngine(store)
		defer engine.Close()
		return engine.Configure(cfg)
	case "test", "probe", "best":
		flags := flag.NewFlagSet(command, flag.ContinueOnError)
		all := flags.Bool("all", false, "all nodes")
		jobs := flags.Int("jobs", 0, "parallel workers")
		modelID := flags.String("model", "", "model override")
		if err = flags.Parse(common.NormalizeFlags(args, map[string]bool{"all": true, "json": true, "available": true})); err != nil {
			return err
		}
		input := service.JobInput{Type: command, Model: *modelID, Concurrency: *jobs}
		if !*all {
			input.IDs = flags.Args()
		}
		if command == "test" && !*all && len(input.IDs) == 0 {
			var nodes []model.Node
			if err = cli.request("GET", "/nodes", nil, &nodes); err != nil {
				return err
			}
			for _, node := range nodes {
				if node.Selected {
					input.IDs = []string{node.ID}
					break
				}
			}
		}

		var job model.Job
		if err = cli.request("POST", "/jobs", input, &job); err != nil {
			return err
		}
		fmt.Println("Job:", job.ID)
		for {
			var rows []model.Job
			if err = cli.request("GET", "/jobs", nil, &rows); err != nil {
				return err
			}
			for _, row := range rows {
				if row.ID == job.ID {
					if row.Completed != job.Completed {
						job = row
						fmt.Printf("%d/%d completed; %d passed\n", row.Completed, row.Total, row.Passed)
					}
					if row.Status != "running" && row.Status != "queued" {
						fmt.Printf("%s: %d/%d passed\n", row.Status, row.Passed, row.Total)
						if row.Status != "succeeded" {
							return fmt.Errorf("job failed: %s", row.Error)
						}
						if command == "test" && row.Passed < row.Total {
							return &commandError{code: 2, message: "one or more nodes did not pass verification"}
						}

						return nil
					}
				}
			}
			time.Sleep(time.Second)
		}
	case "run":
		if err = cli.request("POST", "/proxy/start", nil, nil); err != nil {
			return err
		}
		var cfg common.Config
		if err = cli.request("GET", "/settings", nil, &cfg); err != nil {
			return err
		}
		agy, err := cfg.Executable("agy")
		if err != nil {
			return err
		}
		if len(args) > 0 && args[0] == "--" {
			args = args[1:]
		}
		hasModel := false
		for _, arg := range args {
			if arg == "--model" || strings.HasPrefix(arg, "--model=") {
				hasModel = true
			}
		}
		if !hasModel && cfg.Model != "" {
			args = append([]string{"--model", cfg.Model}, args...)
		}
		cmd := exec.Command(agy, args...)
		cmd.Env = cfg.Environment(cfg.Port)
		cmd.Stdin = os.Stdin
		cmd.Stdout = os.Stdout
		cmd.Stderr = os.Stderr
		return cmd.Run()
	default:
		return fmt.Errorf("unknown command: %s", command)
	}
}
func main() {
	if err := run(); err != nil {
		fmt.Fprintln(os.Stderr, "Error:", err)
		var command *commandError
		if errors.As(err, &command) {
			os.Exit(command.code)
		}
		var exit *exec.ExitError
		if errors.As(err, &exit) {
			os.Exit(exit.ExitCode())
		}
		os.Exit(1)
	}
}

type commandError struct {
	code    int
	message string
}

func (e *commandError) Error() string { return e.message }

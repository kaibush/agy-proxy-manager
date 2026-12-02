package service

import (
	"context"
	"database/sql"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"google.golang.org/protobuf/encoding/protowire"
)

type TokenUsage struct {
	Input      uint64 `json:"input"`
	Output     uint64 `json:"output"`
	CacheRead  uint64 `json:"cache_read"`
	CacheWrite uint64 `json:"cache_write"`
	Thinking   uint64 `json:"thinking"`
}
type ProfileUsage struct {
	Name   string `json:"name"`
	Status string `json:"status"`
	TokenUsage
	Files      int       `json:"files"`
	Records    int       `json:"records"`
	Measured   int       `json:"measured"`
	Missing    int       `json:"missing"`
	Duplicates int       `json:"duplicates"`
	Errors     int       `json:"errors"`
	CheckedAt  time.Time `json:"checked_at"`
}

// This is the local AGY SQLite/protobuf format, not a public billing API.
// CortexStepGeneratorMetadata.chat_model=1 -> ChatModelMetadata.usage=4.
// ModelUsageStats: input=2, output=3, cache_write=4, cache_read=5, thinking=9.
// Read only this canonical record, never sum both generator and step metadata.
func usageFields(data []byte, visit func(protowire.Number, protowire.Type, []byte, uint64)) error {
	for len(data) > 0 {
		num, typ, n := protowire.ConsumeTag(data)
		if n < 0 || num <= 0 {
			return fmt.Errorf("invalid usage metadata")
		}
		data = data[n:]
		var raw []byte
		var value uint64
		switch typ {
		case protowire.BytesType:
			raw, n = protowire.ConsumeBytes(data)
		case protowire.VarintType:
			value, n = protowire.ConsumeVarint(data)
		default:
			n = protowire.ConsumeFieldValue(num, typ, data)
		}
		if n < 0 {
			return fmt.Errorf("invalid usage field")
		}
		visit(num, typ, raw, value)
		data = data[n:]
	}
	return nil
}
func parseTokenUsage(data []byte) (TokenUsage, string, bool, error) {
	var total TokenUsage
	var messageID, responseID string
	var provider uint64
	present := false
	err := usageFields(data, func(n protowire.Number, t protowire.Type, b []byte, v uint64) {
		if t == protowire.BytesType {
			if n == 7 {
				messageID = string(b)
			}
			if n == 11 {
				responseID = string(b)
			}
		}
		if t != protowire.VarintType {
			return
		}
		switch n {
		case 2:
			total.Input = v
			present = true
		case 3:
			total.Output = v
			present = true
		case 4:
			total.CacheWrite = v
			present = true
		case 5:
			total.CacheRead = v
			present = true
		case 9:
			total.Thinking = v
			present = true
		case 6:
			provider = v
		}
	})
	if responseID != "" {
		messageID = responseID
	}
	if messageID != "" {
		messageID = strconv.FormatUint(provider, 10) + ":" + messageID
	}
	return total, messageID, present, err
}
func generatorUsage(data []byte) ([]byte, error) {
	var chat, usage []byte
	err := usageFields(data, func(n protowire.Number, t protowire.Type, b []byte, _ uint64) {
		if n == 1 && t == protowire.BytesType {
			chat = b
		}
	})
	if err != nil {
		return nil, err
	}
	err = usageFields(chat, func(n protowire.Number, t protowire.Type, b []byte, _ uint64) {
		if n == 4 && t == protowire.BytesType {
			usage = b
		}
	})
	return usage, err
}
func sqliteReadOnlyURI(file string) string {
	uriPath := strings.ReplaceAll(file, "\\", "/")
	if !strings.HasPrefix(uriPath, "/") {
		uriPath = "/" + uriPath
	}
	return "file://" + (&url.URL{Path: uriPath, RawQuery: "mode=ro&_pragma=busy_timeout(1000)"}).String()
}

func scanUsage(ctx context.Context, name, dir string) ProfileUsage {
	out := ProfileUsage{Name: name, Status: "available", CheckedAt: time.Now().UTC()}
	entries, err := os.ReadDir(dir)
	if err != nil {
		out.Status = "unavailable"
		return out
	}
	seen := map[string]bool{}
	for _, entry := range entries {
		if entry.IsDir() || entry.Type()&os.ModeSymlink != 0 || filepath.Ext(entry.Name()) != ".db" {
			continue
		}
		out.Files++
		file := filepath.Join(dir, entry.Name())
		db, err := sql.Open("sqlite", sqliteReadOnlyURI(file))
		if err != nil {
			out.Errors++
			continue
		}
		db.SetMaxOpenConns(1)
		rows, err := db.QueryContext(ctx, "SELECT idx, CASE WHEN length(data) <= 8388608 THEN data ELSE NULL END FROM gen_metadata ORDER BY idx")
		if err != nil {
			out.Errors++
			db.Close()
			continue
		}
		for rows.Next() {
			var idx int
			var data []byte
			if rows.Scan(&idx, &data) != nil {
				out.Errors++
				continue
			}
			out.Records++
			if data == nil {
				out.Errors++
				continue
			}
			raw, err := generatorUsage(data)
			if err != nil {
				out.Errors++
				continue
			}
			usage, id, present, err := parseTokenUsage(raw)
			if err != nil {
				out.Errors++
				continue
			}
			if !present {
				out.Missing++
				continue
			}
			if id != "" {
				if seen[id] {
					out.Duplicates++
					continue
				}
				seen[id] = true
			}
			out.Measured++
			out.Input += usage.Input
			out.Output += usage.Output
			out.CacheRead += usage.CacheRead
			out.CacheWrite += usage.CacheWrite
			out.Thinking += usage.Thinking
		}
		if rows.Err() != nil {
			out.Errors++
		}
		rows.Close()
		db.Close()
		if ctx.Err() != nil {
			out.Errors++
			break
		}
	}
	if out.Errors > 0 || out.Missing > 0 {
		out.Status = "partial"
	}
	if out.Measured == 0 {
		out.Status = "no_data"
		if out.Errors > 0 {
			out.Status = "unavailable"
		}
	}
	return out
}
func (e *Engine) ProfileUsages(ctx context.Context) ([]ProfileUsage, error) {
	slots, err := e.Store.Slots()
	if err != nil {
		return nil, err
	}
	root := os.Getenv("AGY_PROFILES_ROOT")
	if root == "" {
		root = "/var/lib/agy-profiles"
	}
	out := make([]ProfileUsage, 0, len(slots))
	ctx, cancel := context.WithTimeout(ctx, 15*time.Second)
	defer cancel()
	for _, s := range slots {
		if filepath.Base(s.Name) != s.Name || s.Name == "." || s.Name == ".." {
			continue
		}
		out = append(out, scanUsage(ctx, s.Name, filepath.Join(root, s.Name, ".gemini/antigravity-cli/conversations")))
	}
	return out, nil
}

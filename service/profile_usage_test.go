package service

import (
	"context"
	"database/sql"
	"google.golang.org/protobuf/encoding/protowire"
	"os"
	"path/filepath"
	"testing"
)

func usageNumber(b []byte, n protowire.Number, v uint64) []byte {
	return protowire.AppendVarint(protowire.AppendTag(b, n, protowire.VarintType), v)
}
func usageBytes(n protowire.Number, v []byte) []byte {
	return protowire.AppendBytes(protowire.AppendTag(nil, n, protowire.BytesType), v)
}
func TestLocalUsageCanonicalRecordsAndDeduplication(t *testing.T) {
	dir := t.TempDir()
	usage := usageNumber(nil, 2, 100)
	usage = usageNumber(usage, 3, 20)
	usage = usageNumber(usage, 5, 80)
	usage = usageNumber(usage, 9, 10)
	usage = append(usage, usageBytes(7, []byte("message-1"))...)
	record := usageBytes(1, usageBytes(4, usage))
	for _, name := range []string{"one.db", "cloned.db"} {
		db, err := sql.Open("sqlite", filepath.Join(dir, name))
		if err != nil {
			t.Fatal(err)
		}
		if _, err = db.Exec("CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)"); err != nil {
			t.Fatal(err)
		}
		db.Exec("CREATE TABLE steps (metadata BLOB)")
		db.Exec("INSERT INTO steps VALUES (?)", usageBytes(9, usage)) // mirror must not be counted
		db.Exec("INSERT INTO gen_metadata VALUES (1,?)", record)
		db.Exec("INSERT INTO gen_metadata VALUES (2,?)", usageBytes(1, nil))
		db.Close()
	}
	got := scanUsage(context.Background(), "agy1", dir)
	if got.Input != 100 || got.Output != 20 || got.CacheRead != 80 || got.Thinking != 10 || got.Measured != 1 || got.Duplicates != 1 || got.Missing != 2 || got.Status != "partial" {
		t.Fatalf("wrong aggregation: %+v", got)
	}
	// Input and cache must remain separate, and thinking must not be added to output.
	if _, _, _, err := parseTokenUsage([]byte{0xff}); err == nil {
		t.Fatal("malformed metadata accepted")
	}
	os.WriteFile(filepath.Join(dir, "broken.db"), []byte("invalid sqlite"), 0600)
	got = scanUsage(context.Background(), "agy1", dir)
	if got.Errors != 1 || got.Input != 100 {
		t.Fatalf("failed to preserve partial results: %+v", got)
	}
	if got := scanUsage(context.Background(), "agy2", filepath.Join(dir, "missing")); got.Status != "unavailable" {
		t.Fatal("missing profile reported as zero usage")
	}
	if got := scanUsage(context.Background(), "agy3", t.TempDir()); got.Status != "no_data" {
		t.Fatal("empty profile reported as measured")
	}
}

func TestSQLiteReadOnlyURIFormatting(t *testing.T) {
	if got := sqliteReadOnlyURI("/tmp/agy profile/one.db"); got != "file:///tmp/agy%20profile/one.db?mode=ro&_pragma=busy_timeout(1000)" {
		t.Fatalf("unexpected unix uri: %s", got)
	}
	if got := sqliteReadOnlyURI(`C:\Users\RUNNER~1\AppData\Local\Temp\one.db`); got != "file:///C:/Users/RUNNER~1/AppData/Local/Temp/one.db?mode=ro&_pragma=busy_timeout(1000)" {
		t.Fatalf("unexpected windows uri: %s", got)
	}
}

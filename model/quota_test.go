package model

import "testing"

func TestQuotaSnapshotSurvivesRestartAndReplacesLastResult(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	empty, err := s.QuotaSnapshot("agy1")
	if err != nil || empty != "" {
		t.Fatalf("missing snapshot: %q %v", empty, err)
	}
	if err = s.SaveQuotaSnapshot("agy1", `{"quota":{"remaining_fraction":0}}`); err != nil {
		t.Fatal(err)
	}
	if err = s.SaveQuotaSnapshot("agy2", `{"quota":{"remaining_fraction":1}}`); err != nil {
		t.Fatal(err)
	}
	if err = s.Close(); err != nil {
		t.Fatal(err)
	}
	s, err = Open(dir)
	if err != nil {
		t.Fatal(err)
	}
	defer s.Close()
	first, err := s.QuotaSnapshot("agy1")
	if err != nil || first != `{"quota":{"remaining_fraction":0}}` {
		t.Fatalf("lost snapshot: %q %v", first, err)
	}
	if err = s.SaveQuotaSnapshot("agy1", "updated"); err != nil {
		t.Fatal(err)
	}
	second, err := s.QuotaSnapshot("agy2")
	if err != nil || second != `{"quota":{"remaining_fraction":1}}` {
		t.Fatalf("profiles mixed: %q %v", second, err)
	}
	var count int64
	s.DB.Model(&QuotaSnapshot{}).Where("name = ?", "agy1").Count(&count)
	if count != 1 {
		t.Fatalf("expected replacement, got %d rows", count)
	}
}

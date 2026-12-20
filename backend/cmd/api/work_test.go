package main

import "testing"

func TestSchedule(t *testing.T) {
	const today = "2026-12-20"
	v := schedule{Status: "done"}
	if !v.normalize(today, false) || v.Completed != today {
		t.Fatal("missing completion")
	}
	v.Status = "doing"
	if !v.normalize(today, false) || v.Completed != "" {
		t.Fatal("reopening kept completion")
	}
	v.Status = "excluded"
	if v.normalize(today, false) || !v.normalize(today, true) {
		t.Fatal("exclusion scope")
	}
	v.Due = "2026-02-30"
	if v.normalize(today, true) {
		t.Fatal("invalid deadline")
	}
}

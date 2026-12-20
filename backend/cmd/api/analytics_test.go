package main

import (
	"strings"
	"testing"
)

func TestThresholds(t *testing.T) {
	for n, b := range map[int]string{39: "At Risk", 40: "Warning", 59: "Warning", 60: "Normal", 79: "Normal", 80: "Healthy"} {
		if current.band(n) != b {
			t.Error(n)
		}
	}
	x := evidence{Seats: 10, MAU: 12, Done: 2, Total: 2}
	if a := current.evaluate(x); a.Score == nil || *a.Score != 100 {
		t.Fatal(a)
	}
	x.MAU = -1
	if current.evaluate(x).Score != nil {
		t.Fatal("missing data scored")
	}
	x.MAU = 0
	x.Done = 0
	x.Overdue = 8
	x.ContactDays = 80
	x.LoginDays = 50
	if a := current.evaluate(x); a.Score == nil || *a.Score != 0 {
		t.Fatal(a)
	}
}
func TestCSV(t *testing.T) {
	const h = "customer_id,metric_date,dau,wau,mau,logins,last_login,features\n"
	const row = "c,2026-01-01,0,1,2,0,,{}\n"
	parse := func(s string) error { _, e := parseCSV(strings.NewReader(h+s), "c", "2026-01-02"); return e }
	if e := parse(row); e != nil {
		t.Fatal(e)
	}
	for _, v := range []string{row + row, strings.Replace(row, "0,1", "2,1", 1), strings.Replace(row, "{}", "null", 1), "x" + row, strings.Replace(row, "01-01", "01-02", 1)} {
		if parse(v) == nil {
			t.Fatal(v)
		}
	}
}

package main

import (
	"crypto/rand"
	"database/sql"
	"net/http"
	"net/http/httptest"
	"os"
	"testing"
)

func TestInput(t *testing.T) {
	v := input{Name: "テスト", Contact: "窓口", Email: "contact@example.test", Plan: "Team", Seats: 1, Status: "active", Start: "2026-01-01"}
	if !v.valid() {
		t.Fatal("valid input rejected")
	}
	for _, change := range []func(*input){
		func(x *input) { x.Email = "bad" },
		func(x *input) { x.Monthly = -1 },
		func(x *input) { x.Seats = 0 },
		func(x *input) { x.Status = "ended" },
		func(x *input) { x.Start = "2026-02-30" },
	} {
		x := v
		change(&x)
		if x.valid() {
			t.Error("invalid input accepted")
		}
	}
}
func TestThrottle(t *testing.T) {
	s := &service{}
	for i := 0; i < 10; i++ {
		if !s.allowed("demo", "local") {
			t.Fatal("early limit")
		}
	}
	if s.allowed("demo", "other") {
		t.Error("account not limited")
	}
}
func TestTenantBoundary(t *testing.T) {
	if os.Getenv("TEST_DEMO") != "1" {
		t.Skip("requires demo database")
	}
	db, err := sql.Open("postgres", "")
	if err != nil {
		t.Fatal(err)
	}
	defer db.Close()
	token := rand.Text()
	var id string
	if err = db.QueryRow("SELECT c.id FROM customers c JOIN organizations o ON o.id=c.organization_id WHERE o.code='demo' AND deleted_at IS NULL LIMIT 1").Scan(&id); err != nil {
		t.Fatal(err)
	}
	// Use a single connection and an uncommitted transaction to isolate the fixture.
	db.SetMaxOpenConns(1)
	if _, err = db.Exec("BEGIN"); err != nil {
		t.Fatal(err)
	}
	defer db.Exec("ROLLBACK")
	_, err = db.Exec(`WITH org AS (INSERT INTO organizations(code,name,timezone) VALUES($1,'test','UTC') RETURNING id),
 account AS (INSERT INTO users(email,name,password_hash) VALUES($2,'test','disabled') RETURNING id),
 member AS (INSERT INTO organization_members(organization_id,user_id,role,enabled) SELECT org.id,account.id,'Admin',true FROM org,account RETURNING id,organization_id)
 INSERT INTO sessions(organization_id,member_id,token_hash,expires_at) SELECT organization_id,id,$3,now()+interval '1 minute' FROM member`, rand.Text(), rand.Text()+"@example.test", digest(token))
	if err != nil {
		t.Fatal(err)
	}
	h := application(db)
	for path, want := range map[string]int{"auth/me": 200, "customers": 200, "customers/" + id: 404} {
		r := httptest.NewRequest("GET", "/api/v1/"+path, nil)
		r.AddCookie(&http.Cookie{Name: "session", Value: token})
		w := httptest.NewRecorder()
		h.ServeHTTP(w, r)
		if w.Code != want {
			t.Errorf("%s: %d", path, w.Code)
		}
		if path == "customers" && w.Body.String() != "{\"items\":[],\"total\":0,\"page\":1,\"page_size\":10}\n" {
			t.Error("unexpected list")
		}
	}
}

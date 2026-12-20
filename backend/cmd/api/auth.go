package main

import (
	"crypto/rand"
	"crypto/sha256"
	"database/sql"
	"os"
	"successhub/internal/password"

	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"

	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type user struct {
	ID   string `json:"id"`
	Org  string `json:"-"`
	Role string `json:"role"`
	Name string `json:"name"`
	CSRF string `json:"csrf"`
}
type service struct {
	db       *sql.DB
	mu       sync.Mutex
	attempts map[string]int
	reset    time.Time
}

func send(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(status)
	if v != nil {
		json.NewEncoder(w).Encode(v)
	}
}
func fail(w http.ResponseWriter, status int) {
	msg := map[int]string{400: "入力内容を確認してください", 401: "ログイン情報を確認してください", 403: "この操作は許可されていません", 404: "対象のデータが見つかりません", 409: "契約期間または登録内容が競合しています", 429: "しばらく待ってからお試しください", 500: "処理に失敗しました"}[status]
	send(w, status, map[string]string{"message": msg})
}
func decode(w http.ResponseWriter, r *http.Request, v any) bool {
	d := json.NewDecoder(http.MaxBytesReader(w, r.Body, 65536))
	d.DisallowUnknownFields()
	return d.Decode(v) == nil && d.Decode(new(any)) == io.EOF
}
func digest(s string) string { return fmt.Sprintf("%x", sha256.Sum256([]byte(s))) }
func (s *service) allowed(email, ip string) bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	if time.Now().After(s.reset) {
		s.reset = time.Now().Add(10 * time.Minute)
		s.attempts = map[string]int{}
	}
	if s.attempts[ip] >= 60 {
		return false
	}
	s.attempts[ip]++
	s.attempts[email]++
	return s.attempts[email] <= 10
}
func cookie(w http.ResponseWriter, value string, age int) {
	http.SetCookie(w, &http.Cookie{Name: "session", Value: value, Path: "/", HttpOnly: true, SameSite: http.SameSiteLaxMode, MaxAge: age, Secure: strings.HasPrefix(os.Getenv("APP_ORIGIN"), "https://")})
}
func (s *service) login(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Code            string `json:"organization_code"`
		Email, Password string
	}
	if !decode(w, r, &in) || in.Password == "" || len(in.Password) > 512 {
		fail(w, 400)
		return
	}
	ip, _, _ := net.SplitHostPort(r.RemoteAddr)
	email := strings.ToLower(strings.TrimSpace(in.Email))
	if !s.allowed(email, "ip:"+ip) {
		fail(w, 429)
		return
	}
	var u user
	var hash string
	err := s.db.QueryRowContext(r.Context(), `SELECT m.id,m.organization_id,m.role,u.name,u.password_hash FROM organization_members m JOIN users u ON m.user_id=u.id JOIN organizations o ON o.id=m.organization_id WHERE o.code=$1 AND u.email=$2 AND m.enabled`, in.Code, email).Scan(&u.ID, &u.Org, &u.Role, &u.Name, &hash)
	if err != nil && err != sql.ErrNoRows {
		fail(w, 500)
		return
	}
	if err == sql.ErrNoRows {
		hash = "$argon2id$v=19$m=65536,t=3,p=1$AAAAAAAAAAAAAAAAAAAAAA$invalid"
	}
	if !password.Verify(hash, in.Password) {
		if u.ID != "" {
			if _, e := s.db.ExecContext(r.Context(), "INSERT INTO audit_logs(organization_id,member_id,action,result) VALUES($1,$2,'login','denied')", u.Org, u.ID); e != nil {
				fail(w, 500)
				return
			}
		}
		fail(w, 401)
		return
	}
	s.mu.Lock()
	delete(s.attempts, email)
	s.mu.Unlock()
	token := rand.Text()
	old := ""
	if c, e := r.Cookie("session"); e == nil {
		old = digest(c.Value)
	}
	res, err := s.db.ExecContext(r.Context(), `WITH revoked AS (DELETE FROM sessions WHERE token_hash=$4 OR expires_at<=now()), audit AS (INSERT INTO audit_logs(organization_id,member_id,action,result) VALUES($1,$2,'login','ok')) INSERT INTO sessions(organization_id,member_id,token_hash,expires_at) SELECT $1,$2,$3,now()+interval '8 hours' FROM organization_members WHERE organization_id=$1 AND id=$2 AND enabled AND role=$5 FOR SHARE`, u.Org, u.ID, digest(token), old, u.Role)
	if err != nil {
		fail(w, 500)
		return
	}
	if n, e := res.RowsAffected(); e != nil || n != 1 {
		fail(w, 401)
		return
	}
	cookie(w, token, 28800)
	u.CSRF = digest("csrf:" + token)
	send(w, 200, u)
}
func trustedOrigin(origin string) bool {
	if configured := os.Getenv("APP_ORIGIN"); configured != "" {
		return origin == configured
	}
	return origin == "http://localhost:3000" || origin == "http://127.0.0.1:3000"
}
func application(db *sql.DB) http.Handler {
	s := &service{db: db}
	r := router(db.PingContext)
	r.Route("/api/v1", func(a chi.Router) {
		a.Use(func(next http.Handler) http.Handler {
			return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
				w.Header().Set("Cache-Control", "no-store")
				origin := r.Header.Get("Origin")
				if r.Method != "GET" && !trustedOrigin(origin) {
					fail(w, 403)
					return
				}
				next.ServeHTTP(w, r)
			})
		})
		a.Post("/auth/login", s.login)
		protected := func(fn func(http.ResponseWriter, *http.Request, user)) http.HandlerFunc {
			return func(w http.ResponseWriter, r *http.Request) {
				c, e := r.Cookie("session")
				if e != nil {
					fail(w, 401)
					return
				}
				var u user
				e = db.QueryRowContext(r.Context(), `SELECT m.id,m.organization_id,m.role,u.name FROM sessions s JOIN organization_members m ON m.id=s.member_id AND m.organization_id=s.organization_id JOIN users u ON u.id=m.user_id WHERE s.token_hash=$1 AND m.enabled AND expires_at>now()`, digest(c.Value)).Scan(&u.ID, &u.Org, &u.Role, &u.Name)
				if e == sql.ErrNoRows {
					fail(w, 401)
					return
				}
				if e != nil {
					fail(w, 500)
					return
				}
				u.CSRF = digest("csrf:" + c.Value)
				if r.Method != "GET" && r.Header.Get("X-CSRF-Token") != u.CSRF {
					fail(w, 403)
					return
				}
				fn(w, r, u)
			}
		}
		a.Get("/auth/me", protected(func(w http.ResponseWriter, r *http.Request, u user) { send(w, 200, u) }))
		a.Post("/auth/logout", protected(func(w http.ResponseWriter, r *http.Request, u user) {
			c, _ := r.Cookie("session")
			_, e := db.ExecContext(r.Context(), `WITH revoked AS (DELETE FROM sessions WHERE token_hash=$1) INSERT INTO audit_logs(organization_id,member_id,action,result) VALUES($2,$3,'logout','ok')`, digest(c.Value), u.Org, u.ID)
			if e != nil {
				fail(w, 500)
				return
			}
			cookie(w, "", -1)
			send(w, 204, nil)
		}))
		a.Get("/onboarding", protected(s.overview))
		a.Get("/customers/{id}/onboarding", protected(s.steps))
		a.Patch("/customers/{id}/onboarding/{stepId}", protected(s.stepChange))
		a.Get("/customers/{id}/activities", protected(s.timeline))
		a.Post("/customers/{id}/activities", protected(s.activityChange))
		a.Patch("/customers/{id}/activities/{activityId}", protected(s.activityChange))
		a.Delete("/customers/{id}/activities/{activityId}", protected(s.activityChange))
		a.Get("/tasks", protected(s.taskList))
		a.Post("/tasks", protected(s.taskChange))
		a.Patch("/tasks/{id}", protected(s.taskChange))
		a.Delete("/tasks/{id}", protected(s.taskChange))
		a.Get("/dashboard", protected(s.dashboard))
		a.Get("/usage", protected(s.usageSummary))
		a.Get("/customers/{id}/usage", protected(s.usage))
		a.Post("/customers/{id}/usage/import", protected(s.importCSV))
		a.Get("/customers/{id}/health-score", protected(s.health))
		a.Get("/settings", protected(s.admin))
		a.Patch("/settings", protected(s.admin))
		a.Get("/users", protected(s.admin))
		a.Post("/users", protected(s.admin))
		a.Patch("/users/{id}", protected(s.admin))
		a.Get("/members", protected(s.members))
		a.Get("/customers", protected(s.read))
		a.Get("/customers/{id}", protected(s.read))
		a.Post("/customers", protected(s.write))
		a.Patch("/customers/{id}", protected(s.write))
		a.Delete("/customers/{id}", protected(s.write))
	})
	return r
}

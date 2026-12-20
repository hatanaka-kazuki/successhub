package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/lib/pq"
	"net/http"
	"net/mail"
	"strings"
	"successhub/internal/password"
	"unicode/utf8"
)

func roleOK(role string) bool { return role == "Admin" || role == "Manager" || role == "Member" }
func conflict(w http.ResponseWriter, message string) {
	send(w, 409, map[string]string{"message": message})
}
func validName(name string) bool { return name != "" && utf8.RuneCountInString(name) <= 100 }

func (s *service) admin(w http.ResponseWriter, r *http.Request, u user) {
	if u.Role != "Admin" {
		fail(w, 403)
		return
	}
	settings := r.URL.Path == "/api/v1/settings"
	if r.Method == "GET" {
		query := `SELECT json_agg(json_build_object('id',m.id,'name',u.name,'email',u.email,'role',m.role,'enabled',m.enabled,
 'customers',(SELECT count(*) FROM customers c WHERE c.owner_id=m.id AND deleted_at IS NULL)) ORDER BY m.created_at,u.name)
 FROM organization_members m JOIN users u ON m.user_id=u.id WHERE m.organization_id=$1`
		if settings {
			query = "SELECT json_build_object('name',name,'code',code,'timezone',timezone) FROM organizations WHERE id=$1"
		}
		var raw json.RawMessage
		if e := s.db.QueryRowContext(r.Context(), query, u.Org).Scan(&raw); e != nil {
			fail(w, 500)
			return
		}
		send(w, 200, raw)
		return
	}
	// Serialize role changes so concurrent demotions cannot remove the last admin.
	tx, e := s.db.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500)
		return
	}
	defer tx.Rollback()
	var target string
	if e = tx.QueryRow("SELECT id FROM organizations WHERE id=$1 FOR UPDATE", u.Org).Scan(&target); e != nil {
		fail(w, 500)
		return
	}
	var authorized bool
	e = tx.QueryRow("SELECT EXISTS(SELECT FROM organization_members WHERE id=$1 AND organization_id=$2 AND enabled AND role='Admin')", u.ID, u.Org).Scan(&authorized)
	if e != nil {
		fail(w, 500)
		return
	}
	if !authorized {
		fail(w, 403)
		return
	}
	action, status := "settings.update", 200
	switch {
	case settings:
		var v struct{ Name string }
		if !decode(w, r, &v) || !validName(strings.TrimSpace(v.Name)) {
			fail(w, 400)
			return
		}
		_, e = tx.Exec("UPDATE organizations SET name=$1 WHERE id=$2", strings.TrimSpace(v.Name), u.Org)
	case r.Method == "POST":
		var v struct{ Name, Email, Role, Password string }
		if !decode(w, r, &v) {
			fail(w, 400)
			return
		}
		v.Name = strings.TrimSpace(v.Name)
		v.Email = strings.ToLower(strings.TrimSpace(v.Email))
		address, err := mail.ParseAddress(v.Email)
		if err != nil || address.Address != v.Email || len(v.Email) > 254 || !validName(v.Name) || !roleOK(v.Role) || utf8.RuneCountInString(strings.TrimSpace(v.Password)) < 16 || len(v.Password) > 512 {
			fail(w, 400)
			return
		}
		action, status = "member.create", 201
		e = tx.QueryRow(`WITH account AS (INSERT INTO users(name,email,password_hash) VALUES($1,$2,$3) RETURNING id)
 INSERT INTO organization_members(organization_id,user_id,role,enabled) SELECT $4,id,$5,true FROM account RETURNING id`, v.Name, v.Email, password.Hash(v.Password), u.Org, v.Role).Scan(&target)
		var pe *pq.Error
		if errors.As(e, &pe) && pe.Code == "23505" {
			conflict(w, "このメールアドレスは使用できません")
			return
		}
	default:
		var v struct {
			Role    *string
			Enabled *bool
		}
		if !decode(w, r, &v) || (v.Role == nil && v.Enabled == nil) || v.Role != nil && !roleOK(*v.Role) {
			fail(w, 400)
			return
		}
		var role string
		var enabled bool
		e = tx.QueryRow("SELECT id,role,enabled FROM organization_members WHERE organization_id=$1 AND id::text=$2 FOR UPDATE", u.Org, chi.URLParam(r, "id")).Scan(&target, &role, &enabled)
		if e == sql.ErrNoRows {
			fail(w, 404)
			return
		}
		if e != nil {
			fail(w, 500)
			return
		}
		oldRole, oldEnabled := role, enabled
		if v.Role != nil {
			role = *v.Role
		}
		if v.Enabled != nil {
			enabled = *v.Enabled
		}
		if oldRole == "Admin" && oldEnabled && (role != "Admin" || !enabled) {
			var other bool
			if e = tx.QueryRow("SELECT EXISTS(SELECT FROM organization_members WHERE organization_id=$1 AND id<>$2 AND role='Admin' AND enabled)", u.Org, target).Scan(&other); e != nil {
				fail(w, 500)
				return
			}
			if !other {
				conflict(w, "有効な Admin を最低1名残してください")
				return
			}
		}
		if !enabled {
			var assigned bool
			if e = tx.QueryRow(`SELECT EXISTS(SELECT FROM customers c WHERE c.organization_id=$1 AND c.deleted_at IS NULL AND (c.owner_id=$2 OR EXISTS(
 SELECT FROM customer_onboarding_steps t WHERE t.customer_id=c.id AND t.assignee_id=$2 AND t.status NOT IN ('done','excluded'))))`, u.Org, target).Scan(&assigned); e != nil {
				fail(w, 500)
				return
			}
			if assigned {
				conflict(w, "担当顧客と未完了の導入工程を別の担当者に変更してください")
				return
			}
		}
		action = "member.update"
		_, e = tx.Exec("UPDATE organization_members SET role=$1,enabled=$2 WHERE organization_id=$3 AND id=$4", role, enabled, u.Org, target)
		if e == nil && (oldRole != role || oldEnabled != enabled) {
			_, e = tx.Exec("DELETE FROM sessions WHERE organization_id=$1 AND member_id=$2", u.Org, target)
		}
	}
	if e == nil {
		_, e = tx.Exec("INSERT INTO audit_logs(organization_id,member_id,action,target_id,result) VALUES($1,$2,$3,$4,'ok')", u.Org, u.ID, action, target)
	}
	if e != nil || tx.Commit() != nil {
		fail(w, 500)
		return
	}
	send(w, status, map[string]string{"id": target})
}

package main

import (
	"database/sql"
	"encoding/json"
	"errors"
	"github.com/go-chi/chi/v5"
	"github.com/lib/pq"
	"net/http"
	"net/mail"
	"strconv"
	"strings"
	"time"
)

func (s *service) members(w http.ResponseWriter, r *http.Request, u user) {
	var data json.RawMessage
	err := s.db.QueryRowContext(r.Context(), `SELECT json_agg(json_build_object('id',m.id,'name',u.name) ORDER BY u.name) FROM organization_members m JOIN users u ON u.id=m.user_id WHERE m.organization_id=$1 AND enabled AND ($2!='Member' OR m.id=$3)`, u.Org, u.Role, u.ID).Scan(&data)
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, data)
}

const projection = `SELECT c.id,c.name,c.industry,c.employees,c.goal,c.challenges,c.notes,c.owner_id,u.name AS owner,
 p.name AS contact,p.email,p.phone,k.plan,k.status,k.starts_on,k.renews_on,k.ends_on,k.monthly_yen,k.seats,
 (SELECT round(100.0*count(*) FILTER(WHERE status='done')/nullif(count(*) FILTER(WHERE status!='excluded'),0)) FROM customer_onboarding_steps WHERE customer_id=c.id) AS progress,
 (SELECT json_agg(x) FROM (SELECT kind,subject,body,next_action,occurred_at FROM activities WHERE customer_id=c.id ORDER BY occurred_at DESC LIMIT 5)x) AS recent,
 (SELECT max(occurred_at)::date FROM activities WHERE customer_id=c.id AND kind!='internal') AS last_contact
 FROM customers c JOIN organization_members m ON m.id=c.owner_id JOIN users u ON m.user_id=u.id
 LEFT JOIN customer_contacts p ON p.customer_id=c.id AND p.is_primary
 LEFT JOIN LATERAL (SELECT * FROM contracts WHERE customer_id=c.id ORDER BY starts_on DESC LIMIT 1) k ON true
 WHERE c.organization_id=$1 AND c.deleted_at IS NULL AND ($2!='Member' OR c.owner_id=$3)`

func (s *service) read(w http.ResponseWriter, r *http.Request, u user) {
	var data json.RawMessage
	if id := chi.URLParam(r, "id"); id != "" {
		err := s.db.QueryRowContext(r.Context(), "SELECT row_to_json(x) FROM ("+projection+" AND c.id::text=$4)x", u.Org, u.Role, u.ID, id).Scan(&data)
		if err == sql.ErrNoRows {
			fail(w, 404)
			return
		}
		if err != nil {
			fail(w, 500)
			return
		}
		send(w, 200, data)
		return
	}
	q := r.URL.Query()
	order := map[string]string{"": "name", "name": "name", "-name": "name DESC", "monthly_yen": "monthly_yen", "-monthly_yen": "monthly_yen DESC", "renews_on": "renews_on", "-renews_on": "renews_on DESC"}[q.Get("sort")]
	page, size := 1, 10
	if q.Has("page") {
		page, _ = strconv.Atoi(q.Get("page"))
	}
	if q.Has("page_size") {
		size, _ = strconv.Atoi(q.Get("page_size"))
	}
	if page < 1 || page > 1000000 || size < 1 || size > 100 || order == "" {
		fail(w, 400)
		return
	}
	query := "WITH filtered AS (" + projection + ` AND strpos(lower(concat_ws(' ',c.name,p.name,p.email)),lower($4))>0
 AND ($5='' OR k.status=$5) AND ($6='' OR c.owner_id::text=$6) AND ($7='' OR k.plan=$7) AND ($8='' OR c.industry=$8))
 SELECT json_build_object('items',coalesce((SELECT json_agg(x) FROM (SELECT * FROM filtered ORDER BY ` + order + `,id LIMIT $9 OFFSET $10)x),'[]'),'total',(SELECT count(*) FROM filtered),'page',$11::int,'page_size',$9::int)`
	err := s.db.QueryRowContext(r.Context(), query, u.Org, u.Role, u.ID, q.Get("q"), q.Get("status"), q.Get("owner_id"), q.Get("plan"), q.Get("industry"), size, (page-1)*size, page).Scan(&data)
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, data)
}

type input struct {
	Name, Industry, Goal, Challenges, Notes, Contact, Email, Phone, Plan, Status string
	Employees, Seats                                                             int
	Owner                                                                        string `json:"owner_id"`
	Monthly                                                                      int64  `json:"monthly_yen"`
	Start                                                                        string `json:"starts_on"`
	Renew                                                                        string `json:"renews_on"`
	End                                                                          string `json:"ends_on"`
}

func validDate(d string) bool { _, e := time.Parse(time.DateOnly, d); return e == nil }
func (v input) valid() bool {
	a, e := mail.ParseAddress(v.Email)
	return e == nil && a.Address == v.Email && strings.TrimSpace(v.Name) != "" && strings.TrimSpace(v.Contact) != "" && strings.TrimSpace(v.Plan) != "" && v.Seats > 0 && v.Seats <= 2147483647 && v.Monthly >= 0 && v.Monthly <= 9007199254740991 && v.Employees >= 0 && v.Employees <= 2147483647 && validDate(v.Start) && (v.Renew == "" || validDate(v.Renew) && v.Renew >= v.Start) && (v.Status == "active" || v.Status == "draft" || v.Status == "cancelled" || v.Status == "ended" && validDate(v.End) && v.End > v.Start)
}
func (s *service) write(w http.ResponseWriter, r *http.Request, u user) {
	id := chi.URLParam(r, "id")
	create, del := r.Method == "POST", r.Method == "DELETE"
	if del && u.Role == "Member" {
		fail(w, 403)
		return
	}
	tx, e := s.db.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500)
		return
	}
	defer tx.Rollback()
	var v input
	var cid, today string
	if e = tx.QueryRow("SELECT current_date::text").Scan(&today); e != nil {
		fail(w, 500)
		return
	}
	if !create {
		var raw []byte
		e = tx.QueryRow("SELECT row_to_json(x) FROM ("+projection+" AND c.id::text=$4 FOR UPDATE OF c)x", u.Org, u.Role, u.ID, id).Scan(&raw)
		if e == sql.ErrNoRows {
			fail(w, 404)
			return
		}
		if e != nil || json.Unmarshal(raw, &v) != nil {
			fail(w, 500)
			return
		}
		e = tx.QueryRow("SELECT id FROM contracts WHERE customer_id=$1 ORDER BY starts_on DESC LIMIT 1", id).Scan(&cid)
		if e != nil {
			fail(w, 500)
			return
		}
	}
	old := v
	attempt := func(query string, args ...any) {
		if e == nil {
			_, e = tx.Exec(query, args...)
		}
	}
	if del {
		attempt("UPDATE customers SET deleted_at=now() WHERE id=$1", id)
		attempt(`UPDATE contracts SET status=CASE WHEN starts_on>=current_date THEN 'cancelled' ELSE 'ended' END,ends_on=CASE WHEN starts_on<current_date THEN current_date END WHERE customer_id=$1 AND status='active'`, id)
	} else {
		if !decode(w, r, &v) || !v.valid() {
			fail(w, 400)
			return
		}
		if v.Owner == "" {
			v.Owner = u.ID
		}
		if u.Role == "Member" && v.Owner != u.ID {
			fail(w, 403)
			return
		}
		var enabled bool
		if e = tx.QueryRow("SELECT EXISTS(SELECT FROM organization_members WHERE id::text=$1 AND organization_id=$2 AND enabled FOR SHARE)", v.Owner, u.Org).Scan(&enabled); e != nil {
			fail(w, 500)
			return
		}
		if !enabled {
			fail(w, 400)
			return
		}
		if create {
			e = tx.QueryRow("INSERT INTO customers(organization_id,owner_id,name) VALUES($1,$2,$3) RETURNING id", u.Org, v.Owner, v.Name).Scan(&id)
			attempt(`INSERT INTO customer_onboarding_steps(organization_id,customer_id,step_id,assignee_id,status)
 SELECT $1,$2,id,$3,'todo' FROM onboarding_steps WHERE template_id=(SELECT id FROM onboarding_templates WHERE organization_id=$1 ORDER BY version DESC LIMIT 1)`, u.Org, id, v.Owner)
		} else if old.Owner != v.Owner {
			attempt("UPDATE tasks SET assignee_id=$1 WHERE customer_id=$2 AND status!='done'", v.Owner, id)
			attempt("UPDATE customer_onboarding_steps SET assignee_id=$1 WHERE customer_id=$2 AND status!='done'", v.Owner, id)
		}
		attempt("UPDATE customers SET owner_id=$2,name=$3,industry=$4,employees=$5,goal=$6,challenges=$7,notes=$8 WHERE id=$1", id, v.Owner, v.Name, v.Industry, v.Employees, v.Goal, v.Challenges, v.Notes)
		attempt(`INSERT INTO customer_contacts(organization_id,customer_id,name,email,phone,is_primary) VALUES($1,$2,$3,$4,$5,true) ON CONFLICT(customer_id) WHERE is_primary DO UPDATE SET name=excluded.name,email=excluded.email,phone=excluded.phone`, u.Org, id, v.Contact, v.Email, v.Phone)
		if v.Status != "ended" {
			v.End = ""
		}
		if old.Status == "active" && old.Start < today && v.Status == "active" && (v.Plan != old.Plan || v.Monthly != old.Monthly || v.Seats != old.Seats) {
			attempt("UPDATE contracts SET status='ended',ends_on=current_date WHERE id=$1", cid)
			cid = ""
			v.Start = today
		}
		if cid == "" {
			attempt(`INSERT INTO contracts(organization_id,customer_id,plan,status,starts_on,renews_on,ends_on,monthly_yen,seats) VALUES($1,$2,$3,$4,$5,nullif($6,'')::date,nullif($7,'')::date,$8,$9)`, u.Org, id, v.Plan, v.Status, v.Start, v.Renew, v.End, v.Monthly, v.Seats)
		} else {
			attempt(`UPDATE contracts SET plan=$2,status=$3,starts_on=$4,renews_on=nullif($5,'')::date,ends_on=nullif($6,'')::date,monthly_yen=$7,seats=$8 WHERE id=$1`, cid, v.Plan, v.Status, v.Start, v.Renew, v.End, v.Monthly, v.Seats)
		}
	}
	if e == nil && !del {
		e = scoreCustomer(tx, u.Org, id)
	}
	attempt("INSERT INTO audit_logs(organization_id,member_id,action,target_id,result) VALUES($1,$2,$3,$4,'ok')", u.Org, u.ID, r.Method+" customer", id)
	if e == nil {
		e = tx.Commit()
	}
	if e != nil {
		var pe *pq.Error
		if errors.As(e, &pe) && pe.Code.Class() == "23" {
			fail(w, 409)
		} else {
			fail(w, 500)
		}
		return
	}
	if del {
		send(w, 204, nil)
		return
	}
	status := 200
	if create {
		status = 201
	}
	send(w, status, map[string]string{"id": id})
}

package main

import (
	"database/sql"
	"encoding/json"
	"net/http"
	"slices"
	"strings"
	"time"

	"github.com/go-chi/chi/v5"
)

const scope = ` c.organization_id=$1 AND ($2!='Member' OR c.owner_id=$3) AND c.deleted_at IS NULL `

func (s *service) rows(w http.ResponseWriter, r *http.Request, u user, query string, params ...any) {
	args := append([]any{u.Org, u.Role, u.ID}, params...)
	var rows json.RawMessage
	err := s.db.QueryRowContext(r.Context(), "SELECT coalesce(json_agg(x),'[]') FROM ("+query+") x", args...).Scan(&rows)
	if err != nil {
		fail(w, 500)
		return
	}
	send(w, 200, rows)
}

func (s *service) overview(w http.ResponseWriter, r *http.Request, u user) {
	s.rows(w, r, u, `SELECT c.id,c.name,c.owner_id,u.name AS owner,
 count(s.id) FILTER(WHERE s.status='done') AS done,
 count(s.id) FILTER(WHERE s.status!='excluded') AS total,
 round(100.0*count(s.id) FILTER(WHERE s.status='done')/nullif(count(s.id) FILTER(WHERE s.status!='excluded'),0)) AS progress,
 min(s.due_on) FILTER(WHERE s.status NOT IN ('done','excluded')) AS due_on,
 bool_or(s.status NOT IN ('done','excluded') AND s.due_on<current_date) AS overdue
 FROM customers c JOIN organization_members m ON m.id=c.owner_id JOIN users u ON u.id=m.user_id
 LEFT JOIN customer_onboarding_steps s ON s.customer_id=c.id WHERE `+scope+`
 GROUP BY c.id,u.name ORDER BY overdue DESC NULLS LAST,due_on,c.name`)
}

func (s *service) steps(w http.ResponseWriter, r *http.Request, u user) {
	s.rows(w, r, u, `SELECT s.step_id AS id,t.name,t.position,s.assignee_id,u.name AS assignee,s.status,s.due_on,s.completed_on,s.memo,
 coalesce(s.due_on<current_date AND s.status NOT IN ('done','excluded'),false) AS overdue
 FROM customers c JOIN customer_onboarding_steps s ON c.id=s.customer_id
 JOIN onboarding_steps t ON s.step_id=t.id JOIN organization_members m ON m.id=s.assignee_id JOIN users u ON u.id=m.user_id
 WHERE `+scope+` AND c.id::text=$4 ORDER BY t.position`, chi.URLParam(r, "id"))
}

func (s *service) timeline(w http.ResponseWriter, r *http.Request, u user) {
	s.rows(w, r, u, `SELECT a.id,a.member_id,u.name AS assignee,a.kind,a.occurred_at,a.subject,a.body,a.next_action
 FROM customers c JOIN activities a ON c.id=a.customer_id JOIN organization_members m ON m.id=a.member_id JOIN users u ON u.id=m.user_id
 WHERE `+scope+` AND c.id::text=$4 ORDER BY a.occurred_at DESC,a.created_at DESC`, chi.URLParam(r, "id"))
}

func (s *service) taskList(w http.ResponseWriter, r *http.Request, u user) {
	q := r.URL.Query()
	s.rows(w, r, u, `SELECT t.id,t.customer_id,c.name AS customer,t.title,t.priority,t.assignee_id,u.name AS assignee,t.status,t.due_on,t.completed_on,t.detail,
 coalesce(t.status!='done' AND t.due_on<current_date,false) AS overdue
 FROM customers c JOIN tasks t ON c.id=t.customer_id JOIN organization_members m ON m.id=t.assignee_id JOIN users u ON u.id=m.user_id
 WHERE `+scope+` AND ($4='' OR t.customer_id::text=$4) AND ($5='' OR t.status=$5)
 ORDER BY (t.status='done'),t.due_on,t.created_at DESC`, q.Get("customer_id"), q.Get("status"))
}

// Each change locks the parent first, serializing reassignment and deletion.
type change struct {
	tx                     *sql.Tx
	customer, owner, today string
}

func (s *service) modify(w http.ResponseWriter, r *http.Request, u user, customer, task, action string, apply func(*change) (string, int, error)) {
	tx, e := s.db.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500)
		return
	}
	defer tx.Rollback()
	a := change{tx: tx}
	e = tx.QueryRow(`SELECT c.id,c.owner_id,current_date::text FROM customers c WHERE `+scope+`
 AND (c.id::text=$4 OR EXISTS(SELECT FROM tasks t WHERE t.customer_id=c.id AND t.id::text=$5)) FOR UPDATE OF c`, u.Org, u.Role, u.ID, customer, task).Scan(&a.customer, &a.owner, &a.today)
	if e == sql.ErrNoRows {
		fail(w, 404)
		return
	}
	if e != nil {
		fail(w, 500)
		return
	}
	id, code, e := apply(&a)
	if e == sql.ErrNoRows {
		fail(w, 404)
		return
	}
	if e != nil {
		fail(w, 500)
		return
	}
	if code >= 400 {
		fail(w, code)
		return
	}
	_, e = tx.Exec("INSERT INTO audit_logs(organization_id,member_id,action,target_id,result) VALUES($1,$2,$3,$4,'ok')", u.Org, u.ID, r.Method+" "+action, id)
	if e == nil {
		e = scoreCustomer(tx, u.Org, a.customer)
	}
	if e != nil || tx.Commit() != nil {
		fail(w, 500)
		return
	}
	if code == 204 {
		send(w, 204, nil)
		return
	}
	send(w, code, map[string]string{"id": id})
}

type schedule struct {
	Status    string
	Assignee  string `json:"assignee_id"`
	Due       string `json:"due_on"`
	Completed string `json:"completed_on"`
}

func (v *schedule) normalize(today string, step bool) bool {
	if v.Due != "" && !validDate(v.Due) {
		return false
	}
	if v.Status == "done" {
		if v.Completed == "" {
			v.Completed = today
		}
		return validDate(v.Completed) && v.Completed <= today
	}
	v.Completed = ""
	return v.Status == "todo" || v.Status == "doing" || step && (v.Status == "paused" || v.Status == "excluded")
}
func (a *change) checkMember(id string, u user) (int, error) {
	if u.Role == "Member" && id != u.ID {
		return 403, nil
	}
	var valid bool
	e := a.tx.QueryRow("SELECT EXISTS(SELECT FROM organization_members WHERE organization_id=$1 AND id::text=$2 AND enabled FOR SHARE)", u.Org, id).Scan(&valid)
	if !valid {
		return 400, e
	}
	return 0, e
}
func (s *service) stepChange(w http.ResponseWriter, r *http.Request, u user) {
	s.modify(w, r, u, chi.URLParam(r, "id"), "", "step", func(a *change) (string, int, error) {
		id := chi.URLParam(r, "stepId")
		var v struct {
			schedule
			Memo string
		}
		var key string
		e := a.tx.QueryRow(`SELECT id,status,assignee_id,coalesce(due_on::text,''),coalesce(completed_on::text,''),coalesce(memo,'') FROM customer_onboarding_steps WHERE customer_id=$1 AND step_id::text=$2`, a.customer, id).Scan(&key, &v.Status, &v.Assignee, &v.Due, &v.Completed, &v.Memo)
		if e != nil {
			return "", 0, e
		}
		if !decode(w, r, &v) || !v.normalize(a.today, true) {
			return "", 400, nil
		}
		if code, e := a.checkMember(v.Assignee, u); code != 0 || e != nil {
			return "", code, e
		}
		_, e = a.tx.Exec(`UPDATE customer_onboarding_steps SET status=$2,assignee_id=$3,due_on=nullif($4,'')::date,completed_on=nullif($5,'')::date,memo=$6 WHERE id=$1`, key, v.Status, v.Assignee, v.Due, v.Completed, v.Memo)
		return key, 200, e
	})
}

type taskInput struct {
	schedule
	Customer                string `json:"customer_id"`
	Title, Priority, Detail string
}

func (s *service) taskChange(w http.ResponseWriter, r *http.Request, u user) {
	var v taskInput
	id := chi.URLParam(r, "id")
	if id == "" && !decode(w, r, &v) {
		fail(w, 400)
		return
	}
	s.modify(w, r, u, v.Customer, id, "task", func(a *change) (string, int, error) {
		if r.Method == "DELETE" {
			e := a.tx.QueryRow("DELETE FROM tasks WHERE customer_id=$1 AND id::text=$2 RETURNING id", a.customer, id).Scan(&id)
			return id, 204, e
		}
		if id != "" {
			e := a.tx.QueryRow(`SELECT customer_id,title,priority,status,assignee_id,coalesce(due_on::text,''),coalesce(completed_on::text,''),coalesce(detail,'') FROM tasks WHERE customer_id=$1 AND id::text=$2`, a.customer, id).Scan(&v.Customer, &v.Title, &v.Priority, &v.Status, &v.Assignee, &v.Due, &v.Completed, &v.Detail)
			if e != nil {
				return "", 0, e
			}
			if !decode(w, r, &v) || v.Customer != a.customer {
				return "", 400, nil
			}
		}
		if v.Assignee == "" {
			v.Assignee = a.owner
		}
		if v.Assignee != a.owner {
			return "", 403, nil
		}
		if !v.normalize(a.today, false) || strings.TrimSpace(v.Title) == "" || !slices.Contains([]string{"high", "medium", "low"}, v.Priority) {
			return "", 400, nil
		}
		if id == "" {
			e := a.tx.QueryRow(`INSERT INTO tasks(organization_id,customer_id,title,priority,status,assignee_id,due_on,completed_on,detail) VALUES($1,$2,$3,$4,$5,$6,nullif($7,'')::date,nullif($8,'')::date,$9) RETURNING id`, u.Org, a.customer, v.Title, v.Priority, v.Status, v.Assignee, v.Due, v.Completed, v.Detail).Scan(&id)
			return id, 201, e
		}
		_, e := a.tx.Exec(`UPDATE tasks SET title=$2,priority=$3,status=$4,due_on=nullif($5,'')::date,completed_on=nullif($6,'')::date,detail=$7,assignee_id=$8 WHERE id=$1`, id, v.Title, v.Priority, v.Status, v.Due, v.Completed, v.Detail, v.Assignee)
		return id, 200, e
	})
}

type activityInput struct {
	Member              string `json:"member_id"`
	Kind, Subject, Body string
	When                string `json:"occurred_at"`
	Next                string `json:"next_action"`
}

func (s *service) activityChange(w http.ResponseWriter, r *http.Request, u user) {
	id := chi.URLParam(r, "activityId")
	s.modify(w, r, u, chi.URLParam(r, "id"), "", "activity", func(a *change) (string, int, error) {
		if r.Method == "DELETE" {
			e := a.tx.QueryRow("DELETE FROM activities WHERE customer_id=$1 AND id::text=$2 RETURNING id", a.customer, id).Scan(&id)
			return id, 204, e
		}
		v := activityInput{Member: u.ID}
		if id != "" {
			var stamp time.Time
			e := a.tx.QueryRow(`SELECT member_id,kind,occurred_at,subject,coalesce(body,''),coalesce(next_action,'') FROM activities WHERE customer_id=$1 AND id::text=$2`, a.customer, id).Scan(&v.Member, &v.Kind, &stamp, &v.Subject, &v.Body, &v.Next)
			if e != nil {
				return "", 0, e
			}
			v.When = stamp.Format(time.RFC3339)
		}
		if !decode(w, r, &v) || strings.TrimSpace(v.Subject) == "" || !slices.Contains([]string{"email", "phone", "web", "visit", "inquiry", "internal"}, v.Kind) {
			return "", 400, nil
		}
		stamp, e := time.Parse(time.RFC3339, v.When)
		if e != nil || stamp.After(time.Now()) {
			return "", 400, nil
		}
		if code, e := a.checkMember(v.Member, u); code != 0 || e != nil {
			return "", code, e
		}
		if id == "" {
			e = a.tx.QueryRow(`INSERT INTO activities(organization_id,customer_id,member_id,kind,occurred_at,subject,body,next_action) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, u.Org, a.customer, v.Member, v.Kind, stamp, v.Subject, v.Body, v.Next).Scan(&id)
			return id, 201, e
		}
		_, e = a.tx.Exec(`UPDATE activities SET member_id=$2,kind=$3,occurred_at=$4,subject=$5,body=$6,next_action=$7 WHERE id=$1`, id, v.Member, v.Kind, stamp, v.Subject, v.Body, v.Next)
		return id, 200, e
	})
}

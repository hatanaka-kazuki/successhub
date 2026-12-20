package main

import (
	"database/sql"
	"encoding/json"
	"fmt"
	"github.com/go-chi/chi/v5"
	"log"
	"math"
	"net/http"
	"time"
)

var jst = time.FixedZone("JST", 9*3600)

type rules struct {
	version                             int
	weights                             [5]float64
	cutoffs                             [3]int
	loginDays, contactDays, latePenalty float64
}

var current = rules{1, [5]float64{30, 25, 20, 15, 10}, [3]int{80, 60, 40}, 30, 60, 5}

type evidence struct{ Seats, MAU, Done, Total, LoginDays, ContactDays, Overdue int }
type factor struct {
	Name   string   `json:"name"`
	Points *float64 `json:"points"`
	Max    float64  `json:"max"`
	Reason string   `json:"reason"`
}
type assessment struct {
	Score   *int     `json:"score"`
	Band    string   `json:"band"`
	Factors []factor `json:"factors"`
	Inputs  evidence `json:"inputs"`
}

func (r rules) band(n int) string {
	for i, t := range r.cutoffs {
		if n >= t {
			return []string{"Healthy", "Normal", "Warning"}[i]
		}
	}
	return "At Risk"
}
func (r rules) evaluate(x evidence) assessment {
	a := assessment{Inputs: x, Band: "未評価"}
	sum := 0.0
	known := true
	add := func(name string, ok bool, fraction float64, reason string) {
		limit := r.weights[len(a.Factors)]
		f := factor{Name: name, Max: limit, Reason: reason}
		if ok {
			value := limit * max(0, min(1, fraction))
			sum += value
			display := math.Round(value*100) / 100
			f.Points = &display
		} else {
			known = false
		}
		a.Factors = append(a.Factors, f)
	}
	usage := "前日の利用データなし"
	if x.Seats <= 0 {
		usage = "有効な契約席数なし"
	} else if x.MAU >= 0 {
		usage = fmt.Sprintf("MAU %d / %d 席", x.MAU, x.Seats)
	}
	add("ユーザー利用率", x.MAU >= 0 && x.Seats > 0, float64(x.MAU)/float64(max(1, x.Seats)), usage)
	progress := "対象工程なし"
	if x.Total > 0 {
		progress = fmt.Sprintf("%d / %d 工程完了", x.Done, x.Total)
	}
	add("導入進捗", x.Total > 0, float64(x.Done)/float64(max(1, x.Total)), progress)
	elapsed := func(name string, days int, limit float64) {
		reason := "記録なし"
		if days >= 0 {
			reason = fmt.Sprintf("%d 日前（%.0f 日で0点）", days, limit)
		}
		add(name, days >= 0, 1-float64(days)/limit, reason)
	}
	elapsed("最終ログイン", x.LoginDays, r.loginDays)
	elapsed("最終連絡", x.ContactDays, r.contactDays)
	add("タスク", true, 1-float64(x.Overdue)*r.latePenalty/r.weights[4], fmt.Sprintf("期限超過 %d 件", x.Overdue))
	if known {
		n := int(math.Round(sum))
		a.Score = &n
		a.Band = r.band(n)
	}
	return a
}

func scoreCustomer(tx *sql.Tx, org, id string) error {
	var x evidence
	err := tx.QueryRow(`SELECT coalesce(k.seats,0),coalesce(m.mau,-1),s.done,s.total,coalesce(current_date-m.last_login,-1),
 coalesce(current_date-(SELECT max(occurred_at)::date FROM activities WHERE customer_id=c.id AND kind!='internal'),-1),
 (SELECT count(*) FROM tasks WHERE customer_id=c.id AND status!='done' AND due_on<current_date)
 FROM customers c
 LEFT JOIN contracts k ON k.customer_id=c.id AND k.status IN ('active','ended') AND daterange(k.starts_on,k.ends_on) @> current_date
 LEFT JOIN usage_metrics m ON m.customer_id=c.id AND m.metric_date=current_date-1
 CROSS JOIN LATERAL (SELECT count(*) FILTER(WHERE status='done') done,count(*) total FROM customer_onboarding_steps WHERE customer_id=c.id AND status!='excluded') s
 WHERE c.organization_id=$1 AND c.id=$2 AND c.deleted_at IS NULL FOR UPDATE OF c`, org, id).Scan(&x.Seats, &x.MAU, &x.Done, &x.Total, &x.LoginDays, &x.ContactDays, &x.Overdue)
	if err != nil {
		return err
	}
	a := current.evaluate(x)
	raw, err := json.Marshal(a)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`INSERT INTO health_scores(organization_id,customer_id,scored_on,score,breakdown,rule_version) VALUES($1,$2,current_date,$3,$4,$5)
 ON CONFLICT(customer_id,scored_on,rule_version) DO UPDATE SET score=excluded.score,breakdown=excluded.breakdown`, org, id, a.Score, string(raw), current.version)
	return err
}

// Also fill gaps after a seed run or a restart.
func fillScores(db *sql.DB) error {
	rows, e := db.Query(`SELECT organization_id,id FROM customers c WHERE deleted_at IS NULL AND NOT EXISTS(SELECT FROM health_scores h WHERE h.customer_id=c.id AND scored_on=current_date AND rule_version=$1)`, current.version)
	if e != nil {
		return e
	}
	defer rows.Close()
	for rows.Next() {
		var org, id string
		if e = rows.Scan(&org, &id); e != nil {
			return e
		}
		tx, e := db.Begin()
		if e != nil {
			return e
		}
		if e = scoreCustomer(tx, org, id); e != nil {
			tx.Rollback()
			return e
		}
		if e = tx.Commit(); e != nil {
			return e
		}
	}
	return rows.Err()
}
func startScores(db *sql.DB) {
	go func() {
		for {
			if err := fillScores(db); err != nil {
				log.Print("health score refresh failed; retry in one minute")
			}
			time.Sleep(time.Minute)
		}
	}()
}
func (s *service) health(w http.ResponseWriter, r *http.Request, u user) {
	var raw json.RawMessage
	e := s.db.QueryRowContext(r.Context(), `SELECT h.breakdown FROM customers c JOIN health_scores h ON h.customer_id=c.id AND h.scored_on=current_date AND h.rule_version=$5 WHERE `+scope+` AND c.id::text=$4`, u.Org, u.Role, u.ID, chi.URLParam(r, "id"), current.version).Scan(&raw)
	if e == sql.ErrNoRows {
		fail(w, 404)
		return
	}
	if e != nil {
		fail(w, 500)
		return
	}
	send(w, 200, raw)
}

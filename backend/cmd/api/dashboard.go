package main

import (
	"net/http"
	"time"
)

type trend struct {
	Month string `json:"month"`
	MRR   int64  `json:"mrr"`
	New   int    `json:"new"`
}
type account struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Owner string `json:"owner"`
	Yen   int64  `json:"yen"`
	Band  string `json:"band"`
	Late  int    `json:"late"`
}
type dashboardData struct {
	Date       string         `json:"date"`
	Contracts  int            `json:"contracts"`
	MRR        int64          `json:"mrr"`
	Onboarding int            `json:"onboarding"`
	Completed  int            `json:"completed"`
	Active     int            `json:"active"`
	Known      int            `json:"known"`
	Late       int            `json:"late"`
	Bands      map[string]int `json:"bands"`
	Trend      []trend        `json:"trend"`
	Items      []account      `json:"items"`
}

// One snapshot for both aggregate values and the underlying customer list.
const dashboardSQL = `WITH months AS (
 SELECT to_char(m,'YYYY-MM') mon,least(current_date,(m+interval '1 month')::date-1) d
 FROM generate_series(date_trunc('month',current_date)-interval '5 months',date_trunc('month',current_date),interval '1 month') m
), visible AS (
 SELECT c.id,c.name,c.deleted_at,u.name AS owner,
 (SELECT min(starts_on) FROM contracts WHERE customer_id=c.id AND status IN ('active','ended')) first_day,
 (SELECT count(*) FROM tasks WHERE customer_id=c.id AND status!='done' AND due_on<current_date) late
 FROM customers c JOIN organization_members om ON om.id=c.owner_id JOIN users u ON u.id=om.user_id
 WHERE c.organization_id=$1 AND ($2!='Member' OR c.owner_id=$3)
)
SELECT mon,d=current_date,coalesce(c.id::text,''),coalesce(c.name,''),coalesce(c.owner,''),c.deleted_at IS NOT NULL,
 k.id IS NOT NULL,coalesce(k.monthly_yen,0),coalesce(to_char(first_day,'YYYY-MM')=mon AND first_day<=d,false),
 coalesce(c.late,0),coalesce(h.breakdown->>'band','未評価'),coalesce(h.breakdown->'inputs'->>'Total','0')::int,
 coalesce(h.breakdown->'inputs'->>'Done','0')::int,coalesce(m.mau,-1)
 FROM months LEFT JOIN visible c ON c.deleted_at IS NULL OR c.deleted_at::date>d
 LEFT JOIN contracts k ON k.customer_id=c.id AND k.status IN ('active','ended') AND daterange(k.starts_on,k.ends_on) @> d
 LEFT JOIN health_scores h ON h.customer_id=c.id AND h.scored_on=current_date AND h.rule_version=$4
 LEFT JOIN usage_metrics m ON m.customer_id=c.id AND m.metric_date=current_date-1
 ORDER BY mon,c.name,c.id`

func (s *service) dashboard(w http.ResponseWriter, r *http.Request, u user) {
	q := r.URL.Query()
	metric, month := q.Get("metric"), q.Get("month")
	rows, e := s.db.QueryContext(r.Context(), dashboardSQL, u.Org, u.Role, u.ID, current.version)
	if e != nil {
		fail(w, 500)
		return
	}
	defer rows.Close()
	d := dashboardData{Date: time.Now().In(jst).Format(time.DateOnly), Bands: map[string]int{"Healthy": 0, "Normal": 0, "Warning": 0, "At Risk": 0, "未評価": 0}, Items: []account{}}
	for rows.Next() {
		var a account
		var mon string
		var now, removed, contract, fresh bool
		var total, done, mau int
		if e = rows.Scan(&mon, &now, &a.ID, &a.Name, &a.Owner, &removed, &contract, &a.Yen, &fresh, &a.Late, &a.Band, &total, &done, &mau); e != nil {
			fail(w, 500)
			return
		}
		if len(d.Trend) == 0 || d.Trend[len(d.Trend)-1].Month != mon {
			d.Trend = append(d.Trend, trend{Month: mon})
		}
		if a.ID == "" {
			continue
		}
		t := &d.Trend[len(d.Trend)-1]
		t.MRR += a.Yen
		if fresh {
			t.New++
		}
		include := false
		if now {
			d.Late += a.Late
			include = metric == "late" && a.Late > 0
			if contract {
				d.Contracts++
				d.MRR += a.Yen
				d.Bands[a.Band]++
				if total > 0 {
					if done == total {
						d.Completed++
						include = include || metric == "completed"
					} else {
						d.Onboarding++
						include = include || metric == "onboarding"
					}
				}
				if mau >= 0 {
					d.Known++
				}
				if mau > 0 {
					d.Active++
					include = include || metric == "active"
				}
				include = include || metric == "band" && a.Band == q.Get("health")
			}
		}
		if (now && month == "" || mon == month) && (metric == "contracts" && contract || metric == "new" && fresh) {
			include = true
		}
		if include {
			if !now {
				a.Late = 0
				a.Band = "—"
			}
			if removed {
				a.ID = ""
				a.Name = "削除済み顧客"
				a.Owner = "—"
			}
			d.Items = append(d.Items, a)
		}
	}
	if rows.Err() != nil {
		fail(w, 500)
		return
	}
	send(w, 200, d)
}
func (s *service) usageSummary(w http.ResponseWriter, r *http.Request, u user) {
	s.rows(w, r, u, `SELECT c.id,c.name,u.name AS owner,k.seats,m.dau,m.wau,m.mau,m.logins,m.last_login,m.metric_date,
 round(100.0*m.mau/k.seats,1) AS utilization,h.score,coalesce(h.breakdown->>'band','未評価') AS band
 FROM customers c JOIN organization_members om ON om.id=c.owner_id JOIN users u ON u.id=om.user_id
 LEFT JOIN contracts k ON k.customer_id=c.id AND k.status IN ('active','ended') AND daterange(k.starts_on,k.ends_on) @> current_date
 LEFT JOIN usage_metrics m ON m.customer_id=c.id AND m.metric_date=current_date-1
 LEFT JOIN health_scores h ON h.customer_id=c.id AND h.scored_on=current_date AND h.rule_version=$4
 WHERE `+scope+` ORDER BY c.name`, current.version)
}

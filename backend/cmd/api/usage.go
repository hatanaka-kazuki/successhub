package main

import (
	"database/sql"
	"encoding/csv"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"slices"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/go-chi/chi/v5"
)

type metricRow struct {
	line                 int
	date, last, features string
	counts               [4]int64
}

func parseCSV(reader io.Reader, id, today string) ([]metricRow, error) {
	c := csv.NewReader(reader)
	header, err := c.Read()
	if err != nil {
		return nil, fmt.Errorf("ヘッダーを読み取れません")
	}
	header[0] = strings.TrimPrefix(header[0], "\ufeff")
	if !slices.Equal(header, strings.Split("customer_id,metric_date,dau,wau,mau,logins,last_login,features", ",")) {
		return nil, fmt.Errorf("1行目：列名と順序を確認してください")
	}
	var result []metricRow
	seen := map[string]bool{}
	for {
		row, err := c.Read()
		if err == io.EOF {
			break
		}
		if err != nil {
			if pe, ok := err.(*csv.ParseError); ok {
				return nil, fmt.Errorf("%d行目：CSV形式が不正です", pe.Line)
			}
			return nil, fmt.Errorf("CSV は5MB以内で指定してください")
		}
		line, _ := c.FieldPos(0)
		v := metricRow{line: line, date: row[1], last: row[6], features: row[7]}
		if len(result) >= 10000 {
			return nil, fmt.Errorf("1万件を超えています")
		}
		if row[0] != id {
			return nil, fmt.Errorf("%d行目：対象顧客が異なります", line)
		}
		if !validDate(v.date) || v.date >= today || v.last != "" && (!validDate(v.last) || v.last > v.date) {
			return nil, fmt.Errorf("%d行目：利用日は前日まで、最終ログイン日は利用日以前です", line)
		}
		if seen[v.date] {
			return nil, fmt.Errorf("%d行目：利用日が重複しています", line)
		}
		seen[v.date] = true
		for i := range v.counts {
			n, e := strconv.ParseInt(row[i+2], 10, 32)
			if e != nil || n < 0 || i > 0 && i < 3 && n < v.counts[i-1] {
				return nil, fmt.Errorf("%d行目：非負整数と DAU ≤ WAU ≤ MAU を確認してください", line)
			}
			v.counts[i] = n
		}
		var features map[string]*int32
		if !utf8.ValidString(v.features) || json.Unmarshal([]byte(v.features), &features) != nil || features == nil {
			return nil, fmt.Errorf("%d行目：機能別回数は JSON オブジェクトで指定してください", line)
		}
		for k, n := range features {
			if strings.TrimSpace(k) == "" || strings.ContainsRune(k, 0) || n == nil || *n < 0 {
				return nil, fmt.Errorf("%d行目：機能名か回数が不正です", line)
			}
		}
		result = append(result, v)
	}
	if len(result) == 0 {
		return nil, fmt.Errorf("利用データがありません")
	}
	return result, nil
}

func (s *service) importCSV(w http.ResponseWriter, r *http.Request, u user) {
	id := chi.URLParam(r, "id")
	rows, e := parseCSV(http.MaxBytesReader(w, r.Body, 5<<20), id, time.Now().In(jst).Format(time.DateOnly))
	if e != nil {
		send(w, 422, map[string]string{"message": e.Error()})
		return
	}
	tx, e := s.db.BeginTx(r.Context(), nil)
	if e != nil {
		fail(w, 500)
		return
	}
	defer tx.Rollback()
	var key string
	e = tx.QueryRow("SELECT c.id FROM customers c WHERE "+scope+" AND c.id::text=$4 FOR UPDATE", u.Org, u.Role, u.ID, id).Scan(&key)
	if e == sql.ErrNoRows {
		fail(w, 404)
		return
	}
	if e != nil {
		fail(w, 500)
		return
	}
	var batch string
	e = tx.QueryRow("INSERT INTO usage_imports(organization_id,member_id,source,row_count) VALUES($1,$2,'csv',$3) RETURNING id", u.Org, u.ID, len(rows)).Scan(&batch)
	if e != nil {
		fail(w, 500)
		return
	}
	stmt, e := tx.Prepare(`INSERT INTO usage_metrics(organization_id,customer_id,import_id,metric_date,dau,wau,mau,logins,last_login,features)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,nullif($9,'')::date,$10) ON CONFLICT(customer_id,metric_date) DO NOTHING`)
	if e != nil {
		fail(w, 500)
		return
	}
	defer stmt.Close()
	for _, v := range rows {
		n := v.counts
		res, err := stmt.Exec(u.Org, key, batch, v.date, n[0], n[1], n[2], n[3], v.last, v.features)
		if err != nil {
			fail(w, 500)
			return
		}
		count, err := res.RowsAffected()
		if err != nil {
			fail(w, 500)
			return
		}
		if count == 0 {
			send(w, 409, map[string]string{"message": fmt.Sprintf("%d行目：%s は登録済みです。全件を取り消しました", v.line, v.date)})
			return
		}
	}
	_, e = tx.Exec("INSERT INTO audit_logs(organization_id,member_id,action,target_id,result) VALUES($1,$2,'import usage',$3,'ok')", u.Org, u.ID, key)
	if e != nil || scoreCustomer(tx, u.Org, key) != nil || tx.Commit() != nil {
		fail(w, 500)
		return
	}
	send(w, 201, map[string]int{"count": len(rows)})
}

func (s *service) usage(w http.ResponseWriter, r *http.Request, u user) {
	interval := r.URL.Query().Get("interval")
	if interval == "" {
		interval = "day"
	}
	if !slices.Contains([]string{"day", "week", "month"}, interval) {
		fail(w, 400)
		return
	}
	var key string
	e := s.db.QueryRowContext(r.Context(), "SELECT c.id FROM customers c WHERE "+scope+" AND c.id::text=$4", u.Org, u.Role, u.ID, chi.URLParam(r, "id")).Scan(&key)
	if e == sql.ErrNoRows {
		fail(w, 404)
		return
	}
	if e != nil {
		fail(w, 500)
		return
	}
	var raw json.RawMessage
	e = s.db.QueryRowContext(r.Context(), usageSQL, key, interval).Scan(&raw)
	if e != nil {
		fail(w, 500)
		return
	}
	send(w, 200, raw)
}

// Emit gaps explicitly. A period-end unique count must never be summed.
const usageSQL = `WITH days AS (
 SELECT d::date AS day,date_trunc($2,d)::date AS bucket
 FROM generate_series(date_trunc($2,date_trunc('month',current_date)-interval '5 months'),(current_date-1)::timestamp,interval '1 day') d
), periods AS (
 SELECT bucket,max(day) AS last_day,
 CASE WHEN count(m.logins)=count(*) THEN sum(m.logins) END AS logins
 FROM days LEFT JOIN usage_metrics m ON m.customer_id=$1 AND metric_date=day GROUP BY bucket
), series AS (
 SELECT p.bucket AS date,p.last_day,m.dau,m.wau,m.mau,p.logins,m.last_login,k.seats,
 round(100.0*m.mau/k.seats,1) AS utilization,
 CASE WHEN p.logins IS NOT NULL THEN coalesce((SELECT jsonb_object_agg(key,amount) FROM
 (SELECT key,sum(value::bigint) amount FROM usage_metrics z CROSS JOIN LATERAL jsonb_each_text(z.features)
 WHERE z.customer_id=$1 AND z.metric_date BETWEEN p.bucket AND p.last_day GROUP BY key) f),'{}') END AS features
 FROM periods p LEFT JOIN usage_metrics m ON m.customer_id=$1 AND m.metric_date=p.last_day
 LEFT JOIN contracts k ON k.customer_id=$1 AND k.status IN ('active','ended') AND daterange(k.starts_on,k.ends_on) @> p.last_day
), comparison AS (
 SELECT a.mau AS previous,b.mau AS baseline,round(100.0*(a.mau-b.mau)/nullif(b.mau,0),1) AS percent
 FROM (SELECT date_trunc('month',current_date)::date AS first) t
 LEFT JOIN usage_metrics a ON a.customer_id=$1 AND a.metric_date=t.first-1
 LEFT JOIN usage_metrics b ON b.customer_id=$1 AND b.metric_date=(t.first-interval '1 month')::date-1
)
SELECT json_build_object('series',(SELECT json_agg(series ORDER BY date) FROM series),
 'comparison',(SELECT row_to_json(comparison) FROM comparison),
 'last_data',(SELECT max(metric_date) FROM usage_metrics WHERE customer_id=$1 AND metric_date<current_date))`

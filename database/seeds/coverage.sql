-- Phase 4 実装前に評価帯の網羅性を検証するための参照計算
WITH scores AS (
  SELECT round(30.0*u.mau/c.seats+
    (SELECT 25.0*count(*) FILTER(WHERE status='done')/nullif(count(*) FILTER(WHERE status!='excluded'),0)
     FROM customer_onboarding_steps WHERE customer_id=c.customer_id)+
    greatest(0,20.0*(1-(current_date-u.last_login)/30.0))+
    (SELECT greatest(0,15.0*(1-(current_date-max(occurred_at)::date)/60.0)) FROM activities WHERE customer_id=c.customer_id)+
    (SELECT greatest(0,10-5*count(*)) FROM tasks WHERE customer_id=c.customer_id AND due_on<current_date AND status!='done')) AS score
  FROM contracts c JOIN organizations o ON o.id=c.organization_id
  LEFT JOIN usage_metrics u ON u.customer_id=c.customer_id AND metric_date=current_date-1
  WHERE o.code='demo' AND c.status='active'
)
SELECT CASE WHEN score>=80 THEN 'Healthy' WHEN score>=60 THEN 'Normal'
  WHEN score>=40 THEN 'Warning' WHEN score IS NULL THEN 'Unknown' ELSE 'At Risk' END AS band,count(*)
FROM scores GROUP BY 1;

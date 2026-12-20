DO $$
DECLARE
  org uuid := (SELECT id FROM organizations WHERE code='demo');
  base date := coalesce(nullif(current_setting('demo.base_date'),'')::date,current_date);
  template uuid;
  owner uuid;
  company uuid;
  started date;
  stopped date;
  age int;
  progress int;
  tier int;
  seats_count int;
BEGIN
  INSERT INTO onboarding_templates(organization_id,name,version)
    VALUES(org,'標準導入',1) RETURNING id INTO template;
  INSERT INTO onboarding_steps(organization_id,template_id,position,name)
    SELECT org,template,i,label FROM unnest(ARRAY['契約締結','キックオフ','初期設定','管理者研修','ユーザー研修','利用開始','利用状況確認','オンボーディング完了'])
    WITH ORDINALITY AS s(label,i);

  FOR i IN 1..50 LOOP
    SELECT m.id INTO STRICT owner FROM organization_members m JOIN users u ON u.id=m.user_id
      WHERE m.organization_id=org AND u.email='demo'||(3+i%3)||'@example.test';
    tier := i%5;
    age := (ARRAY[0,3,12,35,2])[tier+1];
    progress := (ARRAY[8,6,4,2,7])[tier+1];
    seats_count := 100+i;
    started := base-240+(i%9)*23;
    stopped := CASE WHEN i IN (19,38) THEN base-5 END;
    INSERT INTO customers(organization_id,owner_id,name,industry,employees,goal,challenges,notes)
      VALUES(org,owner,'架空企業 '||lpad(i::text,3,'0'),(ARRAY['IT','製造','小売'])[1+i%3],200+i*10,'業務の標準化','利用定着','デモ専用')
      RETURNING id INTO company;
    INSERT INTO customer_contacts(organization_id,customer_id,name,email,is_primary)
      VALUES(org,company,'架空担当'||i,'contact'||i||'@example.test',true);
    IF i%9=0 THEN
      INSERT INTO contracts(organization_id,customer_id,plan,starts_on,ends_on,status,monthly_yen,seats)
        VALUES(org,company,'Basic',started,base-30,'ended',30000,seats_count);
      started := base-30;
    END IF;
    INSERT INTO contracts(organization_id,customer_id,plan,starts_on,renews_on,ends_on,status,monthly_yen,seats)
      VALUES(org,company,CASE WHEN i%2=0 THEN 'Pro' ELSE 'Team' END,started,started+365,stopped,
        CASE WHEN stopped IS NULL THEN 'active' ELSE 'ended' END,50000+i*1000,seats_count);
    INSERT INTO customer_onboarding_steps(organization_id,customer_id,step_id,assignee_id,status,due_on,completed_on)
      SELECT org,company,id,owner,CASE WHEN position<=progress THEN 'done' WHEN position=progress+1 THEN 'doing'
        WHEN position=8 AND tier=2 THEN 'excluded' ELSE 'todo' END,
        base+position-progress,CASE WHEN position<=progress THEN base-15+position END
      FROM onboarding_steps WHERE template_id=template;
    INSERT INTO activities(organization_id,customer_id,member_id,kind,occurred_at,subject,body,next_action)
      VALUES(org,company,owner,'web',base-(ARRAY[1,15,30,65,10])[tier+1],'定例会','導入状況を確認','活用事例を共有');
    INSERT INTO tasks(organization_id,customer_id,assignee_id,title,priority,status,due_on,completed_on)
      VALUES(org,company,owner,'活用フォロー',CASE WHEN tier>=2 THEN 'high' ELSE 'medium' END,
        CASE WHEN tier=0 THEN 'done' ELSE 'todo' END,base+3-tier*2,CASE WHEN tier=0 THEN base-1 END);
    INSERT INTO usage_metrics(organization_id,customer_id,metric_date,dau,wau,mau,logins,last_login,features)
      SELECT org,company,d,active,CASE WHEN gap>=7 THEN 0 ELSE 40 END,
        CASE WHEN gap>=30 THEN 0 ELSE seats_count-20*least(tier,3) END,active*2,d-gap,jsonb_build_object('report',active,'export',active/2)
      FROM (
        SELECT d, greatest(0,d-(base-1-age)) gap, CASE WHEN d>base-1-age THEN 0 ELSE 10+extract(day FROM d)::int%20 END active
        FROM (SELECT base-j AS d FROM generate_series(1,base-(base-interval '6 months')::date) j) days
      ) metrics WHERE d>=base-240+(i%9)*23 AND (tier<>4 OR d<base-1) AND (stopped IS NULL OR d<stopped);
  END LOOP;
END $$;

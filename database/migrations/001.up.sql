CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE organizations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  timezone text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE organization_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  user_id uuid NOT NULL REFERENCES users(id),
  role text NOT NULL,
  enabled boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  UNIQUE (organization_id,user_id), CHECK (role IN ('Admin','Manager','Member'))
);

CREATE TABLE sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  member_id uuid NOT NULL,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES organization_members(organization_id,id)
);

CREATE TABLE customers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  owner_id uuid NOT NULL,
  name text NOT NULL,
  industry text,
  employees int,
  goal text,
  challenges text,
  notes text,
  deleted_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,owner_id) REFERENCES organization_members(organization_id,id),
  CHECK (employees>=0)
);

CREATE TABLE customer_contacts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  name text NOT NULL,
  email text NOT NULL,
  phone text,
  is_primary boolean NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id)
);

CREATE TABLE contracts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  plan text NOT NULL,
  starts_on date NOT NULL,
  renews_on date,
  ends_on date,
  status text NOT NULL,
  monthly_yen bigint NOT NULL,
  seats int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  CHECK (ends_on>starts_on AND seats>0 AND monthly_yen>=0), CHECK (status IN ('draft','active','ended','cancelled')), CHECK (status <> 'ended' OR ends_on IS NOT NULL),
  EXCLUDE USING gist (organization_id WITH =, customer_id WITH =, daterange(starts_on,ends_on) WITH &&) WHERE (status IN ('active','ended'))
);

CREATE TABLE onboarding_templates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  name text NOT NULL,
  version int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id)
);

CREATE TABLE onboarding_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  template_id uuid NOT NULL,
  position int NOT NULL,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,template_id) REFERENCES onboarding_templates(organization_id,id),
  UNIQUE (template_id,position)
);

CREATE TABLE customer_onboarding_steps (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  step_id uuid NOT NULL,
  assignee_id uuid NOT NULL,
  status text NOT NULL,
  due_on date,
  completed_on date,
  memo text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  FOREIGN KEY (organization_id,step_id) REFERENCES onboarding_steps(organization_id,id),
  FOREIGN KEY (organization_id,assignee_id) REFERENCES organization_members(organization_id,id),
  UNIQUE (customer_id,step_id), CHECK (status IN ('todo','doing','done','paused','excluded')),
  CHECK ((status='done')=(completed_on IS NOT NULL))
);

CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  member_id uuid NOT NULL,
  kind text NOT NULL,
  occurred_at timestamptz NOT NULL,
  subject text NOT NULL,
  body text,
  next_action text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES organization_members(organization_id,id),
  CHECK (kind IN ('email','phone','web','visit','inquiry','internal'))
);

CREATE TABLE tasks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  assignee_id uuid NOT NULL,
  title text NOT NULL,
  priority text NOT NULL,
  status text NOT NULL,
  due_on date,
  completed_on date,
  detail text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  FOREIGN KEY (organization_id,assignee_id) REFERENCES organization_members(organization_id,id),
  CHECK (priority IN ('high','medium','low')), CHECK (status IN ('todo','doing','done')),
  CHECK ((status='done')=(completed_on IS NOT NULL))
);

CREATE TABLE usage_imports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  member_id uuid NOT NULL,
  source text NOT NULL,
  row_count int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES organization_members(organization_id,id),
  CHECK (row_count>=0)
);

CREATE TABLE usage_metrics (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  import_id uuid,
  metric_date date NOT NULL,
  dau int NOT NULL,
  wau int NOT NULL,
  mau int NOT NULL,
  logins int NOT NULL,
  last_login date,
  features jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  FOREIGN KEY (organization_id,import_id) REFERENCES usage_imports(organization_id,id),
  UNIQUE (customer_id,metric_date), CHECK (0<=dau AND dau<=wau AND wau<=mau AND logins>=0 AND last_login<=metric_date)
);

CREATE TABLE health_scores (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  customer_id uuid NOT NULL,
  scored_on date NOT NULL,
  score int,
  breakdown jsonb NOT NULL,
  rule_version int NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,customer_id) REFERENCES customers(organization_id,id),
  UNIQUE (customer_id,scored_on,rule_version), CHECK (score BETWEEN 0 AND 100)
);

CREATE TABLE audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES organizations(id),
  member_id uuid,
  action text NOT NULL,
  target_id uuid,
  result text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id,id),
  FOREIGN KEY (organization_id,member_id) REFERENCES organization_members(organization_id,id)
);

CREATE UNIQUE INDEX primary_contact ON customer_contacts(customer_id) WHERE is_primary;
CREATE INDEX customer_owner ON customers(organization_id,owner_id,name);
CREATE INDEX recent_activity ON activities(organization_id,customer_id,occurred_at DESC);
CREATE INDEX open_tasks ON tasks(organization_id,due_on) WHERE status <> 'done';
CREATE INDEX daily_usage ON usage_metrics(organization_id,metric_date);
CREATE FUNCTION touch_updated() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
CREATE TRIGGER touch BEFORE UPDATE ON health_scores FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON usage_metrics FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON usage_imports FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON tasks FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON activities FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON customer_onboarding_steps FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON onboarding_steps FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON onboarding_templates FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON contracts FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON customer_contacts FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON customers FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON sessions FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON organization_members FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON users FOR EACH ROW EXECUTE FUNCTION touch_updated();
CREATE TRIGGER touch BEFORE UPDATE ON organizations FOR EACH ROW EXECUTE FUNCTION touch_updated();

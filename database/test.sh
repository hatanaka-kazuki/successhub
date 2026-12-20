#!/bin/sh
# Run inside a disposable postgres container only.
set -eu
export PGUSER=postgres PGDATABASE=phase1_test
for n in $(seq 1 60); do
  pg_isready -h 127.0.0.1 -q -d postgres && break
  sleep 1
done
pg_isready -h 127.0.0.1 -q -d postgres
createdb phase1_test
psql -Xq -v ON_ERROR_STOP=1 -f /sql/up.sql -f /sql/up.sql
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
DO $$
DECLARE a uuid; b uuid; u uuid; m uuid;
BEGIN
  INSERT INTO organizations(code,name,timezone) VALUES ('a','A','UTC') RETURNING id INTO a;
  INSERT INTO organizations(code,name,timezone) VALUES ('b','B','UTC') RETURNING id INTO b;
  INSERT INTO users(email,name,password_hash) VALUES ('a@example.test','A','disabled') RETURNING id INTO u;
  INSERT INTO organization_members(organization_id,user_id,role,enabled) VALUES (a,u,'Admin',true) RETURNING id INTO m;
  BEGIN
    INSERT INTO customers(organization_id,owner_id,name) VALUES (b,m,'invalid');
    RAISE EXCEPTION 'cross-tenant insert accepted';
  EXCEPTION WHEN foreign_key_violation THEN
    RAISE NOTICE 'cross-tenant insert rejected';
  END;
END $$;
SQL
psql -Xq -v ON_ERROR_STOP=1 -f /sql/migrations/001.down.sql
test "$(psql -XAtc 'SELECT count(*) FROM schema_versions')" = 0
psql -Xq -v ON_ERROR_STOP=1 -f /sql/up.sql

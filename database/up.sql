BEGIN;
SELECT pg_advisory_xact_lock(7513001);
CREATE TABLE IF NOT EXISTS schema_versions(version int PRIMARY KEY, applied_at timestamptz DEFAULT now());
SELECT NOT EXISTS (SELECT FROM schema_versions WHERE version=1) AS pending \gset
\if :pending
\ir migrations/001.up.sql
INSERT INTO schema_versions(version) VALUES (1);
\endif
COMMIT;

#!/bin/sh
# Host runner: ephemeral database + API. The development DB is never targeted.
set -eu
cd "$(dirname "$0")/.."
web=$(docker compose ps -q web)
test -n "$web" || { echo 'Start web first'; exit 1; }
network=$(docker inspect -f '{{range $name, $_ := .NetworkSettings.Networks}}{{$name}}{{end}}' "$web")
token=$(openssl rand -hex 6)
export PGHOST="qa-db-$token" POSTGRES_PASSWORD="$(openssl rand -hex 24)" DEMO_PASSWORD="$(openssl rand -hex 20)"
export PGPASSWORD="$POSTGRES_PASSWORD" PGDATABASE="qa_$token"
export API_ORIGIN="http://qa-api-$token:8080" TEST_ORIGIN=http://localhost:3100
cleanup(){
 if [ -n "${api_id:-}" ]; then docker stop "$api_id" >/dev/null; fi
 if [ -n "${db_id:-}" ]; then docker stop "$db_id" >/dev/null; fi
}
trap cleanup EXIT
db_id=$(docker run -d --rm --network "$network" --name "$PGHOST" --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD -e POSTGRES_DB="$PGDATABASE" -e POSTGRES_USER=successhub postgres:17-alpine)
for n in $(seq 1 60);do
 docker exec "$db_id" pg_isready -h 127.0.0.1 -q -U successhub && break
 sleep 1
done
docker compose run --rm --no-deps -e PGHOST="$PGHOST" -e PGDATABASE="$PGDATABASE" -e PGPASSWORD migrate
docker compose run --rm --no-deps -e PGHOST="$PGHOST" -e PGDATABASE="$PGDATABASE" -e PGPASSWORD -e DEMO_PASSWORD -e SEED_DATE= seed
docker compose run --rm --no-deps -e PGHOST="$PGHOST" -e PGDATABASE="$PGDATABASE" -e PGPASSWORD -e TEST_DEMO=1 api sh -ec 'go test -count=1 ./... && go vet ./...'
api_id=$(docker compose run -d --rm --no-deps --name "qa-api-$token" -e PGHOST="$PGHOST" -e PGDATABASE="$PGDATABASE" -e PGPASSWORD -e APP_ORIGIN="$TEST_ORIGIN" api)
docker compose exec -T -e DEMO_PASSWORD -e API_ORIGIN -e TEST_ORIGIN web sh -se < scripts/web-qa.sh

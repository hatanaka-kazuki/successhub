# Run inside the development web container using only disposable QA data.
set -eu
case "$API_ORIGIN" in http://qa-api-*:8080) ;; *) exit 1;; esac
which chromium >/dev/null || apk add --no-cache chromium >/dev/null
work=$(mktemp -d)
cp -R src tests package*.json tsconfig.json *.mjs "$work/"
ln -s /app/node_modules "$work/node_modules"
cd "$work"
export PATH="/app/node_modules/.bin:$PATH"
vitest run tests/format.test.ts
npm run build
npm run check
node node_modules/next/dist/bin/next start -H 0.0.0.0 -p 3100 >server.log 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true' EXIT
for n in $(seq 1 60);do
 kill -0 "$pid" || { cat server.log; exit 1; }
 wget -qO- http://127.0.0.1:3100/api/v1/health >/dev/null && break
 sleep 1
done
playwright test --workers=1 --reporter=line tests/phase*.spec.ts

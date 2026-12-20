#!/bin/sh
# Starts the containers with the fake model, runs the load test and checks the credits.
# Needs Docker and "npm ci". Use it on your own machine only.
set -eu
cd "$(dirname "$0")/.."
node scripts/init-env.mjs
set -a
. ./.env
MODEL_PROVIDER=fake FAKE_MODEL_DELAY_MS=1000 TRUSTED_PROXIES=1 COMPOSE_PROFILES=
DEMO_ORIGIN=http://localhost:3003
# Correct shape, but they belong to no real Clerk application. The test does not use Clerk.
NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY="pk_test_$(printf 'stub.clerk.accounts.dev$' | base64)"
CLERK_SECRET_KEY=sk_test_load
LOAD_DATABASE_URL="postgres://app_user:$APP_DB_PASSWORD@127.0.0.1:5432/rag"
LOAD_ADMIN_DATABASE_URL="postgres://postgres:$POSTGRES_PASSWORD@127.0.0.1:5432/rag"
set +a

docker compose -f compose.yaml -f compose.dev.yaml up --build --detach widget worker
npm run build:shared
npx tsx load/seed.ts
for _ in $(seq 60); do curl -sf http://127.0.0.1:3002/health/live > /dev/null && break; sleep 1; done
docker run --rm --network host --user "$(id -u):$(id -g)" -v "$PWD/load:/load" \
  grafana/k6:2.4.0@sha256:d41bb79cd8de5a7ad619b53570e3712633e8bff0937010a5c6c57a4747e7a276 \
  run --quiet /load/visitors.js
docker stats --no-stream --format 'table {{.Name}}\t{{.CPUPerc}}\t{{.MemUsage}}'
npx tsx load/check.ts

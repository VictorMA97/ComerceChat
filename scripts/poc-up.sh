#!/usr/bin/env bash
# Levanta la PoC local completa (ARCHITECTURE §16.5).
set -euo pipefail
cd "$(dirname "$0")/.."

# Postgres + PostGIS, Redis, Mailpit, ElasticMQ y el gateway nginx, sin Docker. Si falta algo:
# pnpm poc:infra install.
node scripts/poc-keys.mjs
node scripts/poc-infra.mjs start

# pnpm poc:up --tunnel → expone la web QR por HTTPS para probar desde el móvil.
if [[ "${1:-}" == "--tunnel" ]]; then
  node scripts/poc-tunnel.mjs
fi
pnpm db:migrate
pnpm db:seed

cat <<MSG

  ComerceChat PoC
  ─────────────────────────────────────────────
  Panel comercio  http://localhost:3001   (owner@casapepe.test / poc1234)
  Web QR          $(grep -E '^WEB_QR_BASE_URL=' .env.local | cut -d= -f2-)
  API + Swagger   http://localhost:4000/docs
  Mailpit (OTP)   http://localhost:8025
  Parar la infraestructura: pnpm poc:infra stop

MSG

exec pnpm dev

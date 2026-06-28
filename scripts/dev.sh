#!/usr/bin/env bash
# Start the Strata backend (8000) and frontend dev server (5173).
set -euo pipefail
cd "$(dirname "$0")/.."

[ -f backend/.env ] || { [ -f backend/.env.example ] && cp backend/.env.example backend/.env; }

cleanup() { kill 0 2>/dev/null || true; }
trap cleanup EXIT INT TERM

echo "▸ Backend  → http://localhost:8000"
(cd backend && .venv/bin/python -m uvicorn strata.main:app --reload --port 8000) &

echo "▸ Frontend → http://localhost:5173"
(cd frontend && npm run dev) &

wait

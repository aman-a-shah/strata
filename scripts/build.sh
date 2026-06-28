#!/usr/bin/env bash
# Build the frontend and serve the whole app from the backend on :8000.
set -euo pipefail
cd "$(dirname "$0")/.."
(cd frontend && npm install && npm run build)
echo "✓ Frontend built. Starting production server on http://localhost:8000"
(cd backend && .venv/bin/python -m uvicorn strata.main:app --port 8000)

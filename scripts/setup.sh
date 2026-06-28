#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
echo "▸ Setting up Strata…"
python3 -m venv backend/.venv
backend/.venv/bin/python -m pip install -q --upgrade pip
backend/.venv/bin/python -m pip install -q -r backend/requirements.txt
echo "▸ Backend ready."
(cd frontend && npm install)
echo "▸ Frontend ready."
echo ""
echo "✓ Setup complete. Run ./scripts/dev.sh to start Strata."

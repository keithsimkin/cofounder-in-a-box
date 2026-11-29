#!/usr/bin/env bash
# Deploy Ripple to the demo-app Sprite. Run from repo root (Git Bash / WSL / Sprite).
set -euo pipefail
SPRITE="${SPRITE:-demo-app}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

sprite -s "$SPRITE" exec -- mkdir -p /home/sprite/ripple
# Sync app sources (exclude node_modules)
sprite -s "$SPRITE" exec -- bash -lc 'rm -rf /home/sprite/ripple/*'
tar -C "$ROOT/apps/demo-app" -cf - \
  --exclude=node_modules --exclude=dist --exclude=.env \
  . | sprite -s "$SPRITE" exec -- tar -C /home/sprite/ripple -xf -

sprite -s "$SPRITE" exec -- bash -lc 'cd /home/sprite/ripple && npm install'
# HTTP service on 8080 — use MOCK-friendly env; Stripe/PostHog keys via Sprite env if set
sprite -s "$SPRITE" exec -- bash -lc '
  sprite-env services destroy ripple 2>/dev/null || true
  sprite-env services create ripple --http-port 8080 --cwd /home/sprite/ripple -- \
    npm start
'
sprite -s "$SPRITE" info
echo "Demo app should be at the Sprite URL on :8080"

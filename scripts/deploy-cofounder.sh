#!/usr/bin/env bash
# Deploy the cofounder agent to the cofounder Sprite. Run from repo root.
set -euo pipefail
SPRITE="${SPRITE:-cofounder}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"

sprite -s "$SPRITE" exec -- mkdir -p /home/sprite/cofounder
tar -C "$ROOT/apps/cofounder" -cf - \
  --exclude=node_modules --exclude=dist --exclude=.env --exclude=data \
  . | sprite -s "$SPRITE" exec -- bash -lc 'rm -rf /home/sprite/cofounder/*; tar -C /home/sprite/cofounder -xf -'

sprite -s "$SPRITE" exec -- bash -lc 'cd /home/sprite/cofounder && npm install'
sprite -s "$SPRITE" exec -- bash -lc '
  # MOCK_CONNECTORS=0 uses live Sprites gateway when connectors are granted
  export MOCK_CONNECTORS="${MOCK_CONNECTORS:-0}"
  export TICK_SECRET="${TICK_SECRET:-dev-tick-secret}"
  export PORT=8080
  export PUBLIC_URL="${PUBLIC_URL:-https://cofounder-b635i.sprites.app}"
  cd /home/sprite/cofounder && npm run build
  sprite-env services delete cofounder 2>/dev/null || true
  sprite-env services create cofounder --http-port 8080 --dir /home/sprite/cofounder \
    --env MOCK_CONNECTORS=$MOCK_CONNECTORS,TICK_SECRET=$TICK_SECRET,PORT=$PORT,PUBLIC_URL=$PUBLIC_URL \
    --cmd npm --args start --duration 8s
'
sprite -s "$SPRITE" info
echo "Agent should be at the Sprite URL — open / for approval UI"

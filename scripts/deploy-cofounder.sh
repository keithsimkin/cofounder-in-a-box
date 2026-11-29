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
  # Default to mock connectors until dashboard connectors are granted
  export MOCK_CONNECTORS="${MOCK_CONNECTORS:-1}"
  export TICK_SECRET="${TICK_SECRET:-dev-tick-secret}"
  export PORT=8080
  sprite-env services destroy cofounder 2>/dev/null || true
  sprite-env services create cofounder --http-port 8080 --cwd /home/sprite/cofounder --env MOCK_CONNECTORS=$MOCK_CONNECTORS --env TICK_SECRET=$TICK_SECRET --env PORT=8080 -- \
    npm start
'
sprite -s "$SPRITE" info
echo "Agent should be at the Sprite URL — open / for approval UI"

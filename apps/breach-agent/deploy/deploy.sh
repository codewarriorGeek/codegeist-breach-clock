#!/usr/bin/env bash
# Build the agent with the shared engine code and ship it to the server.
# Usage: BREACH_AGENT_HOST=user@host BREACH_AGENT_KEY=~/.ssh/key deploy/deploy.sh   (from apps/breach-agent)
set -euo pipefail
cd "$(dirname "$0")/.."
ROOT=$(cd ../.. && pwd)
# The server and the key are never written here: set both in your shell.
HOST=${BREACH_AGENT_HOST:?set BREACH_AGENT_HOST to user@host of the agent server}
KEY=${BREACH_AGENT_KEY:?set BREACH_AGENT_KEY to the path of the SSH key for that server}
STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT

npm test
mkdir -p "$STAGE/apps/breach-agent" "$STAGE/apps/amanah-breach-clock/src"
cp -r src "$STAGE/apps/breach-agent/"
cp "$ROOT"/apps/amanah-breach-clock/src/{core.js,notice.js,notice-contents.json,reply.js,text.js} "$STAGE/apps/amanah-breach-clock/src/"
node -e 'const p=require("./package.json"); delete p.dependencies["@amanah/engine"]; delete p.scripts; console.log(JSON.stringify(p,null,2))' > "$STAGE/package.json"
cp package-lock.json "$STAGE/"
(cd "$STAGE" && npm install --omit=dev --ignore-scripts --no-audit --no-fund >/dev/null)
mkdir -p "$STAGE/node_modules/@amanah/engine"
cp -r "$ROOT/engine/dist" "$ROOT/engine/package.json" "$STAGE/node_modules/@amanah/engine/"

rsync -a --delete -e "ssh -i $KEY" "$STAGE/" "$HOST:/opt/breach-agent/app/"
scp -i "$KEY" -q deploy/breach-agent.service "$HOST:/etc/systemd/system/breach-agent.service"
ssh -i "$KEY" "$HOST" 'chown -R root:root /opt/breach-agent/app && chmod -R u=rwX,go=rX /opt/breach-agent/app \
  && systemctl daemon-reload && systemctl enable --now breach-agent && systemctl restart breach-agent \
  && sleep 2 && curl -fsS -o /dev/null -w "health %{http_code}\n" http://127.0.0.1:3932/healthz'

#!/usr/bin/env bash
# Deploy the remote-agent SHOWCASE build of the Forge app to one environment.
#
# Forge does not accept rovo:agentConnector and rovo:mcp in the same app, and a remote makes
# the app ineligible for Runs on Atlassian. So the app we submit has no connector, and this
# script builds a variant for demos: the main app minus the MCP module, plus the connector,
# its endpoint, the remote and the token scopes. Deploy the main app again to switch back.
#
# Usage: deploy/forge-showcase.sh <environment> [remote base url]
#   e.g. deploy/forge-showcase.sh agentgate https://breachclock.fawzai.com
set -euo pipefail
ENVIRONMENT=${1:?environment name, for example agentgate}
export REMOTE_BASE_URL=${2:-https://breachclock.fawzai.com}
HERE=$(cd "$(dirname "$0")/.." && pwd)
APPS=$(cd "$HERE/.." && pwd)
OUT="$APPS/_variant"            # inside apps/ so the engine symlink still resolves (git-ignored)
FORGE="node $HOME/hackathons/tools/forge-keychain/forge-kc.mjs"

rm -rf "$OUT" && mkdir -p "$OUT"
cp -r "$APPS/amanah-breach-clock/"{manifest.yml,package.json,package-lock.json,src} "$OUT/"
cp -a "$APPS/amanah-breach-clock/node_modules" "$OUT/"

python3 - "$OUT/manifest.yml" "$HERE/forge" <<'EOF'
import sys, re
path, snippets = sys.argv[1], sys.argv[2]
s = open(path).read()
body = lambda f: "".join(l for l in open(f"{snippets}/{f}") if not l.startswith("#"))
# Drop the MCP module and the Rovo metadata it requires.
a = s.index("  rovo:mcp:\n")
m = re.search(r"\n  [a-z]", s[a + 1:]); s = s[:a] + s[a + 1 + m.start() + 1:]
a = s.index("  rovo:\n    tag:"); b = s.index("  runtime:", a); s = s[:a] + s[b:]
# Add the connector, endpoint, remote, environment variable and token scopes.
s = s.replace("  action:\n", body("connector-modules.yml") + "  action:\n", 1)
s = s.replace("resources:\n", body("connector-remotes.yml") + "resources:\n", 1)
s = s.replace("app:\n", "environment:\n  variables:\n    - REMOTE_BASE_URL\napp:\n", 1)
s = s.replace("    - write:page:confluence\n", "    - write:page:confluence\n    - read:app-user-token\n    - read:app-system-token\n", 1)
open(path, "w").write(s)
EOF

cd "$OUT"
$FORGE lint
$FORGE deploy -e "$ENVIRONMENT" --non-interactive --approve MAJOR_VERSION_RULE --approve SYSTEM_USER_CHANGE_RULE
echo "Showcase deployed to $ENVIRONMENT with the remote at $REMOTE_BASE_URL."
echo "Run 'forge install --upgrade' for the site if Forge asks, and redeploy the main app to switch back."

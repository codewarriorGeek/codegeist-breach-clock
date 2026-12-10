#!/usr/bin/env bash
# Deploy the Marketplace copy of Breach Clock: the same code as apps/amanah-breach-clock with a
# different app ID. A Marketplace-submitted app cannot be shared by installation link, so judges
# install the original app (728a1c44...) by link and the Marketplace lists this copy.
# Usage: marketplace/deploy-marketplace-copy.sh [environment]   (default: production)
set -euo pipefail
cd "$(dirname "$0")/.."
ENV="${1:-production}"
shift || true  # any further arguments go to forge deploy (for example --approve MAJOR_VERSION_RULE)
MP_APP="ari:cloud:ecosystem::app/8a832803-ffc3-41ea-942a-051fac02e167"
rsync -a --delete --exclude .forge apps/amanah-breach-clock/ apps/.mp-build/
sed -i "s#^  id: ari:cloud:ecosystem::app/.*#  id: ${MP_APP}#" apps/.mp-build/manifest.yml
grep -q "id: ${MP_APP}" apps/.mp-build/manifest.yml
cd apps/.mp-build
source ~/.nvm/nvm.sh >/dev/null
export DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/1000/bus
node ~/hackathons/tools/forge-keychain/forge-kc.mjs deploy -e "$ENV" --non-interactive "$@"

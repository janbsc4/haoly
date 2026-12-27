#!/bin/bash
# Builds linux/build/Haoly-x86_64.AppImage. Needs Node.js (after `npm ci`) and Podman or Docker.
# With --test, it also runs the tests of the core and of the window.
#   LINUX_VERSION   version number, 0.1 otherwise
#   LINUX_UPDATE_KEY   public key of the updates that it installs by itself (sign.mjs). Without it, none.
#   PUBLIC_…        where accounts and Léi live, as for the website (.env.example). Without them
#                   the app has neither.
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/build_mac_data.mjs
engine="$(command -v podman || command -v docker)"
"$engine" build --tag haoly-linux-build --file linux/package/Containerfile linux/package
inside() {
  "$engine" run --rm --security-opt label=disable --volume "$PWD:/haoly" --env LINUX_VERSION --env LINUX_UPDATE_KEY haoly-linux-build bash -c "$1"
}
inside '/haoly/linux/package/core.sh && /haoly/linux/package/appimage.sh'
echo "Built linux/build/Haoly-x86_64.AppImage"
if [[ "${1:-}" == --test ]]; then inside /haoly/linux/package/test.sh; fi

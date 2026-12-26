#!/bin/bash
# Runs the tests of the core and of the window. Runs in the container of linux/build.sh, after it.
set -euo pipefail
cd "$(dirname "$0")/.."
export QT_QPA_PLATFORM=offscreen
build/app/haoly-tests &
window=$!
swift test
wait "$window"

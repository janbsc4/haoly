#!/bin/bash
# Puts mac/build/Haoly.app into a disk image whose window shows where to drag it:
#   mac/disk_image.sh release/Haoly.dmg
# Needs Python 3.11 or later. Finder is not involved, so it also works without a screen.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
image="$1"

tools="$(mktemp -d)"
trap 'rm -rf "$tools"' EXIT
python3 -m venv "$tools"
"$tools/bin/pip" install --quiet --disable-pip-version-check --only-binary :all: --require-hashes \
  -r "$root/mac/DiskImage/requirements.txt"

mkdir -p "$(dirname "$image")"
"$tools/bin/dmgbuild" --settings "$root/mac/DiskImage/settings.py" -D root="$root" Haoly "$image"
echo "Built $image"

#!/bin/bash
# Builds mac/build/Haoly.app for this Mac. Needs Node.js (after `npm ci`) and
# Xcode or its command line tools, version 26 or later.
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/build_mac_data.mjs
swift build --package-path mac --configuration release --product Haoly

app=mac/build/Haoly.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$(swift build --package-path mac --configuration release --show-bin-path)/Haoly" "$app/Contents/MacOS/"
cp mac/Info.plist "$app/Contents/"
cp -R mac/Generated/Resources/ "$app/Contents/Resources/"

iconset="$(mktemp -d)/Haoly.iconset"
mkdir "$iconset"
for size in 16 32 128 256; do
  sips --resampleHeightWidth $size $size public/icon-512.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips --resampleHeightWidth $((size * 2)) $((size * 2)) public/icon-512.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil --convert icns --output "$app/Contents/Resources/Haoly.icns" "$iconset"

# Signed for this Mac only. Sharing it needs a Developer ID and notarization.
codesign --force --sign - "$app"
echo "Built $app"

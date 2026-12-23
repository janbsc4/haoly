#!/bin/bash
# Builds mac/build/Haoly.app. Needs Node.js (after `npm ci`) and Xcode or its command
# line tools, version 26 or later. Settings, all optional:
#   MAC_VERSION             version number, 0.1 otherwise
#   MAC_UPDATE_PUBLIC_KEY   Sparkle's public key; without it the app never updates itself
#   MAC_UNIVERSAL=1         also run on Intel Macs; needs Xcode
set -euo pipefail
cd "$(dirname "$0")/.."

node scripts/build_mac_data.mjs
build=(swift build --package-path mac --configuration release --product Haoly)
if [[ "${MAC_UNIVERSAL:-}" == 1 ]]; then build+=(--arch arm64 --arch x86_64); fi
"${build[@]}"
products="$("${build[@]}" --show-bin-path)"

app=mac/build/Haoly.app
rm -rf "$app"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" "$app/Contents/Frameworks"
cp "$products/Haoly" "$app/Contents/MacOS/"
cp -R "$products/Sparkle.framework" "$app/Contents/Frameworks/"
cp -R mac/Generated/Resources/ "$app/Contents/Resources/"

plist="$app/Contents/Info.plist"
cp mac/Info.plist "$plist"
version="${MAC_VERSION:-0.1}"
/usr/libexec/PlistBuddy -c "Set :CFBundleShortVersionString $version" -c "Set :CFBundleVersion $version" "$plist"
if [[ -n "${MAC_UPDATE_PUBLIC_KEY:-}" ]]; then
  /usr/libexec/PlistBuddy -c "Add :SUPublicEDKey string $MAC_UPDATE_PUBLIC_KEY" "$plist"
fi

iconset="$(mktemp -d)/Haoly.iconset"
mkdir "$iconset"
for size in 16 32 128 256 512; do
  sips --resampleHeightWidth $size $size mac/Icon.png --out "$iconset/icon_${size}x${size}.png" >/dev/null
  sips --resampleHeightWidth $((size * 2)) $((size * 2)) mac/Icon.png --out "$iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil --convert icns --output "$app/Contents/Resources/Haoly.icns" "$iconset"

# Signed without a developer certificate, so macOS asks before the first opening. The
# download page explains it. Sparkle.framework comes signed the same way.
codesign --force --sign - "$app"
codesign --verify --deep --strict "$app"
echo "Built $app"

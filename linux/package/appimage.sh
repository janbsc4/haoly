#!/bin/bash
# Builds the Qt app and puts it into linux/build/Haoly-x86_64.AppImage with what core.sh built,
# Qt and the cards. Runs in the container of linux/build.sh.
set -euo pipefail
cd "$(dirname "$0")/.."
version="${LINUX_VERSION:-0.1}"

cmake -S app -B build/app -G Ninja -DCMAKE_BUILD_TYPE=Release -DCMAKE_PREFIX_PATH="$QT_ROOT" \
  -DHAOLY_VERSION="$version" -DHAOLY_UPDATE_KEY="${LINUX_UPDATE_KEY:-}" >/dev/null
ninja -C build/app

app=build/AppDir
rm -rf "$app"
mkdir -p "$app/usr/bin" "$app/usr/lib" "$app/usr/share/haoly" "$app/usr/qt/lib" "$app/usr/qt/translations" \
  "$app/usr/share/applications" "$app/usr/share/metainfo" "$app/usr/share/icons/hicolor/512x512/apps"
install -s build/app/haoly "$app/usr/bin/haoly"
cp build/libhaoly.so "$app/usr/lib/"
# For AppRun.
mkdir "$app/usr/lib/curl-gnutls"
ln -s /usr/lib/x86_64-linux-gnu/libcurl-gnutls.so.4 "$app/usr/lib/curl-gnutls/libcurl.so.4"
cp -R ../mac/Generated/Resources "$app/usr/share/haoly/content"

# For systems without a Chinese font: the characters of GB 2312, which are all that the cards use
# and nearly all that Léi does.
if [[ ! -f build/hanzi.otf ]]; then
  python3 - > build/characters.txt <<'PYTHON'
print("".join(bytes([a, b]).decode("gb2312", "ignore") for a in range(0xA1, 0xF8) for b in range(0xA1, 0xFF)))
PYTHON
  # The Simplified Chinese face of the collection.
  pyftsubset /usr/share/fonts/opentype/noto/NotoSansCJK-Bold.ttc --font-number=2 --text-file=build/characters.txt \
    --unicodes=U+0020-024F --layout-features='' --no-hinting --desubroutinize --output-file=build/hanzi.otf
fi
cp build/hanzi.otf "$app/usr/share/haoly/"

# The voice, and what runs it.
if [[ ! -f build/voice/voice.onnx || package/voice.py -nt build/voice/voice.onnx ]]; then
  python3 package/voice.py /opt/voice build/voice
fi
cp -R build/voice package/licenses.txt "$app/usr/share/haoly/"
cp -L "$ONNX_ROOT/lib/libonnxruntime.so.1" "$app/usr/lib/"

# MARK: Qt, for systems whose own is too old or missing

plugins=(
  platforms/libq{xcb,wayland-egl,wayland-generic,offscreen}.so
  wayland-shell-integration/libxdg-shell.so wayland-decoration-client/libadwaita.so
  wayland-graphics-integration-client/libqt-plugin-wayland-egl.so
  xcbglintegrations/libqxcb-{egl,glx}-integration.so platformthemes/libqxdgdesktopportal.so
  platforminputcontexts/lib{compose,ibus}platforminputcontextplugin.so
  iconengines/libqsvgicon.so imageformats/libqsvg.so
)
for plugin in "${plugins[@]}"; do install -D "$QT_ROOT/plugins/$plugin" "$app/usr/qt/plugins/$plugin"; done
cp "$QT_ROOT"/translations/qtbase_{es,en}.qm "$app/usr/qt/translations/"
# Every library those need that is Qt's, or that a desktop may well not have.
needed="$(find "$app/usr/qt/plugins" "$app/usr/bin" -type f -exec env LD_LIBRARY_PATH="$QT_ROOT/lib:$app/usr/lib" ldd {} +)"
if grep 'not found' <<<"$needed"; then exit 1; fi
awk '$3 ~ /^\// { print $3 }' <<<"$needed" | sort -u \
  | grep -E '/libQt6|/libicu|/libxcb-(cursor|icccm|image|keysyms|render-util|util|xinerama|xkb)|/libxkbcommon' \
  | xargs -I{} cp -L {} "$app/usr/qt/lib/"
find "$app/usr/qt" -name '*.so*' -exec strip --strip-unneeded {} +

# MARK: The licenses that licenses.txt names

licenses="$app/usr/share/haoly/licenses"
mkdir "$licenses"
cp -L /usr/share/common-licenses/{Apache-2.0,GPL-3,LGPL-3} "$licenses/"
cp /usr/share/swift/LICENSE.txt "$licenses/Swift"
cp "$ONNX_ROOT/LICENSE" "$licenses/onnxruntime"
cp "$ONNX_ROOT/ThirdPartyNotices.txt" "$licenses/onnxruntime-notices"
cp /usr/share/doc/libicu70/copyright "$licenses/ICU"
for package in libxcb-{cursor0,icccm4,image0,keysyms1,render-util0,util1,xkb1} libxkbcommon0 libxkbcommon-x11-0 fonts-noto-cjk; do
  cp "/usr/share/doc/$package/copyright" "$licenses/$package"
done

# MARK: What the desktop shows

name=app.haoly.Haoly
desktop-file-validate "package/$name.desktop"
appstreamcli validate --no-net "package/$name.metainfo.xml"
cp "package/$name.desktop" "$app/usr/share/applications/"
sed "s|  <content_rating|  <releases><release version=\"$version\" date=\"$(date -u +%F)\"/></releases>\n&|" \
  "package/$name.metainfo.xml" > "$app/usr/share/metainfo/$name.appdata.xml"
cp ../public/icon-512.png "$app/usr/share/haoly/haoly.png"
cp ../public/icon-512.png "$app/usr/share/icons/hicolor/512x512/apps/$name.png"
cp "$app/usr/share/icons/hicolor/512x512/apps/$name.png" "$app/$name.png"
ln -s "$name.png" "$app/.DirIcon"
ln -s "usr/share/applications/$name.desktop" "$app/$name.desktop"
cp package/AppRun "$app/"

ARCH=x86_64 VERSION="$version" APPIMAGE_EXTRACT_AND_RUN=1 /opt/appimagetool-x86_64.AppImage \
  --runtime-file /opt/runtime-x86_64 "$app" build/new.AppImage
# The old one may be open, and stays whole until it is closed.
mv build/new.AppImage build/Haoly-x86_64.AppImage

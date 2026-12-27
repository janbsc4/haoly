#!/bin/bash
# Builds linux/build/libhaoly.so: the Swift core and its bridge, with the Swift runtime inside.
# Runs in the container of linux/build.sh.
set -euo pipefail
cd "$(dirname "$0")/.."

swift build --configuration release --product haoly
# Not every object there: an earlier build leaves those of files that are gone since.
mapfile -t built < .build/release/haoly.product/Objects.LinkFileList
libraries=(
  Foundation FoundationNetworking CoreFoundation FoundationInternationalization FoundationEssentials
  _FoundationICU _FoundationCShims _FoundationCollections _CFURLSessionInterface
  swiftCore swiftSynchronization swiftDispatch dispatch BlocksRuntime
)
link=(-L/usr/lib/swift_static/linux --start-group "${libraries[@]/#/-l}" --end-group)
# Only our C functions are visible, so that nothing in here clashes with the desktop's libraries.
link+=(--version-script=package/exports.map --gc-sections -s -z defs)
mkdir -p build/curl
# The system's own curl brings its certificates and security updates. This stand-in only names it:
# Ubuntu's names its functions by version, which other distributions' curl does not know.
nm --undefined-only /usr/lib/swift_static/linux/lib{FoundationNetworking,_CFURLSessionInterface}.a 2>/dev/null \
  | awk '$2 ~ /^curl_/ { print "void " $2 "(void) {}" }' | sort -u > build/curl/curl.c
clang -shared -Wl,-soname,libcurl.so.4 -o build/curl/libcurl.so build/curl/curl.c
swiftc -emit-library -static-stdlib -o build/libhaoly.so \
  "${built[@]}" $(printf -- "-Xlinker %s " "${link[@]}") \
  -Lbuild/curl -lcurl

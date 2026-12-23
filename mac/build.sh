#!/bin/bash
set -e
cd "$(dirname "$0")"
dest="${1:-$PWD/琴伴.app}"
mkdir -p "$dest/Contents/MacOS"
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
clang -fblocks -c Input.c -o "$tmp/input.o"
swiftc -parse-as-library -import-objc-header Input.h Piano.swift Bridge.swift Coach.swift "$tmp/input.o" -framework CoreMIDI -o "$dest/Contents/MacOS/Keys"
cat > "$dest/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>local.qinban.studio</string>
<key>CFBundleName</key><string>琴伴</string>
<key>CFBundleExecutable</key><string>Keys</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>CFBundleShortVersionString</key><string>0.8.2</string>
<key>NSLocalNetworkUsageDescription</key><string>通过局域网向配对的 iPad 发送琴键和力度。</string>
<key>NSHighResolutionCapable</key><true/>
</dict></plist>
PLIST
mkdir -p "$dest/Contents/Resources"
rm -rf "$dest/Contents/Resources/web"
cp -R ../dist "$dest/Contents/Resources/web"
library="$dest/Contents/Resources/Practice"
rm -rf "$library"
mkdir -p "$library"
if [[ -d ../local-scores ]]; then
  find ../local-scores -maxdepth 1 -type f \( -iname '*.mid' -o -iname '*.midi' -o -iname '*.musicxml' -o -iname '*.mxl' -o -iname '*.xml' \) -exec cp {} "$library/" \;
fi
codesign --force --sign - "$dest"

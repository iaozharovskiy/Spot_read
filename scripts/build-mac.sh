#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
[[ "$(uname -s)-$(uname -m)" == "Darwin-arm64" ]] || { echo 'macOS arm64 required' >&2; exit 1; }
project="$PWD"
build="${1:?Supply an absolute working directory outside the source tree}"
mkdir -p "$build"
cd "$build"
function fetch_archive() {
  local archive="$1" url="$2" digest="$3"
  if [[ ! -f "$archive" ]]; then
    curl -fsSL --retry 2 -o "$archive.part" "$url/$archive"
    mv "$archive.part" "$archive"
  fi
  echo "$digest  $archive" | shasum -a 256 -c -
}
fetch_archive electron-v45.7.0-darwin-arm64.zip https://github.com/electron/electron/releases/download/v45.7.0 6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3
fetch_archive tunnel-client-v0.0.23-darwin-arm64.zip https://github.com/openai/tunnel-client/releases/download/v0.0.23 945de1baef2786169f61ea487e6ba5d97ceaa675fa4d4be6f96908eba70232e7
stage="$(mktemp -d "$build/assemble.XXXXXX")"
cd "$stage"
ditto -x -k "$build/electron-v45.7.0-darwin-arm64.zip" .
unzip -qo "$build/tunnel-client-v0.0.23-darwin-arm64.zip" -d transport
mv Electron.app SpotRead.app
bundle=SpotRead.app/Contents
resources="$bundle/Resources"
package="$resources/app"
mkdir -p "$package" "$resources/Notices" SpotRead.iconset
mv "$bundle/MacOS/Electron" "$bundle/MacOS/SpotRead"
rm "$resources/default_app.asar"
cp "$project"/apps/desktop/{index.html,view.js,main.cjs,preload.cjs,style.css,settings.cjs,sources.js,pairs.cjs,autoconfig.cjs,tokens.css,mark.svg} "$package/"
cp "$project"/packages/core/{context,channel,broker,selftest,redact}.cjs "$package/"
cp "$project/clients/stdio/server.cjs" "$package/stdio-server.cjs"
cp "$project/LICENSE" "$resources/Notices/SpotRead-LICENSE"
cp "$project"/packages/transport/{client,http-mcp,web-tunnel}.cjs transport/tunnel-client "$package/"
swiftc -O -module-cache-path "$build/Modules" "$project/packages/mcp/main.swift" -o "$package/spotread-mcp"
codesign --force --sign - "$package/spotread-mcp"
cp LICENSE LICENSES.chromium.html "$resources/Notices/"
cp transport/LICENSE "$resources/Notices/Tunnel-LICENSE"
cp transport/NOTICE transport/*licenses.txt transport/*.spdx.json "$resources/Notices/"
node -e 'const fs=require("node:fs");fs.writeFileSync(process.argv[2],require("node:module").stripTypeScriptTypes(fs.readFileSync(process.argv[1],"utf8")))' "$project/packages/transport/lifecycle.cts" "$package/lifecycle.cjs"
version="${VERSION:-0.4.0}"
echo "{\"name\":\"spotread\",\"productName\":\"SpotRead\",\"version\":\"$version\",\"main\":\"main.cjs\"}" > "$package/package.json"
swift -module-cache-path "$build/Modules" "$project/scripts/icons.swift"
node "$project/scripts/icns.cjs"
cp SpotRead.icns "$resources/SpotRead.icns"
cp tray*.png "$package/"
node "$project/scripts/grain.cjs" "$package/grain.png"
for field in CFBundleExecutable CFBundleName CFBundleDisplayName; do
  /usr/libexec/PlistBuddy -c "Set :$field SpotRead" "$bundle/Info.plist"
done
for entry in 'CFBundleIdentifier dev.spotread.desktop' 'CFBundleIconFile SpotRead.icns' 'CFBundleVersion 4' "CFBundleShortVersionString $version"; do
  /usr/libexec/PlistBuddy -c "Set :$entry" "$bundle/Info.plist"
done
for field in ElectronAsarIntegrity NSCameraUsageDescription NSMicrophoneUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSAudioCaptureUsageDescription; do
  /usr/libexec/PlistBuddy -c "Delete :$field" "$bundle/Info.plist"
done
for lib in "$bundle"/Frameworks/*.framework; do codesign --force --deep --sign - "$lib"; done
for helper in "$bundle"/Frameworks/*.app; do codesign --force --deep --sign - "$helper"; done
bash "$project/scripts/package-connectors.sh"
mkdir -p "$resources/Connectors"
cp "$project"/dist/{SpotRead-VSCode.vsix,SpotRead-Claude.mcpb} "$resources/Connectors/"
codesign --force --sign - SpotRead.app
codesign --verify --deep --strict SpotRead.app
echo "3f155c955bc34a52bcb4bca567396d82838c69b68ecf6e89c4657008b6900eb7  $package/tunnel-client" | shasum -a 256 -c -
mkdir -p "$project/dist"
if [[ -d "$project/dist/SpotRead.app" ]]; then
  mv "$project/dist/SpotRead.app" "$stage/previous.app"
fi
mv SpotRead.app "$project/dist/SpotRead.app"
echo 'Built dist/SpotRead.app'

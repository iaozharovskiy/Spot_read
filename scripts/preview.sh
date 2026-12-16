#!/bin/bash
# Cross-package local-only previews on Apple Silicon. Supply a separate build cache.
set -euo pipefail
cd "$(dirname "$0")/.."
project="$PWD"
build="${1:?Supply an absolute build cache path}"
target="${2:?Supply a platform and architecture}"
case "$target" in
  darwin-arm64) digest=6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3 ;;
  darwin-x64) digest=1c1610dd4f2176690ad8b89a4db62f1beef155c05db372bd5c5c4493f5bc3091 ;;
  win32-arm64) digest=b4756526bc623e05e30449d5b514f7bd80e4b0c9179bffd0ef3898d88b6f3c4f ;;
  win32-x64) digest=911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82 ;;
  linux-arm64) digest=34f0aa414768e9703a00dc64fcd9e318ed4a65fa182e4ccac5e6b2e86c1121a8 ;;
  linux-x64) digest=12d485d751fd7b301898d7186704f8826e639d9d246be12edc7f3bb0090e768d ;;
  *) exit 2 ;;
esac
mkdir -p "$build" "$project/dist/installers"
out="$project/dist/installers"
arch="${target#*-}"
version="${VERSION:-0.4.0}"
bash scripts/package-connectors.sh
cd "$build"
archive=electron-v45.7.0-$target.zip
if [[ ! -f "$archive" ]]; then
  curl -fsSL --retry 2 -o "$archive.$$.part" "https://github.com/electron/electron/releases/download/v45.7.0/$archive"
  mv "$archive.$$.part" "$archive"
fi
echo "$digest  $archive" | shasum -a 256 -c -
stage="$(mktemp -d "$build/preview.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
cd "$stage"
mkdir SpotRead.iconset payload
swift -module-cache-path "$build/Modules" "$project/scripts/icons.swift"
if [[ "$target" == darwin-* ]]; then
  ditto -x -k "$build/$archive" .
  app="payload/SpotRead Preview.app"
  mv Electron.app "$app"
  bundle="$app/Contents"
  res="$bundle/Resources"
  mv LICENSE "$res/Electron-LICENSE"
  mv LICENSES.chromium.html "$res/"
  mv "$bundle/MacOS/Electron" "$bundle/MacOS/SpotRead"
  node "$project/scripts/icns.cjs"
  cp SpotRead.icns "$res/"
  plist="$bundle/Info.plist"
  for field in CFBundleName CFBundleDisplayName; do
    /usr/libexec/PlistBuddy -c "Set :$field SpotRead Preview" "$plist"
  done
  for entry in 'CFBundleExecutable SpotRead' 'CFBundleIdentifier dev.spotread.preview' 'CFBundleIconFile SpotRead.icns' 'CFBundleVersion 4' "CFBundleShortVersionString $version"; do
    /usr/libexec/PlistBuddy -c "Set :$entry" "$plist"
  done
  for field in ElectronAsarIntegrity NSCameraUsageDescription NSMicrophoneUsageDescription NSBluetoothAlwaysUsageDescription NSBluetoothPeripheralUsageDescription NSAudioCaptureUsageDescription; do
    /usr/libexec/PlistBuddy -c "Delete :$field" "$plist"
  done
else
  unzip -qo "$build/$archive" -d payload
  res=payload/resources
fi
rm "$res/default_app.asar"
pkg="$res/app"
mkdir -p "$pkg" "$res/Connectors"
cp "$project"/dist/{SpotRead-VSCode.vsix,SpotRead-Claude.mcpb} "$res/Connectors/"
cp "$project"/apps/desktop/{index.html,view.js,main.cjs,preload.cjs,style.css,settings.cjs,sources.js,pairs.cjs,autoconfig.cjs,tokens.css,mark.svg} "$pkg/"
cp "$project"/packages/core/{context,channel,broker,selftest,redact}.cjs "$pkg/"
cp "$project/clients/stdio/server.cjs" "$pkg/stdio-server.cjs"
cp "$project"/packages/transport/{client,http-mcp,web-tunnel}.cjs "$pkg/"
cp "$project/LICENSE" "$res/SpotRead-LICENSE"
cp tray*.png "$pkg/"
cp SpotRead.iconset/icon_32x32.png "$pkg/icon.png"
node "$project/scripts/grain.cjs" "$pkg/grain.png"
node -e 'const fs=require("node:fs");fs.writeFileSync(process.argv[2],require("node:module").stripTypeScriptTypes(fs.readFileSync(process.argv[1],"utf8")))' "$project/packages/transport/lifecycle.cts" "$pkg/lifecycle.cjs"
echo "{\"name\":\"spotread-preview\",\"productName\":\"SpotRead Preview\",\"version\":\"$version\",\"preview\":true,\"main\":\"main.cjs\"}" > "$pkg/package.json"
case "$target" in
 darwin-*)
  for lib in "$bundle"/Frameworks/*.framework "$bundle"/Frameworks/*.app; do
    codesign --force --deep --sign - "$lib"
  done
  codesign --force --sign - "$app"
  codesign --verify --deep --strict "$app"
  pkgbuild --analyze --root payload components.plist
  plutil -replace 0.BundleIsRelocatable -bool NO components.plist
  /usr/libexec/PlistBuddy -c 'Set :0:BundleOverwriteAction upgrade' components.plist
  name="SpotRead-$version-macOS-$arch.pkg"
  pkgbuild --root payload --install-location /Applications --component-plist components.plist --identifier dev.spotread.preview --version "$version" "$name"
  pkgutil --expand-full "$name" expanded
  codesign --verify --deep --strict "expanded/Payload/SpotRead Preview.app"
  mv "$name" "$out/"
  ;;
 win32-*)
  mv payload/electron.exe payload/SpotRead.exe
  cp "$project/scripts/setup.nsi" .
  node "$project/scripts/windows.cjs"
  makensis -V2 "-DARCH=$arch" "-DVERSION=$version" setup.nsi
  mv "SpotRead-$version-Windows-$arch.exe" "$out/"
  ;;
 linux-*)
  mv payload/electron payload/spotread
  mv payload SpotRead
  tar czf "$out/SpotRead-$version-Linux-$arch.tar.gz" SpotRead
  ;;
esac

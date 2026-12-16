#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
dest="${1:?Supply an empty temporary QA directory}"
mkdir -p "$dest"
qa="$dest/SpotRead QA.app"
[[ ! -e "$qa" && ! -e "$dest/smoke.json" ]]
ditto dist/SpotRead.app "$qa"
dir="$qa/Contents/Resources/app"
cp tests/electron-smoke.cjs "$dir/"
printf '%s\n' '{"name":"spotread-qa","productName":"SpotRead QA","version":"0.4.0","main":"electron-smoke.cjs"}' > "$dir/package.json"
for field in CFBundleName CFBundleDisplayName; do
  /usr/libexec/PlistBuddy -c "Set :$field SpotRead QA" "$qa/Contents/Info.plist"
done
/usr/libexec/PlistBuddy -c 'Set :CFBundleIdentifier dev.spotread.qa' "$qa/Contents/Info.plist"
codesign --force --sign - "$qa"
codesign --verify --deep --strict "$qa"
echo 'Open SpotRead QA, run the local test, wait five seconds, then close its window. Read smoke.json beside the test app.'

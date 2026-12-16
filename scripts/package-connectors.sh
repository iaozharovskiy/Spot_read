#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p dist/local-mcp
stage="$(mktemp -d "$PWD/dist/connectors.XXXXXX")"
trap 'rm -rf "$stage"' EXIT
mkdir -p "$stage"/{mcp,vsix/extension}
cp clients/stdio/server.cjs packages/core/channel.cjs LICENSE dist/local-mcp/
cp dist/local-mcp/{server.cjs,channel.cjs,LICENSE} clients/stdio/manifest.json "$stage/mcp/"
cp adapters/vscode/{package.json,extension.cjs} packages/core/channel.cjs LICENSE "$stage/vsix/extension/"
cat > "$stage/vsix/[Content_Types].xml" <<'XML'
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Override PartName="/extension/LICENSE" ContentType="text/plain"/>
</Types>
XML
cat > "$stage/vsix/extension.vsixmanifest" <<XML
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="spotread-bridge" Version="${VERSION:-0.4.0}" Publisher="spotread-local"/>
    <DisplayName>SpotRead Bridge</DisplayName>
    <Description>Choose workspace text tabs in SpotRead.</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.90.0"/></Properties>
    <License>extension/LICENSE</License>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>
XML
(cd "$stage/vsix" && zip -qXr ../SpotRead-VSCode.vsix .)
(cd "$stage/mcp" && zip -qXr ../SpotRead-Claude.mcpb .)
for archive in "$stage"/SpotRead-*; do
  unzip -tq "$archive"
  mv "$archive" dist/
done

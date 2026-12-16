'use strict';
// Cross-platform zero-dependency packager for SpotRead-VSCode.vsix, SpotRead-Claude.mcpb, and dist/local-mcp/.
const fs=require('node:fs');
const path=require('node:path');
const zlib=require('node:zlib');

const root=path.resolve(__dirname,'..');
const version=process.env.VERSION||'0.4.0';

function writeZip(outPath,entries){
  const localParts=[];
  const centralParts=[];
  let offset=0;
  for(const {name,data} of entries){
    const nameBuf=Buffer.from(name.replaceAll('\\','/'),'utf8');
    const raw=Buffer.isBuffer(data)?data:Buffer.from(data,'utf8');
    const compressed=zlib.deflateRawSync(raw,{level:9});
    const crc=zlib.crc32(raw)>>>0;

    const local=Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50,0);
    local.writeUInt16LE(20,4); // version needed
    local.writeUInt16LE(0x0800,6); // UTF-8 filename flag
    local.writeUInt16LE(8,8); // deflate
    local.writeUInt16LE(0,10); // mod time
    local.writeUInt16LE(0x5421,12); // fixed deterministic date
    local.writeUInt32LE(crc,14);
    local.writeUInt32LE(compressed.length,18);
    local.writeUInt32LE(raw.length,22);
    local.writeUInt16LE(nameBuf.length,26);
    local.writeUInt16LE(0,28);
    localParts.push(local,nameBuf,compressed);

    const central=Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50,0);
    central.writeUInt16LE(20,4); // version made by
    central.writeUInt16LE(20,6); // version needed
    central.writeUInt16LE(0x0800,8); // UTF-8 flag
    central.writeUInt16LE(8,10); // deflate
    central.writeUInt16LE(0,12);
    central.writeUInt16LE(0x5421,14);
    central.writeUInt32LE(crc,16);
    central.writeUInt32LE(compressed.length,20);
    central.writeUInt32LE(raw.length,24);
    central.writeUInt16LE(nameBuf.length,28);
    central.writeUInt16LE(0,30);
    central.writeUInt16LE(0,32);
    central.writeUInt16LE(0,34);
    central.writeUInt16LE(0,36);
    central.writeUInt32LE(0,38);
    central.writeUInt32LE(offset,42);
    centralParts.push(central,nameBuf);

    offset+=local.length+nameBuf.length+compressed.length;
  }
  const centralBuf=Buffer.concat(centralParts);
  const eocd=Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50,0);
  eocd.writeUInt16LE(0,4);
  eocd.writeUInt16LE(0,6);
  eocd.writeUInt16LE(entries.length,8);
  eocd.writeUInt16LE(entries.length,10);
  eocd.writeUInt32LE(centralBuf.length,12);
  eocd.writeUInt32LE(offset,16);
  eocd.writeUInt16LE(0,20);

  fs.mkdirSync(path.dirname(outPath),{recursive:true});
  fs.writeFileSync(outPath,Buffer.concat([...localParts,centralBuf,eocd]));
}

function packageConnectors(){
  const distDir=path.join(root,'dist');
  const localMcpDir=path.join(distDir,'local-mcp');
  fs.mkdirSync(localMcpDir,{recursive:true});

  const serverSrc=fs.readFileSync(path.join(root,'clients/stdio/server.cjs'));
  const channelSrc=fs.readFileSync(path.join(root,'packages/core/channel.cjs'));
  const licenseSrc=fs.readFileSync(path.join(root,'LICENSE'));
  const manifestSrc=fs.readFileSync(path.join(root,'clients/stdio/manifest.json'));
  const vscodePkgSrc=fs.readFileSync(path.join(root,'adapters/vscode/package.json'));
  const vscodeExtSrc=fs.readFileSync(path.join(root,'adapters/vscode/extension.cjs'));

  fs.writeFileSync(path.join(localMcpDir,'server.cjs'),serverSrc);
  fs.writeFileSync(path.join(localMcpDir,'channel.cjs'),channelSrc);
  fs.writeFileSync(path.join(localMcpDir,'LICENSE'),licenseSrc);

  const contentTypes=`<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="json" ContentType="application/json"/>
  <Default Extension="cjs" ContentType="application/javascript"/>
  <Default Extension="vsixmanifest" ContentType="text/xml"/>
  <Override PartName="/extension/LICENSE" ContentType="text/plain"/>
</Types>
`;
  const vsixManifest=`<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="spotread-bridge" Version="${version}" Publisher="spotread-local"/>
    <DisplayName>SpotRead Bridge</DisplayName>
    <Description>Choose workspace text tabs in SpotRead.</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="^1.90.0"/></Properties>
    <License>extension/LICENSE</License>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>
`;

  const vsixPath=path.join(distDir,'SpotRead-VSCode.vsix');
  const mcpbPath=path.join(distDir,'SpotRead-Claude.mcpb');

  writeZip(vsixPath,[
    {name:'[Content_Types].xml',data:contentTypes},
    {name:'extension.vsixmanifest',data:vsixManifest},
    {name:'extension/package.json',data:vscodePkgSrc},
    {name:'extension/extension.cjs',data:vscodeExtSrc},
    {name:'extension/channel.cjs',data:channelSrc},
    {name:'extension/LICENSE',data:licenseSrc}
  ]);

  writeZip(mcpbPath,[
    {name:'server.cjs',data:serverSrc},
    {name:'channel.cjs',data:channelSrc},
    {name:'LICENSE',data:licenseSrc},
    {name:'manifest.json',data:manifestSrc}
  ]);

  return {vsixPath,mcpbPath,localMcpDir};
}

if(require.main===module){
  const res=packageConnectors();
  console.log('Packaged connectors:',path.basename(res.vsixPath),path.basename(res.mcpbPath));
}
module.exports={packageConnectors,writeZip};

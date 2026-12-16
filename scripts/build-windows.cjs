'use strict';
// Cross-platform zero-dependency builder for SpotRead Windows installers (x64 / arm64).
// Works natively on Windows (GitHub Actions windows-latest or local Windows) and macOS/Linux (with makensis).
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');
const {execFileSync}=require('node:child_process');
const {stripTypeScriptTypes}=require('node:module');
const {packageConnectors}=require('./package-connectors.cjs');

const root=path.resolve(__dirname,'..');
const ELECTRON_VERSION='45.7.0';
const DIGESTS={
  x64:'911cf1d9f6f0af55971f53a3e316b5c22706eaba6c54095f976446932c3cfd82',
  arm64:'b4756526bc623e05e30449d5b514f7bd80e4b0c9179bffd0ef3898d88b6f3c4f'
};

function sha256File(filePath){
  const hash=crypto.createHash('sha256');
  const fd=fs.openSync(filePath,'r');
  const buf=Buffer.allocUnsafe(256*1024);
  try{
    let n;
    while((n=fs.readSync(fd,buf,0,buf.length,null))>0)hash.update(buf.subarray(0,n));
  }finally{fs.closeSync(fd);}
  return hash.digest('hex');
}

async function fetchArchive(cacheDir,arch){
  const expected=DIGESTS[arch];
  if(!expected)throw Error(`Unsupported Windows arch: ${arch} (expected x64 or arm64)`);
  const archive=`electron-v${ELECTRON_VERSION}-win32-${arch}.zip`;
  const dest=path.join(cacheDir,archive);
  fs.mkdirSync(cacheDir,{recursive:true});
  if(!fs.existsSync(dest)){
    const url=`https://github.com/electron/electron/releases/download/v${ELECTRON_VERSION}/${archive}`;
    console.log(`Downloading ${url}...`);
    const res=await fetch(url,{redirect:'follow'});
    if(!res.ok)throw Error(`Failed to download ${url}: HTTP ${res.status}`);
    const part=`${dest}.${process.pid}.part`;
    const bytes=Buffer.from(await res.arrayBuffer());
    fs.writeFileSync(part,bytes);
    fs.renameSync(part,dest);
  }
  const actual=sha256File(dest);
  if(actual!==expected){
    throw Error(`SHA-256 mismatch for ${archive}: expected ${expected}, got ${actual}`);
  }
  console.log(`Verified ${archive} (${actual.slice(0,12)}...)`);
  return dest;
}

function extractZip(zipPath,outDir){
  fs.mkdirSync(outDir,{recursive:true});
  if(process.platform==='win32'){
    // Use Windows System32 bsdtar explicitly (Git Bash GNU tar cannot extract .zip).
    const winTar=path.join(process.env.SystemRoot||'C:\\Windows','System32','tar.exe');
    if(fs.existsSync(winTar)){
      execFileSync(winTar,['-xf',zipPath,'-C',outDir],{stdio:'inherit'});
    }else{
      execFileSync('powershell.exe',['-NoProfile','-Command',
        `Expand-Archive -LiteralPath '${zipPath.replaceAll("'","''")}' -DestinationPath '${outDir.replaceAll("'","''")}' -Force`],
        {stdio:'inherit'});
    }
  }else{
    execFileSync('unzip',['-qo',zipPath,'-d',outDir],{stdio:'inherit'});
  }
}

function findMakensis(){
  const flag=process.platform==='win32'?'/':'-';
  const candidates=process.platform==='win32'
    ?['makensis.exe','C:\\Program Files (x86)\\NSIS\\makensis.exe','C:\\Program Files\\NSIS\\makensis.exe']
    :['makensis','/opt/homebrew/bin/makensis','/usr/local/bin/makensis'];
  for(const bin of candidates){
    try{
      execFileSync(bin,[`${flag}VERSION`],{stdio:'ignore'});
      return bin;
    }catch{}
  }
  return null;
}

async function build({cacheDir,arch='x64',version=process.env.VERSION||'0.4.0'}){
  if(!cacheDir)throw Error('Usage: node scripts/build-windows.cjs <cache-dir> [x64|arm64] [version]');
  const absCache=path.resolve(cacheDir);
  const outDir=path.join(root,'dist','installers');
  fs.mkdirSync(outDir,{recursive:true});

  packageConnectors();
  const archivePath=await fetchArchive(absCache,arch);

  const stage=fs.mkdtempSync(path.join(absCache,'win-preview-'));
  try{
    const payload=path.join(stage,'payload');
    extractZip(archivePath,payload);

    const res=path.join(payload,'resources');
    const defaultAsar=path.join(res,'default_app.asar');
    if(fs.existsSync(defaultAsar))fs.rmSync(defaultAsar,{force:true});

    const pkg=path.join(res,'app');
    const connectors=path.join(res,'Connectors');
    const iconset=path.join(stage,'SpotRead.iconset');
    fs.mkdirSync(pkg,{recursive:true});
    fs.mkdirSync(connectors,{recursive:true});
    fs.mkdirSync(iconset,{recursive:true});

    // Copy pre-rendered reusable PNG icons (avoids Swift dependency on Windows/Linux).
    for(const size of [16,32,128,256]){
      const name=`icon_${size}x${size}.png`;
      fs.copyFileSync(path.join(root,'scripts','win-icons',name),path.join(iconset,name));
    }
    fs.copyFileSync(path.join(iconset,'icon_32x32.png'),path.join(pkg,'icon.png'));

    // Copy bundled extensions.
    for(const file of ['SpotRead-VSCode.vsix','SpotRead-Claude.mcpb']){
      fs.copyFileSync(path.join(root,'dist',file),path.join(connectors,file));
    }

    // Copy desktop UI, core, transport, and bundled stdio bridge.
    const desktopFiles=['index.html','view.js','main.cjs','preload.cjs','style.css','settings.cjs',
      'sources.js','pairs.cjs','autoconfig.cjs','tokens.css','mark.svg'];
    for(const f of desktopFiles){
      fs.copyFileSync(path.join(root,'apps','desktop',f),path.join(pkg,f));
    }
    for(const f of ['context.cjs','channel.cjs','broker.cjs','selftest.cjs','redact.cjs']){
      fs.copyFileSync(path.join(root,'packages','core',f),path.join(pkg,f));
    }
    fs.copyFileSync(path.join(root,'clients','stdio','server.cjs'),path.join(pkg,'stdio-server.cjs'));
    for(const f of ['client.cjs','http-mcp.cjs','web-tunnel.cjs']){
      fs.copyFileSync(path.join(root,'packages','transport',f),path.join(pkg,f));
    }
    fs.copyFileSync(path.join(root,'LICENSE'),path.join(res,'SpotRead-LICENSE'));

    // Strip TypeScript types from lifecycle.cts and generate grain.png.
    const lifecycleSrc=fs.readFileSync(path.join(root,'packages','transport','lifecycle.cts'),'utf8');
    fs.writeFileSync(path.join(pkg,'lifecycle.cjs'),stripTypeScriptTypes(lifecycleSrc),'utf8');
    execFileSync(process.execPath,[path.join(root,'scripts','grain.cjs'),path.join(pkg,'grain.png')],{stdio:'inherit'});

    fs.writeFileSync(
      path.join(pkg,'package.json'),
      JSON.stringify({name:'spotread-preview',productName:'SpotRead Preview',version,preview:true,main:'main.cjs'})+'\n'
    );

    // Rename electron.exe -> SpotRead.exe and generate ICO + NSIS uninstall manifest.
    fs.renameSync(path.join(payload,'electron.exe'),path.join(payload,'SpotRead.exe'));
    fs.copyFileSync(path.join(root,'scripts','setup.nsi'),path.join(stage,'setup.nsi'));
    execFileSync(process.execPath,[path.join(root,'scripts','windows.cjs')],{cwd:stage,stdio:'inherit'});

    const makensis=findMakensis();
    if(!makensis){
      throw Error('NSIS (makensis) not found. Install NSIS 3 or run this script via GitHub Actions on windows-latest.');
    }
    const flag=process.platform==='win32'?'/':'-';
    execFileSync(makensis,[`${flag}V2`,`${flag}DARCH=${arch}`,`${flag}DVERSION=${version}`,'setup.nsi'],{cwd:stage,stdio:'inherit'});

    const exeName=`SpotRead-${version}-Windows-${arch}.exe`;
    const srcExe=path.join(stage,exeName);
    const dstExe=path.join(outDir,exeName);
    fs.copyFileSync(srcExe,dstExe);
    const digest=sha256File(dstExe);
    console.log(`Built ${dstExe}`);
    console.log(`SHA-256: ${digest}`);
    return {outFile:dstExe,digest};
  }finally{
    fs.rmSync(stage,{recursive:true,force:true});
  }
}

if(require.main===module){
  const [cacheDir,arch='x64',version]=process.argv.slice(2);
  build({cacheDir,arch,version}).catch(err=>{
    console.error(err.message);
    process.exit(1);
  });
}
module.exports={build};

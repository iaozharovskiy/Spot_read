'use strict';
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');

function loadRedact(){
  try{return require('./redact.cjs').redact;}
  catch{return require('../../packages/core/redact.cjs').redact;}
}
const redact=loadRedact();

function isPlainObject(v){
  return !!v&&typeof v==='object'&&!Array.isArray(v)&&Object.getPrototypeOf(v)===Object.prototype;
}

function resolveBridgePath(baseDir=__dirname){
  const candidates=[
    path.join(baseDir,'stdio-server.cjs'),
    path.resolve(baseDir,'../../clients/stdio/server.cjs'),
    path.resolve(baseDir,'../../dist/local-mcp/server.cjs')
  ];
  for(const p of candidates){
    if(fs.existsSync(p))return p;
  }
  return candidates[0];
}

function buildServerEntry({execPath=process.execPath,bridgePath=resolveBridgePath(),pairingKey}){
  if(typeof pairingKey!=='string'||!/^[\w-]{43}$/.test(pairingKey))throw Error('invalid_pairing');
  return {
    command:execPath,
    args:[bridgePath],
    env:{
      ELECTRON_RUN_AS_NODE:'1',
      SPOTREAD_PAIRING:pairingKey
    }
  };
}

function shellQuote(value,platform=process.platform){
  if(platform==='win32')return '"'+String(value).replaceAll('"','\\"')+'"';
  return "'"+String(value).replaceAll("'",`'\\''`)+"'";
}

function buildCliCommand(clientId,{execPath=process.execPath,bridgePath=resolveBridgePath(),pairingKey,platform=process.platform}){
  if(clientId==='gemini'){
    if(platform==='win32'){
      return `gemini mcp add spotread ${shellQuote(execPath,platform)} ${shellQuote(bridgePath,platform)} -e ELECTRON_RUN_AS_NODE=1 -e SPOTREAD_PAIRING=${pairingKey}`;
    }
    return `gemini mcp add spotread -e ELECTRON_RUN_AS_NODE=1 -e SPOTREAD_PAIRING=${shellQuote(pairingKey,platform)} -- ${shellQuote(execPath,platform)} ${shellQuote(bridgePath,platform)}`;
  }
  if(platform==='win32'){
    return `set ELECTRON_RUN_AS_NODE=1 && set SPOTREAD_PAIRING=${pairingKey} && ${shellQuote(execPath,platform)} ${shellQuote(bridgePath,platform)}`;
  }
  return `ELECTRON_RUN_AS_NODE=1 SPOTREAD_PAIRING=${shellQuote(pairingKey,platform)} ${shellQuote(execPath,platform)} ${shellQuote(bridgePath,platform)}`;
}

function clientTarget(clientId,{homeDir=os.homedir(),platform=process.platform,env=process.env,appBundles}={}){
  if(clientId==='gemini'){
    const dir=path.join(homeDir,'.gemini');
    const configPath=path.join(dir,'settings.json');
    const displayPath='~/.gemini/settings.json';
    return {
      id:'gemini',
      label:'Gemini CLI',
      dir,
      configPath,
      displayPath,
      detectPaths:[dir],
      restartHint:`Config added to ${displayPath}. Restart Gemini CLI to apply.`
    };
  }
  if(clientId==='perplexity'){
    let dir;
    let displayPath;
    const detectPaths=[];
    if(platform==='darwin'){
      dir=path.join(homeDir,'Library','Application Support','Perplexity');
      displayPath='~/Library/Application Support/Perplexity/mcp_config.json';
      detectPaths.push(dir,...(appBundles||['/Applications/Perplexity.app',path.join(homeDir,'Applications','Perplexity.app')]));
    }else if(platform==='win32'){
      const appData=env.APPDATA||path.join(homeDir,'AppData','Roaming');
      dir=path.join(appData,'Perplexity');
      displayPath='%APPDATA%\\Perplexity\\mcp_config.json';
      detectPaths.push(dir);
    }else{
      const xdg=env.XDG_CONFIG_HOME||path.join(homeDir,'.config');
      dir=path.join(xdg,'Perplexity');
      displayPath='~/.config/Perplexity/mcp_config.json';
      detectPaths.push(dir);
    }
    const preferred=path.join(dir,'mcp_config.json');
    const alt=path.join(dir,'config.json');
    let configPath=preferred;
    if(!fs.existsSync(preferred)&&fs.existsSync(alt)){
      try{
        const raw=JSON.parse(fs.readFileSync(alt,'utf8'));
        if(isPlainObject(raw)&&Object.hasOwn(raw,'mcpServers'))configPath=alt;
      }catch{ /* Keep preferred path if alt is unreadable. */ }
    }
    return {
      id:'perplexity',
      label:'Perplexity Desktop',
      dir,
      configPath,
      displayPath,
      detectPaths,
      restartHint:`Config updated in ${displayPath}. Restart Perplexity Desktop to apply.`
    };
  }
  throw Error('unknown_client');
}

function atomicWrite(filePath,content){
  const dir=path.dirname(filePath);
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  const tmp=filePath+'.'+crypto.randomUUID()+'.tmp';
  try{
    fs.writeFileSync(tmp,content,{encoding:'utf8',mode:0o600,flag:'wx'});
    fs.renameSync(tmp,filePath);
  }finally{
    fs.rmSync(tmp,{force:true});
  }
}

function createBackup(filePath){
  const backupPath=filePath+'.bak';
  const data=fs.readFileSync(filePath);
  atomicWrite(backupPath,data);
  return backupPath;
}

function detectClient(clientId,opts={}){
  const target=clientTarget(clientId,opts);
  const installed=target.detectPaths.some(p=>fs.existsSync(p));
  const configExists=fs.existsSync(target.configPath);
  if(!configExists){
    return {
      client:clientId,
      label:target.label,
      installed,
      configExists:false,
      configured:false,
      inSync:false,
      status:installed?'not_configured':'not_installed',
      displayPath:target.displayPath,
      errorCode:null,
      error:null
    };
  }
  try{
    const raw=fs.readFileSync(target.configPath,'utf8');
    const parsed=raw.trim()?JSON.parse(raw):{};
    if(!isPlainObject(parsed))throw Error('Root value must be a JSON object');
    const entry=parsed.mcpServers?.spotread;
    const configured=isPlainObject(entry)&&typeof entry.command==='string'&&Array.isArray(entry.args);
    const execPath=opts.execPath||process.execPath;
    const bridgePath=opts.bridgePath||resolveBridgePath();
    const inSync=configured&&entry.command===execPath&&entry.args[0]===bridgePath&&
      entry.env?.ELECTRON_RUN_AS_NODE==='1'&&
      (!opts.pairingKey||entry.env?.SPOTREAD_PAIRING===opts.pairingKey);
    return {
      client:clientId,
      label:target.label,
      installed:true,
      configExists:true,
      configured,
      inSync,
      status:configured?'configured':'not_configured',
      displayPath:target.displayPath,
      errorCode:null,
      error:null
    };
  }catch(err){
    return {
      client:clientId,
      label:target.label,
      installed:true,
      configExists:true,
      configured:false,
      inSync:false,
      status:'invalid_json',
      displayPath:target.displayPath,
      errorCode:'INVALID_JSON',
      error:redact(`Could not parse ${target.displayPath}: ${err.message}`)
    };
  }
}

function exportConfig(clientId,{pairingKey,execPath=process.execPath,bridgePath=resolveBridgePath(),platform=process.platform}={}){
  const entry=buildServerEntry({execPath,bridgePath,pairingKey});
  const json=JSON.stringify({mcpServers:{spotread:entry}},null,2);
  const cliCommand=buildCliCommand(clientId,{execPath,bridgePath,pairingKey,platform});
  return {
    client:clientId,
    json,
    cliCommand,
    redactedJson:redact(json,[pairingKey])
  };
}

function configureClient(clientId,opts={}){
  const target=clientTarget(clientId,opts);
  const {pairingKey,execPath=process.execPath,bridgePath=resolveBridgePath(),forceCreate=false,platform=process.platform}=opts;
  const entry=buildServerEntry({execPath,bridgePath,pairingKey});
  const exported=exportConfig(clientId,{pairingKey,execPath,bridgePath,platform});
  const installed=target.detectPaths.some(p=>fs.existsSync(p));
  const exists=fs.existsSync(target.configPath);

  if(clientId==='perplexity'&&!installed&&!exists&&!forceCreate){
    return {
      ok:false,
      code:'CLIENT_NOT_FOUND',
      client:clientId,
      displayPath:target.displayPath,
      message:`${target.label} was not detected on disk. You can create a config at ${target.displayPath} or copy the JSON manually.`,
      manualSnippet:exported.json,
      cliCommand:exported.cliCommand
    };
  }

  let base={};
  let backupPath=null;
  if(exists){
    try{
      backupPath=createBackup(target.configPath);
    }catch(err){
      return {
        ok:false,
        code:'IO_ERROR',
        client:clientId,
        displayPath:target.displayPath,
        message:redact(`Could not back up ${target.displayPath}: ${err.message}`,[pairingKey]),
        manualSnippet:exported.json,
        cliCommand:exported.cliCommand
      };
    }
    try{
      const raw=fs.readFileSync(target.configPath,'utf8');
      const parsed=raw.trim()?JSON.parse(raw):{};
      if(!isPlainObject(parsed))throw Error('Root JSON value must be an object');
      base=parsed;
    }catch(err){
      return {
        ok:false,
        code:'INVALID_JSON',
        client:clientId,
        displayPath:target.displayPath,
        backupPath,
        message:redact(`Invalid JSON in ${target.displayPath} (${err.message}). A .bak backup was created and the original file was not overwritten. Copy the JSON snippet to merge manually.`,[pairingKey]),
        manualSnippet:exported.json,
        cliCommand:exported.cliCommand
      };
    }
  }

  const next={
    ...base,
    mcpServers:{
      ...(isPlainObject(base.mcpServers)?base.mcpServers:{}),
      spotread:entry
    }
  };
  try{
    atomicWrite(target.configPath,JSON.stringify(next,null,2)+'\n');
  }catch(err){
    return {
      ok:false,
      code:'IO_ERROR',
      client:clientId,
      displayPath:target.displayPath,
      backupPath,
      message:redact(`Could not write ${target.displayPath}: ${err.message}`,[pairingKey]),
      manualSnippet:exported.json,
      cliCommand:exported.cliCommand
    };
  }
  return {
    ok:true,
    code:'CONFIGURED',
    client:clientId,
    displayPath:target.displayPath,
    backupPath,
    message:target.restartHint,
    manualSnippet:exported.json,
    cliCommand:exported.cliCommand
  };
}

module.exports={
  resolveBridgePath,
  buildServerEntry,
  buildCliCommand,
  clientTarget,
  detectClient,
  configureClient,
  exportConfig
};

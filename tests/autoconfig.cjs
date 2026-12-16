'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {spawn}=require('node:child_process');
const readline=require('node:readline');
const {once}=require('node:events');
const {setTimeout:wait}=require('node:timers/promises');

const {Context}=require('../packages/core/context.cjs');
const {Broker}=require('../packages/core/broker.cjs');
const {newKey}=require('../packages/core/channel.cjs');
const {redact}=require('../packages/core/redact.cjs');
const autoconfig=require('../apps/desktop/autoconfig.cjs');

function tmpHome(t){
  const dir=fs.mkdtempSync(path.join(process.platform==='darwin'?'/private/tmp':os.tmpdir(),'sr-auto-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  return dir;
}

test('Gemini CLI autoconfig creates ~/.gemini/settings.json with ELECTRON_RUN_AS_NODE and merges safely with .bak',t=>{
  const homeDir=tmpHome(t);
  const key=newKey();
  const bridgePath=path.resolve(__dirname,'../clients/stdio/server.cjs');

  assert.equal(autoconfig.detectClient('gemini',{homeDir,bridgePath}).status,'not_installed');

  const first=autoconfig.configureClient('gemini',{homeDir,pairingKey:key,bridgePath,execPath:process.execPath});
  assert.equal(first.ok,true);
  assert.equal(first.code,'CONFIGURED');
  const file=path.join(homeDir,'.gemini','settings.json');
  const saved=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(saved.mcpServers.spotread.command,process.execPath);
  assert.deepEqual(saved.mcpServers.spotread.args,[bridgePath]);
  assert.equal(saved.mcpServers.spotread.env.ELECTRON_RUN_AS_NODE,'1');
  assert.equal(saved.mcpServers.spotread.env.SPOTREAD_PAIRING,key);
  if(process.platform!=='win32')assert.equal(fs.statSync(file).mode&0o777,0o600);

  const detected=autoconfig.detectClient('gemini',{homeDir,bridgePath,execPath:process.execPath,pairingKey:key});
  assert.equal(detected.configured,true);
  assert.equal(detected.inSync,true);

  // Merge preserves unrelated settings and other MCP servers, and creates .bak.
  saved.theme='dark';
  saved.mcpServers.other={command:'echo',args:['ok']};
  fs.writeFileSync(file,JSON.stringify(saved,null,2));
  const key2=newKey();
  const second=autoconfig.configureClient('gemini',{homeDir,pairingKey:key2,bridgePath,execPath:process.execPath});
  assert.equal(second.ok,true);
  assert.equal(second.backupPath,file+'.bak');
  assert(fs.existsSync(file+'.bak'));
  const merged=JSON.parse(fs.readFileSync(file,'utf8'));
  assert.equal(merged.theme,'dark');
  assert.deepEqual(merged.mcpServers.other,{command:'echo',args:['ok']});
  assert.equal(merged.mcpServers.spotread.env.SPOTREAD_PAIRING,key2);
});

test('corrupt JSON config creates .bak, refuses overwrite, and masks secrets in error message',t=>{
  const homeDir=tmpHome(t);
  const key=newKey();
  const dir=path.join(homeDir,'.gemini');
  const file=path.join(dir,'settings.json');
  fs.mkdirSync(dir,{recursive:true});
  const broken='{ "mcpServers": { bad json ';
  fs.writeFileSync(file,broken);

  const det=autoconfig.detectClient('gemini',{homeDir});
  assert.equal(det.status,'invalid_json');
  assert.equal(det.errorCode,'INVALID_JSON');

  const res=autoconfig.configureClient('gemini',{homeDir,pairingKey:key,execPath:process.execPath});
  assert.equal(res.ok,false);
  assert.equal(res.code,'INVALID_JSON');
  assert.equal(fs.readFileSync(file,'utf8'),broken);
  assert.equal(fs.readFileSync(file+'.bak','utf8'),broken);
  assert(!res.message.includes(key));
  assert(res.manualSnippet.includes('ELECTRON_RUN_AS_NODE'));
});

test('Perplexity Desktop missing on disk degrades gracefully and supports forceCreate on macOS and Windows',t=>{
  const homeDir=tmpHome(t);
  const key=newKey();
  const opts={homeDir,platform:'darwin',appBundles:[],pairingKey:key,execPath:process.execPath};

  const det=autoconfig.detectClient('perplexity',opts);
  assert.equal(det.installed,false);
  assert.equal(det.status,'not_installed');

  const soft=autoconfig.configureClient('perplexity',opts);
  assert.equal(soft.ok,false);
  assert.equal(soft.code,'CLIENT_NOT_FOUND');
  assert(!fs.existsSync(path.join(homeDir,'Library','Application Support','Perplexity')));

  const forced=autoconfig.configureClient('perplexity',{...opts,forceCreate:true});
  assert.equal(forced.ok,true);
  const macFile=path.join(homeDir,'Library','Application Support','Perplexity','mcp_config.json');
  assert.equal(JSON.parse(fs.readFileSync(macFile,'utf8')).mcpServers.spotread.env.SPOTREAD_PAIRING,key);

  const winAppData=path.join(homeDir,'AppData','Roaming');
  const winForced=autoconfig.configureClient('perplexity',{
    homeDir,platform:'win32',env:{APPDATA:winAppData},pairingKey:key,execPath:process.execPath,forceCreate:true
  });
  assert.equal(winForced.ok,true);
  assert(fs.existsSync(path.join(winAppData,'Perplexity','mcp_config.json')));
});

test('stdio bridge launches via ELECTRON_RUN_AS_NODE=1 and serves gemini & perplexity roles independently',{timeout:15000},async t=>{
  const homeDir=fs.mkdtempSync(path.join(process.platform==='darwin'?'/private/tmp':os.tmpdir(),'sr-auto-'));
  const prevHome=process.env.HOME;
  const prevProfile=process.env.USERPROFILE;
  process.env.HOME=homeDir;
  if(process.platform==='win32')process.env.USERPROFILE=homeDir;

  const c=new Context(),broker=new Broker(c);
  const procs=[];
  try{
    const tok=require('node:crypto').randomUUID();
    const inst=c.attach('vscode',async token=>({token,text:'hello from editor buffer',revision:7,dirty:true}));
    c.update(inst,{name:'Demo',sources:[{name:'app.js',token:tok,bytes:24}]});
    const [sourceId]=[...c.index.keys()];
    c.select(sourceId,true);

    const bridgePath=path.resolve(__dirname,'../clients/stdio/server.cjs');
    const geminiKey=await broker.open('gemini');
    const perpKey=await broker.open('perplexity');
    const gEntry=autoconfig.buildServerEntry({execPath:process.execPath,bridgePath,pairingKey:geminiKey});
    const pEntry=autoconfig.buildServerEntry({execPath:process.execPath,bridgePath,pairingKey:perpKey});

    function launch(entry){
      const proc=spawn(entry.command,entry.args,{
        cwd:homeDir,
        env:{...process.env,HOME:homeDir,USERPROFILE:homeDir,TMPDIR:homeDir,...entry.env}
      });
      const lines=readline.createInterface({input:proc.stdout});
      procs.push({proc,lines});
      let seq=0;
      async function rpc(method,params={}){
        const line=once(lines,'line',{signal:AbortSignal.timeout(6000)});
        proc.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++seq,method,params})+'\n');
        return JSON.parse((await line)[0]).result;
      }
      return {rpc};
    }

    const gClient=launch(gEntry);
    const pClient=launch(pEntry);
    await gClient.rpc('initialize',{protocolVersion:'2025-11-25'});
    await pClient.rpc('initialize',{protocolVersion:'2025-11-25'});

    for(let i=0;i<150;i++){
      if(c.clients.has('gemini')&&c.clients.has('perplexity'))break;
      await wait(20);
    }
    assert(c.clients.has('gemini')&&c.clients.has('perplexity'));

    c.grant('gemini',true);
    const gRes=await gClient.rpc('tools/call',{name:'read_selected_sources',arguments:{}});
    assert.equal(gRes.isError,false);
    assert.equal(JSON.parse(gRes.content[0].text)[0].text,'hello from editor buffer');

    // Perplexity is not granted yet -> denied independently.
    const pRes=await pClient.rpc('tools/call',{name:'read_selected_sources',arguments:{}});
    assert.equal(pRes.isError,true);
    assert.equal(pRes.content[0].text,'permission_denied');

    // Telemetry recorded for gemini.
    const gView=c.view().clients.find(x=>x.role==='gemini');
    assert.equal(gView.lastReadFilesCount,1);
    assert.equal(gView.lastReadBytes,24);
    assert(gView.lastReadAt);
  }finally{
    for(const {proc,lines} of procs){
      lines.close();
      proc.stdin.end();
      if(proc.exitCode===null&&proc.signalCode===null){
        proc.kill();
        await Promise.race([once(proc,'exit').catch(()=>{}),wait(1000)]);
      }
    }
    await broker.stop();
    process.env.HOME=prevHome;
    if(process.platform==='win32')process.env.USERPROFILE=prevProfile;
    fs.rmSync(homeDir,{recursive:true,force:true});
  }
});

test('redact masks pairing codes, capability tokens, bearer headers, and API keys',()=>{
  const pair=newKey();
  const cap='sr_'+newKey();
  const fakeApiKey='sk-'+'x'.repeat(28);
  const fakeTunnel='tunnel_'+'y'.repeat(16);
  const sample=`Authorization: Bearer ${cap} SPOTREAD_PAIRING=${pair} key=${fakeApiKey} ${fakeTunnel}`;
  const clean=redact(sample,[pair,cap]);
  assert(!clean.includes(pair));
  assert(!clean.includes(cap));
  assert(!clean.includes(fakeApiKey));
  assert(!clean.includes(fakeTunnel));
  assert(clean.includes('sr_***'));
});

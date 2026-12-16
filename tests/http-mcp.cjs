'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const http=require('node:http');
const {EventEmitter}=require('node:events');
const {randomUUID}=require('node:crypto');
const {setTimeout:wait}=require('node:timers/promises');

const {Context,PAUSED_MESSAGE}=require('../packages/core/context.cjs');
const {HttpMcpServer}=require('../packages/transport/http-mcp.cjs');
const {WebTunnel}=require('../packages/transport/web-tunnel.cjs');

function postJson({port,path='/mcp',headers={},body}){
  const raw=typeof body==='string'?body:JSON.stringify(body);
  return new Promise((resolve,reject)=>{
    const req=http.request({
      hostname:'127.0.0.1',
      port,
      path,
      method:'POST',
      agent:false,
      headers:{'Content-Type':'application/json','Content-Length':Buffer.byteLength(raw),...headers}
    },res=>{
      let data='';
      res.setEncoding('utf8');
      res.on('data',c=>{data+=c;});
      res.on('end',()=>{
        try{resolve({status:res.statusCode,headers:res.headers,json:data?JSON.parse(data):null});}
        catch(err){reject(err);}
      });
    });
    req.on('error',reject);
    req.end(raw);
  });
}

test('Streamable HTTP authenticates capability tokens, isolates roles, and rejects pause in < 50ms without dropping TCP',async t=>{
  const c=new Context();
  const tok=randomUUID();
  const inst=c.attach('vscode',async token=>({token,text:'web buffer content',revision:3,dirty:true}));
  c.update(inst,{name:'WebProj',sources:[{name:'index.ts',token:tok,bytes:18}]});
  const [sourceId]=[...c.index.keys()];
  c.select(sourceId,true);

  const srv=new HttpMcpServer(c,{roles:['gemini','perplexity']});
  const {port}=await srv.start();
  t.after(()=>srv.stop());

  const gToken=srv.tokenFor('gemini');
  const pToken=srv.tokenFor('perplexity');
  assert(gToken.startsWith('sr_'));
  assert.notEqual(gToken,pToken);

  // Unauthenticated and wrong token rejected with 401.
  assert.equal((await postJson({port,body:{jsonrpc:'2.0',id:1,method:'ping'}})).status,401);
  assert.equal((await postJson({port,headers:{Authorization:'Bearer sr_wrongtoken'},body:{jsonrpc:'2.0',id:1,method:'ping'}})).status,401);

  // Initialize gemini via Bearer token and perplexity via path capability token.
  const gInit=await postJson({
    port,
    headers:{Authorization:`Bearer ${gToken}`},
    body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}
  });
  assert.equal(gInit.status,200);
  assert.equal(gInit.json.result.serverInfo.name,'SpotRead HTTP');

  const pInit=await postJson({
    port,
    path:`/mcp/${pToken}`,
    body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}
  });
  assert.equal(pInit.status,200);

  // Grant only gemini; verify gemini reads and perplexity is denied.
  c.grant('gemini',true);
  const gCall=await postJson({
    port,
    headers:{Authorization:`Bearer ${gToken}`},
    body:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_selected_sources',arguments:{}}}
  });
  assert.equal(gCall.status,200);
  assert.equal(gCall.json.result.isError,false);
  assert.equal(JSON.parse(gCall.json.result.content[0].text)[0].text,'web buffer content');

  const pCall=await postJson({
    port,
    path:`/mcp/${pToken}`,
    body:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_selected_sources',arguments:{}}}
  });
  assert.equal(pCall.status,200);
  assert.equal(pCall.json.result.isError,true);
  assert(!JSON.stringify(pCall.json).includes(pToken));

  // Pause must respond immediately (< 50ms) with valid JSON-RPC and the exact model guidance message.
  c.pause(true);
  const t0=performance.now();
  const pausedReply=await postJson({
    port,
    headers:{Authorization:`Bearer ${gToken}`},
    body:{jsonrpc:'2.0',id:3,method:'tools/call',params:{name:'read_selected_sources',arguments:{}}}
  });
  const elapsed=performance.now()-t0;
  assert.equal(pausedReply.status,200);
  assert.equal(pausedReply.json.id,3);
  assert.equal(pausedReply.json.result.isError,true);
  assert.equal(pausedReply.json.result.content[0].text,PAUSED_MESSAGE);
  assert(elapsed<50,`Expected instant pause rejection (<50ms), took ${elapsed.toFixed(1)}ms`);
  assert(!JSON.stringify(pausedReply.json).includes(gToken));
  assert(!JSON.stringify(srv.status()).includes(gToken));
});

test('Streamable HTTP resolves in-flight read cleanly with paused JSON-RPC reply when paused mid-read',async t=>{
  let release;
  const c=new Context();
  const tok=randomUUID();
  const inst=c.attach('vscode',token=>new Promise(resolve=>{release=()=>resolve({token,text:'late data',revision:1,dirty:false});}));
  c.update(inst,{name:'RaceProj',sources:[{name:'race.js',token:tok,bytes:9}]});
  const [sourceId]=[...c.index.keys()];
  c.select(sourceId,true);

  const srv=new HttpMcpServer(c,{roles:['gemini']});
  const {port}=await srv.start();
  t.after(()=>srv.stop());
  const gToken=srv.tokenFor('gemini');
  await postJson({port,headers:{Authorization:`Bearer ${gToken}`},body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}});
  c.grant('gemini',true);

  const pending=postJson({
    port,
    headers:{Authorization:`Bearer ${gToken}`},
    body:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_source',arguments:{source_id:sourceId}}}
  });
  for(let i=0;i<50&&!release;i++)await wait(5);
  assert(release);
  c.pause(true);
  release();
  const res=await pending;
  assert.equal(res.status,200);
  assert.equal(res.json.result.isError,true);
  assert.equal(res.json.result.content[0].text,PAUSED_MESSAGE);
  assert(!JSON.stringify(res.json).includes('late data'));
});

test('Streamable HTTP reports SOURCE_READ_TIMEOUT and highlights problematic tab in view',async t=>{
  const c=new Context();
  const tok=randomUUID();
  const inst=c.attach('vscode',async()=>{throw Error('timeout');});
  c.update(inst,{name:'SlowProj',sources:[{name:'stuck.ts',token:tok}]});
  const [sourceId]=[...c.index.keys()];
  c.select(sourceId,true);

  const srv=new HttpMcpServer(c,{roles:['gemini']});
  const {port}=await srv.start();
  t.after(()=>srv.stop());
  const gToken=srv.tokenFor('gemini');

  await postJson({port,headers:{Authorization:`Bearer ${gToken}`},body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}});
  c.grant('gemini',true);
  const res=await postJson({
    port,
    headers:{Authorization:`Bearer ${gToken}`},
    body:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_source',arguments:{source_id:sourceId}}}
  });
  assert.equal(res.status,200);
  assert.equal(res.json.result.isError,true);
  const parsed=JSON.parse(res.json.result.content[0].text);
  assert.equal(parsed.error,'SOURCE_READ_TIMEOUT');
  const tabView=c.view().instances[0].sources[0];
  assert.equal(tabView.error?.code,'SOURCE_READ_TIMEOUT');
  const clientView=c.view().clients.find(x=>x.role==='gemini');
  assert.equal(clientView.lastError?.code,'SOURCE_READ_TIMEOUT');
});

test('Streamable HTTP handles >256 KiB selection with truncation metadata instead of mid-line cutting',async t=>{
  const c=new Context();
  const tok1=randomUUID(),tok2=randomUUID();
  const texts=new Map([
    [tok1,'line1\nline2\n'],
    [tok2,'x'.repeat(270000)]
  ]);
  const inst=c.attach('vscode',async token=>({token,text:texts.get(token),revision:1,dirty:false}));
  c.update(inst,{name:'BigProj',sources:[
    {name:'small.txt',token:tok1,bytes:12},
    {name:'huge.txt',token:tok2,bytes:270000}
  ]});
  const ids=[...c.index.keys()];
  c.select(ids[0],true);
  c.select(ids[1],true);

  const srv=new HttpMcpServer(c,{roles:['perplexity']});
  const {port}=await srv.start();
  t.after(()=>srv.stop());
  const pToken=srv.tokenFor('perplexity');
  await postJson({port,path:`/mcp/${pToken}`,body:{jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-11-25'}}});
  c.grant('perplexity',true);

  const res=await postJson({
    port,
    path:`/mcp/${pToken}`,
    body:{jsonrpc:'2.0',id:2,method:'tools/call',params:{name:'read_selected_sources',arguments:{}}}
  });
  assert.equal(res.status,200);
  assert.equal(res.json.result.isError,false);
  const items=JSON.parse(res.json.result.content[0].text);
  assert.equal(items.length,2);
  assert.equal(items[0].text,'line1\nline2\n');
  assert.equal(items[0].truncated,false);
  assert.equal(items[1].truncated,true);
  assert.equal(items[1].omitted,true);
  assert.equal(items[1].truncationReason,'size_limit');
  assert.equal(items[1].text,'');
});

test('WebTunnel reconnects with backoff on disconnect and degrades gracefully when cloudflared is missing',async t=>{
  const missing=new WebTunnel({findBinary:()=>null});
  await missing.start({port:45678,useTunnel:true});
  assert.equal(missing.state.status,'tunnel_unavailable');
  await missing.stop();

  let spawns=0;
  const children=[];
  const tunnel=new WebTunnel({
    findBinary:()=>'/fake/cloudflared',
    baseRetryMs:15,
    maxRetryMs:50,
    spawnFn:()=>{
      spawns++;
      const child=new EventEmitter();
      child.stdout=new EventEmitter();
      child.stderr=new EventEmitter();
      child.kill=()=>{child.emit('exit',0);};
      children.push(child);
      setTimeout(()=>{
        child.stderr.emit('data',Buffer.from(`INF +------------------------------------+\nINF | https://spotread-test-${spawns}.trycloudflare.com |\n`));
      },5);
      return child;
    }
  });
  t.after(()=>tunnel.stop());

  const states=[];
  tunnel.on('change',s=>states.push(s.status));
  await tunnel.start({port:45678,useTunnel:true});
  for(let i=0;i<50&&tunnel.state.status!=='connected';i++)await wait(10);
  assert.equal(tunnel.state.status,'connected');
  assert.equal(tunnel.state.publicUrl,'https://spotread-test-1.trycloudflare.com');

  // Simulate sudden tunnel drop.
  children[0].emit('exit',1);
  assert.equal(tunnel.state.status,'reconnecting');
  assert.equal(tunnel.state.label,'Tunnel disconnected (Reconnecting...)');

  for(let i=0;i<100&&tunnel.state.status!=='connected';i++)await wait(10);
  assert.equal(tunnel.state.status,'connected');
  assert.equal(tunnel.state.publicUrl,'https://spotread-test-2.trycloudflare.com');
  assert(states.includes('reconnecting'));
});

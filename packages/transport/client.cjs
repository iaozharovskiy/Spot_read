'use strict';
const fs=require('node:fs');
const http=require('node:http');
const {spawn}=require('node:child_process');
const path=require('node:path');
const crypto=require('node:crypto');

const digest='3f155c955bc34a52bcb4bca567396d82838c69b68ecf6e89c4657008b6900eb7';

async function localProbe(socket,info,marker) {
  if(!fs.existsSync(info)) return false;
  const meta=JSON.parse(fs.readFileSync(info,'utf8'));
  if(meta.mcp_unix_socket!==socket || !/^\/v1\/mcp\/[a-zA-Z0-9_-]+$/.test(meta.mcp_url_path)) throw Error('Bad route');
  let session,seq=0;
  const rpc=(method,params={},notify=false)=>new Promise((resolve,reject)=>{
    const id=notify?undefined:++seq;
    const body=JSON.stringify({jsonrpc:'2.0',id,method,params});
    const headers={'Content-Type':'application/json','Accept':'application/json, text/event-stream',
      'MCP-Protocol-Version':'2025-11-25','Content-Length':Buffer.byteLength(body)};
    if(session) headers['Mcp-Session-Id']=session;
    const req=http.request({socketPath:socket,agent:false,path:meta.mcp_url_path,method:'POST',headers},res=>{
      session=res.headers['mcp-session-id']??session;
      let raw='';
      res.setEncoding('utf8');
      res.on('data',s=>{raw+=s;if(raw.length>65536)req.destroy(Error('oversize'));});
      res.on('error',reject);
      res.on('end',()=>{
        try {
          if(res.statusCode<200||res.statusCode>=300)throw Error('http');
          if(notify)return resolve();
          const line=raw.split('\n').find(l=>l.startsWith('data:'));
          const reply=JSON.parse(line?line.slice(5):raw);
          if(reply.id!==id||reply.error)throw Error('rpc');
          resolve(reply.result);
        }catch(e){reject(e);}
      });
    });
    req.setTimeout(3000,()=>req.destroy(Error('timeout')));
    req.on('error',reject); req.end(body);
  });
  const init=await rpc('initialize',{protocolVersion:'2025-11-25',capabilities:{},clientInfo:{name:'SpotRead',version:'0.2'}});
  if(init.serverInfo.name!=='spotread-probe')return false;
  await rpc('notifications/initialized',{},true);
  const {tools}=await rpc('tools/list');
  if(tools.length!==1||tools[0].name!=='get_connection_status')return false;
  const result=await rpc('tools/call',{name:tools[0].name,arguments:{}});
  return result.content?.length===1 && result.content[0].text==='SpotRead test '+marker;
}

// No periodic subprocesses. Only accept the bundled client's loopback health API.
function healthy(snapshot,now=Date.now()) {
  const plane=snapshot?.components?.['control-plane'];
  const last=Date.parse(plane?.details?.last_success);
  const age=now-last;
  return snapshot?.schema_version===1 && snapshot.live===true && snapshot.ready===true &&
    plane?.status==='ok' && plane.details?.consecutive_failures===0 &&
    Number.isFinite(age) && age>=-5000 && age<90000;
}

function readHealth(url,signal) {
  const match=/^http:\/\/127\.0\.0\.1:(\d{1,5})\/?$/.exec(url);
  if(!match || Number(match[1])<1 || Number(match[1])>65535)return Promise.resolve(false);
  return new Promise(resolve=>{
    const req=http.get({hostname:'127.0.0.1',port:Number(match[1]),path:'/health?details=true',
      agent:false,signal,timeout:2500},res=>{
      if(res.statusCode!==200){res.destroy();resolve(false);return;}
      let body='';
      res.setEncoding('utf8');
      res.on('data',s=>{body+=s;if(body.length>65536)res.destroy(Error('oversize'));});
      res.on('error',()=>resolve(false));
      res.on('end',()=>{try{resolve(healthy(JSON.parse(body)));}catch{resolve(false);}});
    });
    req.on('timeout',()=>req.destroy());
    req.on('error',()=>resolve(false));
  });
}

function driver(binary,server) {
  let verified=false;
  function verify(){
    if(verified)return;
    const fd=fs.openSync(binary,'r');
    const hash=crypto.createHash('sha256');
    const bytes=Buffer.allocUnsafe(128*1024);
    try{
      let length;
      while((length=fs.readSync(fd,bytes,0,bytes.length,null))>0)
        hash.update(bytes.subarray(0,length));
    }finally{fs.closeSync(fd);}
    if(hash.digest('hex')!==digest)throw Error('Unexpected transport');
    verified=true;
  }
  return (config,marker)=>{
    verify();
    const local=config.mode==='local';
    const home=fs.mkdtempSync('/private/tmp/spotread-m1-');
    const file=name=>path.join(home,name);
    const socket=file('local.sock'), info=file('local.json'), health=file('health.url');
    const env={HOME:home,PATH:'/usr/bin:/bin',TMPDIR:home,LANG:'en_US.UTF-8',SPOTREAD_SESSION:home};
    const command=file('spotread-mcp')+' '+marker;
    const args=local?['dev','proxy','--listen-unix-socket',socket,'--url-file',info,
      '--health-url-file',health,'--mcp-command',command]:
      ['run','--admin-ui.enabled=false','--health.listen-addr','127.0.0.1:0','--health.url-file',health,
       '--control-plane.api-key','env:CONTROL_PLANE_API_KEY','--mcp.command',command,
       '--mcp.stdio-failure-policy','exit','--log.format','json'];
    const childEnv=local?env:{...env,CONTROL_PLANE_API_KEY:config.key,CONTROL_PLANE_TUNNEL_ID:config.id};
    let child,ended=false,auth=false,localChecked=false;
    const controller=new AbortController();
    try {
      fs.copyFileSync(server,file('spotread-mcp'),fs.constants.COPYFILE_EXCL);
      fs.chmodSync(file('spotread-mcp'),0o700);
      child=spawn(binary,args,{cwd:home,env:childEnv,stdio:['ignore','pipe','pipe']});
    } catch(e) {fs.rmSync(home,{recursive:true,force:true});throw e;}
    const done=new Promise(resolve=>{
      const end=()=>{ended=true;resolve();};
      child.once('error',end);child.once('exit',end);
    });
    // Retain no log lines or exception messages.
    function inspect(chunk){
      if(!local && /unauthorized|forbidden|invalid[_ ]api[_ ]key|(?:http|status|code)[^0-9]{0,12}(?:401|403)\b/i.test(chunk.toString()))auth=true;
    }
    child.stderr.on('data',inspect);child.stdout.on('data',inspect);
    const empty={poll:false,mcp:false,called:false};
    return {
      async check(){
        if(auth)return {...empty,auth:true};
        if(ended)throw Error('exited');
        if(!fs.existsSync(health))return empty;
        const url=fs.readFileSync(health,'utf8').trim();
        if(!/^http:\/\/127\.0\.0\.1:\d{1,5}\/?$/.test(url))throw Error('health address');
        if(!await readHealth(url,controller.signal))return {...empty,auth};
        if(local){
          if(!localChecked)localChecked=await localProbe(socket,info,marker);
          return {poll:true,mcp:localChecked,called:localChecked};
        }
        return {poll:true,mcp:fs.existsSync(file('initialized')),called:fs.existsSync(file('called')),auth};
      },
      async stop(){
        controller.abort();
        if(!ended)child.kill('SIGTERM');
        const timer=setTimeout(()=>{if(!ended)child.kill('SIGKILL');},3200);
        await done;clearTimeout(timer);
        fs.rmSync(home,{recursive:true,force:true});
      }
    };
  };
}
module.exports={driver,healthy,readHealth};

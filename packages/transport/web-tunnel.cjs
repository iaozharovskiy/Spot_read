'use strict';
const {spawn}=require('node:child_process');
const {EventEmitter}=require('node:events');
const fs=require('node:fs');
const path=require('node:path');

function loadRedact(){
  try{return require('./redact.cjs').redact;}
  catch{return require('../core/redact.cjs').redact;}
}
const redact=loadRedact();

const TRYCLOUDFLARE_RE=/https:\/\/[a-z0-9-]{4,80}\.trycloudflare\.com\b/i;

function findCloudflared(env=process.env,platform=process.platform){
  const name=platform==='win32'?'cloudflared.exe':'cloudflared';
  const dirs=[
    ...(env.PATH?env.PATH.split(path.delimiter):[]),
    '/opt/homebrew/bin',
    '/usr/local/bin',
    '/usr/bin'
  ];
  for(const dir of dirs){
    if(!dir)continue;
    const candidate=path.join(dir,name);
    try{if(fs.existsSync(candidate)&&fs.statSync(candidate).isFile())return candidate;}catch{}
  }
  return null;
}

class WebTunnel extends EventEmitter {
  constructor({spawnFn=spawn,findBinary=findCloudflared,baseRetryMs=1000,maxRetryMs=30000}={}){
    super();
    this.#spawn=spawnFn;
    this.#findBinary=findBinary;
    this.#baseRetryMs=baseRetryMs;
    this.#maxRetryMs=maxRetryMs;
    this.state={
      enabled:false,
      mode:'local',
      status:'stopped',
      label:'Off',
      publicUrl:null,
      attempt:0,
      error:null
    };
  }
  #spawn;
  #findBinary;
  #baseRetryMs;
  #maxRetryMs;
  #child=null;
  #timer=null;
  #epoch=0;
  #port=0;

  #publish(patch){
    const next={...this.state,...patch};
    if(JSON.stringify(next)===JSON.stringify(this.state))return;
    this.state=next;
    this.emit('change',this.state);
  }

  #killChild(){
    const child=this.#child;
    this.#child=null;
    if(!child)return Promise.resolve();
    return new Promise(resolve=>{
      let settled=false,force=null;
      const done=()=>{if(!settled){settled=true;clearTimeout(force);resolve();}};
      child.once('exit',done);
      child.once('error',done);
      try{child.kill('SIGTERM');}catch{done();}
      if(!settled)force=setTimeout(()=>{try{child.kill('SIGKILL');}catch{}done();},1500);
    });
  }

  async start({port,useTunnel=false}={}){
    if(!Number.isSafeInteger(port)||port<1||port>65535)throw Error('invalid_port');
    const epoch=++this.#epoch;
    clearTimeout(this.#timer);
    await this.#killChild();
    if(epoch!==this.#epoch)return this.state;
    this.#port=port;

    if(!useTunnel){
      this.#publish({
        enabled:true,
        mode:'local',
        status:'local_only',
        label:'Local HTTP ready',
        publicUrl:null,
        attempt:0,
        error:null
      });
      return this.state;
    }

    const binary=this.#findBinary();
    if(!binary){
      this.#publish({
        enabled:true,
        mode:'local',
        status:'tunnel_unavailable',
        label:'Local HTTP only (cloudflared not found)',
        publicUrl:null,
        attempt:0,
        error:'Install cloudflared to expose a temporary HTTPS quick tunnel, or use the local loopback endpoint.'
      });
      return this.state;
    }

    this.#publish({
      enabled:true,
      mode:'cloudflared',
      status:'connecting',
      label:'Starting tunnel…',
      publicUrl:null,
      attempt:0,
      error:null
    });
    this.#launch(epoch,binary,0);
    return this.state;
  }

  #launch(epoch,binary,attempt){
    if(epoch!==this.#epoch)return;
    const args=['tunnel','--url',`http://127.0.0.1:${this.#port}`,'--no-autoupdate'];
    const env={PATH:process.env.PATH||'/usr/bin:/bin',HOME:process.env.HOME||'',TMPDIR:process.env.TMPDIR||''};
    let child;
    try{
      child=this.#spawn(binary,args,{env,stdio:['ignore','pipe','pipe']});
    }catch(err){
      this.#scheduleRetry(epoch,binary,attempt+1,err?.message||'spawn_failed');
      return;
    }
    this.#child=child;
    let connected=false;
    const inspect=chunk=>{
      if(epoch!==this.#epoch||this.#child!==child)return;
      const text=chunk.toString('utf8');
      const m=TRYCLOUDFLARE_RE.exec(text);
      if(m&&!connected){
        connected=true;
        this.#publish({
          enabled:true,
          mode:'cloudflared',
          status:'connected',
          label:'Web tunnel connected',
          publicUrl:m[0],
          attempt:0,
          error:null
        });
      }
    };
    child.stdout?.on('data',inspect);
    child.stderr?.on('data',inspect);

    const onDisconnect=(reason)=>{
      if(epoch!==this.#epoch||this.#child!==child)return;
      this.#child=null;
      this.#scheduleRetry(epoch,binary,connected?1:attempt+1,reason);
    };
    child.once('error',err=>onDisconnect(err?.message||'tunnel_error'));
    child.once('exit',code=>onDisconnect(code===0?'tunnel_closed':'tunnel_exited'));
  }

  #scheduleRetry(epoch,binary,nextAttempt,reason){
    if(epoch!==this.#epoch)return;
    const rawDelay=Math.min(this.#maxRetryMs,this.#baseRetryMs*(2**Math.min(6,Math.max(0,nextAttempt-1))));
    const delay=Math.round(rawDelay*(0.85+Math.random()*0.3));
    this.#publish({
      enabled:true,
      mode:'cloudflared',
      status:'reconnecting',
      label:'Tunnel disconnected (Reconnecting...)',
      publicUrl:null,
      attempt:nextAttempt,
      error:redact(`Tunnel interrupted (${reason}). Retrying automatically.`)
    });
    clearTimeout(this.#timer);
    this.#timer=setTimeout(()=>this.#launch(epoch,binary,nextAttempt),delay);
  }

  async stop(){
    this.#epoch++;
    clearTimeout(this.#timer);
    this.#timer=null;
    await this.#killChild();
    this.#publish({
      enabled:false,
      mode:'local',
      status:'stopped',
      label:'Off',
      publicUrl:null,
      attempt:0,
      error:null
    });
  }
}

module.exports={WebTunnel,findCloudflared};

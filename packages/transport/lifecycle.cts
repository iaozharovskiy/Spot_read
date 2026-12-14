'use strict';
const {EventEmitter}=require('node:events');
const {randomBytes}=require('node:crypto');

type Config = { mode:'local' } | { mode:'hosted', id:string, key:string };
type Status = 'starting'|'connecting'|'local_ready'|'awaiting_call'|'call_received'|'retrying'|'paused'|'stopped'|'auth_required'|'failed';
type Health = {poll:boolean, mcp:boolean, called:boolean, auth?:boolean};
type Run = {check:()=>Promise<Health>, stop:()=>Promise<void>};
type Driver = (config:Config, marker:string)=>Run;
const blank=()=>({poll:false,mcp:false,called:false});

function valid(config:Config) {
  return config?.mode==='local' || (config?.mode==='hosted' &&
    typeof config.id==='string' && /^tunnel_[a-zA-Z0-9_-]{10,100}$/.test(config.id) &&
    typeof config.key==='string' && /^sk-[A-Za-z0-9_-]{25,480}$/.test(config.key) &&
    !config.key.startsWith('sk-admin-'));
}

// A session owns one child. New operations invalidate in-flight health results.
class Lifecycle extends EventEmitter {
  #config:Config|null=null;
  #run:Run|null=null;
  #epoch=0;
  #queue=Promise.resolve();
  #timer:ReturnType<typeof setTimeout>|undefined;
  #launch:Driver;
  #attempt=0;
  #stable=0;
  #tick:number;
  #idle:number;
  #timeout:number;
  #retry:number;
  #lastGood=0;
  #onceReady=false;
  state={status:'stopped' as Status, mode:'local', marker:'', attempt:0,...blank()};
  constructor(launch:Driver,{tick=1000,idle=15000,timeout=90000,retry=1000}={}) {
    super(); this.#launch=launch; this.#tick=tick; this.#idle=idle; this.#timeout=timeout; this.#retry=retry;
  }
  #publish(status:Status,h=blank(),marker='') {
    const next={status,mode:this.#config?.mode??'local',attempt:this.#attempt,marker,
      poll:h.poll,mcp:h.mcp,called:h.called};
    if(JSON.stringify(next)===JSON.stringify(this.state))return;
    this.state=next;
    this.emit('change',this.state);
  }
  async #dispose() {
    const run=this.#run; this.#run=null;
    if(run) await run.stop();
  }
  #transition(config:Config|null, status:Status) {
    const epoch=++this.#epoch;
    clearTimeout(this.#timer);
    this.#config=config;
    this.#attempt=0;
    this.#publish(status);
    this.#queue=this.#queue.then(async()=>{
      await this.#dispose();
      if(epoch===this.#epoch && status==='starting') this.#begin(epoch);
    }).catch(()=>{ if(epoch===this.#epoch) this.#publish('failed'); });
    return this.#queue;
  }
  start(config:Config) {
    if(!valid(config)) throw new Error('Invalid settings');
    return this.#transition(config.mode==='local'?{mode:'local'}:{...config},'starting');
  }
  pause(){ return this.#transition(this.#config,'paused'); }
  restorePaused(config:Config) {
    if(!valid(config))throw Error('Invalid settings');
    return this.#transition(config,'paused');
  }
  stop(){ return this.#transition(null,'stopped'); }
  resume(){ return this.#config ? this.start(this.#config) : this.stop(); }
  wake(){ if(this.#run && this.#config) return this.resume(); }
  #begin(epoch:number) {
    if(epoch!==this.#epoch || !this.#config) return;
    const marker=randomBytes(6).toString('hex');
    this.#lastGood=Date.now(); this.#stable=0; this.#onceReady=false;
    this.#publish('connecting');
    try { this.#run=this.#launch(this.#config,marker); }
    catch { this.#publish('failed'); return; }
    void this.#check(epoch,marker);
  }
  async #check(epoch:number,marker:string) {
    if(epoch!==this.#epoch || !this.#run) return;
    let h:Health=blank(), failed=false;
    try { h=await this.#run.check(); } catch { failed=true; }
    if(epoch!==this.#epoch) return;
    const local=this.#config?.mode==='local';
    // Hosted stdio is lazy. A healthy poll may precede the very first MCP request by minutes.
    const healthy=h.poll && (!local || (h.mcp && h.called));
    if(h.auth || failed || (!healthy && Date.now()-this.#lastGood>this.#timeout)) {
      this.#queue=this.#queue.then(async()=>{
        await this.#dispose();
        if(epoch!==this.#epoch) return;
        if(h.auth){this.#config=null;this.#publish('auth_required');return;}
        if(this.#attempt>=5){this.#publish('failed');return;}
        const wait=this.#retry*(2**this.#attempt)*(0.85+Math.random()*0.3);
        this.#attempt++;
        this.#publish('retrying');
        this.#timer=setTimeout(()=>this.#begin(epoch),wait);
      }).catch(()=>{if(epoch===this.#epoch)this.#publish('failed');});
      return;
    }
    const ready=healthy;
    if(ready) {
      this.#lastGood=Date.now();
      if(!this.#onceReady){this.#onceReady=true;this.#stable=Date.now();}
      if(Date.now()-this.#stable>60000) this.#attempt=0;
    } else this.#onceReady=false;
    this.#publish(ready?(local?'local_ready':h.called&&h.mcp?'call_received':'awaiting_call'):'connecting',h,ready?marker:'');
    const delay=ready ? (local||h.called ? this.#idle : Math.min(this.#idle,3000)) : this.#tick;
    this.#timer=setTimeout(()=>void this.#check(epoch,marker),delay);
  }
}
module.exports={Lifecycle,valid};

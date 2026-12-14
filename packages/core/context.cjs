'use strict';
const {randomUUID}=require('node:crypto');
const {EventEmitter}=require('node:events');
const roles=['claude','local'];
const safeText=(v,max=200)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v);
function check(ok,reason='permission_denied'){if(!ok)throw Error(reason);}
const limit=256*1024;

class Context extends EventEmitter {
  device=randomUUID();
  paused=false;
  epoch=0;
  instances=new Map();
  selected=new Set();
  clients=new Map();
  allowed=new Set();
  index=new Map();
  change(){if(!this.selected.size)this.allowed.clear();this.emit('change');}
  view(){
    return {paused:this.paused,selected:this.selected.size,
      clients:roles.map(role=>({role,connected:this.clients.has(role),allowed:this.allowed.has(role)})),
      instances:[...this.instances].map(([id,x])=>({id,name:x.name,adapter:x.adapter,
        sources:[...x.sources.values()].map(({meta})=>({...meta,selected:this.selected.has(meta.id)}))}))};
  }
  attach(adapter,read){
    check(['vscode'].includes(adapter));
    const id=randomUUID();
    this.instances.set(id,{adapter,read,name:'VS Code',sources:new Map()});
    this.change();return id;
  }
  update(id,{name,sources}){
    const instance=this.instances.get(id);
    check(instance&&Array.isArray(sources)&&sources.length<=500&&safeText(name),'invalid_metadata');
    const next=new Map();
    for(const item of sources){
      check(item&&/^[a-f0-9-]{36}$/.test(item.token)&&!next.has(item.token)&&
        safeText(item.name,400)&&!item.name.startsWith('/')&&!/^[a-z]:/i.test(item.name)&&
        !item.name.split(/[\\/]/).some(s=>s.startsWith('.')),'invalid_metadata');
      const old=instance.sources.get(item.token);
      const sourceId=old?.meta.name===item.name?old.meta.id:randomUUID();
      const meta={id:sourceId,device:this.device,instance:id,platform:process.platform,
        adapter:instance.adapter,name:item.name,type:'text',origin:'editor_buffer',
        capabilities:['read_text'],dirty:item.dirty===true,revision:Number.isSafeInteger(item.revision)?item.revision:null};
      next.set(item.token,{meta,token:item.token});
    }
    for(const [key,old] of instance.sources){
      if(old.meta.id!==next.get(key)?.meta.id){
        this.index.delete(old.meta.id);
        if(this.selected.delete(old.meta.id))this.epoch++;
      }
    }
    instance.name=name;instance.sources=next;
    for(const x of next.values())this.index.set(x.meta.id,x);
    this.change();
  }
  detach(id){
    if(!this.instances.has(id))return;
    this.update(id,{name:'Disconnected',sources:[]});this.instances.delete(id);this.change();
  }
  select(id,on){
    check(this.index.has(id),'stale_source');
    if(on){
      check(!this.paused);
      check(this.selected.size<32||this.selected.has(id),'selection_limit');
      if(!this.selected.has(id))this.allowed.clear();
      this.selected.add(id);
    }
    else this.selected.delete(id);
    this.epoch++;this.change();
  }
  connect(role){
    check(roles.includes(role)&&!this.clients.has(role),'client_busy');
    const session=randomUUID();
    this.clients.set(role,session);this.allowed.delete(role);this.change();return session;
  }
  disconnect(role,session){
    if(this.clients.get(role)!==session)return;
    this.clients.delete(role);this.allowed.delete(role);this.epoch++;this.change();
  }
  grant(role,on){
    check(roles.includes(role)&&(!on||(!this.paused&&this.selected.size>0&&this.clients.has(role))));
    if(on)this.allowed.add(role);else this.allowed.delete(role);
    this.epoch++;this.change();
  }
  pause(on){
    this.paused=on;this.allowed.clear();this.epoch++;this.change();
  }
  revoke(){
    this.selected.clear();this.allowed.clear();this.epoch++;this.change();
  }
  async request(role,session,op,args={}){
    const epoch=this.epoch;
    const authorize=()=>check(!this.paused&&this.epoch===epoch&&this.clients.has(role)&&
      this.clients.get(role)===session&&this.allowed.has(role));
    authorize();
    check(args&&Object.getPrototypeOf(args)===Object.prototype,'invalid_arguments');
    if(op==='list_selected_sources'){
      check(!Object.keys(args).length,'invalid_arguments');
      return [...this.selected].map(id=>this.index.get(id).meta);
    }
    check(op==='read_source'||op==='read_selected_sources','unknown_tool');
    const single=op==='read_source';
    check(Object.keys(args).every(k=>k===(single?'source_id':'source_ids')),'invalid_arguments');
    const ids=single?[args.source_id]:args.source_ids===undefined?[...this.selected]:args.source_ids;
    check(Array.isArray(ids)&&ids.length<=32&&new Set(ids).size===ids.length,'invalid_arguments');
    check(ids.every(id=>this.selected.has(id)&&this.index.has(id)));
    const output=[];let total=0;
    for(const id of ids){
      authorize();
      const {meta,token}=this.index.get(id);
      const instance=this.instances.get(meta.instance);
      check(instance&&this.selected.has(id)&&meta.device===this.device);
      const result=await instance.read(token);
      authorize();
      check(this.selected.has(id)&&this.index.get(id)?.token===token,'stale_source');
      check(result?.token===token&&typeof result.text==='string'&&Number.isSafeInteger(result.revision),'stale_source');
      total+=Buffer.byteLength(result.text);
      check(total<=limit,'size_limit');
      output.push({...meta,text:result.text,revision:result.revision,dirty:result.dirty===true,
        readAt:new Date().toISOString(),truncated:false});
    }
    authorize();return single?output[0]:output;
  }
}
module.exports={Context,roles};

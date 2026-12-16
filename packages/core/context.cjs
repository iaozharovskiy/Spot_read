'use strict';
const {randomUUID}=require('node:crypto');
const {EventEmitter}=require('node:events');
const {redact}=require('./redact.cjs');

const roles=['claude','gemini','perplexity','local'];
const safeText=(v,max=200)=>typeof v==='string'&&v.length>0&&v.length<=max&&!/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(v);
function check(ok,reason='permission_denied'){if(!ok)throw Error(reason);}
const limit=256*1024;
const PAUSED_MESSAGE='SpotRead access is currently paused by the user. Ask the user to unpause SpotRead in the tray.';

function emptyStats(){
  return {
    requestCount:0,
    readCount:0,
    activeReads:0,
    lastSeenAt:null,
    lastReadAt:null,
    lastReadFilesCount:0,
    lastReadBytes:0,
    lastError:null
  };
}

function errorDescription(code){
  switch(code){
    case 'paused':return PAUSED_MESSAGE;
    case 'SOURCE_READ_TIMEOUT':
    case 'timeout':return 'Editor adapter did not respond within 5 seconds. Check VS Code for an unresponsive buffer or dialog.';
    case 'size_limit':return 'Selected tabs exceed the 256 KiB transfer limit.';
    case 'stale_source':return 'The requested tab changed or closed. Refresh the selection and retry.';
    case 'permission_denied':return 'Access is not granted for this client or source.';
    case 'invalid_arguments':return 'Invalid tool arguments.';
    default:return 'Source temporarily unavailable.';
  }
}

class Context extends EventEmitter {
  device=randomUUID();
  paused=false;
  epoch=0;
  instances=new Map();
  selected=new Set();
  clients=new Map();
  allowed=new Set();
  index=new Map();
  roleEpochs=new Map(roles.map(r=>[r,0]));
  stats=new Map(roles.map(r=>[r,emptyStats()]));
  problemSources=new Map();

  #bumpRole(role){
    this.roleEpochs.set(role,(this.roleEpochs.get(role)||0)+1);
  }
  #bumpAllRoles(){
    for(const r of roles)this.#bumpRole(r);
  }
  roleEpoch(role){
    return this.roleEpochs.get(role)||0;
  }
  change(){if(!this.selected.size)this.allowed.clear();this.emit('change');}
  policyStatus(role,session){
    if(this.paused)return {ok:false,code:'paused',message:PAUSED_MESSAGE};
    if(!roles.includes(role)||!this.clients.has(role)||this.clients.get(role)!==session)
      return {ok:false,code:'permission_denied',message:'Client session is not connected.'};
    if(!this.allowed.has(role))
      return {ok:false,code:'permission_denied',message:'Access is not granted for this client.'};
    return {ok:true};
  }
  recordError(role,code,message,sourceId=null){
    const at=new Date().toISOString();
    const safeMsg=redact(message||errorDescription(code));
    if(roles.includes(role)){
      const st=this.stats.get(role);
      st.lastError={code,message:safeMsg,at};
      st.lastSeenAt=at;
    }
    if(sourceId&&this.index.has(sourceId)){
      this.problemSources.set(sourceId,{code,message:safeMsg,at});
    }
    this.emit('change');
  }
  view(){
    let selectedBytes=0,knownSelectedBytes=0;
    for(const id of this.selected){
      const entry=this.index.get(id);
      if(entry&&Number.isSafeInteger(entry.meta.bytes)){
        selectedBytes+=entry.meta.bytes;
        knownSelectedBytes++;
      }
    }
    return {
      paused:this.paused,
      selected:this.selected.size,
      selectedBytes,
      knownSelectedBytes,
      limitBytes:limit,
      clients:roles.map(role=>{
        const st=this.stats.get(role);
        return {
          role,
          connected:this.clients.has(role),
          allowed:this.allowed.has(role),
          reading:st.activeReads>0,
          epoch:this.roleEpoch(role),
          requestCount:st.requestCount,
          readCount:st.readCount,
          lastSeenAt:st.lastSeenAt,
          lastReadAt:st.lastReadAt,
          lastReadFilesCount:st.lastReadFilesCount,
          lastReadBytes:st.lastReadBytes,
          lastError:st.lastError
        };
      }),
      instances:[...this.instances].map(([id,x])=>({
        id,name:x.name,adapter:x.adapter,
        sources:[...x.sources.values()].map(({meta})=>({
          ...meta,
          selected:this.selected.has(meta.id),
          error:this.problemSources.get(meta.id)||null
        }))
      }))
    };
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
      const same=old?.meta.name===item.name;
      const sourceId=same?old.meta.id:randomUUID();
      const bytes=Number.isSafeInteger(item.bytes)&&item.bytes>=0?item.bytes:(same?old.meta.bytes:null);
      const meta={id:sourceId,device:this.device,instance:id,platform:process.platform,
        adapter:instance.adapter,name:item.name,type:'text',origin:'editor_buffer',
        capabilities:['read_text'],dirty:item.dirty===true,
        revision:Number.isSafeInteger(item.revision)?item.revision:null,bytes};
      next.set(item.token,{meta,token:item.token});
    }
    for(const [key,old] of instance.sources){
      if(old.meta.id!==next.get(key)?.meta.id){
        this.index.delete(old.meta.id);
        this.problemSources.delete(old.meta.id);
        if(this.selected.delete(old.meta.id)){this.epoch++;this.#bumpAllRoles();}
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
    else {
      this.selected.delete(id);
      this.problemSources.delete(id);
    }
    this.epoch++;this.#bumpAllRoles();this.change();
  }
  connect(role){
    check(roles.includes(role)&&!this.clients.has(role),'client_busy');
    const session=randomUUID();
    this.clients.set(role,session);
    this.allowed.delete(role);
    const st=this.stats.get(role);
    st.lastSeenAt=new Date().toISOString();
    st.lastError=null;
    this.#bumpRole(role);
    this.change();return session;
  }
  disconnect(role,session){
    if(this.clients.get(role)!==session)return;
    this.clients.delete(role);this.allowed.delete(role);
    const st=this.stats.get(role);
    if(st)st.activeReads=0;
    this.epoch++;this.#bumpRole(role);this.change();
  }
  grant(role,on){
    check(roles.includes(role)&&(!on||(!this.paused&&this.selected.size>0&&this.clients.has(role))));
    if(on)this.allowed.add(role);else this.allowed.delete(role);
    this.#bumpRole(role);
    if(on)this.stats.get(role).lastError=null;
    this.change();
  }
  pause(on){
    this.paused=on;this.allowed.clear();this.epoch++;this.#bumpAllRoles();this.change();
  }
  revoke(){
    this.selected.clear();this.allowed.clear();this.problemSources.clear();
    this.epoch++;this.#bumpAllRoles();this.change();
  }
  async request(role,session,op,args={},options={}){
    const epoch=this.epoch;
    const rEpoch=this.roleEpoch(role);
    const st=this.stats.get(role);
    const authorize=()=>{
      if(this.paused){
        throw Error(options.detailedPause?'paused':'permission_denied');
      }
      check(this.epoch===epoch&&this.roleEpoch(role)===rEpoch&&this.clients.has(role)&&
        this.clients.get(role)===session&&this.allowed.has(role));
    };
    const now=new Date().toISOString();
    if(st){st.lastSeenAt=now;st.requestCount++;}
    try{
      authorize();
      check(args&&Object.getPrototypeOf(args)===Object.prototype,'invalid_arguments');
      if(op==='list_selected_sources'){
        check(!Object.keys(args).length,'invalid_arguments');
        if(st){st.lastError=null;this.emit('change');}
        return [...this.selected].map(id=>this.index.get(id).meta);
      }
      check(op==='read_source'||op==='read_selected_sources','unknown_tool');
      const single=op==='read_source';
      check(Object.keys(args).every(k=>k===(single?'source_id':'source_ids')),'invalid_arguments');
      const ids=single?[args.source_id]:args.source_ids===undefined?[...this.selected]:args.source_ids;
      check(Array.isArray(ids)&&ids.length<=32&&new Set(ids).size===ids.length,'invalid_arguments');
      check(ids.every(id=>this.selected.has(id)&&this.index.has(id)));
      if(st){st.activeReads++;this.emit('change');}
      try{
        const output=[];let total=0;
        for(const id of ids){
          authorize();
          const entry=this.index.get(id);
          const {meta,token}=entry;
          const instance=this.instances.get(meta.instance);
          check(instance&&this.selected.has(id)&&meta.device===this.device);
          let result;
          try{
            result=await instance.read(token);
          }catch(err){
            if(err?.message==='timeout'||err?.message==='SOURCE_READ_TIMEOUT'){
              this.recordError(role,'SOURCE_READ_TIMEOUT',errorDescription('SOURCE_READ_TIMEOUT'),id);
              throw Error('SOURCE_READ_TIMEOUT');
            }
            throw err;
          }
          authorize();
          check(this.selected.has(id)&&this.index.get(id)?.token===token,'stale_source');
          check(result?.token===token&&typeof result.text==='string'&&Number.isSafeInteger(result.revision),'stale_source');
          const byteLen=Buffer.byteLength(result.text,'utf8');
          meta.bytes=byteLen;
          this.problemSources.delete(id);
          if(total+byteLen>limit){
            if(options.gracefulLimit){
              output.push({...meta,text:'',byteLength:byteLen,limitBytes:limit,revision:result.revision,
                dirty:result.dirty===true,readAt:new Date().toISOString(),truncated:true,omitted:true,
                truncationReason:'size_limit',
                message:'Source exceeds the remaining 256 KiB SpotRead transfer limit and was omitted instead of being cut mid-line.'});
              continue;
            }
            check(false,'size_limit');
          }
          total+=byteLen;
          output.push({...meta,text:result.text,byteLength:byteLen,revision:result.revision,
            dirty:result.dirty===true,readAt:new Date().toISOString(),truncated:false});
        }
        authorize();
        if(st){
          st.readCount++;
          st.lastReadAt=new Date().toISOString();
          st.lastReadFilesCount=output.filter(x=>!x.omitted).length;
          st.lastReadBytes=total;
          st.lastError=null;
        }
        return single?output[0]:output;
      }finally{
        if(st){st.activeReads=Math.max(0,st.activeReads-1);this.emit('change');}
      }
    }catch(err){
      if(st&&err?.message!=='SOURCE_READ_TIMEOUT'){
        const code=err?.message||'unavailable';
        st.lastError={code,message:redact(errorDescription(code)),at:new Date().toISOString()};
        this.emit('change');
      }
      throw err;
    }
  }
}
module.exports={Context,roles,limit,PAUSED_MESSAGE,errorDescription};

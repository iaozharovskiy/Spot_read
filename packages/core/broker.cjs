'use strict';
const net=require('node:net');
const fs=require('node:fs');
const {address,channel,newKey}=require('./channel.cjs');
const {roles,errorDescription}=require('./context.cjs');
const {redact}=require('./redact.cjs');

function adapter(context,peer){
  const pending=new Map();let sequence=0;
  const instance=context.attach('vscode',token=>new Promise((resolve,reject)=>{
    if(pending.size>=8)return reject(Error('busy'));
    const id=++sequence;
    const timer=setTimeout(()=>{pending.delete(id);reject(Error('SOURCE_READ_TIMEOUT'));},5000);
    pending.set(id,result=>{clearTimeout(timer);pending.delete(id);resolve(result);});
    peer.send({id,token});
  }));
  peer.on('message',msg=>{
    if(msg.sources)context.update(instance,msg);
    else pending.get(msg.id)?.(msg.result);
  });
  peer.on('close',()=>{context.detach(instance);for(const cb of pending.values())cb(null);});
}
function client(context,role,peer){
  const session=context.connect(role);
  let count=0,since=Date.now(),busy=false;
  peer.on('close',()=>context.disconnect(role,session));
  peer.on('message',msg=>{
    if(!Number.isSafeInteger(msg.id))return peer.close();
    if(Date.now()-since>60000){count=0;since=Date.now();}
    if(busy||++count>60)return peer.send({id:msg.id,error:'busy'});
    busy=true;
    const epoch=context.epoch;
    const rEpoch=context.roleEpoch(role);
    const opts={gracefulLimit:msg.gracefulLimit===true};
    context.request(role,session,msg.op,msg.args,opts).then(result=>{
      if(context.epoch!==epoch||context.roleEpoch(role)!==rEpoch||context.clients.get(role)!==session)
        return peer.send({id:msg.id,error:'permission_denied'});
      peer.send({id:msg.id,result});
    }).catch(e=>{
      const known=['stale_source','permission_denied','size_limit','invalid_arguments','timeout','SOURCE_READ_TIMEOUT','busy','paused'];
      const code=known.includes(e.message)?e.message:'unavailable';
      const reply={id:msg.id,error:code};
      if(code==='SOURCE_READ_TIMEOUT')reply.message=redact(errorDescription(code));
      peer.send(reply);
    }).finally(()=>{busy=false;});
  });
}
class Broker {
  constructor(context){this.context=context;this.listeners=new Map();}
  async open(role,key=newKey()){
    if(!['vscode',...roles].includes(role))throw Error('unknown_role');
    if(this.listeners.has(role))throw Error('already_paired');
    const path=address(key),peers=new Set();
    const server=net.createServer(socket=>{
      if(peers.size>=16)return socket.destroy();
      const peer=channel(socket,key,true);peers.add(peer);
      peer.on('ready',()=>{
        if(role==='vscode')adapter(this.context,peer);
        else client(this.context,role,peer);
      });
      peer.on('close',()=>peers.delete(peer));
    });
    const item={server,peers,key};
    this.listeners.set(role,item);
    try{
      // Clean only a stale socket in the current user's private directory.
      if(process.platform!=='win32'&&fs.existsSync(path)){
        if(!fs.lstatSync(path).isSocket())throw Error('unsafe_socket');
        const stale=await new Promise(resolve=>{
          const probe=net.connect(path);
          probe.once('error',e=>resolve(e.code==='ECONNREFUSED'));
          probe.once('connect',()=>{probe.destroy();resolve(false);});
        });
        if(!stale)throw Error('already_running');
        fs.unlinkSync(path);
      }
      await new Promise((resolve,reject)=>{
        server.once('error',reject);server.listen(path,resolve);
      });
      return key;
    }catch(e){this.listeners.delete(role);throw e;}
  }
  async close(role){
    const item=this.listeners.get(role);if(!item)return;
    this.listeners.delete(role);
    if(roles.includes(role))this.context.grant(role,false);
    else this.context.revoke();
    for(const peer of item.peers)peer.close();
    item.server.unref?.();
    await new Promise(resolve=>{
      const guard=setTimeout(resolve,1000);
      guard.unref?.();
      item.server.close(()=>{clearTimeout(guard);resolve();});
    });
  }
  async stop(){await Promise.all([...this.listeners.keys()].map(role=>this.close(role)));}
}
module.exports={Broker};

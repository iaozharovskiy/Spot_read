'use strict';
// A separate random credential per role. Peers never transmit the credential.
// Every encrypted frame binds the fresh challenge, direction and message number.
const crypto=require('node:crypto');
const net=require('node:net');
const os=require('node:os');
const path=require('node:path');
const fs=require('node:fs');
const {EventEmitter}=require('node:events');
const newKey=()=>crypto.randomBytes(32).toString('base64url');
function address(key){
  if(typeof key!=='string'||!/^[\w-]{43}$/.test(key))throw Error('invalid_pairing');
  const hash=crypto.createHash('sha256').update(key).digest('hex').slice(0,20);
  if(process.platform==='win32')return '\\\\.\\pipe\\spotread-'+hash;
  const dir=path.join(os.homedir(),'.spotread');
  fs.mkdirSync(dir,{mode:0o700,recursive:true});
  const stat=fs.lstatSync(dir);
  if(!stat.isDirectory()||stat.uid!==process.getuid()||(stat.mode&0o077)!==0)throw Error('unsafe_directory');
  const socket=path.join(dir,hash+'.sock');
  if(Buffer.byteLength(socket)>102)throw Error('path_too_long');
  return socket;
}
function channel(socket,key,server){
  const peer=new EventEmitter();
  const nonce=newKey();
  let buf='',challenge=null,tx=0,rx=0,ready=false;
  const bytes=Buffer.from(key,'base64url');
  const aad=(out,num)=>Buffer.from(challenge+':'+(out===server?'s':'c')+':'+num);
  function send(obj){
    if(socket.destroyed||socket.writableLength>2500000){socket.destroy();return;}
    const iv=crypto.randomBytes(12);
    const cipher=crypto.createCipheriv('aes-256-gcm',bytes,iv);
    cipher.setAAD(aad(true,tx++));
    const frame=Buffer.concat([iv,cipher.update(JSON.stringify(obj),'utf8'),cipher.final(),cipher.getAuthTag()]);
    if(frame.length>2100000){socket.destroy();return;}
    socket.write(frame.toString('base64')+'\n');
  }
  peer.send=send;
  peer.close=()=>socket.destroy();
  socket.setTimeout(5000,()=>socket.destroy());
  socket.on('error',()=>socket.destroy());
  socket.on('close',()=>peer.emit('close'));
  socket.setEncoding('ascii');
  socket.on('data',data=>{
    buf+=data;
    if(buf.length>3000000)return socket.destroy();
    try{
      let end;
      while((end=buf.indexOf('\n'))>=0){
        const line=buf.slice(0,end);buf=buf.slice(end+1);
        if(!challenge){
          if(!/^[\w-]{43}$/.test(line))throw Error();
          challenge=server?nonce+line:line+nonce;
          if(!server)send({hello:1});continue;
        }
        const frame=Buffer.from(line,'base64');
        if(frame.length<29)throw Error();
        const cipher=crypto.createDecipheriv('aes-256-gcm',bytes,frame.subarray(0,12));
        cipher.setAAD(aad(false,rx++));cipher.setAuthTag(frame.subarray(-16));
        const msg=JSON.parse(Buffer.concat([cipher.update(frame.subarray(12,-16)),cipher.final()]).toString());
        if(!ready){
          if(msg.hello!==1)throw Error();
          if(server)send({hello:1});
          socket.setTimeout(0);ready=true;peer.emit('ready');
        }else peer.emit('message',msg);
      }
    }catch{socket.destroy();}
  });
  socket.write(nonce+'\n');
  return peer;
}
function dial(key){return channel(net.connect(address(key)),key,false);}
module.exports={newKey,address,channel,dial};

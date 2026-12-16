'use strict';
const fs=require('node:fs');
const path=require('node:path');
const {newKey}=require('./channel.cjs');
const roles=['vscode','claude','gemini','perplexity','local'];

function pairs(dir,storage,broker){
  function filename(role){
    if(!roles.includes(role))throw Error('Unknown role');
    return path.join(dir,role+'.enc');
  }
  async function secure(){
    if(!['darwin','win32','linux'].includes(process.platform)||!await storage.isAsyncEncryptionAvailable()||
      (process.platform==='linux'&&!['gnome_libsecret','kwallet','kwallet5','kwallet6'].includes(storage.getSelectedStorageBackend())))
      throw Error('Secure storage unavailable');
  }
  async function restore(){
    const failures=[];
    for(const role of roles){
      const file=filename(role);
      if(!fs.existsSync(file))continue;
      try{
        await secure();
        if(!fs.lstatSync(file).isFile()||fs.statSync(file).size>8192)throw Error('Invalid settings');
        const {result}=await storage.decryptStringAsync(fs.readFileSync(file));
        const data=JSON.parse(result);
        if(data.role!==role||typeof data.key!=='string')throw Error('Invalid role');
        await broker.open(role,data.key);
      }catch{failures.push(role);}
    }
    return failures;
  }
  async function create(role,keep){
    const file=filename(role);
    if(fs.existsSync(file)||broker.listeners.has(role))throw Error('Already paired');
    const key=newKey();
    if(keep){
      await secure();
      const sealed=await storage.encryptStringAsync(JSON.stringify({key,role}));
      if(!Buffer.isBuffer(sealed)||sealed.length<16||sealed.includes(key))throw Error('Encryption failed');
      fs.mkdirSync(dir,{recursive:true,mode:0o700});
      fs.writeFileSync(file,sealed,{mode:0o600,flag:'wx'});
    }
    try{return await broker.open(role,key);}
    catch(e){if(keep)fs.rmSync(file,{force:true});throw e;}
  }
  function keyOf(role){
    if(!roles.includes(role))throw Error('Unknown role');
    return broker.listeners.get(role)?.key||null;
  }
  async function ensure(role,keep){
    const existing=keyOf(role);
    if(existing)return existing;
    const file=filename(role);
    if(fs.existsSync(file))throw Error('Stored pairing unavailable');
    return create(role,keep);
  }
  async function forget(role){
    const file=filename(role);
    await broker.close(role);
    fs.rmSync(file,{force:true});
  }
  function state(){return roles.filter(role=>broker.listeners.has(role)||fs.existsSync(filename(role)));}
  return {create,ensure,keyOf,forget,state,restore};
}
module.exports={pairs,roles};

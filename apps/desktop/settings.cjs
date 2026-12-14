'use strict';
const fs=require('node:fs');
const path=require('node:path');
const crypto=require('node:crypto');

// The on-disk consent to resume is separate from the encrypted credentials.
// Losing the consent marker must always degrade to paused, never to connected.
function settings(dir,storage,validate,platform=process.platform) {
  const blob=path.join(dir,'session.enc');
  const consent=path.join(dir,'resume');
  const present=()=>fs.existsSync(blob);
  function atomic(file,bytes) {
    fs.mkdirSync(dir,{recursive:true,mode:0o700});
    const tmp=file+'.'+crypto.randomUUID();
    try {
      fs.writeFileSync(tmp,bytes,{flag:'wx',mode:0o600});
      fs.renameSync(tmp,file);
    } finally { fs.rmSync(tmp,{force:true}); }
  }
  async function available() {
    if(!['darwin','win32','linux'].includes(platform) ||
       !await storage.isAsyncEncryptionAvailable())throw Error('Secure storage unavailable');
    if(platform==='linux'&&!['gnome_libsecret','kwallet','kwallet5','kwallet6']
      .includes(storage.getSelectedStorageBackend())) throw Error('Secure storage unavailable');
  }
  function pause() { fs.rmSync(consent,{force:true}); }
  function resume() {
    if(present())atomic(consent,crypto.createHash('sha256').update(fs.readFileSync(blob)).digest('hex'));
  }
  function clear() { pause();fs.rmSync(blob,{force:true}); }
  async function save(config) {
    if(!validate(config)||config.mode!=='hosted')throw Error('Invalid settings');
    await available();
    const data=await storage.encryptStringAsync(JSON.stringify({version:1,id:config.id,key:config.key}));
    if(!Buffer.isBuffer(data)||data.length<16||data.includes(config.key))throw Error('Encryption failed');
    pause();
    atomic(blob,data);
  }
  async function load() {
    if(!present())return null;
    const file=fs.lstatSync(blob);
    if(!file.isFile()||file.size>8192)throw Error('Invalid profile');
    await available();
    const bytes=fs.readFileSync(blob);
    const {result,shouldReEncrypt}=await storage.decryptStringAsync(bytes);
    const decoded=JSON.parse(result);
    const config={mode:'hosted',id:decoded.id,key:decoded.key};
    if(decoded.version!==1||!validate(config))throw Error('Invalid profile');
    let active=false;
    try {
      active=fs.readFileSync(consent,'utf8')===crypto.createHash('sha256').update(bytes).digest('hex');
    }catch{ /* Missing or unreadable consent always leaves the session paused. */ }
    if(shouldReEncrypt){
      await save(config);
      if(active)resume();
    }
    return {config,active};
  }
  return {present,load,save,clear,pause,resume};
}
module.exports={settings};

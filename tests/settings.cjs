const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const crypto=require('node:crypto');
const {Lifecycle,valid}=require('../packages/transport/lifecycle.cts');
const {settings}=require('../apps/desktop/settings.cjs');
const hosted={mode:'hosted',id:'tunnel_'+'x'.repeat(32),key:'sk-'+'x'.repeat(40)};

function fixture(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'spotread-test-'));
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  // Synthetic encryptor exercises lifecycle and I/O. It does not test a real keychain.
  const key=crypto.randomBytes(32);
  const store={
    isAsyncEncryptionAvailable:async()=>true,
    async encryptStringAsync(s) {
      const iv=crypto.randomBytes(12);
      const c=crypto.createCipheriv('aes-256-gcm',key,iv);
      return Buffer.concat([iv,c.update(s,'utf8'),c.final(),c.getAuthTag()]);
    },
    async decryptStringAsync(bytes){
      const c=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));
      c.setAuthTag(bytes.subarray(-16));
      return {result:Buffer.concat([c.update(bytes.subarray(12,-16)),c.final()]).toString(),shouldReEncrypt:false};
    }
  };
  return {dir,store,profile:()=>settings(dir,store,valid,'darwin')};
}
test('saved key and ID stay out of public state and on-disk cleartext',async t=>{
  const {dir,profile}=fixture(t);
  const vault=profile();
  assert.equal(await vault.load(),null);
  await vault.save(hosted);
  assert.equal((await vault.load()).active,false);
  vault.resume();
  for(const name of fs.readdirSync(dir)){
    const bytes=fs.readFileSync(path.join(dir,name));
    assert(!bytes.includes(hosted.key)&&!bytes.includes(hosted.id));
    if(process.platform!=='win32')assert.equal(fs.statSync(path.join(dir,name)).mode&0o777,0o600);
  }
  assert.deepEqual(await profile().load(),{config:hosted,active:true});
  vault.pause();
  assert.equal((await profile().load()).active,false);
  vault.clear();assert.deepEqual(fs.readdirSync(dir),[]);
});
test('a replaced profile cannot inherit a prior resume decision',async t=>{
  const {profile,dir}=fixture(t);
  const vault=profile();
  await vault.save(hosted);vault.resume();
  const old=fs.readFileSync(path.join(dir,'resume'));
  await vault.save(hosted);
  fs.writeFileSync(path.join(dir,'resume'),old);
  assert.equal((await vault.load()).active,false);
});
test('unavailable storage and plaintext fallback both fail closed',async t=>{
  const {dir,store,profile}=fixture(t);
  store.isAsyncEncryptionAvailable=async()=>false;
  await assert.rejects(profile().save(hosted));
  store.isAsyncEncryptionAvailable=async()=>true;
  store.getSelectedStorageBackend=()=> 'basic_text';
  await assert.rejects(settings(dir,store,valid,'linux').save(hosted));
  store.encryptStringAsync=async s=>Buffer.from(s);
  await assert.rejects(profile().save(hosted));
  assert.deepEqual(fs.readdirSync(dir),[]);
});
test('corrupt encrypted profile fails closed and can be forgotten',async t=>{
  const {profile,dir}=fixture(t);const vault=profile();
  await vault.save(hosted);vault.resume();
  fs.writeFileSync(path.join(dir,'session.enc'),Buffer.alloc(64));
  await assert.rejects(vault.load());vault.clear();assert.equal(await vault.load(),null);
});
test('paused restore starts zero children and no timer until resume',async t=>{
  let runs=0;
  const flow=new Lifecycle(()=>{runs++;return {check:async()=>({poll:true,mcp:false,called:false}),stop:async()=>{}}});
  t.after(()=>flow.stop());
  await flow.restorePaused(hosted);await flow.wake();
  assert.equal(runs,0);assert.equal(flow.state.status,'paused');
  await flow.resume();assert.equal(runs,1);await flow.stop();await flow.resume();assert.equal(runs,1);
});
test('rotated encryption preserves the previous consent',async t=>{
  const {store,dir,profile}=fixture(t);
  const v=profile();await v.save(hosted);v.resume();
  const before=fs.readFileSync(path.join(dir,'session.enc'));
  const decrypt=store.decryptStringAsync;
  store.decryptStringAsync=async bytes=>({...await decrypt(bytes),shouldReEncrypt:true});
  assert.equal((await v.load()).active,true);
  assert(!before.equals(fs.readFileSync(path.join(dir,'session.enc'))));
  v.pause();assert.equal((await v.load()).active,false);
});

test('pairing restore does not mix roles or persist a temporary session',async t=>{
 const {dir,store}=fixture(t);
 const code=require('node:module').createRequire(__filename);
 const file=path.resolve(__dirname,'../apps/desktop/pairs.cjs');
 const m={exports:{}};
 new Function('module','require',fs.readFileSync(file,'utf8'))(m,id=>id==='./channel.cjs'?code('../packages/core/channel.cjs'):code(id));
 const listeners=new Map();
 const broker={listeners,open:async(role,key)=>{listeners.set(role,key);return key;},close:async role=>listeners.delete(role)};
 store.getSelectedStorageBackend=()=> 'gnome_libsecret';
 const p=m.exports.pairs(dir,store,broker);
 const key=await p.create('claude',true);await p.create('local',false);
 const file1=path.join(dir,'claude.enc');
 assert(!fs.readFileSync(file1).includes(key));
 fs.copyFileSync(file1,path.join(dir,'vscode.enc'));
 listeners.clear();assert.deepEqual(await p.restore(),['vscode']);
 assert.equal(listeners.size,1);assert.equal(listeners.get('claude'),key);
 await p.forget('claude');await p.forget('vscode');assert.deepEqual(p.state(),[]);
});

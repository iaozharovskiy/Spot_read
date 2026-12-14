// Entry point for a disposable copy only. Never packaged in the distributed application.
const {app,safeStorage}=require('electron');
const fs=require('node:fs');
const path=require('node:path');
const os=require('node:os');
const {randomBytes}=require('node:crypto');
const {settings}=require('./settings.cjs');
const {valid}=require('./lifecycle.cjs');
const assert=require('node:assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'spotread-qa-'));
app.setPath('userData',root);
app.setName('SpotRead QA');
const report=path.join(path.dirname(path.dirname(path.dirname(path.dirname(__dirname)))),'smoke.json');
let results={};
function record(name,data){
  results[name]=data;
  fs.writeFileSync(report,JSON.stringify(results,null,2),{mode:0o600});
}
function capture(name){
  const m=app.getAppMetrics();
  record(name,{processes:m.length,renderers:m.filter(p=>p.type==='Tab').length,
    workingSetKiB:m.reduce((sum,p)=>sum+(p.memory?.workingSetSize||0),0)});
}
app.whenReady().then(async()=>{
  const profile=()=>settings(path.join(root,'fake'),safeStorage,valid);
  try{
    const fixture={mode:'hosted',id:'tunnel_'+randomBytes(16).toString('hex'),key:'sk-'+randomBytes(32).toString('hex')};
    const vault=profile();
    await vault.save(fixture);vault.resume();
    assert.deepEqual(await profile().load(),{config:fixture,active:true});
    vault.pause();
    assert.equal((await profile().load()).active,false);
    vault.clear();
    assert.equal(await profile().load(),null);
    record('secureStorage','pass');
  }catch{record('secureStorage','failed');}
});
app.on('browser-window-created',(_,win)=>{
  win.once('ready-to-show',()=>setTimeout(()=>{if(!win.isDestroyed())capture('open');},3000));
  win.once('closed',()=>{
    setTimeout(()=>{capture('closed');app.quit();},4000);
  });
});
app.on('quit',()=>{fs.rmSync(root,{recursive:true,force:true});});
require('./main.cjs');

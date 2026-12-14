'use strict';
const {app,BrowserWindow,Tray,Menu,nativeImage,ipcMain,powerMonitor,shell,session,safeStorage}=require('electron');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const {Lifecycle,valid}=require('./lifecycle.cjs');
const {driver}=require('./client.cjs');
const {settings}=require('./settings.cjs');
const {Context}=require('./context.cjs');
const {Broker}=require('./broker.cjs');
const {pairs}=require('./pairs.cjs');
const context=new Context();
const broker=new Broker(context);
let pairing,updating=false,restoreError=false;
function sources(){
  return {...context.view(),paired:pairing.state(),restoreError};
}
function publishSources(){
  if(win&&!win.isDestroyed()&&!win.webContents.isLoadingMainFrame())
    win.webContents.send('sources',sources());
}
async function access({action,role,value}={}){
  if(typeof role!=='string'||typeof value!=='boolean')return {ok:false};
  try{
    if(action==='pauseAll'){
      context.pause(value);
      if(value&&!preview)await perform('pause');
      push();
    }else if(action==='revoke')context.revoke();
    else if(action==='select')context.select(role,value);
    else if(action==='grant')context.grant(role,value);
    else if(action==='pair'||action==='forget'){
      if(updating)return {ok:false,error:'Please wait for pairing to finish.'};
      updating=true;
      try{
        if(action==='pair')return {ok:true,code:await pairing.create(role,value)};
        await pairing.forget(role);
        restoreError=pairing.state().some(r=>!broker.listeners.has(r));
      }finally{updating=false;publishSources();}
    }else return {ok:false};
    return {ok:true};
  }catch{
    publishSources();
    return {ok:false,error:action==='pair'?'Cannot pair. Check Keychain or try a session code.':'Access changed. Check the selection and connected client.'};
  }
}
const preview=require('./package.json').preview===true;
const linux=process.platform==='linux';
const {selftest}=require('./selftest.cjs');
let checking=false;
const entry=pathToFileURL(path.join(__dirname,'index.html')).href;
const urls={
  profile:'https://platform.openai.com/settings/organization/tunnels',
  keys:'https://platform.openai.com/settings/organization/api-keys',
  plugins:'https://chatgpt.com/plugins'
};
let win,tray,flow,vault,exiting=false,notice='',login=false;
let queue=Promise.resolve(),lastMenu='';
function snapshot(){
  return {...flow.state,remembered:vault.present(),notice,login,preview,linux};
}
function publish(){
  if(win&&!win.isDestroyed()&&!win.webContents.isLoadingMainFrame())
    win.webContents.send('status',snapshot());
}
function show(){
  if(exiting||!flow)return;
  if(win){win.show();win.focus();publish();return;}
  win=new BrowserWindow({width:480,height:728,minWidth:450,minHeight:660,show:false,
    title:'SpotRead',backgroundColor:'#242221',autoHideMenuBar:true,
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,
      nodeIntegration:false,devTools:false,webSecurity:true,spellcheck:false}});
  const current=win;
  current.webContents.setWindowOpenHandler(()=>({action:'deny'}));
  current.webContents.on('will-navigate',e=>e.preventDefault());
  current.webContents.on('render-process-gone',()=>{if(!exiting)app.quit();});
  current.on('closed',()=>{if(win===current)win=null;});
  current.once('ready-to-show',()=>{if(win===current)current.show();});
  for(const event of ['focus','show','restore'])current.on(event,publish);
  current.loadURL(entry).catch(()=>{if(!current.isDestroyed())app.quit();});
}
function push(){
  const {status}=flow.state;
  if(status==='auth_required'){
    try{vault.pause();}catch{notice='Automatic restart could not be disabled. Check local storage.';}
  }
  publish();
  const menuKey=status+login+vault.present()+context.paused;
  if(lastMenu===menuKey)return;
  lastMenu=menuKey;
  const inactive=['stopped','auth_required','failed'].includes(status);
  if(!tray)return;
  tray.setToolTip(context.paused?'SpotRead · Paused':preview?'SpotRead Preview':'SpotRead · '+status.replaceAll('_',' '));
  tray.setContextMenu(Menu.buildFromTemplate([
    {label:'Open SpotRead',click:show},
    {label:context.paused?'Resume local access':'Pause all',click:()=>access({action:'pauseAll',role:'',value:!context.paused})},
    {label:'Revoke all selections',click:()=>context.revoke()},
    {visible:!preview,label:status==='paused'?'Resume status test':'Pause status test',enabled:!inactive&&!context.paused,
      click:()=>perform(status==='paused'?'resume':'pause')},
    {visible:!preview,label:'Forget status connection',enabled:status!=='stopped'||vault.present(),click:()=>perform('stop')},
    {type:'separator'},
    {visible:!linux,label:'Open at login',type:'checkbox',checked:login,click:item=>perform('login',item.checked)},
    {label:'Quit SpotRead',click:()=>app.quit()}
  ]));
}
async function control(action,payload){
  notice='';
  if(context.paused&&['hosted','local','resume','restore'].includes(action)){
    notice='Resume access on the Sources screen first.';return false;
  }
  switch(action){
    case 'login':{
      if(typeof payload!=='boolean')return false;
      app.setLoginItemSettings({openAtLogin:payload});
      login=app.getLoginItemSettings().openAtLogin;
      if(login!==payload)notice='Check Login Items in System Settings to finish this change.';
      break;
    }
    case 'restore':{
      const saved=await vault.load();
      if(saved){
        if(saved.active)await flow.start(saved.config);
        else await flow.restorePaused(saved.config);
      }
      break;
    }
    case 'local':
      if(flow.state.status!=='stopped'||vault.present())return false;
      await flow.start({mode:'local'});break;
    case 'hosted':{
      if(flow.state.status!=='stopped')return false;
      const config={mode:'hosted',id:payload?.id,key:payload?.key};
      if(!valid(config)){
        notice='Check the tunnel ID and restricted key. Admin keys are not supported.';
        return false;
      }
      if(payload.remember===true){
        await vault.save(config);
        vault.resume();
      }else vault.clear();
      await flow.start(config);
      break;
    }
    case 'pause':
      if(['stopped','auth_required','failed'].includes(flow.state.status))return false;
      try{vault.pause();}finally{await flow.pause();}
      break;
    case 'resume':
      if(!['paused','failed'].includes(flow.state.status))return false;
      if(vault.present())vault.resume();
      await flow.resume();break;
    case 'stop':
      try{vault.clear();}finally{await flow.stop();}
      break;
    case 'wake':await flow.wake();break;
    default:return false;
  }
  return true;
}
function perform(action,payload){
  const task=queue.then(()=>control(action,payload)).catch(()=>{
    notice=action==='login'?'Cannot change login settings. Check System Settings.':
      'Secure storage unavailable. Check Keychain or clear the saved connection and use a session key.';
    return false;
  }).finally(()=>{push();if(notice&&!win&&!exiting)show();});
  queue=task.then(()=>{});
  return task;
}

// The panel has no animation or video. Avoid a dedicated hardware rendering context.
app.disableHardwareAcceleration();
if(!app.requestSingleInstanceLock()){app.quit();}
else {
  app.on('second-instance',show);
  app.on('activate',show);
  app.on('window-all-closed',()=>{if(!tray&&!exiting)app.quit();}); // The menu remains available without a renderer.
  app.on('before-quit',e=>{
    if(exiting||!flow)return;
    e.preventDefault();exiting=true;
    context.pause(true);
    queue.then(()=>Promise.all([broker.stop(),flow.stop()])).finally(()=>app.quit());
  });
  app.whenReady().then(async()=>{
    const launch=driver(path.join(__dirname,'tunnel-client'),path.join(__dirname,'spotread-mcp'));
    vault=settings(path.join(app.getPath('userData'),'connection'),safeStorage,valid);
    session.defaultSession.setPermissionRequestHandler((_w,_p,cb)=>cb(false));
    Menu.setApplicationMenu(Menu.buildFromTemplate([{label:'SpotRead',submenu:[{role:'close'},{role:'quit'}]},
      {label:'Edit',submenu:[{role:'undo'},{role:'redo'},{role:'cut'},{role:'copy'},{role:'paste'},{role:'selectAll'}]}]));
    if(!linux){
      const mac=process.platform==='darwin';
      const icon=nativeImage.createFromPath(path.join(__dirname,mac?'trayTemplate.png':'icon.png'));
      if(mac)icon.setTemplateImage(true);
      try{tray=new Tray(icon);if(!mac)tray.on('click',show);}catch{tray=null;}
    }
    const launchState=linux?{openAtLogin:false}:app.getLoginItemSettings();
    login=launchState.openAtLogin;
    flow=new Lifecycle(launch);
    pairing=pairs(path.join(app.getPath('userData'),'pairs'),safeStorage,broker);
    restoreError=(await pairing.restore()).length>0;
    context.on('change',publishSources);
    flow.on('change',push);
    powerMonitor.on('resume',()=>perform('wake'));
    ipcMain.handle('control',async(e,action,payload)=>{
      if(exiting||!win||e.sender!==win.webContents||e.senderFrame!==win.webContents.mainFrame||
         e.senderFrame?.url!==entry)return false;
      if(action==='sources')return sources();
      if(action==='context')return access(payload);
      if(action==='state')return snapshot();
      if(action==='connectors'){
        shell.showItemInFolder(path.join(process.resourcesPath,'Connectors','SpotRead-VSCode.vsix'));return true;
      }
      if(action==='selftest'){
        if(checking)return false;
        checking=true;
        try{return await selftest();}catch{return false;}finally{checking=false;}
      }
      if(linux&&action==='login')return false;
      if(preview&&action!=='login')return false;
      if(action==='link'&&typeof payload==='string'&&Object.hasOwn(urls,payload)){
        await shell.openExternal(urls[payload]);return true;
      }
      if(!['local','hosted','pause','resume','stop','login'].includes(action))return false;
      return perform(action,payload);
    });
    push();
    if(!tray||!launchState.wasOpenedAtLogin)show();
    if(!preview)await perform('restore');
  }).catch(()=>app.quit());
}

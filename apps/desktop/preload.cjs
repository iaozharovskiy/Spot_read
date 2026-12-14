const {contextBridge,ipcRenderer}=require('electron');
contextBridge.exposeInMainWorld('spot',{
  sources:()=>ipcRenderer.invoke('control','sources'),
  onSources:fn=>ipcRenderer.on('sources',(_e,state)=>fn(state)),
  context:(action,role,value)=>ipcRenderer.invoke('control','context',{action,role,value}),
  selftest:()=>ipcRenderer.invoke('control','selftest'),
  connectors:()=>ipcRenderer.invoke('control','connectors'),
  state:()=>ipcRenderer.invoke('control','state'),
  onState:fn=>ipcRenderer.on('status',(_e,state)=>fn(state)),
  local:()=>ipcRenderer.invoke('control','local'),
  hosted:(id,key,remember)=>ipcRenderer.invoke('control','hosted',{id,key,remember}),
  login:value=>ipcRenderer.invoke('control','login',value),
  pause:()=>ipcRenderer.invoke('control','pause'),
  resume:()=>ipcRenderer.invoke('control','resume'),
  stop:()=>ipcRenderer.invoke('control','stop'),
  link:name=>ipcRenderer.invoke('control','link',name)
});

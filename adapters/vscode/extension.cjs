'use strict';
const vscode=require('vscode');
const path=require('node:path');
const {randomUUID}=require('node:crypto');
const {dial}=require('./channel.cjs');
const secret='spotread.desktop';
const sensitive=/(^|[\\/])(\.|secrets?(?:[.\-_/]|$)|credentials?(?:[.\-_/]|$)|id_(rsa|ed25519)|.*\.(pem|key|p12|pfx|kdbx|keystore)$)/i;
function activate(context){
  let peer,retry,debounce,attempt=0,generation=0,connected=false;
  const ids=new Map();
  function entries(){
    const open=new Map();
    if(!vscode.workspace.isTrusted)return open;
    for(const group of vscode.window.tabGroups.all)for(const {input} of group.tabs){
      if(!(input instanceof vscode.TabInputText)||input.uri.scheme!=='file')continue;
      const folder=vscode.workspace.getWorkspaceFolder(input.uri);
      if(!folder)continue;
      const rel=path.relative(folder.uri.fsPath,input.uri.fsPath);
      if(!rel||path.isAbsolute(rel)||sensitive.test(rel)||sensitive.test(folder.name))continue;
      const name=(vscode.workspace.workspaceFolders.length>1?folder.name+'/':'')+rel.replaceAll('\\','/');
      if(name.length>400||/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(name))continue;
      open.set(input.uri.toString(),{uri:input.uri,name});
    }
    return open;
  }
  function sync(){
    if(!connected)return;
    const tabs=entries(),sources=[];
    for(const id of ids.keys())if(!tabs.has(id))ids.delete(id);
    const docs=new Map(vscode.workspace.textDocuments.map(doc=>[doc.uri.toString(),doc]));
    for(const [id,{name}] of tabs){
      if(sources.length>=500)break;
      if(!ids.has(id))ids.set(id,randomUUID());
      const doc=docs.get(id);
      let bytes=null;
      if(doc&&!doc.isClosed){
        try{bytes=Buffer.byteLength(doc.getText(),'utf8');}catch{bytes=null;}
      }
      sources.push({token:ids.get(id),name,dirty:!!doc?.isDirty,revision:doc?.version??null,bytes});
    }
    const label=(vscode.workspace.name||'Workspace').replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,'').slice(0,128);
    peer.send({name:label||'Workspace',sources});
  }
  function changed(event){
    // Retire handles on close even if a different tab reopens this URI in the same event.
    for(const tab of event.closed)if(tab.input instanceof vscode.TabInputText){
      const uri=tab.input.uri.toString();
      if(!vscode.window.tabGroups.all.some(g=>g.tabs.some(t=>t!==tab&&t.input instanceof vscode.TabInputText&&
        t.input.uri.toString()===uri&&!event.opened.includes(t))))ids.delete(uri);
    }
    sync();
  }
  async function read(p,msg){
    let result=null;
    try{
      const id=[...ids].find(([,token])=>token===msg.token)?.[0];
      const uri=entries().get(id)?.uri;
      if(!uri||p!==peer)return;
      const doc=await vscode.workspace.openTextDocument(uri);
      if(doc.isClosed||doc.uri.toString()!==id||ids.get(id)!==msg.token||
        !entries().has(id)||p!==peer)return;
      if(doc.offsetAt(doc.lineAt(doc.lineCount-1).range.end)>262144)return;
      const text=doc.getText();
      if(Buffer.byteLength(text)>262144)return;
      result={token:msg.token,text,dirty:doc.isDirty,revision:doc.version};
    }catch{ /* Return no document or filesystem error details. */ }
    finally{if(p===peer)p.send({id:msg.id,result});}
  }
  function disconnect(){
    generation++;clearTimeout(retry);clearTimeout(debounce);
    connected=false;peer?.close();peer=null;ids.clear();
  }
  function start(key){
    disconnect();
    const epoch=generation;
    function connect(){
      if(epoch!==generation)return;
      const later=()=>{
        if(epoch!==generation)return;
        connected=false;ids.clear();
        const delay=Math.min(30000,1000*2**Math.min(5,attempt++));
        retry=setTimeout(connect,delay+Math.random()*500);
      };
      try{peer=dial(key);}catch{return later();}
      const p=peer;
      p.on('ready',()=>{if(epoch===generation){connected=true;attempt=0;sync();}});
      p.on('message',msg=>void read(p,msg));
      p.on('close',later);
    }
    connect();
  }
  const register=vscode.commands.registerCommand;
  const initial=generation;
  context.secrets.get(secret).then(key=>{if(key&&initial===generation)start(key);});
  const update=()=>{if(connected){clearTimeout(debounce);debounce=setTimeout(sync,300);}};
  context.subscriptions.push({dispose:disconnect},
    register('spotread.pair',async()=>{
      if(!vscode.workspace.isTrusted)return;
      const input=await vscode.window.showInputBox({title:'SpotRead pairing code',password:true,
        prompt:'Paired workspace tab names will appear in SpotRead. Choose what to share there.'});
      if(!input)return;
      if(!/^[\w-]{43}$/.test(input.trim()))return vscode.window.showErrorMessage('Invalid SpotRead code.');
      await context.secrets.store(secret,input.trim());start(input.trim());
    }),
    register('spotread.forget',async()=>{disconnect();await context.secrets.delete(secret);}),
    vscode.window.tabGroups.onDidChangeTabs(changed),
    vscode.workspace.onDidChangeWorkspaceFolders(()=>{ids.clear();sync();}),
    vscode.workspace.onDidChangeTextDocument(update),vscode.workspace.onDidSaveTextDocument(update),
    vscode.workspace.onDidCloseTextDocument(doc=>{ids.delete(doc.uri.toString());sync();}));
}
module.exports={activate};

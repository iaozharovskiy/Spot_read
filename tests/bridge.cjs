const test=require('node:test');
const assert=require('node:assert/strict');
const {spawn,execFileSync}=require('node:child_process');
const readline=require('node:readline');
const {setTimeout:wait}=require('node:timers/promises');
const {once}=require('node:events');
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {Context}=require('../packages/core/context.cjs');
const {Broker}=require('../packages/core/broker.cjs');
const {channel,address,newKey}=require('../packages/core/channel.cjs');
const net=require('node:net');
const home=fs.mkdtempSync(path.join(process.platform==='darwin'?'/private/tmp':os.tmpdir(),'sr-'));
process.env.HOME=home;
test.after(()=>fs.rmSync(home,{recursive:true,force:true}));
async function until(fn){
 for(let i=0;i<250;i++){if(fn())return;await wait(20);}
 assert.fail('Timed out waiting for fixture state');
}
function stdio(t,entry,key){
 const p=spawn(process.execPath,[entry],{cwd:home,env:{...process.env,HOME:home,SPOTREAD_PAIRING:key}});
 t.after(()=>p.kill());
 const lines=readline.createInterface({input:p.stdout});
 let id=0;
 async function rpc(method,params={}){
   const line=once(lines,'line',{signal:AbortSignal.timeout(6000)});
   p.stdin.write(JSON.stringify({jsonrpc:'2.0',id:++id,method,params})+'\n');
   const r=JSON.parse((await line)[0]);
   assert.equal(r.id,id);return r.result;
 }
 async function call(name,args={}){
   const reply=await rpc('tools/call',{name,arguments:args});
   return reply.isError?reply.content[0].text:JSON.parse(reply.content[0].text);
 }
 return {rpc,call,p};
}
function editor(t,entry,key){
 class TabInputText {constructor(uri){this.uri=uri;}}
 const folder={uri:{fsPath:path.join(home,'project')},name:'project'};
 function tab(file){
   const uri={scheme:'file',fsPath:path.join(folder.uri.fsPath,file),toString(){return this.fsPath;}};
   return {input:new TabInputText(uri)};
 }
 const a=tab('main.txt'),b=tab('other.txt'),tabs=[a,tab('main.txt'),b,tab('.env'),tab('private.pem')];
 let changed,text='first',version=1,reads=0;
 const noop=()=>({dispose(){}});
 const workspace={name:'project',workspaceFolders:[folder],isTrusted:true,getWorkspaceFolder:()=>folder,textDocuments:[],
   onDidChangeWorkspaceFolders:noop,onDidChangeTextDocument:noop,onDidSaveTextDocument:noop,onDidCloseTextDocument:noop,
   async openTextDocument(uri){
    reads++;
    return {uri,isClosed:false,isDirty:true,version,lineCount:1,lineAt:()=>({range:{end:1}}),
       offsetAt:()=>text.length,getText:()=>text};
   }};
 const api={TabInputText,workspace,commands:{registerCommand:noop},window:{tabGroups:{all:[{tabs}],onDidChangeTabs(fn){changed=fn;return noop();}}}};
 const load=require('node:module').createRequire(entry);
 const module={exports:{}};
 new Function('module','require',fs.readFileSync(entry,'utf8'))(module,id=>id==='vscode'?api:load(id));
 const subscriptions=[];
 module.exports.activate({subscriptions,secrets:{get:async()=>key}});
 t.after(()=>subscriptions.forEach(d=>d.dispose()));
 return {
 edit(){text='unsaved second revision';version++;},reads:()=>reads,
 reopen(){
   const closed=tabs.splice(0,2);
   const opened=[tab('main.txt')];tabs.push(...opened);
   changed({opened,closed});
 }};
}
test('wrong pairing secret cannot register even on the correct socket',{timeout:10000},async t=>{
 const c=new Context(),broker=new Broker(c);t.after(()=>broker.stop());
 const key=await broker.open('local');
 const bad=channel(net.connect(address(key)),newKey(),false);
 await once(bad,'close');
 assert.equal(c.clients.size,0);
});
test('packaged bridges with a simulated editor and two independent stdio processes',{timeout:25000},async t=>{
 const c=new Context(),broker=new Broker(c);t.after(()=>broker.stop());
 for(const file of ['SpotRead-VSCode.vsix','SpotRead-Claude.mcpb']){
  execFileSync('unzip',['-q',path.resolve(__dirname,'../dist',file),'-d',home]);
 }
 const ed=editor(t,path.join(home,'extension/extension.cjs'),await broker.open('vscode'));
 const first=stdio(t,path.join(home,'server.cjs'),await broker.open('claude'));
 const second=stdio(t,path.resolve(__dirname,'../dist/local-mcp/server.cjs'),await broker.open('local'));
 for(const client of [first,second]){
  await client.rpc('initialize',{protocolVersion:'2025-11-25'});
  assert.equal((await client.rpc('tools/list')).tools.length,3);
 }
 await until(()=>c.clients.size===2&&c.index.size===2);
 const [a,b]=[...c.index.keys()];
 c.select(a,true);
 assert.equal(await first.call('list_selected_sources'),'permission_denied');
 c.grant('claude',true);
 assert.equal(await second.call('list_selected_sources'),'permission_denied');
 assert.equal(await first.call('read_source',{source_id:b}),'permission_denied');
 assert.equal(ed.reads(),0);
 assert.equal((await first.call('read_source',{source_id:a})).text,'first');
 ed.edit();c.grant('local',true);
 for(const client of [first,second]){
   const [meta]=await client.call('list_selected_sources');
   assert.equal(meta.id,a);assert.equal(meta.name,'main.txt');
   const [file]=await client.call('read_selected_sources');
   assert.equal(file.text,'unsaved second revision');
   assert.equal(file.dirty,true);assert.equal(file.revision,2);
 }
 c.grant('claude',false);
 assert.equal(await first.call('read_selected_sources'),'permission_denied');
 assert.equal((await second.call('read_selected_sources')).length,1);
 c.pause(true);assert.equal(await second.call('read_selected_sources'),'permission_denied');
 c.pause(false);assert.equal(await second.call('list_selected_sources'),'permission_denied');
 c.grant('local',true);
 ed.reopen();await until(()=>!c.index.has(a));
 assert.equal(c.selected.size,0);
 assert.equal(await second.call('read_source',{source_id:a}),'permission_denied');
 await broker.close('local');await until(()=>!c.clients.has('local'));
 assert(c.clients.has('claude'));
});

test('packaged access check works twice without a profile',async()=>{
 const {selftest}=require('../packages/core/selftest.cjs');
 assert.equal(await selftest(),true);assert.equal(await selftest(),true);
});

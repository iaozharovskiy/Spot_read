const test=require('node:test');
const assert=require('node:assert/strict');
const {randomUUID}=require('node:crypto');
const {Context}=require('../packages/core/context.cjs');

function setup(read=async token=>({token,text:'fixture',revision:4,dirty:true})){
 const c=new Context();
 const ids=[];
 for(const name of ['One','Two']){
   const instance=c.attach('vscode',read);
   c.update(instance,{name,sources:[{name:'main.txt',token:randomUUID()}]});
   ids.push(c.view().instances.at(-1).sources[0].id);
 }
 const session=c.connect('claude');
 const call=(op,args)=>c.request('claude',session,op,args);
 return {c,ids,call,session};
}
test('duplicate basenames have separate authority and expanding a selection requires consent',async()=>{
 const {c,ids:[a,b],call}=setup();
 assert.notEqual(a,b);assert.throws(()=>c.connect('unknown'));
 c.select(a,true);
 await assert.rejects(call('list_selected_sources'),/permission_denied/);
 c.grant('claude',true);
 const [meta]=await call('list_selected_sources');
 assert.equal(meta.id,a);assert.equal(meta.text,undefined);
 await assert.rejects(call('read_source',{source_id:b}),/permission_denied/);
 await assert.rejects(call('read_selected_sources',{source_ids:[a,a]}),/invalid_arguments/);
 await assert.rejects(call('read_source',{source_id:a,path:'foo'}),/invalid_arguments/);
 c.select(b,true);
 await assert.rejects(call('read_selected_sources'),/permission_denied/);
 c.grant('claude',true);c.select(b,false);
 assert.deepEqual((await call('read_selected_sources')).map(i=>i.id),[a]);
});
test('new client sessions never inherit previous grants',async()=>{
 const {c,ids,session,call}=setup();c.select(ids[0],true);c.grant('claude',true);
 c.disconnect('claude',session);
 const next=c.connect('claude');
 await assert.rejects(c.request('claude',next,'list_selected_sources'),/permission_denied/);
 c.grant('claude',true);await assert.rejects(call('list_selected_sources'),/permission_denied/);
});
for(const event of ['pause','revoke','deselect','disconnect','close','rename']){
 test(event+' invalidates a read in flight',async()=>{
   let finish;
   const {c,ids,call,session}=setup(token=>new Promise(resolve=>{finish=()=>resolve({token,text:'late',revision:1});}));
   const id=ids[0];c.select(id,true);c.grant('claude',true);
   const request=call('read_source',{source_id:id});
   const {meta,token}=c.index.get(id);
   if(event==='pause'){c.pause(true);c.pause(false);}
   if(event==='revoke')c.revoke();
   if(event==='deselect')c.select(id,false);
   if(event==='disconnect')c.disconnect('claude',session);
   if(event==='close')c.detach(meta.instance);
   if(event==='rename')c.update(meta.instance,{name:'One',sources:[{name:'other',token}]});
   finish();await assert.rejects(request,/permission_denied/);
 });
}
test('reject unsafe source metadata, stale responses and oversized buffers',async()=>{
 const {c,ids,call}=setup(async token=>({token,text:'x'.repeat(262145),revision:1}));
 const {meta,token}=c.index.get(ids[0]);
 for(const name of ['/absolute','../file','C:/file','.env','a/.secret','a\nname']){
  assert.throws(()=>c.update(meta.instance,{name:'One',sources:[{name,token}]}),/invalid_metadata/);
 }
 c.select(ids[0],true);c.grant('claude',true);
 await assert.rejects(call('read_selected_sources'),/size_limit/);
 c.instances.get(meta.instance).read=async()=>null;
 await assert.rejects(call('read_selected_sources'),/stale_source/);
});
test('gemini and perplexity roles have independent epochs, grants and telemetry',async()=>{
 let releasePerp;
 const c=new Context();
 const tok=randomUUID();
 const inst=c.attach('vscode',token=>new Promise(resolve=>{
   if(!releasePerp)releasePerp=()=>resolve({token,text:'independent text',revision:2,dirty:false});
   else resolve({token,text:'independent text',revision:2,dirty:false});
 }));
 c.update(inst,{name:'Multi',sources:[{name:'notes.md',token:tok,bytes:16}]});
 const [id]=[...c.index.keys()];
 c.select(id,true);
 const gSess=c.connect('gemini');
 const pSess=c.connect('perplexity');
 c.grant('gemini',true);
 c.grant('perplexity',true);

 const perpRead=c.request('perplexity',pSess,'read_source',{source_id:id});
 // Revoking gemini must NOT invalidate perplexity's in-flight read.
 c.grant('gemini',false);
 releasePerp();
 const res=await perpRead;
 assert.equal(res.text,'independent text');

 await assert.rejects(c.request('gemini',gSess,'read_source',{source_id:id}),/permission_denied/);
 const v=c.view();
 assert.equal(v.selectedBytes,16);
 const pView=v.clients.find(x=>x.role==='perplexity');
 const gView=v.clients.find(x=>x.role==='gemini');
 assert.equal(pView.lastReadFilesCount,1);
 assert.equal(pView.lastReadBytes,16);
 assert(pView.lastReadAt);
 assert.equal(gView.lastReadAt,null);
 assert.equal(gView.lastError?.code,'permission_denied');
});

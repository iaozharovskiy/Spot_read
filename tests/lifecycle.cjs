const test=require('node:test');
const assert=require('node:assert/strict');
const path=require('node:path');
const {setTimeout:wait}=require('node:timers/promises');
const {Lifecycle,valid}=require('../packages/transport/lifecycle.cts');
const local={mode:'local'};
const hosted={mode:'hosted',id:'tunnel_'+'x'.repeat(32),key:'sk-'+'x'.repeat(32)};
const ok={poll:true,mcp:true,called:true};
const fast={tick:12,idle:12,timeout:1000,retry:2};
const fake=check=>()=>({check,stop:async()=>{}});
function until(flow,status,limit=2500){
  if(flow.state.status===status)return Promise.resolve();
  return new Promise((resolve,reject)=>{
    const callback=s=>{if(s.status===status){clearTimeout(timer);flow.off('change',callback);resolve();}};
    const timer=setTimeout(()=>{flow.off('change',callback);reject(Error('Expected '+status+', got '+flow.state.status));},limit);
    flow.on('change',callback);
  });
}
test('reject missing credentials, admin key and invalid identifier',()=>{
  assert.equal(valid({...hosted,key:''}),false);
  assert.equal(valid({...hosted,key:'sk-admin-'+'a'.repeat(35)}),false);
  assert.equal(valid({...hosted,id:'../fixture'}),false);
});
test('transport readiness alone never claims a remote call',async t=>{
  let result={...ok,called:false};
  const flow=new Lifecycle(fake(async()=>result),fast);
  t.after(()=>flow.stop());
  await flow.start(hosted);await until(flow,'awaiting_call');
  assert(!JSON.stringify(flow.state).includes(hosted.key));
  result=ok;await until(flow,'call_received');
});
test('401 or 403 stops retries and clears configuration',async t=>{
  const flow=new Lifecycle(fake(async()=>({auth:true})),fast);t.after(()=>flow.stop());
  await flow.start(hosted);await until(flow,'auth_required');await flow.resume();
  assert.equal(flow.state.status,'stopped');
});
test('a late poll cannot resume a paused session',async t=>{
  let resolve;
  const flow=new Lifecycle(fake(()=>new Promise(r=>{resolve=r;})),fast);t.after(()=>flow.stop());
  await flow.start(local);await flow.pause();resolve(ok);await wait(30);
  assert.equal(flow.state.status,'paused');assert.equal(flow.state.marker,'');
});
test('concurrent starts never overlap and a wake rotates the marker',async t=>{
  let count=0,max=0;
  const flow=new Lifecycle(()=>{max=Math.max(max,++count);return {check:async()=>ok,stop:async()=>{await wait(10);count--;}};},fast);
  t.after(()=>flow.stop());
  await flow.start(local);await Promise.all([flow.start(local),flow.start(local)]);
  await until(flow,'local_ready');const previous=flow.state.marker;
  await flow.wake();await until(flow,'local_ready');assert.notEqual(flow.state.marker,previous);
  await flow.stop();assert.equal(count,0);assert.equal(max,1);
});
test('bounded retries on child failure',async t=>{
  let count=0;
  const flow=new Lifecycle(fake(async()=>{count++;throw Error('offline');}),fast);t.after(()=>flow.stop());
  await flow.start(local);await until(flow,'failed');assert.equal(count,6);
});
test('pause during backoff cancels reconnect',async t=>{
  let count=0;
  const flow=new Lifecycle(fake(async()=>{count++;throw Error('offline');}),{...fast,retry:40});t.after(()=>flow.stop());
  await flow.start(local);await until(flow,'retrying');await flow.pause();await wait(100);
  assert.equal(count,1);
});
test('readiness timeout reconnects after network recovers',async t=>{
  let runs=0;
  const flow=new Lifecycle(()=>{runs++;return {check:async()=>runs===1?{...ok,poll:false}:ok,stop:async()=>{}};},{...fast,timeout:45});
  t.after(()=>flow.stop());await flow.start(local);await until(flow,'local_ready');assert.equal(runs,2);
});
test('packaged proxy, MCP, crash recovery, pause, restart and cleanup',{skip:process.platform!=='darwin'||process.arch!=='arm64'},async t=>{
  const res=path.resolve(__dirname,'../dist/SpotRead.app/Contents/Resources/app');
  const {driver}=require(path.join(res,'client.cjs'));
  const launch=driver(path.join(res,'tunnel-client'),path.join(res,'spotread-mcp'));
  const {Lifecycle:Built}=require(path.join(res,'lifecycle.cjs'));
  let current;
  const flow=new Built((...args)=>{current=launch(...args);return current;},{...fast,tick:350,timeout:18000});
  t.after(()=>flow.stop());await flow.start(local);await until(flow,'local_ready',25000);
  const marker=flow.state.marker;
  await current.stop();await until(flow,'retrying',5000);await until(flow,'local_ready',25000);
  assert.notEqual(flow.state.marker,marker);
  await flow.pause();assert.equal(flow.state.status,'paused');
  await flow.resume();await until(flow,'local_ready',25000);
  await flow.stop();assert.equal(flow.state.status,'stopped');
});

test('a healthy tunnel can wait indefinitely for lazy MCP discovery',async t=>{
  let starts=0;const flow=new Lifecycle(()=>{starts++;return {check:async()=>({poll:true,mcp:false,called:false}),stop:async()=>{}}},{...fast,timeout:30});
  t.after(()=>flow.stop());await flow.start(hosted);await until(flow,'awaiting_call');await wait(140);
  assert.equal(starts,1);assert.equal(flow.state.mcp,false);assert.equal(flow.state.status,'awaiting_call');
});

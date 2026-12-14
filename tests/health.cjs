const test=require('node:test');
const assert=require('node:assert/strict');
const {healthy,readHealth}=require('../packages/transport/client.cjs');
const {Lifecycle}=require('../packages/transport/lifecycle.cts');
const {setTimeout:wait}=require('node:timers/promises');
test('health requires a successful, recent poll from the expected API',()=>{
  const now=Date.now();
  const details={last_success:new Date(now-30000).toISOString(),consecutive_failures:0};
  const json={schema_version:1,live:true,ready:true,components:{'control-plane':{status:'ok',details}}};
  assert(healthy(json,now));
  assert(!healthy(json,now+100000));
  assert(!healthy({...json,ready:false},now));
  assert(!healthy({...json,schema_version:2},now));
  assert(!healthy({},now));
  details.consecutive_failures=1;
  assert(!healthy(json,now));
  details.consecutive_failures=0;delete details.last_success;
  assert(!healthy(json,now));
});
test('reject off-device URLs, embedded credentials and alternative health paths',async()=>{
  for(const url of ['https://example.invalid','http://127.0.0.1:42/admin','http://localhost:3333',
    'http://user@127.0.0.1:1024','http://127.0.0.1:0','http://127.0.0.1:66000'])
    assert.equal(await readHealth(url),false);
});
test('stable results do not continuously republish renderer state',async t=>{
  let readyEvents=0,runs=0;
  const flow=new Lifecycle(()=>({check:async()=>{runs++;return {poll:true,mcp:true,called:true};},stop:async()=>{}}),{tick:10,idle:20});
  t.after(()=>flow.stop());flow.on('change',s=>{if(s.status==='local_ready')readyEvents++;});
  await flow.start({mode:'local'});await wait(150);
  assert(runs>=2);assert.equal(readyEvents,1);
  await flow.pause();const before=runs;await wait(70);assert.equal(runs,before);
});

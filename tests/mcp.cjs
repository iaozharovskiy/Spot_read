const test=require('node:test');
const assert=require('node:assert/strict');
const {spawnSync}=require('node:child_process');
const path=require('node:path');
const probe=path.join(__dirname,'../dist/SpotRead.app/Contents/Resources/app/spotread-mcp');
function run(...lines){
  const input=lines.map(r=>typeof r==='string'?r:JSON.stringify(r)).join('\n')+'\n';
  const p=spawnSync(probe,['123456abcdef'],{encoding:'utf8',input,timeout:5000,env:{PATH:'/usr/bin:/bin'}});
  assert.equal(p.status,0);assert.equal(p.stderr,'');
  return p.stdout.trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
}
const call=(method,params={},id=1)=>({jsonrpc:'2.0',method,params,id});
const init=call('initialize',{protocolVersion:'2025-11-25'});
const status=call('tools/call',{name:'get_connection_status'},'status');
test('one read-only marker tool and no notification reply',()=>{
  const [hello,list,reply]=run(init,{jsonrpc:'2.0',method:'notifications/initialized'},call('tools/list'),status);
  assert.equal(hello.result.protocolVersion,'2025-11-25');
  assert.deepEqual(list.result.tools.map(t=>t.name),['get_connection_status']);
  assert(list.result.tools[0].annotations.readOnlyHint);
  assert.equal(reply.id,'status');
  assert.deepEqual(reply.result.content,[{type:'text',text:'SpotRead test 123456abcdef'}]);
});
test('no file reads, arbitrary arguments or pre-init tools',()=>{
  const out=run(status,init,call('tools/call',{name:'read_source'}),call('tools/call',
    {name:'get_connection_status',arguments:{path:'excluded'}}),call('resources/read'));
  for(const i of [0,2,3,4])assert(out[i].error);
  assert(!JSON.stringify(out).includes('excluded'));
});
test('bad frames recover and oversized input closes stdio',()=>{
  const out=run('{',call('ping',{},true),init,status);
  assert.equal(out[0].error.code,-32700);assert.equal(out[1].error.code,-32600);
  assert(out[3].result);
  assert.deepEqual(run('x'.repeat(65537),init),[]);
});

'use strict';
const {Context}=require('./context.cjs');
const {Broker}=require('./broker.cjs');
const {dial}=require('./channel.cjs');
const {randomUUID}=require('node:crypto');
const {once}=require('node:events');
const assert=require('node:assert/strict');

// All sessions, handles and text are throwaway fixtures, isolated from the live panel.
async function selftest(){
 const c=new Context(),broker=new Broker(c);
 const signal=AbortSignal.timeout(6000);
 const token=randomUUID();
 const instance=c.attach('vscode',async t=>({token:t,text:'test',revision:2,dirty:true}));
 c.update(instance,{name:'Test',sources:[{name:'sample.txt',token}]});
 const id=[...c.index.keys()][0];
 c.select(id,true);
 try{
  const client=dial(await broker.open('local'));
  await once(client,'ready',{signal});
  let seq=0;
  async function read(){
   const reply=once(client,'message',{signal});
   client.send({id:++seq,op:'read_source',args:{source_id:id}});
   return (await reply)[0];
  }
  assert.equal((await read()).error,'permission_denied');
  c.grant('local',true);
  assert.equal((await read()).result.text,'test');
  c.pause(true);
  assert.equal((await read()).error,'permission_denied');
  return true;
 }finally{await broker.stop();}
}
module.exports={selftest};

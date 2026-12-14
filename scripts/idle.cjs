const path=require('node:path');
const src=path.resolve(__dirname,'../dist/SpotRead.app/Contents/Resources/app');
const cp=require('node:child_process'),fs=require('node:fs'),http=require('node:http');
let spawns=0, execs=0, calls=0;
const spawn=cp.spawn;cp.spawn=(...a)=>{spawns++;return spawn(...a)};
const execFile=cp.execFile;cp.execFile=(...args)=>{execs++;return execFile(...args)};
const request=http.request;http.request=(...args)=>{if(args[0].method==='POST')calls++;return request(...args)};
const {Lifecycle}=require(src+'/lifecycle.cjs');
const {driver}=require(src+'/client.cjs');
const flow=new Lifecycle(driver(src+'/tunnel-client',src+'/spotread-mcp'));
const timer=setTimeout(()=>flow.stop().then(()=>process.exit(1)),50000);
let started=false;
flow.on('change',async s=>{
 if(s.status==='local_ready'&&!started){
  started=true;
  const start=process.cpuUsage(),a=spawns,b=execs,c=calls;
  await new Promise(r=>setTimeout(r,30000));
  const cpu=process.cpuUsage(start);
  console.log({window:30,stage:flow.state.status,childStarts:spawns-a+execs-b,extraRPC:calls-c,driverCpuMs:(cpu.user+cpu.system)/1000,driverRSS:process.memoryUsage().rss});
  await flow.stop(); clearTimeout(timer);
 }
});
flow.start({mode:'local'});

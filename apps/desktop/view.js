'use strict';
const el=id=>document.getElementById(id);
let mode='local',current='stopped';
function tab(next){
  mode=next;
  const local=mode==='local';
  el('setup').reset();
  el('setup').hidden=local;el('localview').hidden=!local;
  el('local').setAttribute('aria-pressed',String(local));
  el('hosted').setAttribute('aria-pressed',String(!local));
  el('title').textContent=local?'Test this Mac':'Connect to ChatGPT';
  el('subtitle').textContent=local?'Check the full local route with a random test code. No files or editor tabs are shared.':'Use a dedicated tunnel. This test only returns a random code.';
  el('notice').textContent='A session key is forgotten on quit.';
}
function draw(s){
  const hosted=s.mode==='hosted', idle=s.status==='stopped';
  current=s.status;
  el('login').checked=s.login;
  el('loginRow').hidden=s.linux;
  el('probe').hidden=s.preview;
  el('diagnostics').hidden=!s.preview;
  el('transportPanel').dataset.preview=String(s.preview);
  el('alert').hidden=!s.notice;
  el('alert').textContent=s.notice||'';
  el('clear').hidden=!idle||!s.remembered;
  el('start').disabled=idle&&s.remembered;
  for(const id of ['local','hosted'])el(id).disabled=!idle&&id!==s.mode;
  if(s.remembered&&idle&&mode!=='hosted')tab('hosted');
  el('running').hidden=idle;el('idle').hidden=!idle;
  if(idle)return;
  if(s.mode!==mode)tab(s.mode);
  const states={
    starting:['Starting…','Preparing a new isolated session.'],
    connecting:['Checking connection…',s.poll?'Waiting for the local MCP server.':'Waiting for the first successful poll. This may take 30 seconds.'],
    local_ready:['Local test passed','The MCP server returned the expected code. Stop the test to switch to ChatGPT.'],
    awaiting_call:['Waiting for ChatGPT','Add SpotRead in Plugins using Tunnel. Ask @SpotRead to call get_connection_status.'],
    call_received:['Status request received','Compare this code with the reply in ChatGPT. The server cannot identify the caller.'],
    paused:['Paused',s.remembered?'This connection stays paused after restart. Resume to reconnect.':'Transport stopped. Resume to generate a fresh code.'],
    retrying:['Reconnecting…','Attempt '+s.attempt+' of 5. Pause cancels retries.'],
    auth_required:['Check your credentials','Access denied. Stop, then check the tunnel and key permissions.'],
    failed:['Connection stopped','Unable to reach the server. Check your network and configuration, then try again.']
  };
  const [title,detail]=states[s.status];
  el('headline').textContent=title;el('detail').textContent=detail;
  el('code').textContent=s.marker||'—';
  el('transport').textContent=hosted?'OpenAI tunnel':'Local proxy';
  el('request').textContent=hosted?'Status request':'Test code';
  for(const [key,yes] of [['poll','Ready'],['mcp','Initialized'],['called',hosted?'Received':'Matched']]){
    el(key).textContent=s[key]?yes:'—';el(key).className=s[key]?'ok':'';
  }
  el('plugins').hidden=!hosted||!s.poll;
  el('pause').hidden=s.status==='auth_required';
  el('pause').textContent=s.status==='paused'?'Resume':s.status==='failed'?'Try again':'Pause';
}
for(const id of ['local','hosted'])el(id).onclick=async()=>{
  if(id===mode)return;
  if(current!=='stopped')return;
  tab(id);
};
el('start').onclick=()=>window.spot.local();
el('setup').onsubmit=async e=>{
  e.preventDefault();
  const result=window.spot.hosted(el('tid').value.trim(),el('key').value.trim(),el('remember').checked);
  el('key').value='';
  if(await result)el('setup').reset();

};
el('remember').onchange=()=>{
  el('notice').textContent=el('remember').checked?'Keychain protects the saved key. Stop and forget removes it.':'A session key is forgotten on quit.';
};
el('login').onchange=()=>window.spot.login(el('login').checked);
el('clear').onclick=()=>window.spot.stop();
el('pause').onclick=()=>['paused','failed'].includes(current)?window.spot.resume():window.spot.pause();
el('stop').onclick=()=>window.spot.stop();
for(const link of document.querySelectorAll('[data-link]'))link.onclick=()=>window.spot.link(link.dataset.link);
tab('local');window.spot.onState(draw);window.spot.state().then(draw);

document.addEventListener('visibilitychange',()=>{
  if(!document.hidden)window.spot.state().then(draw);
});

el('selftest').onclick=async()=>{
  el('selftest').disabled=true;
  el('testResult').textContent='Checking…';
  try{
    el('testResult').textContent=await window.spot.selftest()?'Passed · Private, shared and paused states verified.':'Failed · Check local permissions and retry.';
  }finally{el('selftest').disabled=false;}
};
el('connectors').onclick=()=>window.spot.connectors();

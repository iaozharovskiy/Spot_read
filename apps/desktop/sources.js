'use strict';
(()=>{
  const byId=id=>document.getElementById(id);
  const names={vscode:'VS Code',claude:'Claude Desktop',local:'Other local MCP'};
  let view=null;
  const make=(tag,label)=>{const n=document.createElement(tag);n.textContent=label;return n;};
  function hideCode(){byId('paircode').value='';byId('pairbox').hidden=true;}
  let clear;
  async function control(action,role,value){
    const response=await window.spot.context(action,role,value);
    if(!response?.ok){
      byId('sourceError').textContent=response?.error||'Could not apply this change. Check pairing or Keychain.';
      render();
    }else{
      byId('sourceError').textContent='';
      if(response.code){
        byId('pairbox').hidden=false;
        byId('paircode').value=response.code;
        byId('pairhelp').textContent=role==='vscode'?'Install the VSIX in VS Code. Run “SpotRead: Pair with Desktop” and paste this private code.':
          role==='claude'?'Install the MCPB in Claude Desktop and paste this private code into its pairing setting.':'Pass this code as SPOTREAD_PAIRING to the local stdio client. Keep it private.';
        clearTimeout(clear);clear=setTimeout(hideCode,90000);byId('pairbox').scrollIntoView({block:'nearest'});
      }
    }
  }
  function button(label,fn){
    const b=make('button',label);b.onclick=fn;return b;
  }
  function render(){
    if(!view)return;
    byId('restoreError').hidden=!view.restoreError;
    byId('accessState').textContent=view.paused?'Paused':view.clients.some(c=>c.allowed)?'Sharing with '+view.clients.filter(c=>c.allowed).length:'Private';
    const root=byId('sources');
    const filter=byId('search').value.toLowerCase();
    const pairs=byId('pairs');
    pairs.replaceChildren();
    byId('total').textContent=view.selected+' selected';
    byId('pauseAll').textContent=view.paused?'Resume access':'Pause all';
    for(const role of Object.keys(names)){
      const row=make('div','');row.className='pairrow';
      const client=view.clients.find(x=>x.role===role);
      const connected=role==='vscode'?view.instances.length>0:client?.connected;
      const paired=view.paired.includes(role);
      const name=make('div','');
      name.append(make('strong',names[role]),make('em',connected?(role==='vscode'?'Adapter online':client.allowed?'Selection shared':'Access off'):paired?'Waiting for peer':'Not paired'));
      row.append(name);
      if(client?.connected){
        const grant=button(client.allowed?'Revoke':'Share selection',()=>control('grant',role,!client.allowed));
        grant.disabled=view.paused||(!client.allowed&&!view.selected);
        row.append(grant);
      }
      row.append(button(paired?'Forget':'Pair',()=>{hideCode();control(paired?'forget':'pair',role,byId('persist').checked);}));
      pairs.append(row);
    }
    const collapsed=new Set([...root.children].filter(x=>!x.open).map(x=>x.dataset.id));
    const top=root.scrollTop;
    root.replaceChildren();
    for(const instance of view.instances){
      const group=make('details','');group.dataset.id=instance.id;group.open=!collapsed.has(instance.id)||!!filter;
      group.append(make('summary','VS Code / '+instance.name+' · '+instance.id.slice(0,5)));
      let count=0;
      for(const meta of instance.sources){
        if(!meta.name.toLowerCase().includes(filter))continue;
        count++;
        const row=make('label','');row.className='choice source';
        const check=make('input','');check.type='checkbox';check.checked=meta.selected;
        check.disabled=view.paused;
        check.onchange=()=>control('select',meta.id,check.checked);
        row.append(check,make('span',meta.name));
        if(meta.dirty)row.append(make('em','Unsaved'));
        group.append(row);
      }
      if(count)root.append(group);
    }
    root.scrollTop=top;
    if(!root.childElementCount)root.append(make('p',filter?'No matching tabs.':view.instances.length?'Open a text tab in a trusted workspace.':'Pair VS Code below to see open tabs.'));
    byId('revoke').disabled=!view.selected;
  }
  window.spot.onSources(next=>{view=next;render();});
  const refresh=async()=>{view=await window.spot.sources();render();};
  byId('refresh').onclick=refresh;
  byId('search').oninput=render;
  byId('paircode').onclick=e=>e.target.select();
  byId('hide').onclick=hideCode;
  byId('pauseAll').onclick=()=>control('pauseAll','',!view.paused);
  byId('revoke').onclick=()=>control('revoke','',true);
  byId('contextNav').onclick=()=>{
    window.scrollTo(0,0);
    const active=byId('contextPanel').hidden;
    byId('contextPanel').hidden=!active;
    byId('transportPanel').hidden=active;
    byId('contextNav').textContent=active?'Settings':'Back to tabs';
    byId('scope').textContent=active?'Read only · Selected tabs':byId('transportPanel').dataset.preview==='true'?'SpotRead Preview · Local access':'Status test only · No document access';
    if(active)refresh();else hideCode();
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden)hideCode();});
  refresh();
})();

'use strict';
(()=>{
  const byId=id=>document.getElementById(id);
  const legacyNames={vscode:'VS Code',claude:'Claude Desktop',local:'Other local MCP'};
  const managedClients=[
    {role:'gemini',title:'Gemini',subtitle:'Gemini CLI + Gemini Web'},
    {role:'perplexity',title:'Perplexity',subtitle:'Perplexity Desktop + Perplexity Web'}
  ];
  let view=null,clearPairTimer,clearExportTimer,toastTimer,lastCliCommand='';
  const configBanners=new Map(); // role -> { code, message, manualSnippet, cliCommand }

  const make=(tag,label)=>{const n=document.createElement(tag);if(label!==undefined)n.textContent=label;return n;};
  function button(label,fn,cls=''){
    const b=make('button',label);if(cls)b.className=cls;b.onclick=fn;return b;
  }

  function showToast(message){
    const el=byId('toast');
    el.textContent=message;
    el.hidden=false;
    clearTimeout(toastTimer);
    toastTimer=setTimeout(()=>{el.hidden=true;},6500);
  }

  function hideCode(){byId('paircode').value='';byId('pairbox').hidden=true;}
  function hideExport(){
    byId('exportContent').value='';
    lastCliCommand='';
    byId('copyCliExport').hidden=true;
    byId('exportbox').hidden=true;
  }
  function showExport(title,snippet,cliCommand=''){
    byId('exportTitle').textContent=title;
    byId('exportContent').value=snippet;
    lastCliCommand=cliCommand||'';
    byId('copyCliExport').hidden=!lastCliCommand;
    byId('exportbox').hidden=false;
    clearTimeout(clearExportTimer);
    clearExportTimer=setTimeout(hideExport,90000);
    byId('exportbox').scrollIntoView({block:'nearest'});
  }

  function formatKB(bytes){
    if(!bytes)return '0 KB';
    const kb=bytes/1024;
    return (kb>=10?kb.toFixed(1):kb.toFixed(1))+' KB';
  }
  function formatTokens(bytes){
    const tokens=Math.round((bytes||0)/4);
    if(tokens>=1000)return (tokens/1000).toFixed(1)+'k tokens';
    return tokens+' tokens';
  }
  function formatAgo(iso){
    if(!iso)return '';
    const diff=Math.max(0,Math.floor((Date.now()-Date.parse(iso))/1000));
    if(diff<10)return 'just now';
    if(diff<60)return diff+'s ago';
    const mins=Math.floor(diff/60);
    if(mins<60)return mins+' min ago';
    const hrs=Math.floor(mins/60);
    if(hrs<24)return hrs+'h ago';
    return Math.floor(hrs/24)+'d ago';
  }

  function telemetryLine(client){
    if(!client)return 'Never connected';
    if(client.lastReadAt){
      const files=client.lastReadFilesCount||0;
      const label=files===1?'1 file':`${files} files`;
      return `Last read: ${label} (${formatKB(client.lastReadBytes)}) · ${formatAgo(client.lastReadAt)}`;
    }
    if(client.lastSeenAt)return `Connected · last active ${formatAgo(client.lastSeenAt)}`;
    return 'Never connected';
  }

  function cardStatus(role,client,detected,web){
    const tunnel=web?.tunnel;
    const webActive=web?.enabled&&web?.activeSessions?.includes(role);
    if(view.paused)return {label:'Paused',dot:'warn'};
    if(client?.reading)return {label:'Reading…',dot:'reading'};
    if(web?.enabled&&tunnel?.status==='reconnecting')return {label:'Tunnel disconnected (Reconnecting...)',dot:'warn'};
    if(detected?.status==='invalid_json')return {label:'Error',dot:'danger'};
    if(client?.lastError&&client.lastError.code==='SOURCE_READ_TIMEOUT')return {label:'Error',dot:'danger'};
    if(client?.connected||webActive){
      return {label:client?.allowed?'Ready / Connected':'Connected (Blocked)',dot:client?.allowed?'ok':'warn'};
    }
    if(detected?.configured||view.paired.includes(role))return {label:'Ready',dot:'ok'};
    if(detected?.status==='not_installed')return {label:'Not configured',dot:''};
    return {label:'Not configured',dot:''};
  }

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
        clearTimeout(clearPairTimer);clearPairTimer=setTimeout(hideCode,90000);byId('pairbox').scrollIntoView({block:'nearest'});
      }
    }
  }

  async function runAutoConfigure(role,forceCreate=false){
    byId('sourceError').textContent='';
    const res=await window.spot.autoconfig({op:'configure',client:role,persist:byId('persist').checked,forceCreate});
    if(res?.ok){
      configBanners.delete(role);
      showToast(res.message||'Configuration updated.');
    }else if(res?.code==='INVALID_JSON'||res?.code==='CLIENT_NOT_FOUND'){
      configBanners.set(role,res);
      showToast(res.code==='INVALID_JSON'?'Config JSON is invalid — backup saved (.bak).':'Client not detected on disk.');
    }else{
      byId('sourceError').textContent=res?.error||res?.message||'Auto-configuration failed.';
    }
    await refresh();
  }

  async function runExport(role){
    byId('sourceError').textContent='';
    const res=await window.spot.autoconfig({op:'export',client:role,persist:byId('persist').checked});
    if(!res?.ok){
      byId('sourceError').textContent=res?.error||'Could not generate configuration snippet.';
      return;
    }
    showExport(`Manual MCP config for ${role==='gemini'?'Gemini CLI':'Perplexity Desktop'} (keep pairing token private):`,res.json,res.cliCommand);
  }

  async function copyWebEndpoint(role){
    const res=await window.spot.webAccess({op:'endpoint',role});
    if(!res?.ok){
      byId('sourceError').textContent=res?.error||'Enable Web Access first.';
      return;
    }
    const text=res.endpoint.pathUrl;
    await window.spot.copy(text);
    showExport(
      `${role==='gemini'?'Gemini Web':'Perplexity Web'} Streamable HTTP MCP endpoint (${res.isPublic?'Quick Tunnel HTTPS':'Local loopback'}):`,
      JSON.stringify({url:res.endpoint.url,pathUrl:res.endpoint.pathUrl,headers:{Authorization:'Bearer '+res.endpoint.bearerToken}},null,2)
    );
    showToast(`Copied ${role==='gemini'?'Gemini':'Perplexity'} Web MCP URL to clipboard.`);
  }

  function renderBudget(){
    const limit=view.limitBytes||262144;
    const bytes=view.selectedBytes||0;
    const count=view.selected||0;
    const ratio=bytes/limit;
    const tabLabel=count===1?'1 tab':`${count} tabs`;
    byId('budgetText').textContent=`Selected: ${tabLabel} · ${formatKB(bytes)} / ${Math.round(limit/1024)} KB (~${formatTokens(bytes)})`;
    const bar=byId('budgetBar');
    bar.max=limit;
    bar.value=Math.min(bytes,limit);
    bar.className=ratio>1?'over':ratio>=0.8?'warn':'';
    const note=byId('budgetNote');
    if(ratio>1){
      note.textContent='Over 256 KB limit';
      note.className='budget-over';
    }else if(ratio>=0.8){
      note.textContent='Near 256 KB limit';
      note.className='budget-warn';
    }else if(count>0&&(view.knownSelectedBytes||0)<count){
      note.textContent='Size updates on read';
      note.className='';
    }else{
      note.textContent='';
      note.className='';
    }
    byId('emptySelectionHint').hidden=!(view.instances.length>0&&count===0);
  }

  function renderWebAccess(){
    const web=view.webAccess||{enabled:false,tunnel:{status:'stopped',label:'Off'}};
    const tunnel=web.tunnel||{status:'stopped',label:'Off'};
    byId('webEnabled').checked=!!web.enabled;
    byId('webUseTunnel').checked=tunnel.mode==='cloudflared';
    byId('webActions').hidden=!web.enabled;
    const dot=byId('webDot');
    const txt=byId('webStatusText');
    if(!web.enabled){
      dot.className='dot';txt.textContent='Off';
    }else if(tunnel.status==='connected'){
      dot.className='dot ok';txt.textContent='Connected (HTTPS tunnel)';
    }else if(tunnel.status==='reconnecting'){
      dot.className='dot warn';txt.textContent='Tunnel disconnected (Reconnecting...)';
    }else if(tunnel.status==='connecting'){
      dot.className='dot reading';txt.textContent='Starting tunnel…';
    }else if(tunnel.status==='tunnel_unavailable'){
      dot.className='dot warn';txt.textContent=`Local HTTP (:${web.port})`;
    }else{
      dot.className='dot ok';txt.textContent=`Local HTTP (:${web.port})`;
    }
    const errEl=byId('webError');
    if(tunnel.error){
      errEl.textContent=tunnel.error;
      errEl.hidden=false;
    }else{
      errEl.textContent='';
      errEl.hidden=true;
    }
  }

  function renderManagedCards(){
    const box=byId('clientCards');
    box.replaceChildren();
    for(const item of managedClients){
      const {role,title,subtitle}=item;
      const client=view.clients.find(c=>c.role===role);
      const detected=view.autoconfig?.[role];
      const st=cardStatus(role,client,detected,view.webAccess);
      const card=make('div','');card.className='card';

      const head=make('div','');head.className='card-head';
      const titleBox=make('div','');titleBox.className='card-title';
      titleBox.append(make('strong',title),make('div',subtitle));
      titleBox.lastChild.className='card-sub';
      const pill=make('span','');pill.className='pill';
      const dot=make('span','');dot.className='dot'+(st.dot?' '+st.dot:'');
      pill.append(dot,make('span',st.label));
      head.append(titleBox,pill);
      card.append(head);

      const meta=make('div',telemetryLine(client));
      meta.className='card-meta';
      card.append(meta);

      if(client?.lastError){
        const errLine=make('div',`${client.lastError.code}: ${client.lastError.message}`);
        errLine.className='card-meta err';
        card.append(errLine);
      }else if(detected?.status==='not_installed'){
        const note=make('div',`${detected.label} not found on disk — you can create a default config or copy JSON manually.`);
        note.className='card-meta';
        card.append(note);
      }

      const actions=make('div','');actions.className='card-actions';
      if(detected?.configured){
        actions.append(button(detected.inSync?'Re-sync':'Update config',()=>runAutoConfigure(role,true),'accent'));
      }else if(detected?.status==='not_installed'&&role==='perplexity'){
        actions.append(button('Create default config',()=>runAutoConfigure(role,true)));
      }else{
        actions.append(button('Auto-Configure',()=>runAutoConfigure(role,false),'accent'));
      }
      actions.append(button('Copy JSON',()=>runExport(role)));

      if(client?.connected){
        const toggle=button(client.allowed?'Access: Allowed':'Allow reading',()=>control('grant',role,!client.allowed),client.allowed?'active-grant':'');
        toggle.disabled=view.paused||(!client.allowed&&!view.selected);
        actions.append(toggle);
      }
      if(view.paired.includes(role)){
        actions.append(button('Forget',()=>{hideCode();hideExport();control('forget',role,false);}));
      }
      card.append(actions);

      const bannerData=configBanners.get(role)||(detected?.status==='invalid_json'?{code:'INVALID_JSON',message:detected.error}:null);
      if(bannerData){
        const banner=make('div','');banner.className='banner';
        banner.append(make('p',bannerData.message));
        const row=make('div','');row.className='card-actions';
        row.append(button('Copy JSON for manual merge',async()=>{
          if(bannerData.manualSnippet){
            await window.spot.copy(bannerData.manualSnippet);
            showExport(`Manual JSON snippet for ${title}:`,bannerData.manualSnippet,bannerData.cliCommand||'');
            showToast('Copied JSON snippet to clipboard.');
          }else{
            await runExport(role);
          }
        },'accent'));
        if(bannerData.code==='CLIENT_NOT_FOUND'){
          row.append(button('Create at default path',()=>runAutoConfigure(role,true)));
        }
        banner.append(row);
        card.append(banner);
      }
      box.append(card);
    }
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

    renderBudget();
    renderManagedCards();
    renderWebAccess();

    for(const role of Object.keys(legacyNames)){
      const row=make('div','');row.className='pairrow';
      const client=view.clients.find(x=>x.role===role);
      const connected=role==='vscode'?view.instances.length>0:client?.connected;
      const paired=view.paired.includes(role);
      const name=make('div','');
      name.append(make('strong',legacyNames[role]),make('em',connected?(role==='vscode'?'Adapter online':client.reading?'Reading…':client.allowed?'Selection shared':'Access off'):paired?'Waiting for peer':'Not paired'));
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
        const row=make('label','');row.className='choice source'+(meta.error?' source-error':'');
        const check=make('input','');check.type='checkbox';check.checked=meta.selected;
        check.disabled=view.paused;
        check.onchange=()=>control('select',meta.id,check.checked);
        row.append(check,make('span',meta.name));
        if(meta.error){
          const errTag=make('span','Read timeout');errTag.className='source-err-note';
          row.append(errTag);
        }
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
  byId('hideExport').onclick=hideExport;
  byId('copyExport').onclick=async()=>{
    await window.spot.copy(byId('exportContent').value);
    showToast('Copied JSON configuration to clipboard.');
  };
  byId('copyCliExport').onclick=async()=>{
    if(!lastCliCommand)return;
    await window.spot.copy(lastCliCommand);
    showToast('Copied CLI command to clipboard.');
  };

  async function syncWebToggle(){
    const enabled=byId('webEnabled').checked;
    const useTunnel=byId('webUseTunnel').checked;
    const res=await window.spot.webAccess({op:'toggle',enabled,useTunnel});
    if(!res?.ok){
      byId('sourceError').textContent=res?.error||'Could not update Web Access.';
    }else if(enabled){
      showToast(useTunnel?'Web Access enabled (starting Quick Tunnel if installed).':'Web Access enabled on local 127.0.0.1.');
    }else{
      hideExport();
      showToast('Web Access disabled.');
    }
    await refresh();
  }
  byId('webEnabled').onchange=syncWebToggle;
  byId('webUseTunnel').onchange=()=>{if(byId('webEnabled').checked)syncWebToggle();};
  byId('copyGeminiWeb').onclick=()=>copyWebEndpoint('gemini');
  byId('copyPerplexityWeb').onclick=()=>copyWebEndpoint('perplexity');
  byId('rotateGeminiWeb').onclick=async()=>{
    const r=await window.spot.webAccess({op:'rotate',role:'gemini'});
    showToast(r?.message||'Rotated Gemini Web token.');
    await refresh();
  };
  byId('rotatePerplexityWeb').onclick=async()=>{
    const r=await window.spot.webAccess({op:'rotate',role:'perplexity'});
    showToast(r?.message||'Rotated Perplexity Web token.');
    await refresh();
  };

  byId('pauseAll').onclick=()=>control('pauseAll','',!view.paused);
  byId('revoke').onclick=()=>control('revoke','',true);
  byId('contextNav').onclick=()=>{
    window.scrollTo(0,0);
    const active=byId('contextPanel').hidden;
    byId('contextPanel').hidden=!active;
    byId('transportPanel').hidden=active;
    byId('contextNav').textContent=active?'Settings':'Back to tabs';
    byId('scope').textContent=active?'Read only · Selected tabs':byId('transportPanel').dataset.preview==='true'?'SpotRead Preview · Local access':'Status test only · No document access';
    if(active)refresh();else{hideCode();hideExport();}
  };
  document.addEventListener('visibilitychange',()=>{if(document.hidden){hideCode();hideExport();}});
  refresh();
})();

(function(){
  const VERSION='3906.15';
  const ADMIN_LINK_ID='aeAdminSidebarLink';
  const ADMIN_HREF='/admin';
  const CACHE_KEY='ae-session-me-cache-v1';
  let cachedMe=null;
  let applying=false;
  let scheduled=false;
  let observerStarted=false;

  function qs(s,r=document){return r.querySelector(s)}
  function qsa(s,r=document){return Array.from(r.querySelectorAll(s))}
  function txt(v){return String(v==null?'':v).trim()}
  function norm(v){return txt(v).toLowerCase()}

  function readCached(){
    if(cachedMe) return cachedMe;
    try{ const j=JSON.parse(localStorage.getItem(CACHE_KEY)||'null'); if(j&&j.ok!==false){cachedMe=j; return j;} }catch(e){}
    return null;
  }
  function writeCached(me){
    if(!me) return;
    cachedMe=me;
    try{localStorage.setItem(CACHE_KEY,JSON.stringify(me));}catch(e){}
  }
  async function getMe(force){
    if(!force){ const c=readCached(); if(c) return c; }
    try{
      const r=await fetch('/api/auth/me',{cache:'no-store',credentials:'same-origin'});
      const j=await r.json().catch(()=>({}));
      if(!r.ok||j.ok===false) return readCached();
      writeCached(j);
      return j;
    }catch(e){
      console.warn('AE sidebar session '+VERSION+': falha ao ler /api/auth/me',e);
      return readCached();
    }
  }
  function isAdmin(me){return !!(me&&(me.is_admin===true||norm(me.perfil)==='admin'||norm(me.role)==='admin'))}
  function displayName(me){return txt(me&&(me.nome||me.name||me.display_name||me.login||me.username))||'Usuário'}
  function profileLabel(me){const p=norm(me&&(me.perfil||me.role)); if(p==='admin')return'Administrador'; if(p==='delegado')return'Delegado'; if(p==='usuario'||p==='user')return'Usuário'; return txt(me&&(me.perfil||me.role))||'Usuário'}
  function initials(me){const name=displayName(me).replace(/[^\p{L}\p{N}\s._-]/gu,' ').trim(); const parts=name.split(/[\s._-]+/).filter(Boolean); if(parts.length>=2)return(parts[0][0]+parts[1][0]).toUpperCase(); if(parts.length===1)return parts[0].slice(0,2).toUpperCase(); return'U'}
  function buildLink(active){const a=document.createElement('a'); a.id=ADMIN_LINK_ID; a.href=ADMIN_HREF; a.setAttribute('data-ae-admin-sidebar','1'); a.className=active?'active':''; a.innerHTML='<span class="ico">⚙</span><span><b>Administração</b><small>usuários e permissões</small></span>'; return a;}
  function findSidebar(){return qs('.ae-sidebar')||qs('aside')||qs('[class*="sidebar"]')}
  function findSystemNav(){return qs('.ae-nav-system')||qsa('.ae-nav').find(n=>/Configurações|Configuracoes|Sistema/i.test(n.textContent||''))||qsa('nav').find(n=>/Configurações|Configuracoes|Sistema/i.test(n.textContent||''))}
  function ensureAdminLink(me){
    const links=qsa('#'+ADMIN_LINK_ID);
    if(!isAdmin(me)){links.forEach(x=>x.remove()); return false;}
    const active=location.pathname.replace(/\/+$/,'')==='/admin';
    if(links.length>1) links.slice(1).forEach(x=>x.remove());
    let link=qs('#'+ADMIN_LINK_ID); if(!link) link=buildLink(active);
    link.style.display=''; link.classList.toggle('active',active);
    const nav=findSystemNav();
    if(nav){
      const settings=qs('#settingsNavBtn',nav)||qsa('a',nav).find(a=>/Configurações|Configuracoes/i.test(a.textContent||''));
      if(link.parentElement!==nav){ if(settings) nav.insertBefore(link,settings); else nav.appendChild(link); }
      else if(settings&&settings.previousElementSibling!==link){ nav.insertBefore(link,settings); }
      return true;
    }
    const sidebar=findSidebar();
    if(sidebar){
      let nav2=qs('[data-ae-admin-nav="1"]',sidebar);
      if(!nav2){nav2=document.createElement('nav'); nav2.className='ae-nav ae-nav-system'; nav2.setAttribute('data-ae-admin-nav','1');}
      if(!link.parentElement) nav2.appendChild(link);
      if(!nav2.parentElement){ const user=qs('.ae-user',sidebar)||qs('[class*="user"]',sidebar); if(user) sidebar.insertBefore(nav2,user); else sidebar.appendChild(nav2); }
      return true;
    }
    return false;
  }
  function findUserCard(){
    const sidebar=findSidebar();
    if(!sidebar) return null;
    return qs('.ae-user',sidebar)||qsa('[class*="user"], [class*="profile"], [class*="account"]',sidebar).find(el=>/Jackeline|Gabriel|Gerente de Projetos|Administrador|Usuário|Usuario|Delegado/i.test(el.textContent||''));
  }
  function updateUserCard(me){
    if(!me) return;
    const box=findUserCard(); if(!box) return;
    const avatar=qs('.ae-avatar',box)||qs('[class*="avatar"]',box); if(avatar) avatar.textContent=initials(me);
    const strong=qs('strong',box)||qs('b',box); if(strong) strong.textContent=displayName(me);
    const spans=qsa('span, small, p, em',box).filter(el=>{ if(el===avatar||el===strong)return false; const cls=String(el.className||''); return !/avatar|menu|ico|icon/i.test(cls)&&!/⋯|\.\.\./.test(el.textContent||''); });
    const sub=spans[0]; if(sub) sub.textContent=profileLabel(me);
    box.setAttribute('data-ae-session-login',txt(me.login||me.username));
    box.setAttribute('data-ae-session-profile',txt(me.perfil||me.role));
  }
  function applyNow(){
    if(applying) return;
    applying=true;
    try{const me=readCached(); if(!me)return; updateUserCard(me); ensureAdminLink(me);}finally{applying=false;}
  }
  function scheduleApply(){ if(scheduled)return; scheduled=true; requestAnimationFrame(()=>{scheduled=false; applyNow();}); }
  function startLightObserver(){
    if(observerStarted) return; const sidebar=findSidebar(); if(!sidebar) return;
    observerStarted=true;
    try{ new MutationObserver(scheduleApply).observe(sidebar,{childList:true,subtree:true}); }catch(e){}
  }
  async function boot(){
    const cached=readCached(); if(cached) applyNow();
    const me=await getMe(true); if(me) applyNow();
    startLightObserver();
    [100,350,900,1800,3500].forEach(ms=>setTimeout(()=>{applyNow(); startLightObserver();},ms));
    window.addEventListener('focus',()=>{applyNow();},{passive:true});
    document.addEventListener('visibilitychange',()=>{if(!document.hidden)applyNow();},{passive:true});
  }
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot); else boot();
})();

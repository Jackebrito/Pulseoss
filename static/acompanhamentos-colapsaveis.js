(function(){
  'use strict';

  const BUILD='4191-alinhamento-cabecalhos';
  window.AE_COLLAPSIBLE_MODULES_BUILD=BUILD;

  const CONFIGS=[
    {key:'saude', root:'#healthSection .project-health-panel', head:'.project-health-head', title:'.project-health-title', body:'.project-health-body', decor:'.project-health-title .icon'},
    {key:'entregas', root:'#milestonesSection .ae-ms-panel', head:'.ae-ms-head', title:'.ae-ms-title', body:'.ae-ms-body', native:'[data-ms-collapse]'},
    {key:'riscos', root:'#risksSection .pmo-panel', head:'.pmo-head', title:'.pmo-head > div:first-child', body:'.pmo-body'},
    {key:'decisoes', root:'#decisionsSection .pmo-panel', head:'.pmo-head', title:'.pmo-head > div:first-child', body:'.pmo-body'},
    {key:'dependencias', root:'#dependenciesSection .pmo-panel', head:'.pmo-head', title:'.pmo-head > div:first-child', body:'.pmo-body'},
    {key:'focais', root:'#focalPointsSection .focais-v2-panel', head:'.acomp-focus-headline', title:'.acomp-focus-title', native:'#toggleFocaisV2Btn', nativeTitle:true, nativeAlt:'#toggleFocaisV2BtnAlt', siblingBody:'.panel-body'},
    {key:'pendencias', root:'#pendingSection .pend-plugin-panel', head:'.pend-plugin-head', title:'.pend-plugin-title-btn', native:'.pend-plugin-title-btn[data-pend-toggle]', nativeTitle:true, nativeAlt:'.pend-plugin-counters [data-pend-toggle]', siblingBody:'.panel-body'},
    {key:'historico', root:'.acomp-history-panel-v3', head:'.acomp-history-titlebar-v3', title:'.acomp-history-titlebar-v3 > div:first-child', siblingBody:'.panel-body'}
  ];

  let scheduled=false;
  const stateByProject=new Map();

  function currentProjectId(){
    return String(window.__ACOMP_SELECTED_ID || window.AE_CURRENT_ACOMPANHAMENTO?.id || window.AE_CURRENT_ACOMPANHAMENTO?.atividade_id || '0');
  }
  function storageKey(id){return 'ae-acomp-collapsed:'+id;}
  function readState(){
    const id=currentProjectId();
    if(stateByProject.has(id))return stateByProject.get(id);
    let set=new Set();
    try{const v=JSON.parse(sessionStorage.getItem(storageKey(id))||'[]'); set=new Set(Array.isArray(v)?v:[]);}catch(_){ }
    stateByProject.set(id,set);
    return set;
  }
  function writeState(set){
    const id=currentProjectId();
    stateByProject.set(id,set);
    try{sessionStorage.setItem(storageKey(id),JSON.stringify(Array.from(set)));}catch(_){ }
  }
  function injectStyles(){
    if(document.getElementById('aeCollapsibleModulesStyles'))return;
    const css=`
      .ae-module-panel{transition:border-color .16s ease,background .16s ease,box-shadow .16s ease}
      .ae-module-head{position:relative;display:flex!important;align-items:center!important;justify-content:flex-start!important;gap:12px!important;width:100%!important;text-align:left!important}
      .ae-module-toggle{width:32px!important;height:32px!important;min-width:32px!important;flex:0 0 32px!important;border-radius:9px!important;border:1px solid #35659e!important;background:#15345c!important;color:#a8d4ff!important;font-weight:900!important;font-size:14px!important;line-height:1!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;padding:0!important;cursor:pointer!important;box-shadow:none!important}
      .ae-module-toggle:hover{background:#1b426f!important;border-color:#4680bd!important;color:#d5ebff!important}
      .ae-module-toggle-icon{width:32px!important;height:32px!important;min-width:32px!important;flex:0 0 32px!important;border-radius:9px!important;border:1px solid #35659e!important;background:#15345c!important;color:#a8d4ff!important;font-weight:900!important;font-size:14px!important;line-height:1!important;display:inline-flex!important;align-items:center!important;justify-content:center!important;padding:0!important}
      .ae-module-titlebox{min-width:0;flex:1 1 auto!important;order:2!important;text-align:left!important;margin-left:0!important;margin-right:0!important}
      .ae-module-titlebox h2{margin-left:0!important;margin-right:0!important;text-align:left!important}
      .ae-module-head>.ae-module-toggle{order:1!important}
      .ae-module-head>.ae-module-head-extra{order:3!important;margin-left:auto!important}
      .ae-module-titlebox.acomp-focus-title,.ae-module-titlebox.pend-plugin-title-btn{width:auto!important;justify-content:flex-start!important}
      .ae-module-collapsed .ae-module-content{display:none!important}
      .ae-module-collapsed .ae-module-head-extra{display:none!important}
      .ae-module-collapsed .ae-module-titlebox p,
      .ae-module-collapsed .ae-module-titlebox .acomp-detail-help{display:none!important}
      .ae-module-collapsed .ae-module-title-decor{display:none!important}
      .ae-module-collapsed .ae-module-head{border-bottom:0!important;margin-bottom:0!important}
      .ae-module-collapsed .panel-body{padding-bottom:16px}
      .ae-module-collapsed .acomp-focus-headline{margin-bottom:0!important}
      .ae-module-native-alt{display:none!important}
      .ae-module-collapsed .ae-ms-head{padding-top:13px!important;padding-bottom:13px!important}
      .ae-module-collapsed .project-health-head,
      .ae-module-collapsed .pmo-head{padding-top:13px!important;padding-bottom:13px!important}
      .ae-module-collapsed .acomp-focus-headline,
      .ae-module-collapsed .pend-plugin-head,
      .ae-module-collapsed .acomp-history-titlebar-v3{min-height:34px!important}
      .ae-module-collapsed h2{margin-top:0!important;margin-bottom:0!important}
      .ae-module-collapsed .acomp-focus-title,
      .ae-module-collapsed .pend-plugin-title-btn{align-items:center!important}
      .ae-module-collapsed .acomp-focus-title span:last-child,
      .ae-module-collapsed .pend-plugin-title-btn span:last-child{display:flex!important;align-items:center!important}
      .ae-module-collapsed .acomp-focus-title h2,
      .ae-module-collapsed .pend-plugin-title-btn h2{margin:0!important}
      body.light-mode .ae-module-toggle,body.light-mode .ae-module-toggle-icon{background:#eef6ff!important;border-color:#a9c9ea!important;color:#225f9f!important}
      body.light-mode .ae-module-toggle:hover{background:#e0f0ff!important;border-color:#82b5e5!important;color:#144f8a!important}
    `;
    document.head.insertAdjacentHTML('beforeend','<style id="aeCollapsibleModulesStyles">'+css+'</style>');
  }

  function findConfigForRoot(root){return CONFIGS.find(c=>root.matches(c.root));}

  function nativeCollapsed(root,config,toggle){
    if(!config?.nativeTitle)return null;
    if(toggle?.getAttribute('aria-expanded')==='false')return true;
    if(root.classList.contains('is-collapsed'))return true;
    if(root.querySelector('.acomp-focus-collapsed-note'))return true;
    return false;
  }
  function applyState(root,key,config,toggle){
    const nativeState=nativeCollapsed(root,config,toggle);
    const collapsed=nativeState===null?readState().has(key):nativeState;
    root.classList.toggle('ae-module-collapsed',collapsed);
    root.querySelectorAll('[data-ae-module-toggle]').forEach(btn=>{
      btn.setAttribute('aria-expanded',collapsed?'false':'true');
      btn.title=collapsed?'Expandir módulo':'Recolher módulo';
      const icon=btn.querySelector('.acomp-focus-toggle-icon');
      if(icon)icon.textContent=collapsed?'⌄':'⌃';
      else if(btn.matches('[data-ms-collapse],.ae-module-toggle'))btn.textContent=collapsed?'⌄':'⌃';
    });
  }

  function makeInjectedButton(key){
    const b=document.createElement('button');
    b.type='button';
    b.className='ae-module-toggle';
    b.dataset.aeModuleToggle=key;
    b.setAttribute('aria-label','Recolher ou expandir módulo');
    b.textContent='⌃';
    return b;
  }

  function enhance(config){
    const root=document.querySelector(config.root);
    if(!root)return;
    const head=root.querySelector(config.head);
    const title=root.querySelector(config.title);
    if(!head||!title)return;

    root.classList.add('ae-module-panel');
    root.dataset.aeModuleKey=config.key;
    head.classList.add('ae-module-head');
    title.classList.add('ae-module-titlebox');

    let toggle=config.native?root.querySelector(config.native):null;
    if(toggle){
      toggle.dataset.aeModuleToggle=config.key;
      if(config.nativeTitle){
        const icon=toggle.querySelector('.acomp-focus-toggle-icon');
        if(icon)icon.classList.add('ae-module-toggle-icon');
      }else{
        toggle.classList.add('ae-module-toggle');
      }
    }else{
      toggle=head.querySelector(':scope > .ae-module-toggle[data-ae-module-toggle="'+config.key+'"]');
      if(!toggle){
        toggle=makeInjectedButton(config.key);
        head.insertBefore(toggle,head.firstChild);
      }
    }

    if(config.nativeAlt){
      root.querySelectorAll(config.nativeAlt).forEach(el=>el.classList.add('ae-module-native-alt'));
    }
    if(config.decor){root.querySelectorAll(config.decor).forEach(el=>el.classList.add('ae-module-title-decor'));}

    Array.from(head.children).forEach(ch=>{
      if(ch===title||ch===toggle)return;
      ch.classList.add('ae-module-head-extra');
    });

    root.querySelectorAll('.ae-module-content').forEach(el=>el.classList.remove('ae-module-content'));
    if(config.body){
      const body=root.querySelector(config.body);
      if(body)body.classList.add('ae-module-content');
    }else if(config.siblingBody){
      const wrapper=root.querySelector(config.siblingBody);
      if(wrapper){Array.from(wrapper.children).forEach(ch=>{if(ch!==head)ch.classList.add('ae-module-content');});}
    }

    applyState(root,config.key,config,toggle);
  }

  function enhanceAll(){
    scheduled=false;
    injectStyles();
    CONFIGS.forEach(enhance);
  }
  function scheduleEnhance(){
    if(scheduled)return;
    scheduled=true;
    requestAnimationFrame(enhanceAll);
  }
  function toggle(key){
    const state=readState();
    if(state.has(key))state.delete(key);else state.add(key);
    writeState(state);
    document.querySelectorAll('[data-ae-module-key="'+CSS.escape(key)+'"]').forEach(root=>{const config=findConfigForRoot(root); const toggleEl=config?.native?root.querySelector(config.native):root.querySelector('[data-ae-module-toggle]'); applyState(root,key,config,toggleEl);});
  }

  document.addEventListener('click',function(ev){
    const btn=ev.target.closest('[data-ae-module-toggle]');
    if(!btn)return;
    const root=btn.closest('[data-ae-module-key]');
    if(!root)return;
    const config=findConfigForRoot(root);
    // Pontos Focais e Pendências já possuem controlador próprio.
    // Neles deixamos o clique seguir normalmente e usamos o estado nativo
    // apenas para padronizar o visual do cabeçalho recolhido.
    if(config?.nativeTitle)return;
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation();
    toggle(root.dataset.aeModuleKey);
  },true);

  const observer=new MutationObserver(scheduleEnhance);
  function boot(){
    enhanceAll();
    observer.observe(document.body,{childList:true,subtree:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot,{once:true}); else boot();
})();

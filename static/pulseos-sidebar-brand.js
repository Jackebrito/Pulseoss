(function(){
  'use strict';
  const VERSION='pulseos-brand-global-prod-20261007';

  function brandMarkup(extraClass=''){
    return `<div class="pulseos-brand ${extraClass}" data-pulseos-brand="${VERSION}">
      <div class="pulseos-brand-main">
        <div class="pulseos-mark" aria-hidden="true">
          <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true">
            <path class="pulseos-mark-track" d="M7 26h8l4-9 7 18 5-12h10"></path>
            <circle class="pulseos-mark-node node-a" cx="8" cy="26" r="2.25"></circle>
            <circle class="pulseos-mark-node node-b" cx="41" cy="23" r="2.25"></circle>
          </svg>
        </div>
        <div class="pulseos-brand-copy">
          <div class="pulseos-wordmark">Pulse<span>OS</span></div>
          <small>Projetos • Agenda • Indicadores</small>
        </div>
      </div>
      <div class="pulseos-brand-meta"><span class="pulseos-live-dot"></span><span>Project Operating System</span></div>
    </div>`;
  }

  function compactBrandMarkup(){
    return `<div class="pulseos-compact-brand" data-pulseos-brand="${VERSION}" title="PulseOS" aria-label="PulseOS">
      <div class="pulseos-mark" aria-hidden="true">
        <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true">
          <path class="pulseos-mark-track" d="M7 26h8l4-9 7 18 5-12h10"></path>
          <circle class="pulseos-mark-node node-a" cx="8" cy="26" r="2.25"></circle>
          <circle class="pulseos-mark-node node-b" cx="41" cy="23" r="2.25"></circle>
        </svg>
      </div>
      <span>PulseOS</span>
    </div>`;
  }

  function normalizeStandardSidebar(sidebar){
    if(!sidebar) return false;
    sidebar.classList.add('pulseos-sidebar');
    const current=sidebar.querySelector('.pulseos-brand, .ae-brand');
    if(current && current.getAttribute('data-pulseos-brand')===VERSION) return true;
    if(current){ current.outerHTML=brandMarkup(); }
    else { sidebar.insertAdjacentHTML('afterbegin',brandMarkup()); }
    return true;
  }

  function normalizeAdminSidebar(sidebar){
    if(!sidebar) return false;
    sidebar.classList.add('pulseos-admin-sidebar');
    const current=sidebar.querySelector('.brand, .pulseos-brand');
    if(current && current.getAttribute('data-pulseos-brand')===VERSION) return true;
    if(current){ current.outerHTML=brandMarkup('pulseos-admin-brand'); }
    else { sidebar.insertAdjacentHTML('afterbegin',brandMarkup('pulseos-admin-brand')); }
    return true;
  }

  function normalizeCompactRail(rail){
    if(!rail) return false;
    const current=rail.querySelector('.rail-logo, .pulseos-compact-brand');
    if(current && current.getAttribute('data-pulseos-brand')===VERSION) return true;
    if(current){ current.outerHTML=compactBrandMarkup(); }
    else { rail.insertAdjacentHTML('afterbegin',compactBrandMarkup()); }
    return true;
  }

  function apply(){
    document.querySelectorAll('.ae-sidebar').forEach(normalizeStandardSidebar);
    document.querySelectorAll('body.pulseos-admin aside.side').forEach(normalizeAdminSidebar);
    document.querySelectorAll('body.clean-pautas-page .left-rail').forEach(normalizeCompactRail);
  }

  let scheduled=false;
  function schedule(){
    if(scheduled) return;
    scheduled=true;
    requestAnimationFrame(()=>{ scheduled=false; apply(); });
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',apply,{once:true});
  else apply();

  const observer=new MutationObserver(schedule);
  observer.observe(document.documentElement,{childList:true,subtree:true});
  window.PulseOSSidebarBrand={version:VERSION,apply};
})();

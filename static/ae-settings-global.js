(function(){
  'use strict';
  var BUILD='3926-settings-preserva-pendencias';
  try{ window.AE_SETTINGS_BUILD_VERSION=BUILD; console.info('[AE] settings build '+BUILD+' carregado'); }catch(e){}
  function themeValue(){
    try{return localStorage.getItem('ae-theme')||localStorage.getItem('agenda-theme')||'dark'}catch(e){return 'dark'}
  }
  function applyTheme(){
    var light=themeValue()==='light';
    try{document.documentElement.classList.toggle('light-mode',light)}catch(e){}
    if(document.body){document.body.classList.toggle('light-mode',light)}
    var meta=document.querySelector('meta[name="theme-color"]');
    if(meta) meta.setAttribute('content', light ? '#f4f7fb' : '#04111f');
  }
  function logout(e){
    if(e){e.preventDefault(); e.stopPropagation();}
    try{localStorage.removeItem('ae-session');localStorage.removeItem('agenda-session');localStorage.removeItem('sessionMe')}catch(err){}
    window.location.href='/logout';
  }
  function ensureStyle(){
    if(document.getElementById('aeSettingsGlobalStyle')) return;
    var css = `
html.light-mode, body.light-mode{background:#f4f7fb!important;color:#172033!important;color-scheme:light;}
body.light-mode .ae-main, body.light-mode .acomp-main, body.light-mode main{background:linear-gradient(135deg,#f6f9ff,#eef4fb 55%,#f8fbff)!important;color:#172033!important;}
body.light-mode .ae-sidebar{background:linear-gradient(180deg,rgba(255,255,255,.98),rgba(244,248,253,.98))!important;border-color:rgba(15,23,42,.09)!important;box-shadow:0 20px 48px rgba(15,23,42,.10),inset 0 1px 0 rgba(255,255,255,.9)!important;}
body.light-mode .ae-brand-mark,body.light-mode .ae-user,body.light-mode .panel,body.light-mode .kpi,body.light-mode .mini-panel,body.light-mode .item-card,body.light-mode .side-card,body.light-mode .chart-card,body.light-mode .metrics-card,body.light-mode .metrics-balance-panel,body.light-mode .metrics-insight-panel,body.light-mode .calendar-board,body.light-mode .calendar-day-panel,body.light-mode .acomp-card,body.light-mode .acomp-detail-mini,body.light-mode .acomp-focus-panel,body.light-mode .acomp-pending-panel,body.light-mode .acomp-history-entry,body.light-mode .acomp-update-box,body.light-mode .acomp-updated-box,body.light-mode .acomp-responsible-box,body.light-mode .acomp-focus-form,body.light-mode .acomp-focus-row,body.light-mode .acomp-focus-counter,body.light-mode .acomp-pending-form,body.light-mode .acomp-pending-row,body.light-mode .acomp-pending-counter{background:#fff!important;border-color:rgba(15,23,42,.10)!important;box-shadow:0 16px 38px rgba(15,23,42,.07)!important;color:#172033!important;}
body.light-mode h1,body.light-mode h2,body.light-mode h3,body.light-mode h4,body.light-mode strong,body.light-mode .ae-title h1,body.light-mode .item-title,body.light-mode .acomp-title,body.light-mode .acomp-card h3,body.light-mode .acomp-detail-mini h3{color:#0f172a!important;}
body.light-mode p,body.light-mode small,body.light-mode span,body.light-mode .ae-title p,body.light-mode .panel-subtitle,body.light-mode .acomp-detail-help,body.light-mode .acomp-section-label,body.light-mode .acomp-history-entry-top{color:#5e6d82!important;}
body.light-mode input,body.light-mode textarea,body.light-mode select,body.light-mode .ae-search,body.light-mode .ae-input,body.light-mode .form-grid input,body.light-mode .form-grid select,body.light-mode .form-grid textarea,body.light-mode .acomp-detail-editor,body.light-mode .acomp-focus-form input,body.light-mode .acomp-pending-form input,body.light-mode .acomp-pending-form select,body.light-mode .acomp-pending-form textarea{background:#fff!important;color:#0f172a!important;border-color:rgba(15,23,42,.14)!important;}
body.light-mode input::placeholder,body.light-mode textarea::placeholder{color:#75859a!important;}
body.light-mode .btn:not(.primary):not(.danger):not(.warning),body.light-mode .mini-action:not(.primary):not(.danger),body.light-mode .filter-btn{background:#fff!important;color:#1e293b!important;border-color:rgba(15,23,42,.12)!important;box-shadow:0 8px 22px rgba(15,23,42,.06)!important;}
body.light-mode .btn.primary,body.light-mode .filter-btn.active{background:linear-gradient(135deg,#1d4ed8,#2563eb,#38bdf8)!important;color:#fff!important;}
body.light-mode .btn.danger,body.light-mode .mini-action.danger{background:#fff1f2!important;color:#b91c1c!important;border-color:#fecdd3!important;}
body.light-mode .btn.warning{background:#fffbeb!important;color:#92400e!important;border-color:#fde68a!important;}
body.light-mode .settings-panel,body.light-mode .acomp-settings-panel{background:#fff!important;color:#172033!important;border-color:rgba(15,23,42,.10)!important;box-shadow:-24px 0 50px rgba(15,23,42,.16)!important;}
body.light-mode .settings-drawer,body.light-mode .acomp-settings-drawer,body.light-mode .acomp-update-drawer{background:rgba(15,23,42,.24)!important;}
body.light-mode .settings-panel small,body.light-mode .acomp-settings-panel small{color:#64748b!important;}
body.light-mode .settings-panel select,body.light-mode .acomp-settings-panel select{background:#fff!important;color:#0f172a!important;border-color:rgba(15,23,42,.14)!important;}
body.light-mode .empty,body.light-mode .focus-empty,body.light-mode .acomp-collapsed-note,body.light-mode .acomp-focus-collapsed-note{background:#f8fbff!important;border-color:#cfdae9!important;color:#5e6d82!important;}
body.light-mode .badge.purple{background:#efe9ff!important;color:#5b3cb5!important;border-color:#d8c9ff!important;} body.light-mode .badge.green{background:#e9fbf1!important;color:#08723d!important;border-color:#bceccd!important;} body.light-mode .badge.blue{background:#eaf3ff!important;color:#1e5da8!important;border-color:#c8def8!important;}
.ae-session-action{margin-top:18px;padding-top:16px;border-top:1px solid rgba(145,174,207,.18);display:grid;gap:10px}.ae-session-action h3{margin:0;font-size:15px}.ae-session-action small{line-height:1.35}.ae-logout-inline{width:100%;justify-content:center;background:linear-gradient(135deg,rgba(137,31,54,.88),rgba(80,22,40,.94))!important;color:#ffdce5!important;border:1px solid rgba(255,118,148,.35)!important;border-radius:12px;padding:12px 14px;font-weight:900;cursor:pointer}.ae-logout-inline:hover{filter:brightness(1.08)}
`;
    var st=document.createElement('style'); st.id='aeSettingsGlobalStyle'; st.textContent=css; document.head.appendChild(st);
  }
  function enhanceSettings(){
    document.querySelectorAll('#logoutBtn,.logout-btn,[data-ae-logout]').forEach(function(btn){
      if(btn.dataset.aeLogoutBound==='1') return;
      btn.dataset.aeLogoutBound='1';
      btn.textContent = (btn.textContent||'').trim() || 'Sair do sistema';
      if(/logout/i.test(btn.textContent)) btn.textContent='Sair do sistema';
      btn.addEventListener('click',logout,true);
    });
    var panels=document.querySelectorAll('.acomp-settings-panel,.settings-panel');
    panels.forEach(function(panel){
      if(panel.querySelector('[data-ae-logout-section]')) return;
      var section=document.createElement('div'); section.className='ae-session-action'; section.setAttribute('data-ae-logout-section','1');
      section.innerHTML='<h3>Sessão</h3><button type="button" class="ae-logout-inline" data-ae-logout="1">Sair do sistema</button><small>Encerra a sessão atual e retorna para a tela de login.</small>';
      var foot=panel.querySelector('.ae-modal-foot,.settings-foot');
      if(foot) panel.insertBefore(section,foot); else panel.appendChild(section);
    });
    document.querySelectorAll('#acompThemeSelect,#lightModeToggle').forEach(function(el){
      if(el.dataset.aeThemeBound==='1') return;
      el.dataset.aeThemeBound='1';
      el.addEventListener('change',function(){setTimeout(applyTheme,0)});
    });
  }
  function init(){ensureStyle();applyTheme();enhanceSettings();}
  document.addEventListener('click',function(e){var t=e.target.closest('[data-ae-logout],#logoutBtn,.logout-btn'); if(t) logout(e);},true);
  window.addEventListener('storage',function(ev){if(ev.key==='ae-theme'||ev.key==='agenda-theme') applyTheme();});
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',init); else init();
  try{new MutationObserver(function(){applyTheme();enhanceSettings();}).observe(document.documentElement,{childList:true,subtree:true});}catch(e){}
})();

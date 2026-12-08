/* PulseOS V4215 — tema global institucional. Nao modifica regras de negocio. */
(function(){
  'use strict';
  const VERSION='4215-gtf-duplo';
  const STORAGE_KEY='ae-theme'; // Mantem compatibilidade com todas as versoes anteriores.
  const VALID=new Set(['light','dark']);

  function themeStored(){
    try {
      const primary=localStorage.getItem(STORAGE_KEY);
      if(VALID.has(primary))return primary;
      const legacy=localStorage.getItem('agenda-theme');
      return VALID.has(legacy)?legacy:'dark';
    } catch (_error) {return 'dark'}
  }
  function apply(theme){
    const next=VALID.has(theme)?theme:'dark';
    const light=next==='light';
    document.documentElement.dataset.pulseTheme=next;
    document.documentElement.style.colorScheme=next;
    document.documentElement.classList.toggle('light-mode',light);
    if(document.body){
      document.body.classList.toggle('light-mode',light);
      document.body.dataset.pulseTheme=next;
    }
    const meta=document.querySelector('meta[name="theme-color"]');
    if(meta)meta.setAttribute('content',light?'#f4f8fd':'#061326');
    document.querySelectorAll('[data-pulseos-theme]').forEach(function(button){
      const chosen=button.dataset.pulseosTheme===next;
      button.setAttribute('aria-pressed',String(chosen));
    });
    const checkbox=document.getElementById('lightModeToggle');
    if(checkbox)checkbox.checked=light;
    return next;
  }
  function setTheme(theme){
    if(!VALID.has(theme))return;
    try{localStorage.setItem(STORAGE_KEY,theme)}catch(_error){}
    apply(theme);
  }
  function makeControl(){
    const element=document.createElement('div');
    element.className='pulseos-theme-control';
    element.id='pulseos-theme-control';
    element.setAttribute('role','group');
    element.setAttribute('aria-label','Aparencia do PulseOS');
    element.innerHTML=`<span class="pulseos-theme-label">Aparência</span>
      <div class="pulseos-theme-buttons">
        <button type="button" class="pulseos-theme-option" data-pulseos-theme="light" aria-pressed="false" title="Ativar modo claro">☀ <span>Claro</span></button>
        <button type="button" class="pulseos-theme-option" data-pulseos-theme="dark" aria-pressed="false" title="Ativar modo escuro">☾ <span>Escuro</span></button>
      </div>`;
    return element;
  }
  function mount(){
    const target=document.querySelector('.ae-sidebar.pulseos-sidebar')
      || document.querySelector('body.pulseos-admin aside.side')
      || document.querySelector('body.pulseos-login');
    const existing=document.getElementById('pulseos-theme-control');
    if(!target)return;
    if(existing && existing.parentElement===target){apply(themeStored());return}
    if(existing)existing.remove();
    const el=makeControl();
    const anchor=target.querySelector('.ae-user');
    if(anchor) target.insertBefore(el,anchor);
    else target.appendChild(el);
    apply(themeStored());
  }
  let scheduled=false;
  function scheduleMount(){
    if(scheduled)return;
    scheduled=true;
    requestAnimationFrame(function(){scheduled=false;mount()});
  }
  // Aplica no HEAD, antes do primeiro desenho, para evitar flash de tema.
  apply(themeStored());
  document.addEventListener('click',function(event){
    const button=event.target.closest('[data-pulseos-theme]');
    if(button)setTheme(button.dataset.pulseosTheme);
  });
  // Sincroniza com o controle legado de Configuracoes da Agenda e dos Acompanhamentos.
  document.addEventListener('change',function(event){
    if(event.target && event.target.id==='lightModeToggle'){
      setTimeout(function(){apply(themeStored())},0);
    }
  });
  document.addEventListener('click',function(event){
    if(event.target.closest('#saveAcompSettings'))setTimeout(function(){apply(themeStored())},0);
  });
  window.addEventListener('pageshow',()=>apply(themeStored()));
  window.addEventListener('focus',()=>apply(themeStored()));
  window.addEventListener('storage',function(event){
    if(event.key===STORAGE_KEY || event.key==='agenda-theme')apply(themeStored());
  });
  function init(){
    apply(themeStored());
    mount();
    // O #app e' refeito pelas telas. Observa apenas filhos diretos, sem reprocessar cada card.
    const app=document.getElementById('app');
    if(app)new MutationObserver(scheduleMount).observe(app,{childList:true});
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});
  else init();
  window.PulseOSTheme={version:VERSION,get:themeStored,set:setTheme,apply:function(){apply(themeStored());mount()}};
})();

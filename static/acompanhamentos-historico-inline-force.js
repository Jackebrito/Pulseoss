(function(){
  'use strict';
  var BUILD='3975-historico-atalhos-funcionais';
  window.AE_HISTORICO_INLINE_FORCE_VERSION=BUILD;
  console.info('AE_HISTORICO_INLINE_FORCE_VERSION='+BUILD);

  function $(sel, root){ return (root||document).querySelector(sel); }
  function $all(sel, root){ return Array.prototype.slice.call((root||document).querySelectorAll(sel)); }

  function injectStyle(){
    if(document.getElementById('ae-historico-inline-force-style')) return;
    var css = `
      /* 3958 - editor de atualizações incorporado, sem botão superior duplicado */
      #updateBtn{display:none!important;}
      #historyInlineNewBtn:disabled{opacity:.68;cursor:not-allowed;}
      #acompUpdateDrawer.acomp-update-inline-forced,
      .acomp-update-drawer.acomp-update-inline-forced,
      .acomp-update-drawer-v2.acomp-update-inline-forced{
        position:static!important;
        inset:auto!important;
        display:block!important;
        justify-content:normal!important;
        align-items:stretch!important;
        width:100%!important;
        min-height:0!important;
        height:auto!important;
        max-height:none!important;
        margin:12px 0 18px!important;
        padding:0!important;
        background:transparent!important;
        border:0!important;
        box-shadow:none!important;
        z-index:auto!important;
        overflow:visible!important;
      }
      #acompUpdateDrawer.acomp-update-inline-forced.hidden,
      .acomp-update-drawer.acomp-update-inline-forced.hidden,
      .acomp-update-drawer-v2.acomp-update-inline-forced.hidden{
        display:none!important;
      }
      #acompUpdateDrawer.acomp-update-inline-forced .acomp-update-panel,
      #acompUpdateDrawer.acomp-update-inline-forced .acomp-update-panel-v2,
      .acomp-update-inline-forced .acomp-update-panel,
      .acomp-update-inline-forced .acomp-update-panel-v2{
        width:100%!important;
        max-width:none!important;
        min-width:0!important;
        height:auto!important;
        max-height:none!important;
        padding:18px!important;
        overflow:visible!important;
        border:1px solid rgba(77,160,255,.32)!important;
        border-radius:18px!important;
        border-left:1px solid rgba(77,160,255,.32)!important;
        background:linear-gradient(180deg,rgba(9,25,48,.90),rgba(6,15,30,.98))!important;
        box-shadow:inset 0 1px 0 rgba(255,255,255,.03),0 18px 36px rgba(0,0,0,.18)!important;
      }
      .acomp-update-inline-forced .close-update,
      .acomp-update-inline-forced #closeAcompUpdateBtn{
        position:static!important;
      }
      .acomp-update-inline-forced .acomp-update-panel-v2 textarea,
      .acomp-update-inline-forced .acomp-update-panel textarea,
      .acomp-update-inline-forced textarea#auDesc{
        min-height:220px!important;
      }
      .acomp-update-inline-force-toolbar{
        display:flex;
        align-items:center;
        gap:8px;
        flex-wrap:wrap;
        border:1px solid rgba(145,174,207,.16);
        background:rgba(7,18,34,.72);
        border-radius:14px;
        padding:10px 12px;
        margin:12px 0 14px;
      }
      .acomp-update-inline-force-toolbar strong{color:#dce9fb;margin-right:4px;}
      .acomp-update-inline-force-toolbar button{
        border:1px solid rgba(145,174,207,.22);
        background:rgba(16,31,54,.85);
        color:#e7f1ff;
        border-radius:10px;
        padding:8px 11px;
        font-weight:800;
        cursor:pointer;
      }
      .acomp-update-inline-force-toolbar button:hover{
        border-color:rgba(77,160,255,.55);
        background:rgba(37,94,174,.24);
      }
      .acomp-history-inline-actionbar{
        display:flex;
        justify-content:space-between;
        align-items:flex-start;
        gap:14px;
        margin-bottom:14px;
      }
      .acomp-history-inline-actionbar h2{margin:0;}
      .acomp-history-inline-actionbar p{margin:4px 0 0;color:#9fb2c9;font-size:12px;line-height:1.35;}
      @media(max-width:760px){
        .acomp-history-inline-actionbar{flex-direction:column;}
        #acompUpdateDrawer.acomp-update-inline-forced .acomp-update-panel,
        #acompUpdateDrawer.acomp-update-inline-forced .acomp-update-panel-v2{padding:14px!important;}
      }
    `;
    var st=document.createElement('style');
    st.id='ae-historico-inline-force-style';
    st.textContent=css;
    document.head.appendChild(st);
  }

  function findHistoryPanelBody(){
    var direct = $('.acomp-history-panel-v3 .panel-body') || $('.acomp-history-panel .panel-body');
    if(direct) return direct;
    var panels=$all('section.panel,.panel');
    for(var i=0;i<panels.length;i++){
      var h=panels[i].querySelector('h2,h3');
      if(h && /Histórico de atualizações/i.test(h.textContent||'')){
        return panels[i].querySelector('.panel-body') || panels[i];
      }
    }
    return null;
  }

  function getDrawer(){
    return document.getElementById('acompUpdateDrawer') || $('.acomp-update-drawer') || $('.acomp-update-drawer-v2');
  }

  function ensureActionBar(panelBody){
    if(!panelBody || panelBody.querySelector('.acomp-history-inline-actionbar')) return;
    var h = panelBody.querySelector('h2');
    if(!h || !/Histórico de atualizações/i.test(h.textContent||'')) return;
    var wrap=document.createElement('div');
    wrap.className='acomp-history-inline-actionbar';
    var left=document.createElement('div');
    left.appendChild(h.cloneNode(true));
    var p=document.createElement('p');
    p.textContent='Atualize o projeto diretamente nesta página. O editor substitui a barra lateral antiga.';
    left.appendChild(p);
    var btn=document.createElement('button');
    btn.type='button';
    btn.className='mini-action primary';
    btn.id='historyInlineNewBtnForce';
    btn.textContent='+ Nova atualização';
    btn.addEventListener('click',function(ev){
      ev.preventDefault();
      ev.stopPropagation();
      if(typeof window.AE_ACOMP_HISTORY_OPEN_NEW==='function'){
        window.AE_ACOMP_HISTORY_OPEN_NEW();
      }else{
        var old=document.getElementById('historyInlineNewBtn') || document.getElementById('updateBtn');
        if(old) old.click();
      }
      setTimeout(rehomeDrawer,0);
      setTimeout(rehomeDrawer,80);
    });
    wrap.appendChild(left); wrap.appendChild(btn);
    h.replaceWith(wrap);
  }

  function addToolbar(drawer){
    if(!drawer || drawer.querySelector('.acomp-update-inline-force-toolbar') || drawer.querySelector('.acomp-update-toolbar-v3')) return;
    var panel = drawer.querySelector('.acomp-update-panel-v2,.acomp-update-panel') || drawer;
    var anchor = panel.querySelector('.acomp-update-grid-v2,label,.acomp-update-desc-v2,textarea,select,input');
    if(!anchor) return;
    var tb=document.createElement('div');
    tb.className='acomp-update-inline-force-toolbar';
    tb.innerHTML='<strong>Atalhos de escrita</strong><button type="button" data-force-insert="bullet">• Item</button><button type="button" data-force-insert="numbered">1. Lista</button><button type="button" data-force-insert="units">Modelo unidades</button><button type="button" data-force-insert="risk">Risco</button><button type="button" data-force-insert="decision">Decisão</button><button type="button" data-force-insert="clear">Limpar</button>';
    panel.insertBefore(tb, anchor);
    /* Eventos dos atalhos são tratados por delegação no controlador principal. */
  }

  function rehomeDrawer(){
    injectStyle();
    var topBtn=document.getElementById('updateBtn'); if(topBtn) topBtn.remove();
    var panelBody=findHistoryPanelBody();
    if(!panelBody) return;
    ensureActionBar(panelBody);
    var drawer=getDrawer();
    if(!drawer) return;
    drawer.classList.add('acomp-update-inline-forced');
    var list = panelBody.querySelector('#historyList') || panelBody.querySelector('.acomp-history-entry') || null;
    if(drawer.parentElement!==panelBody){
      panelBody.insertBefore(drawer, list || null);
    } else if(list && drawer.nextElementSibling!==list){
      panelBody.insertBefore(drawer, list);
    }
    var close = drawer.querySelector('#closeAcompUpdateBtn,.close-update,[data-close-update]');
    if(close && !close.dataset.inlineForceTextDone){
      close.textContent='Recolher';
      close.dataset.inlineForceTextDone='1';
    }
    addToolbar(drawer);
  }

  function install(){
    injectStyle();
    setTimeout(function(){var b=document.getElementById('historyInlineNewBtn'); if(b) b.textContent='+ Nova atualização';},200);
    rehomeDrawer();
    document.addEventListener('click', function(ev){
      var t=ev.target.closest('#updateBtn,#historyInlineNewBtn,[data-edit-history],[data-delete-history]');
      if(t){
        setTimeout(rehomeDrawer,0);
        setTimeout(rehomeDrawer,80);
        setTimeout(rehomeDrawer,250);
      }
    }, true);
    var mo=new MutationObserver(function(){ rehomeDrawer(); });
    mo.observe(document.documentElement,{childList:true,subtree:true});
    setInterval(rehomeDrawer,1200);
  }

  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded', install);
  else install();
})();

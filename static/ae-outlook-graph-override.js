(function(){
  'use strict';
  var BUILD='3944-outlook-graph-override';
  try{ window.AE_OUTLOOK_GRAPH_OVERRIDE_VERSION=BUILD; console.info('[AE] Outlook Graph override '+BUILD+' carregado'); }catch(_){ }

  function $(sel,root){ return (root||document).querySelector(sel); }
  function esc(v){ return String(v==null?'':v).replace(/[&<>"']/g,function(ch){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]}); }
  function todayISO(){ return new Date().toISOString().slice(0,10); }
  function addDaysISO(days){ var d=new Date(); d.setDate(d.getDate()+days); return d.toISOString().slice(0,10); }
  async function fetchJson(url, opts){
    var res=await fetch(url, Object.assign({credentials:'same-origin',headers:{'Accept':'application/json'}}, opts||{}));
    var text=await res.text();
    var data=null;
    try{ data=text?JSON.parse(text):{}; }catch(_){ data={raw:text}; }
    if(!res.ok){ var err=new Error((data&&(data.detail||data.error||data.message))||res.statusText||'Erro HTTP'); err.data=data; throw err; }
    return data;
  }
  function removeOldOutlookModals(){
    document.querySelectorAll('#outlookModal,.outlook-modal-card').forEach(function(el){
      var root=el.id==='outlookModal'?el:el.closest('.ae-modal');
      if(root) root.remove();
    });
  }
  function modalHtml(){
    return '<div class="ae-modal" id="outlookModal">'+
      '<div class="ae-modal-backdrop" data-ae-graph-close="1"></div>'+
      '<div class="ae-modal-card outlook-modal-card">'+
        '<div class="ae-modal-head"><div><h3>Sincronização Outlook</h3><p>Microsoft Graph conectado como método principal. O sincronizador local fica como contingência.</p></div><button class="btn ghost" id="closeOutlookModalBtn" type="button">Fechar</button></div>'+
        '<div class="ae-modal-body">'+
          '<div class="outlook-status-box" id="outlookStatusBox">Carregando status do Microsoft Graph...</div>'+
          '<div class="production-note"><strong>Fallback local:</strong> se o Graph ficar indisponível, execute <code>outlook_local_sync\\sincronizar_agora.bat</code>. A deduplicação por data + título continua ativa.</div>'+
        '</div>'+
        '<div class="ae-modal-foot"><button class="btn" id="connectMicrosoftBtn" type="button">Conectar Microsoft</button><button class="btn primary" id="syncOutlookGraphBtn" type="button">Sincronizar Graph</button><button class="btn" id="refreshOutlookStatusBtn" type="button">Atualizar status</button></div>'+
      '</div></div>';
  }
  async function loadStatus(){
    var box=$('#outlookStatusBox'); if(!box)return;
    box.innerHTML='Carregando status do Microsoft Graph...';
    try{
      var st=await fetchJson('/api/microsoft/status?_=' + Date.now());
      var html='';
      html+='<div><strong>Microsoft Graph:</strong> '+(st.connected?'<span class="badge green">Conectado</span>':'<span class="badge red">Não conectado</span>')+'</div>';
      html+='<div><strong>Conta:</strong> '+esc(st.usuario_email||st.user_email||'Não conectada')+'</div>';
      if(st.expires_at) html+='<div><strong>Token expira em:</strong> '+esc(st.expires_at)+'</div>';
      if(st.last_sync){
        html+='<hr><div><strong>Última sincronização:</strong></div>';
        html+='<div>Status: '+esc(st.last_sync.last_status||st.last_status||'idle')+'</div>';
        html+='<div>Mensagem: '+esc(st.last_sync.last_message||st.last_message||'Aguardando sincronização.')+'</div>';
      }
      if(!st.connected){ html+='<hr><div class="graph-warning">Clique em <strong>Conectar Microsoft</strong> para autorizar o calendário.</div>'; }
      box.innerHTML=html;
      var connect=$('#connectMicrosoftBtn'); if(connect) connect.style.display=st.connected?'none':'';
      var sync=$('#syncOutlookGraphBtn'); if(sync) sync.disabled=!st.connected;
    }catch(err){
      box.innerHTML='<div><strong>Erro ao consultar Microsoft Graph:</strong> '+esc(err.message||err)+'</div>';
    }
  }
  async function syncGraph(){
    var box=$('#outlookStatusBox'); if(box) box.innerHTML='<div><strong>Microsoft Graph:</strong> sincronizando calendário...</div>';
    var inicio=addDaysISO(-7), fim=addDaysISO(30);
    try{
      var result=await fetchJson('/api/microsoft/sync?inicio='+encodeURIComponent(inicio)+'&fim='+encodeURIComponent(fim), {method:'POST'});
      var html='<div><strong>Resultado da sincronização Graph:</strong></div>';
      html+='<div>Período: '+esc(inicio)+' até '+esc(fim)+'</div>';
      html+='<pre>'+esc(JSON.stringify(result,null,2))+'</pre>';
      if(box) box.innerHTML=html;
      try{ if(typeof window.loadAgenda==='function') window.loadAgenda(); }catch(_){ }
      setTimeout(function(){ try{ document.querySelector('#refreshBtn')?.click(); }catch(_){ } },300);
    }catch(err){
      var data=err.data||{};
      var msg=data.message||data.detail||data.error||err.message||String(err);
      if(box) box.innerHTML='<div><strong>Falha ao sincronizar Graph:</strong> '+esc(msg)+'</div><pre>'+esc(JSON.stringify(data,null,2))+'</pre>';
    }
  }
  function openGraphModal(){
    removeOldOutlookModals();
    document.body.insertAdjacentHTML('beforeend', modalHtml());
    var modal=$('#outlookModal');
    modal?.addEventListener('click',function(e){ if(e.target&&e.target.dataset&&e.target.dataset.aeGraphClose==='1') closeGraphModal(); });
    $('#closeOutlookModalBtn')?.addEventListener('click',closeGraphModal);
    $('#refreshOutlookStatusBtn')?.addEventListener('click',loadStatus);
    $('#connectMicrosoftBtn')?.addEventListener('click',function(){ location.href='/api/microsoft/login'; });
    $('#syncOutlookGraphBtn')?.addEventListener('click',syncGraph);
    loadStatus();
  }
  function closeGraphModal(){ $('#outlookModal')?.classList.add('hidden'); setTimeout(function(){ $('#outlookModal')?.remove(); },120); }
  function bindCapture(){
    document.addEventListener('click',function(e){
      var btn=e.target&&e.target.closest&&e.target.closest('#outlookStatusBtn,[data-outlook-graph-open]');
      if(!btn) return;
      e.preventDefault();
      e.stopPropagation();
      if(e.stopImmediatePropagation) e.stopImmediatePropagation();
      openGraphModal();
    },true);
  }
  bindCapture();
  window.AE_openOutlookGraphModal=openGraphModal;
})();

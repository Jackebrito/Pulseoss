(function(){
  'use strict';
  const BUILD='3936-focais-ancorados-pendencias';
  window.AE_FOCAIS_BUILD_VERSION=BUILD;
  console.info('ACOMP_FOCAIS_BUILD='+BUILD);

  const $=(s,root=document)=>root.querySelector(s);
  const $$=(s,root=document)=>Array.from(root.querySelectorAll(s));
  const esc=(v)=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const clean=(v)=>String(v??'').trim();
  let currentKey='';
  let editingId=0;
  let contacts=[];
  let loading=false;
  let saving=false;
  let renderTimer=null;

  function selected(){ return window.__ACOMP_SELECTED || null; }
  function recordId(it){ return Number(it && (it.atividade_id || it.id || it.card_id || it.uid || 0)) || 0; }
  function projectRef(it){ return clean((it && (it.projeto || it.project || it.titulo)) || ''); }
  function titleRef(it){ return clean((it && (it.titulo || it.title || it.projeto)) || ''); }
  function keyOf(it){ return [recordId(it), projectRef(it).toLowerCase(), titleRef(it).toLowerCase()].join('|'); }
  function isDetailView(){ return !!(selected() && ($('.acomp-detail') || $('#pendingSection') || $('#focalPointsSection'))); }
  function focusedInside(){ const a=document.activeElement; return !!(a && a.closest && a.closest('#focalPointsSection')); }

  async function req(url, opts){
    const r=await fetch(url, Object.assign({credentials:'same-origin'}, opts||{}));
    let data=null;
    const text=await r.text().catch(()=>'');
    try{ data=text?JSON.parse(text):{}; }catch(e){ data={ok:false,detail:text||r.statusText}; }
    if(!r.ok){ throw new Error(extractError(data) || ('HTTP '+r.status)); }
    return data;
  }
  function extractError(e){
    if(!e) return '';
    if(typeof e==='string') return e;
    if(Array.isArray(e)) return e.map(extractError).filter(Boolean).join('; ');
    if(e.detail) return extractError(e.detail);
    if(e.message) return extractError(e.message);
    if(e.msg) return extractError(e.msg);
    try{return JSON.stringify(e)}catch(_){return String(e)}
  }

  function ensureContainer(){
    if(!isDetailView()) return null;
    let box=$('#focalPointsSection');
    if(!box){
      box=document.createElement('div');
      box.id='focalPointsSection';
      const pending=$('#pendingSection');
      const hist=[...document.querySelectorAll('section.panel h2')].find(h=>/Hist[oó]rico de atualiza/i.test(h.textContent||''));
      const histPanel=hist ? hist.closest('section.panel') : null;
      if(pending && pending.parentNode){ pending.parentNode.insertBefore(box,pending); }
      else if(histPanel && histPanel.parentNode){ histPanel.parentNode.insertBefore(box,histPanel); }
      else { ($('.acomp-detail>div') || $('.ae-main') || document.body).appendChild(box); }
    }
    return box;
  }

  function sectionHtml(it){
    const total=contacts.length;
    const edit=contacts.find(c=>Number(c.id)===Number(editingId));
    return `<section class="panel acomp-focus-panel is-expanded" data-focais-plugin="${BUILD}">
      <div class="panel-body">
        <div class="acomp-focus-headline">
          <button class="acomp-focus-title" id="pfpToggleFocal" type="button" aria-expanded="true">
            <span class="acomp-focus-toggle-icon">▴</span>
            <span><h2>Pontos focais do projeto</h2><p class="acomp-detail-help">Cadastre os pontos focais com nome, área e contato. A visualização fica linear, elegante e prática para consulta rápida.</p></span>
          </button>
          <div class="acomp-focus-head-actions">
            <div class="acomp-focus-counter"><strong>${total}</strong><span>pessoa(s) no projeto</span></div>
            <button class="mini-action" id="pfpRefreshFocal" type="button">Atualizar</button>
          </div>
        </div>
        <div class="acomp-focus-form">
          <div class="acomp-focus-form-row">
            <label><span>Nome</span><input id="pfpFocalNome" autocomplete="off" placeholder="Nome do ponto focal" value="${esc(edit?.nome||'')}"></label>
            <label><span>Área</span><input id="pfpFocalArea" autocomplete="off" placeholder="Área / time" value="${esc(edit?.area||'')}"></label>
            <label><span>Contato</span><input id="pfpFocalContato" autocomplete="off" placeholder="E-mail, ramal ou telefone" value="${esc(edit?.contato||'')}"></label>
            <div class="acomp-focus-form-actions">
              <button class="mini-action primary" id="pfpSaveFocal">${editingId?'Salvar contato':'Adicionar contato'}</button>
              <button class="mini-action" id="pfpCancelFocal" ${editingId?'':'style="display:none"'}>Cancelar</button>
            </div>
          </div>
        </div>
        <div class="acomp-focus-table-wrap">${tableHtml()}</div>
      </div>
    </section>`;
  }

  function tableHtml(){
    if(!contacts.length) return '<div class="empty">Nenhum ponto focal cadastrado.</div>';
    return `<div class="acomp-focus-table"><div class="acomp-focus-row acomp-focus-head"><div>Nome</div><div>Área</div><div>Contato</div><div>Ações</div></div>${contacts.map(c=>`<div class="acomp-focus-row" data-pfp-id="${esc(c.id)}" data-pfp-atividade="${esc(c.atividade_id||'')}"><div class="focus-cell" data-label="Nome"><strong>${esc(c.nome||'—')}</strong></div><div class="focus-cell" data-label="Área">${c.area?`<strong>${esc(c.area)}</strong>`:'<span class="focus-empty">Não informado</span>'}</div><div class="focus-cell focus-contact" data-label="Contato">${c.contato?esc(c.contato):'<span class="focus-empty">Não informado</span>'}</div><div class="acomp-focus-actions"><button class="mini-action" data-pfp-edit="${esc(c.id)}">Editar</button><button class="mini-action danger" data-pfp-delete="${esc(c.id)}" data-pfp-atividade="${esc(c.atividade_id||'')}">Excluir</button></div></div>`).join('')}</div>`;
  }

  async function loadContacts(force){
    const it=selected(); if(!it) return [];
    const id=recordId(it); if(!id) return [];
    const key=keyOf(it);
    if(!force && key===currentKey && contacts.length) return contacts;
    loading=true;
    const params=new URLSearchParams({atividade_id:String(id), _:String(Date.now())});
    const p=projectRef(it), t=titleRef(it);
    if(p) params.set('projeto',p);
    if(t) params.set('titulo',t);
    try{
      const data=await req('/api/acompanhamentos/pontos-focais?'+params.toString());
      const seen=new Set();
      contacts=(data.items||[]).map(x=>({id:Number(x.id||0),atividade_id:Number(x.atividade_id||id),nome:clean(x.nome),area:clean(x.area),contato:clean(x.contato),ordem:Number(x.ordem||0)})).filter(x=>{
        const k=[x.id,x.nome.toLowerCase(),x.area.toLowerCase(),x.contato.toLowerCase()].join('|');
        if(seen.has(k)) return false; seen.add(k); return true;
      }).sort((a,b)=>(a.ordem-b.ordem)||(a.id-b.id));
      currentKey=key;
      return contacts;
    }finally{ loading=false; }
  }

  function bind(){
    const box=$('#focalPointsSection'); if(!box) return;
    $('#pfpRefreshFocal',box)?.addEventListener('click',()=>refresh(true));
    $('#pfpCancelFocal',box)?.addEventListener('click',()=>{editingId=0; render();});
    $('#pfpSaveFocal',box)?.addEventListener('click',save);
    $$('[data-pfp-edit]',box).forEach(b=>b.addEventListener('click',()=>{ editingId=Number(b.dataset.pfpEdit||0); render(); setTimeout(()=>$('#pfpFocalNome')?.focus(),50); }));
    $$('[data-pfp-delete]',box).forEach(b=>b.addEventListener('click',()=>del(Number(b.dataset.pfpDelete||0), Number(b.dataset.pfpAtividade||0))));
  }

  function render(){
    const it=selected(); const box=ensureContainer();
    if(!it || !box) return;
    box.innerHTML=sectionHtml(it);
    bind();
  }

  async function refresh(force){
    if(focusedInside() && !force) return;
    const it=selected(); if(!it) return;
    try{ await loadContacts(!!force); render(); }
    catch(e){ console.warn('Falha ao carregar pontos focais', e); const box=ensureContainer(); if(box) box.innerHTML=`<section class="panel"><div class="panel-body"><h2>Pontos focais do projeto</h2><div class="empty">Não foi possível carregar os pontos focais: ${esc(extractError(e))}</div></div></section>`; }
  }

  async function save(){
    if(saving) return;
    const it=selected(); if(!it) return alert('Não foi possível identificar o acompanhamento.');
    const id=recordId(it); if(!id) return alert('Não foi possível identificar o ID do acompanhamento.');
    const nome=clean($('#pfpFocalNome')?.value);
    if(!nome){ alert('Informe o nome do ponto focal.'); $('#pfpFocalNome')?.focus(); return; }
    const payload={id:editingId||0,atividade_id:id,nome,area:clean($('#pfpFocalArea')?.value),contato:clean($('#pfpFocalContato')?.value),projeto:projectRef(it),titulo:titleRef(it)};
    saving=true;
    const btn=$('#pfpSaveFocal'); if(btn){btn.disabled=true; btn.textContent='Salvando...';}
    try{
      await req('/api/acompanhamentos/pontos-focais',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      editingId=0;
      await loadContacts(true);
      render();
    }catch(e){ alert('Não foi possível salvar o ponto focal: '+extractError(e)); }
    finally{ saving=false; }
  }

  async function del(contactId, atividadeId){
    if(!contactId) return;
    if(!confirm('Deseja excluir este ponto focal?')) return;
    const it=selected(); const aid=atividadeId || recordId(it);
    try{
      await req(`/api/acompanhamentos/pontos-focais/${contactId}?atividade_id=${encodeURIComponent(aid)}`,{method:'DELETE'});
      if(Number(editingId)===Number(contactId)) editingId=0;
      await loadContacts(true); render();
    }catch(e){ alert('Não foi possível excluir o ponto focal: '+extractError(e)); }
  }

  function schedule(){ clearTimeout(renderTimer); renderTimer=setTimeout(()=>refresh(false),120); }
  window.AE_renderPontosFocaisAcompanhamento=()=>refresh(true);
  document.addEventListener('DOMContentLoaded',()=>setTimeout(schedule,200));
  const obs=new MutationObserver(()=>{ if(isDetailView() && !focusedInside()) schedule(); });
  obs.observe(document.documentElement,{childList:true,subtree:true});
})();

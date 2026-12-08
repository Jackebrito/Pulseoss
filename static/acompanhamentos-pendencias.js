(function(){
  'use strict';
  const BUILD='4192-pending-host-fix';
  window.AE_PENDENCIAS_BUILD_VERSION=BUILD;
  console.info('ACOMP_PENDENCIAS_PLUGIN_BUILD='+BUILD);

  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
  const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const plain=v=>String(v||'').replace(/\s+/g,' ').trim();
  const fmtDate=d=>{if(!d)return 'Sem prazo'; const s=String(d).slice(0,10); if(/^\d{4}-\d{2}-\d{2}$/.test(s)){const [y,m,dd]=s.split('-'); return `${dd}/${m}/${y}`;} return s;};
  const fmtDateTime=d=>{if(!d)return ''; try{return new Date(d).toLocaleString('pt-BR');}catch(e){return String(d)}};
  function humanError(value){
    if(value instanceof Error) return value.message || String(value);
    if(typeof value==='string') return value;
    if(Array.isArray(value)) return value.map(humanError).filter(Boolean).join('; ') || 'Erro desconhecido.';
    if(value && typeof value==='object'){
      if(value.detail) return humanError(value.detail);
      if(value.erro) return humanError(value.erro);
      if(value.error) return humanError(value.error);
      if(value.msg) return humanError(value.msg);
      if(value.loc && value.msg) return `${value.loc.join('.')}: ${value.msg}`;
      try{return JSON.stringify(value);}catch(_){return String(value);}
    }
    return String(value||'Erro desconhecido.');
  }
  async function api(url,opts){
    const r=await fetch(url,Object.assign({cache:'no-store'},opts||{}));
    const t=await r.text(); let j={}; try{j=t?JSON.parse(t):{};}catch(e){j={raw:t};}
    if(!r.ok) throw new Error(humanError(j)||t||r.statusText||('HTTP '+r.status));
    return j;
  }

  function isDetailPage(){
    return !!($('.ae-main h1') && Array.from($$('h2')).some(h=>/Histórico de atualizações/i.test(h.textContent||'')));
  }
  function detailTitle(){return plain($('.ae-main h1')?.textContent||'');}
  function historyPanel(){
    const h=$$('h2').find(x=>/Histórico de atualizações/i.test(x.textContent||''));
    return h ? h.closest('section.panel') : null;
  }
  function statusClass(s){
    s=String(s||'').toLowerCase();
    if(s.includes('concl')) return 'done';
    if(s.includes('cancel')) return 'cancel';
    return 'open';
  }
  function priorityClass(s){
    s=String(s||'').toLowerCase();
    if(s.includes('cr')) return 'critical';
    if(s.includes('alta')) return 'high';
    if(s.includes('baixa')) return 'low';
    return 'medium';
  }

  async function resolveAcompanhamentoId(){
    const fromWindow=Number(window.__ACOMP_SELECTED_ID||window.__ACOMP_ATIVIDADE_ID||0);
    if(fromWindow) return fromWindow;
    const title=detailTitle();
    if(!title) return 0;
    const data=await api('/api/acompanhamentos/listar?limite=500&_=' + Date.now());
    const items=(data.items||data.acompanhamentos||data.registros||[]);
    const norm=x=>plain(x).toLowerCase();
    const exact=items.find(it=>norm(it.projeto||it.titulo||'')===norm(title) || norm(it.titulo||'')===norm(title));
    const item=exact || items.find(it=>norm(it.projeto||it.titulo||'').includes(norm(title)) || norm(title).includes(norm(it.projeto||it.titulo||'')));
    return Number(item?.atividade_id||item?.id||0);
  }

  async function loadPendencias(id){
    if(!id) return [];
    const r=window.AE_takeAcompanhamentoDashboardSection?.(id,'pendencias')||await api(`/api/acompanhamentos/${id}/pendencias?_=${Date.now()}`);
    return (r.items||[]).map(p=>({
      id:Number(p.id||0), atividade_id:Number(p.atividade_id||id), descricao:plain(p.descricao), responsavel:plain(p.responsavel),
      prazo:String(p.prazo||'').slice(0,10), prioridade:plain(p.prioridade||'Média'), status:plain(p.status||'Aberta'),
      observacao:plain(p.observacao), concluida_em:p.concluida_em||'', cancelada_em:p.cancelada_em||'', criado_em:p.criado_em||''
    }));
  }

  function counts(list){return {abertas:list.filter(p=>p.status==='Aberta').length, concluidas:list.filter(p=>p.status==='Concluída').length, canceladas:list.filter(p=>p.status==='Cancelada').length};}
  function rowHtml(p){
    const isOpen=p.status==='Aberta';
    const isDone=p.status==='Concluída';
    return `<div class="pend-plugin-row ${statusClass(p.status)}" data-pend-id="${p.id}">
      <div class="pend-plugin-check"><input type="checkbox" data-pend-action="${isOpen?'concluir':'reabrir'}" ${isDone?'checked':''} title="${isOpen?'Concluir':'Reabrir'}"></div>
      <div class="pend-plugin-main">
        <div class="pend-plugin-title ${isDone?'is-done':''}">${esc(p.descricao||'Pendência sem descrição')}</div>
        <div class="pend-plugin-meta">
          <span>Responsável: ${esc(p.responsavel||'Não informado')}</span>
          <span>Prazo: ${esc(fmtDate(p.prazo))}</span>
          <span class="pend-priority ${priorityClass(p.prioridade)}">${esc(p.prioridade||'Média')}</span>
          <span class="pend-status ${statusClass(p.status)}">${esc(p.status||'Aberta')}</span>
        </div>
        ${p.observacao?`<div class="pend-plugin-obs">${esc(p.observacao)}</div>`:''}
        ${isDone?`<div class="pend-plugin-obs">Concluída em: ${esc(fmtDateTime(p.concluida_em))}</div>`:''}
      </div>
      <div class="pend-plugin-actions">
        ${isOpen?'<button class="mini-action" type="button" data-pend-edit>Editar</button><button class="mini-action" type="button" data-pend-cancel>Cancelar</button>':'<button class="mini-action" type="button" data-pend-reopen>Reabrir</button>'}
        <button class="mini-action danger" type="button" data-pend-delete>Excluir</button>
      </div>
    </div>`;
  }

  function sectionHtml(id,list,state){
    const c=counts(list); const collapsed=state.collapsed; const showClosed=state.showClosed; const open=list.filter(p=>p.status==='Aberta'); const closed=list.filter(p=>p.status!=='Aberta'); const shown=showClosed?open.concat(closed):open;
    return `<section class="panel pend-plugin-panel" id="acompPendenciasPlugin" data-acomp-id="${id}">
      <div class="panel-body">
        <div class="pend-plugin-head">
          <button class="pend-plugin-title-btn" data-pend-toggle type="button"><span class="acomp-focus-toggle-icon">${collapsed?'▾':'▴'}</span><span><h2>Pendências do acompanhamento</h2><p>Controle ações abertas sem misturar pendências com histórico de atualização.</p></span></button>
          <div class="pend-plugin-counters"><div><strong>${c.abertas}</strong><span>aberta(s)</span></div><div><strong>${c.concluidas}</strong><span>concluída(s)</span></div><div><strong>${c.canceladas}</strong><span>cancelada(s)</span></div><button class="mini-action" type="button" data-pend-show-closed>${showClosed?'Ocultar concluídas':'Mostrar concluídas'}</button><button class="mini-action" type="button" data-pend-toggle>${collapsed?'Expandir':'Recolher'}</button></div>
        </div>
        ${collapsed?'<div class="acomp-focus-collapsed-note">Módulo recolhido. Clique em Expandir para ver ou incluir pendências.</div>':`
          <div class="pend-plugin-form">
            <input id="pendPluginDescricao" placeholder="Descrição da pendência" autocomplete="off">
            <input id="pendPluginResponsavel" placeholder="Responsável" autocomplete="off">
            <input id="pendPluginPrazo" type="date">
            <select id="pendPluginPrioridade"><option>Baixa</option><option selected>Média</option><option>Alta</option><option>Crítica</option></select>
            <input id="pendPluginObservacao" placeholder="Observação opcional" autocomplete="off">
            <button class="mini-action primary" type="button" data-pend-save>Adicionar pendência</button>
            <button class="mini-action" type="button" data-pend-clear style="display:none">Cancelar edição</button>
          </div>
          <div class="pend-plugin-list">${shown.length?shown.map(rowHtml).join(''):'<div class="empty">Nenhuma pendência aberta.</div>'}</div>`}
      </div>
    </section>`;
  }

  function injectStyles(){
    if($('#pendPluginStyles')) return;
    const css=`.pend-plugin-panel{margin-top:0}.pend-plugin-head{display:flex;align-items:center;justify-content:space-between;gap:16px}.pend-plugin-title-btn{display:flex;gap:12px;align-items:center;background:none;border:0;color:var(--text,#eaf2ff);text-align:left;cursor:pointer;padding:0}.pend-plugin-title-btn h2{margin:0 0 4px;font-size:22px}.pend-plugin-title-btn p{margin:0;color:var(--muted,#9fb0c8);font-size:13px}.pend-plugin-counters{display:flex;align-items:center;gap:10px;flex-wrap:wrap}.pend-plugin-counters>div{min-width:86px;text-align:center;border:1px solid rgba(73,133,221,.35);border-radius:14px;padding:10px 12px;background:rgba(15,32,57,.6)}.pend-plugin-counters strong{display:block;font-size:22px}.pend-plugin-counters span{display:block;text-transform:uppercase;font-size:10px;color:#9fb0c8}.pend-plugin-form{display:grid;grid-template-columns:minmax(220px,2fr) minmax(160px,1fr) 150px 130px minmax(160px,1fr) auto auto;gap:10px;margin:18px 0;padding:12px;border:1px solid rgba(73,133,221,.25);border-radius:14px;background:rgba(4,17,31,.35)}.pend-plugin-form input,.pend-plugin-form select{height:42px;border-radius:10px;border:1px solid rgba(112,139,184,.35);background:#071323;color:#eaf2ff;padding:0 12px}.pend-plugin-list{display:flex;flex-direction:column;gap:10px}.pend-plugin-row{display:grid;grid-template-columns:34px 1fr auto;gap:10px;align-items:flex-start;padding:14px;border:1px solid rgba(73,133,221,.25);border-left:3px solid #2d8cff;border-radius:14px;background:rgba(8,22,40,.72)}.pend-plugin-row.done{border-left-color:#36c27a;opacity:.82}.pend-plugin-row.cancel{border-left-color:#ffb84d;opacity:.78}.pend-plugin-check input{width:20px;height:20px}.pend-plugin-title{font-weight:800;color:#f3f7ff;margin-bottom:7px}.pend-plugin-title.is-done{text-decoration:line-through;color:#9fb0c8}.pend-plugin-meta{display:flex;flex-wrap:wrap;gap:8px 14px;color:#b9c6dc;font-size:12px}.pend-plugin-obs{margin-top:7px;color:#9fb0c8;font-size:12px}.pend-priority,.pend-status{border-radius:999px;padding:2px 8px;font-weight:700}.pend-priority.critical{background:rgba(255,80,120,.18);color:#ff9cb3}.pend-priority.high{background:rgba(255,184,77,.18);color:#ffd38a}.pend-priority.medium{background:rgba(70,138,255,.16);color:#9ec3ff}.pend-priority.low{background:rgba(54,194,122,.16);color:#9df0bd}.pend-status.open{background:rgba(70,138,255,.16);color:#9ec3ff}.pend-status.done{background:rgba(54,194,122,.16);color:#9df0bd}.pend-status.cancel{background:rgba(255,184,77,.18);color:#ffd38a}.pend-plugin-actions{display:flex;gap:8px;flex-wrap:wrap;justify-content:flex-end}@media(max-width:1100px){.pend-plugin-form{grid-template-columns:1fr 1fr}.pend-plugin-row{grid-template-columns:30px 1fr}.pend-plugin-actions{grid-column:2}}`;
    document.head.insertAdjacentHTML('beforeend',`<style id="pendPluginStyles">${css}</style>`);
  }

  const state={collapsed:false,showClosed:false,editingId:0,rendering:false,acompId:0,list:[],lastRenderAt:0};
  function isTypingPendencias(){
    const a=document.activeElement;
    return !!(a && a.closest && a.closest('#acompPendenciasPlugin') && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName));
  }
  function isInsidePendencias(el){return !!(el && el.closest && el.closest('#acompPendenciasPlugin'));}

  async function render(){
    if(state.rendering) return; if(!isDetailPage()) return;
    state.rendering=true;
    try{
      injectStyles();
      const id=await resolveAcompanhamentoId();
      if(!id){console.warn('Pendências: acompanhamento não identificado para',detailTitle()); return;}
      state.acompId=id; state.list=await loadPendencias(id);
      const existing=$('#acompPendenciasPlugin');
      const host=$('#pendingSection');
      const html=sectionHtml(id,state.list,state);
      // O detalhe do projeto reserva #pendingSection para este modulo. Renderizar
      // diretamente nesse host garante que o skeleton inicial seja substituido,
      // evitando o placeholder de Pendencias ficar orfao abaixo de Pontos Focais.
      if(host){
        const stray=existing && !host.contains(existing) ? existing : null;
        host.innerHTML=html;
        if(stray) stray.remove();
      } else if(existing){
        existing.outerHTML=html;
      } else {
        const hist=historyPanel();
        if(hist) hist.insertAdjacentHTML('beforebegin',html);
      }
      bind();
      state.lastRenderAt=Date.now();
      if(typeof window.AE_refreshSaudeAcompanhamento==='function'){setTimeout(()=>window.AE_refreshSaudeAcompanhamento(),0);}
    }catch(e){console.warn('Pendências plugin falhou',e);} finally{state.rendering=false;}
  }

  function fillForm(p){
    $('#pendPluginDescricao').value=p.descricao||''; $('#pendPluginResponsavel').value=p.responsavel||''; $('#pendPluginPrazo').value=p.prazo||''; $('#pendPluginPrioridade').value=p.prioridade||'Média'; $('#pendPluginObservacao').value=p.observacao||''; $('[data-pend-save]').textContent='Salvar pendência'; $('[data-pend-clear]').style.display='inline-flex'; state.editingId=p.id;
  }
  function clearForm(){['pendPluginDescricao','pendPluginResponsavel','pendPluginPrazo','pendPluginObservacao'].forEach(id=>{const el=$('#'+id); if(el)el.value='';}); const pr=$('#pendPluginPrioridade'); if(pr)pr.value='Média'; const b=$('[data-pend-save]'); if(b)b.textContent='Adicionar pendência'; const c=$('[data-pend-clear]'); if(c)c.style.display='none'; state.editingId=0;}
  async function save(){
    const descricao=plain($('#pendPluginDescricao')?.value||'');
    if(!descricao){alert('Informe a descrição da pendência.'); return;}
    const atividadeId=Number(state.acompId||0);
    if(!atividadeId){alert('Não foi possível identificar o acompanhamento atual. Reabra o projeto e tente novamente.'); return;}
    const payload={id:Number(state.editingId||0),atividade_id:atividadeId,descricao,responsavel:plain($('#pendPluginResponsavel')?.value||''),prazo:plain($('#pendPluginPrazo')?.value||''),prioridade:plain($('#pendPluginPrioridade')?.value||'Média'),observacao:plain($('#pendPluginObservacao')?.value||''),status:'Aberta'};
    try{
      window.AE_invalidateAcompanhamentoDashboard?.(atividadeId);
      await api('/api/acompanhamentos/pendencias/salvar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
      clearForm();
      await render();
    }catch(e){
      console.error('Falha ao salvar pendência', e);
      alert('Não foi possível salvar a pendência: '+humanError(e));
    }
  }
  async function action(id,act){window.AE_invalidateAcompanhamentoDashboard?.(state.acompId);await api(`/api/acompanhamentos/pendencias/${id}/${act}`,{method:'POST'}); await render();}
  async function del(id){if(!confirm('Deseja excluir esta pendência? Use Cancelar para preservar histórico.'))return; window.AE_invalidateAcompanhamentoDashboard?.(state.acompId); await api(`/api/acompanhamentos/pendencias/${id}`,{method:'DELETE'}); await render();}
  function bind(){
    $$('[data-pend-toggle]').forEach(b=>b.onclick=()=>{state.collapsed=!state.collapsed; render();});
    $('[data-pend-show-closed]')?.addEventListener('click',()=>{state.showClosed=!state.showClosed; render();});
    $('[data-pend-save]')?.addEventListener('click',save);
    $('[data-pend-clear]')?.addEventListener('click',()=>{clearForm();});
    $$('.pend-plugin-row').forEach(row=>{const id=Number(row.dataset.pendId||0); row.querySelector('[data-pend-action]')?.addEventListener('change',e=>action(id,e.target.dataset.pendAction)); row.querySelector('[data-pend-edit]')?.addEventListener('click',()=>{const p=state.list.find(x=>x.id===id); if(p)fillForm(p);}); row.querySelector('[data-pend-cancel]')?.addEventListener('click',()=>action(id,'cancelar')); row.querySelector('[data-pend-reopen]')?.addEventListener('click',()=>action(id,'reabrir')); row.querySelector('[data-pend-delete]')?.addEventListener('click',()=>del(id));});
  }

  // Build 3992: renderizacao orientada a evento.
  // O detalhe de Acompanhamentos chama este modulo explicitamente; removemos
  // MutationObserver e renders agendados duplicados que varriam o DOM.
  window.AE_renderPendenciasAcompanhamento=render;
  window.AE_PENDENCIAS_STATE=state;
  if(document.readyState==='loading'){
    document.addEventListener('DOMContentLoaded',()=>{ if(isDetailPage()) render(); },{once:true});
  }else if(isDetailPage()){
    render();
  }
})();

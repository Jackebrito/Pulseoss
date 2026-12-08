(function(){
  'use strict';
  const BUILD='3927-acompanhamentos-restore-safe';
  window.AE_ACOMP_REPAIR_BUILD_VERSION=BUILD;
  console.info('ACOMP_REPAIR_BUILD='+BUILD);

  const $=(s,r=document)=>r.querySelector(s);
  const $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
  const plain=v=>String(v||'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,' ').replace(/\s+/g,' ').trim();
  const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const today=()=>new Date().toISOString().slice(0,10);
  const fmtNow=()=>new Date().toLocaleString('pt-BR');

  let editingHistoryIndex=null;
  let lastItemCache=null;

  function humanError(value){
    if(value instanceof Error) return value.message || String(value);
    if(typeof value==='string') return value;
    if(value && typeof value==='object'){
      if(value.detail) return humanError(value.detail);
      if(value.erro) return humanError(value.erro);
      if(value.error) return humanError(value.error);
      if(Array.isArray(value)) return value.map(humanError).filter(Boolean).join('; ') || 'Erro desconhecido.';
      try{return JSON.stringify(value);}catch(_){return String(value);}
    }
    return String(value||'Erro desconhecido.');
  }
  async function api(url, opts){
    const r=await fetch(url,Object.assign({cache:'no-store'},opts||{}));
    const t=await r.text(); let j={};
    try{j=t?JSON.parse(t):{};}catch(_){j={raw:t};}
    if(!r.ok){throw new Error(humanError(j)||t||r.statusText||('HTTP '+r.status));}
    return j;
  }

  function detailTitle(){return plain($('.ae-main h1')?.textContent||'');}
  function selectedId(){return Number(window.__ACOMP_SELECTED_ID||window.__ACOMP_ATIVIDADE_ID||0);}
  async function currentItem(){
    const id=selectedId();
    const title=detailTitle().toLowerCase();
    if(lastItemCache && (Number(lastItemCache.atividade_id||lastItemCache.id||0)===id || String(lastItemCache.projeto||lastItemCache.titulo||'').toLowerCase()===title)) return lastItemCache;
    const data=await api('/api/acompanhamentos/listar?limite=500&_='+Date.now());
    const items=data.items||data.acompanhamentos||data.registros||[];
    let it=null;
    if(id) it=items.find(x=>Number(x.atividade_id||x.id||0)===id);
    if(!it && title) it=items.find(x=>String(x.projeto||x.titulo||'').trim().toLowerCase()===title || String(x.titulo||'').trim().toLowerCase()===title);
    if(!it && window.__ACOMP_SELECTED) it=window.__ACOMP_SELECTED;
    if(!it) throw new Error('Não foi possível identificar o acompanhamento atual.');
    lastItemCache=it;
    return it;
  }
  async function currentAcompId(){const it=await currentItem(); return Number(it.atividade_id||it.id||selectedId()||0);}

  function splitDescricao(desc){
    const box=document.createElement('div'); box.innerHTML=String(desc||'');
    const meta=box.querySelector('[data-acomp-meta="1"]');
    const metaHtml=meta?meta.outerHTML:'';
    if(meta) meta.remove();
    const body=(box.innerHTML||'').trim();
    const segs=body?body.split(/<hr\s*\/?\s*>/i).filter(Boolean):[];
    return {metaHtml,segs};
  }
  function entryHtml({tipo,desc,prox,resp,prazo,header}){
    const h=header||`${fmtNow()} — Jackeline`;
    const extra=[];
    if(prox) extra.push(`<p><strong>Próximo passo:</strong> ${esc(prox)}${prazo?' — Prazo: '+esc(prazo):''}</p>`);
    if(resp) extra.push(`<p><strong>Responsável:</strong> ${esc(resp)}</p>`);
    return `<section class="note-history-entry"><div class="note-history-entry-body"><strong>${esc(h)}</strong><p><span class="badge purple">${esc(tipo||'Atualização geral')}</span></p><div class="acomp-history-text">${esc(desc||'').replace(/\n/g,'<br>')}</div>${extra.join('')}</div></section>`;
  }
  function extractEntryInfo(html){
    const box=document.createElement('div'); box.innerHTML=String(html||'');
    const header=plain(box.querySelector('strong')?.textContent||'');
    const tipo=plain(box.querySelector('.badge')?.textContent||'Atualização geral')||'Atualização geral';
    let txt='';
    const hist=box.querySelector('.acomp-history-text');
    if(hist) txt=hist.innerHTML.replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').trim();
    if(!txt){
      const ps=$$('p',box).map(p=>plain(p.textContent||'')).filter(Boolean).filter(t=>!/^pr[oó]ximo passo/i.test(t)&&!/^respons[aá]vel/i.test(t)&&!/^escopo/i.test(t)&&!/^atualiza/i.test(t));
      txt=ps.join('\n');
    }
    return {header,tipo,desc:txt};
  }
  async function persistDescricao(item,descricao){
    const payload={
      id:item.id||item.atividade_id||0,
      atividade_id:item.atividade_id||item.id||0,
      data:String(item.data||today()).slice(0,10),
      hora_inicio:item.hora_inicio||item.hora||null,
      hora_fim:item.hora_fim||null,
      titulo:item.titulo||item.projeto||detailTitle()||'Acompanhamento',
      projeto:item.projeto||item.titulo||detailTitle()||'Acompanhamento',
      tipo:'Acompanhamento',
      status:item.status||'Em acompanhamento',
      prioridade:item.prioridade||'Média',
      pessoas:item.pessoas||item.responsaveis||'',
      responsaveis:item.responsaveis||item.pessoas||'',
      descricao,
      origem:item.origem||'Agenda Executiva'
    };
    let r;
    try{
      r=await api('/api/acompanhamentos/descricao',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({atividade_id:payload.atividade_id||payload.id,descricao})});
    }catch(primaryError){
      console.warn('Falha na rota dedicada de histórico; tentando salvar acompanhamento completo.', primaryError);
      r=await api('/api/acompanhamentos/salvar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    }
    if(r && r.ok===false) throw new Error(humanError(r)||'Falha ao salvar acompanhamento.');
    const saved=r.item||r.card||r.atividade||Object.assign({},item,{descricao});
    lastItemCache=Object.assign({},item,saved,{descricao});
    window.__ACOMP_SELECTED=lastItemCache;
    window.__ACOMP_SELECTED_ID=Number(lastItemCache.atividade_id||lastItemCache.id||0);
    return lastItemCache;
  }

  function ensureDrawer(){
    let d=$('#acompUpdateDrawer');
    if(d) return d;
    document.body.insertAdjacentHTML('beforeend',`<aside class="acomp-update-drawer hidden" id="acompUpdateDrawer"><div class="acomp-update-panel"><button class="settings-close" id="closeAcompUpdateBtn" type="button">×</button><h2 id="acompUpdateTitle">Nova atualização</h2><p id="acompUpdateSubtitle">Registre atualização, decisão, próximo passo ou risco relacionado a este projeto.</p><label><span>Tipo da atualização</span><select id="auTipo"><option>Atualização geral</option><option>Decisão</option><option>Próximo passo</option><option>Risco / impedimento</option></select></label><label><span>Descrição</span><textarea id="auDesc" rows="8" placeholder="Descreva a atualização..."></textarea></label><label><span>Próximo passo</span><input id="auProximo" placeholder="Qual o próximo passo?"></label><label><span>Responsável</span><input id="auResp" placeholder="Responsável"></label><label><span>Prazo</span><input id="auPrazo" type="date"></label><div class="ae-modal-foot"><button class="btn" id="cancelAcompUpdateBtn" type="button">Cancelar</button><button class="btn primary" id="saveAcompUpdateBtn" type="button">Salvar atualização</button></div></div></aside>`);
    return $('#acompUpdateDrawer');
  }
  function openUpdate(editIdx=null){
    editingHistoryIndex=editIdx;
    const d=ensureDrawer();
    ['auDesc','auProximo','auResp','auPrazo'].forEach(id=>{const el=$('#'+id); if(el) el.value='';});
    $('#auTipo').value='Atualização geral';
    if(editIdx!==null){
      currentItem().then(item=>{
        const {segs}=splitDescricao(item.descricao||'');
        const info=extractEntryInfo(segs[editIdx]||'');
        $('#auTipo').value=info.tipo||'Atualização geral';
        $('#auDesc').value=info.desc||'';
      }).catch(console.warn);
      $('#acompUpdateTitle').textContent='Editar atualização';
      $('#saveAcompUpdateBtn').textContent='Salvar alteração';
    }else{
      $('#acompUpdateTitle').textContent='Nova atualização';
      $('#saveAcompUpdateBtn').textContent='Salvar atualização';
    }
    d.classList.remove('hidden');
  }
  function closeUpdate(){ $('#acompUpdateDrawer')?.classList.add('hidden'); editingHistoryIndex=null; }
  async function saveUpdate(){
    const btn=$('#saveAcompUpdateBtn');
    const desc=String($('#auDesc')?.value||'').trim();
    if(!desc){alert('Informe a descrição da atualização.'); return;}
    if(btn){btn.disabled=true; btn.textContent='Salvando...';}
    try{
      const item=await currentItem();
      const {metaHtml,segs}=splitDescricao(item.descricao||'');
      const tipo=$('#auTipo')?.value||'Atualização geral';
      const prox=String($('#auProximo')?.value||'').trim();
      const resp=String($('#auResp')?.value||'').trim();
      const prazo=String($('#auPrazo')?.value||'').trim();
      if(editingHistoryIndex!==null && editingHistoryIndex>=0){
        const old=extractEntryInfo(segs[editingHistoryIndex]||'');
        segs[editingHistoryIndex]=entryHtml({header:old.header,tipo,desc,prox,resp,prazo});
      }else{
        segs.push(entryHtml({tipo,desc,prox,resp,prazo}));
      }
      const descricao=metaHtml+(segs.length?segs.join('<hr>'):'');
      await persistDescricao(item,descricao);
      closeUpdate();
      location.reload();
    }catch(e){console.error(e); alert('Não foi possível salvar a atualização: '+humanError(e));}
    finally{if(btn){btn.disabled=false; btn.textContent=editingHistoryIndex===null?'Salvar atualização':'Salvar alteração';}}
  }
  async function deleteHistory(idx){
    if(!confirm('Deseja excluir este registro do histórico?')) return;
    try{
      const item=await currentItem();
      const {metaHtml,segs}=splitDescricao(item.descricao||'');
      if(idx<0 || idx>=segs.length) return;
      segs.splice(idx,1);
      await persistDescricao(item,metaHtml+(segs.length?segs.join('<hr>'):''));
      location.reload();
    }catch(e){console.error(e); alert('Não foi possível excluir histórico: '+humanError(e));}
  }

  function pendingFormValues(){
    const get=(...ids)=>{for(const id of ids){const el=$('#'+id); if(el) return String(el.value||'').trim();} return '';};
    return {
      descricao:get('pendPluginDescricao','pendingDescricao'),
      responsavel:get('pendPluginResponsavel','pendingResponsavel'),
      prazo:get('pendPluginPrazo','pendingPrazo'),
      prioridade:get('pendPluginPrioridade','pendingPrioridade')||'Média',
      observacao:get('pendPluginObservacao','pendingObservacao'),
      status:'Aberta'
    };
  }
  function clearPendingForm(){['pendPluginDescricao','pendingDescricao','pendPluginResponsavel','pendingResponsavel','pendPluginPrazo','pendingPrazo','pendPluginObservacao','pendingObservacao'].forEach(id=>{const el=$('#'+id); if(el) el.value='';}); ['pendPluginPrioridade','pendingPrioridade'].forEach(id=>{const el=$('#'+id); if(el) el.value='Média';}); window.__PEND_EDIT_ID=0;}
  async function savePending(){
    const payload=pendingFormValues();
    if(!payload.descricao){alert('Informe a descrição da pendência.'); return;}
    const btn=$('#savePendingBtn')||$('[data-pend-save]');
    if(btn){btn.disabled=true; btn.textContent='Salvando...';}
    try{
      const acompId=await currentAcompId();
      const editId=Number(window.__PEND_EDIT_ID||0);
      const r=await api('/api/acompanhamentos/pendencias/salvar',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(Object.assign({id:editId||0,atividade_id:acompId},payload))});
      if(r.ok===false) throw new Error(r.detail||'Falha ao salvar pendência.');
      clearPendingForm();
      if(window.AE_renderPendenciasAcompanhamento) await window.AE_renderPendenciasAcompanhamento();
      else location.reload();
    }catch(e){console.error(e); alert('Não foi possível salvar a pendência: '+humanError(e));}
    finally{if(btn){btn.disabled=false; btn.textContent='Adicionar pendência';}}
  }
  async function setPendingStatus(id,act){
    try{await api(`/api/acompanhamentos/pendencias/${id}/${act}`,{method:'POST'}); if(window.AE_renderPendenciasAcompanhamento) await window.AE_renderPendenciasAcompanhamento(); else location.reload();}
    catch(e){console.error(e); alert('Não foi possível atualizar a pendência: '+humanError(e));}
  }
  async function deletePending(id){
    if(!confirm('Deseja excluir esta pendência? Use Cancelar quando quiser preservar histórico.')) return;
    try{await api(`/api/acompanhamentos/pendencias/${id}`,{method:'DELETE'}); if(window.AE_renderPendenciasAcompanhamento) await window.AE_renderPendenciasAcompanhamento(); else location.reload();}
    catch(e){console.error(e); alert('Não foi possível excluir a pendência: '+humanError(e));}
  }

  document.addEventListener('click',function(e){
    const back=e.target.closest('#backBtn,[data-acomp-back]');
    if(back){e.preventDefault(); e.stopImmediatePropagation(); window.location.assign('/acompanhamentos?v=3927-acompanhamentos-restore-safe'); return;}
    const t=e.target.closest('button,[data-edit-history],[data-delete-history],[data-pend-save],[data-pend-delete],[data-pend-edit],[data-pend-cancel],[data-pend-reopen]');
    if(!t) return;
    const id=t.id||'';
    if(id==='updateBtn'||id==='updateSideBtn') {e.preventDefault(); e.stopImmediatePropagation(); openUpdate(null); return;}
    if(id==='closeAcompUpdateBtn'||id==='cancelAcompUpdateBtn') {e.preventDefault(); e.stopImmediatePropagation(); closeUpdate(); return;}
    if(id==='saveAcompUpdateBtn') {e.preventDefault(); e.stopImmediatePropagation(); saveUpdate(); return;}
    if(t.matches('[data-edit-history]')){e.preventDefault(); e.stopImmediatePropagation(); openUpdate(Number(t.dataset.editHistory||0)); return;}
    if(t.matches('[data-delete-history]')){e.preventDefault(); e.stopImmediatePropagation(); deleteHistory(Number(t.dataset.deleteHistory||0)); return;}
    if(id==='savePendingBtn'||t.matches('[data-pend-save]')){e.preventDefault(); e.stopImmediatePropagation(); savePending(); return;}
    if(id==='cancelPendingEditBtn'||t.matches('[data-pend-clear]')){e.preventDefault(); e.stopImmediatePropagation(); clearPendingForm(); return;}
    if(t.matches('[data-pend-delete]')||t.matches('[data-delete-pending]')){e.preventDefault(); e.stopImmediatePropagation(); deletePending(Number(t.dataset.pendId||t.dataset.deletePending||t.closest('[data-pend-id]')?.dataset.pendId||0)); return;}
    if(t.matches('[data-pend-edit]')||t.matches('[data-edit-pending]')){e.preventDefault(); e.stopImmediatePropagation(); const row=t.closest('[data-pend-id]'); const idp=Number(t.dataset.editPending||row?.dataset.pendId||0); window.__PEND_EDIT_ID=idp; const title=row?.querySelector('.pend-plugin-title')?.textContent||''; const inputs=pendingFormValues(); const d=$('#pendPluginDescricao')||$('#pendingDescricao'); if(d)d.value=title.trim(); const b=$('#savePendingBtn')||$('[data-pend-save]'); if(b)b.textContent='Salvar pendência'; return;}
    if(t.matches('[data-pend-cancel]')||t.matches('[data-cancel-pending]')){e.preventDefault(); e.stopImmediatePropagation(); setPendingStatus(Number(t.dataset.cancelPending||t.closest('[data-pend-id]')?.dataset.pendId||0),'cancelar'); return;}
    if(t.matches('[data-pend-reopen]')||t.matches('[data-reopen-pending]')){e.preventDefault(); e.stopImmediatePropagation(); setPendingStatus(Number(t.dataset.reopenPending||t.closest('[data-pend-id]')?.dataset.pendId||0),'reabrir'); return;}
  },true);

  document.addEventListener('change',function(e){
    const t=e.target;
    if(t && (t.matches('[data-pend-action]')||t.matches('[data-complete-pending]'))){
      e.preventDefault(); e.stopImmediatePropagation();
      const id=Number(t.dataset.completePending||t.closest('[data-pend-id]')?.dataset.pendId||0);
      const act=t.checked?'concluir':'reabrir';
      setPendingStatus(id,act);
    }
  },true);
})();

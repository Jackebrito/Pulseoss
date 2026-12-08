/* PulseOS WBS v4254 | Hierarquia persistida: marco > atividade > subatividade > tarefa. */
(function(){
 'use strict';
 const state={project:0,projectProgress:null,marcos:[],children:new Map(),open:new Set(),openNodes:new Set(),history:new Map(),historyOpen:new Set(),form:null,loading:false,search:'',filterStatus:'',dateFrom:'',dateTo:'',sortBy:'order',sortDesc:false};
 const icons={
  flag:'<path d="M5 21V5m0 1c4-3 7 3 11 0v10c-4 3-7-3-11 0"/>',
  macro:'<path d="m12 3 9 5-9 5-9-5 9-5Zm-9 9 9 5 9-5M3 16l9 5 9-5"/>',
  sub:'<path d="M3 7a2 2 0 0 1 2-2h6l2 2h6a2 2 0 0 1 2 2v10H3V7Z"/>',
  task:'<rect x="3" y="3" width="18" height="18" rx="2"/><path d="m7 12 3 3 7-7"/>'
 };
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
 const toDate=v=>{let s=String(v||'').slice(0,10);return /^\d{4}-\d\d-\d\d$/.test(s)?s.slice(8)+'/'+s.slice(5,7)+'/'+s.slice(0,4):'—';};
 const today=()=>{const d=new Date();return [d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');};
 const acompId=()=>Number((window.AE_CURRENT_ACOMPANHAMENTO||{}).id||(window.AE_CURRENT_ACOMPANHAMENTO||{}).atividade_id||window.__ACOMP_SELECTED_ID||0);
 const label={1:'Atividade',2:'Subatividade',3:'Tarefa'};
 const roleLabel=level=>label[level]||'Atividade';
 const rowStatus=s=>(s==='Concluído'||s==='Concluída')?'done':s==='Em andamento'?'doing':s==='Pausado'?'waiting':'pending';
 const statusText=s=>(s==='A fazer'?'Planejada':s==='Concluído'?'Concluída':s||'Planejada');
 const dateWarn=a=>a.data_fim&&String(a.data_fim).slice(0,10)<today()&&!['Concluído','Concluída'].includes(a.status);
 const badge=s=>`<span class="wbs-status ${rowStatus(s)}">${rowStatus(s)==='done'?'✓':rowStatus(s)==='doing'?'▷':rowStatus(s)==='waiting'?'◷':'◌'} ${esc(statusText(s))}</span>`;
 const priority=s=>s?`<span class="wbs-priority ${s==='Alta'||s==='Crítica'?'high':'normal'}">${s==='Alta'||s==='Crítica'?'⌃':'='} ${esc(s)}</span>`:'<span class="wbs-muted">—</span>';
 const safeId=n=>Number(n)||0;
 async function api(url,options){const r=await fetch(url,Object.assign({cache:'no-store'},options||{}));let d={};try{d=await r.json();}catch(_){}if(!r.ok)throw Error(d.detail||d.message||`Erro HTTP ${r.status}`);return d;}
 const json=(method,data)=>({method,headers:{'Content-Type':'application/json'},body:JSON.stringify(data)});
 const getNodes=marcoId=>state.children.get(Number(marcoId))||[];
 function nodesUnder(marcoId,parentId){return getNodes(marcoId).filter(x=>safeId(x.parent_id)===safeId(parentId));}
 function visibleNodeCount(mid,parentId){return nodesUnder(mid,parentId).length;}
 function progress(mid,parent){const children=nodesUnder(mid,parent);if(!children.length)return null;let count=0,total=0;function walk(pid){for(const c of nodesUnder(mid,pid)){const nested=nodesUnder(mid,c.id);if(nested.length)walk(c.id);else {total++;if(rowStatus(c.status)==='done')count++;}}}walk(parent);return total?{completed:count,total,percent:Math.round(count/total*100)}:null;}
 function linkProgress(p){return p?`<div class="wbs-progress" data-progress-band="${p.percent===100?'done':p.percent>=50?'mid':p.percent>0?'low':'zero'}"><span>${p.percent}%</span><i><b style="width:${p.percent}%"></b></i></div>`:'<span class="wbs-muted">—</span>';}
 function icon(l){const kind=l===0?'flag':l===1?'macro':l===2?'sub':'task';return `<span class="wbs-node-icon ${kind}" aria-hidden="true"><svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">${icons[kind]}</svg></span>`;}
 function tableHead(){return `<div class="wbs-columns"><span>Estrutura / Entrega</span><span>Status</span><span>Prioridade</span><span>Responsável</span><span>Período</span><span>Progresso</span><span>Ações</span></div>`;}
 function makeRow(node,mid,level,number){
  const isMarco=level===0,id=safeId(node.id),opened=level===0?state.open.has(id):state.openNodes.has(id),count=level===0?(state.children.has(id)?visibleNodeCount(id,0):null):visibleNodeCount(mid,id);
  const p=isMarco?(node.progresso_eap?.percentual==null?null:{percent:node.progresso_eap.percentual}):(level<3?progress(mid,id):null)||{percent:rowStatus(node.status)==='done'?100:0};
  const name=isMarco?node.marco:node.titulo,iconHtml=icon(level);
  const menuTarget=isMarco?`data-wbs-expand-marco="${id}"`:`data-wbs-expand-node="${id}" data-mid="${mid}"`;
  const code=number,subtitle=isMarco?`${count===null?(node.atividades_total||0)+' itens vinculados':count+' atividade'+(count===1?'':'s')}`:level===1?`${count} subatividade${count===1?'':'s'}`:level===2?`${count} tarefa${count===1?'':'s'}`:'Ação executável';
  const toggle=level<3?`<button type="button" class="wbs-toggle" ${menuTarget} aria-expanded="${opened}" aria-label="${opened?'Recolher':'Expandir'} ${esc(name)}">${opened?'⌄':'›'}</button>`:'<span class="wbs-toggle-placeholder"></span>';
  const add=opened&&level<3?`<button type="button" class="wbs-add-child" data-wbs-create="${level+1}" data-wbs-marco="${isMarco?id:mid}" data-wbs-parent="${isMarco?0:id}" title="Criar ${roleLabel(level+1).toLowerCase()}">+ ${roleLabel(level+1)}</button>`:'';
  let editBtn=isMarco?`<button type="button" data-wbs-edit-marco="${id}">Editar</button>`:`<button type="button" data-wbs-edit-node="${id}" data-mid="${mid}">Editar</button>`;
  const histBtn=isMarco?`<button type="button" data-wbs-history="${id}">Histórico</button>`:'';
  const deleteBtn=isMarco?`<button type="button" class="wbs-danger" data-wbs-delete-marco="${id}">Excluir</button>`:`<button type="button" class="wbs-danger" data-wbs-delete-node="${id}" data-mid="${mid}">Excluir</button>`;
  const actions=`<div class="wbs-actions">${add}<details class="wbs-actions-menu"><summary aria-label="Mais ações para ${esc(name)}" title="Mais ações">⋮</summary><div>${editBtn}${histBtn}${deleteBtn}</div></details></div>`;
  return `<div class="wbs-unit level-${level}"><div class="wbs-entry${opened?' is-open':''}" style="--depth:${level}">
   <div class="wbs-identity">${toggle}${iconHtml}<div class="wbs-title-text"><strong><span class="wbs-number">${esc(code)}</span> ${esc(name)}</strong><small>${esc(isMarco?'Marco':roleLabel(level))} · ${esc(subtitle)}</small></div></div>
   <div>${badge(node.status)}${dateWarn(node)?'<span class="wbs-late">Prazo vencido</span>':''}</div><div>${isMarco?'<span class="wbs-muted">—</span>':priority(node.prioridade)}</div>
   <div class="wbs-owner">${esc(isMarco?'—':node.responsavel||'Não definido')}</div>
   <div class="wbs-dates">${toDate(node.data_inicio)} <span>—</span> ${toDate(node.data_fim)}${isMarco?`<small class="wbs-baseline" data-variance="${node.desvio_dias>0?'late':'other'}">Baseline: ${toDate(node.data_fim_original)} · ${node.desvio_dias==null?'Sem comparação':`${node.desvio_dias>0?'+':''}${node.desvio_dias} d`}</small>`:''}</div>
   <div>${linkProgress(p)}</div>${actions}</div>
   ${state.form&&state.form.anchor===`${level}-${id}`?formHtml():''}
   ${opened?`<div class="wbs-branch">${level<3?(isMarco?renderChildren(id,0,number):renderChildren(mid,id,number)):''}${level<3?`<button type="button" class="wbs-insert-inline" data-wbs-create="${level+1}" data-wbs-marco="${isMarco?id:mid}" data-wbs-parent="${isMarco?0:id}">＋ ${level===0?'Adicionar atividade a este marco':level===1?'Adicionar subatividade': 'Adicionar tarefa'}</button>`:''}</div>`:''}
   ${isMarco&&state.historyOpen.has(id)?historyHtml(id):''}</div>`;
 }
 // Rendering depth derives from the code / parent chain (not from the permanent database ID).
 function renderChildren(mid,parent,code){const rows=nodesUnder(mid,parent);const level=code.split('.').length;return rows.map((r,i)=>makeRow(r,mid,level,`${code}.${i+1}`)).join('')||'<p class="wbs-empty-branch">Nenhum item cadastrado neste nível.</p>';}
 function historyHtml(id){const arr=state.history.get(id);return `<div class="wbs-hist"><strong>Histórico de reprogramações</strong>${!arr?'<p>Carregando...</p>':arr.length?arr.map(h=>`<p>${esc(toDate(h.data_fim_anterior))} → ${esc(toDate(h.data_fim_nova))}: ${esc(h.justificativa)}</p>`).join(''):'<p>Nenhum replanejamento registrado.</p>'}</div>`;}
 function selectOptions(values,selected){return values.map(x=>`<option value="${esc(x)}" ${x===selected?'selected':''}>${esc(statusText(x))}</option>`).join('');}
 function formHtml(){const f=state.form,rec=f.record||{},marco=f.level===0,edit=!!rec.id;const parentLabel=f.level===0?'Projeto':f.level===1?'Marco':f.level===2?'Atividade':'Subatividade';
  const parentName=f.level===0?(window.AE_CURRENT_ACOMPANHAMENTO||{}).titulo||'Projeto atual':f.level===1?(state.marcos.find(x=>safeId(x.id)===f.marcoId)||{}).marco:(getNodes(f.marcoId).find(x=>safeId(x.id)===f.parentId)||{}).titulo;
  return `<form class="wbs-form" data-wbs-form><div class="wbs-form-title"><div><strong>${edit?'Editar': 'Nova'} ${marco?'marco':roleLabel(f.level).toLowerCase()}</strong><small>Vinculado a ${esc(parentLabel)}: ${esc(parentName||'Projeto atual')}</small></div><button type="button" data-wbs-cancel aria-label="Fechar formulário">✕</button></div><div class="wbs-form-grid">
    <label class="wide">Título *<input maxlength="180" name="title" required placeholder="Ex.: ${marco?'Planejamento':f.level===1?'Desenvolvimento':f.level===2?'Definição do escopo':'Preparar documento'}" value="${esc(marco?rec.marco:rec.titulo)}"></label>
    <label>Status<select name="status">${selectOptions(['A fazer','Em andamento','Concluído','Pausado'],rec.status||'A fazer')}</select></label>
    ${marco?'':`<label>Prioridade<select name="prioridade">${selectOptions(['Baixa','Média','Alta','Crítica'],rec.prioridade||'Média')}</select></label><label>Responsável<input name="responsavel" maxlength="140" value="${esc(rec.responsavel)}" placeholder="Nome ou equipe"></label>`}
    <label>Início<input type="date" name="data_inicio" value="${esc(rec.data_inicio||'')}"></label><label>Fim<input type="date" name="data_fim" value="${esc(rec.data_fim||'')}"></label>
    ${marco&&edit?`<label class="wide" data-wbs-justification-wrap hidden>Justificativa para alterar o prazo *<textarea name="justificativa" rows="2" placeholder="Explique o motivo do replanejamento"></textarea></label>`:''}
    </div><div class="wbs-form-footer"><span>Os IDs técnicos permanecem preservados no banco de dados.</span><div><button type="button" class="wbs-cancel" data-wbs-cancel>Cancelar</button><button type="submit" class="wbs-primary">${edit?'Salvar alterações':'Salvar '+(marco?'marco':roleLabel(f.level).toLowerCase())}</button></div></div></form>`;
 }
 function render(){const slot=document.getElementById('milestonesSection');if(!slot)return;
  const keptForm=slot.querySelector('[data-wbs-form]');const draft=keptForm&&state.form?Object.fromEntries(new FormData(keptForm)):null;
  const list=state.marcos.filter(m=>{
   const term=!state.search||String(m.marco||'').toLowerCase().includes(state.search.toLowerCase())||getNodes(m.id).some(n=>String(n.titulo||'').toLowerCase().includes(state.search.toLowerCase()));
   const status=!state.filterStatus||(state.filterStatus==='Atrasado'?dateWarn(m):m.status===state.filterStatus);
   const due=String(m.data_fim||'').slice(0,10);
   const range=(!state.dateFrom||due>=state.dateFrom)&&(!state.dateTo||due<=state.dateTo);
   return term&&status&&range;
  });
  if(state.sortBy==='due')list.sort((a,b)=>(String(a.data_fim||'9999').localeCompare(String(b.data_fim||'9999')))*(state.sortDesc?-1:1));
  if(state.sortBy==='order'&&state.sortDesc)list.reverse();
  slot.innerHTML=`<section id="pulseWbs" class="wbs-shell"><header class="wbs-top"><div class="wbs-heading"><span class="wbs-logo">☷</span><div><h2>Estrutura do Projeto <span>(WBS)</span></h2><p>Marcos, atividades, subatividades e tarefas organizados por nível.</p></div></div><div class="wbs-top-actions"><label class="wbs-search">⌕ <input type="search" data-wbs-search placeholder="Buscar na estrutura..." value="${esc(state.search)}" aria-label="Buscar marcos e atividades"></label><button type="button" class="wbs-primary" data-wbs-new-marco>＋ Novo marco</button></div></header><details class="wbs-tools" ${state.toolsOpen?'open':''}><summary>⚙ Filtros e ordenação</summary><div class="wbs-tools-inner"><label>Status<select data-wbs-filter="status">${[['','Todos'],['A fazer','Planejada'],['Em andamento','Em andamento'],['Concluído','Concluída'],['Pausado','Pausado'],['Atrasado','Atrasado']].map(([v,l])=>`<option value="${esc(v)}" ${v===state.filterStatus?'selected':''}>${l}</option>`).join('')}</select></label><label>Prazo de<input type="date" data-wbs-filter="from" value="${esc(state.dateFrom)}"></label><label>Prazo até<input type="date" data-wbs-filter="to" value="${esc(state.dateTo)}"></label><label>Ordenação<select data-wbs-filter="sort"><option value="order" ${state.sortBy==='order'?'selected':''}>Ordem da estrutura</option><option value="due" ${state.sortBy==='due'?'selected':''}>Data da entrega</option></select></label><button type="button" data-wbs-direction>${state.sortDesc?'↓ Decrescente':'↑ Crescente'}</button><button type="button" data-wbs-clear>Limpar</button></div></details><div class="wbs-helper">Clique na seta <b>›</b> de um marco ou atividade para visualizar seus itens e habilitar a inclusão no nível seguinte.</div><div class="wbs-overview"><span>Progresso do projeto: <b>${state.projectProgress?.percentual==null?'—':state.projectProgress.percentual+'%'}</b></span><span>⚑ <b>${state.marcos.length}</b> marco${state.marcos.length===1?'':'s'}</span><span>▱ <b>${Array.from(state.children.values()).flat().filter(n=>!safeId(n.parent_id)).length}</b> atividades</span><span>▢ subatividades</span><span>☑ tarefas</span></div>${tableHead()}<div class="wbs-list">${state.loading?'<div class="wbs-placeholder">Carregando estrutura...</div>':list.length?list.map(m=>makeRow(m,safeId(m.id),0,`${state.marcos.indexOf(m)+1}`)).join(''):'<div class="wbs-placeholder">Nenhum marco encontrado. Clique em “Novo marco” para começar.</div>'}</div>${state.form&&state.form.anchor==='top'?formHtml():''}</section>`;
  if(draft){const next=slot.querySelector('[data-wbs-form]');if(next){for(const [key,value] of Object.entries(draft)){const el=next.elements.namedItem(key);if(el&&typeof el.value==='string')el.value=value;}}}
  updateJustification();
 }
 function updateJustification(){const form=document.querySelector('#pulseWbs [data-wbs-form]');if(!form||!state.form||state.form.level!==0||!state.form.record?.id)return;const wrap=form.querySelector('[data-wbs-justification-wrap]');if(wrap)wrap.hidden=form.elements.data_fim.value===String(state.form.record.data_fim||'');}
 async function load(){const id=acompId();if(!id)return;state.loading=true;render();try{const d=await api(`/api/acompanhamentos/${id}/marcos?_=${Date.now()}`);if(state.project!==id)return;state.marcos=d.items||[];state.projectProgress=d.progresso_eap||null;const valid=new Set(state.marcos.map(m=>safeId(m.id)));for(const key of state.children.keys())if(!valid.has(key))state.children.delete(key);const opened=Array.from(state.open).filter(x=>valid.has(x));await Promise.all(opened.map(mid=>loadChildren(mid,true)));}catch(e){console.error(e);showError(e.message);}finally{state.loading=false;render();}}
 async function loadChildren(mid,force){mid=safeId(mid);if(!force&&state.children.has(mid))return;const d=await api(`/api/acompanhamentos/marcos/${mid}/atividades?_=${Date.now()}`);state.children.set(mid,d.items||[]);}
 function showError(m){alert(m||'Não foi possível completar a operação.');}
 function makeForm(level,mid,parent,record,anchor){state.form={level,marcoId:mid,parentId:parent,record:record||null,anchor};render();const form=document.querySelector('#pulseWbs [data-wbs-form]');form?.querySelector('[name=title]')?.focus();}
 async function save(form){const f=state.form;if(!f)return;const data=Object.fromEntries(new FormData(form));const title=(data.title||'').trim();if(!title){showError('Informe um título.');return;}if(data.data_inicio&&data.data_fim&&data.data_fim<data.data_inicio){showError('A data final não pode ser anterior à inicial.');return;}
  const rec=f.record||{},edit=!!rec.id,mid=f.marcoId;const btn=form.querySelector('[type=submit]');btn.disabled=true;
  try{if(f.level===0){const payload={marco:title,status:data.status,data_inicio:data.data_inicio,data_fim:data.data_fim,justificativa_reprogramacao:data.justificativa||''};if(edit&&rec.data_fim&&rec.data_fim!==data.data_fim&&!payload.justificativa_reprogramacao){showError('Informe a justificativa do replanejamento.');return;}await api(edit?`/api/acompanhamentos/marcos/${rec.id}`:`/api/acompanhamentos/${acompId()}/marcos`,json(edit?'PUT':'POST',payload));window.AE_invalidateAcompanhamentoDashboard?.(acompId());state.history.delete(safeId(rec.id));state.historyOpen.delete(safeId(rec.id));state.form=null;await load();}
  else{const payload={titulo:title,status:data.status,prioridade:data.prioridade,responsavel:data.responsavel,data_inicio:data.data_inicio,data_fim:data.data_fim,parent_id:f.parentId};await api(edit?`/api/acompanhamentos/marcos/atividades/${rec.id}`:`/api/acompanhamentos/marcos/${mid}/atividades`,json(edit?'PUT':'POST',payload));window.AE_invalidateAcompanhamentoDashboard?.(acompId());state.form=null;await load();}}
  catch(e){showError(e.message);}finally{btn.disabled=false;}}
 async function removeMar(mid){const m=state.marcos.find(x=>safeId(x.id)===mid);if(!confirm(`Excluir o marco “${m?.marco||''}”? Esta ação poderá afetar as atividades vinculadas.`))return;try{await api(`/api/acompanhamentos/marcos/${mid}`,{method:'DELETE'});window.AE_invalidateAcompanhamentoDashboard?.(acompId());state.open.delete(mid);state.children.delete(mid);await load();}catch(e){showError(e.message);}}
 async function removeNode(mid,id){const n=getNodes(mid).find(x=>safeId(x.id)===id);if(!confirm(`Excluir “${n?.titulo||''}”?`))return;try{await api(`/api/acompanhamentos/marcos/atividades/${id}`,{method:'DELETE'});window.AE_invalidateAcompanhamentoDashboard?.(acompId());await load();}catch(e){showError(e.message);}}
 document.addEventListener('click',async e=>{const btn=e.target.closest('#pulseWbs button, #pulseWbs .wbs-actions-menu button');if(!btn)return;
  if(btn.hasAttribute('data-wbs-clear')){state.filterStatus='';state.dateFrom='';state.dateTo='';state.sortBy='order';state.sortDesc=false;render();return;}
  if(btn.hasAttribute('data-wbs-direction')){state.sortDesc=!state.sortDesc;render();return;}
  if(btn.hasAttribute('data-wbs-new-marco')){makeForm(0,0,0,null,'top');return;}
  if(btn.hasAttribute('data-wbs-cancel')){state.form=null;render();return;}
  if(btn.hasAttribute('data-wbs-expand-marco')){const id=safeId(btn.dataset.wbsExpandMarco);if(state.open.has(id)){state.open.delete(id);state.form=null;render();}else{state.open.add(id);render();try{await loadChildren(id,false);render();}catch(err){showError(err.message);}}return;}
  if(btn.hasAttribute('data-wbs-expand-node')){const id=safeId(btn.dataset.wbsExpandNode);if(state.openNodes.has(id)){state.openNodes.delete(id);state.form=null;}else state.openNodes.add(id);render();return;}
  if(btn.hasAttribute('data-wbs-create')){let level=safeId(btn.dataset.wbsCreate),mid=safeId(btn.dataset.wbsMarco),pid=safeId(btn.dataset.wbsParent);let anchor=level===1?`0-${mid}`:`${level-1}-${pid}`;makeForm(level,mid,pid,null,anchor);return;}
  if(btn.hasAttribute('data-wbs-edit-marco')){const id=safeId(btn.dataset.wbsEditMarco);makeForm(0,0,0,state.marcos.find(x=>safeId(x.id)===id),`0-${id}`);return;}
  if(btn.hasAttribute('data-wbs-edit-node')){const id=safeId(btn.dataset.wbsEditNode),mid=safeId(btn.dataset.mid);const n=getNodes(mid).find(x=>safeId(x.id)===id);if(!n)return;let depth=1,p=safeId(n.parent_id);while(p&&depth<3){depth++;p=safeId(getNodes(mid).find(x=>safeId(x.id)===p)?.parent_id);}makeForm(depth,mid,safeId(n.parent_id),n,`${depth}-${id}`);return;}
  if(btn.hasAttribute('data-wbs-delete-marco')){await removeMar(safeId(btn.dataset.wbsDeleteMarco));return;}
  if(btn.hasAttribute('data-wbs-delete-node')){await removeNode(safeId(btn.dataset.mid),safeId(btn.dataset.wbsDeleteNode));return;}
  if(btn.hasAttribute('data-wbs-history')){const id=safeId(btn.dataset.wbsHistory);if(state.historyOpen.has(id))state.historyOpen.delete(id);else{state.historyOpen.add(id);try{const d=await api(`/api/acompanhamentos/marcos/${id}/reprogramacoes`);state.history.set(id,d.items||[]);}catch(e){showError(e.message);}}render();return;}
 });
 document.addEventListener('submit',async e=>{const form=e.target.closest('#pulseWbs [data-wbs-form]');if(!form)return;e.preventDefault();await save(form);});
 document.addEventListener('change',e=>{
  if(e.target.matches('#pulseWbs [name=data_fim]'))updateJustification();
  if(e.target.matches('#pulseWbs [data-wbs-filter]')){const k=e.target.dataset.wbsFilter;
   if(k==='status')state.filterStatus=e.target.value;
   if(k==='from')state.dateFrom=e.target.value;
   if(k==='to')state.dateTo=e.target.value;
   if(k==='sort')state.sortBy=e.target.value;
   render();}
 });
 document.addEventListener('toggle',e=>{if(e.target.matches('#pulseWbs .wbs-tools'))state.toolsOpen=e.target.open;},true);
 document.addEventListener('input',e=>{if(e.target.matches('#pulseWbs [data-wbs-search]')){const el=e.target;state.search=el.value;const pos=el.selectionStart;render();const next=document.querySelector('#pulseWbs [data-wbs-search]');next?.focus();if(pos!==null)next?.setSelectionRange(pos,pos);}});
 window.AE_renderMarcosAcompanhamento=async function(){const id=acompId();if(state.project!==id){state.project=id;state.marcos=[];state.projectProgress=null;state.children.clear();state.open.clear();state.openNodes.clear();state.history.clear();state.historyOpen.clear();state.form=null;state.search='';}await load();};
 window.AE_MARCOS_BUILD='4254-wbs-contextual';
})();

/* PulseOS V4230 - Central de Contatos: backend persistente, sem dados simulados em producao. */
(function(){
'use strict';
const root=document.getElementById('app'); if(!root)return;
const esc=v=>String(v??'').replace(/[&<>"']/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[x]));
const norm=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
const initials=v=>String(v||'').split(/\s+/).filter(Boolean).slice(0,2).map(p=>p[0]).join('').toUpperCase()||'CT';
const $=(s,node=document)=>node.querySelector(s);
const state={companies:[],metrics:{},selected:null,admin:false,includeInactive:false,search:'',filial:'',type:'',service:'',fav:false,duty:false,busy:false};
async function api(url, options={}){
  let response;
  try{response=await fetch(url,{credentials:'same-origin',cache:'no-store',...options,headers:{...(options.body?{'Content-Type':'application/json'}:{}),...(options.headers||{})}})}
  catch(_){throw new Error('Sem conexão com o servidor. Verifique a internet e tente novamente.')}
  const data=await response.json().catch(()=>({detail:'Resposta inesperada do servidor.'}));
  if(!response.ok){if(response.status===401){location.href='/login?next=/contatos';throw new Error('Sessão expirada.')}
    const msg=typeof data.detail==='string'?data.detail:(Array.isArray(data.detail)?'Verifique os campos informados.':'Não foi possível completar a operação.'); throw new Error(msg)}
  return data;
}
function renderShell(){
  const nav=window.AE&&typeof window.AE.nav==='function'?window.AE.nav('contatos'):'<aside class="ae-sidebar"><a href="/">PulseOS</a></aside>';
  root.innerHTML=`<div class="ae-app contacts-app">${nav}<main class="ae-main contacts-page">
    <header class="ct-header"><div><p class="ct-kicker">Diretório de parceiros</p><h1>Central de Contatos</h1><p>Encontre rapidamente quem atende cada filial, a origem dos fornecedores e os canais de comunicação.</p></div>
    <div class="ct-actions"><button type="button" class="ct-btn" id="ctRefresh">↻ Atualizar</button><button type="button" class="ct-btn" id="ctExport" hidden>⇩ Exportar CSV</button><button type="button" class="ct-btn ct-btn-primary" id="ctNew" hidden>+ Novo cadastro</button></div></header>
    <div class="ct-message" id="ctMessage" role="status" aria-live="polite"></div>
    <section class="ct-stats" aria-label="Indicadores dos contatos">
     <div class="ct-stat"><span class="ct-stat-icon">▣</span><div><b id="ctCompanyCount">—</b><small>Cadastros ativos</small></div></div>
     <div class="ct-stat"><span class="ct-stat-icon green">☏</span><div><b id="ctPersonCount">—</b><small>Pessoas de contato</small></div></div>
     <div class="ct-stat"><span class="ct-stat-icon">⌖</span><div><b id="ctBranchCount">—</b><small>Filiais atendidas</small></div></div>
     <div class="ct-stat"><span class="ct-stat-icon green">★</span><div><b id="ctFavCount">—</b><small>Meus favoritos</small></div></div>
    </section>
    <div class="ct-columns"><section class="ct-panel" aria-label="Lista de empresas"><div class="ct-panel-header"><div><h2>Fornecedores, prestadores e colaboradores</h2><p>Pesquise por empresa, pessoa, cidade, serviço ou telefone.</p></div><button class="ct-link" id="ctClear" type="button">Limpar filtros</button></div>
    <div class="ct-filters"><label class="ct-search"><span aria-hidden="true">⌕</span><input id="ctSearch" type="search" autocomplete="off" placeholder="Buscar contato, empresa, filial ou serviço..." aria-label="Buscar contatos"></label>
     <div class="ct-filter-grid"><label class="ct-field">Filial atendida<select id="ctBranch"><option value="">Todas as filiais</option></select></label>
     <label class="ct-field">Tipo de vínculo<select id="ctType"><option value="">Todos os tipos</option><option>Fornecedor</option><option>Prestador</option><option>Ambos</option><option>Colaborador</option></select></label>
     <label class="ct-field">Serviço / especialidade<select id="ctService"><option value="">Todos os serviços</option></select></label></div>
     <div class="ct-filter-chips"><button type="button" class="ct-chip" id="ctOnlyFav" aria-pressed="false">★ Favoritos</button><button type="button" class="ct-chip" id="ctOnlyDuty" aria-pressed="false">● Plantão / urgência</button>
       <label class="ct-check ct-hidden" id="ctInactiveLabel"><input type="checkbox" id="ctShowInactive"> Mostrar inativos</label></div>
    </div><div class="ct-filter-count" id="ctFilterCount">Carregando diretório...</div><div class="ct-cards" id="ctCards"></div></section>
    <section class="ct-panel ct-detail" aria-label="Detalhes da empresa"><div class="ct-panel-header"><div><h2>Ficha do parceiro</h2><p>Origem, filiais atendidas e canais de contato.</p></div><span class="ct-top-progress" id="ctSelectedHint">Selecione um cadastro</span></div><div id="ctDetails" class="ct-detail-inner"></div></section></div>
    <div class="ct-overlay ct-hidden" id="ctModal" aria-hidden="true"><div class="ct-dialog" role="dialog" aria-modal="true" aria-labelledby="ctDialogTitle"><div class="ct-dialog-head"><h2 id="ctDialogTitle">Cadastro</h2><button type="button" class="ct-btn ct-btn-small" data-act="close">✕ Fechar</button></div><form id="ctForm"><div class="ct-form" id="ctFormBody"></div><div class="ct-dialog-foot"><button type="button" class="ct-btn" data-act="close">Cancelar</button><button type="submit" class="ct-btn ct-btn-primary" id="ctFormSave">Salvar cadastro</button></div></form></div></div>
    <div class="ct-overlay ct-hidden" id="ctAccount" aria-hidden="true"><div class="ct-dialog" role="dialog" aria-modal="true" aria-labelledby="ctAccountTitle"><div class="ct-dialog-head"><h2 id="ctAccountTitle">Conta e sessão</h2><button type="button" class="ct-btn ct-btn-small" data-act="close-account">✕</button></div><div class="ct-form"><p>O tema é alterado exclusivamente no menu lateral do PulseOS.</p><a class="ct-btn" href="/logout">Sair do sistema</a></div></div></div>
   </main></div>`;
}
function message(text='',error=false){const el=$('#ctMessage');if(!el)return;el.textContent=text;el.classList.toggle('error',!!error)}
function showMetrics(){const m=state.metrics;$('#ctCompanyCount').textContent=m.empresas??0;$('#ctPersonCount').textContent=m.pessoas??0;$('#ctBranchCount').textContent=m.filiais??0;$('#ctFavCount').textContent=m.favoritos??0}
function options(){
 const branches=[...new Set(state.companies.flatMap(c=>c.filiais||[]))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 const services=[...new Set(state.companies.map(c=>c.especialidade).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
 const b=$('#ctBranch'),s=$('#ctService');const oldB=state.filial,oldS=state.service;
 b.innerHTML='<option value="">Todas as filiais</option>'+branches.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
 s.innerHTML='<option value="">Todos os serviços</option>'+services.map(x=>`<option value="${esc(x)}">${esc(x)}</option>`).join('');
 if(branches.includes(oldB))b.value=oldB;else{b.value='';state.filial=''}
 if(services.includes(oldS))s.value=oldS;else{s.value='';state.service=''}
}
function visible(){const text=norm(state.search).trim();return state.companies.filter(c=>{
 if(!state.includeInactive&&!c.ativo || state.fav&&!c.favorito || state.duty&&!c.plantao)return false;
 if(state.filial&&!c.filiais.includes(state.filial))return false;
 if(state.type&&c.tipo!==state.type)return false;
 if(state.service&&c.especialidade!==state.service)return false;
 const people=(c.pessoas||[]).filter(p=>p.ativo||state.includeInactive);
 const corpus=[c.nome,c.tipo,c.especialidade,c.cidade,c.uf,c.observacoes,...c.filiais,...people.flatMap(p=>[p.nome,p.funcao,p.telefone,p.whatsapp,p.email])].join(' ');
 return !text||norm(corpus).includes(text);
 })}
function safePhone(raw){const s=String(raw||'');return /^\+?[\d() .-]{8,32}$/.test(s)&&/\d{8,15}/.test(s.replace(/\D/g,''))?s.replace(/[^\d+]/g,''):''}
function telUrl(raw){const tel=safePhone(raw);return tel?'tel:'+tel:''}
function waUrl(raw){let digits=String(raw||'').replace(/\D/g,'');if(digits.length===10||digits.length===11)digits='55'+digits;return digits.length>=11&&digits.length<=15?'https://wa.me/'+digits:''}
function emailUrl(raw){const s=String(raw||'').trim();return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s)?'mailto:'+encodeURIComponent(s).replace('%40','@'):''}
function renderCards(){
 const rows=visible();if(!rows.some(c=>c.id===state.selected))state.selected=rows[0]?.id??null;
 $('#ctFilterCount').innerHTML=`Exibindo <strong>${rows.length}</strong> de <strong>${state.companies.length}</strong> cadastros carregados`+(state.metrics.truncado?' • Limite de 5.000 registros atingido.':'');
 $('#ctCards').innerHTML=rows.map(c=>{
 const contacts=(c.pessoas||[]).filter(p=>p.ativo);const contactIcons=[contacts.some(p=>p.whatsapp)?'WhatsApp':null,contacts.some(p=>p.telefone)?'Telefone':null,contacts.some(p=>p.email)?'E-mail':null].filter(Boolean);
 return `<article class="ct-card" data-company="${c.id}" role="button" tabindex="0" aria-selected="${c.id===state.selected}" aria-label="Abrir ficha de ${esc(c.nome)}"><div class="ct-card-top"><div class="ct-avatar">${esc(initials(c.nome))}</div><div class="ct-card-title"><h3>${esc(c.nome)}</h3><div class="ct-tags"><span class="ct-tag">${esc(c.tipo)}</span>${c.especialidade?`<span class="ct-tag">${esc(c.especialidade)}</span>`:''}${c.plantao?'<span class="ct-tag duty">Plantão</span>':''}${!c.ativo?'<span class="ct-tag inactive">Inativo</span>':''}</div></div><button type="button" class="ct-fav" data-act="fav" data-id="${c.id}" aria-label="${c.favorito?'Remover favorito':'Adicionar favorito'}" aria-pressed="${!!c.favorito}" title="Favorito">${c.favorito?'★':'☆'}</button></div><div class="ct-card-meta"><span>⌖ ${esc([c.cidade,c.uf].filter(Boolean).join(' / ')||'Origem não informada')}</span><span>◫ ${c.filiais.length} filial(is)</span><span>♙ ${contacts.length} contato(s)</span></div><div class="ct-card-foot"><span class="ct-branches" title="${esc(c.filiais.join(', '))}">${esc(c.filiais.join(' · ')||'Filiais não informadas')}</span><span class="ct-chan-icons" title="${esc(contactIcons.join(' / '))}">${contactIcons.map(x=>x==='WhatsApp'?'◉':x==='Telefone'?'☎':'✉').join(' ')}</span></div></article>`
 }).join('')||'<div class="ct-empty"><strong>Nenhum cadastro encontrado</strong>Altere a busca ou limpe os filtros para visualizar outros resultados.</div>';
 renderDetails();
}
function renderDetails(){const c=state.companies.find(c=>c.id===state.selected);const slot=$('#ctDetails');
 if(!c){slot.innerHTML='<div class="ct-empty"><strong>Selecione um cadastro</strong>As pessoas e os canais de contato aparecerão aqui.</div>';$('#ctSelectedHint').textContent='Nenhuma seleção';return;}
 $('#ctSelectedHint').textContent='ID '+c.id;
 const people=(c.pessoas||[]).filter(p=>p.ativo||state.includeInactive);
 slot.innerHTML=`<div class="ct-detail-head"><span class="ct-avatar">${esc(initials(c.nome))}</span><div class="ct-detail-title"><h2>${esc(c.nome)}</h2><p>⌖ ${esc([c.cidade,c.uf].filter(Boolean).join(' / ')||'Origem não informada')}</p><div class="ct-tags" style="margin-top:9px"><span class="ct-tag">${esc(c.tipo)}</span>${c.plantao?'<span class="ct-tag duty">Plantão / urgência</span>':''}${!c.ativo?'<span class="ct-tag inactive">Cadastro inativo</span>':''}</div></div></div>
 ${state.admin?`<div class="ct-detail-actions"><button type="button" class="ct-btn ct-btn-small" data-act="company-edit" data-id="${c.id}">Editar cadastro</button><button type="button" class="ct-btn ct-btn-small" data-act="person-new" data-id="${c.id}" ${!c.ativo?'disabled':''}>+ Adicionar contato</button><button type="button" class="ct-btn ct-btn-small ${c.ativo?'ct-btn-danger':''}" data-act="company-status" data-id="${c.id}">${c.ativo?'Inativar':'Reativar'} cadastro</button></div>`:''}
 <div class="ct-info"><div class="ct-info-item"><small>Cidade de origem</small><strong>${esc([c.cidade,c.uf].filter(Boolean).join(' / ')||'Não informada')}</strong></div><div class="ct-info-item"><small>Serviço principal</small><strong>${esc(c.especialidade||'Não informado')}</strong></div></div>
 <section class="ct-subsection"><h3>⌖ Filiais atendidas</h3><div class="ct-branch-list">${c.filiais.length?c.filiais.map(b=>`<span class="ct-branch">${esc(b)}</span>`).join(''):'<span class="ct-notes">Nenhuma filial cadastrada.</span>'}</div></section>
 <section class="ct-subsection"><h3>☏ Pessoas e canais de comunicação <span class="ct-tag">${people.length}</span></h3>${people.map(p=>{
 const phone=telUrl(p.telefone),whats=waUrl(p.whatsapp),email=emailUrl(p.email);
 return `<div class="ct-person"><div class="ct-person-title"><div class="ct-avatar">${esc(initials(p.nome))}</div><div style="flex:1;min-width:0"><strong>${esc(p.nome)}</strong><small>${esc(p.funcao||'Contato de referência')}${p.canal_preferencial?' · Preferência: '+esc(p.canal_preferencial):''}</small></div>${!p.ativo?'<span class="ct-tag inactive">Inativo</span>':''}</div><div class="ct-person-actions">
 ${p.ativo&&whats?`<a class="wa" href="${esc(whats)}" target="_blank" rel="noopener noreferrer" aria-label="WhatsApp de ${esc(p.nome)}">◉ WhatsApp</a>`:''}
 ${p.ativo&&phone?`<a href="${esc(phone)}" aria-label="Ligar para ${esc(p.nome)}">☎ Ligar</a>`:''}
 ${p.ativo&&email?`<a href="${esc(email)}" aria-label="E-mail para ${esc(p.nome)}">✉ E-mail</a>`:''}
 ${state.admin?`<button type="button" class="ct-btn ct-btn-small" data-act="person-edit" data-id="${p.id}">Editar</button><button type="button" class="ct-btn ct-btn-small ${p.ativo?'ct-btn-danger':''}" data-act="person-status" data-id="${p.id}">${p.ativo?'Inativar':'Reativar'}</button>`:''}</div></div>`;
 }).join('')||'<div class="ct-empty">Nenhuma pessoa cadastrada neste registro.</div>'}</section>
 <section class="ct-subsection"><h3>ⓘ Observações operacionais</h3><div class="ct-notes">${esc(c.observacoes||'Nenhuma observação cadastrada.')}</div></section>`;
}
function render(){showMetrics();options();renderCards();$('#ctOnlyFav').setAttribute('aria-pressed',String(state.fav));$('#ctOnlyDuty').setAttribute('aria-pressed',String(state.duty));}
async function reload(silent=false){try{if(!silent)message('Atualizando contatos...');const res=await api('/api/contatos/listar'+(state.includeInactive?'?incluir_inativos=true':''));state.companies=res.empresas||[];state.metrics=res.indicadores||{};state.admin=!!res.pode_editar;$('#ctNew').hidden=!state.admin;$('#ctExport').hidden=!state.admin;$('#ctInactiveLabel').classList.toggle('ct-hidden',!state.admin);render();message('');}catch(err){message(err.message,true)}}
function modal(title,body,mode,id){$('#ctDialogTitle').textContent=title;$('#ctFormBody').innerHTML=body;$('#ctForm').dataset.mode=mode;$('#ctForm').dataset.id=String(id||'');$('#ctModal').classList.remove('ct-hidden');$('#ctModal').setAttribute('aria-hidden','false');$('#ctFormBody input:not([type="checkbox"])')?.focus();}
function field(name,label,value='',required=false,options={}){let type=options.type||'text';let limit=options.limit||120;return `<label class="ct-field">${esc(label)}<input name="${esc(name)}" type="${esc(type)}" value="${esc(value)}" maxlength="${limit}" ${required?'required':''} placeholder="${esc(options.placeholder||'')}"></label>`;}
function companyForm(id){const c=state.companies.find(x=>x.id===id)||{};modal(id?'Editar cadastro':'Novo cadastro',`<div class="ct-form-grid">
 ${field('nome','Nome / razão social',c.nome||'',true,{limit:150})}
 <label class="ct-field">Tipo de vínculo<select name="tipo"><option ${c.tipo==='Fornecedor'?'selected':''}>Fornecedor</option><option ${c.tipo==='Prestador'?'selected':''}>Prestador</option><option ${c.tipo==='Ambos'?'selected':''}>Ambos</option><option ${c.tipo==='Colaborador'?'selected':''}>Colaborador</option></select></label>
 ${field('especialidade','Especialidade / serviço',c.especialidade||'',false,{limit:130,placeholder:'Ex.: Telecomunicações'})}
 ${field('cidade','Cidade de origem',c.cidade||'',false,{limit:90})}
 ${field('uf','UF',c.uf||'',false,{limit:2,placeholder:'PR'})}
 <label class="ct-field ct-wide">Filiais atendidas (separar por vírgula)<input name="filiais" value="${esc((c.filiais||[]).join(', '))}" maxlength="1600" placeholder="Ex.: Maringá, Paranavaí, Terra Boa"><small>A cidade de origem não precisa ser uma das filiais atendidas.</small></label>
 <label class="ct-field ct-wide">Observações operacionais<textarea name="observacoes" maxlength="3000">${esc(c.observacoes||'')}</textarea></label>
 <label class="ct-check ct-wide"><input type="checkbox" name="plantao" ${c.plantao?'checked':''}> Possui plantão ou atendimento de urgência</label>
 </div>`, 'company',id)}
function personForm(id,companyId){const c=state.companies.find(x=>x.id===companyId);const p=c?.pessoas?.find(x=>x.id===id)||{};
 const preferred=p.canal_preferencial||'';
 modal(id?'Editar pessoa de contato':'Novo contato em '+(c?.nome||'empresa'),`<div class="ct-form-grid">
 ${field('nome','Nome da pessoa',p.nome||'',true,{limit:140})}${field('funcao','Função / área',p.funcao||'',false,{limit:120})}
 ${field('telefone','Telefone',p.telefone||'',false,{type:'tel',limit:32,placeholder:'(44) 3333-0000'})}${field('whatsapp','WhatsApp',p.whatsapp||'',false,{type:'tel',limit:32,placeholder:'(44) 99999-0000'})}
 ${field('email','E-mail',p.email||'',false,{type:'email',limit:180})}
 <label class="ct-field">Canal preferencial<select name="canal_preferencial"><option value="">Não definido</option>${['WhatsApp','Telefone','E-mail'].map(opt=>`<option ${preferred===opt?'selected':''}>${opt}</option>`).join('')}</select></label>
 <div class="ct-wide"><small>Cadastre pelo menos um canal: telefone, WhatsApp ou e-mail.</small></div></div>`, 'person',id);
 $('#ctForm').dataset.company=String(companyId);
}
function closeModal(){for(const id of ['ctModal','ctAccount']){$('#'+id)?.classList.add('ct-hidden');$('#'+id)?.setAttribute('aria-hidden','true')}}
async function saveForm(e){e.preventDefault();if(state.busy)return;const form=e.currentTarget, data=new FormData(form),mode=form.dataset.mode,id=Number(form.dataset.id||0);state.busy=true;$('#ctFormSave').disabled=true;
 try{let url,method,payload;
 if(mode==='company'){
  url=id?'/api/contatos/empresas/'+id:'/api/contatos/empresas';method=id?'PUT':'POST';
  payload={nome:String(data.get('nome')||'').trim(),tipo:String(data.get('tipo')||''),especialidade:String(data.get('especialidade')||''),cidade:String(data.get('cidade')||''),uf:String(data.get('uf')||''),filiais:String(data.get('filiais')||'').split(',').map(x=>x.trim()).filter(Boolean),plantao:!!data.get('plantao'),observacoes:String(data.get('observacoes')||'')};
 }else{
  const companyId=Number(form.dataset.company||0);
  url=id?'/api/contatos/pessoas/'+id:'/api/contatos/empresas/'+companyId+'/pessoas';method=id?'PUT':'POST';
  payload={nome:String(data.get('nome')||'').trim(),funcao:String(data.get('funcao')||''),telefone:String(data.get('telefone')||''),whatsapp:String(data.get('whatsapp')||''),email:String(data.get('email')||''),canal_preferencial:String(data.get('canal_preferencial')||'')};
 }
 const result=await api(url,{method,body:JSON.stringify(payload)});if(mode==='company')state.selected=result.id||id;
 closeModal();await reload(true);message('Cadastro salvo no banco de dados.');
 }catch(err){message(err.message,true)}finally{state.busy=false;$('#ctFormSave').disabled=false}
}
async function handleAction(action,id){const c=state.companies.find(x=>x.id===id);
 try{
 if(action==='fav'){
  if(!c)return;await api('/api/contatos/empresas/'+id+'/favorito',{method:'POST',body:JSON.stringify({favorito:!c.favorito})});await reload(true);return;
 }
 if(!state.admin)return;
 if(action==='company-edit')return companyForm(id);
 if(action==='person-new')return personForm(0,id);
 if(action==='company-status'){
  if(!c)return;const active=!c.ativo;
  if(!confirm(active?'Reativar esta empresa?':'Inativar esta empresa? Os contatos serão preservados.'))return;
  await api('/api/contatos/empresas/'+id+'/situacao',{method:'PATCH',body:JSON.stringify({ativo:active})});await reload(true);message('Situação da empresa atualizada.');return;
 }
 if(action==='person-edit'||action==='person-status'){
  const company=state.companies.find(x=>x.pessoas.some(p=>p.id===id));const p=company?.pessoas?.find(x=>x.id===id);if(!p)return;
  if(action==='person-edit')return personForm(id,company.id);
  const active=!p.ativo;if(!confirm(active?'Reativar este contato?':'Inativar este contato? O registro será preservado.'))return;
  await api('/api/contatos/pessoas/'+id+'/situacao',{method:'PATCH',body:JSON.stringify({ativo:active})});await reload(true);message('Situação da pessoa atualizada.');return;
 }
 }catch(err){message(err.message,true)}
}
/* V4238: a tecla Espaco em nomes nao pode acionar atalhos da pagina.
   O navegador insere o caractere normalmente; o fallback so age quando
   outro listener ja cancelou a acao padrao no evento de teclado. */
function protectNameSpaceKey(e){
 const input=e.target;
 if(e.key!==' '||e.isComposing||e.ctrlKey||e.altKey||e.metaKey||
    !(input instanceof HTMLInputElement)||input.name!=='nome'||!input.closest('#ctForm')||input.disabled||input.readOnly)return;
 e.stopPropagation();
 if(!e.defaultPrevented)return;
 const start=input.selectionStart,end=input.selectionEnd;
 if(start===null||end===null)return;
 input.setRangeText(' ',start,end,'end');
 input.dispatchEvent(new InputEvent('input',{bubbles:true,inputType:'insertText',data:' '}));
}
function bind(){
 $('#ctRefresh').onclick=()=>reload();$('#ctNew').onclick=()=>companyForm(0);
 $('#ctClear').onclick=()=>{state.search='';state.filial='';state.type='';state.service='';state.fav=false;state.duty=false;$('#ctSearch').value='';$('#ctType').value='';render()};
 $('#ctSearch').oninput=e=>{state.search=e.target.value;renderCards()};
 $('#ctBranch').onchange=e=>{state.filial=e.target.value;renderCards()};
 $('#ctType').onchange=e=>{state.type=e.target.value;renderCards()};
 $('#ctService').onchange=e=>{state.service=e.target.value;renderCards()};
 $('#ctOnlyFav').onclick=()=>{state.fav=!state.fav;render()};$('#ctOnlyDuty').onclick=()=>{state.duty=!state.duty;render()};
 $('#ctShowInactive').onchange=async e=>{state.includeInactive=e.target.checked;await reload()};
 $('#ctExport').onclick=()=>{location.href='/api/contatos/exportar.csv'};
 $('#ctForm').addEventListener('keydown',protectNameSpaceKey);
 $('#ctForm').addEventListener('submit',saveForm);
 $('#ctModal').addEventListener('click',e=>{if(e.target.id==='ctModal'||e.target.closest('[data-act="close"]'))closeModal()});
 $('#ctAccount').addEventListener('click',e=>{if(e.target.id==='ctAccount'||e.target.closest('[data-act="close-account"]'))closeModal()});
 document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal()});
 root.addEventListener('click',e=>{const action=e.target.closest('[data-act]');if(action&&root.contains(action)){
  if(action.closest('#ctModal,#ctAccount'))return;
  e.preventDefault();e.stopPropagation();handleAction(action.dataset.act,Number(action.dataset.id||0));return;
 }
 const card=e.target.closest('[data-company]');if(card&&root.contains(card)){state.selected=Number(card.dataset.company);renderCards()}
 });
 root.addEventListener('keydown',e=>{const card=e.target.closest('[data-company]');if(card&&(e.key==='Enter'||e.key===' ')&&!e.target.closest('button')){e.preventDefault();state.selected=Number(card.dataset.company);renderCards()}});
 const settings=$('#settingsNavBtn');if(settings)settings.addEventListener('click',e=>{e.preventDefault();$('#ctAccount').classList.remove('ct-hidden');$('#ctAccount').setAttribute('aria-hidden','false')});
}
async function boot(){try{
 const me=await api('/api/auth/me');try{localStorage.setItem('ae-session-me-cache-v1',JSON.stringify(me))}catch(_){}
 renderShell();if(window.PulseOSTheme?.apply)window.PulseOSTheme.apply();bind();await reload();
 }catch(err){renderShell();bind();message(err.message,true)}}
boot();
})();

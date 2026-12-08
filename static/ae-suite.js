
try{window.AE_BUILD_VERSION='4253-status-color-timeline';console.info('[PulseOS] build 4213-pulseos-transicao-sem-legado carregado');}catch(e){}
(function(){
function aeHideLegacyReprogramacoesNav(){
  try{
    document.querySelectorAll('a[href="/reprogramacoes"],a[href^="/reprogramacoes?"]').forEach(function(el){el.remove();});
  }catch(e){}
}
function aeInstallLegacyReprogramacoesGuard(){
  aeHideLegacyReprogramacoesNav();
  try{
    var root=document.body||document.documentElement;
    if(!root)return;
    var obs=new MutationObserver(function(){aeHideLegacyReprogramacoesNav();});
    obs.observe(root,{childList:true,subtree:true});
    setTimeout(function(){try{obs.disconnect();}catch(e){} aeHideLegacyReprogramacoesNav();},10000);
  }catch(e){}
}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',aeInstallLegacyReprogramacoesGuard,{once:true});else aeInstallLegacyReprogramacoesGuard();
/* v3908 performance navigation: filtros definitivos + carregamento otimizado */
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const today=()=>{const d=new Date();return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;};
const fmt=d=>{if(!d)return '—'; const s=String(d).slice(0,10); if(/^\d{4}-\d{2}-\d{2}/.test(s)){const [y,m,dd]=s.split('-');return `${dd}/${m}/${y}`} return s};
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const normKey=v=>String(v??'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
async function api(url,fallback,opts){
 const cleanOpts=Object.assign({},opts||{});
 const throwOnError=!!cleanOpts.throwOnError;
 const timeoutMs=Number(cleanOpts.timeoutMs||5500);
 delete cleanOpts.timeoutMs; delete cleanOpts.throwOnError;
 const method=String(cleanOpts.method||'GET').toUpperCase();
 const isWrite=!['GET','HEAD','OPTIONS'].includes(method);
 const controller=(!isWrite&&timeoutMs>0)?new AbortController():null;
 const timer=controller?setTimeout(()=>controller.abort(new DOMException('Tempo limite de leitura excedido','TimeoutError')),timeoutMs):null;
 try{
  const fetchOpts=Object.assign({cache:'no-store'},cleanOpts);
  if(controller)fetchOpts.signal=controller.signal;
  const r=await fetch(url,fetchOpts);
  const t=await r.text();let j={};try{j=t?JSON.parse(t):{}}catch(e){j={}}
  if(!r.ok)pulseThrowHttpError(r,j);
  return j
 }catch(e){console.warn('AE API fallback',url,e); if(opts&&opts.throwOnError)throw e; return fallback}
 finally{if(timer)clearTimeout(timer)}
}
// V4251: autenticação é pré-condição para persistência; não repetir POST em HTTP 401.
function pulseAuthError(message){const e=new Error(message||'Sessão expirada ou não autenticada.');e.name='PulseAuthExpiredError';e.status=401;return e;}
function pulseIsAuthError(error){return error?.status===401||error?.name==='PulseAuthExpiredError'||/sess[aã]o expirada|n[aã]o autenticad/i.test(String(error?.message||''));}
function pulseThrowHttpError(response,payload){
 const msg=String(payload?.detail||payload?.erro||payload?.message||response.statusText||('HTTP '+response.status));
 if(response.status===401||/\/login(?:[?#]|$)/.test(String(response.url||'')))throw pulseAuthError(msg);
 const err=new Error(msg);err.status=response.status;throw err;
}
async function pulseRequireAuthenticated(){
 const r=await fetch('/api/auth/me',{credentials:'same-origin',cache:'no-store',headers:{'Accept':'application/json'}});
 if(r.status===401||/\/login(?:[?#]|$)/.test(String(r.url||'')))throw pulseAuthError();
 if(!r.ok){const body=await r.json().catch(()=>({}));pulseThrowHttpError(r,body);}
 const content=String(r.headers.get('content-type')||'');
 if(!content.includes('json'))throw pulseAuthError();
 const info=await r.json();if(!info?.ok)throw pulseAuthError();
 return info;
}
function pulseAuthGuidance(){return 'Sua sessão expirou. A atividade não foi enviada ao banco. Mantenha este formulário aberto, faça login no PulseOS em outra aba e depois clique novamente em Salvar atividade. Não é necessário preencher tudo outra vez.';}
function hideLoader(){setTimeout(()=>{$('.ae-loading')?.classList.add('hidden')},80)}
function fastRelease(){try{setTimeout(()=>hideLoader(),60)}catch(e){}}
function showLoadError(msg){const l=$('.ae-loading'); if(!l)return; const box=l.querySelector('.loading-inner'); if(box){box.insertAdjacentHTML('beforeend',`<div class="loading-error">${esc(msg||'Não foi possível concluir o carregamento. Atualize a página ou tente novamente.')}</div>`)} hideLoader()}
window.addEventListener('unhandledrejection',e=>{console.warn('AE unhandled rejection',e.reason); showLoadError('O carregamento demorou mais que o esperado. A tela foi liberada para nova tentativa.')});
window.addEventListener('error',e=>{console.warn('AE runtime error',e.message); showLoadError('Encontramos uma falha no carregamento. A tela foi liberada para nova tentativa.')});
function applyTheme(){document.body.classList.toggle('light-mode',localStorage.getItem('ae-theme')==='light')}
const AGENDA_DATE_KEY='ae-agenda-selected-date';
function validDateKey(d){return /^\d{4}-\d{2}-\d{2}$/.test(String(d||''))}
function savedAgendaDate(){const d=localStorage.getItem(AGENDA_DATE_KEY);return validDateKey(d)?d:today()}
function rememberAgendaDate(d){if(validDateKey(d))localStorage.setItem(AGENDA_DATE_KEY,d)}
// PulseOS V4220: o seletor unico de tema esta no menu lateral (Aparencia).
// Configuracoes permanece para a sessao, sem controles de tema duplicados.
function settingsTemplate(){return `<div class="settings-drawer hidden" id="settingsDrawer"><div class="settings-shade" data-close-settings="1"></div><aside class="settings-panel"><div class="settings-head"><div><h2>Configurações</h2><p>Gerencie a sua sessão no PulseOS.</p></div><button type="button" class="settings-close" id="closeSettingsBtn" aria-label="Fechar configurações">×</button></div><div class="settings-section" data-ae-logout-section="1"><h3>Conta</h3><button type="button" class="logout-btn" id="logoutBtn">Sair do sistema</button><small>Encerra a sessão e retorna à tela de login.</small></div><div class="settings-foot"><strong>Aparência</strong><span>A alternância Claro/Escuro está disponível apenas no menu lateral.</span></div></aside></div>`}
function bindSettings(){applyTheme(); const navBtn=$('#settingsNavBtn'); const drawer=$('#settingsDrawer'); if(navBtn&&drawer){navBtn.onclick=e=>{e.preventDefault(); drawer.classList.remove('hidden');};} $('#closeSettingsBtn')?.addEventListener('click',()=>drawer?.classList.add('hidden')); drawer?.addEventListener('click',e=>{if(e.target.dataset.closeSettings==='1')drawer.classList.add('hidden')}); $('#logoutBtn')?.addEventListener('click',()=>{try{localStorage.removeItem('ae-session');localStorage.removeItem('agenda-session');localStorage.removeItem('sessionMe');}catch(e){} location.href='/logout';});}
function sessionMeCached(){try{const j=JSON.parse(localStorage.getItem('ae-session-me-cache-v1')||'null');return j&&j.ok!==false?j:null}catch(e){return null}}
function sessionProfileLabel(me){const p=String((me&&me.perfil)||'').toLowerCase(); if(p==='admin')return'Administrador'; if(p==='delegado')return'Delegado'; if(p==='usuario'||p==='user')return'Usuário'; return (me&&me.perfil)||'Usuário'}
function sessionDisplayName(me){return String((me&&(me.nome||me.name||me.display_name||me.login||me.username))||'Jackeline').trim()||'Jackeline'}
function sessionInitials(me){const n=sessionDisplayName(me).replace(/[^\p{L}\p{N}\s._-]/gu,' ').trim(); const parts=n.split(/[\s._-]+/).filter(Boolean); if(parts.length>=2)return(parts[0][0]+parts[1][0]).toUpperCase(); if(parts.length===1)return parts[0].slice(0,2).toUpperCase(); return'JS'}
function sessionIsAdmin(me){const p=String((me&&me.perfil)||'').toLowerCase(); return !!(me&&(me.is_admin===true||p==='admin'))}
// A marca ja nasce correta no primeiro paint. O normalizador global fica
// como compatibilidade para outras telas, sem uma substituicao tardia de AE.
function pulseosBrandMarkup(){
 return `<div class="pulseos-brand" data-pulseos-brand="pulseos-brand-global-prod-20261007">
  <div class="pulseos-brand-main"><div class="pulseos-mark" aria-hidden="true">
   <svg viewBox="0 0 48 48" focusable="false" aria-hidden="true"><path class="pulseos-mark-track" d="M7 26h8l4-9 7 18 5-12h10"></path><circle class="pulseos-mark-node node-a" cx="8" cy="26" r="2.25"></circle><circle class="pulseos-mark-node node-b" cx="41" cy="23" r="2.25"></circle></svg>
  </div><div class="pulseos-brand-copy"><div class="pulseos-wordmark">Pulse<span>OS</span></div><small>Projetos • Agenda • Indicadores</small></div></div>
  <div class="pulseos-brand-meta"><span class="pulseos-live-dot"></span><span>Project Operating System</span></div>
 </div>`;
}
function nav(active){const me=sessionMeCached(); const admin=sessionIsAdmin(me); const userName=sessionDisplayName(me); const userProfile=sessionProfileLabel(me); const userInitials=sessionInitials(me); const adminLink=admin?`<a id="aeAdminSidebarLink" class="${active==='admin'?'active':''}" href="/admin" data-ae-admin-sidebar="1"><span class="ico">⚙</span><span><b>Administração</b><small>usuários e permissões</small></span></a>`:''; return `<aside class="ae-sidebar pulseos-sidebar">${pulseosBrandMarkup()}<div class="ae-nav-label">Navegação</div><nav class="ae-nav"><a class="${active==='agenda'?'active':''}" href="/" data-ae-fast-link="1"><span class="ico">▦</span><span><b>Agenda Executiva</b><small>linha do dia</small></span></a><a class="${active==='acompanhamentos'?'active':''}" href="/acompanhamentos" data-ae-fast-link="1"><span class="ico">◎</span><span><b>Acompanhamentos</b><small>projetos ativos</small></span></a><a class="${active==='metricas'?'active':''}" href="/metricas" data-ae-fast-link="1"><span class="ico">▥</span><span><b>Métricas</b><small>indicadores</small></span></a><a class="${active==='contatos'?'active':''}" href="/contatos" data-ae-fast-link="1"><span class="ico">☏</span><span><b>Contatos</b><small>fornecedores e prestadores</small></span></a></nav><div class="ae-nav-label ae-nav-label-bottom">Sistema</div><nav class="ae-nav ae-nav-system">${adminLink}<a href="#" id="settingsNavBtn"><span class="ico">⚙</span><span><b>Configurações</b><small>conta e sessão</small></span></a></nav><div class="ae-user" data-ae-session-login="${esc((me&&me.login)||'')}"><div class="ae-avatar">${esc(userInitials)}</div><div><strong>${esc(userName)}</strong><span>${esc(userProfile)}</span></div><span class="ae-user-menu">⋯</span></div></aside>`}
function loader(){
 // Evita o flash da tela de abertura ao alternar entre os modulos. Em espera
 // prolongada, revela exclusivamente a identidade visual do PulseOS.
 setTimeout(()=>{
  const splash=document.querySelector('.ae-loading.pulseos-boot');
  if(splash && !splash.classList.contains('hidden')) splash.classList.add('is-visible');
 },420);
 return `<div class="ae-loading pulseos-boot" aria-label="Carregando PulseOS" role="status">
  <div class="loading-inner"><div class="pulseos-boot-logo" aria-hidden="true">
   <svg viewBox="0 0 48 48"><path d="M7 26h8l4-9 7 18 5-12h10" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg>
  </div><div class="pulseos-boot-wordmark">Pulse<span>OS</span></div>
  <h1>Preparando seu ambiente</h1><div class="loading-bar"><div class="loading-fill"></div></div>
  <p>Carregando informações do módulo...</p></div>
 </div>`;
}
function cacheRead(key,fallback=null){try{const raw=localStorage.getItem(key); if(!raw)return fallback; const obj=JSON.parse(raw); if(obj&&obj.value!==undefined)return obj.value; return obj||fallback}catch(e){return fallback}}
function cacheWrite(key,value){try{localStorage.setItem(key,JSON.stringify({ts:Date.now(),value}))}catch(e){}}
function navFast(path){try{localStorage.setItem('ae-last-nav-ts',String(Date.now()));localStorage.setItem('ae-last-path',String(location.pathname||'/'))}catch(e){} try{document.body.classList.add('ae-navigating'); const box=document.createElement('div'); box.className='ae-nav-progress'; box.innerHTML='<span></span>'; document.body.appendChild(box);}catch(e){} location.href=path}
function badgeFor(v){const t=String(v||'').toLowerCase(); if(t.includes('tarefa')||t.includes('concl'))return 'green'; if(t.includes('acomp'))return 'purple'; if(t.includes('alta')||t.includes('pend')||t.includes('crít')||t.includes('venc')||t.includes('atras'))return 'red'; if(t.includes('média')||t.includes('valid')||t.includes('arquiv'))return 'orange'; if(t.includes('registro'))return 'purple'; return ''}
function normalizeType(v){const t=String(v||'').toLowerCase(); if(t.includes('tarefa')||t.includes('pend')||t.includes('decis'))return 'Tarefa'; if(t.includes('acomp'))return 'Acompanhamento'; return 'Reunião'}

function agendaTipoRank(it){const t=String((it&&it.tipo)||'').toLowerCase(); if(t.includes('acomp'))return 0; if(t.includes('tarefa'))return 1; if(t.includes('reuni'))return 2; return 3}
function agendaDefaultSort(a,b){const ref=(typeof overdueReferenceDate==='function'?overdueReferenceDate():today()); const oa=(typeof isOverdueItem==='function'&&isOverdueItem(a,ref))?0:1; const ob=(typeof isOverdueItem==='function'&&isOverdueItem(b,ref))?0:1; if(oa!==ob)return oa-ob; const ra=agendaTipoRank(a), rb=agendaTipoRank(b); if(ra!==rb)return ra-rb; const da=String((a&&a.data)||'').slice(0,10), db=String((b&&b.data)||'').slice(0,10); if(oa===0&&da!==db)return da.localeCompare(db); const ha=String((a&&a.hora)||'').slice(0,5), hb=String((b&&b.hora)||'').slice(0,5); const va=ha?ha:'99:99', vb=hb?hb:'99:99'; if(va!==vb)return va.localeCompare(vb); return String((a&&a.titulo)||'').localeCompare(String((b&&b.titulo)||''),'pt-BR',{sensitivity:'base'})}
function normalizeItem(x){const a=x.reunião||x; const source=String(x.source_kind||a.source_kind||''); const linked=source==='acompanhamento_pendencia'||source==='acompanhamento_decisao'; return {id:String(x.id||a.id||Date.now()+Math.random()),atividade_id:linked?'':(x.atividade_id||a.atividade_id||a.id),pendencia_id:x.pendencia_id||a.pendencia_id||0,decision_id:x.decision_id||a.decision_id||0,acompanhamento_id:x.acompanhamento_id||a.acompanhamento_id||0,source_kind:source,prazo_original:x.prazo_original||a.prazo_original||'',linked_entity_type:x.linked_entity_type||a.linked_entity_type||'',linked_entity_id:Number(x.linked_entity_id||a.linked_entity_id||0),linked_entity_label:x.linked_entity_label||a.linked_entity_label||'',linked_acompanhamento_id:Number(x.linked_acompanhamento_id||a.linked_acompanhamento_id||0),titulo:x.titulo||a.titulo||'Registro sem título',projeto:x.projeto||a.projeto||'Projeto não informado',tipo:normalizeType(x.tipo||a.tipo||x.origem||'Reunião'),data:x.data||a.data||today(),data_original:x.data_original||a.data_original||'',linha_dia_data:x.linha_dia_data||a.linha_dia_data||'',arquivada:x.arquivada??a.arquivada??0,excluido:x.excluido??a.excluido??0,hora:a.hora_inicio||a.hora||'',status:x.status||a.status||'Em andamento',prioridade:x.prioridade||a.prioridade||'Média',descricao:x.descricao||x.anotacoes||x.pauta||a.descricao||a.anotacoes||'',responsaveis:x.responsaveis||a.pessoas||a.responsavel||'',origem:x.origem||a.fonte||'Agenda',outlook_entry_id:x.outlook_entry_id||a.outlook_entry_id||'',fonte:x.fonte||a.fonte||x.origem||a.origem||'Agenda'}}
function parseParticipants(v){return String(v||'').split(/(?:;|\n)+/).map(x=>x.trim()).filter(Boolean).map(x=>x.replace(/<[^>]+>/g,'').trim()).filter(x=>x&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))}
function sanitizeNoteHtml(html){const t=document.createElement('template');t.innerHTML=String(html||'');const allowed=new Set(['B','STRONG','I','EM','U','P','DIV','BR','UL','OL','LI','H1','H2','H3','H4','BLOCKQUOTE','SPAN','A','SECTION','HEADER']);const clean=n=>{[...n.childNodes].forEach(c=>{if(c.nodeType===1){if(!allowed.has(c.tagName)){const frag=document.createDocumentFragment();while(c.firstChild)frag.appendChild(c.firstChild);c.replaceWith(frag);clean(n);return;}[...c.attributes].forEach(a=>{if(c.tagName==='A'&&['href','target','rel'].includes(a.name)){if(a.name==='href'&&!/^https?:\/\//i.test(a.value))c.removeAttribute(a.name);return;}if(a.name==='class'){const v=String(a.value||'').trim();if(c.tagName==='SECTION'&&v==='note-history-entry')return;if(c.tagName==='HEADER'&&v==='note-history-entry-head')return;if(c.tagName==='DIV'&&v==='note-history-entry-body')return;}c.removeAttribute(a.name);});if(c.tagName==='A'){c.setAttribute('target','_blank');c.setAttribute('rel','noopener noreferrer');}clean(c);}})};clean(t.content);return t.innerHTML.trim();}
function decodeHtmlEntities(v){const d=document.createElement('textarea');d.innerHTML=String(v||'');return d.value;}
function normalizeNoteHtml(v){let raw=String(v||'').trim();if(!raw)return '';raw=raw.replace(/&nbsp;/g,' ');const decoded=decodeHtmlEntities(raw);const hasHtml=/<\/?(p|div|br|ul|ol|li|h1|h2|h3|h4|blockquote|strong|b|em|i|u|span|a)\b/i.test(decoded);if(hasHtml)return sanitizeNoteHtml(decoded);return decoded.split(/\n{2,}/).map(block=>'<p>'+esc(block).replace(/\n/g,'<br>')+'</p>').join('');}
function notePlainText(v){const d=document.createElement('div');d.innerHTML=normalizeNoteHtml(v);return (d.textContent||d.innerText||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();}
function modalTemplate(){return `<div class="ae-modal hidden" id="newItemModal"><div class="ae-modal-backdrop" data-close="1"></div><div class="ae-modal-card pulse-task-modal"><div class="ae-modal-head pulse-task-head"><div class="pulse-task-title-wrap"><span class="pulse-task-icon" aria-hidden="true"><svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/><path d="M8 15l2.5 2.5L16 12"/></svg></span><div><h3>Nova <em>atividade</em></h3><p>Cadastre uma tarefa para sua agenda, vinculada a um projeto<br>ou à sua rotina de gestão.</p></div></div><button class="btn ghost" id="closeModalBtn">× &nbsp; Fechar</button></div><div class="ae-modal-body pulse-task-body"><div class="form-grid pulse-task-grid"><label><span>Título <b class="pulse-required">*</b></span><input id="miTitulo" required placeholder="Ex.: Enviar GMUD para aprovação"></label><label><span>Projeto (opcional)</span><input id="miProjeto" list="miProjetoList" autocomplete="off" placeholder="Selecione ou digite o projeto"><datalist id="miProjetoList"></datalist></label><label class="full agenda-create-mode-field pulse-create-mode"><span>Registrar como</span><select id="miCreateMode"><option value="agenda">Item da Agenda</option><option value="pendencia">Pendência do projeto</option></select><small id="miCreateModeHint">Item da Agenda: atividade independente. Pendência do projeto: vínculo direto com o Acompanhamento, sem duplicação.</small></label><label id="miTipoField"><span>Tipo</span><select id="miTipo" aria-label="Tipo fixo: tarefa"><option value="Tarefa">✓ &nbsp; Tarefa</option></select></label><label id="miStatusField"><span>Status <b class="pulse-required">*</b></span><select id="miStatus"><option value="Planejada">Planejada</option><option value="Pendente">Pendente</option><option value="Em andamento">Em andamento</option><option value="Aguardando retorno">Aguardando retorno</option><option value="Concluída">Concluída</option></select></label><label><span>Data <b class="pulse-required">*</b></span><input id="miData" type="date" value="${today()}" required></label><label id="miHoraField"><span>Hora (opcional)</span><input id="miHora" type="time" step="60" aria-label="Horário da tarefa"></label><label><span>Prioridade</span><select id="miPrioridade"><option>Baixa</option><option selected>Média</option><option>Alta</option><option>Crítica</option></select></label><label><span>Categoria <b class="pulse-required">*</b></span><select id="miCategoria"><option value="Projeto">Projeto</option><option value="Governança">Governança</option><option value="Rotina interna">Rotina interna</option></select></label><div class="full pulse-reminder-block"><div class="pulse-reminder-label"><span class="pulse-reminder-symbol" aria-hidden="true">♧</span><div><strong>Lembrete (interno)</strong><small>Receba um aviso no PulseOS sobre esta atividade.</small></div><label class="pulse-switch" aria-label="Ativar lembrete"><input type="checkbox" id="miReminderOn"><span></span></label></div><label><span>Antecedência</span><select id="miReminderOffset"><option value="0">No horário</option><option value="15">15 minutos</option><option value="30" selected>30 minutos</option><option value="60">1 hora</option><option value="1440">1 dia</option><option value="2880">2 dias</option></select></label></div><div class="full pulse-tags-block"><div class="pulse-tags-head"><strong>◇ &nbsp; Tags <small>(até 5)</small></strong><small id="miTagCount">0/5</small></div><div id="miSelectedTags" class="pulse-tag-selected"></div><div class="pulse-tag-entry"><input id="miTagInput" maxlength="40" placeholder="Digite uma tag ou selecione uma sugestão..." autocomplete="off"><button type="button" class="btn" id="miTagAddBtn">+ Criar tag</button></div><div class="pulse-tag-suggestions" id="miTagSuggestions"></div></div><details class="full pulse-more-details"><summary>Mais detalhes (opcional)</summary><div class="pulse-more-grid"><label><span>Responsáveis / participantes</span><textarea id="miResp" rows="2" placeholder="Ex.: Maria Souza; João Lima"></textarea></label><label><span>Bloco de notas inicial</span><textarea id="miDesc" rows="3" placeholder="Registre contexto, detalhes ou observações."></textarea></label></div></details></div></div><div class="ae-modal-foot pulse-task-foot"><button class="btn" id="cancelModalBtn">Cancelar</button><button class="btn primary" id="saveModalBtn">✓ &nbsp; Salvar atividade</button></div></div></div>`}
function archiveDrawerTemplate(){return `<div class="archive-drawer hidden" id="archiveDrawer"><div class="archive-shade" data-close-archive="1"></div><aside class="archive-panel"><div class="archive-head"><div><h2>Arquivo de cards</h2><p>Consulte cards arquivados sem misturar com a linha do dia.</p></div><button class="settings-close" id="closeArchiveBtn">×</button></div><div class="archive-filters"><input class="ae-search" id="archiveSearch" placeholder="Buscar por título, projeto, responsável ou assunto..."><div class="archive-filter-grid"><input class="ae-search" id="archiveProjeto" placeholder="Projeto"><select class="ae-search" id="archiveTipo"><option value="">Todos os tipos</option><option value="Reunião">Reunião</option><option value="Tarefa">Tarefa</option><option value="Acompanhamento">Acompanhamento</option></select><select class="ae-search" id="archivePeriodo"><option value="">Todo o histórico</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="mes">Mês atual</option></select></div></div><div class="archive-summary" id="archiveSummary">Carregando arquivo...</div><div class="archive-list" id="archiveList"></div></aside></div>`}
function outlookModalTemplate(){return `<div class="ae-modal hidden" id="outlookModal"><div class="ae-modal-backdrop" data-close="1"></div><div class="ae-modal-card outlook-modal-card"><div class="ae-modal-head"><div><h3>Sincronização Outlook</h3><p>Microsoft Graph · importação manual do calendário da conta autorizada.</p></div><button class="btn ghost" id="closeOutlookModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="outlook-status-box" id="outlookStatusBox">Carregando status do Microsoft Graph...</div><div class="production-note">A sincronização automática e o Outlook Desktop permanecem desabilitados. Eventos privados, pessoais ou confidenciais não serão importados.</div></div><div class="ae-modal-foot"><button class="btn" id="connectMicrosoftBtn" style="display:none">Conectar Microsoft</button><button class="btn primary" id="syncOutlookBtn">Sincronizar Graph</button><button class="btn" id="refreshOutlookStatusBtn">Atualizar status</button></div></div></div>`}
function calendarModalTemplate(){return `<div class="ae-modal hidden" id="calendarDayModal"><div class="ae-modal-backdrop" data-close-calendar="1"></div><div class="ae-modal-card calendar-modal-card"><div class="ae-modal-head"><div><h3>Calendário executivo</h3><p>Selecione um dia para consultar reuniões e tarefas consolidadas.</p></div><button class="btn ghost" id="closeCalendarModalBtn">Fechar</button></div><div class="ae-modal-body calendar-modal-body"><div class="calendar-toolbar"><button class="btn ghost small" id="calendarPrevBtn">‹ Mês anterior</button><div><strong id="calendarMonthTitle">Mês</strong><span id="calendarSelectedTitle">Dia selecionado</span></div><button class="btn ghost small" id="calendarNextBtn">Próximo mês ›</button></div><div class="calendar-modal-grid"><section class="calendar-board"><div class="calendar-weekdays"><span>Dom</span><span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span></div><div class="calendar-days" id="calendarDaysGrid"></div></section><aside class="calendar-day-panel"><div class="calendar-day-head"><span id="calendarDayBadge">Hoje</span><strong id="calendarDayCount">0 itens</strong></div><div class="calendar-day-list" id="calendarDayList"></div></aside></div></div><div class="ae-modal-foot"><button class="btn" id="calendarTodayBtn">Ir para hoje</button><button class="btn primary" id="calendarApplyBtn">Aplicar dia na agenda</button></div></div></div>`}
function quickLinksTemplate(){return `<section class="quick-links-panel"><div class="quick-title"><span>🔗</span><div><h2>Acessos rápidos</h2><p>Ferramentas corporativas em um clique.</p></div></div><div class="quick-grid"><a class="quick-card sharepoint" href="https://gtfoodscombr-my.sharepoint.com/" target="_blank" rel="noopener"><span class="quick-icon">S</span><strong>SharePoint</strong><small>Documentos e arquivos corporativos</small><em>↗</em></a><a class="quick-card readai" href="https://app.read.ai/analytics/reports?redirectTo=%2Fanalytics%2Freports&action=signin&method=microsoft_graph&cb=1781264704" target="_blank" rel="noopener"><span class="quick-icon">read</span><strong>Read.ai</strong><small>Relatórios e analytics de reuniões</small><em>↗</em></a><a class="quick-card desk" href="https://gtf.desk.ms/?LoginTicket" target="_blank" rel="noopener"><span class="quick-icon">☎</span><strong>Desk</strong><small>Chamados e tickets de suporte</small><em>↗</em></a><a class="quick-card devops" href="https://dev.azure.com/visum-digital/GTFoods%20-%20Fase%202/_boards/board/t/GTFoods%20-%20Fase%202%20Team/Stories?System.WorkItemType=Bug" target="_blank" rel="noopener"><span class="quick-icon">▱</span><strong>Azure DevOps</strong><small>Bugs e pendências do projeto</small><em>↗</em></a></div></section>`}
function reminderDrawerTemplate(){return `<aside class="reminder-drawer hidden" id="reminderDrawer"><div class="reminder-shade" data-close-reminder="1"></div><section class="reminder-panel"><div class="reminder-head"><div><h2>🔔 Lembretes</h2><p>Cards marcados para cobrança e acompanhamento.</p></div><button class="settings-close" id="closeReminderDrawerBtn">×</button></div><div class="reminder-tools"><input id="reminderSearch" class="ae-search" placeholder="Buscar por card, projeto ou observação..."><div class="reminder-tabs"><button class="reminder-tab active" data-reminder-tab="ativos">Ativos</button><button class="reminder-tab" data-reminder-tab="concluidos">Concluídos</button></div></div><div class="reminder-list" id="reminderList"><div class="empty">Carregando lembretes...</div></div></section></aside>`}
function reminderModalTemplate(){return `<div class="ae-modal hidden" id="reminderModal"><div class="ae-modal-backdrop" data-close-reminder-modal="1"></div><div class="ae-modal-card reminder-modal-card"><div class="ae-modal-head"><div><h3>Definir lembrete</h3><p id="reminderModalSubtitle">Escolha quando este card deve voltar para sua atenção.</p></div><button class="btn ghost" id="closeReminderModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="reminder-quick-grid"><button type="button" data-reminder-quick="today">Hoje mais tarde</button><button type="button" data-reminder-quick="tomorrow">Amanhã</button><button type="button" data-reminder-quick="2days">Em 2 dias</button><button type="button" data-reminder-quick="nextweek">Próxima semana</button></div><div class="form-grid"><label><span>Data do lembrete</span><input id="reminderDate" type="date"></label><label><span>Hora</span><input id="reminderTime" type="time" value="09:00"></label><label class="full"><span>Observação do lembrete</span><textarea id="reminderText" rows="5" placeholder="Ex.: Cobrar retorno da aprovação da GMUD."></textarea></label></div></div><div class="ae-modal-foot"><button class="btn danger" id="removeReminderBtn">Remover lembrete</button><button class="btn" id="completeReminderBtn">Concluir lembrete</button><button class="btn primary" id="saveReminderBtn">Salvar lembrete</button></div></div></div>`}
function quickReprogramModalTemplate(){return `<div class="ae-modal hidden" id="quickReprogramModal"><div class="ae-modal-backdrop" data-close-reprogram="1"></div><div class="ae-modal-card ae-reprogram-card"><div class="ae-modal-head"><div><h3>Reprogramar tarefa</h3><p id="quickReprogramSubtitle">Escolha a nova data. A data anterior ficará registrada no histórico.</p></div><button class="btn ghost" id="closeQuickReprogramBtn">Fechar</button></div><div class="ae-modal-body"><div class="reprogram-summary"><span>Data atual</span><strong id="quickReprogramOriginal">—</strong></div><div class="reprogram-quick-options"><button type="button" class="btn ghost" data-reprogram-quick="tomorrow">Amanhã</button><button type="button" class="btn ghost" data-reprogram-quick="business">Próximo dia útil</button></div><label class="reprogram-date-field"><span>Nova data</span><input id="quickReprogramDate" type="date"></label></div><div class="ae-modal-foot"><button class="btn" id="cancelQuickReprogramBtn">Cancelar</button><button class="btn primary" id="saveQuickReprogramBtn">Confirmar reprogramação</button></div></div></div>`}
function agendaShell(){return `<div class="ae-app agenda-v4011">${nav('agenda')}<main class="ae-main"><header class="ae-header"><div class="ae-title"><h1>Agenda Executiva</h1><p>Priorize o que venceu, execute o que é de hoje e acompanhe as reuniões sem perder contexto.</p></div><div class="ae-actions"><button class="btn primary" id="newBtn">+ Novo item</button><button class="btn reminder-top-btn" id="openRemindersBtn">🔔 Lembretes <span id="reminderCount" class="reminder-count">0</span></button><button class="btn" id="refreshBtn">Atualizar</button><button class="btn" id="outlookStatusBtn">Outlook</button></div></header><section class="agenda-daybar"><button class="day-nav-btn" id="agendaPrevDayBtn" aria-label="Dia anterior">‹</button><div class="agenda-day-title"><small>Linha do dia</small><strong id="agendaSelectedDateTitle">Hoje</strong></div><button class="day-today-btn" id="agendaTodayBtn">Hoje</button><button class="day-nav-btn" id="agendaNextDayBtn" aria-label="Próximo dia">›</button><div class="agenda-week-strip" id="agendaWeekStrip"></div></section><section class="grid-kpis agenda-kpis" id="kpis"></section><section class="agenda-workspace"><div class="panel agenda-list-panel"><div class="panel-head"><div><h2>Linha do dia</h2><small id="agendaLineSummary">Visão consolidada</small></div><div class="panel-head-actions"><button class="btn ghost" id="openArchiveBtn">Arquivo</button><button class="btn ghost" id="clearFiltersBtn">Limpar</button></div></div><div class="panel-body"><div class="agenda-quick-filters"><button class="agenda-quick-filter active" data-ux-filter="all">Todas</button><button class="agenda-quick-filter" data-ux-filter="mine">Minhas tarefas</button><button class="agenda-quick-filter" data-ux-filter="overdue">Atrasadas</button><button class="agenda-quick-filter" data-ux-filter="today">Hoje</button><button class="agenda-quick-filter" data-ux-filter="meetings">Reuniões</button></div><div class="advanced-search agenda-filter-grid"><label><span>Projeto</span><input id="searchProjeto" placeholder="Todos os projetos"></label><label><span>Responsável</span><input id="searchNome" placeholder="Nome"></label><label><span>Prioridade</span><select id="searchPrioridade"><option value="">Todas</option><option>Crítica</option><option>Alta</option><option>Média</option><option>Baixa</option></select></label><label><span>Data</span><input id="searchData" type="date"></label><label class="wide"><span>Assunto</span><input id="searchAssunto" placeholder="Assunto ou palavra-chave"></label></div><input class="ae-search full-search" id="search" placeholder="Buscar na linha do dia..."><div class="timeline agenda-sectioned" id="timeline"></div></div></div><div class="agenda-center"><section class="panel item-summary-panel"><div class="panel-head"><h2 id="selTitle">Selecione um item</h2><div class="item-head-actions"><span id="selMeta" class="badge">—</span><button type="button" class="btn primary small" id="saveSelectedBtn" disabled>✓ Salvar alterações</button><button class="btn ghost small" id="reminderInlineBtn">🔔 Lembrete</button><button class="btn ghost small" id="completeInlineBtn">Concluir</button><button class="btn ghost small" id="archiveInlineBtn">Arquivar</button><button class="btn danger small" id="deleteInlineBtn">Excluir</button></div></div><div class="panel-body"><div class="item-info-grid"><label><span>Título</span><input id="editTitulo" class="ae-input" placeholder="Título do item"></label><label><span>Projeto</span><input id="editProjeto" class="ae-input" placeholder="Projeto vinculado"></label><label><span>Tipo</span><select id="editTipo" class="ae-input"><option value="Reunião">Reunião</option><option value="Tarefa">Tarefa</option><option value="Acompanhamento">Acompanhamento</option></select></label><label><span>Status</span><select id="editStatus" class="ae-input"><option value="Planejada">Planejada</option><option value="Pendente">Pendente</option><option value="Em andamento">Em andamento</option><option value="Aguardando retorno">Aguardando retorno</option><option value="Concluída">Concluída</option></select></label><label><span>Prioridade</span><select id="editPrioridade" class="ae-input"><option>Baixa</option><option>Média</option><option>Alta</option><option>Crítica</option></select></label><label><span>Data</span><input id="editData" type="date" class="ae-input"></label><label><span>Hora</span><input id="editHora" type="time" class="ae-input"></label></div><div class="agenda-linked-context" id="selectedLinkBox" hidden></div><section class="pulse-edit-extended" aria-label="Classificação e organização da atividade">
  <div class="pulse-edit-extra-grid">
    <label><span>Registrar como</span><input id="editCreateMode" class="ae-input" readonly aria-label="Origem do registro" title="A origem não pode ser alterada após o cadastro para evitar duplicar a pendência no projeto"></label>
    <label><span>Categoria</span><select id="editCategoria" class="ae-input"><option>Projeto</option><option>Governança</option><option>Rotina interna</option></select></label>
  </div>
  <div class="pulse-edit-tags-block"><div class="pulse-tags-head"><strong>◇ &nbsp; Tags <small>(até 5)</small></strong><small id="editTagCount">0/5</small></div><div id="editSelectedTags" class="pulse-tag-selected"></div><div class="pulse-tag-entry"><input id="editTagInput" class="ae-input" maxlength="40" placeholder="Digite ou selecione uma tag..."><button type="button" class="btn" id="editTagAddBtn">+ Criar tag</button></div><div class="pulse-tag-suggestions" id="editTagSuggestions"></div></div>
  <div class="pulse-edit-reminder-guide"><span>🔔 <strong>Lembrete interno</strong></span><span>Configure ou edite pelo botão <b>Lembrete</b> acima. O agendamento atual aparece abaixo.</span></div>
</section><div class="responsible-priority"><h4>Responsáveis / participantes</h4><textarea class="ae-input pulse-participant-editor" id="editResponsaveis" rows="2" placeholder="Ex.: Julia; Maria Souza"></textarea><small class="pulse-field-help">Separe os nomes com ponto e vírgula.</small><div class="participant-box" id="participantsBox"></div></div><div class="selected-reminder-box" id="selectedReminderBox"></div></div></section><section class="panel notebook-panel"><div class="panel-head"><h2>Bloco de notas</h2><div class="note-toolbar"><span id="notesSaveStatus" class="badge" style="margin-right:8px;opacity:.82">Salvo</span><button type="button" class="note-save-btn" id="saveNotesBtn" title="Salvar notas">Salvar notas</button><button type="button" data-cmd="bold">B</button><button type="button" data-cmd="italic"><i>I</i></button><button type="button" data-cmd="underline"><u>U</u></button><button type="button" data-cmd="insertUnorderedList">• Lista</button><button type="button" data-cmd="insertOrderedList">1. Lista</button><button type="button" data-cmd="formatBlock" data-value="p">Texto</button><button type="button" data-cmd="formatBlock" data-value="h3">Título</button><button type="button" data-cmd="formatBlock" data-value="blockquote">Citação</button></div></div><div class="panel-body"><div class="note-history-compose"><div class="note-compose-head"><strong>Nova anotação</strong><small>Será adicionada ao histórico sem apagar o conteúdo anterior.</small></div><div class="notebook-editor note-new-entry" id="noteNewEntry" contenteditable="true" spellcheck="true" lang="pt-BR" data-placeholder="Digite aqui a nova atualização..."></div><div class="note-compose-actions"><button type="button" class="btn primary small" id="addHistoryNoteBtn">Adicionar ao histórico</button></div></div><div class="note-history-title"><strong>Histórico de anotações</strong><small>Conteúdo acumulado do card</small></div><div class="notebook-editor note-history-readonly" id="notesEditor" contenteditable="false" tabindex="0" lang="pt-BR">Clique em um item para visualizar o histórico de anotações.</div></div></section></div></section>${modalTemplate()}${archiveDrawerTemplate()}${reminderDrawerTemplate()}${reminderModalTemplate()}${quickReprogramModalTemplate()}${calendarModalTemplate()}${outlookModalTemplate()}${settingsTemplate()}</main></div>`}
async function loadAgenda(){
 const app=$('#app'); if(!app)return; ensureLinkedPendingStyles(); app.innerHTML=loader()+agendaShell();
 // V4.1.5: controlador de ações instalado imediatamente.
 // Assim, Concluir/Arquivar/Excluir/Lembrete não dependem do restante do boot da Agenda.
 if(!app.dataset.agendaActionController){
   app.dataset.agendaActionController='1';
   app.addEventListener('click',e=>{
     const btn=e.target.closest('#completeInlineBtn,#archiveInlineBtn,#deleteInlineBtn,#reminderInlineBtn');
     if(!btn)return;
     e.preventDefault(); e.stopPropagation();
     if(btn.id==='completeInlineBtn'){completeItem(selected);return;}
     if(btn.id==='archiveInlineBtn'){archiveItem(selected);return;}
     if(btn.id==='deleteInlineBtn'){deleteItem(selected);return;}
     if(btn.id==='reminderInlineBtn'){openReminderModal();return;}
   });
 }
 const aeBootWatchdog=setTimeout(()=>{console.warn('AE boot watchdog: liberando tela apos timeout de inicializacao.');hideLoader();},2200);
 fastRelease();
 function dateKey(d){return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`}
 const baseMonth=new Date(today()+'T00:00:00');
 const initialStart=dateKey(new Date(baseMonth.getFullYear(),baseMonth.getMonth(),1));
 const initialEnd=dateKey(new Date(baseMonth.getFullYear(),baseMonth.getMonth()+2,0));
 const a={items:[]}; const p={items:[]}; const o={reunioes:[],items:[]};
 const atividades=(a.items||a.atividades||a||[]).slice ? (a.items||a.atividades||a||[]) : [];
 const outlookReunioes=[];
 const CARD_STATE_KEY='ae-card-state-v1';
 const MANUAL_CREATED_KEY='ae-manual-created-cards-v2';
 let items=[];
 function sortByTime(list=[]){return [...list].sort((a,b)=>{const ha=String(a.hora||a.hora_inicio||a.inicio||'99:99').slice(0,5); const hb=String(b.hora||b.hora_inicio||b.inicio||'99:99').slice(0,5); return ha.localeCompare(hb,'pt-BR',{numeric:true});});}
 function isAcompPendencia(i){return String(i?.source_kind||'')==='acompanhamento_pendencia'&&Number(i?.pendencia_id||0)>0}
 function isAcompDecision(i){return String(i?.source_kind||'')==='acompanhamento_decisao'&&Number(i?.decision_id||0)>0}
 function isAcompLinked(i){return isAcompPendencia(i)||isAcompDecision(i)}
 function isManualPendingLink(i){return String(i?.linked_entity_type||'')==='acompanhamento_pendencia'&&Number(i?.linked_entity_id||0)>0}
 function linkedProjectId(i){return Number(i?.acompanhamento_id||i?.linked_acompanhamento_id||0)}
 let agendaLinkProjects=[]; let agendaLinkProjectTimer=null;
 function agendaProjectLabel(p){return String(p?.projeto||p?.titulo||'').trim()}
 function agendaProjectMatch(){const v=normKey($('#miProjeto')?.value||''); if(!v)return null; return agendaLinkProjects.find(p=>normKey(p?.projeto||'')===v||normKey(p?.titulo||'')===v)||null}
 async function loadAgendaLinkProjects(){if(agendaLinkProjects.length)return agendaLinkProjects; try{const r=await api('/api/acompanhamentos/listar?limite=500',{items:[]},{timeoutMs:15000}); agendaLinkProjects=Array.isArray(r?.items)?r.items:[]; const dl=$('#miProjetoList'); if(dl){const seen=new Set(); dl.innerHTML=agendaLinkProjects.map(p=>agendaProjectLabel(p)).filter(v=>v&&!seen.has(normKey(v))&&seen.add(normKey(v))).map(v=>`<option value="${esc(v)}"></option>`).join('');} }catch(e){console.warn('Não foi possível carregar projetos para vínculo',e); agendaLinkProjects=[];} return agendaLinkProjects}
 function syncCreateModeState(){
  const mode=$('#miCreateMode')?.value||'agenda';
  const pending=mode==='pendencia';
  const project=agendaProjectMatch();
  const hint=$('#miCreateModeHint');
  const type=$('#miTipo'), status=$('#miStatus'), hour=$('#miHora');
  const typeField=$('#miTipoField'), statusField=$('#miStatusField'), hourField=$('#miHoraField');
  const dataLabel=$('#miDataLabel'), respLabel=$('#miRespLabel'), descLabel=$('#miDescLabel'), save=$('#saveModalBtn');
  if(pending){
    if(type){type.value='Tarefa';type.disabled=true;}
    if(status){status.value='Pendente';status.disabled=true;syncPulseStatusControl(status);}
    if(hour){hour.disabled=false;}
    typeField?.classList.add('disabled-field'); statusField?.classList.add('disabled-field'); hourField?.classList.add('disabled-field');
    if(dataLabel)dataLabel.textContent='Prazo';
    if(respLabel)respLabel.textContent='Responsável da pendência';
    if(descLabel)descLabel.textContent='Observação / contexto';
    if(save)save.textContent='Criar pendência';
    if(hint)hint.textContent=project?'A pendência será criada diretamente em '+agendaProjectLabel(project)+' e aparecerá automaticamente na Agenda pelo prazo informado.':'Selecione um projeto cadastrado. A pendência será criada diretamente no Acompanhamento, sem cadastro duplicado.';
  }else{
    if(type){type.value='Tarefa';type.disabled=true;}
    if(status){status.disabled=false;if(status.value==='Pendente')status.value='Planejada';syncPulseStatusControl(status);}
    if(hour){hour.disabled=false;}
    typeField?.classList.remove('disabled-field'); statusField?.classList.remove('disabled-field'); hourField?.classList.remove('disabled-field');
    if(dataLabel)dataLabel.textContent='Data';
    if(respLabel)respLabel.textContent='Responsáveis / participantes';
    if(descLabel)descLabel.textContent='Bloco de notas inicial';
    if(save)save.innerHTML='✓ &nbsp; Salvar atividade';
    if(hint)hint.textContent='Item da Agenda: atividade independente. Pendência do projeto: vínculo direto com o Acompanhamento, sem duplicação.';
    syncModalHourState();
  }
 }
 function renderSelectedManualLink(it){const box=$('#selectedLinkBox'); if(!box)return; if(!isManualPendingLink(it)){box.hidden=true; box.innerHTML=''; return;} box.hidden=false; const label=it.linked_entity_label||'Pendência vinculada'; const pid=linkedProjectId(it); box.innerHTML=`<div><strong>🔗 Pendência vinculada</strong><small>${esc(label)}</small></div>${pid?'<button type="button" id="openLinkedProjectBtn">Abrir projeto</button>':''}`; const btn=$('#openLinkedProjectBtn'); if(btn)btn.onclick=()=>{location.href='/acompanhamentos?open='+encodeURIComponent(pid)};}
 function itemKey(i){if(isAcompPendencia(i))return 'pendencia:'+String(i.pendencia_id); if(isAcompDecision(i))return 'decisao:'+String(i.decision_id); return String(i.atividade_id||i.id||[i.titulo,i.projeto,i.data,i.hora,i.tipo].join('|')).trim()}
 function ensureLinkedPendingStyles(){if(document.getElementById('ae-linked-pending-styles'))return; const st=document.createElement('style'); st.id='ae-linked-pending-styles'; st.textContent=`.agenda-task-card.linked-project .agenda-card-accent{background:#00b6ed!important}.agenda-source-chip{display:inline-flex;align-items:center;padding:4px 8px;border-radius:999px;background:rgba(0,182,237,.14);border:1px solid rgba(0,182,237,.35);color:#6fdfff;font-size:11px;font-weight:800}.card-action.project{border-color:rgba(0,182,237,.4);color:#7de5ff}.agenda-create-mode-field{padding:12px 14px;border:1px solid rgba(64,184,238,.24);border-radius:12px;background:rgba(4,50,120,.12)}.agenda-create-mode-field small{display:block;margin-top:7px;color:#91a4bf;line-height:1.4}.agenda-create-mode-field select{font-weight:750}.agenda-linked-context{margin:14px 0 4px;padding:12px 14px;border-radius:12px;border:1px solid rgba(0,182,237,.25);background:rgba(0,182,237,.07);display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap}.agenda-linked-context[hidden]{display:none}.agenda-linked-context strong{display:block;color:#dcecff}.agenda-linked-context small{display:block;color:#8fa8c7;margin-top:3px}.agenda-linked-context button{border:1px solid rgba(0,182,237,.4);background:rgba(0,182,237,.1);color:#7de5ff;border-radius:9px;padding:8px 11px;font-weight:800;cursor:pointer}.light-mode .agenda-source-chip{background:#e8f8ff;color:#006f98;border-color:#a9def1}.light-mode .card-action.project{color:#006f98;border-color:#9dcfe0}.light-mode .agenda-create-mode-field{background:#f6fbfe;border-color:#cbe8f4}.light-mode .agenda-create-mode-field small{color:#64748b}.light-mode .agenda-linked-context{background:#f0fbff;border-color:#bde4f2}.light-mode .agenda-linked-context strong{color:#17324f}.light-mode .agenda-linked-context small{color:#64748b}`; document.head.appendChild(st);}

 function orderStoreKey(){return 'ae-manual-order-'+($('#searchData')?.value||today())}
 function getManualOrder(){try{return JSON.parse(localStorage.getItem(orderStoreKey())||'[]')}catch(e){return []}}
 function setManualOrder(arr){try{localStorage.setItem(orderStoreKey(),JSON.stringify((arr||[]).filter(Boolean)))}catch(e){}}
 function manualOrderWithNewGroupItems(list=[]){
  const current=getManualOrder().filter(Boolean);
  const keys=new Set(list.map(itemKey));
  const order=current.filter(k=>keys.has(k));
  const known=new Set(order);
  const missing=[...list].filter(i=>!known.has(itemKey(i))).sort(agendaDefaultSort);
  missing.forEach(it=>{
    const k=itemKey(it);
    const rank=agendaTipoRank(it);
    let insertAt=-1;
    for(let i=order.length-1;i>=0;i--){
      const ref=list.find(x=>itemKey(x)===order[i]);
      if(ref&&agendaTipoRank(ref)===rank){insertAt=i+1;break;}
    }
    if(insertAt<0){
      insertAt=order.findIndex(ok=>{const ref=list.find(x=>itemKey(x)===ok); return ref&&agendaTipoRank(ref)>rank;});
      if(insertAt<0)insertAt=order.length;
    }
    order.splice(insertAt,0,k);
    known.add(k);
  });
  if(order.join('|')!==current.filter(k=>keys.has(k)).join('|'))setManualOrder(order);
  return order;
}
function applyManualOrder(list=[]){const order=getManualOrder(); if(!order.length)return [...list].sort(agendaDefaultSort); const finalOrder=manualOrderWithNewGroupItems(list); const pos=new Map(finalOrder.map((k,i)=>[k,i])); return [...list].sort((a,b)=>{const ak=itemKey(a), bk=itemKey(b); const ap=pos.has(ak)?pos.get(ak):999999; const bp=pos.has(bk)?pos.get(bk):999999; if(ap!==bp)return ap-bp; return agendaDefaultSort(a,b);});}
 function ensureDragStyles(){if($('#aeDragStyles'))return; document.head.insertAdjacentHTML('beforeend',`<style id="aeDragStyles">#timeline .time-row{cursor:grab;user-select:none}#timeline .time-row:active{cursor:grabbing}#timeline .item-card{position:relative}#timeline .item-card:before{content:'☰';position:absolute;right:14px;bottom:12px;opacity:.38;font-size:13px;pointer-events:none}#timeline .time-row.dragging{opacity:.45}#timeline .time-row.drag-over .item-card{outline:2px dashed #22e6e0;box-shadow:0 0 0 4px rgba(34,230,224,.12);transform:translateY(2px)}#timeline .item-card{transition:outline .16s ease,box-shadow .16s ease,transform .16s ease}</style>`)}
 function activateTodayFilter(){const d=today(); rememberAgendaDate(d); currentFilter='all'; $$('.filter-btn').forEach(x=>x.classList.remove('active')); const sd=$('#searchData'); if(sd)sd.value=d; calendarSelectedDate=d; calendarDate=new Date(String(d).slice(0,7)+'-01T00:00:00');}
 function setTodayIfEmpty(){const sd=$('#searchData'); if(sd&&!sd.value){const d=savedAgendaDate()||today(); sd.value=d; rememberAgendaDate(d); calendarSelectedDate=d;}}
 function dedupeAgendaItems(list=[]){
  const normalized=list.map(normalizeItem).map(applyCardState).filter(Boolean);
  const byStable=new Map();
  const looseOnly=[];

  normalized.forEach(i=>{
    const oid=String(i.outlook_entry_id||'').trim();
    const aid=String(i.atividade_id||(/^\d+$/.test(String(i.id||''))?i.id:'')).trim();
    const stable=oid?('outlook:'+oid):(aid?('id:'+aid):'');
    if(stable){
      const prev=byStable.get(stable);
      byStable.set(stable,preferAgendaItem(prev,i));
    }else{
      looseOnly.push(i);
    }
  });

  const stableItems=[...byStable.values()];
  const stableLooseKeys=new Set();
  stableItems.forEach(i=>itemStateKeys(i).forEach(k=>stableLooseKeys.add(k)));

  const byLoose=new Map();
  looseOnly.forEach(i=>{
    const keys=itemStateKeys(i);
    if(keys.some(k=>stableLooseKeys.has(k)))return;
    const k=keys.find(Boolean)||itemLooseKey(i);
    byLoose.set(k,preferAgendaItem(byLoose.get(k),i));
  });

  const byCanonical=new Map();
  [...stableItems,...byLoose.values()].forEach(i=>{
    const k=itemCanonicalDedupeKey(i);
    if(!k){
      byCanonical.set('raw:'+(i.id||Math.random()),i);
      return;
    }
    byCanonical.set(k,preferAgendaItem(byCanonical.get(k),i));
  });

  return sortByTime(dedupeForDisplay([...byCanonical.values()]));
 }
 function mergeItems(next=[]){items=dedupeAgendaItems([...items,...next]);}
 function extractAgendaItems(payload){
  if(!payload)return [];
  if(Array.isArray(payload))return payload;
  const out=[];
  ['items','atividades','reunioes','reuniões','items_dia_exato','items_recuperacao_abertos','items_resgate_forcado'].forEach(k=>{const v=payload[k]; if(Array.isArray(v))out.push(...v);});
  return out;
 }
 function markLineDayItems(list,day){return (list||[]).map(x=>{const item=Object.assign({},x); const itemDay=String(item.data||item.reunião?.data||'').slice(0,10); if(itemDay&&itemDay!==day){item.data_original=item.data_original||item.data; item.linha_dia_data=day;} return item;});}
function realItemDateKey(i){const d=String(i?.data_original||i?.prazo_original||i?.data||i?.reunião?.data||'').slice(0,10); return validDateKey(d)?d:''}
function isTaskLike(i){const t=String(i?.tipo||'').toLowerCase(); return /tarefa|pend|task/.test(t) || !/reuni|meeting|comit|alinhamento|acomp/.test(t)}
function isMeetingLike(i){const t=String(i?.tipo||'').toLowerCase(); const f=String(i?.fonte||i?.origem||'').toLowerCase(); return /reuni|meeting|comit|alinhamento|daily/.test(t) || /outlook|teams/.test(f) || !!i?.outlook_entry_id}
function prepareLineDayItems(list,day){const selected=String(day||today()).slice(0,10); return (list||[]).filter(Boolean).map(x=>Object.assign({},x)).filter(item=>{const realDay=realItemDateKey(item); const lineDay=String(item?.linha_dia_data||'').slice(0,10); return (lineDay&&lineDay===selected)||(realDay&&realDay===selected);}).map(item=>{item.linha_dia_data=selected; if(!item.data)item.data=selected; return item;});}
 // Cada data possui uma unica leitura ativa. As rotas se complementam sem
 // bloquear a exibicao da resposta mais rapida (antes: Promise.allSettled).
 const lineDayRequests=new Map();
 const bootToken=(window.__aeAgendaBootToken=Number(window.__aeAgendaBootToken||0)+1);
 function isActiveAgenda(){return window.__aeAgendaBootToken===bootToken;}
 async function fetchItemsForDate(d){
  if(!validDateKey(d))return;
  const day=String(d).slice(0,10);
  if(lineDayRequests.has(day))return lineDayRequests.get(day);
  const request=(async()=>{
    const cacheKey='ae-cache-agenda-day-'+day;
    const cached=[]; // Nao exibir snapshots de servidor de sessoes anteriores.
    const local=localManualCreatedCards().filter(x=>String(x.data||'').slice(0,10)===day||String(x.linha_dia_data||'').slice(0,10)===day);
    const sources=new Map();
    const isCurrentDay=()=>isActiveAgenda()&&String($('#searchData')?.value||calendarSelectedDate||today()).slice(0,10)===day;

    function showStatus(message){
      if(!isCurrentDay())return;
      const tl=$('#timeline');
      if(tl)tl.innerHTML=`<div class="empty agenda-empty" role="status">${esc(message)}</div>`;
    }
    function applyLineDayList(list,source,writeCache=true){
      const prepared=prepareLineDayItems(list,day);
      const combined=dedupeAgendaItems([...local,...prepared]);
      if(combined.length)cleanupManualCreatedStorageAgainst(combined);
      // Uma resposta vazia valida substitui os dados antigos deste dia.
      const keep=items.filter(x=>!itemBelongsToLineDay(x,day));
      items=dedupeAgendaItems([...keep,...combined]);
      // Dados remotos nao sao gravados em cache persistente da Linha do Dia.
      if(isCurrentDay())render();
      return combined.length;
    }
    async function tryRoute(url,timeoutMs,source){
      const ctrl=new AbortController();
      const timer=setTimeout(()=>ctrl.abort(),timeoutMs);
      try{
        const response=await fetch(url,{cache:'no-store',credentials:'same-origin',headers:{'Accept':'application/json'},signal:ctrl.signal});
        if(!response.ok)throw new Error('HTTP '+response.status);
        const payload=await response.json();
        if(!payload||typeof payload!=='object')throw new Error('Resposta inesperada');
        if(payload.status==='erro'||payload.status==='error'||payload.ok===false||!['items','atividades','reunioes','reuniões','items_dia_exato','items_recuperacao_abertos','items_resgate_forcado'].some(k=>Array.isArray(payload[k]))&&!Array.isArray(payload))throw new Error('Resposta sem lista de atividades');
        const found=extractAgendaItems(payload);
        return {ok:true,items:found,source};
      }catch(e){
        console.warn('[Linha do Dia] leitura '+source+' indisponivel:',e&&e.message||e);
        return {ok:false,items:[],source};
      }finally{clearTimeout(timer);}
    }

    if(cached.length)applyLineDayList(cached,'cache',false);
    else if(local.length)applyLineDayList([],'pendente-local',false);
    else showStatus('Carregando registros da Linha do Dia...');

    const prefix=encodeURIComponent(day);
    const primaryUrl=`/api/agenda/dia?data=${prefix}`;
    const secondaryUrl=`/atividades/buscar?data=${prefix}&limite=300`;
    // A consulta principal inclui os atrasados; a busca exata e apenas contingencia.
    // Render free pode levar mais de 50s para despertar.
    const alwaysOn=window.location.hostname.endsWith('.up.railway.app') || window.__PULSEOS_ALWAYS_ON__ === true;
    const primary=await tryRoute(primaryUrl,alwaysOn?15000:75000,'agenda-dia');
    if(primary.ok){applyLineDayList(primary.items,primary.source);return;}
    const secondary=await tryRoute(secondaryUrl,alwaysOn?12000:45000,'busca-dia');
    if(secondary.ok){
      applyLineDayList(secondary.items,secondary.source);
      if(isCurrentDay()){const summary=$('#agendaLineSummary');if(summary)summary.textContent+=' · Consulta parcial: atrasadas podem estar indisponiveis.';}
      return;
    }
    // Ambos os endpoints falharam. Preserva cache local e oferece retry.
    if(cached.length||local.length){
      if(isCurrentDay()){const summary=$('#agendaLineSummary');if(summary)summary.textContent='Exibindo cache local; a atualizacao sera tentada novamente ao atualizar.';}
      return;
    }
    showStatus('Nao foi possivel consultar a Linha do Dia. Clique em Atualizar para tentar novamente.');
  })();
  lineDayRequests.set(day,request);
  try{return await request;}
  finally{if(lineDayRequests.get(day)===request)lineDayRequests.delete(day);}
 }
 async function fetchItemsForMonth(d){
  const dt=new Date(String(d||today()).slice(0,7)+'-01T00:00:00'); const start=dateKey(new Date(dt.getFullYear(),dt.getMonth(),1)); const end=dateKey(new Date(dt.getFullYear(),dt.getMonth()+1,0));
  const responses=await Promise.all([
    api(`/api/agenda/periodo?inicio=${encodeURIComponent(start)}&fim=${encodeURIComponent(end)}`,{items:[]},{timeoutMs:8500}),
    api(`/atividades/buscar?inicio=${start}&fim=${end}&limite=300`,{items:[]},{timeoutMs:8500})
  ]);
  const acts=responses.flatMap(extractAgendaItems);
  const local=localManualCreatedCards().filter(x=>String(x.data||'').slice(0,10)>=start&&String(x.data||'').slice(0,10)<=end);
  const combined=dedupeAgendaItems([...local,...acts]);
  if(combined.length)cleanupManualCreatedStorageAgainst(combined);
  const outside=items.filter(x=>String(x.data||'').slice(0,10)<start||String(x.data||'').slice(0,10)>end);
  items=dedupeAgendaItems([...outside,...combined]);
  cacheWrite('ae-cache-agenda-month',{items:combined});
}
 async function fetchArchivedItems(){const aa=await api('/atividades/buscar?inicio=1900-01-01&fim=2999-12-31&limite=160',{items:[]}); const acts=(aa.items||aa.atividades||aa||[]).slice ? (aa.items||aa.atividades||aa||[]) : []; const localArchived=localArchivedSnapshots(); mergeItems([...acts,...localArchived]); return [...acts,...localArchived].filter(isArchivedItem).length;}
 mergeItems([...localManualCreatedCards(),...atividades,...(p.items||[]),...outlookReunioes.map(x=>({...x,tipo:x.tipo||'Reunião',origem:x.origem||'Outlook'}))]);
 // Sincronizacao de rascunhos somente quando existem cards pendentes.
 if(readManualCreatedCards().some(x=>!activityIdOf(x)||x.pending_sync===true)){
  retryManualCreatedCards().then(()=>fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today())).catch(e=>console.warn('Sincronizacao de rascunhos falhou',e));
 }
 if(!items.length) items=[];
 function atividadePayload(it){return {data:it.data||today(),hora_inicio:it.hora||'',hora_fim:'',titulo:it.titulo||'Novo item',tipo:normalizeType(it.tipo),status:it.status||'Em andamento',prioridade:it.prioridade||'Média',projeto:it.projeto||'',pessoas:it.responsaveis||'',outlook_emails:'',descricao:normalizeNoteHtml(it.descricao||''),objetivo:'',pauta:'',decisao_esperada:'',checklist:'',proximo_passo:'',teams_link:'',recorrente:false,frequencia_recorrencia:'',ocorrencias_recorrencia:1,linked_entity_type:it.linked_entity_type||'',linked_entity_id:Number(it.linked_entity_id||0),linked_entity_label:it.linked_entity_label||'',linked_acompanhamento_id:Number(it.linked_acompanhamento_id||0)}}
 function agendaActionPayload(it){const selectedDate=String(it?.data||$('#searchData')?.value||calendarSelectedDate||today()).slice(0,10); return {id:String(it?.id||''),atividade_id:activityIdOf(it),outlook_entry_id:String(it?.outlook_entry_id||''),titulo:it?.titulo||'',projeto:it?.projeto||'',tipo:normalizeType(it?.tipo||'Reunião'),data:selectedDate,hora:it?.hora||it?.hora_inicio||'',status:it?.status||'',loose_key:itemLooseKey(it),motivo:'acao_usuario'};}
 function isAbortOrTimeoutError(e){const msg=String((e&&e.message)||e||'').toLowerCase(); const name=String((e&&e.name)||'').toLowerCase(); return name.includes('abort')||msg.includes('abort')||msg.includes('timeout')||msg.includes('signal is aborted')||msg.includes('the user aborted a request')||msg.includes('without reason')||msg.includes('tempo limite de leitura excedido');}
 function sleepMs(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
 async function fetchJsonNoAbort(url,opts){
  const cleanOpts=Object.assign({},opts||{}); delete cleanOpts.timeoutMs; delete cleanOpts.throwOnError;
  const r=await fetch(url,Object.assign({cache:'no-store'},cleanOpts));
  const t=await r.text(); let j={}; try{j=t?JSON.parse(t):{}}catch(e){j={raw:t}}
  if(!r.ok)pulseThrowHttpError(r,j);
  return j;
 }
 function persistedCandidateMatches(src,cand){if(!src||!cand)return false; const sd=String(src.data||'').slice(0,10), cd=String(cand.data||cand.data_inicio||'').slice(0,10); if(sd&&cd&&sd!==cd)return false; const st=normKey(src.titulo||''), ct=normKey(cand.titulo||cand.nome||''); if(st&&ct&&st!==ct)return false; const sp=normKey(src.projeto||''), cp=normKey(cand.projeto||''); if(sp&&cp&&sp!==cp)return false; const sh=String(src.hora||'').slice(0,5), ch=String(cand.hora||cand.hora_inicio||'').slice(0,5); if(sh&&ch&&sh!==ch)return false; return true;}
 async function findPersistedCardAfterSave(it){const d=String(it&&it.data||today()).slice(0,10); const urls=[`/api/agenda/dia?data=${encodeURIComponent(d)}&_=${Date.now()}`,`/atividades/buscar?data=${encodeURIComponent(d)}&limite=300&_=${Date.now()}`]; for(const url of urls){try{const payload=await api(url,{items:[]},{timeoutMs:18000}); const list=extractAgendaItems(payload).map(normalizeItem); const found=list.find(x=>persistedCandidateMatches(it,x)); if(found)return found;}catch(e){console.warn('Validação pós-salvamento falhou em',url,e);}} return null;}
 async function persistItem(it){
 if(isAcompPendencia(it)){
  const pid=Number(it.pendencia_id||0); if(!pid)throw new Error('Pendência vinculada sem identificador.');
  const payload={id:pid,atividade_id:Number(it.acompanhamento_id||0),descricao:String(it.titulo||'').trim()||'Pendência do projeto',responsavel:String(it.responsaveis||'').trim(),prazo:String(it.data||it.prazo_original||'').slice(0,10),prioridade:it.prioridade||'Média',status:/concl/i.test(String(it.status||''))?'Concluída':'Aberta',observacao:notePlainText(it.descricao||'')};
  const result=await api('/api/acompanhamentos/pendencias/'+encodeURIComponent(pid),null,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});
  if(result&&result.item){const saved=result.item; it.titulo=saved.descricao||it.titulo; it.responsaveis=saved.responsavel||it.responsaveis; it.data=String(saved.prazo||it.data||'').slice(0,10); it.prazo_original=it.data; it.prioridade=saved.prioridade||it.prioridade; it.status=/concl/i.test(String(saved.status||''))?'Concluído':'Pendente'; it.descricao=saved.observacao||it.descricao;}
  return it;
 }
 const payload=atividadePayload(it);
 const savePayload=Object.assign({},payload,{id:it.id,atividade_id:it.atividade_id,outlook_entry_id:it.outlook_entry_id||'',responsaveis:it.responsaveis||payload.pessoas||'',origem:it.origem||it.fonte||'Agenda Executiva'});
 async function applyCreated(created){
  if(!created||created.ok!==true||!created.id)throw new Error((created&&created.detail)||(created&&created.erro)||'Backend não confirmou o salvamento do card.');
  const saved=created.item?normalizeItem(created.item):null;
  it.atividade_id=String(created.id); it.id=String(created.id);
  if(saved){Object.assign(it,saved,{id:String(created.id),atividade_id:String(created.id)});}
  clearCardState(it); removeManualCreatedCard(it); return it;
 }
 // Incidente 3949: não usar AbortController no salvamento principal.
 // O backend pode demorar em plano gratuito/Render; abortar a requisição gerava alerta falso
 // mesmo quando o card era salvo. Aqui aguardamos a resposta real e só validamos depois se necessário.
 try{
  const created=await fetchJsonNoAbort('/api/agenda/salvar-card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(savePayload)});
  return await applyCreated(created);
 }catch(e){
  if(pulseIsAuthError(e))throw pulseAuthError();
  console.warn('Salvamento principal do card falhou; validando no banco antes de reportar erro',e);
  await sleepMs(1800);
  const found=await findPersistedCardAfterSave(it);
  if(found){
   Object.assign(it,found,{id:String(activityIdOf(found)||found.id||it.id),atividade_id:String(activityIdOf(found)||found.id||it.atividade_id||'')});
   clearCardState(it); removeManualCreatedCard(it); return it;
  }
  // Uma segunda tentativa sem abort ainda é mais segura que manter a cópia local invisível para outros usuários.
  await sleepMs(1200);
  const created2=await fetchJsonNoAbort('/api/agenda/salvar-card',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(savePayload)});
  return await applyCreated(created2);
 }
}
 async function persistItemAgendaFields(it){if(!it)return it; return persistItem(it);}
 let currentFilter='all'; let overdueTypeFilter='tarefa'; let overdueItemsCache=[]; let selected=null; let calendarDate=new Date(savedAgendaDate()+'T00:00:00'); let calendarSelectedDate=savedAgendaDate();
 let uxQuickFilter='all'; let quickReprogramTarget=null; let agendaScrollRestored=false; const AGENDA_UX_STATE_KEY='ae-agenda-ux-v4011';
 let reminders=[]; let selectedReminder=null; let reminderTab='ativos';
 const reminderCacheKey='ae-card-reminders-v2';
 function activityIdOf(it){if(isAcompPendencia(it))return null; return it?.atividade_id||(/^\d+$/.test(String(it?.id||''))?it.id:null)}

function readCardStates(){try{return JSON.parse(localStorage.getItem(CARD_STATE_KEY)||'{}')||{}}catch(e){return {}}}
function writeCardStates(map){try{localStorage.setItem(CARD_STATE_KEY,JSON.stringify(map||{}))}catch(e){}}
function normStatePart(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');}
function normStateTime(v){const t=String(v||'').trim(); const m=t.match(/(\d{1,2}):(\d{2})/); return m?String(m[1]).padStart(2,'0')+':'+m[2]:'';}
function normDedupeProject(v){let p=normStatePart(v||''); if(!p||(/projeto/.test(p)&&/informado/.test(p)))return 'projeto nao informado'; return p;}
function normDedupeTitle(v){return normStatePart(v||'').replace(/\bjackeline\b/g,'').replace(/\s+/g,' ').trim();}
function isManualLikeItem(it){const origem=normStatePart(it?.origem||it?.fonte||''); const desc=normStatePart(it?.descricao||it?.pauta||it?.anotacoes||''); const oid=String(it?.outlook_entry_id||'').trim(); return !oid || /agenda executiva|manual|local/.test(origem) || /registro criado manualmente/.test(desc);}
function isOutlookLikeItem(it){const origem=normStatePart(it?.origem||it?.fonte||''); const tipo=normStatePart(it?.tipo||''); return !!String(it?.outlook_entry_id||'').trim() || /outlook|teams|microsoft/.test(origem) || /reuniao|meeting/.test(tipo);}
function itemOutlookVisualKey(it){const title=normDedupeTitle(it?.titulo||''); const date=String(it?.data||'').slice(0,10); if(title&&date&&isOutlookLikeItem(it))return ['visual-outlook',title,date,normStateTime(it?.hora||it?.hora_inicio||'')].join('|'); return ''; }
function itemLooseKey(it){return 'loose:'+[it?.titulo||'',String(it?.data||'').slice(0,10),normStateTime(it?.hora||it?.hora_inicio||''),it?.projeto||'',normalizeType(it?.tipo||'')].map(normStatePart).join('|');}
function itemLooseKeyNoProject(it){return 'loose2:'+[it?.titulo||'',String(it?.data||'').slice(0,10),normStateTime(it?.hora||it?.hora_inicio||''),normalizeType(it?.tipo||'')].map(normStatePart).join('|');}
function itemLooseKeyNoTime(it){return 'loose3:'+[it?.titulo||'',String(it?.data||'').slice(0,10),it?.projeto||'',normalizeType(it?.tipo||'')].map(normStatePart).join('|');}
function itemLooseKeyTitleDate(it){return 'loose4:'+[it?.titulo||'',String(it?.data||'').slice(0,10)].map(normStatePart).join('|');}
function itemCanonicalDedupeKey(it){
  const title=normDedupeTitle(it?.titulo||'');
  const date=String(it?.data||'').slice(0,10);
  if(title&&date&&isManualLikeItem(it)){
    return ['manual',title,date,normDedupeProject(it?.projeto)].join('|');
  }
  const outlookVisual=itemOutlookVisualKey(it);
  if(outlookVisual)return outlookVisual;
  const oid=String(it?.outlook_entry_id||'').trim();
  if(oid)return 'outlook:'+oid;
  if(title&&date){return ['loose',title,date,normDedupeProject(it?.projeto)].join('|');}
  return '';
}
function itemDisplayDedupeKey(it){
  const title=normDedupeTitle(it?.titulo||'');
  const date=String(it?.data||'').slice(0,10);
  if(!title||!date)return '';
  // Chave visual final: para a linha do dia, cards manuais iguais precisam ser um unico card,
  // mesmo que tenham id, origem, tipo, hora ou variação de projeto diferentes.
  if(isManualLikeItem(it))return ['visual-manual',title,date,normDedupeProject(it?.projeto)].join('|');
  const outlookVisual=itemOutlookVisualKey(it);
  if(outlookVisual)return outlookVisual;
  const oid=String(it?.outlook_entry_id||'').trim();
  if(oid)return 'outlook:'+oid;
  return ['visual',title,date,normDedupeProject(it?.projeto)].join('|');
}
function dedupeForDisplay(list=[]){
  const map=new Map();
  (list||[]).filter(Boolean).forEach(it=>{
    const k=itemDisplayDedupeKey(it)||itemCanonicalDedupeKey(it)||itemStateKey(it)||String(it.id||Math.random());
    map.set(k,preferAgendaItem(map.get(k),it));
  });
  return [...map.values()];
}
function cleanupManualCreatedStorageAgainst(list=[]){
  try{
    const stableKeys=new Set((list||[]).filter(x=>activityIdOf(x)).map(itemDisplayDedupeKey).filter(Boolean));
    const cleaned=readManualCreatedCards().filter(x=>!stableKeys.has(itemDisplayDedupeKey(x)));
    writeManualCreatedCards(dedupeForDisplay(cleaned));
  }catch(e){}
}
function itemHasRealBackendId(it){return /^\d+$/.test(String(it?.atividade_id||it?.id||''));}
function itemScoreForDedupe(it){
  let score=0;
  if(itemHasRealBackendId(it))score+=1000;
  if(!it?.local_pending&&!it?.pending_sync)score+=200;
  if(String(it?.origem||it?.fonte||'').toLowerCase().includes('outlook'))score+=100;
  if(normStateTime(it?.hora||it?.hora_inicio||''))score+=35;
  if(it?.tipo)score+=8;
  if(it?.descricao)score+=20;
  if(it?.responsaveis)score+=10;
  const idn=Number(it?.atividade_id||it?.id||0);
  if(Number.isFinite(idn))score+=Math.min(idn,999999)/1000000;
  return score;
}
function preferAgendaItem(a,b){
  if(!a)return Object.assign({},b||{});
  if(!b)return Object.assign({},a||{});
  const keep=itemScoreForDedupe(b)>=itemScoreForDedupe(a)?b:a;
  const other=keep===b?a:b;
  return Object.assign({},other||{},keep||{});
}
function itemStateKeys(it){const keys=[]; if(isAcompPendencia(it))keys.push('pendencia:'+String(it.pendencia_id)); const oid=String(it?.outlook_entry_id||'').trim(); if(oid)keys.push('outlook:'+oid); const id=activityIdOf(it); if(id)keys.push('id:'+String(id)); keys.push(itemLooseKey(it),itemLooseKeyNoProject(it),itemLooseKeyNoTime(it),itemLooseKeyTitleDate(it)); return Array.from(new Set(keys.filter(Boolean)));}
function itemStateKey(it){return itemStateKeys(it)[0]||itemLooseKey(it);}
function getCardState(it){const map=readCardStates(); for(const k of itemStateKeys(it)){if(map[k])return map[k];} return null;}
function snapshotCard(it,status){return {id:String(it?.id||''),atividade_id:it?.atividade_id||'',outlook_entry_id:it?.outlook_entry_id||'',titulo:it?.titulo||'Registro sem título',projeto:it?.projeto||'Projeto não informado',tipo:normalizeType(it?.tipo||'Reunião'),data:String(it?.data||today()).slice(0,10),hora:it?.hora||'',status:status||it?.status||'Arquivada',descricao:it?.descricao||'',responsaveis:it?.responsaveis||'',origem:it?.origem||it?.fonte||'Agenda',fonte:it?.fonte||it?.origem||'Agenda'}}
function saveCardState(it,action,status){if(!it)return; const map=readCardStates(); const primary=itemStateKey(it); const rec={key:primary,aliases:itemStateKeys(it),action,status:status||it.status||'',item:snapshotCard(it,status||it.status),updated_at:new Date().toISOString()}; rec.aliases.forEach(k=>map[k]=rec); writeCardStates(map);}
function clearCardState(it){if(!it)return; const map=readCardStates(); itemStateKeys(it).forEach(k=>delete map[k]); writeCardStates(map);}
function applyCardState(it){if(!it)return null; const st=getCardState(it); if(!st)return it; if(st.action==='deleted')return null; if(st.action==='archived'){return Object.assign({},it,st.item||{},{status:'Arquivada',arquivada:true});} if(st.action==='completed'){return Object.assign({},it,st.item||{},{status:'Concluído',arquivada:true});} return it;}
function localArchivedSnapshots(){const seen=new Set(); return Object.values(readCardStates()).filter(st=>st&&/archived|completed/.test(String(st.action||''))).filter(st=>{const k=st.key||JSON.stringify(st.item||{}); if(seen.has(k))return false; seen.add(k); return true;}).map(st=>Object.assign({},st.item||{},{status:(st.action==='completed'?'Concluído':'Arquivada'),arquivada:true}));}


function readManualCreatedCards(){try{return JSON.parse(localStorage.getItem(MANUAL_CREATED_KEY)||'[]')||[]}catch(e){return []}}
function writeManualCreatedCards(list){try{localStorage.setItem(MANUAL_CREATED_KEY,JSON.stringify((list||[]).slice(-500)))}catch(e){}}
function manualCreatedKey(it){return itemStateKey(it)||('manual:'+String(it?.id||Date.now()))}
function upsertManualCreatedCard(it){if(!it)return; const key=manualCreatedKey(it); const snap=Object.assign({},snapshotCard(it,it.status||'Em andamento'),{id:String(it.id||key),atividade_id:it.atividade_id||'',pending_sync:!activityIdOf(it),_manual_key:key,updated_at:new Date().toISOString()}); const list=readManualCreatedCards().filter(x=>String(x._manual_key||manualCreatedKey(x))!==key); list.push(snap); writeManualCreatedCards(list);}
function removeManualCreatedCard(it){if(!it)return; const key=manualCreatedKey(it); writeManualCreatedCards(readManualCreatedCards().filter(x=>String(x._manual_key||manualCreatedKey(x))!==key));}
function localManualCreatedCards(){
 const all=readManualCreatedCards();
 const pending=all.map(x=>Object.assign({origem:'Agenda Executiva'},x,{local_pending:!activityIdOf(x)})).filter(x=>!activityIdOf(x)||x.pending_sync===true);
 return dedupeAgendaItems(pending).filter(x=>!getCardState(x));
} 
function cleanupConfirmedManualCards(){
 const original=readManualCreatedCards();
 const byKey=new Map();
 original.filter(x=>!activityIdOf(x)||x.pending_sync===true).forEach(x=>{
   const k=itemCanonicalDedupeKey(x)||manualCreatedKey(x);
   byKey.set(k,preferAgendaItem(byKey.get(k),x));
 });
 const cleaned=[...byKey.values()];
 if(cleaned.length!==original.length)writeManualCreatedCards(cleaned);
}
async function retryManualCreatedCards(){cleanupConfirmedManualCards(); const pending=readManualCreatedCards().filter(x=>!activityIdOf(x)||x.pending_sync===true); if(!pending.length)return; try{await pulseRequireAuthenticated();}catch(e){console.warn('Rascunhos aguardando autenticação para sincronizar',e);return;} for(const card of pending){try{await persistItem(card); if(activityIdOf(card))removeManualCreatedCard(card);}catch(e){console.warn('AE pending manual card not synced yet',e);if(pulseIsAuthError(e))break;}} cleanupConfirmedManualCards();}
 // V4249: lembretes internos tem armazenamento resiliente. Nunca exigir API de e-mail/servidor.
 let reminderMemoryCache=null;
 let reminderDbPromise=null;
 function reminderDb(){
  if(reminderDbPromise)return reminderDbPromise;
  reminderDbPromise=new Promise(resolve=>{
   if(!window.indexedDB){resolve(null);return;}
   try{const req=indexedDB.open('pulseos-internal-reminders',1);
    req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('cache'))req.result.createObjectStore('cache');};
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>resolve(null);
    req.onblocked=()=>resolve(null);
   }catch(e){resolve(null);}
  });
  return reminderDbPromise;
 }
 async function reminderDbGet(){const db=await reminderDb();if(!db)return null;return new Promise(resolve=>{try{const tx=db.transaction('cache','readonly');const req=tx.objectStore('cache').get(reminderCacheKey);req.onsuccess=()=>resolve(Array.isArray(req.result)?req.result:null);req.onerror=()=>resolve(null);}catch(e){resolve(null);}});}
 async function reminderDbPut(list){const db=await reminderDb();if(!db)return false;return new Promise(resolve=>{try{const tx=db.transaction('cache','readwrite');tx.objectStore('cache').put(list,reminderCacheKey);tx.oncomplete=()=>resolve(true);tx.onerror=()=>resolve(false);tx.onabort=()=>resolve(false);}catch(e){resolve(false);}});}
 function readLocalReminders(){
  let stored=[];try{const v=JSON.parse(localStorage.getItem(reminderCacheKey)||'[]');if(Array.isArray(v))stored=v;}catch(e){}
  let session=[];try{const v=JSON.parse(sessionStorage.getItem(reminderCacheKey)||'[]');if(Array.isArray(v))session=v;}catch(e){}
  return mergeReminderLists([],mergeReminderLists(stored,mergeReminderLists(session,reminderMemoryCache||[])));
 }
 function writeLocalReminders(list){
  reminderMemoryCache=(list||[]).slice(0,500);
  try{localStorage.setItem(reminderCacheKey,JSON.stringify(reminderMemoryCache));}catch(e){try{sessionStorage.setItem(reminderCacheKey,JSON.stringify(reminderMemoryCache));}catch(_) {}}
  // A gravacao em IndexedDB nao depende da quota do localStorage.
  return reminderDbPut(reminderMemoryCache);
 }
 async function hydrateLocalReminders(){
  const stored=await reminderDbGet();
  if(Array.isArray(stored)&&stored.length){
   reminderMemoryCache=mergeReminderLists(stored,readLocalReminders());
   return reminderMemoryCache;
  }
  return readLocalReminders();
 }
 async function persistReminderLocally(item){
  const current=await hydrateLocalReminders();
  const updated=mergeReminderLists([],current.filter(x=>activeReminderKey(normalizeReminderItem(x))!==activeReminderKey(normalizeReminderItem(item))).concat([item]));
  reminderMemoryCache=updated;
  const dbSaved=await reminderDbPut(updated);
  let localSaved=false;
  try{localStorage.setItem(reminderCacheKey,JSON.stringify(updated));localSaved=true;}catch(e){try{sessionStorage.setItem(reminderCacheKey,JSON.stringify(updated));}catch(_) {}}
  return dbSaved||localSaved;
 }
const COMPLETE_KEY='ae-completion-log';
function readCompletionLog(){try{return JSON.parse(localStorage.getItem(COMPLETE_KEY)||'[]')||[]}catch(e){return []}}
function writeCompletionLog(list){try{localStorage.setItem(COMPLETE_KEY,JSON.stringify((list||[]).slice(-1000)))}catch(e){}}
function logCompletedItem(it){
 if(!it)return;
 const nowIso=new Date().toISOString();
 const originalDate=String(it.data||'').slice(0,10)||'';
 const overdue=!!(originalDate && originalDate<today());
 const record={key:[String(it.atividade_id||it.id||''),originalDate,String(it.titulo||''),nowIso.slice(0,10)].join('|'),id:String(it.atividade_id||it.id||''),titulo:String(it.titulo||''),projeto:String(it.projeto||''),tipo:normalizeType(it.tipo),original_data:originalDate,concluido_em:nowIso,concluido_dia:nowIso.slice(0,10),atrasada:overdue};
 const list=readCompletionLog().filter(x=>String(x.key)!==record.key);
 list.push(record);
 writeCompletionLog(list);
}
 function normalizeReminderItem(r){const x=Object.assign({id:'',atividade_id:'',titulo:'Card sem título',projeto:'',tipo:'Card',card_status:'',card_data:'',data_lembrete:today(),hora_lembrete:'09:00',texto:'',status:'Ativo'},r||{}); if(!x.id)x.id='local-'+String(x.atividade_id||Date.now()); x.atividade_id=String(x.atividade_id||''); x.status=x.status||'Ativo'; x.hora_lembrete=String(x.hora_lembrete||'09:00').slice(0,5); return x;}
 function activeReminderKey(r){const st=String(r?.status||'').toLowerCase(); if(!/^concl|remov/.test(st)&&r?.atividade_id)return 'active-'+String(r.atividade_id); return 'id-'+String(r?.id||'');}
 function mergeReminderLists(server,local){const map=new Map(); [...(local||[]),...(server||[])].forEach(r=>{const item=normalizeReminderItem(r); const key=activeReminderKey(item); if(key)map.set(key,item);}); return [...map.values()];}
 function upsertLocalReminder(r){if(!r)return null; const item=normalizeReminderItem(r); const key=activeReminderKey(item); const list=readLocalReminders().filter(x=>activeReminderKey(normalizeReminderItem(x))!==key); list.unshift(item); writeLocalReminders(list); return item;}
 function updateLocalReminderStatus(id,status){const list=readLocalReminders().map(x=>String(x.id)===String(id)?Object.assign({},x,{status,atualizado_em:new Date().toISOString(),concluido_em:/concl/i.test(status)?new Date().toISOString():x.concluido_em}):x); writeLocalReminders(list);}
 function reminderDateTimeValue(r){const d=String(r?.data_lembrete||''); const h=String(r?.hora_lembrete||'00:00').slice(0,5)||'00:00'; return new Date(`${d}T${h}:00`).getTime()||0;}
 function reminderGroup(r){if(String(r?.status||'').toLowerCase().startsWith('concl'))return 'Concluídos'; const d=String(r?.data_lembrete||''); if(d<today())return 'Vencidos'; if(d===today())return 'Hoje'; return 'Próximos';}
 function updateReminderCount(){const active=reminders.filter(r=>!/^concl|remov/i.test(String(r.status||''))); const due=active.filter(r=>String(r.data_lembrete||'')<=today()).length; const c=$('#reminderCount'); if(c)c.textContent=String(due||active.length||0); const btn=$('#openRemindersBtn'); if(btn)btn.classList.toggle('has-reminders',active.length>0);}
 async function loadReminders(){await hydrateLocalReminders();const st=reminderTab==='concluidos'?'concluído':'ativos'; const r=await api('/api/lembretes?status='+encodeURIComponent(st),{items:[]}); const server=Array.isArray(r.items)?r.items:[]; reminders=mergeReminderLists(server,readLocalReminders()); updateReminderCount(); renderReminderDrawer(); if(selected)await renderSelectedReminder(selected);}
 function selectedReminderFor(it){const id=String(activityIdOf(it)||''); if(!id)return null; return reminders.find(r=>String(r.atividade_id)===id&&!/^concl|remov/i.test(String(r.status||'')))||null;}
 async function renderSelectedReminder(it){const box=$('#selectedReminderBox'); if(!box)return; const id=activityIdOf(it); if(!id){box.innerHTML='<div class="selected-reminder-empty">Salve o card para definir lembrete.</div>'; selectedReminder=null; return;} reminders=mergeReminderLists([],readLocalReminders()).concat(reminders.filter(r=>!readLocalReminders().some(l=>activeReminderKey(normalizeReminderItem(l))===activeReminderKey(normalizeReminderItem(r))))); let r=selectedReminderFor(it); if(!r){const resp=await api('/api/lembretes/atividade/'+encodeURIComponent(id),{item:null}); r=resp.item; if(r){reminders=mergeReminderLists([r],readLocalReminders());}}
 selectedReminder=r||null; if(!r){box.innerHTML='<div class="selected-reminder-empty">Nenhum lembrete ativo neste card.</div>';return;} box.innerHTML=`<div class="selected-reminder-active"><span>🔔</span><div><strong>Lembrete: ${esc(fmt(r.data_lembrete))}${r.hora_lembrete?' às '+esc(String(r.hora_lembrete).slice(0,5)):''}</strong><small>${esc(r.texto||'Sem observação.')}</small></div><button class="mini-action" id="editSelectedReminderBtn">Editar</button><button class="mini-action primary" id="completeSelectedReminderBtn">Concluir</button></div>`; $('#editSelectedReminderBtn').onclick=openReminderModal; $('#completeSelectedReminderBtn').onclick=()=>completeReminder(r.id);}
 function quickReminderDate(kind){const now=new Date(); if(kind==='today'){now.setHours(Math.max(now.getHours()+2,16),0,0,0);} if(kind==='tomorrow'){now.setDate(now.getDate()+1); now.setHours(9,0,0,0);} if(kind==='2days'){now.setDate(now.getDate()+2); now.setHours(9,0,0,0);} if(kind==='nextweek'){now.setDate(now.getDate()+7); now.setHours(9,0,0,0);} return {d:now.toISOString().slice(0,10),h:String(now.getHours()).padStart(2,'0')+':'+String(now.getMinutes()).padStart(2,'0')};}
 function openReminderModal(){if(!selected){alert('Selecione um card antes de definir lembrete.');return;} reminders=mergeReminderLists([],readLocalReminders()).concat(reminders.filter(r=>!readLocalReminders().some(l=>activeReminderKey(normalizeReminderItem(l))===activeReminderKey(normalizeReminderItem(r))))); const r=selectedReminderFor(selected)||selectedReminder; $('#reminderModal')?.classList.remove('hidden'); $('#reminderModalSubtitle').textContent=selected.titulo||'Card selecionado'; const d=$('#reminderDate'), h=$('#reminderTime'), t=$('#reminderText'); if(r){d.value=r.data_lembrete||today(); h.value=String(r.hora_lembrete||'09:00').slice(0,5); t.value=r.texto||'';}else{const q=quickReminderDate('tomorrow'); d.value=q.d; h.value=q.h; t.value='';} }
 function closeReminderModal(){ $('#reminderModal')?.classList.add('hidden'); }
 async function saveReminder(){if(!selected)return; const btn=$('#saveReminderBtn'); const oldTxt=btn?btn.textContent:''; if(btn){btn.disabled=true;btn.textContent='Salvando...';} try{let id=activityIdOf(selected); if(!id){await persistItemAgendaFields(selected); id=activityIdOf(selected);} if(!id){alert('Não foi possível identificar o card para salvar o lembrete.');return;} const payload={data_lembrete:$('#reminderDate').value||today(),hora_lembrete:$('#reminderTime').value||'09:00',texto:$('#reminderText').value||''}; const localItem=upsertLocalReminder({id:'local-'+id,atividade_id:id,titulo:selected.titulo,projeto:selected.projeto,tipo:selected.tipo,card_status:selected.status,card_data:selected.data,data_lembrete:payload.data_lembrete,hora_lembrete:payload.hora_lembrete,texto:payload.texto,status:'Ativo'}); reminders=mergeReminderLists([],readLocalReminders()); selectedReminder=localItem; updateReminderCount(); renderReminderDrawer(); await renderSelectedReminder(selected); closeReminderModal(); const r=await api('/api/lembretes/atividade/'+encodeURIComponent(id),{ok:false},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),timeoutMs:5000}); if(r&&r.item){const list=readLocalReminders().filter(x=>String(x.id)!==String(localItem.id)); writeLocalReminders(list); upsertLocalReminder(r.item); reminders=mergeReminderLists([r.item],readLocalReminders()); updateReminderCount(); renderReminderDrawer(); await renderSelectedReminder(selected);} } finally{if(btn){btn.disabled=false;btn.textContent=oldTxt||'Salvar lembrete';}}}
 async function completeReminder(id){if(!id)return; updateLocalReminderStatus(id,'Concluído'); reminders=mergeReminderLists([],readLocalReminders()); updateReminderCount(); renderReminderDrawer(); if(selected)await renderSelectedReminder(selected); if(!String(id).startsWith('local-'))await api('/api/lembretes/'+encodeURIComponent(id)+'/status',{},{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'Concluído'})}); await loadReminders();}
 async function removeReminder(id=(selectedReminder&&selectedReminder.id)){if(!id)return; updateLocalReminderStatus(id,'Removido'); closeReminderModal(); reminders=mergeReminderLists([],readLocalReminders()); updateReminderCount(); renderReminderDrawer(); if(selected)await renderSelectedReminder(selected); if(!String(id).startsWith('local-'))await api('/api/lembretes/'+encodeURIComponent(id)+'/status',{},{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status:'Removido'})}); await loadReminders();}
 async function postponeReminder(r,kind='tomorrow'){const q=quickReminderDate(kind); const updated=upsertLocalReminder(Object.assign({},r,{data_lembrete:q.d,hora_lembrete:q.h,status:'Ativo'})); reminders=mergeReminderLists([],readLocalReminders()); updateReminderCount(); renderReminderDrawer(); if(!String(r.id).startsWith('local-'))await api('/api/lembretes/'+encodeURIComponent(r.id)+'/adiar',{},{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({data_lembrete:q.d,hora_lembrete:q.h,texto:r.texto||''})}); await loadReminders();}
 async function openReminderCard(r){let it=items.find(x=>String(activityIdOf(x))===String(r.atividade_id)||String(x.id)===String(r.atividade_id)); const d=r.card_data||r.data_lembrete; if(!it&&d){await fetchItemsForDate(d); it=items.find(x=>String(activityIdOf(x))===String(r.atividade_id)||String(x.id)===String(r.atividade_id));} if(it){if(d){const sd=$('#searchData'); if(sd)sd.value=String(it.data||d).slice(0,10); rememberAgendaDate(String(it.data||d).slice(0,10));} render(); select(it); closeReminderDrawer();}else alert('Card não encontrado na base atual.');}
 function renderReminderDrawer(){const box=$('#reminderList'); if(!box)return; reminders=mergeReminderLists([],readLocalReminders()).concat(reminders.filter(r=>!readLocalReminders().some(l=>activeReminderKey(normalizeReminderItem(l))===activeReminderKey(normalizeReminderItem(r))))); updateReminderCount(); const q=($('#reminderSearch')?.value||'').toLowerCase().trim(); const list=reminders.filter(r=>{const hay=`${r.titulo} ${r.projeto} ${r.texto} ${r.data_lembrete} ${r.hora_lembrete}`.toLowerCase(); const active=!/^concl|remov/i.test(String(r.status||'')); if(reminderTab==='ativos'&&!active)return false; if(reminderTab==='concluidos'&&!/^concl/i.test(String(r.status||'')))return false; return !q||hay.includes(q);}).sort((a,b)=>reminderDateTimeValue(a)-reminderDateTimeValue(b)); const groups=['Vencidos','Hoje','Próximos','Concluídos']; let html=''; groups.forEach(g=>{const arr=list.filter(r=>reminderGroup(r)===g); if(!arr.length)return; html+=`<div class="reminder-group"><h3>${g}</h3>${arr.map(r=>`<article class="reminder-card ${g==='Vencidos'?'is-late':''}" data-reminder-id="${esc(r.id)}"><div class="reminder-card-top"><strong>${esc(r.titulo)}</strong><span>${esc(fmt(r.data_lembrete))}${r.hora_lembrete?' '+esc(String(r.hora_lembrete).slice(0,5)):''}</span></div><small>${esc(r.projeto||'Projeto não informado')} • ${esc(r.tipo||'Card')}</small><p>${esc(r.texto||'Sem observação.')}</p><div class="reminder-card-actions"><button class="mini-action" data-reminder-action="open">Abrir</button>${g!=='Concluídos'?'<button class="mini-action" data-reminder-action="postpone">Adiar</button><button class="mini-action primary" data-reminder-action="complete">Concluir</button><button class="mini-action delete" data-reminder-action="remove">Remover</button>':''}</div></article>`).join('')}</div>`;}); box.innerHTML=html||'<div class="empty">Nenhum lembrete encontrado.</div>'; $$('#reminderList [data-reminder-action]').forEach(btn=>btn.onclick=async e=>{e.stopPropagation(); const card=btn.closest('[data-reminder-id]'); const r=reminders.find(x=>String(x.id)===String(card.dataset.reminderId)); if(!r)return; const act=btn.dataset.reminderAction; if(act==='open')await openReminderCard(r); if(act==='postpone')await postponeReminder(r,'tomorrow'); if(act==='complete')await completeReminder(r.id); if(act==='remove')await removeReminder(r.id);});}
 function openReminderDrawer(){reminderTab='ativos'; $('#reminderDrawer')?.classList.remove('hidden'); reminders=mergeReminderLists([],readLocalReminders()); renderReminderDrawer(); loadReminders();}
 function closeReminderDrawer(){ $('#reminderDrawer')?.classList.add('hidden'); }

 function setMainDayFilter(d){if(d)rememberAgendaDate(d); calendarSelectedDate=d||savedAgendaDate(); const el=$('#searchData'); if(el)el.value=calendarSelectedDate; currentFilter='all'; overdueItemsCache=[]; $$('.filter-btn').forEach(x=>x.classList.remove('active')); render();}
 function itemBelongsToLineDay(i,d){const day=String(d||'').slice(0,10); const real=realItemDateKey(i); const line=String(i?.linha_dia_data||'').slice(0,10); if(!validDateKey(day))return false; return line===day||real===day;}
 function itemBelongsToExactDay(i,d){const day=String(d||'').slice(0,10); return validDateKey(day)&&realItemDateKey(i)===day;}
 function itemsByDate(d){return items.filter(i=>itemBelongsToExactDay(i,d)&&!isArchivedItem(i));}
 function monthName(d){return d.toLocaleDateString('pt-BR',{month:'long',year:'numeric'}).replace(/^./,c=>c.toUpperCase())}
 function renderCalendarModal(selectedDay=calendarSelectedDate){
   const grid=$('#calendarDaysGrid'); if(!grid)return; calendarSelectedDate=selectedDay||today();
   const y=calendarDate.getFullYear(), m=calendarDate.getMonth();
   const first=new Date(y,m,1), last=new Date(y,m+1,0); const start=first.getDay();
   $('#calendarMonthTitle').textContent=monthName(calendarDate); $('#calendarSelectedTitle').textContent='Selecionado: '+fmt(calendarSelectedDate);
   const totalCells=Math.ceil((start+last.getDate())/7)*7; let html='';
   for(let i=0;i<totalCells;i++){const day=i-start+1; if(day<1||day>last.getDate()){html+='<button class="calendar-day muted-day" disabled></button>'; continue;} const d=dateKey(new Date(y,m,day)); const dayItems=itemsByDate(d); const isToday=d===today(); const isSelected=d===calendarSelectedDate; const meetings=dayItems.filter(x=>/reuni/i.test(x.tipo)).length; const tasks=dayItems.filter(x=>/tarefa/i.test(x.tipo)).length; html+=`<button class="calendar-day ${isToday?'is-today':''} ${isSelected?'is-selected':''}" data-date="${d}"><strong>${day}</strong><span>${dayItems.length?dayItems.length+' itens':'-'}</span><em>${meetings?meetings+' R':''}${meetings&&tasks?' / ':''}${tasks?tasks+' T':''}</em></button>`;}
   grid.innerHTML=html; $$('#calendarDaysGrid .calendar-day[data-date]').forEach(btn=>btn.onclick=async()=>{setMainDayFilter(btn.dataset.date); await fetchItemsForDate(btn.dataset.date); render(); renderCalendarModal(btn.dataset.date);});
   const list=itemsByDate(calendarSelectedDate).sort((a,b)=>String(a.hora||'99:99').localeCompare(String(b.hora||'99:99'))); const reunioes=list.filter(i=>/reuni/i.test(i.tipo)).length; const tarefas=list.filter(i=>/tarefa/i.test(i.tipo)).length;
   $('#calendarDayBadge').textContent=fmt(calendarSelectedDate); $('#calendarDayCount').textContent=`${list.length} itens • ${reunioes} reuniões • ${tarefas} tarefas`;
   $('#calendarDayList').innerHTML=list.map((it,idx)=>`<article class="calendar-day-item" data-id="${esc(it.id)}"><div><span class="badge ${badgeFor(it.tipo)}">${esc(it.tipo)}</span><strong>${esc(it.titulo)}</strong><small>${esc(it.hora||'Sem hora')} • ${esc(it.projeto||'Projeto não informado')}</small></div><button class="mini-action" data-open-day-item="${idx}">Abrir</button></article>`).join('')||'<div class="empty">Nenhuma reunião ou tarefa neste dia.</div>';
   $$('[data-open-day-item]').forEach(btn=>btn.onclick=e=>{e.stopPropagation(); const it=list[Number(btn.dataset.openDayItem)]; if(it){select(it); closeCalendarModal();}});
 }
 async function openCalendarModal(d=savedAgendaDate()){rememberAgendaDate(d); calendarSelectedDate=d; calendarDate=new Date(String(d).slice(0,7)+'-01T00:00:00'); $('#calendarDayModal')?.classList.remove('hidden'); setMainDayFilter(d); await fetchItemsForMonth(d); await fetchItemsForDate(d); render(); renderCalendarModal(d);}
 function closeCalendarModal(){ $('#calendarDayModal')?.classList.add('hidden'); }

 function isArchivedItem(i){if(['1','true','t','yes','sim'].includes(String(i?.arquivada??'').toLowerCase())||['1','true','t','yes','sim'].includes(String(i?.excluido??'').toLowerCase()))return true;const raw=String(i?.status||'').toLowerCase();return /arquiv|conclu|cancel|finaliz|participei|participe/.test(raw)||['1','true','t','yes','sim'].includes(raw);}
 function itemDateKey(i){const d=String(i?.data||'').slice(0,10); return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'';}
 function isClosedStatus(v){return /concl|arquiv|cancel|finaliz|participei|participe/i.test(String(v||''));}
 function overdueReferenceDate(){const raw=String($('#searchData')?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10); return validDateKey(raw)?raw:today();}
 function isOverdueItem(i,refDate){const d=itemDateKey(i); const ref=validDateKey(refDate)?refDate:today(); if(!d||isArchivedItem(i)||isClosedStatus(i?.status))return false; return d<ref;}
 // PulseOS V4252 - status de execucao independentes da situacao do prazo.
 const PULSE_TASK_STATUSES=['Planejada','Pendente','Em andamento','Aguardando retorno','Concluída'];
 const PULSE_STATUS_ICONS={
  'Planejada':'<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M7 3v4M17 3v4M3 10h18"/>',
  'Pendente':'<circle cx="12" cy="12" r="9"/><path d="M8 12h.01M12 12h.01M16 12h.01" stroke-width="3"/>',
  'Em andamento':'<path d="m8 5 11 7-11 7z"/>',
  'Aguardando retorno':'<circle cx="12" cy="12" r="9"/><path d="M12 7v5l4 2"/>',
  'Concluída':'<circle cx="12" cy="12" r="9"/><path d="m8 12 3 3 5-6"/>'
 };
 function pulseWorkflowStatus(status,tipo){
  const s=String(status||'').trim();
  if(/^conclu|^finaliz/i.test(s))return 'Concluída';
  if(/^atrasad/i.test(s))return 'Pendente'; // atraso e calculado pela data, nao e etapa
  if(/^confirmad|^agendad/i.test(s))return 'Planejada';
  if(/^arquiv/i.test(s))return 'Concluída'; // arquivo continua uma acao separada
  return PULSE_TASK_STATUSES.includes(s)?s:(s||'Planejada');
 }
 const PULSE_STATUS_COLORS={'Planejada':'#8b3fff','Pendente':'#71829f','Em andamento':'#069fe8','Aguardando retorno':'#e58a12','Concluída':'#13b873'};
 function pulseStatusSvg(status){const color=PULSE_STATUS_COLORS[status]||'#7387ad';return '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="'+color+'" style="color:'+color+';stroke:'+color+';fill:none" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">'+(PULSE_STATUS_ICONS[status]||PULSE_STATUS_ICONS['Planejada'])+'</svg>';}
 function syncPulseStatusControl(select){
  if(!select)return;
  const widget=select.parentElement?.querySelector('.pulse-status-picker');if(!widget)return;
  const val=select.id==='editStatus'&&isMeetingLike({tipo:$('#editTipo')?.value})?String(select.value||'Confirmada'):pulseWorkflowStatus(select.value,'Tarefa');
  const button=widget.querySelector('.pulse-status-trigger');
  if(button){button.innerHTML='<span class="pulse-status-glyph">'+pulseStatusSvg(val)+'</span><span>'+esc(val)+'</span><span class="pulse-status-caret">⌄</span>';button.dataset.status=val;button.disabled=select.disabled;}
  widget.querySelectorAll('[data-pulse-status]').forEach(el=>{el.classList.toggle('selected',el.dataset.pulseStatus===val);el.setAttribute('aria-selected',String(el.dataset.pulseStatus===val));});
 }
 function initPulseStatusControls(){
  ['miStatus','editStatus'].forEach(id=>{
   const select=$('#'+id);if(!select||select.dataset.pulsePicker)return;
   select.dataset.pulsePicker='1';select.classList.add('pulse-status-native');
   select.value=id==='miStatus'?'Planejada':select.value;
   const widget=document.createElement('div');widget.className='pulse-status-picker';widget.dataset.target=id;
   widget.innerHTML='<button type="button" class="pulse-status-trigger" aria-haspopup="listbox" aria-expanded="false"></button><div class="pulse-status-menu" role="listbox" hidden>'+PULSE_TASK_STATUSES.map(v=>'<button type="button" role="option" class="pulse-status-choice" data-pulse-status="'+esc(v)+'"><span class="pulse-status-glyph">'+pulseStatusSvg(v)+'</span><span>'+esc(v)+'</span></button>').join('')+'</div>';
   select.insertAdjacentElement('afterend',widget);
   const trigger=widget.querySelector('.pulse-status-trigger');const menu=widget.querySelector('.pulse-status-menu');
   function close(){menu.hidden=true;trigger.setAttribute('aria-expanded','false');}
   trigger.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();if(trigger.disabled)return;const open=menu.hidden;document.querySelectorAll('.pulse-status-menu').forEach(m=>m.hidden=true);menu.hidden=!open;trigger.setAttribute('aria-expanded',String(open));});
   widget.querySelectorAll('[data-pulse-status]').forEach(choice=>choice.addEventListener('click',ev=>{ev.preventDefault();ev.stopPropagation();select.value=choice.dataset.pulseStatus;select.dispatchEvent(new Event('change',{bubbles:true}));syncPulseStatusControl(select);close();}));
   document.addEventListener('click',ev=>{if(!widget.contains(ev.target))close();});
   select.addEventListener('change',()=>syncPulseStatusControl(select));syncPulseStatusControl(select);
  });
 }

 function effectiveStatus(i){return isMeetingLike(i)?String(i?.status||'Confirmada'):pulseWorkflowStatus(i?.status,i?.tipo);}
 function normalizeStatusForSave(status,data){return pulseWorkflowStatus(status,'Tarefa');}
 async function fetchOverdueItems(refDate){
  const ref=validDateKey(String(refDate||'').slice(0,10))?String(refDate).slice(0,10):overdueReferenceDate();
  const tipo=overdueTypeFilter==='reuniao'?'reunioes':'tarefas';
  const payload=await api(`/agenda/atrasadas?data=${encodeURIComponent(ref)}&tipo=${encodeURIComponent(tipo)}&_=${Date.now()}`,{items:[]},{timeoutMs:20000});
  const serverFound=extractAgendaItems(payload).filter(i=>isOverdueItem(i,ref));
  const localFound=(items||[]).filter(i=>isOverdueItem(i,ref));
  const typed=[...serverFound,...localFound].filter(i=>{
    if(overdueTypeFilter==='reuniao')return /reuni/i.test(String(i.tipo||''));
    return /tarefa|pend/i.test(String(i.tipo||'')) || !/reuni|acomp/i.test(String(i.tipo||''));
  });
  overdueItemsCache=dedupeForDisplay(dedupeAgendaItems(typed));
  items=dedupeAgendaItems([...overdueItemsCache,...items]);
  return overdueItemsCache;
}

 const ACOMP_TODAY_KEY='ae-acomp-today-v1';
 function readAcompToday(){try{return JSON.parse(localStorage.getItem(ACOMP_TODAY_KEY)||'{}')||{}}catch(e){return {}}}
 function acompTodayKey(i){return String(i?.atividade_id||i?.id||[i?.titulo||'',i?.projeto||''].join('|')).trim()}
 function isAcompToday(i,d){const m=readAcompToday(); const r=m[acompTodayKey(i)]||m[String(i?.id||'')]||m[String(i?.atividade_id||'')]; return !!r && String(r.date||r.data||'').slice(0,10)===String(d||today()).slice(0,10)}
 function weekBounds(day){const d=new Date(String(day||today()).slice(0,10)+'T00:00:00'); const dow=d.getDay(); const start=new Date(d); start.setDate(d.getDate()-dow); const end=new Date(start); end.setDate(start.getDate()+6); return {start:dateKey(start),end:dateKey(end)}}
 function baseFiltered(base=items){
  const activeDay=String($('#searchData')?.value||calendarSelectedDate||today()).slice(0,10);
  const exactDay=i=>itemBelongsToLineDay(i,activeDay);
  const lineOk=i=>!isArchivedItem(i)&&exactDay(i)&&(!/acomp/i.test(String(i.tipo||''))||isAcompToday(i,activeDay)||exactDay(i));
  if(currentFilter==='reunioes')return base.filter(i=>isMeetingLike(i)&&lineOk(i));
  if(currentFilter==='tarefas')return base.filter(i=>isTaskLike(i)&&lineOk(i));
  return base.filter(i=>lineOk(i)&&(isMeetingLike(i)||isTaskLike(i)||!/acomp/i.test(String(i.tipo||''))));
}

 function applySearch(list){const q=$('#search')?.value?.toLowerCase().trim()||''; const projeto=$('#searchProjeto')?.value?.toLowerCase().trim()||''; const nome=$('#searchNome')?.value?.toLowerCase().trim()||''; const data=$('#searchData')?.value||''; const assunto=$('#searchAssunto')?.value?.toLowerCase().trim()||''; return list.filter(i=>{const statusView=effectiveStatus(i); const metadata=pulseMetaList()[String(i.atividade_id||i.id||'')]||{};const all=`${i.titulo} ${i.projeto} ${i.tipo} ${statusView} ${notePlainText(i.descricao)} ${i.responsaveis} ${fmt(i.data)} ${i.data} ${metadata.categoria||''} ${(metadata.tags||[]).join(' ')}`.toLowerCase(); if(q&&!all.includes(q))return false; if(projeto&&!String(i.projeto||'').toLowerCase().includes(projeto))return false; if(nome&&!`${i.titulo} ${i.responsaveis}`.toLowerCase().includes(nome))return false; if(data&&currentFilter==='atrasadas'&&realItemDateKey(i)>=data)return false; if(assunto&&!`${i.titulo} ${notePlainText(i.descricao)}`.toLowerCase().includes(assunto))return false; return true;});}
 function visible(){setTodayIfEmpty(); items=dedupeAgendaItems(items); return applyManualOrder(dedupeForDisplay(applyUxQuickFilter(applySearch(baseFiltered(items)))))}
 function resetFilters(){currentFilter='all'; overdueTypeFilter='tarefa'; overdueItemsCache=[]; uxQuickFilter='all'; ['search','searchProjeto','searchNome','searchAssunto'].forEach(id=>{const el=$('#'+id); if(el)el.value=''}); if($('#searchPrioridade'))$('#searchPrioridade').value=''; const d=today(); if($('#searchData'))$('#searchData').value=d; rememberAgendaDate(d); calendarSelectedDate=d; saveAgendaUxState(); fetchItemsForDate(d).then(()=>render());}
 function ensureOverdueTypeControl(){
   const old=$('#overdueTypeWrap');
   if(old) old.remove();
 }

 function priorityRank(v){const p=String(v||'').toLowerCase(); if(/cr[ií]t/.test(p))return 0; if(/alta/.test(p))return 1; if(/m[eé]d/.test(p))return 2; if(/baixa/.test(p))return 3; return 4;}
 function priorityClass(v){const p=String(v||'').toLowerCase(); if(/cr[ií]t|alta/.test(p))return 'priority-high'; if(/m[eé]d/.test(p))return 'priority-medium'; return 'priority-low';}
 function daysBetweenKeys(a,b){if(!validDateKey(a)||!validDateKey(b))return 0; return Math.max(0,Math.round((new Date(b+'T00:00:00')-new Date(a+'T00:00:00'))/86400000));}
 function overdueDays(it,ref){return daysBetweenKeys(realItemDateKey(it),ref||today());}
 function addDaysKey(key,days){const d=new Date(String(key||today())+'T00:00:00'); d.setDate(d.getDate()+days); return dateKey(d);}
 function nextBusinessDayKey(key){let d=new Date(String(key||today())+'T00:00:00'); do{d.setDate(d.getDate()+1);}while(d.getDay()===0||d.getDay()===6); return dateKey(d);}
 function readAgendaUxState(){try{return JSON.parse(localStorage.getItem(AGENDA_UX_STATE_KEY)||'{}')||{}}catch(e){return {}}}
 function saveAgendaUxState(){try{const tl=$('#timeline'); localStorage.setItem(AGENDA_UX_STATE_KEY,JSON.stringify({quick:uxQuickFilter,search:$('#search')?.value||'',projeto:$('#searchProjeto')?.value||'',nome:$('#searchNome')?.value||'',assunto:$('#searchAssunto')?.value||'',prioridade:$('#searchPrioridade')?.value||'',data:$('#searchData')?.value||today(),savedOn:today(),scroll:tl?tl.scrollTop:0}))}catch(e){}}
 function applyAgendaUrlContext(){try{const qs=new URLSearchParams(location.search); const d=qs.get('data'); const projeto=qs.get('projeto'); if(validDateKey(d)){const el=$('#searchData'); if(el)el.value=d; rememberAgendaDate(d); calendarSelectedDate=d;} if(projeto&&$('#searchProjeto'))$('#searchProjeto').value=projeto;}catch(e){}}
 function restoreAgendaUxState(){const st=readAgendaUxState(); uxQuickFilter='all'; ['search','searchProjeto','searchNome','searchAssunto','searchPrioridade'].forEach(id=>{const el=$('#'+id);if(el)el.value='';}); const urlDay=new URLSearchParams(location.search).get('data'); const d=validDateKey(urlDay)?urlDay:(st.savedOn===today()&&validDateKey(st.data)?st.data:today()); if($('#searchData'))$('#searchData').value=d; rememberAgendaDate(d); calendarSelectedDate=d; $$('.agenda-quick-filter').forEach(b=>b.classList.toggle('active',b.dataset.uxFilter===uxQuickFilter)); setTimeout(()=>{const tl=$('#timeline'); if(tl&&!agendaScrollRestored){tl.scrollTop=Number(st.scroll||0); agendaScrollRestored=true;}},50);}
 function applyUxQuickFilter(list=[]){const day=String($('#searchData')?.value||calendarSelectedDate||today()).slice(0,10); const p=String($('#searchPrioridade')?.value||'').toLowerCase(); let out=list.filter(i=>!p||String(i.prioridade||'Média').toLowerCase()===p); if(uxQuickFilter==='overdue')out=out.filter(i=>isTaskLike(i)&&isOverdueItem(i,day)); else if(uxQuickFilter==='today')out=out.filter(i=>isTaskLike(i)&&itemBelongsToExactDay(i,day)&&!isOverdueItem(i,day)); else if(uxQuickFilter==='meetings')out=out.filter(isMeetingLike); else if(uxQuickFilter==='mine'){const me=sessionMeCached()||{}; const needle=String(sessionDisplayName(me)||me.login||'').toLowerCase().trim(); const first=needle.split(/\s+/)[0]; out=out.filter(i=>isTaskLike(i)&&(!needle||String(i.responsaveis||'').toLowerCase().includes(needle)||String(i.responsaveis||'').toLowerCase().includes(first)));} return out;}
 function formatAgendaDateLong(key){if(!validDateKey(key))return key||''; return new Intl.DateTimeFormat('pt-BR',{weekday:'long',day:'2-digit',month:'long'}).format(new Date(key+'T00:00:00')).replace(/^./,m=>m.toUpperCase());}
 function renderDayNavigation(){const day=String($('#searchData')?.value||today()).slice(0,10); const title=$('#agendaSelectedDateTitle'); if(title)title.textContent=day===today()?'Hoje · '+new Intl.DateTimeFormat('pt-BR',{day:'2-digit',month:'long'}).format(new Date(day+'T00:00:00')):formatAgendaDateLong(day); const strip=$('#agendaWeekStrip'); if(!strip)return; const center=new Date(day+'T00:00:00'); const labels=[]; for(let off=-2;off<=2;off++){const d=new Date(center); d.setDate(d.getDate()+off); const k=dateKey(d); labels.push(`<button type="button" class="week-day ${k===day?'active':''} ${k===today()?'is-today':''}" data-day="${k}"><span>${new Intl.DateTimeFormat('pt-BR',{weekday:'short'}).format(d).replace('.','')}</span><strong>${String(d.getDate()).padStart(2,'0')}</strong></button>`);} strip.innerHTML=labels.join(''); strip.querySelectorAll('[data-day]').forEach(b=>b.onclick=async()=>{const d=b.dataset.day; $('#searchData').value=d; rememberAgendaDate(d); calendarSelectedDate=d; await fetchItemsForDate(d); saveAgendaUxState(); render();});}
 function agendaSmartSort(list=[],section='today'){return [...list].sort((a,b)=>{if(section==='overdue'){const pr=priorityRank(a.prioridade)-priorityRank(b.prioridade); if(pr)return pr; const da=realItemDateKey(a), db=realItemDateKey(b); if(da!==db)return da.localeCompare(db);} if(section==='today'){const pr=priorityRank(a.prioridade)-priorityRank(b.prioridade); if(pr)return pr;} const ha=String(a.hora||'99:99'), hb=String(b.hora||'99:99'); if(ha!==hb)return ha.localeCompare(hb); return String(a.titulo||'').localeCompare(String(b.titulo||''),'pt-BR',{sensitivity:'base'});});}
 function agendaCardHtml(it,idx,section){
  const status=effectiveStatus(it);
  const pr=it.prioridade||'Média';
  const reference=$('#searchData')?.value||today();
  const late=isTaskLike(it)&&isOverdueItem(it,reference);
  const days=late?overdueDays(it,reference):0;
  const overdueText='Atrasada há '+days+' '+(days===1?'dia':'dias');
  const original=section==='overdue'?`<span class="original-date">Data original: ${esc(fmt(realItemDateKey(it)))}</span>`:'';
  const time=isMeetingLike(it)&&it.hora?`<span class="agenda-time-chip">${esc(it.hora)}</span>`:'';
  const linked=isAcompLinked(it);
  const manualLink=isManualPendingLink(it);
  const isDecision=isAcompDecision(it);
  const source=linked?`<span class="agenda-source-chip">${isDecision?'Decisão do projeto':'Acompanhamentos'}</span>`:(manualLink?`<span class="agenda-source-chip" title="${esc(it.linked_entity_label||'')}">🔗 Pendência vinculada</span>`:'');
  const projectBtn=(linked||manualLink)?`<button type="button" class="card-action project" data-card-action="project">${isDecision?'Resolver no projeto':'Projeto'}</button>`:'';
  const more=linked?'':`<div class="card-more-wrap"><button type="button" class="card-action more" data-card-action="more">•••</button><div class="card-more-menu"><button type="button" data-card-action="archive">Arquivar</button><button type="button" class="danger-link" data-card-action="delete">Excluir</button></div></div>`;
  const editBtn=isDecision?'':`<button type="button" class="card-action edit" data-card-action="open">Editar</button>`;
  const taskActions=isDecision?'':(!isMeetingLike(it)?'<button type="button" class="card-action complete" data-card-action="complete">✓ Concluir</button><button type="button" class="card-action reprogram" data-card-action="reprogram">↻ Reprogramar</button>':'');
  // Situation, deadline and priority are independent dimensions. Do not turn overdue into a workflow status.
  const priorityTone=/alta|cr[ií]tica/i.test(pr)?'high':/m[eé]dia/i.test(pr)?'medium':'low';
  const priorityMark=priorityTone==='high'?'▲':priorityTone==='medium'?'◆':'▽';
  const signals=`<div class="pulse-card-signal-row" aria-label="Situação da tarefa" role="group"><span class="pulse-card-signal pulse-signal-status" data-status="${esc(status)}">${pulseStatusSvg(status)}<span>${esc(status)}</span></span>${late?`<span class="pulse-signal-separator" aria-hidden="true">|</span><span class="pulse-card-signal pulse-signal-overdue"><span class="pulse-signal-dot" aria-hidden="true"></span><span>${esc(overdueText)}</span></span>`:''}${!isMeetingLike(it)?`<span class="pulse-signal-separator" aria-hidden="true">|</span><span class="pulse-card-signal pulse-signal-priority ${priorityTone}"><span class="pulse-signal-priority-symbol" aria-hidden="true">${priorityMark}</span><span>${esc(pr)} prioridade</span></span>`:''}</div>`;
  return `<article class="agenda-task-card ${section} ${(linked||manualLink)?'linked-project':''} ${selected&&selected.id===it.id?'active':''}" data-card-i="${idx}" data-section="${section}"><div class="agenda-card-accent"></div><div class="agenda-card-content"><div class="agenda-card-head"><div><div class="agenda-card-title">${esc(it.titulo)}</div><div class="agenda-card-project">${esc(it.projeto||'Projeto não informado')}</div></div>${time}</div><div class="agenda-card-tags pulse-card-tags">${source}${signals}${original}</div><div class="agenda-card-actions">${editBtn}${projectBtn}${taskActions}${more}</div></div></article>`;
 }
 function agendaSectionHtml(title,subtitle,list,section,icon){if(!list.length)return ''; return `<section class="agenda-group ${section}"><header><div class="agenda-group-title"><span class="group-icon">${icon}</span><div><h3>${title} <b>${list.length}</b></h3><p>${subtitle}</p></div></div></header><div class="agenda-group-list">${list.map((it,idx)=>agendaCardHtml(it,idx,section)).join('')}</div></section>`;}
 function openQuickReprogram(it){if(!it)return; quickReprogramTarget=it; const original=realItemDateKey(it)||it.data||today(); $('#quickReprogramOriginal').textContent=fmt(original); $('#quickReprogramDate').value=addDaysKey(today(),1); $('#quickReprogramSubtitle').textContent=it.titulo||'Reprogramar tarefa'; $('#quickReprogramModal')?.classList.remove('hidden');}
 function closeQuickReprogram(){quickReprogramTarget=null; $('#quickReprogramModal')?.classList.add('hidden');}
 async function saveQuickReprogram(){const it=quickReprogramTarget; const newDate=$('#quickReprogramDate')?.value||''; if(!it||!validDateKey(newDate)){alert('Selecione uma nova data.');return;} const oldDate=realItemDateKey(it)||it.data||today(); if(newDate===oldDate){closeQuickReprogram();return;} if(!isAcompPendencia(it)){const current=sortNoteHistoryHtml(it.descricao||''); it.descricao=sortNoteHistoryHtml(buildHistoryEntry(`<p><strong>Reprogramação:</strong> ${esc(fmt(oldDate))} → ${esc(fmt(newDate))}</p>`)+current);} it.data=newDate; it.data_original=''; it.prazo_original=newDate; it.linha_dia_data=''; it.carregado_como_atrasada=false; await persistItemAgendaFields(it); const activeDay=String($('#searchData')?.value||today()).slice(0,10); items=items.filter(x=>String(itemKey(x))!==String(itemKey(it))); closeQuickReprogram(); await fetchItemsForDate(activeDay); saveAgendaUxState(); render(); clearEditor();}
function render(list=visible()){
   list=dedupeForDisplay(list);
   renderDayNavigation();
   const day=String($('#searchData')?.value||today()).slice(0,10);
   const lineItems=dedupeForDisplay(applySearch(baseFiltered(items)));
   const overdueAll=lineItems.filter(i=>isTaskLike(i)&&isOverdueItem(i,day));
   const todayAll=lineItems.filter(i=>isTaskLike(i)&&itemBelongsToExactDay(i,day)&&!isOverdueItem(i,day));
   const meetingsAll=lineItems.filter(isMeetingLike);
   const completedToday=readCompletionLog().filter(x=>String(x.concluido_dia||'')===day).length;
   $('#kpis').innerHTML=[
     ['Atrasadas',overdueAll.length,'pendências vencidas','kpi-overdue'],
     ['Hoje',todayAll.length,'tarefas do dia','kpi-today'],
     ['Reuniões',meetingsAll.length,'compromissos','kpi-meeting'],
     ['Concluídas',completedToday,'encerradas no dia','kpi-done']
   ].map(k=>`<div class="kpi compact ${k[3]}"><div><span>${k[0]}</span><strong>${k[1]}</strong><small>${k[2]}</small></div></div>`).join('');
   $$('.agenda-quick-filter').forEach(b=>b.classList.toggle('active',b.dataset.uxFilter===uxQuickFilter));
   const overdue=agendaSmartSort(list.filter(i=>isTaskLike(i)&&isOverdueItem(i,day)),'overdue');
   const todayTasks=agendaSmartSort(list.filter(i=>isTaskLike(i)&&itemBelongsToExactDay(i,day)&&!isOverdueItem(i,day)),'today');
   const meetings=agendaSmartSort(list.filter(isMeetingLike),'meeting');
   const leftovers=agendaSmartSort(list.filter(i=>!overdue.includes(i)&&!todayTasks.includes(i)&&!meetings.includes(i)),'today');
   const summary=$('#agendaLineSummary'); if(summary)summary.textContent=`${overdue.length} atrasada(s) · ${todayTasks.length} tarefa(s) de hoje · ${meetings.length} reunião(ões)`;
   const html=[
     agendaSectionHtml('Atrasadas','Pendências de dias anteriores que continuam abertas',overdue,'overdue','!'),
     agendaSectionHtml('Hoje','Tarefas previstas para o dia selecionado',todayTasks,'today','✓'),
     agendaSectionHtml('Reuniões','Compromissos e alinhamentos do dia',meetings,'meeting','▦'),
     agendaSectionHtml('Outros','Itens adicionais da linha do dia',leftovers,'other','•')
   ].join('');
   $('#timeline').innerHTML=html||'<div class="empty agenda-empty"><strong>Nenhum item encontrado.</strong><span>Ajuste os filtros ou crie um novo item.</span></div>';
   const sectionLists={overdue,today:todayTasks,meeting:meetings,other:leftovers};
   $$('#timeline .agenda-task-card').forEach(card=>{const arr=sectionLists[card.dataset.section]||[]; const it=arr[Number(card.dataset.cardI)]; if(!it)return; card.onclick=e=>{if(e.target.closest('button'))return; if(isAcompDecision(it)&&it.acompanhamento_id){location.href='/acompanhamentos?open='+encodeURIComponent(it.acompanhamento_id);return;} select(it)}; card.querySelector('[data-card-action="open"]')?.addEventListener('click',e=>{e.stopPropagation();select(it)}); card.querySelector('[data-card-action="complete"]')?.addEventListener('click',e=>{e.stopPropagation();completeItem(it)}); card.querySelector('[data-card-action="reprogram"]')?.addEventListener('click',e=>{e.stopPropagation();openQuickReprogram(it)}); card.querySelector('[data-card-action="project"]')?.addEventListener('click',e=>{e.stopPropagation(); {const pid=linkedProjectId(it); if(pid)location.href='/acompanhamentos?open='+encodeURIComponent(pid);}}); card.querySelector('[data-card-action="archive"]')?.addEventListener('click',e=>{e.stopPropagation();archiveItem(it)}); card.querySelector('[data-card-action="delete"]')?.addEventListener('click',e=>{e.stopPropagation();deleteItem(it)}); card.querySelector('[data-card-action="more"]')?.addEventListener('click',e=>{e.stopPropagation(); card.querySelector('.card-more-menu')?.classList.toggle('open');});});
   saveAgendaUxState();
 }

 function ensureHistoryEditStyles(){if($('#noteHistoryEditStyles'))return; const st=document.createElement('style'); st.id='noteHistoryEditStyles'; st.textContent=`
  #notesEditor{overflow-x:hidden!important}
  #notesEditor .note-history-entry{position:relative;display:block;width:100%;max-width:100%;height:auto!important;min-height:0!important;max-height:none!important;overflow:visible!important;box-sizing:border-box;padding:0 0 14px;margin:0 0 14px;border-left:3px solid #33cfff;border-radius:14px;background:rgba(10,21,42,.48)}
  #notesEditor .note-history-entry-head{display:flex;align-items:center;gap:4px;min-width:0;padding:10px 14px;border-bottom:1px solid rgba(120,154,255,.12);color:#8da7c3;font-size:12px;font-weight:700;line-height:1.35}
  #notesEditor .note-history-entry-head strong{color:#57d5ff;font-weight:900}
  #notesEditor .note-history-entry .note-history-entry-body{display:block;min-width:0;width:100%;padding:16px 14px 4px;box-sizing:border-box;overflow-wrap:anywhere;word-break:break-word;color:#dfe8ff;line-height:1.6}
  #notesEditor .note-history-entry .note-history-entry-body>*:first-child{margin-top:0}
  #notesEditor .note-history-entry .note-history-entry-body>*:last-child{margin-bottom:0}
  #notesEditor .note-history-actions{position:static!important;inset:auto!important;float:none!important;width:100%;max-width:100%;box-sizing:border-box;display:flex;justify-content:flex-end;flex-wrap:wrap;gap:8px;align-items:center;margin:12px 0 0;padding:10px 14px 0;border-top:1px solid rgba(120,154,255,.12);overflow:visible!important;clear:both}
  #notesEditor .note-history-actions button{position:static!important;flex:0 0 auto;max-width:100%;min-height:34px;border:1px solid rgba(120,154,255,.34);background:rgba(15,31,55,.96);color:#dfe8ff;border-radius:10px;padding:8px 12px;font-weight:800;cursor:pointer;font-size:12px;line-height:1.15;box-shadow:0 8px 18px rgba(0,0,0,.18);white-space:nowrap}
  #notesEditor .note-history-actions button:hover{border-color:rgba(66,182,245,.85);transform:translateY(-1px)}
  #notesEditor .note-history-actions .edit-history-entry{background:linear-gradient(90deg,rgba(45,99,234,.95) 0%,rgba(66,182,245,.95) 100%);border-color:transparent;color:#fff}
  #notesEditor .note-history-actions .save-history-entry{background:linear-gradient(90deg,#2d63ea 0%,#42b6f5 100%);border-color:transparent;color:#fff}
  #notesEditor .note-history-actions .cancel-history-entry{background:rgba(70,26,38,.92);border-color:rgba(255,112,140,.35);color:#ffd9e2}
  #notesEditor .note-history-entry-body[contenteditable="true"]{outline:2px solid rgba(34,230,224,.75);border-radius:12px;margin:12px 14px 0;padding:10px;width:calc(100% - 28px);background:rgba(34,230,224,.06);min-height:44px}
  #notesEditor .note-history-entry-body[contenteditable="true"]:focus{outline:2px solid rgba(66,182,245,.95)}
  @media(max-width:720px){#notesEditor .note-history-actions{justify-content:stretch}#notesEditor .note-history-actions button{flex:1 1 140px;white-space:normal}}
 `; document.head.appendChild(st);}
 function historyHtmlFromDom(){const box=$('#notesEditor'); if(!box)return ''; const clone=box.cloneNode(true); clone.querySelectorAll('.note-history-actions').forEach(n=>n.remove()); clone.querySelectorAll('[contenteditable]').forEach(n=>n.removeAttribute('contenteditable')); clone.querySelectorAll('[data-edit-ready]').forEach(n=>n.removeAttribute('data-edit-ready')); return clone.innerHTML;}
 // V4214: notas legadas podiam chegar como "Atualização - DD/MM/AAAA, HH:MMTexto"
 // (sem espaço entre horário e texto). O formato anterior só reconhecia "data — nota".
 // A conversão é exclusivamente visual até que a pessoa adicione/edite uma anotação.
 const LEGACY_HISTORY_STAMP_RE = /(?:Atualiza(?:ção|cao)\s*[-–—:·]\s*(\d{2}\/\d{2}\/\d{4})\s*,?\s*(\d{2}:\d{2}))|(?:(\d{2}\/\d{2}\/\d{4})\s*,?\s*(\d{2}:\d{2})\s*[—–-]\s*)/gi;
 function legacyHistoryStamps(text){
   const re=new RegExp(LEGACY_HISTORY_STAMP_RE.source,'gi');
   const found=[]; let m;
   while((m=re.exec(String(text||'')))!==null){
     const day=m[1]||m[3],clock=m[2]||m[4];
     const [dd,mm,yy]=day.split('/').map(Number); const [hh,mi]=clock.split(':').map(Number);
     const date=new Date(yy,mm-1,dd,hh,mi);
     if(date.getFullYear()!==yy||date.getMonth()!==mm-1||date.getDate()!==dd||hh>23||mi>59)continue;
     found.push({start:m.index,end:m.index+m[0].length,stamp:day+', '+clock});
   }
   return found;
 }
 function legacyHistoryHtmlToSections(html){
   const normalized=normalizeNoteHtml(html);
   if(!normalized)return '';
   const holder=document.createElement('div');holder.innerHTML=normalized;
   const nodes=[];const walker=document.createTreeWalker(holder,NodeFilter.SHOW_TEXT);
   let combined='';let node;
   while((node=walker.nextNode())){
     const value=node.nodeValue||'';
     nodes.push({node,start:combined.length,end:combined.length+value.length});
     combined+=value;
   }
   if(!combined.trim())return '';
   const stamps=legacyHistoryStamps(combined);
   if(!stamps.length)return `<section class="note-history-entry"><header class="note-history-entry-head"><span>Anotação anterior</span></header><div class="note-history-entry-body">${normalized}</div></section>`;
   // Range preserva paragrafos, listas, negrito e links que já existiam no registro.
   // Uma conversão por innerText descartava essas informações e mesclava as atualizações.
   function offsetAt(pos){
     for(const part of nodes)if(pos<=part.end)return {node:part.node,offset:Math.max(0,pos-part.start)};
     const last=nodes[nodes.length-1];return {node:last.node,offset:last.end-last.start};
   }
   function htmlBetween(from,to){
     if(from>=to)return '';
     const start=offsetAt(from),end=offsetAt(to),range=document.createRange();
     range.setStart(start.node,start.offset);range.setEnd(end.node,end.offset);
     const fragment=document.createElement('div');fragment.appendChild(range.cloneContents());
     return sanitizeNoteHtml(fragment.innerHTML);
   }
   const sections=[];
   const prefix=htmlBetween(0,stamps[0].start);
   if(notePlainText(prefix))sections.push(`<section class="note-history-entry"><header class="note-history-entry-head"><span>Anotação anterior</span></header><div class="note-history-entry-body">${prefix}</div></section>`);
   stamps.forEach((mark,i)=>{
     const next=stamps[i+1];const body=htmlBetween(mark.end,next?next.start:combined.length);
     sections.push(`<section class="note-history-entry"><header class="note-history-entry-head"><span>Atualização · </span><strong>${esc(mark.stamp)}</strong></header><div class="note-history-entry-body">${body}</div></section>`);
   });
   return sections.join('');
 }
 function normalizeHistoryEntryStructure(){const box=$('#notesEditor'); if(!box)return; const raw=box.innerHTML.trim(); if(!raw)return; let entries=Array.from(box.querySelectorAll('section.note-history-entry'));
   if(!entries.length){box.innerHTML=legacyHistoryHtmlToSections(raw);entries=Array.from(box.querySelectorAll('section.note-history-entry'));}
   else {
     const leftovers=Array.from(box.childNodes).filter(n=>!(n.nodeType===3&&!String(n.textContent||'').trim()) && !(n.nodeType===1 && n.matches('section.note-history-entry')));
     if(leftovers.length){const temp=document.createElement('div');leftovers.forEach(n=>temp.appendChild(n));const converted=legacyHistoryHtmlToSections(temp.innerHTML);if(converted)box.insertAdjacentHTML('beforeend',converted);}
   }
   Array.from(box.querySelectorAll('section.note-history-entry')).forEach(entry=>{let head=entry.querySelector(':scope > header');if(head){head.classList.add('note-history-entry-head');const rawHead=String(head.textContent||'').trim();const m=rawHead.match(/(\d{2}\/\d{2}\/\d{4},?\s+\d{2}:\d{2})/);if(m){head.innerHTML=`<span>Atualização · </span><strong>${esc(m[1].replace(/\s+/g,' '))}</strong>`;}}let body=entry.querySelector(':scope > .note-history-entry-body');if(!body){const candidates=Array.from(entry.childNodes).filter(n=>!(n.nodeType===1&&(n.matches('header')||n.classList.contains('note-history-actions'))) && !(n.nodeType===3&&!String(n.textContent||'').trim()));body=document.createElement('div');body.className='note-history-entry-body';candidates.forEach(n=>body.appendChild(n));if(head&&head.nextSibling)entry.insertBefore(body,head.nextSibling);else entry.appendChild(body);}else body.classList.add('note-history-entry-body');});
 }
 function enhanceHistoryEntries(){ensureHistoryEditStyles(); const box=$('#notesEditor'); if(!box)return; normalizeHistoryEntryStructure(); box.querySelectorAll('section.note-history-entry').forEach((entry)=>{if(entry.dataset.editReady==='1')return; entry.dataset.editReady='1'; let body=entry.querySelector(':scope > .note-history-entry-body'); if(!body)return;
    let actions=entry.querySelector(':scope > .note-history-actions'); if(!actions){actions=document.createElement('div'); actions.className='note-history-actions'; actions.innerHTML='<button type="button" class="edit-history-entry">Editar</button><button type="button" class="save-history-entry" hidden>Salvar alteração</button><button type="button" class="cancel-history-entry" hidden>Cancelar</button>'; entry.appendChild(actions);} 
    const edit=actions.querySelector('.edit-history-entry'), save=actions.querySelector('.save-history-entry'), cancel=actions.querySelector('.cancel-history-entry'); let original='';
    edit.onclick=()=>{original=body.innerHTML; body.setAttribute('contenteditable','true'); body.contentEditable='true'; body.setAttribute('spellcheck','true'); body.setAttribute('lang','pt-BR'); body.setAttribute('inputmode','text'); body.setAttribute('tabindex','0'); body.addEventListener('input',()=>{const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Edição pendente'; ns.style.color='#f7c948';}}, {once:false}); edit.hidden=true; save.hidden=false; cancel.hidden=false; setTimeout(()=>{body.focus(); const range=document.createRange(); range.selectNodeContents(body); range.collapse(false); const sel=window.getSelection(); if(sel){sel.removeAllRanges(); sel.addRange(range);} actions.scrollIntoView({behavior:'smooth',block:'nearest',inline:'nearest'});},0); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Editando histórico'; ns.style.color='#f7c948';}};
    cancel.onclick=()=>{body.innerHTML=original; body.setAttribute('contenteditable','false'); body.contentEditable='false'; edit.hidden=false; save.hidden=true; cancel.hidden=true; const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Edição cancelada'; ns.style.color='';}};
    save.onclick=async()=>{if(!selected)return; body.setAttribute('contenteditable','false'); body.contentEditable='false'; edit.hidden=false; save.hidden=true; cancel.hidden=true; selected.descricao=sortNoteHistoryHtml(historyHtmlFromDom()); await persistItemAgendaFields(selected); box.innerHTML=sortNoteHistoryHtml(selected.descricao); enhanceHistoryEntries(); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Histórico editado'; ns.style.color='#33e68c';} render();};
  });}

 function fillEditable(it){$('#editTitulo').value=it.titulo||''; $('#editProjeto').value=it.projeto||''; $('#editTipo').value=normalizeType(it.tipo); {const sel=$('#editStatus');const value=effectiveStatus(it);if(![...sel.options].some(o=>o.value===value)){sel.add(new Option(value,value));}sel.value=value;syncPulseStatusControl(sel);} $('#editPrioridade').value=it.prioridade||'Média'; $('#editData').value=String(realItemDateKey(it)||it.data||today()).slice(0,10); $('#editHora').value=it.hora||''; $('#editResponsaveis').value=it.responsaveis||''; const sb=$('#saveSelectedBtn');if(sb){sb.disabled=false;sb.textContent='✓ Salvar alterações';} const linked=isAcompPendencia(it); $('#editProjeto').readOnly=linked; $('#editTipo').disabled=linked; $('#editStatus').disabled=linked||isMeetingLike(it);syncPulseStatusControl($('#editStatus')); $('#editHora').disabled=linked; $('#editResponsaveis').disabled=false; const reminder=$('#reminderInlineBtn'); if(reminder)reminder.style.display=linked?'none':''; const archive=$('#archiveInlineBtn'); if(archive)archive.style.display=linked?'none':''; const del=$('#deleteInlineBtn'); if(del)del.style.display=linked?'none':''; const ne=$('#noteNewEntry'); if(ne)ne.innerHTML=''; $('#notesEditor').innerHTML=sortNoteHistoryHtml(it.descricao); enhanceHistoryEntries(); renderSelectedManualLink(it); const ns=$('#notesSaveStatus'); if(ns){ns.textContent=linked?'Vinculado ao Acompanhamento':'Salvo'; ns.style.color=linked?'#00b6ed':'';}}
 function noteStamp(){return new Date().toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});}
 function buildHistoryEntry(html){return `<section class="note-history-entry"><header class="note-history-entry-head"><span>Atualização · </span><strong>${esc(noteStamp())}</strong></header><div class="note-history-entry-body">${sanitizeNoteHtml(html)}</div></section>`;}
function noteHistoryTs(section){const raw=(section.querySelector('header strong')?.textContent||'').trim(); const m=raw.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})/); if(!m)return 0; const [,dd,mm,yyyy,hh,mi]=m; return new Date(Number(yyyy),Number(mm)-1,Number(dd),Number(hh),Number(mi)).getTime()||0;}
function sortNoteHistoryHtml(html){
  const normalized=normalizeNoteHtml(html);if(!normalized)return '';
  const t=document.createElement('template');t.innerHTML=normalized;
  const entries=Array.from(t.content.querySelectorAll('section.note-history-entry'));
  entries.forEach(e=>e.remove());
  const sorted=[];
  for(const entry of entries){
    const head=entry.querySelector(':scope > header');
    const body=entry.querySelector(':scope > .note-history-entry-body');
    const legacyWrapper=/^Anota(?:ção|cao) anterior$/i.test((head?.textContent||'').trim());
    // V4213 pode já ter salvo vários textos dentro de "Anotação anterior".
    // Desagrupar esse caso sem alterar os cards modernos já estruturados.
    if(legacyWrapper&&body&&legacyHistoryStamps(body.textContent||'').length){
      const holder=document.createElement('template');
      holder.innerHTML=legacyHistoryHtmlToSections(body.innerHTML);
      sorted.push(...Array.from(holder.content.querySelectorAll('section.note-history-entry')));
    }else sorted.push(entry);
  }
  const remainder=document.createElement('div');remainder.appendChild(t.content.cloneNode(true));
  if(notePlainText(remainder.innerHTML)){
    const old=document.createElement('template');
    old.innerHTML=legacyHistoryHtmlToSections(remainder.innerHTML);
    sorted.push(...Array.from(old.content.querySelectorAll('section.note-history-entry')));
  }
  sorted.sort((a,b)=>noteHistoryTs(b)-noteHistoryTs(a));
  const wrap=document.createElement('div');sorted.forEach(e=>wrap.appendChild(e));
  return wrap.innerHTML;
}
 function bindEditable(){
  const fieldIds=['editTitulo','editProjeto','editTipo','editStatus','editPrioridade','editData','editHora','editResponsaveis','editCategoria'];
  const markDirty=()=>{if(!selected)return;const b=$('#saveSelectedBtn');if(b){b.disabled=false;b.textContent='✓ Salvar alterações';} const ns=$('#notesSaveStatus');if(ns){ns.textContent='Alterações não salvas';ns.style.color='#db9c28';}};
  fieldIds.forEach(id=>{const el=$('#'+id);if(el){el.addEventListener('input',markDirty);el.addEventListener('change',markDirty);}});
  const history=$('#notesEditor');if(history){history.setAttribute('contenteditable','false');history.oninput=null;history.onpaste=null;history.onbeforeinput=null;history.ondrop=null;}
  $('#noteNewEntry')?.addEventListener('input',()=>{const ns=$('#notesSaveStatus');if(ns){ns.textContent='Nova anotação pendente';ns.style.color='#f7c948';}});
  const add=$('#addHistoryNoteBtn');if(add){add.onclick=async()=>{if(!selected)return; const ne=$('#noteNewEntry');const raw=ne?.innerHTML||'';if(!notePlainText(raw)){alert('Digite a nova anotação antes de adicionar ao histórico.');return;} const current=sortNoteHistoryHtml(selected.descricao||$('#notesEditor').innerHTML||'');selected.descricao=sortNoteHistoryHtml(buildHistoryEntry(raw)+current);await persistItemAgendaFields(selected);$('#notesEditor').innerHTML=sortNoteHistoryHtml(selected.descricao);enhanceHistoryEntries();if(ne)ne.innerHTML='';const ns=$('#notesSaveStatus');if(ns){ns.textContent='Histórico atualizado';ns.style.color='#33e68c';}render();};}
  $('#saveNotesBtn')?.addEventListener('click',()=>{$('#addHistoryNoteBtn')?.click();});
 }


 function removeFromActiveLine(it){
   if(!it)return;
   const keys=new Set(itemStateKeys(it));
   const same=(x)=>itemStateKeys(x).some(k=>keys.has(k));
   items=items.filter(x=>!same(x));
   if(selected && same(selected)){
     selected=null;
     clearEditor();
   }
 }
 function archiveInMemoryAndHide(it,action='archived'){
   if(!it)return;
   const completed=action==='completed';
   it.status=completed?'Concluído':'Arquivada';
   it.arquivada=true;
   saveCardState(it,action,it.status);
   removeFromActiveLine(it);
 }

 function updateHeader(it){
   if(!it)return;
   const title=$('#selTitle');
   if(title)title.textContent=it.titulo||'Item selecionado';
   const meta=$('#selMeta');
   if(meta){
     const status=effectiveStatus(it);
     meta.innerHTML=(isMeetingLike(it)?'':pulseStatusSvg(status))+esc(status||it.tipo||'—');
     meta.className='badge '+badgeFor(status||it.tipo);meta.dataset.pulseStatus=status;meta.title=isOverdueItem(it,today())?'Atividade fora do prazo; status de execucao: '+status:'Status de execucao';
   }
   const box=$('#participantsBox');
   if(box){
     const participants=parseParticipants(it.responsaveis);
     box.innerHTML=participants.length?participants.map(p=>`<span class="pill-person">${esc(p)}</span>`).join(''):'<span class="muted">Nenhum participante informado.</span>';
   }
 }

 function clearEditor(){selected=null; $('#selTitle').textContent='Nenhum item selecionado'; $('#selMeta').textContent='—'; ['editTitulo','editProjeto','editData','editHora'].forEach(id=>{$('#'+id).value=''}); $('#editProjeto').readOnly=false; $('#editTipo').disabled=false; $('#editStatus').disabled=false; $('#editHora').disabled=false; $('#editResponsaveis').disabled=false; $('#editResponsaveis').value='';pulseEditTags=[];if($('#editCategoria'))$('#editCategoria').value='Projeto';if($('#editCreateMode'))$('#editCreateMode').value='';if($('#editTagInput'))$('#editTagInput').value='';renderPulseEditTags(); const sb=$('#saveSelectedBtn');if(sb)sb.disabled=true; ['reminderInlineBtn','archiveInlineBtn','deleteInlineBtn'].forEach(id=>{const el=$('#'+id);if(el)el.style.display='';}); $('#editTipo').value='Reunião'; $('#editStatus').value='Planejada';syncPulseStatusControl($('#editStatus')); if($('#editPrioridade'))$('#editPrioridade').value='Média'; $('#participantsBox').innerHTML='<span class="muted">Nenhum participante informado.</span>'; $('#notesEditor').innerHTML=''; const ne=$('#noteNewEntry'); if(ne)ne.innerHTML=''; const rb=$('#selectedReminderBox'); if(rb)rb.innerHTML='<div class="selected-reminder-empty">Nenhum card selecionado.</div>'; const lb=$('#selectedLinkBox'); if(lb){lb.hidden=true;lb.innerHTML='';} const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Salvo'; ns.style.color='';} if($('#futureBox')) $('#futureBox').innerHTML='<div class="empty">Sem próximos compromissos.</div>'; }
 function select(it){selected=it; fillEditable(it); fillPulseEditMeta(it); updateHeader(it); renderSelectedReminder(it); $$('#timeline .item-card').forEach(x=>x.classList.toggle('active',x.querySelector('.item-title')?.textContent===it.titulo));}
 async function saveCurrent(){
  if(!selected){alert('Selecione um item da agenda antes de salvar.');return;}
  const btn=$('#saveSelectedBtn');if(btn){btn.disabled=true;btn.textContent='Salvando...';}
  const old=Object.assign({},selected);
  try{await pulseRequireAuthenticated();}catch(e){if(pulseIsAuthError(e))alert('Sua sessão expirou. Faça login em outra aba e tente salvar novamente; as alterações preenchidas permanecem na tela.');else alert('Não foi possível verificar a autenticação: '+(e?.message||e));if(btn){btn.disabled=false;btn.textContent='✓ Salvar alterações';}return;}
  const activeDay=String($('#searchData')?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10);
  const beforeId=String(selected.id||selected.atividade_id||activityIdOf(selected)||'');
  try{
    const linked=isAcompPendencia(selected);
    selected.titulo=$('#editTitulo').value.trim();
    if(!selected.titulo){alert('Informe o título da atividade.');$('#editTitulo').focus();return;}
    if(!linked){selected.projeto=$('#editProjeto').value.trim();selected.tipo=$('#editTipo').value;selected.hora=$('#editHora').value;selected.status=isMeetingLike(selected)?selected.status:normalizeStatusForSave($('#editStatus').value,$('#editData').value||selected.data);}
    selected.data=$('#editData').value||selected.data;
    selected.prioridade=$('#editPrioridade').value||selected.prioridade||'Média';
    selected.responsaveis=$('#editResponsaveis').value.trim();
    await persistItemAgendaFields(selected);
    if(!linked){const ok=savePulseMeta(selected,$('#editCategoria')?.value||'Projeto',pulseEditTags);if(!ok)console.warn('[PulseOS] Tags/categoria salvas apenas na sessão por falta de espaço local.');}
    if(!linked&&selected.status==='Concluída'){await completeItem(selected);return;}
    const newDay=String(selected.data||activeDay).slice(0,10);
    if(newDay&&activeDay&&newDay!==activeDay&&currentFilter!=='atrasadas'){
      const movedIds=new Set([beforeId,String(selected.id||''),String(selected.atividade_id||''),String(activityIdOf(selected)||'')].filter(Boolean));
      items=items.filter(x=>!movedIds.has(String(x.id||''))&&!movedIds.has(String(x.atividade_id||''))&&!movedIds.has(String(activityIdOf(x)||'')));
      const sd=$('#searchData');if(sd)sd.value=activeDay;
      calendarSelectedDate=activeDay;rememberAgendaDate(activeDay);
      clearEditor();render();
      const ns=$('#notesSaveStatus');if(ns){ns.textContent='Item salvo e movido para '+fmt(newDay);ns.style.color='#33e68c';}
      return;
    }
    await fetchItemsForDate(activeDay);render();select(selected);
    const ns=$('#notesSaveStatus');if(ns){ns.textContent='Alterações salvas';ns.style.color='#33e68c';}
  }catch(err){Object.assign(selected,old);console.error('Falha ao salvar alterações',err);alert('Não foi possível salvar as alterações: '+(err?.message||'Erro de comunicação'));}
  finally{if(btn){btn.disabled=!selected;btn.textContent='✓ Salvar alterações';}}
 }

 async function completeItem(it=selected){if(!it)return; if(isAcompPendencia(it)){try{await api('/api/acompanhamentos/pendencias/'+encodeURIComponent(it.pendencia_id)+'/concluir',null,{method:'POST',throwOnError:true,timeoutMs:20000}); items=items.filter(x=>itemKey(x)!==itemKey(it)); if(selected&&itemKey(selected)===itemKey(it))clearEditor(); await fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()); render(); return;}catch(e){alert('Não foi possível concluir a pendência do projeto. '+(e?.message||''));return;}} const payload=agendaActionPayload(it); const original=Object.assign({},it); archiveInMemoryAndHide(it,'completed'); render(); renderArchiveDrawer(); try{const result=await api('/api/agenda/concluir-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000}); logCompletedItem(Object.assign({},original,{status:'Concluído'})); return result;}catch(e){console.warn('Falha ao persistir conclusão',e); clearCardState(original); await fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).catch(()=>{}); render(); alert('Não foi possível concluir a tarefa no banco. A tela foi restaurada. Detalhe: '+(e?.message||''));}}
async function archiveItem(it=selected){if(!it)return; if(isAcompPendencia(it)){alert('Esta pendência pertence ao projeto. Use Concluir ou gerencie-a em Acompanhamentos.');return;} const payload=agendaActionPayload(it); archiveInMemoryAndHide(it,'archived'); render(); renderArchiveDrawer(); try{await api('/api/agenda/arquivar-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});}catch(e){console.warn('Falha ao persistir arquivamento',e); alert('Não foi possível confirmar a ação no backend. A tela será recarregada para refletir o estado real do banco.'); fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).then(()=>render()).catch(()=>{});}}
 async function setItemStatus(it,status){if(!it)return; it.status=status; if(/^arquiv|concl/i.test(String(status||'')))saveCardState(it,'archived','Arquivada'); else clearCardState(it); if(selected&&selected.id===it.id){$('#editStatus').value=status;syncPulseStatusControl($('#editStatus'));} if(/^arquiv|concl/i.test(String(status||''))){await api('/api/agenda/arquivar-item',{},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(agendaActionPayload(it))});}else if(it.atividade_id||/^\d+$/.test(String(it.id||''))){await api('/atividades/'+encodeURIComponent(it.atividade_id||it.id)+'/status',{},{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})});} render(); renderArchiveDrawer();}
 async function restoreItem(it){clearCardState(it); await setItemStatus(it,'Em andamento'); select(it);}
 async function openArchiveDrawer(){ $('#archiveDrawer')?.classList.remove('hidden'); await fetchArchivedItems(); renderArchiveDrawer(); }
 function closeArchiveDrawer(){ $('#archiveDrawer')?.classList.add('hidden'); }
 function archivePeriodOk(it,period){if(!period)return true; const d=String(it.data||'').slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return true; const dt=new Date(d+'T00:00:00'); const now=new Date(today()+'T00:00:00'); if(period==='mes')return d.slice(0,7)===today().slice(0,7); const days=Number(period); if(!days)return true; const start=new Date(now); start.setDate(start.getDate()-days+1); return dt>=start&&dt<=now;}
 function getArchivedFiltered(){const q=$('#archiveSearch')?.value?.toLowerCase().trim()||''; const projeto=$('#archiveProjeto')?.value?.toLowerCase().trim()||''; const tipo=$('#archiveTipo')?.value?.toLowerCase().trim()||''; const periodo=$('#archivePeriodo')?.value||''; return items.filter(isArchivedItem).filter(i=>{const hay=`${i.titulo} ${i.projeto} ${i.tipo} ${i.status} ${notePlainText(i.descricao)} ${i.responsaveis} ${fmt(i.data)} ${i.data}`.toLowerCase(); if(q&&!hay.includes(q))return false; if(projeto&&!String(i.projeto||'').toLowerCase().includes(projeto))return false; if(tipo&&!String(i.tipo||'').toLowerCase().includes(tipo))return false; if(!archivePeriodOk(i,periodo))return false; return true;});}
 function renderArchiveDrawer(){const list=getArchivedFiltered(); const sum=$('#archiveSummary'); const box=$('#archiveList'); if(sum)sum.textContent=`${list.length} card(s) arquivado(s) encontrado(s)`; if(!box)return; box.innerHTML=list.map((it,idx)=>`<article class="archive-card" data-archive-i="${idx}"><div class="archive-card-top"><span class="badge ${badgeFor(it.tipo)}">${esc(it.tipo)}</span><span class="badge orange">${esc(/concl/i.test(String(it.status||''))?'Concluído':'Arquivada')}</span></div><strong>${esc(it.titulo)}</strong><small>${esc(fmt(it.data))} • ${esc(it.projeto||'Projeto não informado')}</small><p>${esc(notePlainText(it.descricao)||'Sem descrição.')}</p><div class="archive-card-actions"><button class="mini-action" data-archive-action="open">Abrir</button><button class="mini-action archive" data-archive-action="restore">Restaurar</button><button class="mini-action primary" data-archive-action="progress">Dar andamento</button><button class="mini-action delete" data-archive-action="delete">Excluir</button></div></article>`).join('')||'<div class="empty">Nenhum card arquivado encontrado para essa busca.</div>'; $$('#archiveList [data-archive-action]').forEach(btn=>{btn.onclick=async e=>{e.stopPropagation(); const card=btn.closest('[data-archive-i]'); const it=list[Number(card.dataset.archiveI)]; const act=btn.dataset.archiveAction; if(act==='open'){select(it);} if(act==='restore'||act==='progress'){await restoreItem(it); closeArchiveDrawer();} if(act==='delete'){await deleteItem(it); renderArchiveDrawer();}}}); $$('#archiveList .archive-card').forEach(card=>card.onclick=()=>select(list[Number(card.dataset.archiveI)]));}
 async function deleteItem(it=selected){if(!it)return; if(isAcompPendencia(it)){alert('A exclusão da pendência deve ser feita dentro do Acompanhamento para preservar o contexto do projeto.');return;} if(!confirm('Excluir este card? Esta ação remove o item da tela.'))return; const payload=agendaActionPayload(it); saveCardState(it,'deleted','Excluída'); removeFromActiveLine(it); render(); renderArchiveDrawer(); try{await api('/api/agenda/excluir-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});}catch(e){console.warn('Falha ao persistir exclusão no backend',e); alert('Não foi possível confirmar a ação no backend. A tela será recarregada para refletir o estado real do banco.'); fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).then(()=>render()).catch(()=>{});}}
 function resetNewItemModal(){['miTitulo','miProjeto','miResp','miDesc','miTagInput'].forEach(id=>{const el=$('#'+id); if(el)el.value=''}); const mode=$('#miCreateMode');if(mode)mode.value='agenda'; const d=$('#miData');if(d)d.value=today();const h=$('#miHora');if(h){h.value='';h.disabled=false;h.closest('label')?.classList.remove('disabled-field');}const t=$('#miTipo');if(t){t.value='Tarefa';t.disabled=true;}const st=$('#miStatus');if(st){st.value='Planejada';st.disabled=false;syncPulseStatusControl(st);}const pr=$('#miPrioridade');if(pr)pr.value='Média';const cat=$('#miCategoria');if(cat)cat.value='Projeto';const rem=$('#miReminderOn');if(rem)rem.checked=false;const offset=$('#miReminderOffset');if(offset)offset.value='30';pulseModalTags=[];renderPulseTags();syncCreateModeState();syncPulseReminder();}
 function syncModalHourState(){const h=$('#miHora');if(h){h.disabled=false;h.closest('label')?.classList.remove('disabled-field');}}
 const PULSE_TAGS_KEY='pulseos-user-tags-v1'; const PULSE_ACTIVITY_META='pulseos-activity-meta-v1';
 let pulseModalTags=[];
 // Metadados locais sao complementares: falha de quota nunca deve invalidar atividade salva no backend.
 function pulseReadStore(store,key,fallback){try{const raw=store.getItem(key);return raw?JSON.parse(raw):fallback}catch(e){return fallback}}
 function pulseWriteStore(key,value){const raw=JSON.stringify(value);try{localStorage.setItem(key,raw);try{sessionStorage.removeItem(key)}catch(_){}return true}catch(e){console.warn('[PulseOS] Limite de armazenamento local para '+key,e);try{sessionStorage.setItem(key,raw);return false}catch(err){console.warn('[PulseOS] Armazenamento de sessao indisponivel',err);return false}}}
 function pulseTagList(){const persistent=pulseReadStore(localStorage,PULSE_TAGS_KEY,[]);const session=pulseReadStore(sessionStorage,PULSE_TAGS_KEY,[]);return [...new Set([...(Array.isArray(persistent)?persistent:[]),...(Array.isArray(session)?session:[])])];}
 function pulseMetaList(){const persistent=pulseReadStore(localStorage,PULSE_ACTIVITY_META,{});const session=pulseReadStore(sessionStorage,PULSE_ACTIVITY_META,{});return {...persistent,...session};}
 function pulseTagSuggestions(){return [...new Set([...pulseTagList(),'GMUD','Aprovação','Cronograma','Documentação','Fornecedor','Homologação','Planejamento'])];}
 function renderPulseTags(){const chip=$('#miSelectedTags'),sug=$('#miTagSuggestions'),cnt=$('#miTagCount');if(!chip||!sug)return;chip.innerHTML=pulseModalTags.map((t,i)=>`<button type="button" class="pulse-tag-chip" data-pulse-remove="${i}">${esc(t)} <span>×</span></button>`).join('');if(cnt)cnt.textContent=pulseModalTags.length+'/5';const q=String($('#miTagInput')?.value||'').trim().toLocaleLowerCase('pt-BR');sug.innerHTML=pulseTagSuggestions().filter(t=>!pulseModalTags.some(x=>x.toLocaleLowerCase('pt-BR')===t.toLocaleLowerCase('pt-BR'))&&(!q||t.toLocaleLowerCase('pt-BR').includes(q))).slice(0,6).map(t=>`<button type="button" class="pulse-tag-suggestion" data-pulse-add="${esc(t)}">+ ${esc(t)}</button>`).join('');}
 function addPulseTag(value){const t=String(value||'').trim().replace(/\s+/g,' ').slice(0,40);if(!t)return;const old=pulseTagSuggestions().find(x=>x.toLocaleLowerCase('pt-BR')===t.toLocaleLowerCase('pt-BR'));const final=old||t;if(pulseModalTags.some(x=>x.toLocaleLowerCase('pt-BR')===final.toLocaleLowerCase('pt-BR')))return;if(pulseModalTags.length>=5){alert('Utilize no máximo 5 tags por atividade.');return;}pulseModalTags.push(final);const known=pulseTagList();if(!known.some(x=>x.toLocaleLowerCase('pt-BR')===final.toLocaleLowerCase('pt-BR'))){known.push(final);pulseWriteStore(PULSE_TAGS_KEY,known);}if($('#miTagInput'))$('#miTagInput').value='';renderPulseTags();}
 function syncPulseReminder(){const sel=$('#miReminderOffset');if(sel)sel.disabled=!($('#miReminderOn')?.checked);}
 function savePulseMeta(it,cat,tags){const id=String(it.atividade_id||it.id||'');if(!id)return true;const all=pulseMetaList();all[id]={categoria:cat,tags:[...tags]};return pulseWriteStore(PULSE_ACTIVITY_META,all);}
 let pulseEditTags=[];
 function pulseEditMetaFor(it){const keys=[it?.atividade_id,it?.id,activityIdOf(it)].filter(Boolean).map(String);const all=pulseMetaList();return keys.map(k=>all[k]).find(Boolean)||{};}
 function renderPulseEditTags(){const chosen=$('#editSelectedTags'),sug=$('#editTagSuggestions'),counter=$('#editTagCount');if(!chosen||!sug)return;
  chosen.innerHTML=pulseEditTags.map((t,i)=>`<button type="button" class="pulse-tag-chip" data-edit-remove="${i}" title="Remover tag">${esc(t)} <span>×</span></button>`).join('');if(counter)counter.textContent=pulseEditTags.length+'/5';
  const q=String($('#editTagInput')?.value||'').trim().toLocaleLowerCase('pt-BR');
  sug.innerHTML=pulseTagSuggestions().filter(t=>!pulseEditTags.some(a=>a.toLocaleLowerCase('pt-BR')===t.toLocaleLowerCase('pt-BR'))&&(!q||t.toLocaleLowerCase('pt-BR').includes(q))).slice(0,5).map(t=>`<button type="button" class="pulse-tag-suggestion" data-edit-add="${esc(t)}">+ ${esc(t)}</button>`).join('');
 }
 function addPulseEditTag(v){if(!selected||isAcompPendencia(selected))return;const raw=String(v||'').trim().replace(/\s+/g,' ').slice(0,40);if(!raw)return;const t=pulseTagSuggestions().find(k=>k.toLocaleLowerCase('pt-BR')===raw.toLocaleLowerCase('pt-BR'))||raw;if(pulseEditTags.some(k=>k.toLocaleLowerCase('pt-BR')===t.toLocaleLowerCase('pt-BR')))return;if(pulseEditTags.length>=5){alert('Limite de 5 tags por atividade.');return;}pulseEditTags.push(t);const known=pulseTagList();if(!known.some(k=>k.toLocaleLowerCase('pt-BR')===t.toLocaleLowerCase('pt-BR'))){known.push(t);pulseWriteStore(PULSE_TAGS_KEY,known);}if($('#editTagInput'))$('#editTagInput').value='';renderPulseEditTags();pulseEditMarkDirty();}
 function pulseEditMarkDirty(){if(!selected)return;const b=$('#saveSelectedBtn');if(b){b.disabled=false;b.textContent='✓ Salvar alterações';}const ns=$('#notesSaveStatus');if(ns){ns.textContent='Alterações não salvas';ns.style.color='#db9c28';}}
 function fillPulseEditMeta(it){const meta=pulseEditMetaFor(it);const mode=$('#editCreateMode');if(mode)mode.value=(isAcompPendencia(it)||isManualPendingLink(it))?'Pendência do projeto':'Item da Agenda';const cat=$('#editCategoria');if(cat){cat.value=meta.categoria||'Projeto';cat.disabled=isAcompPendencia(it);}pulseEditTags=Array.isArray(meta.tags)?meta.tags.slice(0,5):[];const input=$('#editTagInput');if(input)input.value='';const add=$('#editTagAddBtn');if(add)add.disabled=isAcompPendencia(it);if(input)input.disabled=isAcompPendencia(it);renderPulseEditTags();}

 async function savePulseTaskReminder(it,offset){
  const id=String(activityIdOf(it)||'');
  if(!id)return false;
  const date=String(it.data||today()).slice(0,10);
  const hour=String(it.hora||'09:00').slice(0,5);
  const when=new Date(date+'T'+hour+':00');
  if(Number.isNaN(when.getTime()))return false;
  when.setMinutes(when.getMinutes()-Number(offset||0));
  const pad=n=>String(n).padStart(2,'0');
  const data_lembrete=when.getFullYear()+'-'+pad(when.getMonth()+1)+'-'+pad(when.getDate());
  const hora_lembrete=pad(when.getHours())+':'+pad(when.getMinutes());
  const payload={data_lembrete,hora_lembrete,texto:'Lembrete da atividade: '+it.titulo};
  // A API de lembretes pode nao estar instalada neste backend.
  // Registrar localmente ANTES de tentar sincronizar, sem falsear erro no cadastro da atividade.
  const localItem={id:'local-'+id,atividade_id:id,titulo:it.titulo,projeto:it.projeto,tipo:'Tarefa',card_status:it.status,card_data:it.data,data_lembrete,hora_lembrete,texto:payload.texto,status:'Ativo'};
  const saved=await persistReminderLocally(localItem);
  reminders=mergeReminderLists(reminders,[localItem]);
  updateReminderCount();renderReminderDrawer();
  if(selected)renderSelectedReminder(selected).catch(()=>{});
  if(!saved){console.warn('[PulseOS] Nao foi possivel persistir o lembrete neste navegador.');return false;}
  // Sincronizacao e opcional. 404/403 nao devem disparar alerta falso de falha.
  try{
   const r=await api('/api/lembretes/atividade/'+encodeURIComponent(id),{ok:false},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:12000});
   if(r?.item){await persistReminderLocally(r.item);reminders=mergeReminderLists(reminders,[r.item]);}
  }catch(e){console.info('[PulseOS] Lembrete salvo neste navegador; API de lembretes indisponivel.',e?.message||e);}
  loadReminders().catch(()=>{});
  return true;
 }
 function openModal(){resetNewItemModal(); const sd=$('#searchData'); const d=$('#miData'); if(d&&sd?.value)d.value=sd.value; syncModalHourState(); $('#newItemModal')?.classList.remove('hidden'); loadAgendaLinkProjects().then(()=>{const proj=$('#miProjeto'); if(proj)proj.focus();}); }
 function closeModal(){ $('#newItemModal')?.classList.add('hidden'); }
 async function saveModal(){
 const mode=$('#miCreateMode')?.value||'agenda';
 const titulo=$('#miTitulo').value.trim();
 const projetoNome=$('#miProjeto').value.trim();
 const prioridade=$('#miPrioridade')?.value||'Média';
 const data=$('#miData').value||today();
 const responsaveis=$('#miResp').value.trim();
 const descricao=$('#miDesc').value.trim();
 if(mode==='pendencia'){
   const project=agendaProjectMatch();
   const aid=Number(project?.id||project?.atividade_id||0);
   if(!aid){alert('Selecione um projeto cadastrado para criar a pendência.');$('#miProjeto')?.focus();return;}
   if(!titulo){alert('Informe o título/descrição da pendência.');$('#miTitulo')?.focus();return;}
   if(!responsaveis){alert('Informe o responsável da pendência para que ela possa entrar automaticamente na Agenda.');$('#miResp')?.focus();return;}
   const payload={atividade_id:aid,descricao:titulo,responsavel:responsaveis,prazo:data,prioridade,status:'Aberta',observacao:descricao||'Pendência criada pela Agenda Executiva.'};
   const btn=$('#saveModalBtn'); if(btn){btn.disabled=true;btn.textContent='Criando...';}
   try{
     await pulseRequireAuthenticated();
     await api('/api/acompanhamentos/'+encodeURIComponent(aid)+'/pendencias',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});
     resetNewItemModal(); closeModal();
     const activeDate=String($('#searchData')?.value||calendarSelectedDate||today()).slice(0,10);
     await fetchItemsForDate(activeDate); render(); clearEditor();
     const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Pendência criada no projeto';ns.style.color='#33e68c';}
   }catch(err){console.error('Falha ao criar pendência pela Agenda',err);alert(pulseIsAuthError(err)?pulseAuthGuidance():'Não foi possível criar a pendência no projeto. Detalhe: '+(err?.message||'falha de comunicação com o backend'));}
   finally{if(btn){btn.disabled=false;btn.textContent='Criar pendência';}}
   return;
 }
 const tipo='Tarefa';
 if(!titulo){alert('Informe o título da atividade.');$('#miTitulo').focus();return;}
 const pulseCategory=$('#miCategoria')?.value||'Projeto';const pulseTags=[...pulseModalTags];const pulseReminder=!!$('#miReminderOn')?.checked;const pulseOffset=$('#miReminderOffset')?.value||'30';
 const authSaveBtn=$('#saveModalBtn');if(authSaveBtn){authSaveBtn.disabled=true;authSaveBtn.textContent='Verificando sessão...';}
 try{await pulseRequireAuthenticated();}catch(e){if(pulseIsAuthError(e))alert(pulseAuthGuidance());else alert('Não foi possível verificar a sessão. Nenhum registro foi enviado. Detalhe: '+(e?.message||e));if(authSaveBtn){authSaveBtn.disabled=false;authSaveBtn.textContent='✓  Salvar atividade';}return;}
 if(authSaveBtn){authSaveBtn.disabled=false;authSaveBtn.textContent='✓  Salvar atividade';}
 const localId='local-'+Date.now();
 const item={id:localId,titulo:titulo||'Novo item',projeto:projetoNome||'Projeto não informado',tipo,status:$('#miStatus').value,prioridade,data,hora:$('#miHora').value||'',responsaveis,descricao:descricao||'Registro criado manualmente.',origem:'Agenda Executiva',linked_entity_type:'',linked_entity_id:0,linked_entity_label:'',linked_acompanhamento_id:0};
 clearCardState(item); upsertManualCreatedCard(item); items=items.filter(x=>String(x.id)!==String(localId)); items.push(item); resetNewItemModal(); closeModal(); render(); clearEditor();
 let persistedConfirmed=false;
 try{await persistItem(item);persistedConfirmed=true;const pulseMetaPersistent=savePulseMeta(item,pulseCategory,pulseTags);if(pulseReminder){const reminderSaved=await savePulseTaskReminder(item,pulseOffset);if(!reminderSaved)console.warn('[PulseOS] Atividade salva; lembrete nao persistido.');} clearCardState(item); removeManualCreatedCard(Object.assign({},item,{id:localId,atividade_id:''})); removeManualCreatedCard(item); items=items.filter(x=>String(x.id)!==String(localId)&&String(x.id)!==String(item.id)); items.push(item); const activeDate=String($('#searchData')?.value||calendarSelectedDate||item.data||today()).slice(0,10); if(activeDate===String(item.data||'').slice(0,10))await fetchItemsForDate(activeDate); render(); clearEditor(); const ns=$('#notesSaveStatus'); if(ns){ns.textContent=pulseMetaPersistent?'Card salvo no banco':'Card salvo no banco (tags/categoria somente nesta sessao)'; ns.style.color=pulseMetaPersistent?'#33e68c':'#f7c948';}if(!pulseMetaPersistent)console.warn('[PulseOS] Atividade confirmada no banco; tags/categoria podem nao permanecer apos fechar o navegador por falta de espaco local.');}
 catch(err){console.error('Falha ao finalizar criacao do card',err);if(pulseIsAuthError(err)&&!persistedConfirmed){upsertManualCreatedCard(Object.assign({},item,{id:localId,pending_sync:true}));alert('A sessão expirou durante o envio. O registro ficou como rascunho local, sem confirmação no banco. Entre novamente no PulseOS para sincronizá-lo. Antes de criar outra atividade igual, confira a Agenda.');return;}if(persistedConfirmed){removeManualCreatedCard(Object.assign({},item,{id:localId,atividade_id:''}));removeManualCreatedCard(item);alert('A atividade foi salva no banco, mas ocorreu um problema ao atualizar os dados complementares da tela. Atualize a Agenda. Detalhe: '+(err?.message||'erro de interface'));return;}upsertManualCreatedCard(Object.assign({},item,{id:localId,pending_sync:true}));render();clearEditor();alert('O card não foi confirmado no banco. Mantive uma cópia local neste navegador. Detalhe: '+(err?.message||'falha de comunicação com o backend'));}
}
 function openOutlookModal(){ $('#outlookModal')?.classList.remove('hidden'); loadOutlookStatus(); }
 function closeOutlookModal(){ $('#outlookModal')?.classList.add('hidden'); }
 function graphStatusHtml(st){
  if(!st||!st.configured){return '<div><strong>Microsoft Graph '+(st?.enabled?'não configurado.':'desabilitado para esta instalação.')+'</strong></div><div>Confira as configurações de integração com o administrador.</div>'}
  if(!st.connected){return '<div><strong>Modo ativo:</strong> aguardando conexão Microsoft Graph</div><div><strong>Status:</strong> não conectado</div><div><strong>Última mensagem:</strong> faça login Microsoft para sincronizar.</div><hr><div>Clique em <strong>Conectar Microsoft</strong>.</div>'}
  let html='<div><strong>Modo ativo:</strong> Microsoft Graph</div>';
  html+='<div><strong>Status:</strong> conectado</div>';
  html+='<div><strong>Conta:</strong> '+esc(st.usuario_email||'não informado')+'</div>';
  if(st.expires_at)html+='<div><strong>Token expira em:</strong> '+esc(fmt(st.expires_at))+'</div>';
  const sync=(st.last_sync||{});
  if(sync.last_status)html+='<div><strong>Último status:</strong> '+esc(sync.last_status)+'</div>';
  if(sync.last_message)html+='<div><strong>Última mensagem:</strong> '+esc(sync.last_message)+'</div>';
  if(sync.last_result)html+='<pre>'+esc(JSON.stringify(sync.last_result,null,2))+'</pre>';
  html+='<hr><div><strong>Período padrão:</strong> últimos 7 dias até próximos 30 dias.</div>';
  return html;
 }
 async function loadOutlookStatus(){
  const box=$('#outlookStatusBox'); if(!box)return;
  box.textContent='Consultando Microsoft Graph...';
  try{
   const st=await api('/api/microsoft/status',null,{timeoutMs:12000,throwOnError:true});
   box.innerHTML=graphStatusHtml(st);
   const connect=$('#connectMicrosoftBtn'); if(connect){connect.style.display=st?.configured?'':'none';connect.textContent=st?.connected?'Reconectar Microsoft':'Conectar Microsoft';}
   const syncBtn=$('#syncOutlookBtn'); if(syncBtn)syncBtn.disabled=!(st&&st.connected);
  }catch(e){
   box.innerHTML='<div><strong>Não foi possível consultar o Microsoft Graph.</strong></div><div>'+esc(String(e&&e.message||e||''))+'</div>';
   if($('#connectMicrosoftBtn'))$('#connectMicrosoftBtn').style.display='none';if($('#syncOutlookBtn'))$('#syncOutlookBtn').disabled=true;
  }
 }
 async function connectMicrosoft(){location.href='/api/microsoft/login';}
 function graphSyncSummary(result){
  if(!result)return 'Sem retorno do backend.';
  const keys=[['events_read','Eventos lidos'],['created','Criados'],['updated','Atualizados'],['ignored','Ignorados'],['duplicates_removed','Duplicidades removidas']];
  let html='<div><strong>'+(result.status==='partial'?'Sincronização parcial: alguns eventos não foram gravados.':'Sincronização Microsoft Graph concluída.')+'</strong></div>';
  html+='<div>'+esc(result.message||'Eventos processados sem duplicar registros existentes.')+'</div><hr>';
  html+='<div class="outlook-sync-grid">'+keys.map(([k,l])=>'<div><strong>'+l+':</strong> '+esc(result[k]??0)+'</div>').join('')+'</div>';
  if(result.periodo){html+='<div><strong>Período:</strong> '+esc(result.periodo.inicio||'')+' até '+esc(result.periodo.fim||'')+'</div>'}
  if(result.last_result){html+='<pre>'+esc(JSON.stringify(result.last_result,null,2))+'</pre>'}
  return html;
 }
 async function runOutlookSync(){
  const box=$('#outlookStatusBox'); const btn=$('#syncOutlookBtn'); let canSync=true;if(btn)btn.disabled=true;
  if(box)box.innerHTML='<div><strong>Sincronizando via Microsoft Graph...</strong></div><div>Aguarde, isso pode levar alguns segundos.</div>';
  try{
   const result=await api('/api/microsoft/sync',{}, {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({dias_anteriores:7,dias_futuros:30}),timeoutMs:90000,throwOnError:true});
   if(result?.status==='auth_required'){
    canSync=false;
    if(box)box.textContent='Conexão Microsoft expirada. Clique em Reconectar Microsoft.';
    const c=$('#connectMicrosoftBtn');if(c){c.style.display='';c.textContent='Reconectar Microsoft';}
    return;
   }
   if(!['ok','partial'].includes(result?.status))throw new Error('Resposta inesperada da sincronização.');
   if(box)box.innerHTML=graphSyncSummary(result);
   await fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today());
   render();
  }catch(e){
   const msg=String(e&&e.message||e||'Erro desconhecido');
   if(box)box.innerHTML='<div><strong>Falha ao sincronizar via Graph.</strong></div><div>'+esc(msg)+'</div>';
  }finally{if(btn)btn.disabled=!canSync;}
 }
['search','searchProjeto','searchNome','searchAssunto','searchPrioridade'].forEach(id=>{const el=$('#'+id); if(el){el.oninput=()=>{saveAgendaUxState();render();}; el.onchange=()=>{saveAgendaUxState();render();};}}); const searchDateEl=$('#searchData'); if(searchDateEl){searchDateEl.value=searchDateEl.value||savedAgendaDate(); rememberAgendaDate(searchDateEl.value); const onDateFilterChange=async()=>{if(searchDateEl.value){rememberAgendaDate(searchDateEl.value); calendarSelectedDate=searchDateEl.value; if(currentFilter==='atrasadas') await fetchOverdueItems(searchDateEl.value); else await fetchItemsForDate(searchDateEl.value)} render();}; searchDateEl.oninput=onDateFilterChange; searchDateEl.onchange=onDateFilterChange;} $('#clearFiltersBtn').onclick=resetFilters; $('#openArchiveBtn').onclick=openArchiveDrawer; $('#openRemindersBtn').onclick=openReminderDrawer; $('#closeReminderDrawerBtn').onclick=closeReminderDrawer; $('#reminderDrawer')?.addEventListener('click',e=>{if(e.target.dataset.closeReminder==='1')closeReminderDrawer()}); $('#reminderSearch')?.addEventListener('input',renderReminderDrawer); $$('.reminder-tab').forEach(b=>b.onclick=()=>{$$('.reminder-tab').forEach(x=>x.classList.remove('active')); b.classList.add('active'); reminderTab=b.dataset.reminderTab||'ativos'; loadReminders();}); $('#closeReminderModalBtn').onclick=closeReminderModal; $('#reminderModal')?.addEventListener('click',e=>{if(e.target.dataset.closeReminderModal==='1')closeReminderModal()}); $('#saveReminderBtn').onclick=saveReminder; $('#removeReminderBtn').onclick=()=>removeReminder(); $('#completeReminderBtn').onclick=()=>selectedReminder?completeReminder(selectedReminder.id):closeReminderModal(); $$('[data-reminder-quick]').forEach(b=>b.onclick=()=>{const q=quickReminderDate(b.dataset.reminderQuick); $('#reminderDate').value=q.d; $('#reminderTime').value=q.h;}); $('#closeArchiveBtn').onclick=closeArchiveDrawer; $('#archiveDrawer')?.addEventListener('click',e=>{if(e.target.dataset.closeArchive==='1')closeArchiveDrawer()}); ['archiveSearch','archiveProjeto','archiveTipo','archivePeriodo'].forEach(id=>{const el=$('#'+id); if(el){el.oninput=renderArchiveDrawer; el.onchange=renderArchiveDrawer;}}); $('#refreshBtn').onclick=loadAgenda; $('#outlookStatusBtn').onclick=openOutlookModal; $('#closeOutlookModalBtn').onclick=closeOutlookModal; $('#refreshOutlookStatusBtn').onclick=loadOutlookStatus; $('#syncOutlookBtn').onclick=runOutlookSync; if($('#connectMicrosoftBtn'))$('#connectMicrosoftBtn').onclick=connectMicrosoft; $('#outlookModal').addEventListener('click',e=>{if(e.target.dataset.close==='1')closeOutlookModal()}); $('#newBtn').onclick=openModal; const archiveSelectedBtn=$('#archiveSelectedBtn'); if(archiveSelectedBtn)archiveSelectedBtn.onclick=()=>archiveItem(); const deleteSelectedBtn=$('#deleteSelectedBtn'); if(deleteSelectedBtn)deleteSelectedBtn.onclick=()=>deleteItem(); $('#saveSelectedBtn').onclick=saveCurrent; $('#closeModalBtn').onclick=closeModal; $('#cancelModalBtn').onclick=closeModal; $('#saveModalBtn').onclick=saveModal;$('#miTagAddBtn')?.addEventListener('click',()=>addPulseTag($('#miTagInput')?.value));$('#miTagInput')?.addEventListener('input',renderPulseTags);$('#miTagInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===','){e.preventDefault();addPulseTag(e.target.value);}});$('#miSelectedTags')?.addEventListener('click',e=>{const el=e.target.closest('[data-pulse-remove]');if(el){pulseModalTags.splice(Number(el.dataset.pulseRemove),1);renderPulseTags();}});$('#miTagSuggestions')?.addEventListener('click',e=>{const el=e.target.closest('[data-pulse-add]');if(el)addPulseTag(el.dataset.pulseAdd);});$('#miReminderOn')?.addEventListener('change',syncPulseReminder); const miProj=$('#miProjeto'); if(miProj){const triggerModeSync=()=>{clearTimeout(agendaLinkProjectTimer);agendaLinkProjectTimer=setTimeout(()=>syncCreateModeState(),120);}; miProj.addEventListener('input',triggerModeSync); miProj.addEventListener('change',syncCreateModeState); miProj.addEventListener('blur',syncCreateModeState);} const miMode=$('#miCreateMode'); if(miMode)miMode.addEventListener('change',syncCreateModeState); const miTipo=$('#miTipo'); if(miTipo)miTipo.addEventListener('change',()=>{miTipo.dataset.userSelected='1';syncModalHourState();}); $('#newItemModal').addEventListener('click',e=>{if(e.target.dataset.close==='1')closeModal()}); $('#closeCalendarModalBtn').onclick=closeCalendarModal; $('#calendarDayModal').addEventListener('click',e=>{if(e.target.dataset.closeCalendar==='1')closeCalendarModal()}); $('#calendarPrevBtn').onclick=async()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()-1,1); await fetchItemsForMonth(dateKey(calendarDate)); renderCalendarModal(calendarSelectedDate)}; $('#calendarNextBtn').onclick=async()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+1,1); await fetchItemsForMonth(dateKey(calendarDate)); renderCalendarModal(calendarSelectedDate)}; $('#calendarTodayBtn').onclick=()=>openCalendarModal(today()); $('#calendarApplyBtn').onclick=()=>{setMainDayFilter(calendarSelectedDate); closeCalendarModal();};
 $$('.agenda-quick-filter').forEach(btn=>btn.onclick=()=>{uxQuickFilter=btn.dataset.uxFilter||'all'; saveAgendaUxState(); render();});
 const moveDay=async delta=>{const current=String($('#searchData')?.value||today()).slice(0,10); const next=addDaysKey(current,delta); $('#searchData').value=next; rememberAgendaDate(next); calendarSelectedDate=next; await fetchItemsForDate(next); saveAgendaUxState(); render();};
 $('#agendaPrevDayBtn').onclick=()=>moveDay(-1); $('#agendaNextDayBtn').onclick=()=>moveDay(1); $('#agendaTodayBtn').onclick=async()=>{const d=today(); $('#searchData').value=d; rememberAgendaDate(d); calendarSelectedDate=d; await fetchItemsForDate(d); saveAgendaUxState(); render();};
 $('#closeQuickReprogramBtn').onclick=closeQuickReprogram; $('#cancelQuickReprogramBtn').onclick=closeQuickReprogram; $('#quickReprogramModal')?.addEventListener('click',e=>{if(e.target.dataset.closeReprogram==='1')closeQuickReprogram();}); $$('[data-reprogram-quick]').forEach(b=>b.onclick=()=>{const base=today(); $('#quickReprogramDate').value=b.dataset.reprogramQuick==='business'?nextBusinessDayKey(base):addDaysKey(base,1);}); $('#saveQuickReprogramBtn').onclick=()=>saveQuickReprogram().catch(e=>{console.error(e);alert('Não foi possível reprogramar a tarefa. '+(e?.message||''));});
 window.addEventListener('beforeunload',saveAgendaUxState);
 $$('.filter-btn').forEach(btn=>btn.onclick=async()=>{const next=btn.dataset.filter; const sd=$('#searchData'); const activeDay=String(sd?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10); currentFilter=currentFilter===next?'all':next; overdueTypeFilter='tarefa'; overdueItemsCache=[]; if(sd&&!sd.value)sd.value=activeDay; rememberAgendaDate(activeDay); calendarSelectedDate=activeDay; $$('.filter-btn').forEach(x=>x.classList.toggle('active',x.dataset.filter===currentFilter)); await fetchItemsForDate(activeDay); render();}); $$('.note-toolbar [data-cmd]').forEach(btn=>btn.onclick=()=>{const active=$('#noteNewEntry'); if(active)active.focus(); document.execCommand(btn.dataset.cmd,false,btn.dataset.value||null); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Nova anotação pendente'; ns.style.color='#f7c948';}}); document.addEventListener('keydown',async e=>{if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='s'){const active=document.activeElement; if(active&&active.id==='noteNewEntry'){e.preventDefault(); const b=$('#addHistoryNoteBtn'); if(b)b.click();}}});
 bindEditable();
 $('#editTagAddBtn')?.addEventListener('click',()=>addPulseEditTag($('#editTagInput')?.value));
 $('#editTagInput')?.addEventListener('input',renderPulseEditTags);
 $('#editTagInput')?.addEventListener('keydown',e=>{if(e.key==='Enter'||e.key===','){e.preventDefault();addPulseEditTag(e.target.value);}});
 $('#editSelectedTags')?.addEventListener('click',e=>{const b=e.target.closest('[data-edit-remove]');if(b&&selected&&!isAcompPendencia(selected)){pulseEditTags.splice(Number(b.dataset.editRemove),1);renderPulseEditTags();pulseEditMarkDirty();}});
 $('#editTagSuggestions')?.addEventListener('click',e=>{const b=e.target.closest('[data-edit-add]');if(b)addPulseEditTag(b.dataset.editAdd);});
 initPulseStatusControls(); bindSettings(); activateTodayFilter(); restoreAgendaUxState(); applyAgendaUrlContext(); render(); clearTimeout(aeBootWatchdog); hideLoader(); fetchItemsForDate($('#searchData')?.value||savedAgendaDate()).catch(e=>console.warn('Busca do dia em segundo plano falhou',e)).finally(()=>{if(isActiveAgenda())loadReminders().catch(e=>console.warn('Lembretes em segundo plano falharam',e));});
}

async function loadMetrics(){
 const app=$('#app'); if(!app)return;
 app.innerHTML=loader()+`<div class="ae-app">${nav('metricas')}<main class="ae-main metrics-page"><header class="ae-header"><div class="ae-title"><h1>Métricas</h1><p>Indicadores executivos consolidados para tomada de decisão, com leitura de carga entre tarefas e reuniões.</p></div><div class="ae-actions"><button class="btn" id="refreshMetricsBtn">⟳ Atualizar</button><button class="btn" id="exportMetricsBtn">⇩ Exportar</button><button class="btn">▣ Período: Últimos 7 dias</button></div></header><section class="grid-kpis metrics-kpis" id="metricKpis"></section><section class="metrics-command"><div class="panel metrics-balance-panel"><div class="metrics-section-title"><span>ANÁLISE EXECUTIVA</span><h2>Tarefas vs reuniões</h2><p>Compara volume, carga operacional e influência na rotina para identificar onde o dia está sendo consumido.</p></div><div class="balance-grid" id="taskMeetingBalance"></div></div><div class="panel metrics-insight-panel"><div class="metrics-section-title compact"><span>SINAL DO DIA</span><h2 id="metricsSignalTitle">Calculando...</h2><p id="metricsSignalText">Avaliando o comportamento de tarefas e reuniões.</p></div><div class="signal-score" id="metricsSignalScore">--</div></div></section><section class="metrics-grid"><div class="panel metrics-card wide"><div class="panel-head clean"><h2>Carga diária: tarefas x reuniões</h2><small>Índice ponderado por impacto no dia</small></div><div class="stacked-days" id="dailyWorkloadChart"></div></div><div class="panel metrics-card"><div class="panel-head clean"><h2>Distribuição da carga</h2><small>Participação ponderada</small></div><div class="donut-wrap"><div class="donut" id="workloadDonut"></div><div class="donut-legend" id="workloadLegend"></div></div></div><div class="panel metrics-card wide"><div class="panel-head clean"><h2>Projetos que precisam de atenção</h2><small>Priorização por itens vencidos, reuniões e reprogramações</small></div><table class="table attention-table"><thead><tr><th>Projeto</th><th>Tarefas</th><th>Reuniões</th><th>Carga</th><th>Risco</th></tr></thead><tbody id="attentionRows"></tbody></table></div><div class="panel metrics-card"><div class="panel-head clean"><h2>Influência no dia</h2><small>Leitura prática</small></div><div class="influence-list" id="influenceList"></div></div></section>${settingsTemplate()}</main></div>`;
 fastRelease();
 bindSettings();
 const setHtml=(sel,html)=>{const el=$(sel); if(el)el.innerHTML=html};
 const setText=(sel,txt)=>{const el=$(sel); if(el)el.textContent=txt};
 const arr=v=>Array.isArray(v)?v:[];
 const getList=v=>arr(v?.items).length?arr(v.items):arr(v?.atividades).length?arr(v.atividades):arr(v?.reunioes).length?arr(v.reunioes):arr(v);
 const readMetricsCompletionLog=()=>{try{if(typeof readCompletionLog==='function')return readCompletionLog(); return JSON.parse(localStorage.getItem('ae-completion-log')||'[]')||[]}catch(e){return []}};
 const startDate=new Date(); startDate.setDate(startDate.getDate()-6); const start=startDate.toISOString().slice(0,10); const end=today();
 try{
  const metricResults=await Promise.allSettled([
    api('/metricas/dados',{}, {timeoutMs:3500}),
    api(`/atividades/buscar?inicio=${start}&fim=${end}&limite=200`,{items:[]}, {timeoutMs:6500}),
    api(`/outlook/reunioes?inicio=${start}&fim=${end}`,{reunioes:[],items:[]}, {timeoutMs:6500})
  ]);
  const metricData=metricResults[0].status==='fulfilled'?(metricResults[0].value||{}):{};
  const acts=metricResults[1].status==='fulfilled'?(metricResults[1].value||{items:[]}):{items:[]};
  const outlook=metricResults[2].status==='fulfilled'?(metricResults[2].value||{reunioes:[],items:[]}):{reunioes:[],items:[]};
  let metricItems=[...getList(acts).map(normalizeItem),...getList(outlook).map(x=>({...normalizeItem(x),tipo:'Reunião',origem:'Outlook'}))];
  const seen=new Set(); metricItems=metricItems.filter(i=>{const k=[i.titulo,i.data,i.hora,i.projeto,i.tipo].join('|').toLowerCase(); if(seen.has(k))return false; seen.add(k); return true;});
  const days=[]; for(let i=6;i>=0;i--){const d=new Date(); d.setDate(d.getDate()-i); const key=d.toISOString().slice(0,10); days.push({key,label:d.toLocaleDateString('pt-BR',{weekday:'short',day:'2-digit'}),tarefas:0,reunioes:0});}
  const dayMap=Object.fromEntries(days.map(d=>[d.key,d]));
  const projects={};
  metricItems.forEach(it=>{
    const key=String(it.data||end).slice(0,10); const isMeet=normalizeType(it.tipo)==='Reunião'; if(dayMap[key]){isMeet?dayMap[key].reunioes++:dayMap[key].tarefas++;}
    const p=it.projeto||'Projeto não informado'; projects[p]=projects[p]||{tarefas:0,reunioes:0,carga:0,risco:0}; if(isMeet){projects[p].reunioes++; projects[p].carga+=1.35}else{projects[p].tarefas++; projects[p].carga+=1}
    if(/pend|venc|atras|valid/i.test(String(it.status||''))) projects[p].risco+=1;
  });
  const tarefas=metricItems.filter(i=>normalizeType(i.tipo)==='Tarefa').length || Number(metricData.tarefas||0);
  const reunioes=metricItems.filter(i=>normalizeType(i.tipo)==='Reunião').length || Number(metricData.reunioes||0);
  const completionLog=readMetricsCompletionLog().filter(x=>String(x.concluido_dia||'')>=start&&String(x.concluido_dia||'')<=end);
  const conclusoesHoje=completionLog.filter(x=>String(x.concluido_dia||'')===end);
  const tarefasConcluidasHoje=conclusoesHoje.filter(i=>normalizeType(i.tipo)==='Tarefa').length;
  const reunioesConcluidasHoje=conclusoesHoje.filter(i=>normalizeType(i.tipo)==='Reunião').length;
  const concluidasAtrasadasPeriodo=completionLog.filter(i=>!!i.atrasada).length;
  const concluidasAtrasadasHoje=conclusoesHoje.filter(i=>!!i.atrasada).length;
  const cargaTarefas=tarefas*1, cargaReunioes=reunioes*1.35, cargaTotal=Math.max(1,cargaTarefas+cargaReunioes);
  const pctTarefas=Math.round(cargaTarefas/cargaTotal*100), pctReunioes=Math.round(cargaReunioes/cargaTotal*100);
  const diasComPico=days.filter(d=>(d.tarefas+d.reunioes)>=Math.max(3,Math.ceil(Math.max(1,metricItems.length)/4))).length;
  const score=Math.max(0,Math.min(100,100-Math.abs(pctTarefas-55)));
  const signal=pctReunioes>55?'Reuniões dominam a agenda':pctTarefas>65?'Execução operacional dominante':'Carga equilibrada';
  const signalText=pctReunioes>55?'A agenda está consumindo mais energia em alinhamentos. Proteja blocos de execução para não empurrar tarefas.':pctTarefas>65?'Há maior concentração em entrega. Mantenha reuniões curtas para reduzir interrupções.':'A distribuição está saudável entre decisão e execução, com espaço para priorização diária.';
  setHtml('#metricKpis',[
   ['Reuniões',reunioes,'impacto de agenda','▦'],['Tarefas',tarefas,'volume de execução','☑'],['Reuniões concluídas hoje',reunioesConcluidasHoje,'encerradas no dia','✓'],['Tarefas concluídas hoje',tarefasConcluidasHoje,'encerradas no dia','✓'],['Concluídas com atraso',concluidasAtrasadasPeriodo,'encerradas fora do prazo (7 dias)','⏱'],['Atrasadas concluídas hoje',concluidasAtrasadasHoje,'regularizadas no dia','↗'],['Carga total',Math.round(cargaTotal),'pontos ponderados','◇'],['Equilíbrio',score+'%','tarefas vs reuniões','↺']
  ].map(x=>`<div class="kpi"><div class="icon">${x[3]}</div><div><span>${x[0]}</span><strong>${x[1]}</strong><small>${x[2]}</small></div></div>`).join(''));
  setHtml('#taskMeetingBalance',[
   ['Tarefas',tarefas,pctTarefas,`Execução, follow-up e entregáveis. ${tarefasConcluidasHoje} concluídas hoje.`],
   ['Reuniões',reunioes,pctReunioes,`Alinhamento, tomada de decisão e interrupções. ${reunioesConcluidasHoje} concluídas hoje.`],
   ['Conclusões em atraso',concluidasAtrasadasPeriodo,Math.min(100,concluidasAtrasadasPeriodo*10),`${concluidasAtrasadasHoje} atividade(s) atrasada(s) foram concluídas hoje.`]
  ].map(x=>`<div class="balance-card"><div><span>${x[0]}</span><strong>${x[1]}</strong><small>${x[3]}</small></div><div class="balance-meter"><i style="width:${x[2]}%"></i></div><b>${x[2]}%</b></div>`).join(''));
  setText('#metricsSignalTitle',signal); setText('#metricsSignalText',signalText); setText('#metricsSignalScore',score+'%');
  const maxDay=Math.max(1,...days.map(d=>d.tarefas+d.reunioes*1.35));
  setHtml('#dailyWorkloadChart',days.map(d=>{const h=Math.max(8,Math.round((d.tarefas+d.reunioes*1.35)/maxDay*100)); const total=Math.max(1,d.tarefas+d.reunioes); const tw=Math.round(d.tarefas/total*100); const rw=100-tw; return `<div class="day-stack"><div class="stack-bar" style="height:${h}%"><span class="task-part" style="height:${tw}%"></span><span class="meeting-part" style="height:${rw}%"></span></div><strong>${d.label}</strong><small>${d.tarefas}T / ${d.reunioes}R</small></div>`}).join(''));
  const donut=$('#workloadDonut'); if(donut)donut.style.background=`conic-gradient(var(--cyan) 0 ${pctTarefas}%, var(--violet) ${pctTarefas}% 100%)`;
  setHtml('#workloadLegend',`<span><i class="dot task"></i>Tarefas ${pctTarefas}%</span><span><i class="dot meeting"></i>Reuniões ${pctReunioes}%</span>`);
  const projectRows=Object.entries(projects).sort((a,b)=>b[1].carga-a[1].carga).slice(0,6);
  setHtml('#attentionRows',(projectRows.length?projectRows:[['Sem dados',{tarefas:0,reunioes:0,carga:0,risco:0}]]).map(([p,v])=>`<tr><td>${esc(p)}</td><td>${v.tarefas}</td><td>${v.reunioes}</td><td>${v.carga.toFixed(1)}</td><td><span class="badge ${v.risco>1?'red':v.carga>3?'orange':'green'}">${v.risco>1?'Alto':v.carga>3?'Médio':'Baixo'}</span></td></tr>`).join(''));
  setHtml('#influenceList',[[ 'Reuniões',pctReunioes>=50?'Alta influência':'Influência controlada',pctReunioes>=50?'Reuniões ocupam parte relevante da capacidade diária.':'Reuniões não estão dominando o fluxo.' ],[ 'Tarefas',pctTarefas>=55?'Alta carga de execução':'Carga moderada',pctTarefas>=55?'Priorize por criticidade para evitar acúmulo operacional.':'Volume operacional sob controle.' ],[ 'Recomendação','Blocos protegidos','Reserve períodos sem reunião para concluir tarefas críticas e reduzir reprogramações.' ]].map(x=>`<div class="influence-item"><strong>${x[0]}</strong><span>${x[1]}</span><p>${x[2]}</p></div>`).join(''));
 }catch(e){
  console.error('Falha ao carregar métricas',e);
  setHtml('#metricKpis',[
   ['Reuniões',0,'impacto de agenda','▦'],['Tarefas',0,'volume de execução','☑'],['Reuniões concluídas hoje',0,'encerradas no dia','✓'],['Tarefas concluídas hoje',0,'encerradas no dia','✓'],['Concluídas com atraso',0,'encerradas fora do prazo','⏱'],['Equilíbrio','0%','tarefas vs reuniões','↺']
  ].map(x=>`<div class="kpi"><div class="icon">${x[3]}</div><div><span>${x[0]}</span><strong>${x[1]}</strong><small>${x[2]}</small></div></div>`).join(''));
  setHtml('#taskMeetingBalance',[['Tarefas',0,0,'Sem atividades carregadas no período.'],['Reuniões',0,0,'Sem reuniões carregadas no período.']].map(x=>`<div class="balance-card"><div><span>${x[0]}</span><strong>${x[1]}</strong><small>${x[3]}</small></div><div class="balance-meter"><i style="width:${x[2]}%"></i></div><b>${x[2]}%</b></div>`).join(''));
  setText('#metricsSignalTitle','Sem dados carregados'); setText('#metricsSignalText','Não houve retorno suficiente da base no período atual, mas a tela está operacional.'); setText('#metricsSignalScore','0%');
  setHtml('#dailyWorkloadChart',Array.from({length:7}).map(()=>'<div class="day-stack"><div class="stack-bar" style="height:8%"></div><strong>-</strong><small>0T / 0R</small></div>').join(''));
  const donut=$('#workloadDonut'); if(donut)donut.style.background='conic-gradient(var(--cyan) 0 0%, var(--violet) 0% 100%)';
  setHtml('#workloadLegend','<span><i class="dot task"></i>Tarefas 0%</span><span><i class="dot meeting"></i>Reuniões 0%</span>');
  setHtml('#attentionRows','<tr><td>Sem dados</td><td>0</td><td>0</td><td>0.0</td><td><span class="badge green">Baixo</span></td></tr>');
  setHtml('#influenceList','<div class="influence-item"><strong>Leitura</strong><span>Sem dados suficientes</span><p>Atualize a página após carregar atividades ou reuniões no período.</p></div>');
 }finally{
  $('#refreshMetricsBtn')?.addEventListener('click',()=>location.reload());
  $('#exportMetricsBtn')?.addEventListener('click',()=>window.print());
  hideLoader();
 }
}

// v4021: modulo independente de Reprogramacoes removido da interface.
function enableFastLinks(){try{if(!document.getElementById('aeNavPerfStyles')){document.head.insertAdjacentHTML('beforeend','<style id="aeNavPerfStyles">.ae-nav-progress{position:fixed;left:0;right:0;top:0;height:3px;z-index:99999;background:linear-gradient(90deg,#2d7dff,#28d7ff,#7f5cff);animation:aeNavPulse .9s ease-in-out infinite}.ae-navigating{cursor:progress}.ae-navigating .ae-main{opacity:.92}@keyframes aeNavPulse{0%{transform:translateX(-65%)}100%{transform:translateX(100%)}}</style>')} document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[data-ae-fast-link][href]'); if(!a||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return; const href=a.getAttribute('href'); if(!href||href==='#'||href.startsWith('http')||a.target)return; e.preventDefault(); navFast(href);},true);}catch(e){}}
enableFastLinks();

/* v4152 - resiliencia para cold start do Render.
   - heartbeat leve enquanto a aplicacao permanece aberta;
   - ao voltar para a aba, tenta acordar o backend automaticamente;
   - atualiza os dados sem exigir F5 quando a conexao volta. */
function installRenderResilience(){
 try{
  if(window.__AE_RENDER_RESILIENCE__)return;
  window.__AE_RENDER_RESILIENCE__=true;
  const HEARTBEAT_MS=8*60*1000;
  const MIN_PROBE_GAP_MS=12000;
  let lastProbe=0,lastOk=Date.now(),unavailable=false,reconnectPromise=null;

  function sleep(ms){return new Promise(r=>setTimeout(r,ms))}
  function hasActiveEdit(){
   try{
    const a=document.activeElement;
    if(a&&/^(INPUT|TEXTAREA|SELECT)$/i.test(a.tagName)&&!a.disabled&&a.offsetParent!==null)return true;
    if(document.querySelector('[contenteditable="true"]'))return true;
    const modal=document.querySelector('.modal:not(.hidden),.drawer:not(.hidden),.settings-drawer:not(.hidden),[role="dialog"]:not(.hidden)');
    return !!modal;
   }catch(e){return false}
  }
  function toast(){
   let el=document.getElementById('aeServerReconnectToast');
   if(el)return el;
   el=document.createElement('div');
   el.id='aeServerReconnectToast';
   el.setAttribute('role','status');
   el.setAttribute('aria-live','polite');
   el.style.cssText='position:fixed;right:18px;bottom:18px;z-index:100000;display:none;align-items:center;gap:10px;max-width:360px;padding:11px 14px;border:1px solid rgba(91,143,204,.45);border-radius:12px;background:rgba(5,20,40,.96);color:#eef6ff;font:600 13px/1.35 system-ui,-apple-system,Segoe UI,sans-serif;box-shadow:0 12px 34px rgba(0,0,0,.28);backdrop-filter:blur(8px)';
   el.innerHTML='<span class="ae-server-dot" style="width:8px;height:8px;border-radius:999px;background:#f5b942;box-shadow:0 0 0 4px rgba(245,185,66,.12)"></span><span class="ae-server-msg">Reconectando ao servidor...</span>';
   document.body.appendChild(el);
   return el;
  }
  function showToast(message,state='wait'){
   const el=toast(),dot=el.querySelector('.ae-server-dot'),msg=el.querySelector('.ae-server-msg');
   if(msg)msg.textContent=message;
   if(dot){dot.style.background=state==='ok'?'#79d853':state==='error'?'#ff6b7a':'#f5b942';dot.style.boxShadow=state==='ok'?'0 0 0 4px rgba(121,216,83,.12)':state==='error'?'0 0 0 4px rgba(255,107,122,.12)':'0 0 0 4px rgba(245,185,66,.12)'}
   el.style.display='flex';
  }
  function hideToast(delay=0){
   const el=document.getElementById('aeServerReconnectToast');
   if(!el)return;
   if(delay){setTimeout(()=>{if(el)el.style.display='none'},delay)}else el.style.display='none';
  }
  async function healthFetch(timeoutMs){
   const controller=new AbortController();
   const timer=setTimeout(()=>controller.abort(),timeoutMs);
   try{
    const r=await fetch('/health?ae_wake='+Date.now(),{cache:'no-store',credentials:'same-origin',signal:controller.signal,headers:{'X-AE-Healthcheck':'1'}});
    if(!r.ok)return false;
    const ct=String(r.headers.get('content-type')||'').toLowerCase();
    const text=await r.text();
    if(ct.includes('application/json')){
     try{const j=JSON.parse(text||'{}');return String(j.status||'').toLowerCase()==='ok'||j.ok===true}catch(e){return false}
    }
    return /"status"\s*:\s*"ok"|"ok"\s*:\s*true/i.test(text);
   }catch(e){return false}
   finally{clearTimeout(timer)}
  }
  async function refreshCurrentPage(){
   if(hasActiveEdit())return;
   try{
    const p=String(location.pathname||'/');
    if(p==='/acompanhamentos'||p.startsWith('/acompanhamentos/')){
     const b=document.getElementById('refreshAcompBtn'); if(b){b.click();return}
    }
    if(p==='/metricas'){
     const b=document.getElementById('refreshMetricsBtn'); if(b){b.click();return}
     if(typeof loadMetrics==='function'){await loadMetrics();return}
    }
    if(p==='/'||p==='/agenda-executiva'){
     const b=document.getElementById('refreshBtn'); if(b){b.click();return}
     if(typeof loadAgenda==='function'){await loadAgenda();return}
    }
   }catch(e){console.warn('[AE] refresh apos reconexao falhou',e)}
  }
  async function recover(force=false){
   const now=Date.now();
   if(!force&&now-lastProbe<MIN_PROBE_GAP_MS)return;
   if(reconnectPromise)return reconnectPromise;
   lastProbe=now;
   reconnectPromise=(async()=>{
    if(navigator.onLine===false){
     unavailable=true;
     if(document.visibilityState!=='hidden')showToast('Sem conexão com a internet.','error');
     return false;
    }
    let ok=await healthFetch(70000);
    if(!ok){
     unavailable=true;
     if(document.visibilityState!=='hidden')showToast('Servidor acordando. Reconectando automaticamente...','wait');
     for(let i=0;i<4&&!ok;i++){await sleep(5000);ok=await healthFetch(25000)}
    }
    if(ok){
     const restored=unavailable||Date.now()-lastOk>HEARTBEAT_MS+60000;
     unavailable=false;lastOk=Date.now();
     if(restored&&document.visibilityState!=='hidden'){
      showToast('Servidor conectado. Atualizando dados...','ok');
      await refreshCurrentPage();
      hideToast(1800);
     }else hideToast();
     return true;
    }
    unavailable=true;
    if(document.visibilityState!=='hidden')showToast('Servidor ainda indisponível. Nova tentativa ao voltar para a aba.','error');
    return false;
   })().finally(()=>{reconnectPromise=null});
   return reconnectPromise;
  }
  async function heartbeat(){
   if(navigator.onLine===false)return;
   const ok=await healthFetch(12000);
   if(ok){lastOk=Date.now();unavailable=false}else unavailable=true;
  }

  // Mantem uma sessao aberta ativa sempre que o navegador permitir timers em background.
  setInterval(heartbeat,HEARTBEAT_MS);
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')recover(true)});
  window.addEventListener('focus',()=>recover(false));
  window.addEventListener('pageshow',()=>recover(false));
  window.addEventListener('online',()=>recover(true));
  // Primeira verificacao silenciosa, sem atrasar o carregamento normal.
  setTimeout(()=>heartbeat(),5000);
  window.AEEnsureServer=()=>recover(true);
 }catch(e){console.warn('[AE] resiliencia Render nao inicializada',e)}
}
installRenderResilience();

function safeBoot(fn,name){return async function(){try{return await fn()}catch(e){console.error('AE boot failure '+name,e); showLoadError('A tela foi liberada apos uma falha de carregamento. Use Atualizar se algum dado nao aparecer.'); hideLoader();}}}
window.AE={loadAgenda:safeBoot(loadAgenda,'agenda'),loadMetrics:safeBoot(loadMetrics,'metricas'),nav,loader};
})();

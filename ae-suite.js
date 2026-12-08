
try{window.AE_BUILD_VERSION='3925-settings-logout-light-global';console.info('[AE] build 3925-settings-logout-light-global carregado');}catch(e){}
(function(){
/* v3908 performance navigation: filtros definitivos + carregamento otimizado */
const $=(s,r=document)=>r.querySelector(s), $$=(s,r=document)=>Array.from(r.querySelectorAll(s));
const today=()=>new Date().toISOString().slice(0,10);
const fmt=d=>{if(!d)return '—'; const s=String(d).slice(0,10); if(/^\d{4}-\d{2}-\d{2}/.test(s)){const [y,m,dd]=s.split('-');return `${dd}/${m}/${y}`} return s};
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
async function api(url,fallback,opts){
 const controller=new AbortController();
 const timeoutMs=Number((opts&&opts.timeoutMs)||5500);
 const timer=setTimeout(()=>controller.abort(),timeoutMs);
 try{
  const cleanOpts=Object.assign({},opts||{}); const throwOnError=!!cleanOpts.throwOnError; delete cleanOpts.timeoutMs; delete cleanOpts.throwOnError;
  const r=await fetch(url,Object.assign({cache:'no-store',signal:controller.signal},cleanOpts));
  const t=await r.text();let j={};try{j=t?JSON.parse(t):{}}catch(e){j={}}
  if(!r.ok)throw new Error(j.detail||j.erro||r.statusText);
  return j
 }catch(e){console.warn('AE API fallback',url,e); if(opts&&opts.throwOnError)throw e; return fallback}
 finally{clearTimeout(timer)}
}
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
function settingsTemplate(){return `<div class="settings-drawer hidden" id="settingsDrawer"><div class="settings-shade" data-close-settings="1"></div><aside class="settings-panel"><div class="settings-head"><div><h2>Configurações</h2><p>Ajustes rápidos da Agenda Executiva.</p></div><button class="settings-close" id="closeSettingsBtn">×</button></div><div class="settings-section"><h3>Aparência</h3><label class="settings-option"><span><strong>Modo claro</strong><small>Aplica o tema claro em todas as páginas.</small></span><input type="checkbox" id="lightModeToggle"></label></div><div class="settings-section"><h3>Conta</h3><button class="logout-btn" id="logoutBtn">Logout</button><small>Encerra a sessão e retorna para a tela de login.</small></div><div class="settings-foot"><strong>Segurança e privacidade</strong><span>Ambiente corporativo com controles locais de sessão.</span></div></aside></div>`}
function bindSettings(){applyTheme(); const navBtn=$('#settingsNavBtn'); const drawer=$('#settingsDrawer'); if(navBtn&&drawer){navBtn.onclick=e=>{e.preventDefault(); $('#lightModeToggle').checked=localStorage.getItem('ae-theme')==='light'; drawer.classList.remove('hidden')}} $('#closeSettingsBtn')?.addEventListener('click',()=>drawer?.classList.add('hidden')); drawer?.addEventListener('click',e=>{if(e.target.dataset.closeSettings==='1')drawer.classList.add('hidden')}); $('#lightModeToggle')?.addEventListener('change',e=>{localStorage.setItem('ae-theme',e.target.checked?'light':'dark'); applyTheme()}); $('#logoutBtn')?.addEventListener('click',()=>{try{localStorage.removeItem('ae-session')}catch(e){} location.href='/logout'});}
function sessionMeCached(){try{const j=JSON.parse(localStorage.getItem('ae-session-me-cache-v1')||'null');return j&&j.ok!==false?j:null}catch(e){return null}}
function sessionProfileLabel(me){const p=String((me&&me.perfil)||'').toLowerCase(); if(p==='admin')return'Administrador'; if(p==='delegado')return'Delegado'; if(p==='usuario'||p==='user')return'Usuário'; return (me&&me.perfil)||'Usuário'}
function sessionDisplayName(me){return String((me&&(me.nome||me.name||me.display_name||me.login||me.username))||'Jackeline').trim()||'Jackeline'}
function sessionInitials(me){const n=sessionDisplayName(me).replace(/[^\p{L}\p{N}\s._-]/gu,' ').trim(); const parts=n.split(/[\s._-]+/).filter(Boolean); if(parts.length>=2)return(parts[0][0]+parts[1][0]).toUpperCase(); if(parts.length===1)return parts[0].slice(0,2).toUpperCase(); return'JS'}
function sessionIsAdmin(me){const p=String((me&&me.perfil)||'').toLowerCase(); return !!(me&&(me.is_admin===true||p==='admin'))}
function nav(active){const me=sessionMeCached(); const admin=sessionIsAdmin(me); const userName=sessionDisplayName(me); const userProfile=sessionProfileLabel(me); const userInitials=sessionInitials(me); const adminLink=admin?`<a id="aeAdminSidebarLink" class="${active==='admin'?'active':''}" href="/admin" data-ae-admin-sidebar="1"><span class="ico">⚙</span><span><b>Administração</b><small>usuários e permissões</small></span></a>`:''; return `<aside class="ae-sidebar"><div class="ae-brand"><div class="ae-brand-mark"><div class="ae-monogram">AE</div><div><div class="ae-brand-title">AGENDA EXECUTIVA</div><small>Central de decisão</small></div></div></div><div class="ae-nav-label">Navegação</div><nav class="ae-nav"><a class="${active==='agenda'?'active':''}" href="/" data-ae-fast-link="1"><span class="ico">▦</span><span><b>Agenda Executiva</b><small>linha do dia</small></span></a><a class="${active==='acompanhamentos'?'active':''}" href="/acompanhamentos" data-ae-fast-link="1"><span class="ico">◎</span><span><b>Acompanhamentos</b><small>projetos ativos</small></span></a><a class="${active==='reprogramacoes'?'active':''}" href="/reprogramacoes" data-ae-fast-link="1"><span class="ico">↺</span><span><b>Reprogramações</b><small>prazos e impacto</small></span></a><a class="${active==='metricas'?'active':''}" href="/metricas" data-ae-fast-link="1"><span class="ico">▥</span><span><b>Métricas</b><small>indicadores</small></span></a></nav><div class="ae-nav-label ae-nav-label-bottom">Sistema</div><nav class="ae-nav ae-nav-system">${adminLink}<a href="#" id="settingsNavBtn"><span class="ico">⚙</span><span><b>Configurações</b><small>tema e sessão</small></span></a></nav><div class="ae-user" data-ae-session-login="${esc((me&&me.login)||'')}"><div class="ae-avatar">${esc(userInitials)}</div><div><strong>${esc(userName)}</strong><span>${esc(userProfile)}</span></div><span class="ae-user-menu">⋯</span></div></aside>`}
function loader(){return `<div class="ae-loading"><div class="loading-inner"><div class="loading-logo">AE</div><div style="letter-spacing:.3em;color:#00e7e0;font-weight:800">AGENDA EXECUTIVA</div><h1>Preparando sua Agenda Executiva</h1><div class="loading-bar"><div class="loading-fill"></div></div><p style="color:#aebdca">Sincronizando dados, métricas e reprogramações...</p></div></div>`}
function cacheRead(key,fallback=null){try{const raw=localStorage.getItem(key); if(!raw)return fallback; const obj=JSON.parse(raw); if(obj&&obj.value!==undefined)return obj.value; return obj||fallback}catch(e){return fallback}}
function cacheWrite(key,value){try{localStorage.setItem(key,JSON.stringify({ts:Date.now(),value}))}catch(e){}}
function navFast(path){try{localStorage.setItem('ae-last-nav-ts',String(Date.now()));localStorage.setItem('ae-last-path',String(location.pathname||'/'))}catch(e){} try{document.body.classList.add('ae-navigating'); const box=document.createElement('div'); box.className='ae-nav-progress'; box.innerHTML='<span></span>'; document.body.appendChild(box);}catch(e){} location.href=path}
function badgeFor(v){const t=String(v||'').toLowerCase(); if(t.includes('tarefa')||t.includes('concl'))return 'green'; if(t.includes('acomp'))return 'purple'; if(t.includes('alta')||t.includes('pend')||t.includes('crít')||t.includes('venc')||t.includes('atras'))return 'red'; if(t.includes('média')||t.includes('valid')||t.includes('arquiv'))return 'orange'; if(t.includes('registro'))return 'purple'; return ''}
function normalizeType(v){const t=String(v||'').toLowerCase(); if(t.includes('tarefa'))return 'Tarefa'; if(t.includes('acomp'))return 'Acompanhamento'; return 'Reunião'}

function agendaTipoRank(it){const t=String((it&&it.tipo)||'').toLowerCase(); if(t.includes('acomp'))return 0; if(t.includes('tarefa'))return 1; if(t.includes('reuni'))return 2; return 3}
function agendaDefaultSort(a,b){const ref=(typeof overdueReferenceDate==='function'?overdueReferenceDate():today()); const oa=(typeof isOverdueItem==='function'&&isOverdueItem(a,ref))?0:1; const ob=(typeof isOverdueItem==='function'&&isOverdueItem(b,ref))?0:1; if(oa!==ob)return oa-ob; const ra=agendaTipoRank(a), rb=agendaTipoRank(b); if(ra!==rb)return ra-rb; const da=String((a&&a.data)||'').slice(0,10), db=String((b&&b.data)||'').slice(0,10); if(oa===0&&da!==db)return da.localeCompare(db); const ha=String((a&&a.hora)||'').slice(0,5), hb=String((b&&b.hora)||'').slice(0,5); const va=ha?ha:'99:99', vb=hb?hb:'99:99'; if(va!==vb)return va.localeCompare(vb); return String((a&&a.titulo)||'').localeCompare(String((b&&b.titulo)||''),'pt-BR',{sensitivity:'base'})}
function normalizeItem(x){const a=x.reunião||x;return {id:String(x.id||a.id||Date.now()+Math.random()),atividade_id:x.atividade_id||a.atividade_id||a.id,titulo:x.titulo||a.titulo||'Registro sem título',projeto:x.projeto||a.projeto||'Projeto não informado',tipo:normalizeType(x.tipo||a.tipo||x.origem||'Reunião'),data:x.data||a.data||today(),data_original:x.data_original||a.data_original||'',linha_dia_data:x.linha_dia_data||a.linha_dia_data||'',hora:a.hora_inicio||a.hora||'',status:x.status||a.status||'Em andamento',descricao:x.anotacoes||x.pauta||a.descricao||a.anotacoes||'',responsaveis:x.responsaveis||a.pessoas||a.responsavel||'',origem:x.origem||a.fonte||'Agenda',outlook_entry_id:x.outlook_entry_id||a.outlook_entry_id||'',fonte:x.fonte||a.fonte||x.origem||a.origem||'Agenda'}}
function parseParticipants(v){return String(v||'').split(/(?:;|\n)+/).map(x=>x.trim()).filter(Boolean).map(x=>x.replace(/<[^>]+>/g,'').trim()).filter(x=>x&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x))}
function sanitizeNoteHtml(html){const t=document.createElement('template');t.innerHTML=String(html||'');const allowed=new Set(['B','STRONG','I','EM','U','P','DIV','BR','UL','OL','LI','H1','H2','H3','H4','BLOCKQUOTE','SPAN','A','SECTION','HEADER']);const clean=n=>{[...n.childNodes].forEach(c=>{if(c.nodeType===1){if(!allowed.has(c.tagName)){const frag=document.createDocumentFragment();while(c.firstChild)frag.appendChild(c.firstChild);c.replaceWith(frag);clean(n);return;}[...c.attributes].forEach(a=>{if(c.tagName==='A'&&['href','target','rel'].includes(a.name)){if(a.name==='href'&&!/^https?:\/\//i.test(a.value))c.removeAttribute(a.name);return;} if(a.name==='class'&&/^note-history-entry$/.test(a.value)&&c.tagName==='SECTION')return; c.removeAttribute(a.name);});if(c.tagName==='A'){c.setAttribute('target','_blank');c.setAttribute('rel','noopener noreferrer');}clean(c);}})};clean(t.content);return t.innerHTML.trim();}
function decodeHtmlEntities(v){const d=document.createElement('textarea');d.innerHTML=String(v||'');return d.value;}
function normalizeNoteHtml(v){let raw=String(v||'').trim();if(!raw)return '';raw=raw.replace(/&nbsp;/g,' ');const decoded=decodeHtmlEntities(raw);const hasHtml=/<\/?(p|div|br|ul|ol|li|h1|h2|h3|h4|blockquote|strong|b|em|i|u|span|a)\b/i.test(decoded);if(hasHtml)return sanitizeNoteHtml(decoded);return decoded.split(/\n{2,}/).map(block=>'<p>'+esc(block).replace(/\n/g,'<br>')+'</p>').join('');}
function notePlainText(v){const d=document.createElement('div');d.innerHTML=normalizeNoteHtml(v);return (d.textContent||d.innerText||'').replace(/\u00a0/g,' ').replace(/\s+/g,' ').trim();}
function modalTemplate(){return `<div class="ae-modal hidden" id="newItemModal"><div class="ae-modal-backdrop" data-close="1"></div><div class="ae-modal-card"><div class="ae-modal-head"><div><h3>Novo item</h3><p>Cadastre uma reunião, tarefa ou acompanhamento para entrar na linha do dia.</p></div><button class="btn ghost" id="closeModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="form-grid"><label><span>Título</span><input id="miTitulo" placeholder="Ex.: Alinhamento com fornecedores"></label><label><span>Projeto</span><input id="miProjeto" placeholder="Ex.: Portal Capex"></label><label><span>Tipo</span><select id="miTipo"><option value="Reunião">Reunião</option><option value="Tarefa">Tarefa</option><option value="Acompanhamento">Acompanhamento</option></select></label><label><span>Status</span><select id="miStatus"><option>Em andamento</option><option>Confirmada</option><option>Pendente</option><option>Atrasada</option><option>Concluído</option><option>Arquivada</option></select></label><label><span>Data</span><input id="miData" type="date" value="${today()}"></label><label><span>Hora</span><input id="miHora" type="time" value="09:00"></label><label class="full"><span>Responsáveis / participantes</span><textarea id="miResp" rows="3" placeholder="Separe com ponto e vírgula. Ex.: Maria Souza; João Lima"></textarea></label><label class="full"><span>Bloco de notas inicial</span><textarea id="miDesc" rows="7" placeholder="Registre pauta, contexto, detalhes ou observações da tarefa/reunião."></textarea></label></div></div><div class="ae-modal-foot"><button class="btn" id="cancelModalBtn">Cancelar</button><button class="btn primary" id="saveModalBtn">Salvar item</button></div></div></div>`}
function archiveDrawerTemplate(){return `<div class="archive-drawer hidden" id="archiveDrawer"><div class="archive-shade" data-close-archive="1"></div><aside class="archive-panel"><div class="archive-head"><div><h2>Arquivo de cards</h2><p>Consulte cards arquivados sem misturar com a linha do dia.</p></div><button class="settings-close" id="closeArchiveBtn">×</button></div><div class="archive-filters"><input class="ae-search" id="archiveSearch" placeholder="Buscar por título, projeto, responsável ou assunto..."><div class="archive-filter-grid"><input class="ae-search" id="archiveProjeto" placeholder="Projeto"><select class="ae-search" id="archiveTipo"><option value="">Todos os tipos</option><option value="Reunião">Reunião</option><option value="Tarefa">Tarefa</option><option value="Acompanhamento">Acompanhamento</option></select><select class="ae-search" id="archivePeriodo"><option value="">Todo o histórico</option><option value="7">Últimos 7 dias</option><option value="30">Últimos 30 dias</option><option value="mes">Mês atual</option></select></div></div><div class="archive-summary" id="archiveSummary">Carregando arquivo...</div><div class="archive-list" id="archiveList"></div></aside></div>`}
function outlookModalTemplate(){return `<div class="ae-modal hidden" id="outlookModal"><div class="ae-modal-backdrop" data-close="1"></div><div class="ae-modal-card outlook-modal-card"><div class="ae-modal-head"><div><h3>Sincronização Outlook local</h3><p>Sem Microsoft Graph: o Outlook Desktop é lido por um sincronizador local no Windows e enviado ao Render sem duplicar reuniões.</p></div><button class="btn ghost" id="closeOutlookModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="outlook-status-box" id="outlookStatusBox">Carregando status da sincronização local...</div><div class="production-note"><strong>Como sincronizar:</strong> no computador com Outlook instalado, execute <code>outlook_local_sync\sincronizar_agora.bat</code>. Depois clique em Atualizar nesta tela.</div></div><div class="ae-modal-foot"><button class="btn" id="syncOutlookBtn">Ver instruções</button><button class="btn primary" id="refreshOutlookStatusBtn">Atualizar status</button></div></div></div>`}
function calendarModalTemplate(){return `<div class="ae-modal hidden" id="calendarDayModal"><div class="ae-modal-backdrop" data-close-calendar="1"></div><div class="ae-modal-card calendar-modal-card"><div class="ae-modal-head"><div><h3>Calendário executivo</h3><p>Selecione um dia para consultar reuniões e tarefas consolidadas.</p></div><button class="btn ghost" id="closeCalendarModalBtn">Fechar</button></div><div class="ae-modal-body calendar-modal-body"><div class="calendar-toolbar"><button class="btn ghost small" id="calendarPrevBtn">‹ Mês anterior</button><div><strong id="calendarMonthTitle">Mês</strong><span id="calendarSelectedTitle">Dia selecionado</span></div><button class="btn ghost small" id="calendarNextBtn">Próximo mês ›</button></div><div class="calendar-modal-grid"><section class="calendar-board"><div class="calendar-weekdays"><span>Dom</span><span>Seg</span><span>Ter</span><span>Qua</span><span>Qui</span><span>Sex</span><span>Sáb</span></div><div class="calendar-days" id="calendarDaysGrid"></div></section><aside class="calendar-day-panel"><div class="calendar-day-head"><span id="calendarDayBadge">Hoje</span><strong id="calendarDayCount">0 itens</strong></div><div class="calendar-day-list" id="calendarDayList"></div></aside></div></div><div class="ae-modal-foot"><button class="btn" id="calendarTodayBtn">Ir para hoje</button><button class="btn primary" id="calendarApplyBtn">Aplicar dia na agenda</button></div></div></div>`}
function quickLinksTemplate(){return `<section class="quick-links-panel"><div class="quick-title"><span>🔗</span><div><h2>Acessos rápidos</h2><p>Ferramentas corporativas em um clique.</p></div></div><div class="quick-grid"><a class="quick-card sharepoint" href="https://gtfoodscombr-my.sharepoint.com/" target="_blank" rel="noopener"><span class="quick-icon">S</span><strong>SharePoint</strong><small>Documentos e arquivos corporativos</small><em>↗</em></a><a class="quick-card readai" href="https://app.read.ai/analytics/reports?redirectTo=%2Fanalytics%2Freports&action=signin&method=microsoft_graph&cb=1781264704" target="_blank" rel="noopener"><span class="quick-icon">read</span><strong>Read.ai</strong><small>Relatórios e analytics de reuniões</small><em>↗</em></a><a class="quick-card desk" href="https://gtf.desk.ms/?LoginTicket" target="_blank" rel="noopener"><span class="quick-icon">☎</span><strong>Desk</strong><small>Chamados e tickets de suporte</small><em>↗</em></a><a class="quick-card devops" href="https://dev.azure.com/visum-digital/GTFoods%20-%20Fase%202/_boards/board/t/GTFoods%20-%20Fase%202%20Team/Stories?System.WorkItemType=Bug" target="_blank" rel="noopener"><span class="quick-icon">▱</span><strong>Azure DevOps</strong><small>Bugs e pendências do projeto</small><em>↗</em></a></div></section>`}
function reminderDrawerTemplate(){return `<aside class="reminder-drawer hidden" id="reminderDrawer"><div class="reminder-shade" data-close-reminder="1"></div><section class="reminder-panel"><div class="reminder-head"><div><h2>🔔 Lembretes</h2><p>Cards marcados para cobrança e acompanhamento.</p></div><button class="settings-close" id="closeReminderDrawerBtn">×</button></div><div class="reminder-tools"><input id="reminderSearch" class="ae-search" placeholder="Buscar por card, projeto ou observação..."><div class="reminder-tabs"><button class="reminder-tab active" data-reminder-tab="ativos">Ativos</button><button class="reminder-tab" data-reminder-tab="concluidos">Concluídos</button></div></div><div class="reminder-list" id="reminderList"><div class="empty">Carregando lembretes...</div></div></section></aside>`}
function reminderModalTemplate(){return `<div class="ae-modal hidden" id="reminderModal"><div class="ae-modal-backdrop" data-close-reminder-modal="1"></div><div class="ae-modal-card reminder-modal-card"><div class="ae-modal-head"><div><h3>Definir lembrete</h3><p id="reminderModalSubtitle">Escolha quando este card deve voltar para sua atenção.</p></div><button class="btn ghost" id="closeReminderModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="reminder-quick-grid"><button type="button" data-reminder-quick="today">Hoje mais tarde</button><button type="button" data-reminder-quick="tomorrow">Amanhã</button><button type="button" data-reminder-quick="2days">Em 2 dias</button><button type="button" data-reminder-quick="nextweek">Próxima semana</button></div><div class="form-grid"><label><span>Data do lembrete</span><input id="reminderDate" type="date"></label><label><span>Hora</span><input id="reminderTime" type="time" value="09:00"></label><label class="full"><span>Observação do lembrete</span><textarea id="reminderText" rows="5" placeholder="Ex.: Cobrar retorno da aprovação da GMUD."></textarea></label></div></div><div class="ae-modal-foot"><button class="btn danger" id="removeReminderBtn">Remover lembrete</button><button class="btn" id="completeReminderBtn">Concluir lembrete</button><button class="btn primary" id="saveReminderBtn">Salvar lembrete</button></div></div></div>`}
function agendaShell(){return `<div class="ae-app">${nav('agenda')}<main class="ae-main"><header class="ae-header"><div class="ae-title"><h1>Agenda Executiva</h1><p>Reuniões e tarefas em um fluxo único para planejar, registrar, acompanhar e tomar melhores decisões.</p></div><div class="ae-actions"><button class="btn primary" id="newBtn">+ Novo item</button><button class="btn reminder-top-btn" id="openRemindersBtn">🔔 Lembretes <span id="reminderCount" class="reminder-count">0</span></button><button class="btn" id="saveBtn">▣ Salvar</button><button class="btn warning" id="archiveSelectedBtn">▤ Arquivar</button><button class="btn danger" id="deleteSelectedBtn">⌫ Excluir</button><button class="btn" id="refreshBtn">⟳ Atualizar</button><button class="btn" id="outlookStatusBtn">Outlook</button></div></header><section class="grid-kpis" id="kpis"></section><section class="agenda-workspace"><div class="panel agenda-list-panel"><div class="panel-head"><h2>Linha do dia</h2><div class="panel-head-actions"><button class="btn ghost" id="openArchiveBtn">Arquivo</button><button class="btn ghost" id="clearFiltersBtn">Limpar filtros</button></div></div><div class="panel-body"><div class="filters simple-line-filters"><button class="filter-btn" data-filter="reunioes">Reuniões</button><button class="filter-btn" data-filter="tarefas">Tarefas</button></div><div class="advanced-search"><label><span>Projeto</span><input id="searchProjeto" placeholder="Projeto"></label><label><span>Nome</span><input id="searchNome" placeholder="Nome ou participante"></label><label><span>Data</span><input id="searchData" type="date"></label><label><span>Assunto</span><input id="searchAssunto" placeholder="Assunto ou palavra-chave"></label></div><input class="ae-search full-search" id="search" placeholder="Buscar por dia, projeto, nome, data ou assunto..."><div class="timeline" id="timeline"></div></div></div><div class="agenda-center"><section class="panel item-summary-panel"><div class="panel-head"><h2 id="selTitle">Selecione um item</h2><div class="item-head-actions"><span id="selMeta" class="badge">Reunião</span><button class="btn ghost small" id="reminderInlineBtn">🔔 Lembrete</button><button class="btn ghost small" id="completeInlineBtn">Concluir</button><button class="btn ghost small" id="archiveInlineBtn">Arquivar</button><button class="btn danger small" id="deleteInlineBtn">Excluir</button></div></div><div class="panel-body"><div class="item-info-grid"><label><span>Título</span><input id="editTitulo" class="ae-input" placeholder="Título do item"></label><label><span>Projeto</span><input id="editProjeto" class="ae-input" placeholder="Projeto vinculado"></label><label><span>Tipo</span><select id="editTipo" class="ae-input"><option value="Reunião">Reunião</option><option value="Tarefa">Tarefa</option><option value="Acompanhamento">Acompanhamento</option></select></label><label><span>Status</span><select id="editStatus" class="ae-input"><option>Em andamento</option><option>Confirmada</option><option>Pendente</option><option>Atrasada</option><option>Concluído</option><option>Arquivada</option></select></label><label><span>Data</span><input id="editData" type="date" class="ae-input"></label><label><span>Hora</span><input id="editHora" type="time" class="ae-input"></label></div><div class="responsible-priority"><h4>Responsáveis / participantes</h4><div class="participant-box" id="participantsBox"></div></div><div class="selected-reminder-box" id="selectedReminderBox"></div></div></section><section class="panel notebook-panel"><div class="panel-head"><h2>Bloco de notas</h2><div class="note-toolbar"><span id="notesSaveStatus" class="badge" style="margin-right:8px;opacity:.82">Salvo</span><button type="button" class="note-save-btn" id="saveNotesBtn" title="Salvar notas">Salvar notas</button><button type="button" data-cmd="bold">B</button><button type="button" data-cmd="italic"><i>I</i></button><button type="button" data-cmd="underline"><u>U</u></button><button type="button" data-cmd="insertUnorderedList">• Lista</button><button type="button" data-cmd="insertOrderedList">1. Lista</button><button type="button" data-cmd="formatBlock" data-value="p">Texto</button><button type="button" data-cmd="formatBlock" data-value="h3">Título</button><button type="button" data-cmd="formatBlock" data-value="blockquote">Citação</button><button type="button" data-cmd="justifyLeft">Esq.</button><button type="button" data-cmd="justifyCenter">Centro</button><button type="button" data-cmd="justifyRight">Dir.</button><button type="button" data-cmd="removeFormat">Limpar</button></div></div><div class="panel-body"><div class="note-history-compose"><div class="note-compose-head"><strong>Nova anotação</strong><small>Será adicionada ao histórico com data e hora, sem apagar o conteúdo anterior.</small></div><div class="notebook-editor note-new-entry" id="noteNewEntry" contenteditable="true" spellcheck="true" lang="pt-BR" inputmode="text" autocapitalize="sentences" data-placeholder="Digite aqui a nova atualização..."></div><div class="note-compose-actions"><button type="button" class="btn primary small" id="addHistoryNoteBtn">Adicionar ao histórico</button></div></div><div class="note-history-title"><strong>Histórico de anotações</strong><small>Conteúdo acumulado do card</small></div><div class="notebook-editor" id="notesEditor" class="notebook-editor note-history-readonly" contenteditable="false" tabindex="0" lang="pt-BR" aria-label="Histórico de anotações somente leitura">Clique em um item para visualizar o histórico de anotações.</div></div></section></div></section>${modalTemplate()}${archiveDrawerTemplate()}${reminderDrawerTemplate()}${reminderModalTemplate()}${calendarModalTemplate()}${outlookModalTemplate()}${settingsTemplate()}</main></div>`}
async function loadAgenda(){
 const app=$('#app'); if(!app)return; app.innerHTML=loader()+agendaShell();
 const aeBootWatchdog=setTimeout(()=>{console.warn('AE boot watchdog: liberando tela apos timeout de inicializacao.');hideLoader();},2200);
 fastRelease();
 function dateKey(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate()).toISOString().slice(0,10)}
 const baseMonth=new Date(today()+'T00:00:00');
 const initialStart=dateKey(new Date(baseMonth.getFullYear(),baseMonth.getMonth(),1));
 const initialEnd=dateKey(new Date(baseMonth.getFullYear(),baseMonth.getMonth()+2,0));
 const a=cacheRead('ae-cache-agenda-month',{items:[]}); const p=cacheRead('ae-cache-pautas',{items:[]}); const o={reunioes:[],items:[]};
 const atividades=(a.items||a.atividades||a||[]).slice ? (a.items||a.atividades||a||[]) : [];
 const outlookReunioes=[];
 let items=[];
 function sortByTime(list=[]){return [...list].sort((a,b)=>{const ha=String(a.hora||a.hora_inicio||a.inicio||'99:99').slice(0,5); const hb=String(b.hora||b.hora_inicio||b.inicio||'99:99').slice(0,5); return ha.localeCompare(hb,'pt-BR',{numeric:true});});}
 function itemKey(i){return String(i.atividade_id||i.id||[i.titulo,i.projeto,i.data,i.hora,i.tipo].join('|')).trim()}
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
function realItemDateKey(i){const d=String(i?.data_original||i?.data||i?.reunião?.data||'').slice(0,10); return validDateKey(d)?d:''}
function isTaskLike(i){const t=String(i?.tipo||'').toLowerCase(); return /tarefa|pend|task/.test(t) || !/reuni|meeting|comit|alinhamento|acomp/.test(t)}
function isMeetingLike(i){const t=String(i?.tipo||'').toLowerCase(); const f=String(i?.fonte||i?.origem||'').toLowerCase(); return /reuni|meeting|comit|alinhamento|daily/.test(t) || /outlook|teams/.test(f) || !!i?.outlook_entry_id}
function prepareLineDayItems(list,day){const selected=String(day||today()).slice(0,10); return (list||[]).filter(Boolean).map(x=>Object.assign({},x)).filter(item=>{const realDay=realItemDateKey(item); return !!realDay&&realDay===selected;}).map(item=>{item.linha_dia_data=selected; if(!item.data)item.data=selected; return item;});}
 async function fetchItemsForDate(d){
  if(!d)return;
  const day=String(d).slice(0,10);
  const cacheKey='ae-cache-agenda-day-'+day;
  const cached=(cacheRead(cacheKey,{items:[]})||{}).items||[];
  const local=localManualCreatedCards().filter(x=>String(x.data||'').slice(0,10)===day||String(x.linha_dia_data||'').slice(0,10)===day);

  window.__aeLineDayFetches=window.__aeLineDayFetches||{};

  function showLineDayLoading(){
    try{
      const sd=String($('#searchData')?.value||calendarSelectedDate||today()).slice(0,10);
      if(sd===day && currentFilter==='all' && !cached.length){
        const tl=$('#timeline');
        if(tl)tl.innerHTML='<div class="empty">Carregando registros da Linha do Dia em segundo plano...</div>';
      }
    }catch(e){}
  }

  function applyLineDayList(list,writeCache=true,source=''){
    const prepared=prepareLineDayItems(list,day);
    const combined=dedupeAgendaItems([...local,...prepared]);
    if(!combined.length)return false;
    cleanupManualCreatedStorageAgainst(combined);
    const keep=items.filter(x=>!itemBelongsToLineDay(x,day));
    items=dedupeAgendaItems([...keep,...combined]);
    if(writeCache)cacheWrite(cacheKey,{items:combined,source,updated_at:new Date().toISOString()});
    try{console.info('[Linha do dia] aplicada',combined.length,'item(ns) para',day,source||'');}catch(e){}
    try{render();}catch(e){}
    return true;
  }

  async function fetchJsonNoStore(url,timeoutMs=8000){
    const ctrl=new AbortController();
    const timer=setTimeout(()=>ctrl.abort('timeout'),timeoutMs);
    try{
      const r=await fetch(url,{cache:'no-store',headers:{'Accept':'application/json'},signal:ctrl.signal});
      const txt=await r.text();
      if(!r.ok)throw new Error('HTTP '+r.status+' em '+url);
      try{return JSON.parse(txt||'{}');}
      catch(e){throw new Error('JSON inválido em '+url+': '+txt.slice(0,120));}
    }finally{clearTimeout(timer);}
  }

  async function tryRoute(url,timeoutMs){
    try{
      const payload=await fetchJsonNoStore(url,timeoutMs);
      const found=extractAgendaItems(payload);
      try{console.info('[Linha do dia] rota',url,'retornou',found.length,'item(ns)');}catch(e){}
      return found;
    }catch(e){
      try{console.warn('[Linha do dia] rota falhou:',url,e&&e.message?e.message:e);}catch(_e){}
      return [];
    }
  }

  if(cached.length)applyLineDayList(cached,false,'cache');
  else showLineDayLoading();

  // v3906.12: carregamento rapido. Rotas leves tentam primeiro e a rota pesada de resgate roda fora do caminho critico.
  const quickUrls=[
    `/api/agenda/dia?data=${encodeURIComponent(day)}&_=${Date.now()}`,
    `/atividades/buscar?data=${encodeURIComponent(day)}&limite=300&_=${Date.now()}`
  ];
  try{
    const quick=await Promise.allSettled(quickUrls.map(u=>tryRoute(u,6000)));
    const quickItems=[];
    quick.forEach(r=>{if(r.status==='fulfilled'&&Array.isArray(r.value))quickItems.push(...r.value);});
    if(quickItems.length)applyLineDayList(quickItems,true,'quick');
  }catch(e){try{console.warn('[Linha do dia] quick falhou',e)}catch(_e){}}

  const rescueKey='rescue:'+day;
  if(!window.__aeLineDayFetches[rescueKey]){
    window.__aeLineDayFetches[rescueKey]=(async()=>{
      const incluirTodosAbertos=(day===today())?'true':'false';
      const rescueUrl=`/api/agenda/linha-dia-resgate?data=${encodeURIComponent(day)}&incluir_todos_abertos=${incluirTodosAbertos}&_=${Date.now()}`;
      const rescueItems=await tryRoute(rescueUrl,30000);
      if(rescueItems.length)applyLineDayList(rescueItems,true,'resgate-background');
      else if(!cached.length){
        const current=items.filter(x=>itemBelongsToLineDay(x,day));
        if(!current.length){
          cacheWrite(cacheKey,{items:[],source:'empty',updated_at:new Date().toISOString()});
          try{render();}catch(e){}
        }
      }
    })().finally(()=>{delete window.__aeLineDayFetches[rescueKey];});
  }

  // A funcao retorna apos a fase rapida. O resgate continua em segundo plano e atualiza a tela quando terminar.
  return;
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
 mergeItems([...localManualCreatedCards(),...atividades,...(p.items||[]),...outlookReunioes.map(x=>({...x,tipo:x.tipo||'Reunião',origem:x.origem||'Outlook'}))]); retryManualCreatedCards().then(()=>fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today())).then(()=>render()).catch(()=>{});
 if(!items.length) items=[];
 function atividadePayload(it){return {data:it.data||today(),hora_inicio:it.hora||'',hora_fim:'',titulo:it.titulo||'Novo item',tipo:normalizeType(it.tipo),status:it.status||'Em andamento',prioridade:'Média',projeto:it.projeto||'',pessoas:it.responsaveis||'',outlook_emails:'',descricao:normalizeNoteHtml(it.descricao||''),objetivo:'',pauta:'',decisao_esperada:'',checklist:'',proximo_passo:'',teams_link:'',recorrente:false,frequencia_recorrencia:'',ocorrencias_recorrencia:1};}
 function agendaActionPayload(it){const selectedDate=String(it?.data||$('#searchData')?.value||calendarSelectedDate||today()).slice(0,10); return {id:String(it?.id||''),atividade_id:activityIdOf(it),outlook_entry_id:String(it?.outlook_entry_id||''),titulo:it?.titulo||'',projeto:it?.projeto||'',tipo:normalizeType(it?.tipo||'Reunião'),data:selectedDate,hora:it?.hora||it?.hora_inicio||'',status:it?.status||'',loose_key:itemLooseKey(it),motivo:'acao_usuario'};}
 async function persistItem(it){
 const payload=atividadePayload(it);
 const savePayload=Object.assign({},payload,{id:it.id,atividade_id:it.atividade_id,outlook_entry_id:it.outlook_entry_id||'',responsaveis:it.responsaveis||payload.pessoas||'',origem:it.origem||it.fonte||'Agenda Executiva'});
 const created=await api('/api/agenda/salvar-card',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(savePayload),throwOnError:true,timeoutMs:12000});
 if(!created||created.ok!==true||!created.id)throw new Error((created&&created.detail)||'Backend não confirmou o salvamento do card.');
 const saved=created.item?normalizeItem(created.item):null;
 it.atividade_id=String(created.id); it.id=String(created.id);
 if(saved){Object.assign(it,saved,{id:String(created.id),atividade_id:String(created.id)});}
 clearCardState(it); removeManualCreatedCard(it); return it;
}
 async function persistItemAgendaFields(it){if(!it)return it; return persistItem(it);}
 let currentFilter='all'; let overdueTypeFilter='tarefa'; let overdueItemsCache=[]; let selected=null; let calendarDate=new Date(savedAgendaDate()+'T00:00:00'); let calendarSelectedDate=savedAgendaDate();
 let reminders=[]; let selectedReminder=null; let reminderTab='ativos';
 const reminderCacheKey='ae-card-reminders-v2';
 function activityIdOf(it){return it?.atividade_id||(/^\d+$/.test(String(it?.id||''))?it.id:null)}
const CARD_STATE_KEY='ae-card-state-v1';
function readCardStates(){try{return JSON.parse(localStorage.getItem(CARD_STATE_KEY)||'{}')||{}}catch(e){return {}}}
function writeCardStates(map){try{localStorage.setItem(CARD_STATE_KEY,JSON.stringify(map||{}))}catch(e){}}
function normStatePart(v){return String(v||'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/\s+/g,' ');}
function normStateTime(v){const t=String(v||'').trim(); const m=t.match(/(\d{1,2}):(\d{2})/); return m?String(m[1]).padStart(2,'0')+':'+m[2]:'';}
function normDedupeProject(v){let p=normStatePart(v||''); if(!p||(/projeto/.test(p)&&/informado/.test(p)))return 'projeto nao informado'; return p;}
function normDedupeTitle(v){return normStatePart(v||'').replace(/\bjackeline\b/g,'').replace(/\s+/g,' ').trim();}
function isManualLikeItem(it){const origem=normStatePart(it?.origem||it?.fonte||''); const desc=normStatePart(it?.descricao||it?.pauta||it?.anotacoes||''); const oid=String(it?.outlook_entry_id||'').trim(); return !oid || /agenda executiva|manual|local/.test(origem) || /registro criado manualmente/.test(desc);}
function isOutlookLikeItem(it){const origem=normStatePart(it?.origem||it?.fonte||''); const tipo=normStatePart(it?.tipo||''); return !!String(it?.outlook_entry_id||'').trim() || /outlook|teams|microsoft/.test(origem) || /reuniao|meeting/.test(tipo);}
function itemOutlookVisualKey(it){const title=normDedupeTitle(it?.titulo||''); const date=String(it?.data||'').slice(0,10); if(title&&date&&isOutlookLikeItem(it))return ['visual-outlook',title,date].join('|'); return ''; }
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
function itemStateKeys(it){const keys=[]; const oid=String(it?.outlook_entry_id||'').trim(); if(oid)keys.push('outlook:'+oid); const id=activityIdOf(it); if(id)keys.push('id:'+String(id)); keys.push(itemLooseKey(it),itemLooseKeyNoProject(it),itemLooseKeyNoTime(it),itemLooseKeyTitleDate(it)); return Array.from(new Set(keys.filter(Boolean)));}
function itemStateKey(it){return itemStateKeys(it)[0]||itemLooseKey(it);}
function getCardState(it){const map=readCardStates(); for(const k of itemStateKeys(it)){if(map[k])return map[k];} return null;}
function snapshotCard(it,status){return {id:String(it?.id||''),atividade_id:it?.atividade_id||'',outlook_entry_id:it?.outlook_entry_id||'',titulo:it?.titulo||'Registro sem título',projeto:it?.projeto||'Projeto não informado',tipo:normalizeType(it?.tipo||'Reunião'),data:String(it?.data||today()).slice(0,10),hora:it?.hora||'',status:status||it?.status||'Arquivada',descricao:it?.descricao||'',responsaveis:it?.responsaveis||'',origem:it?.origem||it?.fonte||'Agenda',fonte:it?.fonte||it?.origem||'Agenda'}}
function saveCardState(it,action,status){if(!it)return; const map=readCardStates(); const primary=itemStateKey(it); const rec={key:primary,aliases:itemStateKeys(it),action,status:status||it.status||'',item:snapshotCard(it,status||it.status),updated_at:new Date().toISOString()}; rec.aliases.forEach(k=>map[k]=rec); writeCardStates(map);}
function clearCardState(it){if(!it)return; const map=readCardStates(); itemStateKeys(it).forEach(k=>delete map[k]); writeCardStates(map);}
function applyCardState(it){if(!it)return null; const st=getCardState(it); if(!st)return it; if(st.action==='deleted')return null; if(st.action==='archived'||st.action==='completed'){return Object.assign({},it,st.item||{},{status:'Arquivada',arquivada:true});} return it;}
function localArchivedSnapshots(){const seen=new Set(); return Object.values(readCardStates()).filter(st=>st&&/archived|completed/.test(String(st.action||''))).filter(st=>{const k=st.key||JSON.stringify(st.item||{}); if(seen.has(k))return false; seen.add(k); return true;}).map(st=>Object.assign({},st.item||{},{status:'Arquivada',arquivada:true}));}

const MANUAL_CREATED_KEY='ae-manual-created-cards-v2';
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
async function retryManualCreatedCards(){cleanupConfirmedManualCards(); const pending=readManualCreatedCards().filter(x=>!activityIdOf(x)||x.pending_sync===true); if(!pending.length)return; for(const card of pending){try{await persistItem(card); if(activityIdOf(card))removeManualCreatedCard(card);}catch(e){console.warn('AE pending manual card not synced yet',e);}} cleanupConfirmedManualCards();}
 function readLocalReminders(){try{return JSON.parse(localStorage.getItem(reminderCacheKey)||'[]')||[]}catch(e){return []}}
 function writeLocalReminders(list){try{localStorage.setItem(reminderCacheKey,JSON.stringify((list||[]).slice(0,500)))}catch(e){}}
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
 async function loadReminders(){const st=reminderTab==='concluidos'?'concluído':'ativos'; const r=await api('/api/lembretes?status='+encodeURIComponent(st),{items:[]}); const server=Array.isArray(r.items)?r.items:[]; reminders=mergeReminderLists(server,readLocalReminders()); updateReminderCount(); renderReminderDrawer(); if(selected)await renderSelectedReminder(selected);}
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
 function itemBelongsToLineDay(i,d){const day=String(d||'').slice(0,10); const real=realItemDateKey(i); if(!validDateKey(day))return false; return real===day;}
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

 function isArchivedItem(i){const raw=String(i?.status||i?.arquivada||'').toLowerCase();return /arquiv|conclu|cancel|finaliz|participei|participe/.test(raw)||['1','true','t','yes','sim'].includes(raw);}
 function itemDateKey(i){const d=String(i?.data||'').slice(0,10); return /^\d{4}-\d{2}-\d{2}$/.test(d)?d:'';}
 function isClosedStatus(v){return /concl|arquiv|cancel|finaliz|participei|participe/i.test(String(v||''));}
 function overdueReferenceDate(){const raw=String($('#searchData')?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10); return validDateKey(raw)?raw:today();}
 function isOverdueItem(i,refDate){const d=itemDateKey(i); const ref=validDateKey(refDate)?refDate:today(); if(!d||isArchivedItem(i)||isClosedStatus(i?.status))return false; return d<ref;}
 function effectiveStatus(i){const ref=currentFilter==='atrasadas'?overdueReferenceDate():today(); if(isOverdueItem(i,ref))return 'Atrasada'; return String(i?.status||'Em andamento');}
 function normalizeStatusForSave(status,data){const s=String(status||'').trim()||'Em andamento'; const d=String(data||'').slice(0,10); if(/^atrasad/i.test(s)&&(!/^\d{4}-\d{2}-\d{2}$/.test(d)||d>=today()))return 'Em andamento'; return s;}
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
  const exactDay=i=>itemBelongsToExactDay(i,activeDay);
  const lineOk=i=>!isArchivedItem(i)&&exactDay(i)&&(!/acomp/i.test(String(i.tipo||''))||isAcompToday(i,activeDay)||exactDay(i));
  if(currentFilter==='reunioes')return base.filter(i=>isMeetingLike(i)&&lineOk(i));
  if(currentFilter==='tarefas')return base.filter(i=>isTaskLike(i)&&lineOk(i));
  return base.filter(i=>lineOk(i)&&(isMeetingLike(i)||isTaskLike(i)||!/acomp/i.test(String(i.tipo||''))));
}

 function applySearch(list){const q=$('#search')?.value?.toLowerCase().trim()||''; const projeto=$('#searchProjeto')?.value?.toLowerCase().trim()||''; const nome=$('#searchNome')?.value?.toLowerCase().trim()||''; const data=$('#searchData')?.value||''; const assunto=$('#searchAssunto')?.value?.toLowerCase().trim()||''; return list.filter(i=>{const statusView=effectiveStatus(i); const all=`${i.titulo} ${i.projeto} ${i.tipo} ${statusView} ${notePlainText(i.descricao)} ${i.responsaveis} ${fmt(i.data)} ${i.data}`.toLowerCase(); if(q&&!all.includes(q))return false; if(projeto&&!String(i.projeto||'').toLowerCase().includes(projeto))return false; if(nome&&!`${i.titulo} ${i.responsaveis}`.toLowerCase().includes(nome))return false; if(data&&currentFilter==='atrasadas'&&realItemDateKey(i)>=data)return false; if(assunto&&!`${i.titulo} ${notePlainText(i.descricao)}`.toLowerCase().includes(assunto))return false; return true;});}
 function visible(){setTodayIfEmpty(); items=dedupeAgendaItems(items); return applyManualOrder(dedupeForDisplay(applySearch(baseFiltered(items))))}
 function resetFilters(){currentFilter='all'; overdueTypeFilter='tarefa'; overdueItemsCache=[]; $$('.filter-btn').forEach(x=>x.classList.remove('active')); ['search','searchProjeto','searchNome','searchAssunto'].forEach(id=>{const el=$('#'+id); if(el)el.value=''}); const sd=$('#searchData'); const d=today(); if(sd)sd.value=d; rememberAgendaDate(d); calendarSelectedDate=d; fetchItemsForDate(d).then(()=>render());}
 function ensureOverdueTypeControl(){
   const old=$('#overdueTypeWrap');
   if(old) old.remove();
 }
function render(list=visible()){
   list=dedupeForDisplay(list);
   ensureDragStyles();
   ensureOverdueTypeControl();
   const kpiDay=$('#searchData')?.value||today(); const kpiItems=itemsByDate(kpiDay); const kpiVisible=currentFilter==='atrasadas'?baseFiltered(items):baseFiltered(kpiItems);
   $('#kpis').innerHTML=[['Hoje',kpiVisible.length,currentFilter==='atrasadas'?'itens atrasados':'Itens consolidados','▦'],['Reuniões',kpiVisible.filter(i=>/reuni/i.test(i.tipo)).length,'na agenda','☷'],['Tarefas',kpiVisible.filter(i=>/tarefa/i.test(i.tipo)).length,'em aberto','☑'],['Pendências',kpiVisible.filter(i=>/pend/i.test(effectiveStatus(i))||isOverdueItem(i,kpiDay)).length,'precisam atenção','!'],['Arquivados',items.filter(isArchivedItem).length,'no arquivo','▤']].map((k,idx)=>`<div class="kpi ${idx===0?'today-kpi':''}" ${idx===0?'role="button" tabindex="0" title="Abrir calendário executivo"':''}><div class="icon">${k[3]}</div><div><span>${k[0]}</span><strong>${k[1]}</strong><small>${k[2]}</small></div></div>`).join('');
   const todayKpi=$('#kpis .today-kpi'); if(todayKpi){todayKpi.onclick=()=>openCalendarModal($('#searchData')?.value||today()); todayKpi.onkeydown=e=>{if(e.key==='Enter'||e.key===' '){e.preventDefault();openCalendarModal($('#searchData')?.value||today());}};}
   $$('.filter-btn').forEach(x=>x.classList.toggle('active',x.dataset.filter===currentFilter));
   if(!getManualOrder().length)list.sort(agendaDefaultSort);
   $('#timeline').innerHTML=list.map((it,idx)=>{const statusView=effectiveStatus(it); return `<div class="time-row" draggable="true" data-i="${idx}" data-key="${esc(itemKey(it))}" title="Arraste para reordenar"><div class="time">${it.hora?esc(it.hora):'<span class="no-time">Sem hora</span>'}</div><article class="item-card ${selected&&selected.id===it.id?'active':''}" draggable="true" data-i="${idx}" data-key="${esc(itemKey(it))}"><div class="item-top"><span class="badge ${badgeFor(it.tipo)}">${esc(it.tipo)}</span><span class="badge ${badgeFor(statusView)}">${esc(statusView)}</span></div><div class="item-title">${esc(it.titulo)}</div><div class="item-meta">Projeto: ${esc(it.projeto)}<br>${esc(notePlainText(it.descricao)||'Sem descrição.')}</div><div class="item-card-actions"><button type="button" class="mini-action" data-action="open">Abrir</button><button type="button" class="mini-action primary" data-action="complete">Concluir</button><button type="button" class="mini-action archive" data-action="archive">Arquivar</button><button type="button" class="mini-action delete" data-action="delete">Excluir</button></div></article></div>`}).join('')||'<div class="empty">Nenhum item encontrado.</div>';
   $$('#timeline .item-card').forEach(card=>{const it=list[Number(card.dataset.i)]; card.querySelector('[data-action="open"]').onclick=e=>{e.stopPropagation();select(it)}; card.querySelector('[data-action="complete"]').onclick=e=>{e.stopPropagation();completeItem(it)}; card.querySelector('[data-action="archive"]').onclick=e=>{e.stopPropagation();archiveItem(it)}; card.querySelector('[data-action="delete"]').onclick=e=>{e.stopPropagation();deleteItem(it)}; card.onclick=()=>select(it);});
   let draggedKey=null; const rows=$$('#timeline .time-row'); rows.forEach(row=>{row.ondragstart=e=>{if(e.target.closest('button')){e.preventDefault();return;} draggedKey=row.dataset.key; row.classList.add('dragging'); e.dataTransfer.effectAllowed='move'; e.dataTransfer.setData('text/plain',draggedKey||'');}; row.ondragend=()=>{row.classList.remove('dragging'); rows.forEach(x=>x.classList.remove('drag-over'));}; row.ondragover=e=>{e.preventDefault(); row.classList.add('drag-over');}; row.ondragleave=()=>row.classList.remove('drag-over'); row.ondrop=e=>{e.preventDefault(); row.classList.remove('drag-over'); const fromKey=draggedKey||e.dataTransfer.getData('text/plain'); const toKey=row.dataset.key; if(!fromKey||!toKey||fromKey===toKey)return; const ordered=visible().map(itemKey); const from=ordered.indexOf(fromKey), to=ordered.indexOf(toKey); if(from<0||to<0)return; const moved=ordered.splice(from,1)[0]; ordered.splice(to,0,moved); setManualOrder(ordered); render();};});
   if(selected&&!list.some(i=>String(i.id)===String(selected.id))) clearEditor();
   if(!list.length) clearEditor();
 }

 function ensureHistoryEditStyles(){if($('#noteHistoryEditStyles'))return; const st=document.createElement('style'); st.id='noteHistoryEditStyles'; st.textContent=`
  #notesEditor .note-history-entry{position:relative;padding:18px 18px 18px 18px;margin:0 0 14px;border-left:3px solid #33cfff;border-radius:14px;background:rgba(10,21,42,.48)}
  #notesEditor .note-history-entry .note-history-entry-body{padding-right:0}
  #notesEditor .note-history-actions{display:flex;justify-content:flex-end;gap:8px;align-items:center;margin-top:12px;padding-top:10px;border-top:1px solid rgba(120,154,255,.12)}
  #notesEditor .note-history-actions button{border:1px solid rgba(120,154,255,.34);background:rgba(15,31,55,.96);color:#dfe8ff;border-radius:10px;padding:8px 12px;font-weight:800;cursor:pointer;font-size:12px;line-height:1;box-shadow:0 8px 18px rgba(0,0,0,.18)}
  #notesEditor .note-history-actions button:hover{border-color:rgba(66,182,245,.85);transform:translateY(-1px)}
  #notesEditor .note-history-actions .edit-history-entry{background:linear-gradient(90deg,rgba(45,99,234,.95) 0%,rgba(66,182,245,.95) 100%);border-color:transparent;color:#fff}
  #notesEditor .note-history-actions .save-history-entry{background:linear-gradient(90deg,#2d63ea 0%,#42b6f5 100%);border-color:transparent;color:#fff}
  #notesEditor .note-history-actions .cancel-history-entry{background:rgba(70,26,38,.92);border-color:rgba(255,112,140,.35);color:#ffd9e2}
  #notesEditor .note-history-entry-body[contenteditable="true"]{outline:2px solid rgba(34,230,224,.75);border-radius:12px;padding:10px;background:rgba(34,230,224,.06);min-height:44px}
  #notesEditor .note-history-entry-body[contenteditable="true"]:focus{outline:2px solid rgba(66,182,245,.95)}
 `; document.head.appendChild(st);}
 function historyHtmlFromDom(){const box=$('#notesEditor'); if(!box)return ''; const clone=box.cloneNode(true); clone.querySelectorAll('.note-history-actions').forEach(n=>n.remove()); clone.querySelectorAll('[contenteditable]').forEach(n=>n.removeAttribute('contenteditable')); clone.querySelectorAll('[data-edit-ready]').forEach(n=>n.removeAttribute('data-edit-ready')); return clone.innerHTML;}
 function normalizeHistoryEntryStructure(){const box=$('#notesEditor'); if(!box)return; const raw=box.innerHTML.trim(); if(!raw)return; let entries=Array.from(box.querySelectorAll('section.note-history-entry'));
   if(!entries.length){
     const nodes=Array.from(box.childNodes).filter(n=>!(n.nodeType===3&&!String(n.textContent||'').trim()));
     if(nodes.length){const section=document.createElement('section'); section.className='note-history-entry'; const body=document.createElement('div'); body.className='note-history-entry-body'; nodes.forEach(n=>body.appendChild(n)); section.appendChild(body); box.innerHTML=''; box.appendChild(section);}
   } else {
     const leftovers=Array.from(box.childNodes).filter(n=>!(n.nodeType===3&&!String(n.textContent||'').trim()) && !(n.nodeType===1 && n.matches('section.note-history-entry')));
     if(leftovers.length){const section=document.createElement('section'); section.className='note-history-entry'; const body=document.createElement('div'); body.className='note-history-entry-body'; leftovers.forEach(n=>body.appendChild(n)); section.appendChild(body); box.appendChild(section);}
   }
 }
 function enhanceHistoryEntries(){ensureHistoryEditStyles(); const box=$('#notesEditor'); if(!box)return; normalizeHistoryEntryStructure(); box.querySelectorAll('section.note-history-entry').forEach((entry)=>{if(entry.dataset.editReady==='1')return; entry.dataset.editReady='1'; let body=entry.querySelector(':scope > .note-history-entry-body'); if(!body){const children=Array.from(entry.children).filter(el=>!el.classList.contains('note-history-actions')); const bodyWrap=document.createElement('div'); bodyWrap.className='note-history-entry-body'; children.forEach(el=>bodyWrap.appendChild(el)); entry.insertBefore(bodyWrap, entry.firstChild); body=bodyWrap;} else {body.classList.add('note-history-entry-body');}
    let actions=entry.querySelector(':scope > .note-history-actions'); if(!actions){actions=document.createElement('div'); actions.className='note-history-actions'; actions.innerHTML='<button type="button" class="edit-history-entry">Editar</button><button type="button" class="save-history-entry" hidden>Salvar alteração</button><button type="button" class="cancel-history-entry" hidden>Cancelar</button>'; entry.appendChild(actions);} 
    const edit=actions.querySelector('.edit-history-entry'), save=actions.querySelector('.save-history-entry'), cancel=actions.querySelector('.cancel-history-entry'); let original='';
    edit.onclick=()=>{original=body.innerHTML; body.setAttribute('contenteditable','true'); body.contentEditable='true'; body.setAttribute('spellcheck','true'); body.setAttribute('lang','pt-BR'); body.setAttribute('inputmode','text'); body.setAttribute('tabindex','0'); body.addEventListener('input',()=>{const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Edição pendente'; ns.style.color='#f7c948';}}, {once:false}); edit.hidden=true; save.hidden=false; cancel.hidden=false; setTimeout(()=>{body.focus(); const range=document.createRange(); range.selectNodeContents(body); range.collapse(false); const sel=window.getSelection(); if(sel){sel.removeAllRanges(); sel.addRange(range);}},0); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Editando histórico'; ns.style.color='#f7c948';}};
    cancel.onclick=()=>{body.innerHTML=original; body.setAttribute('contenteditable','false'); body.contentEditable='false'; edit.hidden=false; save.hidden=true; cancel.hidden=true; const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Edição cancelada'; ns.style.color='';}};
    save.onclick=async()=>{if(!selected)return; body.setAttribute('contenteditable','false'); body.contentEditable='false'; edit.hidden=false; save.hidden=true; cancel.hidden=true; selected.descricao=sortNoteHistoryHtml(historyHtmlFromDom()); await persistItemAgendaFields(selected); box.innerHTML=sortNoteHistoryHtml(selected.descricao); enhanceHistoryEntries(); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Histórico editado'; ns.style.color='#33e68c';} render();};
  });}

 function fillEditable(it){$('#editTitulo').value=it.titulo||''; $('#editProjeto').value=it.projeto||''; $('#editTipo').value=normalizeType(it.tipo); $('#editStatus').value=effectiveStatus(it); $('#editData').value=String(it.data||today()).slice(0,10); $('#editHora').value=it.hora||''; const ne=$('#noteNewEntry'); if(ne)ne.innerHTML=''; $('#notesEditor').innerHTML=sortNoteHistoryHtml(it.descricao); enhanceHistoryEntries(); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Salvo'; ns.style.color='';}}
 function noteStamp(){return new Date().toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'});}
 function buildHistoryEntry(html){return `<section class="note-history-entry"><header><strong>${esc(noteStamp())} — Jackeline</strong></header><div>${sanitizeNoteHtml(html)}</div></section>`;}
function noteHistoryTs(section){const raw=(section.querySelector('header strong')?.textContent||'').trim(); const m=raw.match(/(\d{2})\/(\d{2})\/(\d{4}),?\s+(\d{2}):(\d{2})/); if(!m)return 0; const [,dd,mm,yyyy,hh,mi]=m; return new Date(Number(yyyy),Number(mm)-1,Number(dd),Number(hh),Number(mi)).getTime()||0;}
function sortNoteHistoryHtml(html){const normalized=normalizeNoteHtml(html); if(!normalized)return ''; const t=document.createElement('template'); t.innerHTML=normalized; const entries=Array.from(t.content.querySelectorAll('section.note-history-entry')); if(!entries.length)return normalized; entries.forEach(e=>e.remove()); entries.sort((a,b)=>noteHistoryTs(b)-noteHistoryTs(a)); const wrap=document.createElement('div'); entries.forEach(e=>wrap.appendChild(e)); const legacy=document.createElement('div'); legacy.appendChild(t.content.cloneNode(true)); const legacyHtml=legacy.innerHTML.trim(); return wrap.innerHTML+(legacyHtml?legacyHtml:'');}
 function bindEditable(){
 const saveSelectedFields=async(reason='Alterações salvas')=>{if(!selected)return; selected.titulo=$('#editTitulo').value; selected.projeto=$('#editProjeto').value; selected.tipo=$('#editTipo').value; selected.data=$('#editData').value||selected.data; selected.status=normalizeStatusForSave($('#editStatus').value,selected.data); selected.hora=$('#editHora').value; rememberAgendaDate(selected.data); await persistItemAgendaFields(selected); await fetchItemsForDate(selected.data); const ns=$('#notesSaveStatus'); if(ns){ns.textContent=reason; ns.style.color='#33e68c';} render(); select(selected);};
 const updateSelectedLocal=()=>{if(!selected)return; selected.titulo=$('#editTitulo').value; selected.projeto=$('#editProjeto').value; selected.tipo=$('#editTipo').value; selected.data=$('#editData').value||selected.data; selected.status=normalizeStatusForSave($('#editStatus').value,selected.data); selected.hora=$('#editHora').value; updateHeader(selected); render();};
 let autosaveTimer=null;
 ['editTitulo','editProjeto','editTipo','editStatus','editHora'].forEach(id=>{$('#'+id).oninput=()=>{updateSelectedLocal(); clearTimeout(autosaveTimer); autosaveTimer=setTimeout(()=>saveSelectedFields(),650);}; $('#'+id).onchange=()=>saveSelectedFields();});
 const ed=$('#editData'); if(ed){ed.oninput=()=>{if(!selected)return; selected.data=ed.value||selected.data; rememberAgendaDate(selected.data); updateHeader(selected); render(); clearTimeout(autosaveTimer); autosaveTimer=setTimeout(()=>saveSelectedFields('Data salva'),350);}; ed.onchange=()=>saveSelectedFields('Data salva');}
 const history=$('#notesEditor'); if(history){
   history.setAttribute('contenteditable','false');
   history.oninput=null;
   history.onpaste=null;
   history.onbeforeinput=null;
   history.ondrop=null;
 }
 $('#noteNewEntry')?.addEventListener('input',()=>{const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Nova anotação pendente'; ns.style.color='#f7c948';}});
 const add=$('#addHistoryNoteBtn'); if(add){add.onclick=async()=>{if(!selected)return; const ne=$('#noteNewEntry'); const raw=ne?.innerHTML||''; if(!notePlainText(raw)){alert('Digite a nova anotação antes de adicionar ao histórico.');return;} const current=sortNoteHistoryHtml(selected.descricao||$('#notesEditor').innerHTML||''); selected.descricao=sortNoteHistoryHtml(buildHistoryEntry(raw)+current); await persistItemAgendaFields(selected); $('#notesEditor').innerHTML=sortNoteHistoryHtml(selected.descricao); enhanceHistoryEntries(); if(ne)ne.innerHTML=''; const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Histórico atualizado'; ns.style.color='#33e68c';} render();};}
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
   it.status='Arquivada';
   it.arquivada=true;
   saveCardState(it,action, action==='completed'?'Arquivada':'Arquivada');
   removeFromActiveLine(it);
 }

 function updateHeader(it){
   if(!it)return;
   const title=$('#selTitle');
   if(title)title.textContent=it.titulo||'Item selecionado';
   const meta=$('#selMeta');
   if(meta){
     const status=effectiveStatus(it);
     meta.textContent=status||it.tipo||'—';
     meta.className='badge '+badgeFor(status||it.tipo);
   }
   const box=$('#participantsBox');
   if(box){
     const participants=parseParticipants(it.responsaveis);
     box.innerHTML=participants.length?participants.map(p=>`<span class="pill-person">${esc(p)}</span>`).join(''):'<span class="muted">Nenhum participante informado.</span>';
   }
 }

 function clearEditor(){selected=null; $('#selTitle').textContent='Nenhum item selecionado'; $('#selMeta').textContent='—'; ['editTitulo','editProjeto','editData','editHora'].forEach(id=>{$('#'+id).value=''}); $('#editTipo').value='Reunião'; $('#editStatus').value='Em andamento'; $('#participantsBox').innerHTML='<span class="muted">Nenhum participante informado.</span>'; $('#notesEditor').innerHTML=''; const ne=$('#noteNewEntry'); if(ne)ne.innerHTML=''; const rb=$('#selectedReminderBox'); if(rb)rb.innerHTML='<div class="selected-reminder-empty">Nenhum card selecionado.</div>'; const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Salvo'; ns.style.color='';} if($('#futureBox')) $('#futureBox').innerHTML='<div class="empty">Sem próximos compromissos.</div>';}
 function select(it){selected=it; fillEditable(it); updateHeader(it); renderSelectedReminder(it); $$('#timeline .item-card').forEach(x=>x.classList.toggle('active',x.querySelector('.item-title')?.textContent===it.titulo));}
 async function saveCurrent(){
  if(!selected)return;
  const activeDay=String($('#searchData')?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10);
  const beforeId=String(selected.id||selected.atividade_id||activityIdOf(selected)||'');
  await persistItem(selected);
  const newDay=String(selected.data||activeDay).slice(0,10);
  if(newDay&&activeDay&&newDay!==activeDay&&currentFilter!=='atrasadas'){
    const movedIds=new Set([beforeId,String(selected.id||''),String(selected.atividade_id||''),String(activityIdOf(selected)||'')].filter(Boolean));
    items=items.filter(x=>!movedIds.has(String(x.id||''))&&!movedIds.has(String(x.atividade_id||''))&&!movedIds.has(String(activityIdOf(x)||'')));
    const sd=$('#searchData'); if(sd)sd.value=activeDay;
    calendarSelectedDate=activeDay;
    rememberAgendaDate(activeDay);
    clearEditor();
    const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Card salvo e movido para '+fmt(newDay); ns.style.color='#33e68c';}
    render();
    return;
  }
  await fetchItemsForDate(activeDay);
  render();
  select(selected);
}
 async function completeItem(it=selected){if(!it)return; logCompletedItem(it); const payload=agendaActionPayload(it); archiveInMemoryAndHide(it,'completed'); render(); renderArchiveDrawer(); try{await api('/api/agenda/arquivar-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});}catch(e){console.warn('Falha ao persistir conclusão/arquivamento',e); alert('Não foi possível confirmar a ação no backend. A tela será recarregada para refletir o estado real do banco.'); fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).then(()=>render()).catch(()=>{});}}
async function archiveItem(it=selected){if(!it)return; const payload=agendaActionPayload(it); archiveInMemoryAndHide(it,'archived'); render(); renderArchiveDrawer(); try{await api('/api/agenda/arquivar-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});}catch(e){console.warn('Falha ao persistir arquivamento',e); alert('Não foi possível confirmar a ação no backend. A tela será recarregada para refletir o estado real do banco.'); fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).then(()=>render()).catch(()=>{});}}
 async function setItemStatus(it,status){if(!it)return; it.status=status; if(/^arquiv|concl/i.test(String(status||'')))saveCardState(it,'archived','Arquivada'); else clearCardState(it); if(selected&&selected.id===it.id)$('#editStatus').value=status; if(/^arquiv|concl/i.test(String(status||''))){await api('/api/agenda/arquivar-item',{},{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(agendaActionPayload(it))});}else if(it.atividade_id||/^\d+$/.test(String(it.id||''))){await api('/atividades/'+encodeURIComponent(it.atividade_id||it.id)+'/status',{},{method:'PATCH',headers:{'Content-Type':'application/json'},body:JSON.stringify({status})});} render(); renderArchiveDrawer();}
 async function restoreItem(it){clearCardState(it); await setItemStatus(it,'Em andamento'); select(it);}
 async function openArchiveDrawer(){ $('#archiveDrawer')?.classList.remove('hidden'); await fetchArchivedItems(); renderArchiveDrawer(); }
 function closeArchiveDrawer(){ $('#archiveDrawer')?.classList.add('hidden'); }
 function archivePeriodOk(it,period){if(!period)return true; const d=String(it.data||'').slice(0,10); if(!/^\d{4}-\d{2}-\d{2}$/.test(d))return true; const dt=new Date(d+'T00:00:00'); const now=new Date(today()+'T00:00:00'); if(period==='mes')return d.slice(0,7)===today().slice(0,7); const days=Number(period); if(!days)return true; const start=new Date(now); start.setDate(start.getDate()-days+1); return dt>=start&&dt<=now;}
 function getArchivedFiltered(){const q=$('#archiveSearch')?.value?.toLowerCase().trim()||''; const projeto=$('#archiveProjeto')?.value?.toLowerCase().trim()||''; const tipo=$('#archiveTipo')?.value?.toLowerCase().trim()||''; const periodo=$('#archivePeriodo')?.value||''; return items.filter(isArchivedItem).filter(i=>{const hay=`${i.titulo} ${i.projeto} ${i.tipo} ${i.status} ${notePlainText(i.descricao)} ${i.responsaveis} ${fmt(i.data)} ${i.data}`.toLowerCase(); if(q&&!hay.includes(q))return false; if(projeto&&!String(i.projeto||'').toLowerCase().includes(projeto))return false; if(tipo&&!String(i.tipo||'').toLowerCase().includes(tipo))return false; if(!archivePeriodOk(i,periodo))return false; return true;});}
 function renderArchiveDrawer(){const list=getArchivedFiltered(); const sum=$('#archiveSummary'); const box=$('#archiveList'); if(sum)sum.textContent=`${list.length} card(s) arquivado(s) encontrado(s)`; if(!box)return; box.innerHTML=list.map((it,idx)=>`<article class="archive-card" data-archive-i="${idx}"><div class="archive-card-top"><span class="badge ${badgeFor(it.tipo)}">${esc(it.tipo)}</span><span class="badge orange">Arquivada</span></div><strong>${esc(it.titulo)}</strong><small>${esc(fmt(it.data))} • ${esc(it.projeto||'Projeto não informado')}</small><p>${esc(notePlainText(it.descricao)||'Sem descrição.')}</p><div class="archive-card-actions"><button class="mini-action" data-archive-action="open">Abrir</button><button class="mini-action archive" data-archive-action="restore">Restaurar</button><button class="mini-action primary" data-archive-action="progress">Dar andamento</button><button class="mini-action delete" data-archive-action="delete">Excluir</button></div></article>`).join('')||'<div class="empty">Nenhum card arquivado encontrado para essa busca.</div>'; $$('#archiveList [data-archive-action]').forEach(btn=>{btn.onclick=async e=>{e.stopPropagation(); const card=btn.closest('[data-archive-i]'); const it=list[Number(card.dataset.archiveI)]; const act=btn.dataset.archiveAction; if(act==='open'){select(it);} if(act==='restore'||act==='progress'){await restoreItem(it); closeArchiveDrawer();} if(act==='delete'){await deleteItem(it); renderArchiveDrawer();}}}); $$('#archiveList .archive-card').forEach(card=>card.onclick=()=>select(list[Number(card.dataset.archiveI)]));}
 async function deleteItem(it=selected){if(!it)return; if(!confirm('Excluir este card? Esta ação remove o item da tela.'))return; const payload=agendaActionPayload(it); saveCardState(it,'deleted','Excluída'); removeFromActiveLine(it); render(); renderArchiveDrawer(); try{await api('/api/agenda/excluir-item',null,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),throwOnError:true,timeoutMs:20000});}catch(e){console.warn('Falha ao persistir exclusão no backend',e); alert('Não foi possível confirmar a ação no backend. A tela será recarregada para refletir o estado real do banco.'); fetchItemsForDate($('#searchData')?.value||calendarSelectedDate||today()).then(()=>render()).catch(()=>{});}}
 function resetNewItemModal(){['miTitulo','miProjeto','miResp','miDesc'].forEach(id=>{const el=$('#'+id); if(el)el.value=''}); const d=$('#miData'); if(d)d.value=today(); const h=$('#miHora'); if(h){h.value='09:00'; h.disabled=false; h.closest('label')?.classList.remove('disabled-field');} const t=$('#miTipo'); if(t)t.value='Reunião'; const st=$('#miStatus'); if(st)st.value='Em andamento';}
 function syncModalHourState(){const t=$('#miTipo')?.value||'Reunião'; const h=$('#miHora'); if(!h)return; if(/tarefa|acomp/i.test(t)){h.value=''; h.disabled=/tarefa/i.test(t); h.placeholder='Sem hora'; h.closest('label')?.classList.toggle('disabled-field',/tarefa/i.test(t));}else{h.disabled=false; h.placeholder=''; h.closest('label')?.classList.remove('disabled-field'); if(!h.value)h.value='09:00';}}
 function openModal(){resetNewItemModal(); const sd=$('#searchData'); const d=$('#miData'); if(d&&sd?.value)d.value=sd.value; syncModalHourState(); $('#newItemModal')?.classList.remove('hidden'); }
 function closeModal(){ $('#newItemModal')?.classList.add('hidden'); }
 async function saveModal(){
 const tipo=$('#miTipo').value;
 const localId='local-'+Date.now();
 const item={id:localId,titulo:$('#miTitulo').value.trim()||'Novo item',projeto:$('#miProjeto').value.trim()||'Projeto não informado',tipo,status:$('#miStatus').value,data:$('#miData').value||today(),hora:/tarefa|acomp/i.test(tipo)?'':($('#miHora').value||''),responsaveis:$('#miResp').value.trim(),descricao:$('#miDesc').value.trim()||'Registro criado manualmente.',origem:'Agenda Executiva'};
 clearCardState(item);
 upsertManualCreatedCard(item);
 items=items.filter(x=>String(x.id)!==String(localId));
 items.push(item);
 if(String($('#searchData')?.value||calendarSelectedDate||item.data||today()).slice(0,10)===String(item.data||'').slice(0,10))manualOrderWithNewGroupItems(dedupeForDisplay(applySearch(baseFiltered(items))));
 resetNewItemModal(); closeModal(); render(); clearEditor();
 try{
  await persistItem(item);
  clearCardState(item);
  removeManualCreatedCard(Object.assign({},item,{id:localId,atividade_id:''}));
  removeManualCreatedCard(item);
  items=items.filter(x=>String(x.id)!==String(localId)&&String(x.id)!==String(item.id));
  items.push(item);
  if(String($('#searchData')?.value||calendarSelectedDate||item.data||today()).slice(0,10)===String(item.data||'').slice(0,10))manualOrderWithNewGroupItems(dedupeForDisplay(applySearch(baseFiltered(items))));
  const activeDate=String($('#searchData')?.value||calendarSelectedDate||item.data||today()).slice(0,10);
  if(activeDate===String(item.data||'').slice(0,10)) await fetchItemsForDate(activeDate);
  render(); clearEditor();
  const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Card salvo no banco'; ns.style.color='#33e68c';}
 }catch(err){
  console.error('Falha ao salvar novo card no banco',err);
  upsertManualCreatedCard(Object.assign({},item,{id:localId,pending_sync:true}));
  render(); clearEditor();
  alert('O card não foi confirmado no banco. Mantive uma cópia local neste navegador, mas ele ainda pode não aparecer em outro dispositivo. Detalhe: '+(err?.message||'falha de comunicação com o backend'));
 }
}
 function openOutlookModal(){ $('#outlookModal')?.classList.remove('hidden'); loadOutlookStatus(); }
 function closeOutlookModal(){ $('#outlookModal')?.classList.add('hidden'); }
 async function loadOutlookStatus(){const box=$('#outlookStatusBox'); if(!box)return; box.textContent='Carregando status da sincronização local...'; const legacy=await api('/outlook/v2/status',{erro:''}).catch(()=>null); const st=(legacy&&legacy.state)||{}; let html='<div><strong>Modo ativo:</strong> Sincronizador local Outlook Desktop</div>'; html+='<div><strong>Status:</strong> '+esc(st.last_status||'aguardando sincronização')+'</div>'; html+='<div><strong>Última mensagem:</strong> '+esc(st.last_message||'Execute outlook_local_sync\\sincronizar_agora.bat no Windows com Outlook instalado.')+'</div>'; if(st.last_started)html+='<div><strong>Início:</strong> '+esc(st.last_started)+'</div>'; if(st.last_finished)html+='<div><strong>Fim:</strong> '+esc(st.last_finished)+'</div>'; if(st.last_result)html+='<pre>'+esc(JSON.stringify(st.last_result,null,2))+'</pre>'; html+='<hr><div><strong>Passo rápido:</strong><br>1) Abra a pasta <code>outlook_local_sync</code> deste pacote.<br>2) Execute <code>instalar_dependencias.bat</code> uma vez.<br>3) Execute <code>testar_conexao.bat</code>.<br>4) Execute <code>sincronizar_agora.bat</code>.<br>5) Clique em <strong>Atualizar</strong> na Agenda.</div>'; box.innerHTML=html; }
async function connectMicrosoft(){openOutlookModal();}
async function runOutlookSync(){const box=$('#outlookStatusBox'); if(box)box.innerHTML='<div><strong>Sincronização local:</strong> execute <code>outlook_local_sync\\sincronizar_agora.bat</code> no Windows com Outlook Desktop instalado. Depois clique em Atualizar status ou Atualizar na Agenda.</div>'; await loadOutlookStatus(); }
['search','searchProjeto','searchNome','searchAssunto'].forEach(id=>{const el=$('#'+id); if(el){el.oninput=()=>render(); el.onchange=()=>render();}}); const searchDateEl=$('#searchData'); if(searchDateEl){searchDateEl.value=searchDateEl.value||savedAgendaDate(); rememberAgendaDate(searchDateEl.value); const onDateFilterChange=async()=>{if(searchDateEl.value){rememberAgendaDate(searchDateEl.value); calendarSelectedDate=searchDateEl.value; if(currentFilter==='atrasadas') await fetchOverdueItems(searchDateEl.value); else await fetchItemsForDate(searchDateEl.value)} render();}; searchDateEl.oninput=onDateFilterChange; searchDateEl.onchange=onDateFilterChange;} $('#clearFiltersBtn').onclick=resetFilters; $('#openArchiveBtn').onclick=openArchiveDrawer; $('#openRemindersBtn').onclick=openReminderDrawer; $('#closeReminderDrawerBtn').onclick=closeReminderDrawer; $('#reminderDrawer')?.addEventListener('click',e=>{if(e.target.dataset.closeReminder==='1')closeReminderDrawer()}); $('#reminderSearch')?.addEventListener('input',renderReminderDrawer); $$('.reminder-tab').forEach(b=>b.onclick=()=>{$$('.reminder-tab').forEach(x=>x.classList.remove('active')); b.classList.add('active'); reminderTab=b.dataset.reminderTab||'ativos'; loadReminders();}); $('#reminderInlineBtn').onclick=openReminderModal; $('#closeReminderModalBtn').onclick=closeReminderModal; $('#reminderModal')?.addEventListener('click',e=>{if(e.target.dataset.closeReminderModal==='1')closeReminderModal()}); $('#saveReminderBtn').onclick=saveReminder; $('#removeReminderBtn').onclick=()=>removeReminder(); $('#completeReminderBtn').onclick=()=>selectedReminder?completeReminder(selectedReminder.id):closeReminderModal(); $$('[data-reminder-quick]').forEach(b=>b.onclick=()=>{const q=quickReminderDate(b.dataset.reminderQuick); $('#reminderDate').value=q.d; $('#reminderTime').value=q.h;}); $('#closeArchiveBtn').onclick=closeArchiveDrawer; $('#archiveDrawer')?.addEventListener('click',e=>{if(e.target.dataset.closeArchive==='1')closeArchiveDrawer()}); ['archiveSearch','archiveProjeto','archiveTipo','archivePeriodo'].forEach(id=>{const el=$('#'+id); if(el){el.oninput=renderArchiveDrawer; el.onchange=renderArchiveDrawer;}}); $('#refreshBtn').onclick=loadAgenda; $('#outlookStatusBtn').onclick=openOutlookModal; $('#closeOutlookModalBtn').onclick=closeOutlookModal; $('#refreshOutlookStatusBtn').onclick=loadOutlookStatus; $('#syncOutlookBtn').onclick=runOutlookSync; if($('#connectMicrosoftBtn'))$('#connectMicrosoftBtn').onclick=connectMicrosoft; $('#outlookModal').addEventListener('click',e=>{if(e.target.dataset.close==='1')closeOutlookModal()}); $('#newBtn').onclick=openModal; $('#archiveSelectedBtn').onclick=()=>archiveItem(); $('#completeInlineBtn').onclick=()=>completeItem(); $('#archiveInlineBtn').onclick=()=>archiveItem(); $('#deleteSelectedBtn').onclick=()=>deleteItem(); $('#deleteInlineBtn').onclick=()=>deleteItem(); $('#saveBtn').onclick=saveCurrent; $('#closeModalBtn').onclick=closeModal; $('#cancelModalBtn').onclick=closeModal; $('#saveModalBtn').onclick=saveModal; if($('#miTipo'))$('#miTipo').onchange=syncModalHourState; $('#newItemModal').addEventListener('click',e=>{if(e.target.dataset.close==='1')closeModal()}); $('#closeCalendarModalBtn').onclick=closeCalendarModal; $('#calendarDayModal').addEventListener('click',e=>{if(e.target.dataset.closeCalendar==='1')closeCalendarModal()}); $('#calendarPrevBtn').onclick=async()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()-1,1); await fetchItemsForMonth(dateKey(calendarDate)); renderCalendarModal(calendarSelectedDate)}; $('#calendarNextBtn').onclick=async()=>{calendarDate=new Date(calendarDate.getFullYear(),calendarDate.getMonth()+1,1); await fetchItemsForMonth(dateKey(calendarDate)); renderCalendarModal(calendarSelectedDate)}; $('#calendarTodayBtn').onclick=()=>openCalendarModal(today()); $('#calendarApplyBtn').onclick=()=>{setMainDayFilter(calendarSelectedDate); closeCalendarModal();};
 $$('.filter-btn').forEach(btn=>btn.onclick=async()=>{const next=btn.dataset.filter; const sd=$('#searchData'); const activeDay=String(sd?.value||calendarSelectedDate||savedAgendaDate()||today()).slice(0,10); currentFilter=currentFilter===next?'all':next; overdueTypeFilter='tarefa'; overdueItemsCache=[]; if(sd&&!sd.value)sd.value=activeDay; rememberAgendaDate(activeDay); calendarSelectedDate=activeDay; $$('.filter-btn').forEach(x=>x.classList.toggle('active',x.dataset.filter===currentFilter)); await fetchItemsForDate(activeDay); render();}); $$('.note-toolbar [data-cmd]').forEach(btn=>btn.onclick=()=>{const active=$('#noteNewEntry'); if(active)active.focus(); document.execCommand(btn.dataset.cmd,false,btn.dataset.value||null); const ns=$('#notesSaveStatus'); if(ns){ns.textContent='Nova anotação pendente'; ns.style.color='#f7c948';}}); document.addEventListener('keydown',async e=>{if((e.ctrlKey||e.metaKey)&&String(e.key).toLowerCase()==='s'){const active=document.activeElement; if(active&&active.id==='noteNewEntry'){e.preventDefault(); const b=$('#addHistoryNoteBtn'); if(b)b.click();}}});
 bindEditable(); bindSettings(); activateTodayFilter(); render(); clearTimeout(aeBootWatchdog); hideLoader(); loadReminders().catch(e=>console.warn('Lembretes em segundo plano falharam',e)); fetchItemsForDate(savedAgendaDate()).then(()=>render()).catch(e=>console.warn('Busca do dia em segundo plano falhou',e));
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

const reproTipos=['Reunião','Definição de RN','Entrega de Material'];
function normalizeReproTipo(v){const t=String(v||'').trim(); if(!t)return 'Reunião'; const low=t.toLowerCase(); if(low.includes('rn')||low.includes('regra')||low.includes('negócio')||low.includes('negocio'))return 'Definição de RN'; if(low.includes('material')||low.includes('entrega'))return 'Entrega de Material'; if(low.includes('reuni'))return 'Reunião'; return t;}
function reproTipoOptions(selected){const cur=normalizeReproTipo(selected); const values=[...new Set([...reproTipos,cur].filter(Boolean))]; return values.map(v=>`<option value="${esc(v)}" ${v===cur?'selected':''}>${esc(v)}</option>`).join('');}
function isReproDataPendente(i){return !!(i&&i.data_pendente)||!String(i?.nova_data||'').trim()||/^0001-/.test(String(i?.nova_data||''));}
function fmtReproNova(i){return isReproDataPendente(i)?'Data pendente':fmt(i.nova_data);}
function reprogramacaoModal(){return `<div class="ae-modal hidden" id="reproModal"><div class="ae-modal-backdrop" data-close="1"></div><div class="ae-modal-card repro-modal-card"><div class="ae-modal-head"><div><h3>Nova reprogramação</h3><p>Registre a alteração de prazo/data com motivo e impacto.</p></div><button class="btn ghost" id="closeReproModalBtn">Fechar</button></div><div class="ae-modal-body"><div class="form-grid repro-modal-grid"><label><span>Item</span><input id="rpItem" placeholder="Nome do item"></label><label><span>Projeto</span><input id="rpProjeto" placeholder="Projeto"></label><label><span>Data original</span><input id="rpData" type="date" value="${today()}"></label><div class="repro-date-control"><span>Nova data</span><input id="rpNova" type="date"><label class="checkline repro-pending-inline"><input id="rpDataPendente" type="checkbox"><strong>Data pendente</strong><small>Marque quando a nova data ainda não estiver definida.</small></label></div><label><span>Prioridade</span><select id="rpCrit"><option>Baixa</option><option>Média</option><option>Alta</option><option>Crítica</option></select></label><label><span>Tipo</span><select id="rpTipo">${reproTipoOptions('Reunião')}</select></label><label class="full"><span>Motivo</span><textarea id="rpMotivo" rows="4" placeholder="Justificativa da reprogramação"></textarea></label></div></div><div class="ae-modal-foot"><button class="btn" id="cancelReproModalBtn">Cancelar</button><button class="btn primary" id="saveReproModalBtn">Salvar reprogramação</button></div></div></div>`}
async function loadReprogramacoes(){
 const app=$('#app'); if(!app)return; app.innerHTML=loader()+`<div class="ae-app">${nav('reprogramacoes')}<main class="ae-main"><header class="ae-header"><div class="ae-title"><h1>Reprogramações</h1><p>Controle, histórico e priorização de alterações de datas e execuções de itens do projeto.</p></div><div class="ae-actions repro-actions"><button class="btn primary" id="newReproBtn">+ Nova reprogramação</button><button class="btn" id="saveReproBtn">▣ Salvar</button><button class="btn danger" id="deleteReproBtn">⌫ Excluir</button><button class="btn report" id="pdfReproBtn">▣ Gerar relatório PDF</button><button class="btn" id="refreshReproBtn">⟳ Atualizar</button><select class="ae-search repro-project-select" id="reportProjectSelect"><option value="">Todos os projetos</option></select><input class="ae-search" id="searchRepro" placeholder="Buscar reprogramações..."></div></header><section class="grid-kpis" id="reproKpis"></section><section class="repro-layout"><div><div class="panel"><div class="panel-head"><div><h2>Lista de reprogramações</h2><p class="panel-subtitle" id="activeReproProject">Todos os projetos</p></div><button class="btn ghost" id="clearReproProjectBtn">Limpar projeto</button></div><div class="panel-body"><table class="table"><thead><tr><th>Item</th><th>Data original</th><th>Nova data</th><th>Motivo</th><th>Prioridade</th><th>Tipo</th></tr></thead><tbody id="reproRows"></tbody></table></div></div><div class="subgrid"><div class="mini-panel"><h4>Histórico recente</h4><ul id="reproHistory"><li>Selecione uma reprogramação.</li></ul></div><div class="mini-panel"><h4>Tipos rápidos</h4><ul><li><button class="link-action" id="markValidationBtn">Definição de RN</button></li><li><button class="link-action" id="markDoneBtn">Entrega de Material</button></li><li><button class="link-action" id="duplicateReproBtn">Duplicar registro</button></li></ul></div></div></div><aside class="panel side-card"><h3>Reprogramação selecionada</h3><div class="form-grid repro-edit"><label><span>Item</span><input id="edRpItem"></label><label><span>Projeto</span><input id="edRpProjeto"></label><label><span>Data original</span><input id="edRpData" type="date"></label><div class="repro-date-control"><span>Nova data</span><input id="edRpNova" type="date"><label class="checkline repro-pending-inline"><input id="edRpDataPendente" type="checkbox"><strong>Data pendente</strong><small>Ao marcar, a nova data fica sem definição.</small></label></div><label><span>Prioridade</span><select id="edRpCrit"><option>Baixa</option><option>Média</option><option>Alta</option><option>Crítica</option></select></label><label><span>Tipo</span><select id="edRpTipo">${reproTipoOptions('Reunião')}</select></label><label class="full"><span>Justificativa</span><textarea id="edRpMotivo" rows="7"></textarea></label></div></aside></section>${reprogramacaoModal()}${settingsTemplate()}</main></div>`;
 fastRelease();
 const r=cacheRead('ae-cache-reprogramacoes',{items:[]});
 function mapReproRows(src){return (src.items||src.reunioes||[]).map((i,idx)=>{const nova=(i.nova_data||i.proxima_data||i.ultima_nova_data||''); return {id:String(i.id||i.reunião_id||idx+1),titulo:i.titulo_reunião||i.titulo||'Item reprogramado',projeto:i.projeto||'Projeto não informado',data:i.data||i.data_original||i.primeira_data_original||today(),nova_data:nova,data_pendente:(!!i.data_pendente||!!i.ultima_data_pendente||!String(nova).trim()||/^0001-/.test(String(nova))),motivo:i.motivo||i.justificativa||i.ultima_justificativa||'Motivo não informado',criticidade:(i.ultimo_impacto_cronograma||i.impacto_cronograma||i.criticidade||'Média'),status:i.ultimo_status||i.status||'Pendente',tipo:normalizeReproTipo(i.tipo_registro||i.ultimo_tipo_registro||i.tipo_reunião||i.tipo||i.tipo_reprogramacao||'Reunião')}})}
 let sample=mapReproRows(r);
 if(!sample.length) sample=[];
 let rows=sample, selected=rows[0]||null;
 function filtered(){const q=$('#searchRepro')?.value?.toLowerCase().trim()||''; const project=$('#reportProjectSelect')?.value?.trim()||''; return rows.filter(i=>{const matchesProject=!project || String(i.projeto||'').trim().toLowerCase()===project.toLowerCase(); const hay=`${i.titulo} ${i.projeto} ${i.motivo} ${i.criticidade} ${i.status} ${i.tipo||''} ${fmt(i.data)} ${fmtReproNova(i)}`.toLowerCase(); const matchesQuery=!q || hay.includes(q); return matchesProject && matchesQuery;});}
 function renderRepro(){const list=filtered(); const activeProject=$('#reportProjectSelect')?.value||''; if($('#activeReproProject')) $('#activeReproProject').textContent=activeProject?`Projeto selecionado: ${activeProject}`:'Todos os projetos'; if(selected && !list.some(i=>i.id===selected.id)) selected=list[0]||null; $('#reproKpis').innerHTML=[['Reprogramações',list.length,activeProject?'no projeto':'registradas','▦'],['Críticas',list.filter(i=>/alta|crít/i.test(i.criticidade)).length,'exigem atenção','⚠'],['Reuniões',list.filter(i=>/reuni/i.test(i.tipo||'')).length,'tipo reunião','☷'],['Definições de RN',list.filter(i=>/rn|negócio|negocio|regra/i.test(i.tipo||'')).length,'regras de negócio','◆'],['Entregas de Material',list.filter(i=>/material|entrega/i.test(i.tipo||'')).length,'materiais','▣']].map(x=>`<div class="kpi"><div class="icon">${x[3]}</div><div><span>${x[0]}</span><strong>${x[1]}</strong><small>${x[2]}</small></div></div>`).join(''); $('#reproRows').innerHTML=list.map((i,idx)=>`<tr class="${selected&&selected.id===i.id?'selected-row':''}" data-i="${idx}"><td><strong>${esc(i.titulo)}</strong><br><small>${esc(i.projeto)}</small></td><td>${fmt(i.data)}</td><td>${fmtReproNova(i)}</td><td>${esc(i.motivo)}</td><td><span class="badge ${/alta|crít/i.test(i.criticidade)?'red':'orange'}">${esc(i.criticidade)}</span></td><td><span class="badge purple">${esc(normalizeReproTipo(i.tipo))}</span></td></tr>`).join('')||'<tr><td colspan="6">Nenhuma reprogramação encontrada para o projeto selecionado.</td></tr>'; $$('#reproRows tr[data-i]').forEach(tr=>tr.onclick=()=>selectRepro(list[Number(tr.dataset.i)])); populateProjectSelect(); if(selected) fillRepro(selected); else clearReproForm();}

 function populateProjectSelect(){
   const sel=$('#reportProjectSelect'); if(!sel)return;
   const current=sel.value;
   const projects=[...new Set(rows.map(i=>String(i.projeto||'').trim()).filter(Boolean))].sort((a,b)=>a.localeCompare(b,'pt-BR'));
   sel.innerHTML='<option value="">Todos os projetos</option>'+projects.map(p=>`<option value="${esc(p)}">${esc(p)}</option>`).join('');
   if(projects.includes(current)) sel.value=current;
 }
 function buildProjectReport(project){
   const list=rows.filter(i=>String(i.projeto||'').trim().toLowerCase()===String(project||'').trim().toLowerCase());
   if(!project){alert('Selecione um projeto para gerar o relatório.');return;}
   if(!list.length){alert('Não há reprogramações para o projeto selecionado.');return;}
   const isLightTheme=localStorage.getItem('ae-theme')==='light';
   const reportThemeClass=isLightTheme?'light-theme':'dark-theme';
   const now=new Date().toLocaleString('pt-BR');
   const total=list.length;
   const criticas=list.filter(i=>/alta|crít/i.test(i.criticidade)).length;
   const reunioes=list.filter(i=>/reuni/i.test(i.tipo||'')).length;
   const definicoes=list.filter(i=>/rn|negócio|negocio|regra/i.test(i.tipo||'')).length;
   const priorityClass=value=>String(value||'').normalize('NFD').replace(/[̀-ͯ]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-+|-+$/g,'');
   const rowsHtml=list.map((i,idx)=>`<tr><td class="col-idx">${idx+1}</td><td class="col-item"><strong>${esc(i.titulo)}</strong><small>${esc(i.projeto)}</small></td><td>${fmt(i.data)}</td><td>${fmtReproNova(i)}</td><td><span class="pill priority-${priorityClass(i.criticidade)}">${esc(i.criticidade)}</span></td><td><span class="pill type-pill">${esc(normalizeReproTipo(i.tipo))}</span></td><td class="reason">${esc(i.motivo)}</td></tr>`).join('');
   const html=`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Relatório de reprogramações - ${esc(project)}</title><meta name="color-scheme" content="dark light"><style>
     :root{--ink:#f3f7fb;--muted:#9fb4c8;--line:#263f5b;--line-strong:#355270;--brand:#ffffff;--accent:#00b6ed;--bg:#071424;--bg-soft:#0b1b2d;--panel:#0f2238;--panel-soft:#122842;--chip:#17304d;--chip-text:#dfeeff;--warn:#f6c344;--warn-bg:rgba(246,195,68,.15);--danger:#ff7d7d;--danger-bg:rgba(255,125,125,.14);--purple:#b08cff;--purple-bg:rgba(176,140,255,.15);--button-dark:#324e6f;--shadow:0 14px 36px rgba(0,0,0,.35)}
     body.light-theme{--ink:#102a43;--muted:#5d7285;--line:#d9e2ec;--line-strong:#bcccdc;--brand:#00508f;--accent:#00a9c8;--bg:#ffffff;--bg-soft:#f4f7fa;--panel:#ffffff;--panel-soft:#fbfdff;--chip:#f5f9fc;--chip-text:#234;--warn:#9a6a00;--warn-bg:#fff8df;--danger:#dc5a5a;--danger-bg:#fff0f0;--purple:#7a58d1;--purple-bg:#f4efff;--button-dark:#415a77;--shadow:0 10px 28px rgba(16,42,67,.08)}
     @page{size:A4 landscape;margin:10mm}
     *{box-sizing:border-box}
     html,body{margin:0;padding:0;background:var(--bg-soft);color:var(--ink);font-family:Inter,Arial,Helvetica,sans-serif}
     .report-shell{padding:16px}
     .no-print{display:flex;justify-content:flex-end;gap:10px;margin-bottom:12px}
     .no-print button{border:0;border-radius:10px;padding:10px 14px;background:#0e7fe0;color:#fff;font-weight:700;cursor:pointer;box-shadow:0 8px 20px rgba(14,127,224,.24)}
     .no-print .secondary{background:var(--button-dark);box-shadow:none}
     .report-card{background:var(--panel);border:1px solid var(--line);border-radius:16px;overflow:hidden;box-shadow:var(--shadow)}
     .report-header{padding:18px 22px 14px;border-bottom:1px solid var(--line)}
     .report-topline{display:flex;justify-content:space-between;gap:16px;align-items:flex-start}
     .brand-block{display:flex;align-items:flex-start;gap:14px}
     .brand-mark{min-width:72px}.brand-mark strong{display:block;font-size:40px;line-height:.9;font-family:Georgia,serif;color:var(--brand)}.brand-mark small{display:block;font-size:10px;letter-spacing:3px;font-weight:800;color:var(--accent);margin-top:6px}
     .title h1{margin:0;font-size:18px;line-height:1.15;color:var(--ink)}
     .subtitle{margin:4px 0 0;font-size:12px;color:var(--muted)}
     .meta{display:grid;grid-template-columns:auto auto;gap:2px 10px;align-content:start;font-size:11px;color:var(--muted);text-align:right}
     .meta strong{color:var(--ink)}
     .summary-strip{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;padding:12px 22px;border-bottom:1px solid var(--line);background:var(--panel-soft)}
     .summary-card{border:1px solid var(--line);border-radius:12px;padding:10px 12px;background:var(--panel);min-height:0}
     .summary-card span{display:block;font-size:11px;color:var(--muted);font-weight:700;margin-bottom:4px}
     .summary-card strong{display:block;font-size:24px;line-height:1;color:var(--ink)}
     .table-wrap{padding:14px 22px 16px}
     table{width:100%;border-collapse:collapse;font-size:11px;table-layout:fixed}
     thead th{padding:8px 8px;border-top:1px solid var(--line);border-bottom:1px solid var(--line-strong);background:var(--panel-soft);color:var(--muted);text-align:left;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
     tbody td{padding:8px 8px;border-bottom:1px solid var(--line);vertical-align:top;line-height:1.35}
     tbody tr:last-child td{border-bottom:0}
     .col-idx{width:34px;color:var(--muted)}
     .col-item strong{display:block;font-size:12px;line-height:1.2;margin-bottom:2px}.col-item small{display:block;color:var(--muted);font-size:10px}
     .reason{font-size:10.5px;line-height:1.3}
     .pill{display:inline-flex;align-items:center;justify-content:center;border-radius:999px;padding:4px 8px;font-size:10px;font-weight:800;white-space:nowrap;background:var(--chip);color:var(--chip-text);border:1px solid var(--line)}
     .priority-alta,.priority-critica,.priority-crítica{background:var(--danger-bg);color:var(--danger);border-color:rgba(255,125,125,.35)}
     .priority-media,.priority-média,.priority-baixa{background:var(--warn-bg);color:var(--warn);border-color:rgba(246,195,68,.35)}
     .type-pill{background:var(--purple-bg);color:var(--purple);border-color:rgba(176,140,255,.35)}
     .footer{padding:10px 22px 16px;font-size:10px;color:var(--muted);border-top:1px solid var(--line);background:var(--panel)}
     @media(max-width:980px){.report-topline{flex-direction:column}.meta{text-align:left}.summary-strip{grid-template-columns:repeat(2,minmax(0,1fr))}.table-wrap{overflow:auto}table{min-width:980px}}
     @media print{
       html,body{background:var(--panel);-webkit-print-color-adjust:exact;print-color-adjust:exact}
       .report-shell{padding:0}
       .no-print{display:none}
       .report-card{box-shadow:none;border:0;border-radius:0}
       .report-header{padding:0 0 10px}
       .summary-strip{padding:10px 0;border-top:1px solid var(--line)}
       .table-wrap{padding:10px 0 0}
       .footer{padding:8px 0 0}
       thead{display:table-header-group}
       tr,img,.summary-card{page-break-inside:avoid}
     }
   </style></head><body class="${reportThemeClass}"><div class="report-shell"><div class="no-print"><button onclick="window.print()">Salvar como PDF</button><button class="secondary" onclick="window.close()">Fechar</button></div><article class="report-card"><header class="report-header"><div class="report-topline"><div class="brand-block"><div class="brand-mark"><strong>AE</strong><small>AGENDA EXECUTIVA</small></div><div class="title"><h1>Relatório de reprogramações por projeto</h1><p class="subtitle"><strong>Projeto:</strong> ${esc(project)}</p></div></div><div class="meta"><strong>Gerado em</strong><span>${now}</span><strong>Fonte</strong><span>Agenda Executiva</span></div></div></header><section class="summary-strip"><div class="summary-card"><span>Total</span><strong>${total}</strong></div><div class="summary-card"><span>Críticas / altas</span><strong>${criticas}</strong></div><div class="summary-card"><span>Reuniões</span><strong>${reunioes}</strong></div><div class="summary-card"><span>Definições de RN</span><strong>${definicoes}</strong></div></section><div class="table-wrap"><table><thead><tr><th style="width:34px">#</th><th style="width:20%">Item</th><th style="width:10%">Data original</th><th style="width:10%">Nova data</th><th style="width:10%">Prioridade</th><th style="width:11%">Tipo</th><th>Motivo / justificativa</th></tr></thead><tbody>${rowsHtml}</tbody></table></div><div class="footer">Relatório gerado pela Agenda Executiva. Para exportar, use o botão “Salvar como PDF” ou Ctrl+P.</div></article></div><script>setTimeout(()=>window.print(),300)<\/script></body></html>`;
   const w=window.open('','_blank');
   if(!w){alert('O navegador bloqueou a janela do relatório. Libere pop-ups para gerar o PDF.');return;}
   w.document.open(); w.document.write(html); w.document.close();
 }
 function fillRepro(i){$('#edRpItem').value=i.titulo; $('#edRpProjeto').value=i.projeto; $('#edRpData').value=String(i.data).slice(0,10); const pend=isReproDataPendente(i); $('#edRpNova').value=pend?'':String(i.nova_data||'').slice(0,10); if($('#edRpDataPendente')){$('#edRpDataPendente').checked=pend; $('#edRpNova').disabled=pend;} $('#edRpCrit').value=i.criticidade; if($('#edRpTipo')){$('#edRpTipo').innerHTML=reproTipoOptions(i.tipo); $('#edRpTipo').value=normalizeReproTipo(i.tipo);} $('#edRpMotivo').value=i.motivo; $('#reproHistory').innerHTML=`<li>${fmt(i.data)}: data original registrada.</li><li>${fmtReproNova(i)}: nova data ${pend?'pendente':'definida'}.</li><li>Tipo: ${esc(normalizeReproTipo(i.tipo))}.</li>`;}
 function clearReproForm(){['edRpItem','edRpProjeto','edRpData','edRpNova','edRpMotivo'].forEach(id=>{const el=$('#'+id); if(el) el.value=''}); if($('#edRpDataPendente')){$('#edRpDataPendente').checked=false; $('#edRpNova').disabled=false;} if($('#edRpCrit')) $('#edRpCrit').value='Baixa'; if($('#edRpTipo')){$('#edRpTipo').innerHTML=reproTipoOptions('Reunião'); $('#edRpTipo').value='Reunião';} if($('#reproHistory')) $('#reproHistory').innerHTML='<li>Nenhuma reprogramação selecionada.</li>'; }
 function selectRepro(i){selected=i; renderRepro();}
 function syncSelected(){if(!selected)return; const pend=!!$('#edRpDataPendente')?.checked; if(pend){$('#edRpNova').value=''; $('#edRpNova').disabled=true;} else {$('#edRpNova').disabled=false;} selected.titulo=$('#edRpItem').value; selected.projeto=$('#edRpProjeto').value; selected.data=$('#edRpData').value; selected.data_pendente=pend; selected.nova_data=pend?'':$('#edRpNova').value; selected.criticidade=$('#edRpCrit').value; selected.tipo=normalizeReproTipo($('#edRpTipo')?.value||selected.tipo); selected.motivo=$('#edRpMotivo').value; renderRepro();}
 ['edRpItem','edRpProjeto','edRpData','edRpNova','edRpDataPendente','edRpCrit','edRpTipo','edRpMotivo'].forEach(id=>setTimeout(()=>{$('#'+id).oninput=syncSelected; $('#'+id).onchange=syncSelected},0));
 function openReproModal(){const pend=$('#rpDataPendente'); const nova=$('#rpNova'); if(pend&&nova){pend.checked=false; nova.disabled=false; nova.value='';} $('#reproModal').classList.remove('hidden')}
 function closeReproModal(){$('#reproModal').classList.add('hidden')}
 async function saveReproModal(){const pend=!!$('#rpDataPendente')?.checked; const item={id:String(Date.now()),titulo:$('#rpItem').value.trim()||'Nova reprogramação',projeto:$('#rpProjeto').value.trim()||'Projeto não informado',data:$('#rpData').value||today(),nova_data:pend?'':($('#rpNova').value||''),data_pendente:pend||!($('#rpNova').value||'').trim(),criticidade:$('#rpCrit').value,status:'Pendente',tipo:normalizeReproTipo($('#rpTipo')?.value||'Reunião'),motivo:$('#rpMotivo').value.trim()||'Motivo não informado'}; rows.unshift(item); selected=item; renderRepro(); try{const payload={projeto:item.projeto,titulo_reunião:item.titulo,titulo_reuniao:item.titulo,titulo:item.titulo,item:item.titulo,tipo_registro:item.tipo,tipo_reunião:item.tipo,tipo_reuniao:item.tipo,data_original:item.data,nova_data:item.nova_data,data_pendente:!!item.data_pendente,justificativa:item.motivo,impacto_cronograma:item.criticidade,status:item.data_pendente?'Data pendente':'Registrada'}; const resp=await fetch('/api/reprogramacoes',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),cache:'no-store'}); const txt=await resp.text(); let data={}; try{data=txt?JSON.parse(txt):{}}catch(e){} if(!resp.ok)throw new Error(data.detail||txt||'Falha ao salvar reprogramação.'); if(data.reunião_id){item.id=String(data.reunião_id); selected=item;} closeReproModal(); renderRepro();}catch(err){console.error('Falha ao salvar reprogramação',err); closeReproModal(); renderRepro(); alert('A reprogramação ficou temporariamente na tela, mas não foi salva no banco. Verifique os campos e tente novamente. Detalhe: '+(err?.message||''));}}
 async function deleteSelectedRepro(){if(!selected)return; if(!confirm('Excluir esta reprogramação?'))return; const id=String(selected.id||''); try{if(!/^\d+$/.test(id)){rows=rows.filter(x=>String(x.id)!==id); selected=rows[0]||null; renderRepro(); return;} const resp=await fetch(`/api/reprogramacoes/reunioes/${encodeURIComponent(id)}`,{method:'DELETE',cache:'no-store'}); if(!resp.ok){const txt=await resp.text(); throw new Error(txt||'Falha ao excluir.')} rows=rows.filter(x=>String(x.id)!==id); selected=rows[0]||null; renderRepro();}catch(err){alert('Não foi possível excluir no banco. Atualize a página e tente novamente. '+(err?.message||''));}}
async function archiveSelectedRepro(){if(!selected)return; const id=String(selected.id||''); try{if(!/^\d+$/.test(id)){selected.status='Arquivada'; renderRepro(); return;} const resp=await fetch(`/api/reprogramacoes/reunioes/${encodeURIComponent(id)}/arquivar`,{method:'POST',cache:'no-store'}); if(!resp.ok){const txt=await resp.text(); throw new Error(txt||'Falha ao arquivar.')} selected.status='Arquivada'; renderRepro();}catch(err){alert('Não foi possível arquivar no banco. '+(err?.message||''));}}
function wireReproPendingDate(){const modalPend=$('#rpDataPendente'),modalNova=$('#rpNova'); if(modalPend&&modalNova){modalPend.onchange=()=>{if(modalPend.checked){modalNova.value=''; modalNova.disabled=true;}else{modalNova.disabled=false; modalNova.focus();}}; modalNova.oninput=()=>{if(modalNova.value&&modalPend.checked){modalPend.checked=false; modalNova.disabled=false;}};} const editPend=$('#edRpDataPendente'),editNova=$('#edRpNova'); if(editPend&&editNova){editPend.onchange=syncSelected; editNova.oninput=()=>{if(editNova.value&&editPend.checked){editPend.checked=false;} syncSelected();};}}
wireReproPendingDate();
$('#pdfReproBtn').onclick=()=>buildProjectReport($('#reportProjectSelect').value || selected?.projeto || ''); $('#reportProjectSelect').onchange=()=>{const list=filtered(); selected=list[0]||null; renderRepro();}; $('#clearReproProjectBtn').onclick=()=>{$('#reportProjectSelect').value=''; $('#searchRepro').value=''; selected=rows[0]||null; renderRepro();}; $('#newReproBtn').onclick=openReproModal; $('#closeReproModalBtn').onclick=closeReproModal; $('#cancelReproModalBtn').onclick=closeReproModal; $('#saveReproModalBtn').onclick=saveReproModal; $('#reproModal').addEventListener('click',e=>{if(e.target.dataset.close==='1')closeReproModal()}); $('#searchRepro').oninput=renderRepro; $('#refreshReproBtn').onclick=loadReprogramacoes; $('#saveReproBtn').onclick=syncSelected; $('#deleteReproBtn').onclick=deleteSelectedRepro; $('#markValidationBtn').onclick=()=>{if(selected){selected.tipo='Definição de RN';renderRepro();}}; $('#markDoneBtn').onclick=()=>{if(selected){selected.tipo='Entrega de Material';renderRepro();}}; $('#duplicateReproBtn').onclick=()=>{if(selected){const cp={...selected,id:String(Date.now()),titulo:selected.titulo+' - cópia'};rows.unshift(cp);selected=cp;renderRepro();}};
 bindSettings(); renderRepro(); hideLoader(); api('/api/reprogramacoes/reunioes',{items:[]},{timeoutMs:10000}).then(fresh=>{const next=mapReproRows(fresh); if(next.length || !rows.length){cacheWrite('ae-cache-reprogramacoes',fresh); rows=next; selected=rows[0]||null; renderRepro();}else{console.warn('Reprogramações: backend retornou vazio; mantendo cache/tela atual.');}}).catch(e=>console.warn('Reprogramações em segundo plano falharam',e));
}
function enableFastLinks(){try{if(!document.getElementById('aeNavPerfStyles')){document.head.insertAdjacentHTML('beforeend','<style id="aeNavPerfStyles">.ae-nav-progress{position:fixed;left:0;right:0;top:0;height:3px;z-index:99999;background:linear-gradient(90deg,#2d7dff,#28d7ff,#7f5cff);animation:aeNavPulse .9s ease-in-out infinite}.ae-navigating{cursor:progress}.ae-navigating .ae-main{opacity:.92}@keyframes aeNavPulse{0%{transform:translateX(-65%)}100%{transform:translateX(100%)}}</style>')} document.addEventListener('mouseover',e=>{const a=e.target.closest&&e.target.closest('a[href]'); if(!a||a.dataset.prefetched)return; const href=a.getAttribute('href'); if(!href||href==='#'||href.startsWith('http'))return; a.dataset.prefetched='1'; const l=document.createElement('link'); l.rel='prefetch'; l.href=href; document.head.appendChild(l); try{fetch(href,{credentials:'same-origin',cache:'force-cache',headers:{'X-AE-Prefetch':'1'}}).catch(()=>{})}catch(_e){}},{passive:true}); document.addEventListener('click',e=>{const a=e.target.closest&&e.target.closest('a[data-ae-fast-link][href]'); if(!a||e.defaultPrevented||e.ctrlKey||e.metaKey||e.shiftKey||e.altKey)return; const href=a.getAttribute('href'); if(!href||href==='#'||href.startsWith('http')||a.target)return; e.preventDefault(); navFast(href);},true);}catch(e){}}
enableFastLinks();
function safeBoot(fn,name){return async function(){try{return await fn()}catch(e){console.error('AE boot failure '+name,e); showLoadError('A tela foi liberada apos uma falha de carregamento. Use Atualizar se algum dado nao aparecer.'); hideLoader();}}}
window.AE={loadAgenda:safeBoot(loadAgenda,'agenda'),loadMetrics:safeBoot(loadMetrics,'metricas'),loadReprogramacoes:safeBoot(loadReprogramacoes,'reprogramacoes'),nav,loader};
})();

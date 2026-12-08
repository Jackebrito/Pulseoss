/* PulseOS V4228 — report executivo em paginas, inspirado na leitura do Orbitahub.
   Somente leitura. Usa as APIs atuais; nao altera dados nem substitui o Plano de Entregas. */
(function(){
'use strict';
const VERSION='4232-pdf-nome-projeto-data';
const byId=id=>document.getElementById(id);
const E=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const txt=v=>String(v??'').replace(/\u00a0/g,' ').replace(/\r\n?/g,'\n').trim();
const D=v=>{const s=String(v??'').slice(0,10);return /^\d{4}-\d{2}-\d{2}$/.test(s)?s:''};
const datePt=v=>{const s=D(v);return s?`${s.slice(8,10)}/${s.slice(5,7)}/${s.slice(0,4)}`:'A definir'};
const mo=v=>{const s=D(v);return s?Number(s.slice(0,4))*12+Number(s.slice(5,7))-1:null};
const monthName=m=>{const y=Math.floor(m/12),mm=m%12;return ['jan','fev','mar','abr','mai','jun','jul','ago','set','out','nov','dez'][mm]+'/'+String(y).slice(-2)};
const num=v=>Number(v)||0;
const isDone=m=>/conclu[ií]d/i.test(String(m?.status||''));
const isPaused=m=>/pausad|suspens/i.test(String(m?.status||''));
const isDoing=m=>/andamento|execu[cç][aã]o/i.test(String(m?.status||''));
const isLate=(m,ref)=>!!(D(m?.data_fim)&&D(m.data_fim)<ref&&!isDone(m));
const today=()=>{const dt=new Date();return `${dt.getFullYear()}-${String(dt.getMonth()+1).padStart(2,'0')}-${String(dt.getDate()).padStart(2,'0')}`};
function sections(data){
  const r=data.report||{},marcos=(data.marcos||[]).filter(x=>x&&x.id!=null);
  const ref=D(r.periodo?.fim)||today(),done=marcos.filter(isDone),ongoing=marcos.filter(m=>!isDone(m)&&isDoing(m)),paused=marcos.filter(m=>!isDone(m)&&isPaused(m)),late=marcos.filter(m=>isLate(m,ref)),todo=marcos.filter(m=>!isDone(m)&&!isPaused(m)&&!isDoing(m));
  const pending=marcos.filter(m=>!isDone(m));
  const close=(a,b)=>{const ka=D(a.data_fim),kb=D(b.data_fim);return (ka||'9999-12-31').localeCompare(kb||'9999-12-31')||num(a.id)-num(b.id)};
  return {r,latestHistory:data.latestHistory||null,marcos,done,ongoing,paused,todo,pending,late,ref,next:[...pending].sort(close),progress:r.progresso_eap?.percentual??null,progressUnits:r.progresso_eap||null,dated:marcos.filter(m=>D(m.data_inicio)||D(m.data_fim)),reprogrammed:marcos.filter(m=>num(m.reprogramacoes)>0||!!(D(m.data_fim_original)&&D(m.data_fim)&&D(m.data_fim_original)!==D(m.data_fim)))};
}

// A fonte primária é o mesmo campo "descricao" usado no "Histórico de atualizações".
// Não reutiliza "Nota do report" nem o resumo truncado do endpoint antigo.
function poReportSafeRich(raw){
 const input=document.createElement('template');input.innerHTML=String(raw||'');
 input.content.querySelectorAll('script,style,iframe,object,embed,svg,math,form,template').forEach(el=>el.remove());
 const allowed=new Set(['P','DIV','BR','STRONG','B','EM','I','U','UL','OL','LI']);
 // A formatação antiga às vezes usa spans com font-weight/font-style.
 [...input.content.querySelectorAll('span')].forEach(el=>{
  const st=(el.getAttribute('style')||'').toLowerCase();
  let node=el;
  for(const [test,tag] of [[/font-weight\s*:\s*(?:bold|[6-9]00)/,'strong'],[/font-style\s*:\s*italic/,'em'],[/text-decoration(?:-line)?\s*:[^;]*underline/,'u']]){
   if(test.test(st)) {const wrap=document.createElement(tag);while(node.firstChild)wrap.appendChild(node.firstChild);node.replaceWith(wrap);node=wrap;}
  }
  if(node===el)el.replaceWith(...el.childNodes);
 });
 [...input.content.querySelectorAll('*')].forEach(el=>{
  if(!allowed.has(el.tagName)){el.replaceWith(...el.childNodes);return;}
  [...el.attributes].forEach(attr=>el.removeAttribute(attr.name));
 });
 return input.innerHTML.trim();
}
function poReportHistoryStamp(header){
 const br=String(header||'').match(/(\d{2})\/(\d{2})\/(\d{4})(?:,?\s*(\d{2}):(\d{2})(?::(\d{2}))?)?/);
 if(br){const iso=`${br[3]}-${br[2]}-${br[1]}`;return {date:iso,time:br[4]?`${br[4]}:${br[5]}${br[6]?':'+br[6]:''}`:'',sort:`${iso}T${br[4]||'00'}:${br[5]||'00'}:${br[6]||'00'}`}}
 const iso=String(header||'').match(/(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
 if(iso){const day=`${iso[1]}-${iso[2]}-${iso[3]}`;return {date:day,time:iso[4]?`${iso[4]}:${iso[5]}${iso[6]?':'+iso[6]:''}`:'',sort:`${day}T${iso[4]||'00'}:${iso[5]||'00'}:${iso[6]||'00'}`}}
 return {date:'',time:'',sort:''};
}
function poReportPlainFromRich(html){
 const d=document.createElement('div');d.innerHTML=poReportSafeRich(html);
 d.querySelectorAll('br').forEach(el=>el.replaceWith(document.createTextNode('\n')));
 d.querySelectorAll('p,div,li').forEach(el=>el.append(document.createTextNode('\n')));
 return (d.textContent||'').replace(/\u00a0/g,' ').replace(/[ \t]+\n/g,'\n').replace(/\n{3,}/g,'\n\n').trim();
}
function poReportLatestHistory(raw){
 if(typeof raw!=='string'||!raw.trim())return null;
 const host=new DOMParser().parseFromString(raw,'text/html').body;
 host.querySelectorAll('[data-acomp-meta="1"],script,style,iframe,object,embed').forEach(el=>el.remove());
 const rawSections=host.innerHTML.split(/<hr\s*\/?\s*>/i).filter(x=>x.trim());
 if(!rawSections.length)return null;
 const candidates=[];
 rawSections.forEach((source,index)=>{
  const root=new DOMParser().parseFromString(source,'text/html').body;
  const entry=root.querySelector('.note-history-entry')||root;
  const head=entry.querySelector('.acomp-history-head-v2 > strong')||entry.querySelector('.note-history-entry-body > strong');
  const header=(head?.textContent||'').trim(),stamp=poReportHistoryStamp(header);
  const title=(entry.querySelector('.acomp-history-title-v2')||entry.querySelector('h3'))?.textContent?.trim()||'';
  const badge=entry.querySelector('.acomp-history-head-v2 .badge')?.textContent?.trim()||'';
  const description=entry.querySelector('.acomp-history-text');
  let rich='';
  if(description){
   const copy=description.cloneNode(true);copy.querySelectorAll('.acomp-history-first-prefix,.acomp-history-meta-v2').forEach(el=>el.remove());
   rich=poReportSafeRich(copy.innerHTML);
  } else {
   const paragraphs=[...entry.querySelectorAll('p')].filter(p=>!p.closest('.acomp-history-meta-v2'));
   const relevant=paragraphs.filter(p=>!/^(?:pr[oó]ximo passo|respons[aá]vel)\s*:/i.test(p.textContent.trim()));
   rich=poReportSafeRich(relevant.map(p=>p.outerHTML).join(''));
  }
  if(!rich||!poReportPlainFromRich(rich))return;
  candidates.push({idx:index,sort:stamp.sort, update:{data:stamp.date,hora:stamp.time,titulo:title||'Atualização do projeto',tipo:badge||(index===0?'Registro inicial':'Atualização geral'),html:rich,texto:poReportPlainFromRich(rich),origem:'historico'}});
 });
 if(!candidates.length)return null;
 // O índice 0 é o registro inicial na mesma regra usada pela tela do histórico.
 const updates=candidates.filter(x=>x.idx!==0);
 const pool=updates.length?updates:candidates;
 pool.sort((a,b)=>b.sort.localeCompare(a.sort)||b.idx-a.idx);
 return pool[0].update;
}
function poReportResolveHistory(report,id){
 const selected=window.__ACOMP_SELECTED;
 const actual=Number(selected?.atividade_id||selected?.id||0);
 if(Number(id)===actual){
  const data=poReportLatestHistory(selected?.descricao);
  if(data)return data;
 }
 const fallback=report?.ultima_atualizacao||{};
 return {data:D(fallback.data),hora:'',titulo:fallback.titulo||'Atualização do projeto',tipo:fallback.tipo||'Atualização geral',html:'',texto:txt(fallback.texto||''),origem:'api'};
}
function poReportUpdate(c){return c.latestHistory||c.r.ultima_atualizacao||{};}
function poReportDateTime(u){return `${datePt(u?.data)}${u?.hora?' · '+u.hora:''}`;}

function summary(c){
 const r=c.r, risks=num(r.saude?.indicadores?.riscos_altos),attentions=(r.pendencias_atencao||[]).length,without=c.pending.filter(m=>!D(m.data_fim)).length;
 const facts=[];
 if(c.marcos.length)facts.push(`${c.done.length} de ${c.marcos.length} marcos concluídos. Progresso da EAP: ${c.progress===null?'não mensurável':c.progress+'%'}.`);
 else facts.push('Nenhum marco disponível para compor a visão de execução.');
 if(c.late.length)facts.push(`${c.late.length} entrega(s) com prazo vigente vencido.`);
 else if(c.marcos.length)facts.push('Nenhuma entrega vencida identificada no plano.');
 if(risks)facts.push(`${risks} risco(s) de alta criticidade em acompanhamento.`);
 if(attentions)facts.push(`${attentions} pendência(s) classificada(s) para atenção no report.`);
 if(without)facts.push(`${without} entrega(s) em aberto com data a definir.`);
 return facts;
}
function banner(pageNumber,label,d){
 return `<header class="po-report-paper-head"><div class="po-report-brand" aria-label="PulseOS — Projetos, Agenda e Indicadores"><span class="po-report-logo-icon" aria-hidden="true"><svg viewBox="0 0 48 48" focusable="false"><path d="M7 26h8l4-9 7 18 5-12h10"></path><circle cx="8" cy="26" r="2.25"></circle><circle cx="41" cy="23" r="2.25"></circle></svg></span><span class="po-report-wordmark"><b>Pulse<span>OS</span></b><small>PROJETOS · AGENDA · INDICADORES</small></span></div><div class="po-report-head-ref"><strong>REPORT EXECUTIVO</strong><span>Referência · ${E(datePt(d.periodo?.fim))}</span></div></header><div class="po-report-kicker">${E(label)} <span>${E(pageNumber)} / 4</span></div>`;
}
function pageFoot(d,n){return `<footer class="po-report-page-footer"><span>PulseOS · Gestão de Projetos</span><span>${E(d.projeto||'Projeto')} &nbsp;·&nbsp; ${n} / 4</span></footer>`;}
function statusTone(m,ref){return isDone(m)?'done':isLate(m,ref)?'late':isPaused(m)?'paused':isDoing(m)?'doing':'todo'};
function statusLabel(m,ref){return isLate(m,ref)?'Atrasado':m.status||'A fazer'};
function stamp(tone,text){return `<span class="po-status po-${E(tone)}">${E(text)}</span>`;}
function timeline(marcos,ref){
 const all=marcos.filter(m=>D(m.data_inicio)||D(m.data_fim));
 if(!all.length)return '<div class="po-report-empty">Nenhuma entrega com datas vigentes para exibir na escala temporal.</div>';
 const bounds=all.flatMap(m=>[mo(m.data_inicio),mo(m.data_fim)]).filter(v=>v!==null);
 let start=Math.min(...bounds),end=Math.max(...bounds);if(end-start<3){start-=1;end+=2}
 const distance=Math.max(end-start+1,1),width=100/distance;
 // Limita a quantidade de rotulos, mantendo a proporcao temporal de todos os marcos.
 const step=distance>24?6:distance>14?3:distance>8?2:1;
 const ticks=[];for(let i=start;i<=end;i++){if((i-start)%step===0||i===end)ticks.push({month:i,left:((i-start+.5)/distance)*100})}
 const renderRow=m=>{
  const x=mo(m.data_inicio),y=mo(m.data_fim),a=x??y,b=y??x,dated=a!==null&&b!==null;
  const left=dated?Math.max(0,((Math.min(a,b)-start)/distance)*100):0;
  const span=dated?Math.max(width,((Math.max(a,b)-Math.min(a,b)+1)/distance)*100):width;
  const tone=statusTone(m,ref);
  return `<div class="po-timeline-row"><div class="po-timeline-title" title="${E(m.marco||'Entrega')}"><span class="po-timeline-id">${E(m.id)}</span><span>${E(m.marco||'Entrega')}</span></div><div class="po-timeline-track" aria-label="${E(m.marco||'Entrega')}: ${E(datePt(m.data_inicio))} a ${E(datePt(m.data_fim))}">${dated?`<i class="po-timeline-bar po-${tone}" style="left:${left.toFixed(3)}%;width:${Math.min(span,100-left).toFixed(3)}%"></i>`:'<em>Sem datas vigentes</em>'}</div></div>`;
 };
 return `<div class="po-timeline-scroll"><div class="po-timeline"><div class="po-timeline-scale"><span>MARCOS</span><div class="po-timeline-months">${ticks.map(t=>`<span style="left:${t.left.toFixed(2)}%">${E(monthName(t.month))}</span>`).join('')}</div></div><div class="po-timeline-rows">${marcos.slice(0,24).map(renderRow).join('')}</div></div></div>${marcos.length>24?`<p class="po-report-footnote">Exibindo 24 de ${marcos.length} marcos na escala visual. A relação completa permanece disponível no Plano de Entregas.</p>`:''}`;
}
function itemRow(m,ref){const tone=statusTone(m,ref);const due=D(m.data_fim),original=D(m.data_fim_original);return `<div class="po-deliverable"><span class="po-deliv-id">${E(m.id)}</span><div class="po-deliv-main"><strong>${E(m.marco||'Entrega')}</strong><small>${stamp(tone,statusLabel(m,ref))}${original&&due&&original!==due?`<span class="po-deliv-baseline">Original ${E(datePt(original))}</span>`:''}</small></div><div class="po-deliv-date"><strong>${E(datePt(due))}</strong><small>Prazo vigente</small></div></div>`}
function milestoneList(t,marcos,c,cap){const list=marcos.slice(0,cap||50);return `<section class="po-report-list-group"><div class="po-report-list-title"><h3>${E(t)}</h3><b>${marcos.length}</b></div>${list.length?list.map(m=>itemRow(m,c.ref)).join(''):'<p class="po-report-muted">Nenhuma entrega nesta situação.</p>'}${marcos.length>list.length?`<p class="po-report-footnote">+ ${marcos.length-list.length} outras entregas disponíveis no sistema.</p>`:''}</section>`}
function attentionRows(rows,render,empty){return rows.length?rows.map(render).join(''):`<p class="po-report-muted">${E(empty||'Sem registros ativos.')}</p>`}
function pageOverview(c,mode){
 const r=c.r,si=r.saude?.indicadores||{},overall=r.saude?.geral?.label||'Não informado';
 const badges=`${stamp(overall==='Crítico'?'late':overall==='Atenção'?'warn':'doing',overall)}${stamp('neutral',mode==='quinzenal'?`Período de ${num(r.periodo?.dias)||15} dias`:'Visão atual')}`;
 const metrics=[['EXECUÇÃO',c.progress===null?'—':`${c.progress}%`,`${c.progressUnits?.concluidas??0}/${c.progressUnits?.total??0} unidades concluídas`],['EM ANDAMENTO',c.ongoing.length,'marcos ativos'],['A FAZER',c.todo.length,'marcos previstos'],['REPROGRAMADOS',c.reprogrammed.length,'marcos com ajustes'],['RISCOS ALTOS',num(si.riscos_altos),'riscos ativos'],['PRÓXIMA ENTREGA',c.next.find(m=>D(m.data_fim))?datePt(c.next.find(m=>D(m.data_fim)).data_fim):'A definir',c.next.find(m=>D(m.data_fim))?.marco||'Sem data definida']];
 return `<section class="po-report-paper" data-report-page="1">${banner(1,'Visão do projeto',r)}<div class="po-report-lead"><div><span class="po-report-overline">ACOMPANHAMENTO EXECUTIVO</span><h1>${E(r.projeto||'Projeto')}</h1><div class="po-report-statuses">${badges}</div></div><div class="po-report-project-meta"><strong>Janela de referência</strong><span>${E(datePt(r.periodo?.inicio))} — ${E(datePt(r.periodo?.fim))}</span><strong>Última atualização</strong><span>${E(datePt(poReportUpdate(c).data))}</span></div></div><div class="po-report-metrics">${metrics.map(([label,value,detail])=>`<div class="po-report-metric"><span>${E(label)}</span><strong title="${E(value)}">${E(value)}</strong><small title="${E(detail)}">${E(detail)}</small></div>`).join('')}</div><div class="po-report-section-heading"><div><span class="po-report-overline">Jornada dos marcos</span><h2>Entregas em escala temporal</h2></div><small>${c.marcos.length} marcos cadastrados</small></div>${timeline(c.marcos,c.ref)}<div class="po-report-legend"><span><i class="po-doing"></i> Em andamento</span><span><i class="po-done"></i> Concluído</span><span><i class="po-todo"></i> A fazer</span><span><i class="po-late"></i> Atrasado</span><span><i class="po-paused"></i> Pausado</span></div>${pageFoot(r,1)}</section>`;
}
function pagePlan(c){const r=c.r;return `<section class="po-report-paper" data-report-page="2">${banner(2,'Detalhamento',r)}<div class="po-report-section-heading po-report-large-heading"><div><span class="po-report-overline">Plano em aberto</span><h2>Entregas por situação</h2></div><small>${c.pending.length} em aberto · ${c.done.length} concluídas</small></div><div class="po-plan-split"><div>${milestoneList('Em andamento',c.ongoing,c,22)}${milestoneList('A fazer',c.todo,c,24)}${milestoneList('Pausadas',c.paused,c,18)}</div><aside>${milestoneList('Concluídas',c.done.slice(-6),c,6)}${c.done.length>6?`<p class="po-report-footnote">Exibindo as 6 últimas de ${c.done.length} entregas concluídas.</p>`:''}</aside></div>${pageFoot(r,2)}</section>`}
function pageAttention(c){const r=c.r,urgent=c.next.filter(m=>D(m.data_fim)&&!isDone(m)).slice(0,9),risks=r.riscos||[],replan=r.replanejamentos_periodo||[],pend=r.pendencias_atencao||[],decs=r.decisoes||[];
 const future=urgent.length?urgent:c.next.filter(m=>!isDone(m)).slice(0,7);
 return `<section class="po-report-paper" data-report-page="3">${banner(3,'Fechamento',r)}<div class="po-report-section-heading po-report-large-heading"><div><span class="po-report-overline">Atenções do projeto</span><h2>Prioridades e impedimentos</h2></div><small>Dados estruturados do PulseOS</small></div><div class="po-report-attention-grid"><section><div class="po-report-list-title"><h3>Próximos vencimentos</h3><b>${c.next.length}</b></div>${attentionRows(future,m=>`<div class="po-attention-date-row"><div class="po-attention-due">${E(datePt(m.data_fim))}</div><div><strong>${E(m.marco||'Entrega')}</strong><small>${E(statusLabel(m,c.ref))}</small></div>${stamp(statusTone(m,c.ref),statusLabel(m,c.ref))}</div>`,'Nenhuma entrega pendente registrada.')}</section><section><div class="po-report-list-title"><h3>Riscos registrados</h3><b>${risks.length}</b></div>${attentionRows(risks, risk=>`<div class="po-risk-row"><span class="po-risk-dot"></span><div><strong>${E(risk.risco||'Risco')}</strong><small>${E(risk.responsavel||'Responsável não informado')}${risk.resposta?' · '+E(risk.resposta):''}</small></div>${stamp(/alta|cr[ií]tica/i.test(risk.criticidade||'')?'late':'warn',risk.criticidade||'Risco')}</div>`,'Nenhum risco ativo registrado.')}</section></div><div class="po-report-attention-grid po-report-extra-grid"><section><div class="po-report-list-title"><h3>Replanejamentos no período</h3><b>${replan.length}</b></div>${attentionRows(replan,x=>`<div class="po-report-mini-row"><strong>${E(x.marco||'Entrega')}</strong><span>${E(datePt(x.data_anterior))} → ${E(datePt(x.data_nova))}</span><small>${E(x.justificativa||'Justificativa não registrada.')}</small></div>`,'Sem replanejamentos neste período.')}</section><section><div class="po-report-list-title"><h3>Pendências e decisões</h3><b>${pend.length+decs.length}</b></div>${attentionRows(pend,x=>`<div class="po-report-mini-row"><strong>${E(x.descricao||'Pendência')}</strong><span>${E(x.motivo||'Em atenção')} · ${E(datePt(x.prazo))}</span><small>${E(x.responsavel||'Responsável não informado')}</small></div>`,'Sem pendências classificadas para atenção.')}${decs.length?`<p class="po-report-dec-title">Decisões pendentes</p>${decs.map(x=>`<div class="po-report-mini-row"><strong>${E(x.decisao||'Decisão')}</strong><small>${E(x.responsavel||'Responsável não informado')}</small></div>`).join('')}`:''}</section></div>${pageFoot(r,3)}</section>`;
}
function pageNote(c,mode){
 const r=c.r,u=poReportUpdate(c),facts=summary(c),text=txt(u.texto||''),movements=Array.isArray(r.evolucao_periodo)?r.evolucao_periodo:[],time=mode==='quinzenal'?`Movimentações nos últimos ${num(r.periodo?.dias)||15} dias`:'Estado atual dos registros';
 const rich=u.html?`<div class="po-report-note-rich">${u.html}</div>`:text?`<div class="po-report-note-rich">${text.split(/\n{2,}/).map(p=>`<p>${E(p)}</p>`).join('')}</div>`:'<p>Nenhuma atualização registrada no Histórico de atualizações.</p>';
 return `<section class="po-report-paper" data-report-page="4">${banner(4,'Registro do responsável',r)}<div class="po-report-section-heading po-report-large-heading"><div><span class="po-report-overline">Histórico de atualizações</span><h2>Registro do responsável</h2></div><small>${E(poReportDateTime(u))}</small></div><div class="po-report-note-layout"><aside><div class="po-report-note-label">ÚLTIMA ATUALIZAÇÃO</div><strong>${E(u.titulo||'Atualização do projeto')}</strong><span>${E(poReportDateTime(u))}</span><span>${E(u.tipo||'Registro')}</span></aside><div class="po-report-note-text">${rich}</div></div><div class="po-report-note-bottom"><section class="po-report-facts"><div class="po-report-list-title"><h3>Leitura executiva</h3></div>${facts.map(f=>`<div class="po-report-fact"><span aria-hidden="true">✓</span><p>${E(f)}</p></div>`).join('')}</section><section class="po-report-facts"><div class="po-report-list-title"><h3>${E(time)}</h3></div>${(mode==='quinzenal'&&movements.length)? movements.map(x=>`<div class="po-report-fact"><span aria-hidden="true">•</span><p>${E(x)}</p></div>`).join(''):`<p class="po-report-muted">${mode==='quinzenal'?'Nenhuma movimentação estruturada identificada no período.':'Visão consolidada na data de referência.'}</p>`}</section></div>${pageFoot(r,4)}</section>`;
}
function renderDocument(data,mode='quinzenal') {const c=sections(data);return `<div class="po-report-document" data-report-build="${VERSION}" data-report-mode="${E(mode)}">${pageOverview(c,mode)}${pagePlan(c)}${pageAttention(c)}${pageNote(c,mode)}</div>`}
function toText(data,mode){
 const c=sections(data),r=c.r,u=poReportUpdate(c),lines=[
  'PULSEOS — REPORT EXECUTIVO',r.projeto||'Projeto',
  `Referência: ${datePt(r.periodo?.fim)}`,`Período: ${datePt(r.periodo?.inicio)} a ${datePt(r.periodo?.fim)}`,
  `Situação: ${r.saude?.geral?.label||'Não informado'}`,'',
  'VISÃO EXECUTIVA',...summary(c).map(x=>'• '+x),'',
  'PLANO EM ABERTO',...c.pending.map(x=>`• [${x.id}] ${x.marco} — ${x.status||'A fazer'} — ${datePt(x.data_fim)}`),'',
  'RISCOS ATIVOS',...((r.riscos||[]).map(x=>`• ${x.criticidade||'Risco'}: ${x.risco}${x.responsavel?' — '+x.responsavel:''}`)),'',
  'PENDÊNCIAS EM ATENÇÃO',...((r.pendencias_atencao||[]).map(x=>`• ${x.descricao} — ${x.motivo||'Atenção'} — ${datePt(x.prazo)}`)),'',
  'DECISÕES PENDENTES',...((r.decisoes||[]).map(x=>`• ${x.decisao||'Decisão'}`)),'',
  'REPLANEJAMENTOS DO PERÍODO',...((r.replanejamentos_periodo||[]).map(x=>`• ${x.marco||'Entrega'}: ${datePt(x.data_anterior)} → ${datePt(x.data_nova)} — ${x.justificativa||'Sem justificativa'}`)),'',
  `MOVIMENTAÇÕES (${num(r.periodo?.dias)||15} DIAS)`,...((mode==='quinzenal'?r.evolucao_periodo:[])||[]).map(x=>'• '+x),'',
  `REGISTRO DO RESPONSÁVEL — ${poReportDateTime(u)}`,u.titulo||'Atualização do projeto',txt(u.texto||'Sem atualização registrada.')
 ];return lines.join('\n');
}
async function get(url){const r=await fetch(url,{headers:{Accept:'application/json'},credentials:'same-origin',cache:'no-store'});const s=await r.text();let d={};try{d=s?JSON.parse(s):{}}catch(_){throw Error('Resposta inválida do servidor.')}if(!r.ok)throw Error(d.detail||d.erro||`Erro HTTP ${r.status}`);return d}
async function fetchReport(id,days){const [report,marcos,history]=await Promise.allSettled([get(`/api/acompanhamentos/${id}/report-executivo?dias=${days}`),get(`/api/acompanhamentos/${id}/marcos`),get(`/api/acompanhamentos/${id}/historico-detalhe`)]);if(report.status==='rejected')throw report.reason;const fromDatabase=history.status==='fulfilled'?poReportLatestHistory(history.value?.item?.descricao):null;return {report:report.value,marcos:marcos.status==='fulfilled'?(marcos.value.items||[]):[],marcosUnavailable:marcos.status==='rejected',latestHistory:fromDatabase||poReportResolveHistory(report.value,id)}}
const state={id:0,days:15,mode:'quinzenal',data:null,open:false,loading:false,request:0};
// O Chrome/Edge usa o título do documento como sugestão de nome para Salvar como PDF.
let reportOriginalTitle=null;
function reportPdfName(project,now=new Date()){
 const name=String(project||'Projeto').normalize('NFC')
  .replace(/[<>:"/\\|?*\x00-\x1f\x7f]/g,'-')
  .replace(/\s+/g,' ').trim().replace(/[. ]+$/g,'').slice(0,140).trim().replace(/[. ]+$/g,'')||'Projeto';
 const day=String(now.getDate()).padStart(2,'0');
 const month=String(now.getMonth()+1).padStart(2,'0');
 return `Status Report - ${name} - ${now.getFullYear()}-${month}-${day}`;
}
function prepareReportPrintTitle(){
 if(!state.open||!state.data||state.loading)return;
 if(reportOriginalTitle===null)reportOriginalTitle=document.title;
 document.title=reportPdfName(state.data.report?.projeto);
}
function restoreReportTitle(){
 if(reportOriginalTitle!==null){document.title=reportOriginalTitle;reportOriginalTitle=null;}
}

function ensureModal(){if(byId('pulseExecReportV4228'))return byId('pulseExecReportV4228');document.body.insertAdjacentHTML('beforeend',`<div id="pulseExecReportV4228" class="pulse-report-modal" aria-hidden="true"><div class="pulse-report-overlay" data-report-close></div><div class="pulse-report-frame" role="dialog" aria-modal="true" aria-label="Status Report Executivo"><div class="pulse-report-topbar"><div class="pulse-report-titlebox"><strong>Report Executivo</strong><span id="poReportProjectName">PulseOS · Projetos</span></div><div class="pulse-report-actions"><div class="pulse-report-modes" role="group" aria-label="Tipo do report"><button type="button" data-po-mode="quinzenal" class="active">Report quinzenal</button><button type="button" data-po-mode="atual">Visão atual</button></div><label class="pulse-report-days">Período <select id="poReportDays"><option value="7">7 dias</option><option value="15" selected>15 dias</option><option value="30">30 dias</option></select></label><button type="button" class="po-action-btn" id="poCopyReport">Copiar</button><button type="button" class="po-action-btn primary" id="poPrintReport">Imprimir / PDF</button><button type="button" class="po-action-btn" data-report-close aria-label="Fechar report">✕</button></div></div><div class="pulse-report-frame-body" id="poReportContent"><div class="po-report-loading">Carregando dados do projeto...</div></div></div></div>`);
 const modal=byId('pulseExecReportV4228');modal.addEventListener('click',e=>{if(e.target.closest('[data-report-close]'))close();const mode=e.target.closest('[data-po-mode]');if(mode){state.mode=mode.dataset.poMode;draw();}});
 byId('poReportDays').addEventListener('change',async e=>{state.days=Number(e.target.value)||15;await reload();});
 byId('poPrintReport').addEventListener('click',()=>{if(!state.data||state.loading)return;prepareReportPrintTitle();document.body.classList.add('pulse-report-print-active');try{window.print();}catch(e){document.body.classList.remove('pulse-report-print-active');restoreReportTitle();throw e;}});
 window.addEventListener('beforeprint',prepareReportPrintTitle);
 window.addEventListener('afterprint',()=>{document.body.classList.remove('pulse-report-print-active');restoreReportTitle();});
 byId('poCopyReport').addEventListener('click',async()=>{if(!state.data)return;let copied=false;try{await navigator.clipboard.writeText(toText(state.data,state.mode));copied=true}catch(e){console.warn('Cópia não disponível:',e)}byId('poCopyReport').textContent=copied?'Copiado ✓':'Cópia indisponível';setTimeout(()=>{if(byId('poCopyReport'))byId('poCopyReport').textContent='Copiar'},1800)});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'&&state.open)close()});return modal;
}
function close(){const modal=byId('pulseExecReportV4228');if(modal){modal.classList.remove('open');modal.setAttribute('aria-hidden','true')}state.open=false;document.body.classList.remove('pulse-report-print-active');restoreReportTitle();}
function draw(){const modal=ensureModal();modal.querySelectorAll('[data-po-mode]').forEach(b=>b.classList.toggle('active',b.dataset.poMode===state.mode));byId('poReportDays').value=String(state.days);if(!state.data)return;byId('poReportProjectName').textContent=state.data.report?.projeto||'Projeto';byId('poReportContent').innerHTML=`${state.data.marcosUnavailable?'<p class="po-report-warning">Não foi possível carregar a relação de marcos. A escala temporal e a execução estão indisponíveis nesta visualização.</p>':''}${renderDocument(state.data,state.mode)}`}
async function reload(){if(!state.id)return;const req=++state.request;const content=byId('poReportContent');if(content)content.innerHTML='<div class="po-report-loading">Atualizando report...</div>';state.loading=true;try{const data=await fetchReport(state.id,state.days);if(req!==state.request)return;state.data=data;draw()}catch(e){if(req!==state.request)return;state.data=null;if(content)content.innerHTML=`<div class="po-report-error">Não foi possível carregar o report: ${E(e.message||'Erro inesperado.')}</div>`}finally{if(req===state.request){state.loading=false;prepareReportPrintTitle();}}}
async function open(id){const selected=Number(id||window.__ACOMP_SELECTED_ID||window.AE_CURRENT_ACOMPANHAMENTO?.id||0);if(!selected)throw Error('Selecione um projeto antes de abrir o report.');state.id=selected;state.days=15;state.mode='quinzenal';const modal=ensureModal();state.open=true;modal.classList.add('open');modal.setAttribute('aria-hidden','false');await reload();}
window.PulseOS_ReportV4228={open,close,renderDocument,sections,summary,toText,parseLatestHistory:poReportLatestHistory,version:VERSION};
})();

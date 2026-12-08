(function(){
'use strict';
const $=(s,r=document)=>r.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,m=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
const fmt=d=>/^\d{4}-\d{2}-\d{2}/.test(d||'')?d.slice(0,10).split('-').reverse().join('/'):'Sem prazo';
const groups=[['visao','Visão geral'],['entregas','Entregas e pendências'],['governanca','Governança'],['historico','Histórico']];
let currentProject=0;
function select(key,focus=false){
 if(!groups.some(g=>g[0]===key))key='visao';
 document.querySelectorAll('[data-product-panel]').forEach(el=>el.hidden=el.dataset.productPanel!==key);
 document.querySelectorAll('[data-product-tab]').forEach(el=>{const active=el.dataset.productTab===key;el.setAttribute('aria-selected',String(active));el.tabIndex=active?0:-1;if(active&&focus)el.focus();});
 try{sessionStorage.setItem('pulse-product-tab:'+currentProject,key)}catch(e){}
}
function organize(){
 const body=$('.acomp-detail>div');if(!body||$('#productDetailTabs'))return;
 currentProject=Number(window.__ACOMP_SELECTED_ID||0);
 $('.ae-main')?.classList.add('product-detail');
 const overview=body.firstElementChild;
 const slots={visao:[overview,$('#healthSection'),$('#focalPointsSection')],entregas:[$('#milestonesSection'),$('#pendingSection')],governanca:[$('#risksSection'),$('#decisionsSection'),$('#dependenciesSection')],historico:[$('.acomp-history-panel-v3')]};
 const summary=document.createElement('section');summary.id='productSummary';summary.className='product-summary';summary.setAttribute('aria-live','polite');summary.innerHTML='<span class="product-eyebrow">VISÃO EXECUTIVA</span><p>Calculando a situação do projeto…</p>';
 const tabs=document.createElement('nav');tabs.id='productDetailTabs';tabs.className='product-detail-tabs';tabs.setAttribute('aria-label','Seções do projeto');tabs.setAttribute('role','tablist');
 tabs.innerHTML=groups.map(([key,label],i)=>`<button type="button" role="tab" id="productTab-${key}" data-product-tab="${key}" aria-controls="productPanel-${key}" aria-selected="${i===0}" tabindex="${i===0?0:-1}">${label}</button>`).join('');
 body.prepend(summary,tabs);
 groups.forEach(([key])=>{const panel=document.createElement('section');panel.id='productPanel-'+key;panel.dataset.productPanel=key;panel.className='product-pane';panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby','productTab-'+key);slots[key].filter(Boolean).forEach(el=>panel.appendChild(el));body.appendChild(panel);});
 tabs.addEventListener('click',e=>{const b=e.target.closest('[data-product-tab]');if(b)select(b.dataset.productTab)});
 tabs.addEventListener('keydown',e=>{if(!['ArrowLeft','ArrowRight','Home','End'].includes(e.key))return;const buttons=[...tabs.querySelectorAll('button')];let i=buttons.indexOf(document.activeElement);if(i<0)return;e.preventDefault();i=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;select(buttons[i].dataset.productTab,true);});
 let saved='visao';try{saved=sessionStorage.getItem('pulse-product-tab:'+currentProject)||'visao'}catch(e){}select(saved);
}
async function summary(id,provided){
 const slot=$('#productSummary');if(!slot)return;
 try{
  let d=provided;if(!d){const r=await fetch(`/api/acompanhamentos/${id}/saude`,{cache:'no-store'});if(!r.ok)throw new Error('Não foi possível atualizar a síntese.');d=await r.json();}
  if(Number(window.__ACOMP_SELECTED_ID)!==Number(id)||!slot.isConnected)return;
  const k=d.indicadores||{},g=d.geral||{},next=d.proximo_marco;
  const cards=[['Saúde geral',g.label,g.detail,g.nivel],['Próxima entrega',next?.marco||'Ainda não definida',next?fmt(next.data_fim):'Cadastre uma entrega com prazo.','neutro'],['Pendências abertas',String(k.pendencias_abertas||0),`${k.pendencias_atrasadas||0} com prazo vencido`,k.pendencias_atrasadas?'critico':'neutro'],['Decisões aguardadas',String(k.decisoes_pendentes||0),`${k.decisoes_vencidas||0} com prazo vencido`,k.decisoes_vencidas?'critico':'neutro']];
  slot.innerHTML=`<div class="product-summary-heading"><div><span class="product-eyebrow">VISÃO EXECUTIVA</span><h2>O que precisa da sua atenção</h2></div><span class="product-live">Dados consultados agora</span></div><div class="product-summary-grid">${cards.map(([label,value,detail,tone])=>`<article class="product-summary-card ${esc(tone)}"><span>${esc(label)}</span><strong>${esc(value)}</strong><small>${esc(detail)}</small></article>`).join('')}</div><div class="product-summary-foot"><p>${d.cobertura?(d.cobertura.avaliavel?'A saúde considera prazo, pendências, riscos, decisões, dependências e atualização.':'Planejamento incompleto. Os alertas existentes continuam visíveis; ainda não há base para classificar o projeto como saudável.'):'Indicadores calculados a partir dos registros de entregas, pendências, riscos, decisões e atualização.'}</p><button class="btn small" type="button" data-product-action="${k.decisoes_vencidas||k.riscos_altos?'governanca':'entregas'}">${k.decisoes_vencidas||k.riscos_altos?'Ver governança':'Ver entregas e pendências'} →</button></div>`;
  slot.querySelector('[data-product-action]').onclick=e=>select(e.currentTarget.dataset.productAction);
 }catch(e){slot.innerHTML='<p>Não foi possível consultar a síntese.</p><button class="btn small" id="productRetry">Tentar novamente</button>';$('#productRetry',slot).onclick=()=>summary(id);}
}
/* V4236: os assets de abas existiam no GitHub, mas nao eram carregados
   ou inicializados. Vincula a navegacao ao ciclo de vida da pagina, sem
   alterar estado de projetos ou reimplementar os paineis de trabalho. */
let mainObserved=null;
let scheduled=false;
const mainObserver=new MutationObserver(scheduleRefresh);
const appObserver=new MutationObserver(bindMain);
function scheduleRefresh(){
 if(scheduled)return;
 scheduled=true;
 requestAnimationFrame(()=>{
  scheduled=false;
  const main=$('.ae-main');
  if(!main)return;
  const detail=$('.acomp-detail>div',main);
  if(!detail){main.classList.remove('product-detail');return;}
  if($('#productDetailTabs',main))return;
  const id=Number(window.__ACOMP_SELECTED_ID||0);
  organize();
  const summarySlot=$('#productSummary',main);
  if(summarySlot&&id>0){
   // O modulo Saude envia sua propria resposta a PulseProduct.summary.
   // A consulta de fallback ocorre somente se o resumo nao foi preenchido.
   setTimeout(()=>{
    if(summarySlot.isConnected&&Number(window.__ACOMP_SELECTED_ID||0)===id
        &&summarySlot.textContent.includes('Calculando a situação do projeto'))summary(id);
   },2600);
  }
 });
}
function bindMain(){
 const main=$('.ae-main');
 if(main&&main!==mainObserved){
  mainObserver.disconnect();
  mainObserver.observe(main,{childList:true});
  mainObserved=main;
 }
 scheduleRefresh();
}
function start(){
 const app=$('#app')||document.body;
 // O shell e renderizado pelo AcompanhamentosApp.load() depois que os
 // scripts de pagina forem carregados; detectar a criacao de .ae-main.
 appObserver.observe(app,{childList:true});
 bindMain();
}
window.PulseProduct={organize,summary,select};
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});
else start();
})();

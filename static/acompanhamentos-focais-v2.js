(function(){
  'use strict';
  const BUILD = '3941-pontos-focais-v2-ux';
  window.AE_FOCAIS_V2_BUILD_VERSION = BUILD;

  const $ = (s, r=document) => r.querySelector(s);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, m => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[m]));
  const clean = (s) => String(s || '').trim();
  let state = { key: '', items: [], editingId: 0, collapsed: false, busy: false, lastRender: 0 };


  function injectStyle(){
    if (document.getElementById('focaisV2UxStyle')) return;
    const css = `
      #focaisV2Section .focais-v2-form{padding:14px 16px;margin-bottom:14px;}
      #focaisV2Section .focais-v2-form .acomp-focus-form-row{
        display:grid;
        grid-template-columns:minmax(220px,1.25fr) minmax(170px,.95fr) minmax(240px,1.1fr) minmax(190px,.9fr) 132px;
        gap:12px;
        align-items:end;
      }
      #focaisV2Section .focais-v2-form label{min-width:0;}
      #focaisV2Section .focais-v2-form input{height:42px;box-sizing:border-box;}
      #focaisV2Section .focais-v2-form-actions{display:flex;align-items:end;justify-content:flex-end;gap:8px;min-width:132px;}
      #focaisV2Section .focais-v2-form-actions .mini-action{width:100%;height:42px;white-space:nowrap;}
      #focaisV2Section .focais-v2-form-actions #cancelFocaisV2Btn{width:auto;min-width:90px;}
      #focaisV2Section .focais-v2-row{
        grid-template-columns:minmax(190px,1.15fr) minmax(160px,.9fr) minmax(220px,1.05fr) minmax(190px,.95fr) auto;
      }
      @media(max-width:1200px){
        #focaisV2Section .focais-v2-form .acomp-focus-form-row{grid-template-columns:1fr 1fr;}
        #focaisV2Section .focais-v2-form-actions{grid-column:1 / -1;justify-content:flex-end;}
        #focaisV2Section .focais-v2-form-actions .mini-action{width:auto;min-width:150px;}
      }
      @media(max-width:760px){
        #focaisV2Section .focais-v2-form .acomp-focus-form-row{grid-template-columns:1fr;}
        #focaisV2Section .focais-v2-form-actions{justify-content:stretch;}
        #focaisV2Section .focais-v2-form-actions .mini-action{width:100%;}
      }
    `;
    const tag = document.createElement('style');
    tag.id = 'focaisV2UxStyle';
    tag.textContent = css;
    document.head.appendChild(tag);
  }

  function currentAcomp(){
    const it = window.__ACOMP_SELECTED || window.AE_CURRENT_ACOMPANHAMENTO || null;
    if (!it) return null;
    const id = Number(it.atividade_id || it.id || window.__ACOMP_SELECTED_ID || 0);
    if (!Number.isFinite(id) || id <= 0) return null;
    return {
      id,
      projeto: clean(it.projeto || it.project || ''),
      titulo: clean(it.titulo || it.title || it.nome || it.projeto || '')
    };
  }

  function keyOf(acomp){ return acomp ? [acomp.id, acomp.projeto, acomp.titulo].join('|') : ''; }

  async function api(url, opts){
    const r = await fetch(url, Object.assign({ cache: 'no-store' }, opts || {}));
    const txt = await r.text();
    let data = {};
    try { data = txt ? JSON.parse(txt) : {}; } catch (_) { data = { detail: txt }; }
    if (!r.ok || data.ok === false) {
      const detail = data.detail || data.erro || data.message || txt || r.statusText;
      throw new Error(typeof detail === 'string' ? detail : JSON.stringify(detail));
    }
    return data;
  }

  function isFocusInside(){
    const root = $('#focaisV2Section') || $('#focalPointsSection');
    return !!(root && document.activeElement && root.contains(document.activeElement));
  }

  function ensureHost(){
    let host = $('#focalPointsSection');
    const pending = $('#pendingSection');
    if (!host) {
      host = document.createElement('div');
      host.id = 'focalPointsSection';
      if (pending && pending.parentNode) pending.parentNode.insertBefore(host, pending);
      else {
        const hist = Array.from(document.querySelectorAll('section.panel h2')).find(h => /hist[oó]rico/i.test(h.textContent || ''));
        const panel = hist && hist.closest('section.panel');
        if (panel && panel.parentNode) panel.parentNode.insertBefore(host, panel);
      }
    }
    return host;
  }

  function render(acomp){
    injectStyle();
    const host = ensureHost();
    if (!host || !acomp) return;
    const items = state.items || [];
    const editing = Number(state.editingId || 0);
    const cur = editing ? items.find(x => Number(x.id) === editing) : null;
    const collapsed = !!state.collapsed;
    const icon = collapsed ? '▾' : '▴';
    const label = collapsed ? 'Expandir' : 'Recolher';
    host.innerHTML = `
      <section class="panel acomp-focus-panel focais-v2-panel ${collapsed ? 'is-collapsed' : 'is-expanded'}" id="focaisV2Section" data-build="${BUILD}">
        <div class="panel-body">
          <div class="acomp-focus-headline">
            <button class="acomp-focus-title" id="toggleFocaisV2Btn" type="button" aria-expanded="${collapsed ? 'false' : 'true'}">
              <span class="acomp-focus-toggle-icon">${icon}</span>
              <span>
                <h2>Pontos focais do projeto</h2>
                <p class="acomp-detail-help">Cadastre os pontos focais com nome, área, contato e observação. Este módulo usa banco próprio e não depende do cadastro antigo.</p>
              </span>
            </button>
            <div class="acomp-focus-head-actions">
              <div class="acomp-focus-counter"><strong>${items.length}</strong><span>pessoa(s) no projeto</span></div>
              <button class="mini-action" id="toggleFocaisV2BtnAlt" type="button">${label}</button>
            </div>
          </div>
          ${collapsed ? '<div class="acomp-focus-collapsed-note">Módulo recolhido. Clique em Expandir para ver, editar ou incluir pontos focais.</div>' : `
            <div class="acomp-focus-form focais-v2-form">
              <div class="acomp-focus-form-row">
                <label><span>Nome</span><input id="focaisV2Nome" autocomplete="off" placeholder="Nome do ponto focal" value="${esc(cur && cur.nome || '')}"></label>
                <label><span>Área</span><input id="focaisV2Area" autocomplete="off" placeholder="Área / time" value="${esc(cur && cur.area || '')}"></label>
                <label><span>Contato</span><input id="focaisV2Contato" autocomplete="off" placeholder="E-mail, ramal ou telefone" value="${esc(cur && cur.contato || '')}"></label>
                <label><span>Observação</span><input id="focaisV2Obs" autocomplete="off" placeholder="Observação opcional" value="${esc(cur && cur.observacao || '')}"></label>
                <div class="acomp-focus-form-actions">
                  <button class="mini-action primary" id="saveFocaisV2Btn" type="button">${editing ? 'Salvar' : '+ Adicionar'}</button>
                  <button class="mini-action" id="cancelFocaisV2Btn" type="button" ${editing ? '' : 'style="display:none"'}>Cancelar</button>
                </div>
              </div>
            </div>
            <div class="acomp-focus-table-wrap">
              ${items.length ? items.map(item => `
                <div class="acomp-focus-row focais-v2-row" data-focal-v2-id="${Number(item.id || 0)}">
                  <div><span class="acomp-section-label">Nome</span><strong>${esc(item.nome)}</strong></div>
                  <div><span class="acomp-section-label">Área</span><strong>${esc(item.area || 'Não informado')}</strong></div>
                  <div><span class="acomp-section-label">Contato</span><span>${esc(item.contato || 'Não informado')}</span></div>
                  <div><span class="acomp-section-label">Observação</span><span>${esc(item.observacao || '-')}</span></div>
                  <div class="acomp-focus-row-actions">
                    <button class="mini-action" type="button" data-focais-v2-edit="${Number(item.id || 0)}">Editar</button>
                    <button class="mini-action danger" type="button" data-focais-v2-delete="${Number(item.id || 0)}">Excluir</button>
                  </div>
                </div>`).join('') : '<div class="empty">Nenhum ponto focal cadastrado.</div>'}
            </div>`}
        </div>
      </section>`;
    bind(acomp);
  }

  function bind(acomp){
    $('#toggleFocaisV2Btn')?.addEventListener('click', () => { state.collapsed = !state.collapsed; render(acomp); });
    $('#toggleFocaisV2BtnAlt')?.addEventListener('click', () => { state.collapsed = !state.collapsed; render(acomp); });
    $('#cancelFocaisV2Btn')?.addEventListener('click', () => { state.editingId = 0; render(acomp); });
    $('#saveFocaisV2Btn')?.addEventListener('click', () => save(acomp));
    document.querySelectorAll('[data-focais-v2-edit]').forEach(btn => {
      btn.addEventListener('click', () => { state.editingId = Number(btn.dataset.focaisV2Edit || 0); render(acomp); setTimeout(() => $('#focaisV2Nome')?.focus(), 30); });
    });
    document.querySelectorAll('[data-focais-v2-delete]').forEach(btn => {
      btn.addEventListener('click', () => remove(Number(btn.dataset.focaisV2Delete || 0), acomp));
    });
  }

  async function load(acomp, force){
    if (!acomp) acomp = currentAcomp();
    if (!acomp) return;
    const key = keyOf(acomp);
    if (!force && key === state.key && state.items.length && Date.now() - state.lastRender < 1500) {
      render(acomp); return;
    }
    state.key = key;
    const q = new URLSearchParams({ acompanhamento_id: String(acomp.id), projeto_ref: acomp.projeto || '', titulo_ref: acomp.titulo || '' });
    try {
      const res = window.AE_takeAcompanhamentoDashboardSection?.(Number(acomp.id||0),'pontos_focais') || await api('/api/acompanhamentos/pontos-focais-v2?' + q.toString());
      state.items = Array.isArray(res.items) ? res.items : [];
    } catch (e) {
      console.error('Falha ao carregar pontos focais v2:', e);
      state.items = [];
    }
    state.lastRender = Date.now();
    render(acomp);
  }

  async function save(acomp){
    if (state.busy) return;
    const nome = clean($('#focaisV2Nome')?.value);
    if (!nome) { alert('Informe o nome do ponto focal.'); $('#focaisV2Nome')?.focus(); return; }
    state.busy = true;
    const btn = $('#saveFocaisV2Btn');
    const oldText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = 'Salvando...'; }
    try {
      window.AE_invalidateAcompanhamentoDashboard?.(Number(acomp.id||0));
      await api('/api/acompanhamentos/pontos-focais-v2', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id: Number(state.editingId || 0),
          acompanhamento_id: acomp.id,
          projeto_ref: acomp.projeto,
          titulo_ref: acomp.titulo,
          nome,
          area: clean($('#focaisV2Area')?.value),
          contato: clean($('#focaisV2Contato')?.value),
          observacao: clean($('#focaisV2Obs')?.value)
        })
      });
      state.editingId = 0;
      await load(acomp, true);
    } catch (e) {
      alert('Não foi possível salvar o ponto focal: ' + (e && e.message ? e.message : e));
    } finally {
      state.busy = false;
      if (btn) { btn.disabled = false; btn.textContent = oldText || '+ Adicionar'; }
    }
  }

  async function remove(id, acomp){
    if (!id) return;
    if (!confirm('Deseja excluir este ponto focal?')) return;
    try {
      await api('/api/acompanhamentos/pontos-focais-v2/' + encodeURIComponent(id), { method: 'DELETE' });
      if (Number(state.editingId || 0) === Number(id)) state.editingId = 0;
      await load(acomp, true);
    } catch (e) {
      alert('Não foi possível excluir o ponto focal: ' + (e && e.message ? e.message : e));
    }
  }

  // Build 3992: sem polling de 1 segundo. O detalhe chama o modulo
  // somente quando necessario, reduzindo varreduras de DOM e requests.

  window.AE_renderPontosFocaisV2 = function(){ return load(currentAcomp(), true); };
  window.AE_FOCAIS_V2_STATE = state;

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => { if (currentAcomp()) load(currentAcomp(), true); }, {once:true});
  } else if (currentAcomp()) {
    load(currentAcomp(), true);
  }
})();

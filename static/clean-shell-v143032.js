(function(){
  const path = window.location.pathname;
  if(path === '/login' || document.querySelector('.app .rail')) return;

  const current = path.includes('metricas') ? 'metricas' : path.includes('pautas') ? 'pautas' : path.includes('reprogramacoes') ? 'reprogramacoes' : 'home';
  document.body.classList.add('clean-has-global-rail','jackeline-aurora-ui');
  if(current === 'pautas') document.body.classList.add('clean-pautas-page');
  if(current === 'reprogramacoes') document.body.classList.add('clean-reprogramacoes-page');

  const nav = [
    ['home','/','A','Agenda'],
    ['metricas','/metricas','M','Métricas'],
    ['pautas','/pautas','C','Caderno Executivo'],
    ['reprogramacoes','/reprogramacoes','R','Reprogramações']
  ];

  const rail = document.createElement('aside');
  rail.className = 'clean-global-rail';
  rail.innerHTML = `
    <div class="clean-global-brand ux-brand-shell" aria-label="Jackeline — Assistente de Projetos"></div>
    <div class="clean-global-section-title ux-section-title">Navegação</div>
    <nav class="clean-global-nav ux-nav-shell" aria-label="Navegação principal">
      ${nav.map(([key,href,glyph,label])=>`<a href="${href}" class="${current===key?'active':''}"><span class="ux-nav-glyph">${glyph}</span><span>${label}</span></a>`).join('')}
      <button type="button" class="clean-nav-button ux-nav-button" data-clean-refresh><span class="ux-nav-glyph">↻</span><span>Atualizar dados</span></button>
    </nav>
    <div class="clean-global-card ux-rail-card">
      <div class="card-title-row"><b>Atalhos rápidos</b><small>Acesso direto</small></div>
      <div class="clean-global-shortcuts ux-shortcuts">
        <a href="mailto:" title="Abrir nova mensagem de e-mail"><span class="ux-shortcut-glyph">✉</span><span>Novo e-mail</span></a>
        <a href="https://teams.microsoft.com/" target="_blank" rel="noopener"><span class="ux-shortcut-glyph">T</span><span>Teams</span></a>
        <a href="https://app.clickup.com/" target="_blank" rel="noopener"><span class="ux-shortcut-glyph">C</span><span>ClickUp</span></a>
        <a href="https://dev.azure.com/visum-digital/GTFoods%20-%20Fase%202/_boards/board/t/GTFoods%20-%20Fase%202%20Team/Stories" target="_blank" rel="noopener"><span class="ux-shortcut-glyph">D</span><span>DevOps</span></a>
        <a href="https://app.read.ai/" target="_blank" rel="noopener"><span class="ux-shortcut-glyph">R</span><span>Read.ai</span></a>
        <a href="https://app.tmetric.com/" target="_blank" rel="noopener"><span class="ux-shortcut-glyph">TM</span><span>TMetric</span></a>
      </div>
    </div>
    <div class="clean-global-card ux-rail-card ux-legend">
      <div class="card-title-row"><b>Código visual</b><small>Leitura rápida</small></div>
      <div class="clean-legend-row"><span><i class="clean-dot today"></i> Tarefa do dia</span><span>ciano</span></div>
      <div class="clean-legend-row"><span><i class="clean-dot meeting"></i> Reunião</span><span>violeta</span></div>
      <div class="clean-legend-row"><span><i class="clean-dot late"></i> Atrasada</span><span>coral</span></div>
    </div>
    <a class="clean-global-logout ux-logout" href="/logout">Sair</a>`;
  document.body.prepend(rail);

  const brand = rail.querySelector('.clean-global-brand');
  if(brand){
    brand.innerHTML = `
      <a class="single-product-brand" href="/" aria-label="Jackeline Assistente de Projetos">
        <img src="/static/product-logo.svg?v=2913" alt="Jackeline — Assistente de Projetos" class="single-product-brand-img">
      </a>`;
  }

  const target = document.querySelector('.shell') || document.querySelector('.main') || document.querySelector('main');
  if(target && !target.querySelector('.clean-page-topbar')){
    const topbar = document.createElement('div');
    topbar.className = 'clean-page-topbar';
    const labels = {
      home:['Agenda Executiva','Rotina, tarefas e reuniões em um fluxo de execução claro.'],
      metricas:['Métricas Executivas','Indicadores para leitura rápida da operação e tomada de decisão.'],
      pautas:['Caderno Executivo','Pautas, decisões e memória de reuniões com rastreabilidade.'],
      reprogramacoes:['Reprogramações','Gestão de alterações de prazo, impacto e justificativas.']
    };
    const [label,desc] = labels[current] || labels.home;
    topbar.innerHTML = `<div><strong>${label}</strong><br><span>${desc}</span></div><div class="clean-page-pill">● Online</div>`;
    target.prepend(topbar);
  }

  rail.querySelector('[data-clean-refresh]')?.addEventListener('click', () => {
    const homeRefresh = document.getElementById('refreshBtn');
    if(homeRefresh && typeof homeRefresh.click === 'function'){ homeRefresh.click(); return; }
    window.location.reload();
  });
})();

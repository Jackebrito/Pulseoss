const metricasInicio = document.getElementById("metricasInicio");
const metricasFim = document.getElementById("metricasFim");
const aplicarMetricasBtn = document.getElementById("aplicarMetricasBtn");
const voltarInicioBtn = document.getElementById("voltarInicioBtn");
let volumeWindow = "all";
let ultimoPayloadMetricas = null;

function hojeIso() {
  return new Date().toISOString().slice(0, 10);
}

function somarDiasIso(dataIso, dias) {
  const dt = new Date(`${dataIso}T12:00:00`);
  dt.setDate(dt.getDate() + dias);
  return dt.toISOString().slice(0, 10);
}

function formatarCurto(dataIso) {
  if (!dataIso) return "";
  const [ano, mes, dia] = dataIso.split("-");
  return `${dia}/${mes}`;
}

function formatarDiaSemana(dataIso) {
  if (!dataIso) return "";
  const dt = new Date(`${dataIso}T12:00:00`);
  return dt.toLocaleDateString("pt-BR", { weekday: "short" }).replace(".", "");
}

function setRange(dias) {
  const fim = hojeIso();
  metricasFim.value = fim;
  metricasInicio.value = somarDiasIso(fim, -(dias - 1));
  carregarMetricas();
}

function classeStatus(label = "") {
  const status = String(label).toLowerCase();
  if (status.includes("conclu")) return "status-ok";
  if (status.includes("participei")) return "status-ok";
  if (status.includes("não participei") || status.includes("nao participei") || status.includes("cancel")) return "status-stop";
  if (status.includes("atras")) return "status-warning";
  if (status.includes("organizada") || status.includes("agendada") || status.includes("planejada") || status.includes("outlook")) return "status-info";
  return "status-neutral";
}

function renderHorizontalBars(containerId, itens) {
  const container = document.getElementById(containerId);
  container.innerHTML = "";
  if (!itens.length) {
    container.innerHTML = '<div class="empty-state">Sem dados para o período selecionado.</div>';
    return;
  }
  const max = Math.max(...itens.map(item => Number(item.valor || 0)), 1);
  itens.slice(0, 8).forEach(item => {
    const row = document.createElement("div");
    row.className = "chart-row chart-row-enhanced";
    const width = Math.max(6, (Number(item.valor || 0) / max) * 100);
    row.innerHTML = `
      <div class="chart-row-head"><span>${item.label}</span><strong>${item.valor}</strong></div>
      <div class="chart-track enhanced-track"><div class="chart-fill enhanced-fill" style="width:${width}%"></div></div>
    `;
    container.appendChild(row);
  });
}

function filtrarVolume(itens) {
  if (!Array.isArray(itens)) return [];
  if (volumeWindow === "all") return itens;
  const n = Number(volumeWindow || 7);
  if (!n || itens.length <= n) return itens;
  return itens.slice(-n);
}

function renderVolumePorDia(itens) {
  const container = document.getElementById("chartVolumeDia");
  const resumoContainer = document.getElementById("chartVolumeResumo");
  container.innerHTML = "";
  if (resumoContainer) resumoContainer.innerHTML = "";
  const lista = filtrarVolume(itens || []);
  if (!lista.length) {
    container.innerHTML = '<div class="empty-state">Sem dados para o período selecionado.</div>';
    return;
  }

  const normalizada = lista.map(item => ({
    data: item.data,
    atividades: Number(item.atividades || 0),
    reunioes: Number(item.reunioes_teams || item.reunioes || 0),
    total: Number(item.total || 0)
  }));

  const max = Math.max(...normalizada.map(item => Math.max(item.atividades, item.reunioes, item.total)), 1);
  const totalAtividades = normalizada.reduce((acc, item) => acc + item.atividades, 0);
  const totalReunioes = normalizada.reduce((acc, item) => acc + item.reunioes, 0);
  const diaPico = [...normalizada].sort((a, b) => b.total - a.total)[0];
  const media = normalizada.length ? (normalizada.reduce((acc, item) => acc + item.total, 0) / normalizada.length) : 0;

  if (resumoContainer) {
    resumoContainer.innerHTML = `
      <article class="volume-summary-card">
        <span>Período visível</span>
        <strong>${normalizada.length} dia(s)</strong>
        <small>${formatarCurto(normalizada[0].data)} até ${formatarCurto(normalizada[normalizada.length - 1].data)}</small>
      </article>
      <article class="volume-summary-card">
        <span>Total de atividades</span>
        <strong>${totalAtividades}</strong>
        <small>Média diária: ${(totalAtividades / Math.max(normalizada.length, 1)).toFixed(1)}</small>
      </article>
      <article class="volume-summary-card">
        <span>Total de reuniões</span>
        <strong>${totalReunioes}</strong>
        <small>Média diária: ${(totalReunioes / Math.max(normalizada.length, 1)).toFixed(1)}</small>
      </article>
      <article class="volume-summary-card highlight">
        <span>Dia de maior volume</span>
        <strong>${formatarCurto(diaPico?.data || '')}</strong>
        <small>${diaPico?.total || 0} registro(s) • média geral ${media.toFixed(1)}</small>
      </article>
    `;
  }

  const grid = document.createElement("div");
  grid.className = "volume-days-grid";
  normalizada.forEach(item => {
    const card = document.createElement("article");
    card.className = "volume-day-card";
    const aHeight = Math.max(item.atividades ? 14 : 6, (item.atividades / max) * 100);
    const rHeight = Math.max(item.reunioes ? 14 : 6, (item.reunioes / max) * 100);
    card.innerHTML = `
      <div class="volume-day-head">
        <div>
          <strong>${formatarCurto(item.data)}</strong>
          <span>${formatarDiaSemana(item.data)}</span>
        </div>
        <small>${item.total} total</small>
      </div>
      <div class="volume-day-chart">
        <div class="volume-bar-col">
          <div class="volume-bar-track vertical"><div class="volume-bar-fill activities-fill" style="height:${aHeight}%"></div></div>
          <strong>${item.atividades}</strong>
          <label>Ativ.</label>
        </div>
        <div class="volume-bar-col">
          <div class="volume-bar-track vertical"><div class="volume-bar-fill meetings-fill" style="height:${rHeight}%"></div></div>
          <strong>${item.reunioes}</strong>
          <label>Reun.</label>
        </div>
      </div>
      <div class="volume-day-footer">
        <span>Atividades x Reuniões</span>
        <strong>${item.atividades} / ${item.reunioes}</strong>
      </div>
    `;
    grid.appendChild(card);
  });
  container.appendChild(grid);
}

function renderStatusDistribution(itens, totalGeral = 0) {
  const container = document.getElementById("chartStatus");
  container.innerHTML = "";
  if (!itens.length) {
    container.innerHTML = '<div class="empty-state">Sem dados para o período selecionado.</div>';
    return;
  }
  const lista = [...itens].sort((a, b) => Number(b.valor || 0) - Number(a.valor || 0));
  const total = Number(totalGeral || lista.reduce((acc, item) => acc + Number(item.valor || 0), 0) || 0);
  lista.forEach(item => {
    const valor = Number(item.valor || 0);
    const perc = total ? Math.round((valor / total) * 100) : 0;
    const el = document.createElement("div");
    el.className = `status-dist-item ${classeStatus(item.label)}`;
    el.innerHTML = `
      <div class="status-dist-top">
        <div class="status-dist-label">
          <span class="status-chip ${classeStatus(item.label)}">${item.label}</span>
        </div>
        <div class="status-dist-value"><strong>${valor}</strong><small>${perc}%</small></div>
      </div>
      <div class="status-dist-track"><div class="status-dist-fill ${classeStatus(item.label)}" style="width:${Math.max(6, perc)}%"></div></div>
    `;
    container.appendChild(el);
  });
}

function renderReunioesChart(resumo = {}) {
  const container = document.getElementById("chartReunioes");
  container.innerHTML = "";
  const total = Number(resumo.reunioes || 0);
  const participei = Number(resumo.participei || 0);
  const naoParticipei = Number(resumo.nao_participiei || resumo.nao_participei || 0);
  const pendentes = Math.max(0, total - participei - naoParticipei);
  const taxaParticipacao = total ? Math.round((participei / total) * 100) : 0;
  const taxaNao = total ? Math.round((naoParticipei / total) * 100) : 0;
  const taxaPendente = total ? Math.max(0, 100 - taxaParticipacao - taxaNao) : 0;

  container.innerHTML = `
    <div class="meeting-kpi-grid">
      <article class="meeting-kpi-card total"><span>Total de reuniões</span><strong>${total}</strong></article>
      <article class="meeting-kpi-card success"><span>Participei</span><strong>${participei}</strong><small>${taxaParticipacao}% do período</small></article>
      <article class="meeting-kpi-card danger"><span>Não participei</span><strong>${naoParticipei}</strong><small>${taxaNao}% do período</small></article>
      <article class="meeting-kpi-card neutral"><span>Sem classificação</span><strong>${pendentes}</strong><small>${taxaPendente}% do período</small></article>
    </div>
    <div class="meeting-balance-panel">
      <div class="meeting-balance-head"><strong>Composição das reuniões</strong><span>${total ? `${taxaParticipacao}% de participação` : 'Sem reuniões no período'}</span></div>
      <div class="meeting-balance-track">
        <div class="meeting-balance-fill success" style="width:${taxaParticipacao}%"></div>
        <div class="meeting-balance-fill danger" style="width:${taxaNao}%"></div>
        <div class="meeting-balance-fill neutral" style="width:${taxaPendente}%"></div>
      </div>
      <div class="meeting-balance-legend">
        <span><i class="legend-dot legend-success"></i>Participei</span>
        <span><i class="legend-dot legend-danger"></i>Não participei</span>
        <span><i class="legend-dot legend-neutral"></i>Sem classificação</span>
      </div>
    </div>
  `;
}

function atualizarInsights(dados) {
  const dias = dados.por_dia || [];
  const resumo = dados.resumo || {};
  const media = dias.length ? (dias.reduce((acc, item) => acc + Number(item.total || 0), 0) / dias.length) : 0;
  document.getElementById("insightRitmo").textContent = media >= 6 ? "Agenda intensa" : media >= 3 ? "Agenda equilibrada" : "Agenda leve";
  document.getElementById("insightStatus").textContent = (dados.por_status?.[0]?.label || "Sem status") + (dados.por_status?.[0] ? ` (${dados.por_status[0].valor})` : "");
  const totalReunioes = Number(resumo.reunioes || 0);
  const participei = Number(resumo.participei || 0);
  const taxaParticipacao = totalReunioes ? Math.round((participei / totalReunioes) * 100) : 0;
  document.getElementById("insightReunioes").textContent = totalReunioes ? `${taxaParticipacao}% com participação registrada` : "Sem reuniões no período";
  document.getElementById("insightObservacao").textContent = resumo.outlook_status || "Outlook sincronizado";
}

function aplicarResumo(dados) {
  document.getElementById("mTotal").textContent = dados.resumo?.total || 0;
  document.getElementById("mConcluidas").textContent = dados.resumo?.concluidas || 0;
  document.getElementById("mAtrasadas").textContent = dados.resumo?.atrasadas || 0;
  document.getElementById("mReunioes").textContent = dados.resumo?.reunioes || 0;
  document.getElementById("mParticipei").textContent = dados.resumo?.participei || 0;
  document.getElementById("mNaoParticipei").textContent = dados.resumo?.nao_participiei || dados.resumo?.nao_participei || 0;
  document.getElementById("mPendentes").textContent = dados.resumo?.pendentes || 0;
  document.getElementById("mOutlook").textContent = dados.resumo?.outlook || 0;
}

function renderTudo(dados) {
  ultimoPayloadMetricas = dados;
  aplicarResumo(dados);
  renderVolumePorDia(dados.por_dia || []);
  renderStatusDistribution(dados.por_status || [], dados.resumo?.total || 0);
  renderReunioesChart(dados.resumo || {});
  renderHorizontalBars("chartTipos", dados.por_tipo || []);
  atualizarInsights(dados);
}

async function carregarMetricas() {
  const params = new URLSearchParams({ inicio: metricasInicio.value, fim: metricasFim.value });
  const resposta = await fetch(`/metricas/dados?${params.toString()}`);
  const dados = await resposta.json();
  if (!resposta.ok) {
    alert(dados.detail || "Não foi possível carregar as métricas.");
    return;
  }
  renderTudo(dados);
}

function iniciarMetricas() {
  setRange(7);
  aplicarMetricasBtn.addEventListener("click", carregarMetricas);
  document.querySelectorAll(".metrics-range-btn").forEach(btn => btn.addEventListener("click", () => setRange(Number(btn.dataset.range || 7))));
  voltarInicioBtn.addEventListener("click", () => { window.location.href = "/"; });
}

iniciarMetricas();

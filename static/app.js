const dataFiltro = document.getElementById("dataFiltro");
const miniCalendarLabel = document.getElementById("miniCalendarLabel");
const miniCalendarGrid = document.getElementById("miniCalendarGrid");
const miniPrevMonthBtn = document.getElementById("miniPrevMonthBtn");
const miniNextMonthBtn = document.getElementById("miniNextMonthBtn");
const dataInput = document.getElementById("data");
const recarregarBtn = document.getElementById("recarregarBtn");
const sincronizarOutlookBtn = document.getElementById("sincronizarOutlookBtn");
const listaAtividades = document.getElementById("listaAtividades");
const totalAtividades = document.getElementById("totalAtividades");
const totalConcluidas = document.getElementById("totalConcluidas");
const totalAtrasadas = document.getElementById("totalAtrasadas");
const totalReunioes = document.getElementById("totalReunioes");
const totalParticipei = document.getElementById("totalParticipei");
const totalNaoParticipei = document.getElementById("totalNaoParticipei");
const totalPendentes = document.getElementById("totalPendentes");
const outlookStatus = document.getElementById("outlookStatus");
const abrirMetricasBtn = document.getElementById("abrirMetricasBtn");
const dataSelecionadaTexto = document.getElementById("dataSelecionadaTexto");
const tituloLista = document.getElementById("tituloLista");

const form = document.getElementById("atividadeForm");
const atividadeIdInput = document.getElementById("atividadeId");
const salvarBtn = document.getElementById("salvarBtn");
const limparCamposBtn = document.getElementById("limparCamposBtn");
const cancelarEdicaoBtn = document.getElementById("cancelarEdicaoBtn");
const formMessage = document.getElementById("formMessage");
const formTitulo = document.getElementById("formTitulo");
const atividadeRecorrente = document.getElementById("atividadeRecorrente");
const recorrenciaCampos = document.getElementById("recorrenciaCampos");
const recorrenciaFrequencia = document.getElementById("recorrenciaFrequencia");
const recorrenciaOcorrencias = document.getElementById("recorrenciaOcorrencias");

const atividadeModal = document.getElementById("atividadeModal");
const modalAtividadeForm = document.getElementById("modalAtividadeForm");
const modalAtividadeId = document.getElementById("modalAtividadeId");
const modalModo = document.getElementById("modalModo");
const modalTituloJanela = document.getElementById("modalTituloJanela");
const modalSubtitulo = document.getElementById("modalSubtitulo");
const modalSalvarBtn = document.getElementById("modalSalvarBtn");
const modalCancelarBtn = document.getElementById("modalCancelarBtn");
const fecharModalBtn = document.getElementById("fecharModalBtn");
const modalFormMessage = document.getElementById("modalFormMessage");

const assistenteTexto = document.getElementById("assistenteTexto");
const assistenteAcao = document.getElementById("assistenteAcao");
const assistenteTom = document.getElementById("assistenteTom");
const ajustarTextoBtn = document.getElementById("ajustarTextoBtn");
const assistenteResultado = document.getElementById("assistenteResultado");
const usarTextoBtn = document.getElementById("usarTextoBtn");
const limparAssistenteBtn = document.getElementById("limparAssistenteBtn");
const copiarAssistenteBtn = document.getElementById("copiarAssistenteBtn");
const assistenteStatus = document.getElementById("assistenteStatus");

const briefProximaAgenda = document.getElementById("briefProximaAgenda");
const briefProximaAgendaMeta = document.getElementById("briefProximaAgendaMeta");
const briefCriticidade = document.getElementById("briefCriticidade");
const briefCriticidadeMeta = document.getElementById("briefCriticidadeMeta");
const briefFollowUps = document.getElementById("briefFollowUps");
const briefFollowUpsMeta = document.getElementById("briefFollowUpsMeta");
const briefCapacidade = document.getElementById("briefCapacidade");
const briefCapacidadeMeta = document.getElementById("briefCapacidadeMeta");
const salvarFocoBtn = document.getElementById("salvarFocoBtn");
const focus1 = document.getElementById("focus1");
const focus2 = document.getElementById("focus2");
const focus3 = document.getElementById("focus3");
const focusNotes = document.getElementById("focusNotes");
const focusMessage = document.getElementById("focusMessage");

const FOCUS_STORAGE_KEY = "assistente_projetos_focus_v1";

let atividadesLocaisCache = [];
let reunioesOutlookCache = [];
let atividadesOrdenadasCache = [];
let modoPeriodo = "dia";
let miniCalendarBase = null;

const AGENDA_ORDER_STORAGE_KEY = "assistente_projetos_agenda_order_v1";

function hojeISO() {
  return new Date().toISOString().slice(0, 10);
}

function agendaOrderScopeKey() {
  if (modoPeriodo === "periodo") {
    return `periodo:${inicioFiltro.value || ""}:${fimFiltro.value || ""}`;
  }
  return `dia:${dataFiltro.value || hojeISO()}`;
}

function agendaItemKey(atividade) {
  const fonte = String(atividade?.fonte || "").trim().toLowerCase();
  if (atividade?.outlook_entry_id) return `outlook:${atividade.outlook_entry_id}`;
  if (fonte === "outlook") return `outlook:${atividade.titulo || ""}:${atividade.data || ""}:${atividade.hora_inicio || ""}`;
  return `local:${atividade?.id}`;
}

function carregarOrdemAgenda() {
  try {
    return JSON.parse(localStorage.getItem(AGENDA_ORDER_STORAGE_KEY) || "{}");
  } catch (_error) {
    return {};
  }
}

function salvarOrdemAgenda(ordens) {
  localStorage.setItem(AGENDA_ORDER_STORAGE_KEY, JSON.stringify(ordens));
}

function aplicarOrdemManualAgenda(itens) {
  const ordens = carregarOrdemAgenda();
  const escopo = agendaOrderScopeKey();
  const ordemEscopo = Array.isArray(ordens[escopo]) ? ordens[escopo] : [];
  if (!ordemEscopo.length) return itens;

  const posicoes = new Map(ordemEscopo.map((chave, indice) => [chave, indice]));
  return [...itens].sort((a, b) => {
    const posA = posicoes.has(agendaItemKey(a)) ? posicoes.get(agendaItemKey(a)) : Number.MAX_SAFE_INTEGER;
    const posB = posicoes.has(agendaItemKey(b)) ? posicoes.get(agendaItemKey(b)) : Number.MAX_SAFE_INTEGER;
    if (posA !== posB) return posA - posB;
    return 0;
  });
}

function salvarOrdemManualAgenda(itens) {
  const ordens = carregarOrdemAgenda();
  const escopo = agendaOrderScopeKey();
  ordens[escopo] = itens.map(agendaItemKey).filter(Boolean);
  salvarOrdemAgenda(ordens);
}

function moverCardAgenda(chave, direcao) {
  const indiceAtual = atividadesOrdenadasCache.findIndex((atividade) => agendaItemKey(atividade) === chave);
  if (indiceAtual < 0) return;
  const novoIndice = indiceAtual + direcao;
  if (novoIndice < 0 || novoIndice >= atividadesOrdenadasCache.length) return;
  const novaLista = [...atividadesOrdenadasCache];
  const [item] = novaLista.splice(indiceAtual, 1);
  novaLista.splice(novoIndice, 0, item);
  atividadesOrdenadasCache = novaLista;
  salvarOrdemManualAgenda(atividadesOrdenadasCache);
  renderizarAtividades(atividadesOrdenadasCache);
}

function somarDias(dataISO, quantidade) {
  const dt = new Date(`${dataISO}T12:00:00`);
  dt.setDate(dt.getDate() + quantidade);
  return dt.toISOString().slice(0, 10);
}

function formatarData(dataISO) {
  if (!dataISO) return "";
  const [ano, mes, dia] = dataISO.split("-");
  return `${dia}/${mes}/${ano}`;
}

function inicioSemana(dataISO) {
  const dt = new Date(`${dataISO}T12:00:00`);
  const day = dt.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  dt.setDate(dt.getDate() + diff);
  return dt.toISOString().slice(0, 10);
}

function fimSemana(dataISO) {
  return somarDias(inicioSemana(dataISO), 6);
}

function inicioMes(dataISO) {
  const [ano, mes] = dataISO.split("-");
  return `${ano}-${mes}-01`;
}

function fimMes(dataISO) {
  const [ano, mes] = dataISO.split("-").map(Number);
  const ultimo = new Date(ano, mes, 0).getDate();
  return `${ano}-${String(mes).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;
}

function horarioTexto(atividade) {
  if (atividade.hora_inicio && atividade.hora_fim) return `${atividade.hora_inicio} - ${atividade.hora_fim}`;
  if (atividade.hora_inicio) return atividade.hora_inicio;
  return "Sem horário definido";
}

function dataHoraDestaque(atividade) {
  const data = formatarData(atividade.data);
  const hora = horarioTexto(atividade);
  return `${data} • ${hora}`;
}

function setMensagem(texto, erro = false) {
  formMessage.textContent = texto;
  formMessage.style.color = erro ? "#b42318" : "#16803c";
  if (texto) setTimeout(() => { formMessage.textContent = ""; }, 4500);
}


function obterBaseCalendario() {
  if (miniCalendarBase) return miniCalendarBase;
  const data = dataFiltro?.value || hojeISO();
  const [ano, mes] = data.split("-").map(Number);
  return { ano, mes };
}

function sincronizarCalendarioBaseComData() {
  const data = dataFiltro?.value || hojeISO();
  const [ano, mes] = data.split("-").map(Number);
  miniCalendarBase = { ano, mes };
}

function renderMiniCalendar() {
  if (!miniCalendarGrid || !miniCalendarLabel) return;
  const base = obterBaseCalendario();
  const ano = base.ano;
  const mes = base.mes;
  const primeiroDia = new Date(ano, mes - 1, 1);
  const ultimoDia = new Date(ano, mes, 0);
  const inicioSemana = primeiroDia.getDay();
  const diasNoMes = ultimoDia.getDate();
  const selecionada = dataFiltro?.value || hojeISO();
  const hoje = hojeISO();
  const meses = ["Janeiro","Fevereiro","Março","Abril","Maio","Junho","Julho","Agosto","Setembro","Outubro","Novembro","Dezembro"];
  miniCalendarLabel.textContent = `${meses[mes - 1]} ${ano}`;
  miniCalendarGrid.innerHTML = "";

  for (let i = 0; i < inicioSemana; i += 1) {
    const vazio = document.createElement("span");
    vazio.className = "mini-day empty";
    miniCalendarGrid.appendChild(vazio);
  }

  for (let dia = 1; dia <= diasNoMes; dia += 1) {
    const iso = `${ano}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`;
    const botao = document.createElement("button");
    botao.type = "button";
    botao.className = "mini-day";
    if (iso === selecionada) botao.classList.add("selected");
    if (iso === hoje) botao.classList.add("today");
    botao.textContent = String(dia);
    botao.dataset.date = iso;
    miniCalendarGrid.appendChild(botao);
  }
}

function navegarMiniCalendario(deslocamentoMeses) {
  const base = obterBaseCalendario();
  let ano = base.ano;
  let mes = base.mes + deslocamentoMeses;
  while (mes < 1) { mes += 12; ano -= 1; }
  while (mes > 12) { mes -= 12; ano += 1; }
  miniCalendarBase = { ano, mes };
  renderMiniCalendar();
}

function selecionarDataNoMiniCalendario(dataIso) {
  if (!dataIso) return;
  modoPeriodo = "dia";
  dataFiltro.value = dataIso;
  dataInput.value = dataIso;
  atualizarTabsAtivas(dataIso === hojeISO() ? "hoje" : "");
  sincronizarCalendarioBaseComData();
  renderMiniCalendar();
  carregarAtividades();
}

function montarParametrosBase() {
  const params = new URLSearchParams();
  const data = dataFiltro.value;
  if (modoPeriodo === "semana") {
    params.set("inicio", inicioSemana(data));
    params.set("fim", fimSemana(data));
  } else if (modoPeriodo === "mes") {
    params.set("inicio", inicioMes(data));
    params.set("fim", fimMes(data));
  } else {
    params.set("data", data);
  }
  return params;
}

function atualizarTabsAtivas(origem = "hoje") {
  document.querySelectorAll("button[data-periodo]").forEach((botao) => {
    botao.classList.toggle("active", botao.dataset.periodo === origem);
  });
}

function atualizarTextoPeriodo() {
  const data = dataFiltro.value;
  if (modoPeriodo === "semana") {
    tituloLista.textContent = "Agenda da semana";
    dataSelecionadaTexto.textContent = `Atividades de ${formatarData(inicioSemana(data))} até ${formatarData(fimSemana(data))}`;
  } else if (modoPeriodo === "mes") {
    tituloLista.textContent = "Agenda do mês";
    dataSelecionadaTexto.textContent = `Atividades de ${formatarData(inicioMes(data))} até ${formatarData(fimMes(data))}`;
  } else {
    tituloLista.textContent = "Agenda do dia";
    dataSelecionadaTexto.textContent = `Atividades de ${formatarData(data)}`;
  }
}

async function carregarResumo() {
  const params = new URLSearchParams();
  params.set("data", dataFiltro.value || hojeISO());
  const resposta = await fetch(`/resumo?${params.toString()}`);
  const resumo = await resposta.json();
  totalAtividades.textContent = resumo.total || 0;
  totalConcluidas.textContent = resumo.concluidas || 0;
  totalAtrasadas.textContent = resumo.atrasadas || 0;
  totalReunioes.textContent = resumo.reunioes || 0;
  totalParticipei.textContent = resumo.participei || 0;
  totalNaoParticipei.textContent = resumo.nao_participiei || resumo.nao_participei || 0;
  totalPendentes.textContent = resumo.pendentes || 0;
  outlookStatus.textContent = resumo.outlook_status || "Outlook: sincronização concluída.";
}

function checklistHtml(valor) {
  return "";
}

function renderizarAtividades(atividades) {
  listaAtividades.innerHTML = "";
  if (!atividades.length) {
    listaAtividades.innerHTML = `<div class="empty-state">Nenhuma atividade pendente ou reunião confirmada para este filtro.</div>`;
    return;
  }

  atividades.forEach((atividade, indice) => {
    const card = document.createElement("article");
    const chaveOrdenacao = agendaItemKey(atividade);
    const fonte = String(atividade.fonte || "").trim();
    const isOutlook = fonte.toLowerCase() === "outlook" || Boolean(atividade.outlook_entry_id);
    const isOverdue = Number(atividade.atraso_dias || 0) > 0;
    const badges = [];
    const addBadge = (valor) => {
      const texto = String(valor || "").trim();
      if (!texto) return;
      if (!badges.some((item) => item.toLowerCase() === texto.toLowerCase())) badges.push(texto);
    };
    addBadge(atividade.status || "Planejada");
    addBadge(atividade.prioridade || "Média");
    addBadge(isOutlook ? "Outlook" : (fonte || "Local"));
    if (atividade.recorrente) addBadge(atividade.frequencia_recorrencia || "Recorrente");
    addBadge(atividade.tipo);
    const badgesHtml = badges.map((badge) => `<span class="badge">${badge}</span>`).join("");
    card.className = `activity-card ${isOutlook ? "outlook-card meeting-card" : "task-card"} ${isOverdue ? "overdue-card" : ""}`;
    card.dataset.orderKey = chaveOrdenacao;
    card.innerHTML = `
      <div class="activity-top highlighted-top">
        <div class="activity-title">${atividade.titulo || "Sem título"}</div>
        <div class="activity-time">${dataHoraDestaque(atividade)}</div>
      </div>

      <div class="badges">
        ${badgesHtml}
        ${isOverdue ? `<span class="badge warning">${atividade.atraso_dias} dia(s) de atraso</span>` : ""}
      </div>

      ${atividade.projeto ? `<div class="activity-block"><strong>Projeto / Contexto</strong><div>${atividade.projeto}</div></div>` : ""}
      ${atividade.pessoas ? `<div class="activity-block"><strong>Pessoas envolvidas</strong><div>${atividade.pessoas}</div></div>` : ""}

      <div class="activity-desc emphasis-block">
        <strong>Descrição</strong>
        <div>${atividade.descricao_destacada || "Sem descrição informada."}</div>
      </div>

      ${atividade.proximo_passo ? `<div class="activity-block next-step-block"><strong>Decisão / Próximo passo</strong><div>${atividade.proximo_passo}</div></div>` : ""}
      ${isOverdue ? `<div class="overdue-note">Esta atividade está atrasada há <strong>${atividade.atraso_dias}</strong> dia(s).</div>` : ""}
      ${atividade.objetivo ? `<div class="activity-meta"><strong>Objetivo:</strong> ${atividade.objetivo}</div>` : ""}
      ${atividade.pauta ? `<div class="activity-meta"><strong>Pauta:</strong> ${atividade.pauta.replaceAll("\n", "<br>")}</div>` : ""}

      <div class="activity-actions">
        <div class="reorder-actions" aria-label="Alterar sequência do card">
          <button class="action-button reorder-button" data-action="mover-card-cima" data-order-key="${chaveOrdenacao}" ${indice === 0 ? "disabled" : ""} title="Mover card para cima">↑</button>
          <button class="action-button reorder-button" data-action="mover-card-baixo" data-order-key="${chaveOrdenacao}" ${indice === atividades.length - 1 ? "disabled" : ""} title="Mover card para baixo">↓</button>
        </div>
        ${!isOutlook ? `<button class="action-button edit-button" data-action="editar" data-id="${atividade.id}">Editar</button>` : ""}
        ${!isOutlook ? `<button class="action-button success-button" data-action="concluir" data-id="${atividade.id}">Concluir</button>` : ""}
        ${!isOutlook ? `<button class="action-button warning-button" data-action="reagendar" data-id="${atividade.id}">Reagendar</button>` : ""}
        ${!isOutlook ? `<button class="action-button danger-button" data-action="excluir" data-id="${atividade.id}">Excluir</button>` : ""}
        ${isOutlook ? `<button class="action-button success-button" data-action="participei-outlook" data-entry-id="${encodeURIComponent(atividade.outlook_entry_id || "")}" data-date="${atividade.data || ""}" data-title="${encodeURIComponent(atividade.titulo || "")}" title="Classificar a reunião como participei">Participei</button>` : ""}
        ${isOutlook ? `<button class="action-button danger-button" data-action="nao-participei-outlook" data-entry-id="${encodeURIComponent(atividade.outlook_entry_id || "")}" data-date="${atividade.data || ""}" data-title="${encodeURIComponent(atividade.titulo || "")}" title="Classificar a reunião como não participei">Não participei</button>` : ""}
      </div>`;
    listaAtividades.appendChild(card);
  });
}

async function carregarOutlook() {
  try {
    const resposta = await fetch(`/outlook/reunioes?${montarParametrosBase().toString()}`);
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.detail || "Outlook indisponível.");
    reunioesOutlookCache = dados.reunioes || [];
  } catch (error) {
    reunioesOutlookCache = [];
    outlookStatus.textContent = `Outlook: ${error.message}`;
  }
}

async function carregarAtividades() {
  atualizarTextoPeriodo();
  const resposta = await fetch(`/atividades?${montarParametrosBase().toString()}`);
  atividadesLocaisCache = await resposta.json();
  await carregarOutlook();
  const todas = [...atividadesLocaisCache, ...reunioesOutlookCache].sort((a, b) => {
    const dataA = a.data || "9999-99-99";
    const dataB = b.data || "9999-99-99";
    if (modoPeriodo === "dia") {
      const overdueA = Number(a.atraso_dias || 0) > 0 ? 0 : 1;
      const overdueB = Number(b.atraso_dias || 0) > 0 ? 0 : 1;
      if (overdueA !== overdueB) return overdueA - overdueB;
    }
    const ka = `${dataA} ${a.hora_inicio || "99:99"} ${a.titulo || ""}`;
    const kb = `${dataB} ${b.hora_inicio || "99:99"} ${b.titulo || ""}`;
    return ka.localeCompare(kb);
  });
  atividadesOrdenadasCache = aplicarOrdemManualAgenda(todas);
  renderizarAtividades(atividadesOrdenadasCache);
  await carregarResumo();
  atualizarPainelExecutivo(atividadesOrdenadasCache);
  renderMiniCalendar();
}

function getChecklistSelecionado() {
  return "";
}

function setChecklistSelecionado(valor) {
  return;
}

function valorCampo(id) {
  const campo = document.getElementById(id);
  return campo ? campo.value : "";
}

function payloadFormulario() {
  return {
    data: valorCampo("data"),
    hora_inicio: valorCampo("horaInicio"),
    hora_fim: valorCampo("horaFim"),
    titulo: valorCampo("titulo"),
    tipo: valorCampo("tipo"),
    status: valorCampo("status"),
    prioridade: valorCampo("prioridade"),
    projeto: valorCampo("projeto"),
    pessoas: valorCampo("pessoas"),
    outlook_emails: "",
    descricao: valorCampo("descricao"),
    objetivo: valorCampo("objetivo"),
    pauta: valorCampo("pauta"),
    decisao_esperada: "",
    checklist: "",
    proximo_passo: valorCampo("proximoPasso"),
    recorrente: atividadeRecorrente.checked,
    frequencia_recorrencia: atividadeRecorrente.checked ? recorrenciaFrequencia.value : "",
    ocorrencias_recorrencia: atividadeRecorrente.checked ? Number(recorrenciaOcorrencias.value || 1) : 1,
  };
}

function payloadModalFormulario() {
  return {
    data: valorCampo("modalData"),
    hora_inicio: valorCampo("modalHoraInicio"),
    hora_fim: valorCampo("modalHoraFim"),
    titulo: valorCampo("modalTitulo"),
    tipo: valorCampo("modalTipo"),
    status: valorCampo("modalStatus"),
    prioridade: valorCampo("modalPrioridade"),
    projeto: valorCampo("modalProjeto"),
    pessoas: valorCampo("modalPessoas"),
    outlook_emails: "",
    descricao: valorCampo("modalDescricao"),
    objetivo: valorCampo("modalObjetivo"),
    pauta: valorCampo("modalPauta"),
    decisao_esperada: "",
    checklist: "",
    proximo_passo: valorCampo("modalProximoPasso"),
    recorrente: false,
    frequencia_recorrencia: "",
    ocorrencias_recorrencia: 1,
  };
}

function atualizarBlocoRecorrencia() {
  recorrenciaCampos.classList.toggle("hidden", !atividadeRecorrente.checked);
}

function limparFormulario() {
  form.reset();
  atividadeIdInput.value = "";
  dataInput.value = dataFiltro.value;
  document.getElementById("prioridade").value = "Média";
  document.getElementById("status").value = "Planejada";
  setChecklistSelecionado("");
  atividadeRecorrente.checked = false;
  recorrenciaFrequencia.value = "Semanal";
  recorrenciaOcorrencias.value = 2;
  atualizarBlocoRecorrencia();
  formTitulo.textContent = "Nova atividade";
  salvarBtn.textContent = "Salvar";
  cancelarEdicaoBtn.classList.add("hidden");
}

async function salvarAtividade(event) {
  event.preventDefault();
  const atividadeId = atividadeIdInput.value;
  const payload = payloadFormulario();
  try {
    const resposta = await fetch(atividadeId ? `/atividades/${atividadeId}` : "/atividades", {
      method: atividadeId ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.detail || "Não foi possível salvar a atividade.");
    limparFormulario();
    const msgBase = atividadeId ? "Atividade atualizada com sucesso." : "Atividade salva com sucesso.";
    const msgFinal = !atividadeId && (dados.quantidade || 1) > 1 ? `${msgBase} ${dados.quantidade} ocorrências foram criadas.` : msgBase;
    setMensagem(msgFinal);
    await carregarAtividades();
  } catch (error) {
    setMensagem(error.message, true);
  }
}

function setModalMensagem(texto, erro = false) {
  modalFormMessage.textContent = texto || "";
  modalFormMessage.style.color = erro ? "#b42318" : "#0f7b42";
}

function fecharModalAtividade() {
  atividadeModal.classList.add("hidden");
  document.body.classList.remove("modal-open");
  modalAtividadeForm.reset();
  modalAtividadeId.value = "";
  modalModo.value = "";
  setModalMensagem("");
}

function abrirModalAtividade(atividade, modo = "editar") {
  modalAtividadeForm.reset();
  modalAtividadeId.value = atividade.id;
  modalModo.value = modo;
  document.getElementById("modalTitulo").value = atividade.titulo || "";
  document.getElementById("modalData").value = atividade.data || "";
  document.getElementById("modalHoraInicio").value = atividade.hora_inicio || "";
  document.getElementById("modalHoraFim").value = atividade.hora_fim || "";
  document.getElementById("modalTipo").value = atividade.tipo || "";
  document.getElementById("modalStatus").value = modo === "reagendar" ? "Reagendada" : (atividade.status || "Planejada");
  document.getElementById("modalPrioridade").value = atividade.prioridade || "Média";
  document.getElementById("modalProjeto").value = atividade.projeto || "";
  document.getElementById("modalPessoas").value = atividade.pessoas || "";
  document.getElementById("modalDescricao").value = atividade.descricao || "";
  document.getElementById("modalObjetivo").value = atividade.objetivo || "";
  document.getElementById("modalPauta").value = atividade.pauta || "";
  document.getElementById("modalProximoPasso").value = atividade.proximo_passo || "";

  modalTituloJanela.textContent = modo === "reagendar" ? "Reagendar atividade" : "Editar atividade";
  modalSubtitulo.textContent = modo === "reagendar" ? "Altere a data, horário ou demais informações e salve o reagendamento." : "Ajuste as informações da atividade sem perder a visualização da agenda.";
  modalSalvarBtn.textContent = modo === "reagendar" ? "Salvar reagendamento" : "Salvar alterações";
  setModalMensagem(modo === "reagendar" ? "Altere a data da atividade e salve para concluir o reagendamento." : "");
  atividadeModal.classList.remove("hidden");
  document.body.classList.add("modal-open");
  setTimeout(() => {
    const foco = modo === "reagendar" ? document.getElementById("modalData") : document.getElementById("modalTitulo");
    foco.focus();
  }, 50);
}

async function salvarModalAtividade(event) {
  event.preventDefault();
  const atividadeId = modalAtividadeId.value;
  if (!atividadeId) return;
  try {
    const resposta = await fetch(`/atividades/${atividadeId}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payloadModalFormulario()),
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.detail || "Não foi possível salvar as alterações.");
    fecharModalAtividade();
    setMensagem(modalModo.value === "reagendar" ? "Atividade reagendada com sucesso." : "Atividade atualizada com sucesso.");
    await carregarAtividades();
  } catch (error) {
    setModalMensagem(error.message, true);
  }
}

function iniciarEdicao(id) {
  const atividade = atividadesLocaisCache.find((item) => String(item.id) === String(id));
  if (!atividade) return;
  abrirModalAtividade(atividade, "editar");
}

function reagendarAtividade(id) {
  const atividade = atividadesLocaisCache.find((item) => String(item.id) === String(id));
  if (!atividade) return;
  abrirModalAtividade(atividade, "reagendar");
}

async function manipularAcaoLista(event) {
  const botao = event.target.closest("button");
  if (!botao) return;
  const action = botao.dataset.action;
  const id = botao.dataset.id;

  if (action === "mover-card-cima" || action === "mover-card-baixo") {
    moverCardAgenda(botao.dataset.orderKey || "", action === "mover-card-cima" ? -1 : 1);
    return;
  }

  if (action === "editar") iniciarEdicao(id);
  if (action === "reagendar") reagendarAtividade(id);

  if (action === "concluir") {
    await fetch(`/atividades/${id}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Concluída" }),
    });
    await carregarAtividades();
  }

  if (action === "excluir") {
    if (!confirm("Deseja excluir esta atividade?")) return;
    await fetch(`/atividades/${id}`, { method: "DELETE" });
    await carregarAtividades();
  }

  if (action === "participei-outlook" || action === "nao-participei-outlook") {
    const entryId = decodeURIComponent(botao.dataset.entryId || "");
    const titulo = decodeURIComponent(botao.dataset.title || "");
    const dataReuniao = botao.dataset.date || "";
    if (!entryId) return;
    const classificacao = action === "participei-outlook" ? "Participei" : "Não participei";
    const resposta = await fetch("/outlook/classificar", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry_id: entryId, classificacao: classificacao, data_reuniao: dataReuniao, titulo: titulo }),
    });
    const dados = await resposta.json();
    if (!resposta.ok) {
      alert(dados.detail || "Não foi possível classificar a reunião do Outlook.");
      return;
    }
    await carregarAtividades();
  }

  if (action === "excluir-outlook") {
    const entryId = decodeURIComponent(botao.dataset.entryId || "");
    if (!entryId) return;
    if (!confirm("Deseja excluir esta reunião do Outlook?")) return;
    const resposta = await fetch("/outlook/excluir", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entry_id: entryId }),
    });
    const dados = await resposta.json();
    if (!resposta.ok) {
      alert(dados.detail || "Não foi possível excluir a reunião do Outlook.");
      return;
    }
    await carregarAtividades();
  }
}

function configurarPeriodo(periodo) {
  const hoje = hojeISO();
  if (periodo === "hoje") {
    modoPeriodo = "dia";
    dataFiltro.value = hoje;
    dataInput.value = hoje;
  }
  if (periodo === "amanha") {
    modoPeriodo = "dia";
    const amanha = somarDias(hoje, 1);
    dataFiltro.value = amanha;
    dataInput.value = amanha;
  }
  if (periodo === "semana") {
    modoPeriodo = "semana";
    dataFiltro.value = hoje;
    dataInput.value = hoje;
  }
  if (periodo === "mes") {
    modoPeriodo = "mes";
    dataFiltro.value = hoje;
    dataInput.value = hoje;
  }
  atualizarTabsAtivas(periodo);
  sincronizarCalendarioBaseComData();
  renderMiniCalendar();
  carregarAtividades();
}

async function ajustarTexto() {
  const texto = assistenteTexto.value.trim();
  if (!texto) {
    assistenteResultado.value = "Digite um texto para ajustar.";
    if (assistenteStatus) assistenteStatus.textContent = "Modo local: aguardando texto original.";
    return;
  }
  if (assistenteStatus) assistenteStatus.textContent = "Ajustando texto localmente...";
  try {
    const resposta = await fetch("/assistente-texto", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ texto, acao: assistenteAcao.value, tom: assistenteTom.value }),
    });
    const dados = await resposta.json();
    if (!resposta.ok) throw new Error(dados.detail || "Não foi possível ajustar o texto.");
    const ajustado = dados.texto_ajustado || "";
    assistenteResultado.value = ajustado;
    if (assistenteStatus) {
      const originalLen = texto.length;
      const finalLen = ajustado.length;
      const diff = originalLen ? Math.round(((finalLen - originalLen) / originalLen) * 100) : 0;
      const sinal = diff > 0 ? "+" : "";
      assistenteStatus.textContent = `Modo local: ${originalLen} caracteres → ${finalLen} caracteres (${sinal}${diff}%).`;
    }
  } catch (error) {
    assistenteResultado.value = error.message;
    if (assistenteStatus) assistenteStatus.textContent = "Não foi possível ajustar o texto.";
  }
}

function limparAssistenteTexto() {
  assistenteTexto.value = "";
  assistenteResultado.value = "";
  assistenteAcao.selectedIndex = 0;
  assistenteTom.selectedIndex = 0;
  if (assistenteStatus) assistenteStatus.textContent = "Modo local: correções e ajustes sem uso de API externa.";
  assistenteTexto.focus();
}
async function copiarTextoAssistente() {
  const texto = assistenteResultado.value.trim();
  if (!texto) {
    if (assistenteStatus) assistenteStatus.textContent = "Não há texto ajustado para copiar.";
    return;
  }
  try {
    await navigator.clipboard.writeText(texto);
    if (assistenteStatus) assistenteStatus.textContent = "Texto ajustado copiado para a área de transferência.";
  } catch (error) {
    assistenteResultado.select();
    document.execCommand("copy");
    if (assistenteStatus) assistenteStatus.textContent = "Texto selecionado/copiado. Confira a área de transferência.";
  }
}

function aplicarAcaoRapidaAssistente(acao) {
  if (!acao) return;
  assistenteAcao.value = acao;
  ajustarTexto();
}


function carregarFocoSalvo() {
  try {
    const bruto = localStorage.getItem(FOCUS_STORAGE_KEY);
    if (!bruto) return;
    const dados = JSON.parse(bruto);
    if (focus1) focus1.value = dados.focus1 || "";
    if (focus2) focus2.value = dados.focus2 || "";
    if (focus3) focus3.value = dados.focus3 || "";
    if (focusNotes) focusNotes.value = dados.focusNotes || "";
  } catch (error) {
    console.warn("Não foi possível carregar o foco salvo.", error);
  }
}

function salvarFoco() {
  try {
    const payload = {
      focus1: focus1?.value || "",
      focus2: focus2?.value || "",
      focus3: focus3?.value || "",
      focusNotes: focusNotes?.value || "",
    };
    localStorage.setItem(FOCUS_STORAGE_KEY, JSON.stringify(payload));
    if (focusMessage) {
      focusMessage.textContent = "Foco do dia salvo localmente.";
      setTimeout(() => {
        if (focusMessage.textContent === "Foco do dia salvo localmente.") focusMessage.textContent = "As informações ficam salvas localmente no navegador da sua máquina.";
      }, 2500);
    }
  } catch (error) {
    if (focusMessage) focusMessage.textContent = "Não foi possível salvar o foco do dia.";
  }
}

function atualizarPainelExecutivo(atividades) {
  if (!briefProximaAgenda) return;
  const lista = [...atividades].sort((a, b) => {
    const ka = `${a.data || "9999-99-99"} ${a.hora_inicio || "99:99"} ${a.titulo || ""}`;
    const kb = `${b.data || "9999-99-99"} ${b.hora_inicio || "99:99"} ${b.titulo || ""}`;
    return ka.localeCompare(kb);
  });

  const abertas = lista.filter((item) => !["concluída", "concluida", "cancelada"].includes(String(item.status || "").toLowerCase()));
  const proxima = abertas[0] || lista[0];
  if (proxima) {
    briefProximaAgenda.textContent = `${proxima.titulo || "Atividade"}`;
    const detalhes = [];
    detalhes.push(dataHoraDestaque(proxima));
    if (proxima.projeto) detalhes.push(proxima.projeto);
    briefProximaAgendaMeta.textContent = detalhes.join(" • ");
  } else {
    briefProximaAgenda.textContent = "Sem compromissos";
    briefProximaAgendaMeta.textContent = "Nenhuma atividade encontrada para o filtro atual.";
  }

  const criticos = abertas.filter((item) => Number(item.atraso_dias || 0) > 0 || String(item.prioridade || "").toLowerCase() === "alta");
  briefCriticidade.textContent = `${criticos.length} item(ns)`;
  briefCriticidadeMeta.textContent = criticos.length ? `${criticos.filter((i) => Number(i.atraso_dias || 0) > 0).length} atrasado(s) e ${criticos.filter((i) => String(i.prioridade || "").toLowerCase() === "alta").length} de alta prioridade.` : "Sem atrasos ou prioridades altas no período.";

  const follows = abertas.filter((item) => String(item.tipo || "").toLowerCase().includes("follow"));
  briefFollowUps.textContent = String(follows.length);
  briefFollowUpsMeta.textContent = follows.length ? "Há acompanhamentos que merecem retorno do gerente." : "Nenhum follow-up visível no período.";

  const carga = abertas.length;
  let nivel = "Leve";
  let detalhe = "Janela confortável para decisões e rituais de gestão.";
  if (carga >= 10) {
    nivel = "Intensa";
    detalhe = "Agenda densa. Vale proteger blocos de foco e tomada de decisão.";
  } else if (carga >= 7) {
    nivel = "Alta";
    detalhe = "Dia puxado. Priorize o que exige dependência externa.";
  } else if (carga >= 4) {
    nivel = "Controlada";
    detalhe = "Carga equilibrada entre execução, reuniões e follow-ups.";
  }
  briefCapacidade.textContent = nivel;
  briefCapacidadeMeta.textContent = detalhe;
}



function configurarEnterParaSalvar(formulario) {
  formulario.addEventListener("keydown", (event) => {
    const tag = event.target.tagName.toLowerCase();
    const tipo = (event.target.getAttribute("type") || "").toLowerCase();
    if (event.key !== "Enter") return;
    if (tag === "textarea" || tag === "button" || tipo === "submit") return;
    event.preventDefault();
    formulario.requestSubmit();
  });
}

function iniciar() {
  const hoje = hojeISO();
  dataFiltro.value = hoje;
  dataInput.value = hoje;
  form.addEventListener("submit", salvarAtividade);
  modalAtividadeForm.addEventListener("submit", salvarModalAtividade);
  configurarEnterParaSalvar(form);
  configurarEnterParaSalvar(modalAtividadeForm);
  dataFiltro.addEventListener("change", () => {
    dataInput.value = dataFiltro.value;
    if (modoPeriodo !== "semana" && modoPeriodo !== "mes") {
      modoPeriodo = "dia";
      atualizarTabsAtivas(dataFiltro.value === hojeISO() ? "hoje" : "");
    }
    sincronizarCalendarioBaseComData();
    renderMiniCalendar();
    carregarAtividades();
  });
  atividadeRecorrente.addEventListener("change", atualizarBlocoRecorrencia);
  recarregarBtn.addEventListener("click", carregarAtividades);
  sincronizarOutlookBtn.addEventListener("click", carregarAtividades);
  listaAtividades.addEventListener("click", manipularAcaoLista);
  cancelarEdicaoBtn.addEventListener("click", limparFormulario);
  limparCamposBtn.addEventListener("click", limparFormulario);
  modalCancelarBtn.addEventListener("click", fecharModalAtividade);
  fecharModalBtn.addEventListener("click", fecharModalAtividade);
  atividadeModal.addEventListener("click", (event) => { if (event.target === atividadeModal) fecharModalAtividade(); });
  document.querySelectorAll("button[data-periodo]").forEach((botao) => botao.addEventListener("click", () => configurarPeriodo(botao.dataset.periodo)));
  if (ajustarTextoBtn) ajustarTextoBtn.addEventListener("click", ajustarTexto);
  if (copiarAssistenteBtn) copiarAssistenteBtn.addEventListener("click", copiarTextoAssistente);
  document.querySelectorAll(".assistant-chip").forEach((botao) => {
    botao.addEventListener("click", () => aplicarAcaoRapidaAssistente(botao.dataset.assistantAction));
  });
  if (usarTextoBtn) usarTextoBtn.addEventListener("click", () => { document.getElementById("descricao").value = assistenteResultado?.value || ""; });
  if (limparAssistenteBtn) limparAssistenteBtn.addEventListener("click", limparAssistenteTexto);
  if (miniPrevMonthBtn) miniPrevMonthBtn.addEventListener("click", () => navegarMiniCalendario(-1));
  if (miniNextMonthBtn) miniNextMonthBtn.addEventListener("click", () => navegarMiniCalendario(1));
  if (miniCalendarGrid) miniCalendarGrid.addEventListener("click", (event) => {
    const target = event.target.closest("button[data-date]");
    if (target) selecionarDataNoMiniCalendario(target.dataset.date);
  });
  document.querySelectorAll(".shortcut-link-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const link = btn.dataset.link;
      if (!link) return;
      if (link.startsWith("mailto:")) {
        window.location.href = link;
      } else {
        window.open(link, "_blank", "noopener");
      }
    });
  });
  document.addEventListener("keydown", (event) => { if (event.key === "Escape" && !atividadeModal.classList.contains("hidden")) fecharModalAtividade(); });
  if (abrirMetricasBtn) abrirMetricasBtn.addEventListener("click", () => window.location.href = "/metricas");
  sincronizarCalendarioBaseComData();
  renderMiniCalendar();
  limparFormulario();
  atualizarTabsAtivas("hoje");
  carregarAtividades();
}

iniciar();

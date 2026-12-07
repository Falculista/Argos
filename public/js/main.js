/**
 * Ponto de entrada da interface. Liga os elementos da página ao estado do app.
 *
 * Fluxo principal:
 *   1. Pergunta ao servidor quem está logado (/api/auth/me). Ninguém?
 *      Mostra a tela de entrar (#entrar) ou de criar conta (#cadastro).
 *   2. Com a conta aberta, carrega as conversas e prepara as notas (startApp).
 *   3. O endereço (#inicio, #jornal, #notas, #perfil, #orientador...) decide a tela:
 *      route() mostra o hub, o jornal, as notas, o perfil ou o terminal de um agente.
 *   4. No terminal, sendMessage() manda a conversa ao servidor e desenha a
 *      resposta aos poucos.
 *
 * Celular e sem internet: o Argos é instalável (offline-app.js). Se o
 * servidor não responder, o app abre com a conta e os dados guardados no
 * aparelho (local-copy.js) e volta a sincronizar quando a internet voltar.
 */
import { SESSION_EXPIRED_EVENT, api, fetchInfo, streamChat } from './api.js';
import { BANNER } from './art.js';
import { AuthView, leaveNotice } from './auth-view.js';
import { renderAvatar } from './avatar.js';
import { isOnline, onConnectionChange } from './connection.js';
import { Dialog } from './dialogs.js';
import { forgetAccount, rememberAccount, savedAccount } from './local-copy.js';
import { FilesView } from './library/files-view.js';
import { itemAsText, loadFiles, studyableItems } from './library/files.js';
import { MaterialsView, saveButton } from './library/materials-view.js';
import { enterView } from './motion.js';
import { startThemeEffects } from './theme-fx.js';
import { createAreaPicker } from './library/area-picker.js';
import { renderResults, research, showSearching } from './library/research.js';
import { NewspaperView } from './newspaper/newspaper-view.js';
import { NotesView } from './notes/notes-view.js';
import { createVaultStorage } from './notes/storage.js';
import { applyUpdate, installHint, promptInstall, startOfflineApp } from './offline-app.js';
import { ProfileView } from './profile.js';
import { SettingsView } from './settings.js';
import { createSession, deleteSession, getSession, listSessions, loadSessions, saveSession } from './sessions.js';
import { Transcript } from './transcript.js';

const $ = (id) => document.getElementById(id);
const ui = {
  agentMenu: $('agent-menu'),
  navHome: $('nav-home'),
  pageTitle: $('page-title'),
  homeView: $('home-view'),
  homeMenu: $('home-menu'),
  notesView: $('notes-view'),
  profileView: $('profile-view'),
  filesView: $('files-view'),
  materialsView: $('materials-view'),
  settingsView: $('settings-view'),
  newspaperView: $('jornal-view'),
  researchBar: $('research-bar'),
  researchTopics: $('research-topics'),
  researchForm: $('research-form'),
  researchTopic: $('research-topic'),
  researchSaved: $('research-saved'),
  researchResults: $('research-results'),
  researchNew: $('research-new'),
  newLots: $('new-lots'),
  reportList: $('report-list'),
  authView: $('auth-view'),
  userChip: $('user-chip'),
  userChipAvatar: $('user-chip-avatar'),
  userChipName: $('user-chip-name'),
  chatView: $('chat-view'),
  panel: $('panel'),
  serverStatus: $('server-status'),
  modeStatus: $('mode-status'),
  modeBadge: $('mode-badge'),
  infoModel: $('info-model'),
  infoSession: $('info-session'),
  infoAgentName: $('info-agent-name'),
  infoAgentDescription: $('info-agent-description'),
  statusline: $('statusline'),
  scroll: $('terminal-scroll'),
  form: $('prompt-form'),
  input: $('prompt-input'),
  copyLast: $('copy-last'),
  modelSelect: $('model-select'),
  liveBadge: $('live-badge'),
  quickAction: $('quick-action'),
  newChat: $('new-chat'),
  sessionList: $('session-list'),
  connectionBadge: $('connection-badge'),
  updateButton: $('update-button'),
  headerAvatar: $('header-avatar'),
  panelToggle: $('panel-toggle'),
  panelClose: $('panel-close'),
  panelBackdrop: $('panel-backdrop'),
  menuToggle: $('menu-toggle'),
  menuClose: $('menu-close'),
  menuBackdrop: $('menu-backdrop'),
  sidebarMenu: $('sidebar-menu'),
  installBox: $('install-box'),
  installText: $('install-text'),
  installButton: $('install-button'),
};

const transcript = new Transcript($('transcript'));
const dialog = new Dialog($('app-dialog'));
const auth = new AuthView(ui.authView, { onSignedIn });
const profile = new ProfileView(ui.profileView, {
  dialog,
  onUserChange: renderUser,
  // Saída pedida pela pessoa: apaga do aparelho as cópias da conta.
  onSignedOut: (message, { accountDeleted = false } = {}) => signOut(message, { forget: true, everything: accountDeleted }),
});
let notes = null; // criado ao entrar, porque o cofre é de cada conta
const files = new FilesView(ui.filesView, { dialog, onStudy: (item) => studyInChat(itemAsText(item)) });
const settings = new SettingsView(ui.settingsView);
const materials = new MaterialsView(ui.materialsView, { getModel: () => state.model });
/** Áreas e tópicos marcados na busca de artigos (valem também para o /new). */
const articlePicker = createAreaPicker();
const newspaper = new NewspaperView(ui.newspaperView, { onStudy: (text) => studyInChat(text) });

/** O agente de artigos: busca por tema e o /new (10 artigos novos das últimas 24 h). */
const RESEARCH_AGENT = 'orientador';

/** Destinos da tela inicial além dos agentes. */
const NEWSPAPER_DESTINATION = {
  id: 'jornal',
  name: 'Jornal',
  description: 'O jornal diário de ciência: 10 notícias de cada área, com fotos, às 6:00. Baixe em PDF.',
};
const NOTES_DESTINATION = {
  id: 'notas',
  name: 'Notas',
  description: 'Seu cofre de notas: pastas, [[links]] entre ideias, tags e busca.',
};
const FILES_DESTINATION = {
  id: 'arquivos',
  name: 'Arquivos',
  description: 'Pastas com os artigos, livros, materiais e textos que você salvou.',
};
const MATERIALS_DESTINATION = {
  id: 'materiais',
  name: 'Materiais',
  description: 'Resumo de livros, livros por assunto e cursos e PDFs gratuitos (MIT, Harvard...).',
};

/** Estado do app. Tudo que muda na tela parte daqui. */
const state = {
  user: null, // conta logada (null = ninguém entrou)
  afterSignIn: null, // endereço que a pessoa queria abrir antes de entrar
  info: null, // resposta de /api/info
  agent: null, // agente selecionado
  model: null, // id do modelo selecionado
  session: null, // conversa atual
  abortController: null, // existe enquanto uma resposta está chegando
  pendingStudy: null, // texto para estudar assim que o chat do orientador abrir (vindo de Arquivos ou do Jornal)
  researchController: null, // existe enquanto uma busca de artigos está rodando
};

const isBusy = () => state.abortController !== null;

// ───────────────────────── inicialização ─────────────────────────

async function init() {
  for (const banner of document.querySelectorAll('.banner')) banner.textContent = BANNER;
  bindEvents();
  window.addEventListener('hashchange', () => {
    setMenuOpen(false);
    route();
  });
  // Se o servidor disser que a sessão acabou no meio do uso, volta para a tela de entrar.
  window.addEventListener(SESSION_EXPIRED_EVENT, () => signOut('Sua sessão terminou. Entre de novo para continuar.'));
  onConnectionChange(renderConnection);
  renderConnection(isOnline());
  startOfflineApp({ onUpdateReady: () => (ui.updateButton.hidden = false), onInstallAvailable: renderInstall });
  renderInstall(false);
  watchVirtualKeyboard();

  let user = null;
  try {
    ({ user } = await api('GET', '/api/auth/me'));
    // Saiu da conta por outro caminho (ex.: "sair de todos os aparelhos"): esquece a cópia.
    if (!user && savedAccount()) forgetAccount(savedAccount().user.id);
  } catch (error) {
    // Sem internet: abre com a conta guardada neste aparelho, se houver.
    user = error.status === 0 ? (savedAccount()?.user ?? null) : null;
    if (!user) auth.showNotice(`Não consegui falar com o servidor: ${error.message}`);
  }
  if (user) await startApp(user);
  else route();
}

/** Prepara o app para a conta que acabou de entrar. */
async function startApp(user) {
  state.user = user;
  rememberAccount({ user });
  renderUser(user);
  notes = new NotesView(ui.notesView, {
    storage: createVaultStorage(user),
    dialog,
    prefsKey: `argos:notes:prefs:${user.id}`,
  });

  const [info] = await Promise.allSettled([fetchInfo(), loadConversations()]);
  if (info.status === 'fulfilled') rememberAccount({ info: info.value });
  // Sem internet, a lista de agentes guardada no aparelho monta as telas.
  const usableInfo = info.status === 'fulfilled' ? info.value : savedAccount()?.info;
  if (usableInfo) applyInfo(usableInfo);
  else {
    ui.modeStatus.textContent = '—';
    transcript.addNotice(`Não consegui falar com o servidor: ${info.reason.message}`, 'error');
    renderHomeMenu();
  }
  route();
}

/** Agentes, modelos e modo (simulado ou API) vindos de /api/info. */
function applyInfo(info) {
  state.info = info;
  const { mockMode, models, defaultModel, modeLabel } = info;
  // modeLabel: a versão dentro do Claude mostra "Claude" em vez de "API".
  ui.modeStatus.textContent = modeLabel ?? (mockMode ? 'simulado' : 'API');
  ui.modeBadge.textContent = mockMode ? 'modo simulado: sem chave de API' : '';
  ui.modeBadge.hidden = !mockMode;
  ui.liveBadge.textContent = mockMode ? 'mock' : 'live';

  ui.modelSelect.replaceChildren(...models.map((m) => new Option(m.label, m.id)));
  state.model = defaultModel;
  ui.modelSelect.value = defaultModel;

  renderAgentMenu();
  renderHomeMenu();
}

async function loadConversations() {
  try {
    await loadSessions(state.user.id);
  } catch (error) {
    transcript.addNotice(`Não consegui carregar as conversas salvas: ${error.message}`, 'error');
  }
  watchRequests(); // pedidos do /new feitos antes de recarregar
}

/** Chamado pela tela de entrar/criar conta. */
async function onSignedIn(user) {
  const target = state.afterSignIn ?? 'inicio';
  state.afterSignIn = null;
  // Troca o endereço sem disparar route() (startApp chama route no fim).
  history.replaceState(null, '', `#${target}`);
  await startApp(user);
}

/**
 * Sai da conta. Recarregar a página é o jeito mais seguro de não deixar
 * nada da conta anterior na memória (notas, conversas, foto).
 */
function signOut(message, { forget = false, everything = false } = {}) {
  if (!state.user) return;
  notes?.flush();
  if (forget) forgetAccount(state.user.id, { everything });
  state.user = null;
  if (message) leaveNotice(message);
  // Troca o endereço sem mostrar nada antes: a tela de entrar aparece já na página nova.
  history.replaceState(null, '', '#entrar');
  location.reload();
}

/** Nome e foto da conta na barra lateral; "nome ›" no terminal. */
function renderUser(user) {
  if (state.user && user.id === state.user.id) {
    state.user = { ...state.user, ...user };
    rememberAccount({ user: state.user });
  }
  renderAvatar(ui.userChipAvatar, user);
  renderAvatar(ui.headerAvatar, user);
  ui.userChipName.textContent = user.name;
  const label = `${userLabel()} ›`;
  for (const node of document.querySelectorAll('[data-user-label]')) node.textContent = label;
}

/** Primeiro nome em minúsculas, como num prompt de terminal ("raphael ›"). */
function userLabel() {
  const first = state.user?.name.trim().split(/\s+/)[0] ?? 'você';
  return first.toLowerCase().slice(0, 20);
}

function bindEvents() {
  ui.form.addEventListener('submit', (event) => {
    event.preventDefault();
    submitInput();
  });

  ui.input.addEventListener('keydown', (event) => {
    // Enter envia; Shift+Enter quebra linha.
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      submitInput();
    }
  });
  ui.input.addEventListener('input', autoResizeInput);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      cancelResponse();
      setPanelOpen(false);
      setMenuOpen(false);
    }
    if (document.body.dataset.view === 'home') openHomeShortcut(event);
  });

  // Clicar em qualquer parte do terminal foca a linha de comando.
  ui.scroll.addEventListener('click', (event) => {
    if (event.target.closest('.research-bar')) return; // a busca de artigos tem seus próprios campos
    if (!window.getSelection().toString()) ui.input.focus();
  });

  ui.modelSelect.addEventListener('change', () => {
    state.model = ui.modelSelect.value;
    renderStatusline();
    ui.infoModel.textContent = currentModelLabel();
  });

  ui.newChat.addEventListener('click', () => startNewSession());

  // Busca de artigos (só no agente de artigos): áreas e tópicos marcados e/ou um tema digitado.
  ui.researchTopics.replaceChildren(articlePicker.element);
  ui.researchForm.addEventListener('submit', (event) => {
    event.preventDefault();
    const request = articlePicker.describe(ui.researchTopic.value);
    if (request) searchArticles(request);
    else ui.researchTopic.focus();
  });
  ui.researchNew.addEventListener('click', () => requestNewArticles());
  ui.researchSaved.addEventListener('click', studySavedArticle);
  ui.copyLast.addEventListener('click', copyLastReply);
  ui.quickAction.addEventListener('click', runQuickAction);

  // Celular: as conversas ficam numa gaveta que abre por cima.
  ui.panelToggle.addEventListener('click', () => setPanelOpen(!document.body.classList.contains('show-panel')));
  ui.panelClose.addEventListener('click', () => setPanelOpen(false));
  ui.panelBackdrop.addEventListener('click', () => setPanelOpen(false));

  // Celular: o menu fica numa gaveta lateral que cobre quase a tela toda.
  ui.menuToggle.addEventListener('click', () => setMenuOpen(!document.body.classList.contains('menu-open')));
  ui.menuClose.addEventListener('click', () => setMenuOpen(false));
  ui.menuBackdrop.addEventListener('click', () => setMenuOpen(false));
  // Tocar num destino fecha a gaveta (também quando já se está nele e o endereço não muda).
  ui.sidebarMenu.addEventListener('click', (event) => {
    if (event.target.closest('a')) setMenuOpen(false);
  });
  // Ao voltar para o layout de computador, a gaveta não pode ficar "aberta" escondida.
  window.argosLayout?.onChange(() => setMenuOpen(false));

  ui.updateButton.addEventListener('click', () => applyUpdate(() => notes?.flush()));
  ui.installButton.addEventListener('click', async () => {
    if (await promptInstall()) renderInstall(false);
  });
}

// ───────────────────────── celular, instalação e conexão ─────────────────────────

/**
 * Teclado virtual do celular.
 *
 * 1. Marca body.keyboard-open enquanto o teclado está aberto. Ele é percebido
 *    pela área visível que encolhe (visualViewport), e não só pelo foco: no
 *    Android dá para fechar o teclado com o campo ainda focado.
 * 2. Faz o campo em que se digita subir para cima do teclado. Num navegador
 *    comum a página encolhe sozinha e basta rolar até o campo. Dentro de
 *    alguns apps (como o app do Claude no Android) a página NÃO encolhe e o
 *    teclado cobre o fim da tela; aí reservamos embaixo um espaço do tamanho
 *    provável do teclado (--keyboard-space) e rolamos o campo para cima dele.
 */
const KEYBOARD_SHARE = 0.45; // o teclado costuma ocupar perto de 45% da altura da tela
const SCROLL_AREAS = '.terminal-scroll, .library-scroll, .profile-scroll, .notes-scroll, .settings-scroll';

function watchVirtualKeyboard() {
  const viewport = window.visualViewport;
  if (!viewport) return;
  let fullHeight = viewport.height;
  const isTextField = (el) => el?.matches?.('input:not([type=checkbox]):not([type=radio]):not([type=file]), textarea') ?? false;
  const touchPhone = () => window.argosLayout?.current() === 'phone' && matchMedia('(pointer: coarse)').matches;

  const update = () => {
    fullHeight = Math.max(fullHeight, viewport.height);
    const typing = isTextField(document.activeElement);
    const shrunk = fullHeight - viewport.height > 150;
    document.body.classList.toggle('keyboard-open', typing && shrunk);
    // Página que não encolheu com o campo focado: o teclado está por cima dela.
    const space = typing && touchPhone() && !shrunk ? Math.round(screen.height * KEYBOARD_SHARE) : 0;
    document.body.style.setProperty('--keyboard-space', `${space}px`);
    if (typing && touchPhone()) liftAboveKeyboard(document.activeElement, space);
  };

  viewport.addEventListener('resize', update);
  // O teclado leva um instante para abrir: confere de novo logo depois do foco.
  document.addEventListener('focusin', (event) => {
    if (!isTextField(event.target)) return;
    update();
    setTimeout(update, 350);
  });
  // Tocar num campo que já estava focado também reabre o teclado.
  document.addEventListener('click', (event) => {
    if (isTextField(event.target) && event.target === document.activeElement) setTimeout(update, 350);
  });
  document.addEventListener('focusout', () => setTimeout(update, 0));
  // Girar o celular muda a altura "cheia".
  window.addEventListener('orientationchange', () => setTimeout(() => (fullHeight = viewport.height), 400));
}

/** Rola a área do campo para ele ficar logo acima do teclado (ou do fim da área visível). */
function liftAboveKeyboard(field, keyboardSpace) {
  const area = field.closest(SCROLL_AREAS);
  const visibleBottom = window.visualViewport.offsetTop + window.visualViewport.height - keyboardSpace - 12;
  const overflow = field.getBoundingClientRect().bottom - visibleBottom;
  if (area && overflow > 0) area.scrollTop += overflow;
  else if (!area && overflow > 0) field.scrollIntoView({ block: 'center' });
}

/** Abre ou fecha a gaveta de conversas (só existe em telas estreitas). */
function setPanelOpen(open) {
  document.body.classList.toggle('show-panel', open);
  ui.panelToggle.setAttribute('aria-expanded', String(open));
  ui.panelBackdrop.hidden = !open;
}

/** Abre ou fecha o menu em gaveta (só aparece na versão de celular). */
function setMenuOpen(open) {
  if (open === document.body.classList.contains('menu-open')) return;
  document.body.classList.toggle('menu-open', open);
  ui.menuToggle.setAttribute('aria-expanded', String(open));
  ui.menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
  ui.menuBackdrop.hidden = !open;
  if (open) {
    setPanelOpen(false);
    ui.menuClose.focus();
  } else if (document.activeElement && ui.sidebarMenu.contains(document.activeElement)) {
    ui.menuToggle.focus();
  }
}

/** Quadro "instalar o Argos" da tela inicial: botão (Android/Chrome) ou instrução (iPhone). */
function renderInstall(canPrompt) {
  const hint = installHint();
  ui.installBox.hidden = !canPrompt && !hint;
  ui.installButton.hidden = !canPrompt;
  if (!canPrompt && hint) ui.installText.textContent = `Instale o Argos na tela inicial para usar como app. ${hint}`;
}

/** Mostra "offline" e, quando a internet volta, confere a conta e busca o que faltou. */
async function renderConnection(online) {
  ui.connectionBadge.hidden = online;
  ui.serverStatus.textContent = online ? 'online' : 'offline';
  document.body.classList.toggle('offline', !online);
  if (!online || !state.user) return;
  try {
    const { user } = await api('GET', '/api/auth/me');
    if (!user) return signOut('Sua sessão terminou. Entre de novo para continuar.');
    renderUser(user);
    if (!state.info) {
      applyInfo(await fetchInfo());
      rememberAccount({ info: state.info });
      route();
    }
  } catch {
    // Caiu de novo: o próximo aviso de conexão tenta outra vez.
  }
}

// ───────────────────────── navegação entre telas ─────────────────────────

const agents = () => state.info?.agents ?? [];

const AUTH_ROUTES = { entrar: 'login', cadastro: 'register' };

/**
 * Mostra a tela que corresponde ao endereço atual.
 * Sem conta aberta, só existem #entrar e #cadastro.
 * Com conta: "#notas", "#perfil", "#orientador" (um agente) ou o hub.
 */
function route() {
  const target = location.hash.slice(1);

  if (!state.user) {
    if (!AUTH_ROUTES[target] && target) state.afterSignIn = target;
    showAuth(AUTH_ROUTES[target] ?? 'login');
    return;
  }
  if (AUTH_ROUTES[target]) {
    location.replace('#inicio'); // já entrou: as telas de entrada não fazem sentido
    return;
  }
  // Links dentro das notas usam "#notas"; se já estamos lá, nada muda.
  if (target === 'notas' && document.body.dataset.view === 'notes') return;

  cancelResponse();
  materials.cancel();
  newspaper.hide();
  if (document.body.dataset.view === 'notes') notes.hide();

  const agent = agents().find((a) => a.id === target);
  if (target === 'jornal') showNewspaper();
  else if (target === 'notas') showNotes();
  else if (target === 'arquivos') showFiles();
  else if (target === 'materiais') showMaterials();
  else if (target === 'configuracoes') showSettings();
  else if (target === 'perfil') showProfile();
  else if (agent) showChat(agent.id);
  else showHome();
}

/** Esconde todas as telas; cada show*() reabre só a sua. */
function setView(view, { panel = false } = {}) {
  document.body.dataset.view = view;
  setPanelOpen(false);
  ui.panelToggle.hidden = !panel;
  ui.authView.hidden = view !== 'auth';
  ui.homeView.hidden = view !== 'home';
  ui.notesView.hidden = view !== 'notes';
  ui.profileView.hidden = view !== 'profile';
  ui.filesView.hidden = view !== 'files';
  ui.materialsView.hidden = view !== 'materials';
  ui.settingsView.hidden = view !== 'settings';
  ui.newspaperView.hidden = view !== 'newspaper';
  ui.chatView.hidden = view !== 'chat';
  ui.panel.hidden = !panel;
  // Anima a tela nova no próximo quadro, depois que o show*() pôs o título e o conteúdo.
  const opened = { auth: ui.authView, home: ui.homeView, notes: ui.notesView, profile: ui.profileView, files: ui.filesView, materials: ui.materialsView, settings: ui.settingsView, newspaper: ui.newspaperView, chat: ui.chatView }[view];
  requestAnimationFrame(() => enterView(opened));
}

function showAuth(mode) {
  setView('auth');
  document.title = mode === 'login' ? 'Entrar · Argos' : 'Criar conta · Argos';
  auth.show(mode);
}

function showProfile() {
  setView('profile');
  ui.pageTitle.textContent = 'Perfil';
  markActiveNav('perfil');
  profile.show(state.user);
}

function showFiles() {
  setView('files');
  ui.pageTitle.textContent = 'Arquivos';
  markActiveNav('arquivos');
  files.show();
}

function showMaterials() {
  setView('materials');
  ui.pageTitle.textContent = 'Materiais';
  markActiveNav('materiais');
  materials.show();
}

function showNewspaper() {
  setView('newspaper');
  ui.pageTitle.textContent = 'Jornal';
  markActiveNav('jornal');
  newspaper.show();
}

function showSettings() {
  setView('settings');
  ui.pageTitle.textContent = 'Configurações';
  markActiveNav('configuracoes');
  settings.show();
}

function showHome() {
  setView('home');
  ui.pageTitle.textContent = 'Início';
  markActiveNav('inicio');
  ui.homeMenu.querySelector('a')?.focus();
}

async function showNotes() {
  setView('notes');
  ui.pageTitle.textContent = 'Notas';
  markActiveNav('notas');
  await notes.mount();
  // O usuário pode ter saído da tela enquanto as notas carregavam.
  if (document.body.dataset.view === 'notes') notes.show();
}

function showChat(agentId) {
  setView('chat', { panel: true });
  markActiveNav(agentId);
  selectAgent(agentId);
  if (agentId === RESEARCH_AGENT && state.pendingStudy) {
    const text = state.pendingStudy;
    state.pendingStudy = null;
    startNewSession();
    sendMessage(text);
  }
}

/** Abre o orientador numa conversa nova sobre um artigo, notícia ou texto (de Arquivos, do Jornal ou da busca). */
function studyInChat(text) {
  state.pendingStudy = `Quero estudar este material:\n\n${text}`;
  if (location.hash === `#${RESEARCH_AGENT}`) route();
  else location.hash = RESEARCH_AGENT;
}

/** Destaca no menu lateral o item da tela atual. */
function markActiveNav(target) {
  document.title = 'Argos';
  for (const link of document.querySelectorAll('.sidebar .nav-link, .user-chip')) {
    link.classList.toggle('active', link.getAttribute('href') === `#${target}`);
  }
}

/** Link do menu lateral para um agente. */
function renderAgentMenu() {
  const items = agents().filter((agent) => agent.listed !== false).map((agent) => {
    const link = document.createElement('a');
    link.className = 'nav-link';
    link.href = `#${agent.id}`;
    link.textContent = agent.shortName;
    const item = document.createElement('li');
    item.append(link);
    return item;
  });
  ui.agentMenu.replaceChildren(...items);
}

/** Destinos da tela inicial, na ordem dos atalhos [1], [2]... */
const homeDestinations = () => [
  NEWSPAPER_DESTINATION, NOTES_DESTINATION, FILES_DESTINATION, MATERIALS_DESTINATION, ...agents().filter((agent) => agent.listed !== false),
];

/** Botões grandes da tela inicial (notas e agentes), numerados para atalho de teclado. */
function renderHomeMenu() {
  const items = homeDestinations().map((agent, index) => {
    const link = document.createElement('a');
    link.className = 'home-item';
    link.href = `#${agent.id}`;
    link.innerHTML = `
      <span class="home-key"></span>
      <span class="home-text">
        <span class="home-name"></span>
        <span class="home-desc"></span>
      </span>
      <span class="home-go">abrir →</span>`;
    link.querySelector('.home-key').textContent = `[${index + 1}]`;
    link.querySelector('.home-name').textContent = agent.name;
    link.querySelector('.home-desc').textContent = agent.description;
    const item = document.createElement('li');
    item.append(link);
    return item;
  });
  ui.homeMenu.replaceChildren(...items);
}

/** Na tela inicial, as teclas 1, 2... abrem o destino correspondente. */
function openHomeShortcut(event) {
  if (event.ctrlKey || event.metaKey || event.altKey || !/^[1-9]$/.test(event.key)) return;
  const destination = homeDestinations()[Number(event.key) - 1];
  if (destination) location.hash = destination.id;
}

// ───────────────────────── agentes e sessões ─────────────────────────

function selectAgent(agentId) {
  state.agent = agents().find((a) => a.id === agentId);

  const { agent } = state;
  ui.pageTitle.textContent = agent.name;
  ui.infoAgentName.textContent = agent.name;
  ui.infoAgentDescription.textContent = agent.description;
  ui.input.placeholder = agent.placeholder;
  ui.quickAction.hidden = !agent.quickAction;
  if (agent.quickAction) ui.quickAction.textContent = `▶ ${agent.quickAction.label}`;
  ui.researchBar.hidden = agent.id !== RESEARCH_AGENT;
  if (agent.id === RESEARCH_AGENT) loadReports();

  // Reabre a conversa mais recente deste agente, ou começa uma nova.
  const [latest] = listSessions(agentId);
  if (latest) openSession(latest.id);
  else startNewSession();
}

function startNewSession() {
  if (isBusy()) return;
  state.session = createSession(state.agent.id);
  setPanelOpen(false);
  transcript.clear();
  refreshSessionViews();
  focusPromptIfKeyboard();
}

/**
 * /clear: limpa só o texto da tela, como o "clear" do terminal.
 * A conversa continua a mesma: fica salva, o agente lembra do que foi dito
 * e, ao reabri-la pela lista, as mensagens voltam. Para recomeçar do zero, use /nova.
 */
function clearScreen() {
  transcript.clear();
  transcript.addSystem(['Tela limpa. A conversa continua salva; /nova começa outra.']);
  focusPromptIfKeyboard();
}

function openSession(sessionId) {
  if (isBusy()) return;
  const session = getSession(sessionId);
  if (!session) return;

  state.session = session;
  setPanelOpen(false);
  transcript.clear();
  for (const message of session.messages) {
    if (message.role === 'user') transcript.addUser(message.content, userLabel());
    else transcript.addAssistant(message.content, state.agent.name);
  }
  refreshSessionViews();
  scrollToBottom();
  focusPromptIfKeyboard();
}

function refreshSessionViews() {
  ui.infoSession.textContent = state.session.id;
  ui.infoModel.textContent = currentModelLabel();
  renderSessionList();
  renderStatusline();
}

function renderSessionList() {
  const items = listSessions(state.agent.id).map((session) => {
    const item = document.createElement('li');
    item.classList.toggle('active', session.id === state.session?.id);

    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'session-open';
    open.innerHTML = '<span class="session-title"></span><span class="session-meta"></span>';
    open.querySelector('.session-title').textContent = session.title;
    open.querySelector('.session-meta').textContent =
      `${timeAgo(session.updatedAt)} · ${session.messages.length} msgs`;
    open.addEventListener('click', () => openSession(session.id));

    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'session-delete';
    remove.title = 'Apagar conversa';
    remove.textContent = '×';
    remove.addEventListener('click', () => {
      deleteSession(session.id).catch((error) => transcript.addNotice(`A conversa não foi apagada no servidor: ${error.message}`, 'error'));
      if (session.id === state.session.id) startNewSession();
      else renderSessionList();
    });

    item.append(open, remove);
    return item;
  });
  ui.sessionList.replaceChildren(...items);
}

// ───────────────────────── envio de mensagens ─────────────────────────

const COMMANDS = {
  '/nova': () => startNewSession(),
  '/clear': () => clearScreen(),
  '/copiar': () => copyLastReply(),
  '/new': () => requestNewArticles(),
  '/ajuda': () =>
    transcript.addSystem([
      'Comandos disponíveis:',
      '  /nova     começa uma conversa nova',
      '  /clear    limpa o texto da tela (a conversa continua salva)',
      '  /new      (Artigos) 10 artigos novos das últimas 24 h, nas áreas marcadas',
      '  /copiar   copia a última resposta',
      '  /ajuda    mostra esta lista',
      '  Esc       interrompe a resposta em andamento',
      '  Shift+Enter quebra linha',
    ]),
};

function submitInput() {
  const text = ui.input.value.trim();
  if (!text || isBusy()) return;

  ui.input.value = '';
  autoResizeInput();

  const command = COMMANDS[text.toLowerCase()];
  if (command) {
    command();
    scrollToBottom();
    return;
  }
  sendMessage(text);
}

function runQuickAction() {
  const { quickAction } = state.agent;
  if (!quickAction || isBusy()) return;
  const today = new Date().toLocaleDateString('pt-BR', { dateStyle: 'full' });
  sendMessage(quickAction.message.replace('{data}', today));
}

async function sendMessage(text) {
  const { session, agent } = state;
  session.messages.push({ role: 'user', content: text });
  transcript.addUser(text, userLabel());

  const reply = transcript.startAssistant(agent.name);
  let replyText = '';
  const controller = new AbortController();
  setBusy(controller);
  scrollToBottom();

  // Se o usuário trocar de tela no meio da resposta, ela some da vista.
  const isVisible = () => state.session === session;

  try {
    await streamChat(
      { agentId: agent.id, model: state.model, messages: session.messages },
      (event) => {
        switch (event.type) {
          case 'text':
            replyText += event.text;
            reply.setText(replyText);
            break;
          case 'search':
            reply.addSearch(event.query);
            break;
          case 'read':
            reply.addReading(event.url);
            break;
          case 'notice':
            if (isVisible()) transcript.addNotice(event.message);
            break;
          case 'error':
            throw new Error(event.message);
        }
        scrollToBottomIfNear();
      },
      controller.signal,
    );
  } catch (error) {
    if (!isVisible()) {
      // A tela mudou; não há onde mostrar o aviso.
    } else if (error.name === 'AbortError') transcript.addNotice('Resposta interrompida.');
    else transcript.addNotice(error.message, 'error');
  } finally {
    reply.finish();
    if (state.abortController === controller) setBusy(null);
  }

  if (replyText) {
    session.messages.push({ role: 'assistant', content: replyText });
  } else {
    // Sem resposta, tira a pergunta do histórico para a conversa continuar válida.
    session.messages.pop();
  }
  saveSession(session).catch((error) => {
    if (isVisible()) transcript.addNotice(`A conversa não foi salva na conta: ${error.message}`, 'error');
  });
  if (isVisible()) {
    refreshSessionViews();
    scrollToBottomIfNear();
  }
}

// ───────────────────────── /new: artigos novos das últimas 24 h ─────────────────────────
//
// No agente de artigos, o /new (ou o botão "Novos das últimas 24 h") pede 10 artigos
// publicados nas últimas 24 horas sobre as áreas e tópicos marcados (sem nada
// marcado, de todas as áreas). A busca leva alguns minutos, então o pedido fica
// guardado neste aparelho e é conferido de tempos em tempos, mesmo depois de
// recarregar a página. Cada lote pronto vira uma conversa, para perguntar sobre ele.

/** "2026-12-01" → "01/12/2026". */
const brDate = (day) => day.split('-').reverse().join('/');
const lotTitle = (report) =>
  report.tipo === 'extra' ? `Novos artigos de ${brDate(report.dia)} (lote ${report.lote ?? '?'})` : `Relatório do dia ${brDate(report.dia ?? report.id)}`;

/** Mostra os lotes já prontos (o mais novo primeiro) como botões, embaixo da busca. */
async function loadReports() {
  let reports;
  try {
    ({ reports } = await api('GET', '/api/reports'));
  } catch {
    return; // sem internet: a lista fica para depois
  }
  const buttons = reports.filter((report) => report.tipo === 'extra').slice(0, 12).map((report) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'chip';
    button.textContent = `lote ${report.lote ?? '?'} · ${brDate(report.dia).slice(0, 5)}`;
    button.addEventListener('click', () => openReport(report));
    return button;
  });
  if (pendingRequests().length > 0) {
    const waiting = document.createElement('span');
    waiting.className = 'chip';
    waiting.textContent = '⏳ buscando…';
    buttons.unshift(waiting);
  }
  ui.newLots.hidden = buttons.length === 0;
  ui.reportList.replaceChildren(...buttons);
}

/** Abre o lote como uma conversa do agente de artigos (a mesma, se já foi aberto antes). */
function openReport(report) {
  if (isBusy()) return;
  const existing = listSessions(RESEARCH_AGENT).find((session) => session.title === lotTitle(report));
  if (existing) return openSession(existing.id);
  const session = createSession(RESEARCH_AGENT);
  session.messages = [
    { role: 'user', content: lotTitle(report) },
    { role: 'assistant', content: report.texto },
  ];
  saveSession(session)
    .catch((error) => transcript.addNotice(`O lote não foi salvo nas conversas: ${error.message}`, 'error'))
    .finally(() => openSession(session.id));
}

const REQUESTS_KEY = 'argos:pedidos-new';
const REQUEST_CHECK_MS = 15_000;
const REQUEST_GIVE_UP_MS = 45 * 60_000;
let requestTimer = null;

function pendingRequests() {
  try {
    const list = JSON.parse(localStorage.getItem(REQUESTS_KEY) ?? '[]');
    return Array.isArray(list) ? list.filter((item) => Date.now() - item.at < REQUEST_GIVE_UP_MS) : [];
  } catch {
    return [];
  }
}

function savePendingRequests(list) {
  try {
    localStorage.setItem(REQUESTS_KEY, JSON.stringify(list));
  } catch {
    // sem armazenamento: o pedido só é acompanhado enquanto a página estiver aberta
  }
}

async function requestNewArticles() {
  if (state.agent?.id !== RESEARCH_AGENT) {
    transcript.addSystem(['O /new funciona no agente de artigos.']);
    return;
  }
  // As áreas e tópicos marcados (e o tema digitado) dizem sobre o que buscar; nada marcado = todas as áreas.
  const picked = articlePicker.describe(ui.researchTopic.value);
  const tema = picked?.topic ?? '';
  transcript.addSystem([`/new: pedindo 10 artigos das últimas 24 horas sobre ${picked ? `"${picked.label}"` : 'todas as áreas da ciência'}…`]);
  scrollToBottom();
  let answer;
  try {
    answer = await api('POST', '/api/reports/new', { body: { tema } });
  } catch (error) {
    transcript.addNotice(`O pedido não foi feito: ${error.message}`, 'error');
    return;
  }
  savePendingRequests([...pendingRequests(), { id: answer.pedido.id, at: Date.now() }]);
  if (answer.disparado === false) {
    transcript.addNotice(`${answer.aviso} O pedido ficou na fila e será atendido na próxima busca.`);
  } else {
    transcript.addSystem([
      'Busca iniciada: o Argos está procurando e conferindo os artigos na web.',
      'Leva alguns minutos. O lote abre aqui sozinho quando ficar pronto, e fica nos "lotes do /new".',
    ]);
  }
  loadReports();
  watchRequests();
}

/** Confere os pedidos guardados até ficarem prontos (ou desistirem). */
function watchRequests() {
  clearTimeout(requestTimer);
  if (pendingRequests().length === 0) return;
  requestTimer = setTimeout(async () => {
    const still = [];
    for (const item of pendingRequests()) {
      try {
        const result = await api('GET', `/api/reports/new/${item.id}`);
        if (result.status === 'pronto' && result.report) {
          announceReady(result.report);
        } else if (result.status === 'erro') {
          transcript.addNotice(`A busca do /new não deu certo: ${result.erro || 'erro desconhecido'}.`, 'error');
        } else {
          still.push(item);
        }
      } catch (error) {
        if (error.status === 404) continue; // pedido apagado
        still.push(item); // sem internet agora: tenta de novo depois
      }
    }
    // Pedidos novos podem ter chegado durante a conferência.
    const checked = new Set(pendingRequests().map((item) => item.id));
    savePendingRequests([...still, ...pendingRequests().filter((item) => !checked.has(item.id))]);
    if (state.agent?.id === RESEARCH_AGENT) loadReports();
    watchRequests();
  }, REQUEST_CHECK_MS);
}

function announceReady(report) {
  const inArticles = document.body.dataset.view === 'chat' && state.agent?.id === RESEARCH_AGENT;
  if (inArticles && !isBusy()) openReport(report);
  else transcript.addNotice(`Chegou o lote ${report.lote ?? ''} de artigos novos do /new: veja no agente de artigos.`);
}

// ───────────────────────── busca de artigos ─────────────────────────

/**
 * Busca artigos e mostra em cartões, com "estudar" e "salvar".
 * @param {{ topic: string, label: string }} request  pedido completo e nome curto (vem do seletor de áreas)
 */
async function searchArticles({ topic, label }) {
  state.researchController?.abort();
  const controller = new AbortController();
  state.researchController = controller;
  const stopTimer = showSearching(ui.researchResults, `Buscando artigos sobre "${label}" e avaliando a qualidade…`);
  try {
    const result = await research({ kind: 'artigos', topic, model: state.model }, controller.signal);
    renderResults(ui.researchResults, result, [
      { label: 'Estudar este', run: (item) => studyArticle(item) },
      { label: 'Salvar em Arquivos', run: (item, button) => saveButton('artigos', label, item, button) },
    ]);
  } catch (error) {
    if (error.name !== 'AbortError') ui.researchResults.textContent = `! ${error.message}`;
  } finally {
    stopTimer();
    if (state.researchController === controller) state.researchController = null;
  }
}

/** Leva um resultado da busca para a conversa (numa conversa nova). */
function studyArticle(item) {
  if (isBusy()) return;
  ui.researchResults.replaceChildren();
  startNewSession();
  const text = [item.titulo, [item.fonte, item.data].filter(Boolean).join(' · '), item.link, '', item.resumo].join('\n').trim();
  sendMessage(`Quero estudar este artigo:\n\n${text}`);
}

/** Escolhe um artigo ou texto salvo em Arquivos para estudar. */
async function studySavedArticle() {
  try {
    await loadFiles();
  } catch (error) {
    transcript.addNotice(`Não consegui abrir Arquivos: ${error.message}`, 'error');
    return;
  }
  const items = studyableItems();
  if (items.length === 0) {
    await dialog.ask({ title: 'Nenhum artigo salvo', message: 'Busque artigos aqui e use "Salvar em Arquivos", ou envie um texto na aba Arquivos.' });
    return;
  }
  const id = await dialog.ask({
    title: 'Estudar um artigo salvo',
    select: { label: 'Artigo ou texto', options: items.map((item) => ({ value: item.id, label: item.name.slice(0, 90) })) },
    okLabel: 'Estudar',
  });
  const item = items.find((i) => i.id === id);
  if (item) studyInChat(itemAsText(item));
}

/** Interrompe a resposta em andamento, se houver. */
function cancelResponse() {
  if (!isBusy()) return;
  state.abortController.abort();
  setBusy(null);
}

function setBusy(abortController) {
  state.abortController = abortController;
  document.body.classList.toggle('busy', isBusy());
  ui.quickAction.disabled = isBusy();
  ui.newChat.disabled = isBusy();
  ui.modelSelect.disabled = isBusy();
  renderStatusline();
}

// ───────────────────────── utilidades da tela ─────────────────────────

function renderStatusline() {
  const sessions = state.agent ? listSessions(state.agent.id).length : 0;
  const parts = [
    isBusy() ? 'respondendo… (Esc para parar)' : 'pronto',
    currentModelLabel(),
    `${sessions} ${sessions === 1 ? 'sessão' : 'sessões'}`,
  ];
  if (state.agent?.usesWebSearch) parts.push('busca na web ligada');
  if (state.agent?.readsLinks) parts.push('lê links');
  ui.statusline.textContent = `— ${parts.join(' │ ')}`;
}

function currentModelLabel() {
  return state.info?.models.find((m) => m.id === state.model)?.label ?? '';
}

async function copyLastReply() {
  const last = state.session?.messages.findLast((m) => m.role === 'assistant');
  if (!last) {
    transcript.addNotice('Ainda não há resposta para copiar.');
    return;
  }
  try {
    await navigator.clipboard.writeText(last.content);
    flashButton(ui.copyLast, '✓ copiado');
  } catch {
    transcript.addNotice('O navegador não deixou copiar.', 'error');
  }
}

function flashButton(button, text) {
  const original = button.textContent;
  button.textContent = text;
  setTimeout(() => (button.textContent = original), 1500);
}

function autoResizeInput() {
  ui.input.style.height = 'auto';
  ui.input.style.height = `${ui.input.scrollHeight}px`;
}

/**
 * Foca a linha de comando sozinho só onde há teclado físico. Na tela de toque
 * isso abriria o teclado virtual por cima da conversa sem a pessoa pedir.
 */
function focusPromptIfKeyboard() {
  if (!window.matchMedia('(hover: none)').matches) ui.input.focus();
}

function scrollToBottom() {
  ui.scroll.scrollTop = ui.scroll.scrollHeight;
}

/** Só rola se o usuário já estava perto do fim (não atrapalha quem está lendo acima). */
function scrollToBottomIfNear() {
  const distance = ui.scroll.scrollHeight - ui.scroll.scrollTop - ui.scroll.clientHeight;
  if (distance < 160) scrollToBottom();
}

function timeAgo(timestamp) {
  const minutes = Math.round((Date.now() - timestamp) / 60000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `${minutes} min atrás`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h atrás`;
  return new Date(timestamp).toLocaleDateString('pt-BR');
}

init();
startThemeEffects();

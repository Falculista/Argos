/**
 * Tela de notas: explorador de arquivos, editor, pré-visualização,
 * busca, tags e o painel de links.
 *
 * Fluxo dos dados:
 *   tela → Vault (vault.js) → aviso onChange → tela se redesenha
 *                           → salvamento automático (storage.js)
 *
 * A tela nunca mexe nos dados direto: sempre pede ao Vault, que confere
 * as regras (nomes válidos, sem repetição, links atualizados).
 */
import { createNoteRenderer } from '../markdown.js';
import { isOnline, onConnectionChange } from '../connection.js';
import { ContextMenu } from '../dialogs.js';
import { fold } from './parse.js';
import { mergeSnapshots } from './merge.js';
import { seedVault } from './seed.js';
import { Vault, VaultError, baseName, notePath, parentOf } from './vault.js';

const PREFS_KEY = 'argos:notes:prefs';
const SAVE_DELAY_MS = 600;
const RETRY_DELAY_MS = 8000;
const REFRESH_DELAY_MS = 250;
const MODES = ['edit', 'split', 'read'];

/** Preferências de tela (modo, última nota, pastas recolhidas). Só conveniência, ficam neste navegador. */
function readPrefs(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? '{}') ?? {};
  } catch {
    return {};
  }
}

function writePrefs(key, prefs) {
  try {
    localStorage.setItem(key, JSON.stringify(prefs));
  } catch {
    // Sem armazenamento: o app funciona, só não lembra das preferências.
  }
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

const wordCount = (text) => (text.trim() ? text.trim().split(/\s+/).length : 0);
const timeLabel = (date) => date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });

export class NotesView {
  /**
   * @param {HTMLElement} root  a seção #notes-view
   * @param {object} options
   * @param {object} options.storage   onde o cofre é salvo (veja storage.js)
   * @param {import('../dialogs.js').Dialog} options.dialog  janela de diálogo do app
   * @param {string} [options.prefsKey] chave das preferências de tela (uma por conta)
   */
  constructor(root, { storage, dialog, prefsKey = PREFS_KEY }) {
    const $ = (id) => root.querySelector(`#${id}`);
    this.root = root;
    this.el = {
      side: $('notes-side'),
      tabs: [...root.querySelectorAll('[data-tab]')],
      panes: [...root.querySelectorAll('[data-pane]')],
      newNote: $('notes-new-note'),
      newFolder: $('notes-new-folder'),
      collapse: $('notes-collapse'),
      treeZone: $('notes-tree-zone'),
      tree: $('notes-tree'),
      treeTarget: $('notes-tree-target'),
      search: $('notes-search'),
      searchMeta: $('notes-search-meta'),
      results: $('notes-results'),
      tags: $('notes-tags'),
      tagsMeta: $('notes-tags-meta'),
      toggleSide: $('notes-toggle-side'),
      toggleInfo: $('notes-toggle-info'),
      back: $('notes-back'),
      forward: $('notes-forward'),
      path: $('note-path'),
      modeButtons: [...root.querySelectorAll('.mode-switch [data-mode]')],
      empty: $('note-empty'),
      emptyNew: $('notes-empty-new'),
      emptyMessage: root.querySelector('#note-empty p'),
      body: $('note-body'),
      title: $('note-title'),
      titleError: $('note-title-error'),
      panes2: $('note-panes'),
      editor: $('note-editor'),
      preview: $('note-preview'),
      suggest: $('note-suggest'),
      status: $('note-status'),
      info: $('notes-info'),
      backlinks: $('notes-backlinks'),
      backlinksCount: $('notes-backlinks-count'),
      outgoing: $('notes-outgoing'),
      noteTags: $('notes-note-tags'),
    };
    this.dialog = dialog;
    this.menu = new ContextMenu($('notes-menu'));
    this.storage = storage;
    this.prefsKey = prefsKey;

    this.vault = null;
    this.unsubscribe = null;
    this.mounted = false;
    this.loaded = false;
    this.eventsBound = false;
    this.visible = false;
    this.changeCount = 0; // quantas mudanças o cofre teve (para saber se mudou durante um envio)
    this.currentId = null;
    this.selectedFolder = null; // pasta clicada por último no explorador
    this.history = [];
    this.historyIndex = -1;
    this.dirty = false;
    this.saveError = null;
    this.lastSavedAt = null;
    this.flash = null; // mensagem temporária na barra de status
    this.timers = {};
    this.dragItem = null;
    this.suggestion = null; // estado do autocompletar de [[links]]

    const prefs = readPrefs(prefsKey);
    this.mode = MODES.includes(prefs.mode) ? prefs.mode : 'split';
    this.collapsed = new Set(Array.isArray(prefs.collapsed) ? prefs.collapsed : []);
    this.lastNoteId = prefs.lastNote ?? null;

    this.render = createNoteRenderer((target) => Boolean(this.vault?.resolve(target, this.currentNote())));
  }

  // ───────────────────────── ciclo de vida ─────────────────────────

  /** Carrega o cofre (só na primeira vez que a tela abre, ou de novo se falhou). */
  async mount() {
    if (this.mounted) return;
    this.mounted = true;
    if (!this.eventsBound) this.#bindEvents();

    let snapshot;
    try {
      snapshot = await this.storage.load();
    } catch (error) {
      // Sem os dados do servidor não dá para editar: gravar agora poderia apagar notas.
      this.mounted = false;
      this.#showLoadError(error.message);
      return;
    }
    this.loaded = true;
    this.el.emptyNew.textContent = '＋ Criar uma nota';
    this.el.emptyMessage.textContent = 'Nenhuma nota aberta.';
    this.#useVault(new Vault(snapshot ?? undefined));
    if (!snapshot) {
      const welcome = seedVault(this.vault);
      this.lastNoteId = welcome.id;
      await this.#saveNow();
    }
    if (this.storage.notice) this.#flash(this.storage.notice);
    // Abriu sem internet com mudanças ainda não enviadas: continua tentando enviar.
    if (this.storage.hasPending?.()) {
      this.dirty = true;
      this.#saveNow();
    }

    this.storage.onExternalChange(() => this.#reloadFromStorage());
    // A internet voltou: envia na hora o que ficou guardado aqui.
    onConnectionChange((online) => {
      this.#renderStatus();
      if (online && this.dirty) this.#saveNow();
    });
    this.#renderTree();
    this.#renderTagList();
    const start = this.vault.getNote(this.lastNoteId) ?? this.vault.recentNotes(1)[0];
    if (start) this.openNote(start.id);
    else this.#showEmpty();
    this.#applyMode();
  }

  #showLoadError(message) {
    this.el.body.hidden = true;
    this.el.empty.hidden = false;
    this.el.emptyMessage.textContent = `Não foi possível carregar as notas. ${message}`;
    this.el.emptyNew.textContent = '↻ Tentar de novo';
  }

  /** Chamado sempre que a tela de notas aparece. */
  show() {
    this.visible = true;
    this.#closeOverlays();
    if (this.currentId) this.#renderInfo();
  }

  /** Chamado quando o usuário sai da tela de notas: salva o que estiver pendente. */
  hide() {
    this.visible = false;
    this.menu.close({ restoreFocus: false });
    this.#hideSuggest();
    this.flush();
  }

  /** Salva já o que estiver pendente (a cópia no aparelho é gravada na hora). */
  flush() {
    if (this.dirty) this.#saveNow();
  }

  #useVault(vault) {
    this.unsubscribe?.();
    this.vault = vault;
    this.unsubscribe = vault.onChange((event) => this.#onVaultChange(event));
  }

  currentNote() {
    return this.currentId ? this.vault?.getNote(this.currentId) : null;
  }

  // ───────────────────────── eventos da tela ─────────────────────────

  #bindEvents() {
    this.eventsBound = true;
    const { el, root } = this;

    for (const tab of el.tabs) tab.addEventListener('click', () => this.#selectTab(tab.dataset.tab));
    el.newNote.addEventListener('click', () => this.createNote());
    el.emptyNew.addEventListener('click', () => (this.loaded ? this.createNote() : this.mount().then(() => this.show())));
    el.newFolder.addEventListener('click', () => this.#askNewFolder(this.#targetFolder()));
    el.collapse.addEventListener('click', () => {
      for (const folder of this.vault.listFolders()) this.collapsed.add(folder);
      this.#savePrefs();
      this.#renderTree();
    });

    // Explorador: um só ouvinte para a árvore inteira.
    el.tree.addEventListener('click', (event) => this.#onTreeClick(event));
    // Clicar no espaço vazio do explorador tira a seleção da pasta (como no Obsidian): a nota nova vai para a raiz.
    el.treeZone.addEventListener('click', (event) => {
      if (event.target.closest('.tree-row') || this.selectedFolder === null) return;
      this.selectedFolder = '';
      this.#renderTree();
    });
    el.tree.addEventListener('keydown', (event) => this.#onTreeKeydown(event));
    el.treeZone.addEventListener('contextmenu', (event) => this.#onTreeContextMenu(event));
    el.treeZone.addEventListener('dragstart', (event) => this.#onDragStart(event));
    el.treeZone.addEventListener('dragover', (event) => this.#onDragOver(event));
    el.treeZone.addEventListener('dragleave', (event) => this.#clearDropMarks(event));
    el.treeZone.addEventListener('drop', (event) => this.#onDrop(event));
    el.treeZone.addEventListener('dragend', () => this.#endDrag());

    // Busca.
    el.search.addEventListener('input', () => this.#debounce('search', () => this.#runSearch(), 150));
    el.search.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        el.results.querySelector('button')?.click();
      }
    });

    // Barra da nota.
    el.back.addEventListener('click', () => this.#goHistory(-1));
    el.forward.addEventListener('click', () => this.#goHistory(1));
    for (const button of el.modeButtons) button.addEventListener('click', () => this.setMode(button.dataset.mode));
    el.toggleSide.addEventListener('click', () => this.#toggleOverlay('side'));
    el.toggleInfo.addEventListener('click', () => this.#toggleOverlay('info'));
    // Em tela estreita, tocar na nota fecha a gaveta aberta.
    root.querySelector('.notes-main').addEventListener('pointerdown', (event) => {
      if (!event.target.closest('#notes-toggle-side, #notes-toggle-info')) this.#closeOverlays();
    });
    // Tela estreita (ou versão de celular): "Dividir" vira "Editar" (veja js/layout.js).
    window.argosLayout.onChange(() => this.#applyMode());

    // Título.
    el.title.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') {
        event.preventDefault();
        if (this.#commitTitle()) el.editor.focus();
      } else if (event.key === 'Escape') {
        event.preventDefault();
        this.#resetTitle();
        el.editor.focus();
      }
    });
    el.title.addEventListener('blur', () => {
      if (!this.#commitTitle()) this.#resetTitle({ keepError: true });
    });

    // Editor.
    el.editor.addEventListener('input', () => this.#onEditorInput());
    el.editor.addEventListener('keydown', (event) => this.#onEditorKeydown(event));
    el.editor.addEventListener('click', () => this.#updateSuggest());
    el.editor.addEventListener('blur', () => setTimeout(() => this.#hideSuggest(), 150));
    el.editor.addEventListener('scroll', () => this.#hideSuggest());
    el.suggest.addEventListener('mousedown', (event) => event.preventDefault()); // não tira o foco do editor
    el.suggest.addEventListener('click', (event) => {
      const option = event.target.closest('[data-index]');
      if (option) this.#acceptSuggestion(Number(option.dataset.index));
    });

    // Links e tags dentro do texto renderizado e dos painéis.
    for (const container of [el.preview, el.info, el.results]) {
      container.addEventListener('click', (event) => this.#onInternalLinkClick(event));
    }

    // Atalhos de teclado (só valem com a tela de notas aberta).
    document.addEventListener('keydown', (event) => this.#onGlobalKeydown(event));

    // Salva antes de a página fechar ou ir para segundo plano.
    const flush = () => {
      if (this.dirty) this.#saveNow();
    };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') flush();
    });
  }

  #onGlobalKeydown(event) {
    if (!this.visible || this.dialog.dialog.open) return;
    const ctrl = event.ctrlKey || event.metaKey;
    if (ctrl && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'e') {
      event.preventDefault();
      this.setMode(this.mode === 'read' ? 'edit' : 'read');
    } else if (event.altKey && !ctrl && event.code === 'KeyN') {
      event.preventDefault();
      this.createNote();
    } else if (ctrl && event.shiftKey && event.key.toLowerCase() === 'f') {
      event.preventDefault();
      this.#selectTab('search');
      this.#openOverlay('side');
      this.el.search.focus();
      this.el.search.select();
    } else if (event.key === 'Escape') {
      this.#closeOverlays();
    }
  }

  // ───────────────────────── mudanças no cofre ─────────────────────────

  #onVaultChange(event) {
    this.dirty = true;
    this.changeCount++;
    this.#debounce('save', () => this.#saveNow(), SAVE_DELAY_MS);

    if (event.type === 'structure') {
      this.#renderTree();
      const current = this.currentNote();
      if (this.currentId && !current) {
        // A nota aberta foi apagada (direto ou junto com a pasta).
        this.#openFallback();
      } else if (current) {
        this.#syncOpenNote(current);
      }
      this.#refreshPanels();
    } else if (event.type === 'content') {
      this.#debounce('panels', () => this.#refreshPanels(), REFRESH_DELAY_MS);
    }
  }

  /** Mantém título, caminho e texto da nota aberta em dia (ex.: links reescritos por um renomear). */
  #syncOpenNote(note) {
    if (document.activeElement !== this.el.title) this.el.title.value = note.title;
    this.el.path.textContent = note.folder ? `${note.folder} /` : '';
    if (this.el.editor.value !== note.content) {
      const { selectionStart, selectionEnd } = this.el.editor;
      this.el.editor.value = note.content;
      this.el.editor.setSelectionRange(selectionStart, selectionEnd);
    }
    this.#renderPreview();
  }

  #refreshPanels() {
    this.#renderTagList();
    if (this.el.search.value.trim()) this.#runSearch();
    if (this.currentId) {
      this.#renderInfo();
      this.#renderPreview();
    }
    this.#renderStatus();
  }

  // ───────────────────────── salvar ─────────────────────────

  async #saveNow() {
    clearTimeout(this.timers.save);
    if (!this.vault || !this.loaded) return;
    this.dirty = false;
    const sent = this.vault.toSnapshot();
    const changesBefore = this.changeCount;
    try {
      const merged = await this.storage.save(sent);
      this.saveError = null;
      this.lastSavedAt = new Date();
      if (merged) this.#applyMerged(sent, merged, changesBefore);
    } catch (error) {
      this.dirty = true;
      this.saveError = error.message;
      this.#debounce('save', () => this.#saveNow(), RETRY_DELAY_MS); // tenta de novo sozinho
    }
    this.#renderStatus();
  }

  /**
   * O servidor tinha mudanças de outro aparelho e o envio juntou as duas versões.
   * Se a pessoa continuou escrevendo durante o envio, junta isso também.
   */
  #applyMerged(sent, merged, changesBefore) {
    const editedMeanwhile = this.changeCount !== changesBefore;
    const snapshot = editedMeanwhile ? mergeSnapshots(sent, this.vault.toSnapshot(), merged).snapshot : merged;
    this.#replaceVault(snapshot);
    if (editedMeanwhile) {
      this.dirty = true;
      this.#debounce('save', () => this.#saveNow(), SAVE_DELAY_MS);
    }
    this.#flash('Notas juntadas com as mudanças de outro aparelho.');
  }

  /** Troca o cofre inteiro (dados novos do servidor) mantendo a nota aberta. */
  #replaceVault(snapshot) {
    this.#useVault(new Vault(snapshot));
    this.#renderTree();
    const current = this.currentNote();
    if (current) this.#syncOpenNote(current);
    else this.#openFallback();
    this.#refreshPanels();
  }

  /** Outro aparelho mudou as notas: recarrega, a menos que haja mudanças não salvas aqui. */
  async #reloadFromStorage() {
    if (this.dirty || !this.loaded) return; // as mudanças daqui serão juntadas ao salvar
    const snapshot = await this.storage.load().catch(() => null);
    if (!snapshot || this.dirty) return;
    this.#replaceVault(snapshot);
    this.#flash('Notas atualizadas com as mudanças de outro aparelho.');
  }

  // ───────────────────────── abrir notas ─────────────────────────

  openNote(id, { addToHistory = true, heading = '' } = {}) {
    const note = this.vault.getNote(id);
    if (!note) return;
    if (this.currentId && this.currentId !== id) this.#commitTitle();

    this.currentId = id;
    this.lastNoteId = id;
    this.#savePrefs();
    if (addToHistory) {
      this.history = this.history.slice(0, this.historyIndex + 1);
      if (this.history.at(-1) !== id) this.history.push(id);
      this.historyIndex = this.history.length - 1;
    }

    this.el.empty.hidden = true;
    this.el.body.hidden = false;
    this.el.title.value = note.title;
    this.el.titleError.hidden = true;
    this.el.path.textContent = note.folder ? `${note.folder} /` : '';
    this.el.editor.value = note.content;
    this.el.editor.scrollTop = 0;
    this.el.preview.scrollTop = 0;
    this.#hideSuggest();

    // Garante que a pasta da nota apareça aberta no explorador.
    for (let folder = note.folder; folder; folder = parentOf(folder)) this.collapsed.delete(folder);
    this.#renderTree();
    this.#renderPreview();
    this.#renderInfo();
    this.#renderStatus();
    this.#updateHistoryButtons();
    this.#closeOverlays();
    if (heading) this.#scrollToHeading(heading);
  }

  #openFallback() {
    const next = this.vault.recentNotes(1)[0];
    this.currentId = null;
    if (next) this.openNote(next.id, { addToHistory: false });
    else this.#showEmpty();
  }

  #showEmpty() {
    this.currentId = null;
    this.el.body.hidden = true;
    this.el.empty.hidden = false;
    this.el.path.textContent = '';
    this.#renderInfo();
    this.#renderStatus();
    this.#renderTree();
  }

  #goHistory(step) {
    let index = this.historyIndex + step;
    // Pula notas que foram apagadas.
    while (index >= 0 && index < this.history.length && !this.vault.getNote(this.history[index])) index += step;
    if (index < 0 || index >= this.history.length) return;
    this.historyIndex = index;
    this.openNote(this.history[index], { addToHistory: false });
  }

  #updateHistoryButtons() {
    const exists = (i) => i >= 0 && i < this.history.length && this.vault.getNote(this.history[i]);
    const canGo = (step) => {
      for (let i = this.historyIndex + step; i >= 0 && i < this.history.length; i += step) if (exists(i)) return true;
      return false;
    };
    this.el.back.disabled = !canGo(-1);
    this.el.forward.disabled = !canGo(1);
  }

  #scrollToHeading(heading) {
    if (this.#shownMode() === 'edit') this.setMode('read');
    const wanted = fold(heading.trim());
    const target = [...this.el.preview.querySelectorAll('h1, h2, h3, h4, h5, h6')].find(
      (h) => fold(h.textContent.trim()) === wanted,
    );
    target?.scrollIntoView({ block: 'start' });
  }

  // ───────────────────────── criar, renomear, mover, apagar ─────────────────────────

  /**
   * Pasta onde uma nova nota/pasta vai nascer: a selecionada no explorador ou a da nota aberta.
   * selectedFolder: null = nada escolhido (vale a pasta da nota aberta); '' = raiz escolhida de propósito.
   */
  #targetFolder() {
    if (this.selectedFolder === '') return '';
    if (this.selectedFolder !== null && this.vault.folderExists(this.selectedFolder)) return this.selectedFolder;
    return this.currentNote()?.folder ?? '';
  }

  createNote(folder = this.#targetFolder()) {
    if (!this.vault) return;
    const note = this.#attempt(() => this.vault.createNote({ folder }));
    if (!note) return;
    this.selectedFolder = null; // a nota nova fica selecionada (e a pasta dela vira o destino)
    this.openNote(note.id);
    if (this.mode === 'read') this.setMode('edit');
    this.el.title.focus();
    this.el.title.select();
  }

  /** Salva o título digitado. Devolve false se o nome for recusado. */
  #commitTitle() {
    const note = this.currentNote();
    if (!note) return true;
    const value = this.el.title.value;
    if (value.trim() === note.title) {
      this.el.title.value = note.title;
      this.el.titleError.hidden = true;
      return true;
    }
    try {
      const updated = this.vault.renameNote(note.id, value);
      this.el.titleError.hidden = true;
      if (updated > 0) this.#flash(`${updated} ${updated === 1 ? 'link atualizado' : 'links atualizados'}.`);
      return true;
    } catch (error) {
      if (!(error instanceof VaultError)) throw error;
      this.el.titleError.textContent = error.message;
      this.el.titleError.hidden = false;
      return false;
    }
  }

  #resetTitle({ keepError = false } = {}) {
    const note = this.currentNote();
    if (note) this.el.title.value = note.title;
    if (!keepError) this.el.titleError.hidden = true;
  }

  async #askNewFolder(parent) {
    await this.dialog.ask({
      title: 'Nova pasta',
      message: parent ? `Dentro de "${parent}".` : 'Na raiz do cofre.',
      input: { label: 'Nome da pasta', value: '' },
      okLabel: 'Criar',
      onConfirm: (name) => {
        if (!name.trim()) throw new VaultError('O nome da pasta não pode ficar vazio.');
        if (name.includes('/')) throw new VaultError('Use o nome de uma pasta só, sem "/".');
        const path = this.vault.createFolder(parent ? `${parent}/${name}` : name);
        this.collapsed.delete(parent);
        this.selectedFolder = path;
      },
    });
    this.#renderTree();
  }

  async #askRenameNote(id) {
    const note = this.vault.getNote(id);
    if (!note) return;
    let updated = 0;
    const result = await this.dialog.ask({
      title: 'Renomear nota',
      input: { label: 'Novo nome', value: note.title },
      okLabel: 'Renomear',
      onConfirm: (title) => {
        updated = this.vault.renameNote(id, title);
      },
    });
    if (result !== null && updated > 0) this.#flash(`${updated} ${updated === 1 ? 'link atualizado' : 'links atualizados'}.`);
  }

  async #askRenameFolder(path) {
    await this.dialog.ask({
      title: 'Renomear pasta',
      input: { label: 'Novo nome', value: baseName(path) },
      okLabel: 'Renomear',
      onConfirm: (name) => {
        if (name.includes('/')) throw new VaultError('Use o nome de uma pasta só, sem "/".');
        this.vault.renameFolder(path, name);
      },
    });
  }

  /** Lista de destinos para "Mover para…" (sem a própria pasta e suas subpastas). */
  #folderOptions(excludePath = null) {
    const folders = this.vault
      .listFolders()
      .filter((f) => excludePath === null || !(f === excludePath || f.startsWith(`${excludePath}/`)));
    return [{ value: '', label: '/ (raiz)' }, ...folders.map((f) => ({ value: f, label: f }))];
  }

  async #askMoveNote(id) {
    const note = this.vault.getNote(id);
    if (!note) return;
    await this.dialog.ask({
      title: `Mover "${note.title}"`,
      select: { label: 'Para a pasta', options: this.#folderOptions(), value: note.folder },
      okLabel: 'Mover',
      onConfirm: (folder) => this.vault.moveNote(id, folder),
    });
  }

  async #askMoveFolder(path) {
    await this.dialog.ask({
      title: `Mover a pasta "${baseName(path)}"`,
      select: { label: 'Para dentro de', options: this.#folderOptions(path), value: parentOf(path) },
      okLabel: 'Mover',
      onConfirm: (parent) => this.vault.moveFolder(path, parent),
    });
  }

  async #askDeleteNote(id) {
    const note = this.vault.getNote(id);
    if (!note) return;
    const backlinks = this.vault.getBacklinks(id).length;
    const ok = await this.dialog.ask({
      title: `Apagar "${note.title}"?`,
      message:
        'Isso não pode ser desfeito.' +
        (backlinks ? ` ${backlinks} ${backlinks === 1 ? 'nota aponta' : 'notas apontam'} para ela; esses links ficarão sem destino.` : ''),
      okLabel: 'Apagar',
      danger: true,
    });
    if (ok) this.#attempt(() => this.vault.deleteNote(id));
  }

  async #askDeleteFolder(path) {
    const count = this.vault.countNotesIn(path);
    const ok = await this.dialog.ask({
      title: `Apagar a pasta "${baseName(path)}"?`,
      message: count
        ? `${count} ${count === 1 ? 'nota dentro dela também será apagada' : 'notas dentro dela também serão apagadas'}. Isso não pode ser desfeito.`
        : 'A pasta está vazia.',
      okLabel: 'Apagar',
      danger: true,
    });
    if (!ok) return;
    if (this.#attempt(() => this.vault.deleteFolder(path)) !== undefined && this.selectedFolder?.startsWith(path)) {
      this.selectedFolder = null;
    }
  }

  /** Roda uma ação do cofre; se for recusada, mostra o motivo na barra de status. */
  #attempt(action) {
    try {
      return action();
    } catch (error) {
      if (!(error instanceof VaultError)) throw error;
      this.#flash(error.message, 'error');
      return undefined;
    }
  }

  // ───────────────────────── explorador de arquivos ─────────────────────────

  #renderTree() {
    if (!this.vault) return;
    const folders = this.vault.listFolders();
    const notes = this.vault.listNotes();
    const childrenOf = new Map([['', { folders: [], notes: [] }]]);
    for (const folder of folders) childrenOf.set(folder, { folders: [], notes: [] });
    for (const folder of folders) childrenOf.get(parentOf(folder)).folders.push(folder);
    for (const note of notes) childrenOf.get(note.folder).notes.push(note);

    const byName = (a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base', numeric: true });
    const build = (folder, depth) => {
      const { folders: subfolders, notes: folderNotes } = childrenOf.get(folder);
      const items = [];
      for (const sub of [...subfolders].sort((a, b) => byName(baseName(a), baseName(b)))) {
        const open = !this.collapsed.has(sub);
        const item = element('li');
        item.setAttribute('role', 'none');
        const row = this.#treeRow({ kind: 'folder', key: sub, name: baseName(sub), depth, open });
        item.append(row);
        if (open) {
          const group = element('ul', 'tree-group');
          group.setAttribute('role', 'group');
          group.style.setProperty('--depth', depth); // posição da linha-guia da pasta
          group.append(...build(sub, depth + 1));
          item.append(group);
        }
        items.push(item);
      }
      for (const note of [...folderNotes].sort((a, b) => byName(a.title, b.title))) {
        const item = element('li');
        item.setAttribute('role', 'none');
        item.append(this.#treeRow({ kind: 'note', key: note.id, name: note.title, depth }));
        items.push(item);
      }
      return items;
    };

    const items = build('', 0);
    if (items.length === 0) {
      const empty = element('li', 'tree-empty', 'Nenhuma nota ainda.');
      this.el.tree.replaceChildren(empty);
    } else {
      this.el.tree.replaceChildren(...items);
    }
    this.#renderTarget();
  }

  /** Mostra, acima da árvore, em que pasta o "＋ nota" vai criar, e marca essa pasta na árvore. */
  #renderTarget() {
    const target = this.#targetFolder();
    this.el.treeTarget.replaceChildren(
      element('span', 'dim', 'nova nota em '),
      element('strong', null, target ? target.replaceAll('/', ' / ') : 'raiz do cofre'),
    );
    for (const row of this.el.tree.querySelectorAll('.tree-folder')) {
      row.classList.toggle('is-target', row.dataset.key === target);
    }
  }

  #treeRow({ kind, key, name, depth, open = false }) {
    const row = element('div', `tree-row tree-${kind}`);
    row.setAttribute('role', 'treeitem');
    row.tabIndex = 0;
    row.draggable = true;
    row.style.setProperty('--depth', depth);
    row.dataset.kind = kind;
    row.dataset.key = key;
    if (kind === 'folder') {
      row.setAttribute('aria-expanded', String(open));
      row.classList.toggle('selected', this.selectedFolder === key);
      row.setAttribute('aria-selected', String(this.selectedFolder === key));
    } else {
      row.classList.toggle('active', key === this.currentId);
      if (key === this.currentId) row.setAttribute('aria-current', 'true');
    }
    const icon = element('span', 'tree-icon', kind === 'folder' ? (open ? '▾' : '▸') : '◇');
    icon.setAttribute('aria-hidden', 'true');
    const label = element('span', 'tree-name', name);
    const more = element('button', 'tree-more', '⋯');
    more.type = 'button';
    more.tabIndex = -1;
    more.setAttribute('aria-label', `Ações de ${name}`);
    row.append(icon, label);
    if (kind === 'folder') {
      // atalho para criar a nota direto nesta pasta
      const add = element('button', 'tree-add', '＋');
      add.type = 'button';
      add.tabIndex = -1;
      add.title = `Nova nota em ${name}`;
      add.setAttribute('aria-label', `Nova nota em ${name}`);
      row.append(add);
    }
    row.append(more);
    return row;
  }

  #onTreeClick(event) {
    const row = event.target.closest('.tree-row');
    if (!row) return;
    if (event.target.closest('.tree-add')) {
      this.createNote(row.dataset.key);
      return;
    }
    if (event.target.closest('.tree-more')) {
      const rect = event.target.getBoundingClientRect();
      this.#openItemMenu(row, rect.left, rect.bottom + 4);
      return;
    }
    this.#activateRow(row);
  }

  #activateRow(row) {
    const { kind, key } = row.dataset;
    if (kind === 'folder') {
      this.selectedFolder = key;
      if (this.collapsed.has(key)) this.collapsed.delete(key);
      else this.collapsed.add(key);
      this.#savePrefs();
      this.#renderTree();
      this.el.tree.querySelector(`.tree-row[data-kind="folder"][data-key="${CSS.escape(key)}"]`)?.focus();
    } else {
      this.selectedFolder = null;
      this.openNote(key);
    }
  }

  #onTreeKeydown(event) {
    const row = event.target.closest('.tree-row');
    if (!row) return;
    const rows = [...this.el.tree.querySelectorAll('.tree-row')];
    const index = rows.indexOf(row);
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault();
      this.#activateRow(row);
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      rows[index + (event.key === 'ArrowDown' ? 1 : -1)]?.focus();
    } else if (event.key === 'F2') {
      event.preventDefault();
      if (row.dataset.kind === 'note') this.#askRenameNote(row.dataset.key);
      else this.#askRenameFolder(row.dataset.key);
    } else if (event.key === 'Delete') {
      event.preventDefault();
      if (row.dataset.kind === 'note') this.#askDeleteNote(row.dataset.key);
      else this.#askDeleteFolder(row.dataset.key);
    } else if (event.key === 'ContextMenu' || (event.shiftKey && event.key === 'F10')) {
      event.preventDefault();
      const rect = row.getBoundingClientRect();
      this.#openItemMenu(row, rect.left + 24, rect.bottom);
    }
  }

  #onTreeContextMenu(event) {
    event.preventDefault();
    const row = event.target.closest('.tree-row');
    if (row) {
      this.#openItemMenu(row, event.clientX, event.clientY);
    } else {
      this.menu.open(event.clientX, event.clientY, [
        { label: 'Nova nota', action: () => this.createNote('') },
        { label: 'Nova pasta', action: () => this.#askNewFolder('') },
      ]);
    }
  }

  #openItemMenu(row, x, y) {
    const { kind, key } = row.dataset;
    if (kind === 'note') {
      this.menu.open(x, y, [
        { label: 'Abrir', action: () => this.openNote(key) },
        { label: 'Renomear', action: () => this.#askRenameNote(key) },
        { label: 'Mover para…', action: () => this.#askMoveNote(key) },
        'separator',
        { label: 'Apagar', danger: true, action: () => this.#askDeleteNote(key) },
      ]);
    } else {
      this.menu.open(x, y, [
        { label: 'Nova nota aqui', action: () => this.createNote(key) },
        { label: 'Nova pasta aqui', action: () => this.#askNewFolder(key) },
        { label: 'Renomear', action: () => this.#askRenameFolder(key) },
        { label: 'Mover para…', action: () => this.#askMoveFolder(key) },
        'separator',
        { label: 'Apagar', danger: true, action: () => this.#askDeleteFolder(key) },
      ]);
    }
  }

  // ── arrastar e soltar ──

  #onDragStart(event) {
    const row = event.target.closest('.tree-row');
    if (!row) return;
    this.dragItem = { kind: row.dataset.kind, key: row.dataset.key };
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', row.querySelector('.tree-name').textContent);
    row.classList.add('dragging');
  }

  /** Pasta onde o item cairia: a pasta sob o cursor, a pasta da nota sob o cursor, ou a raiz. */
  #dropFolderFor(target) {
    const row = target.closest('.tree-row');
    if (!row) return '';
    if (row.dataset.kind === 'folder') return row.dataset.key;
    return this.vault.getNote(row.dataset.key)?.folder ?? '';
  }

  #canDrop(folder) {
    const item = this.dragItem;
    if (!item) return false;
    if (item.kind === 'note') return this.vault.getNote(item.key)?.folder !== folder;
    return folder !== parentOf(item.key) && folder !== item.key && !folder.startsWith(`${item.key}/`);
  }

  #onDragOver(event) {
    if (!this.dragItem) return;
    const folder = this.#dropFolderFor(event.target);
    if (!this.#canDrop(folder)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    this.#clearDropMarks();
    const mark = folder
      ? this.el.tree.querySelector(`.tree-row[data-kind="folder"][data-key="${CSS.escape(folder)}"]`)
      : this.el.treeZone;
    mark?.classList.add('drop-target');
  }

  #clearDropMarks() {
    for (const node of this.root.querySelectorAll('.drop-target')) node.classList.remove('drop-target');
  }

  #onDrop(event) {
    if (!this.dragItem) return;
    event.preventDefault();
    const folder = this.#dropFolderFor(event.target);
    const allowed = this.#canDrop(folder);
    const item = this.dragItem;
    this.#endDrag();
    if (!allowed) return;
    if (item.kind === 'note') this.#attempt(() => this.vault.moveNote(item.key, folder));
    else this.#attempt(() => this.vault.moveFolder(item.key, folder));
    if (folder) {
      this.collapsed.delete(folder);
      this.#renderTree();
    }
  }

  #endDrag() {
    this.dragItem = null;
    this.#clearDropMarks();
    for (const node of this.root.querySelectorAll('.dragging')) node.classList.remove('dragging');
  }

  // ───────────────────────── editor e pré-visualização ─────────────────────────

  setMode(mode) {
    if (!MODES.includes(mode)) return;
    this.mode = mode;
    this.#savePrefs();
    this.#applyMode();
  }

  /** O modo que está valendo na tela (em tela estreita, "dividir" mostra só o editor). */
  #shownMode() {
    return this.mode === 'split' && window.argosLayout.isNarrow() ? 'edit' : this.mode;
  }

  #applyMode() {
    const shown = this.#shownMode();
    this.el.panes2.dataset.show = shown;
    for (const button of this.el.modeButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.mode === shown));
    }
    this.#hideSuggest();
    this.#renderPreview();
  }

  #onEditorInput() {
    const note = this.currentNote();
    if (!note) return;
    this.vault.updateContent(note.id, this.el.editor.value);
    if (this.#shownMode() !== 'edit') {
      cancelAnimationFrame(this.timers.previewFrame);
      this.timers.previewFrame = requestAnimationFrame(() => this.#renderPreview());
    }
    this.#renderStatus();
    this.#updateSuggest();
  }

  #renderPreview() {
    const note = this.currentNote();
    if (!note || this.#shownMode() === 'edit') return;
    this.el.preview.innerHTML = note.content.trim()
      ? this.render(note.content)
      : '<p class="preview-empty">Nota vazia. Mude para Editar para escrever.</p>';
  }

  /** Cliques em [[links]] e #tags no texto renderizado, nos painéis e nos resultados. */
  #onInternalLinkClick(event) {
    const link = event.target.closest('a.wikilink, a.tag, [data-open-note], [data-create-note]');
    if (!link) return;
    event.preventDefault();
    if (link.matches('a.tag')) {
      this.#searchTag(link.dataset.tag);
    } else if (link.dataset.openNote) {
      this.openNote(link.dataset.openNote);
    } else if (link.dataset.createNote) {
      this.#followLink(link.dataset.createNote, '');
    } else {
      this.#followLink(link.dataset.target, link.dataset.heading);
    }
  }

  /** Abre a nota do link; se não existir, cria (como no Obsidian). */
  #followLink(target, heading) {
    const existing = this.vault.resolve(target, this.currentNote());
    if (existing) {
      this.openNote(existing.id, { heading });
      return;
    }
    const clean = target.replace(/^\/+/, '');
    const note = this.#attempt(() =>
      this.vault.createNote({ folder: parentOf(clean), title: baseName(clean) }),
    );
    if (note) {
      this.openNote(note.id);
      this.#flash(`Nota "${note.title}" criada.`);
    }
  }

  // ── autocompletar [[links]] ──

  /** Se o cursor está logo depois de "[[algo", mostra sugestões de notas. */
  #updateSuggest() {
    const editor = this.el.editor;
    if (editor.selectionStart !== editor.selectionEnd) return this.#hideSuggest();
    const caret = editor.selectionStart;
    const before = editor.value.slice(0, caret);
    const open = before.lastIndexOf('[[');
    if (open < 0) return this.#hideSuggest();
    const query = before.slice(open + 2);
    if (/[\]\n|#]/.test(query) || query.length > 80) return this.#hideSuggest();

    const wanted = fold(query.trim());
    const current = this.currentNote();
    const matches = this.vault
      .listNotes()
      .filter((note) => note.id !== current?.id)
      .map((note) => ({ note, title: fold(note.title), path: fold(notePath(note)) }))
      .filter(({ title, path }) => !wanted || title.includes(wanted) || path.includes(wanted))
      .sort((a, b) => Number(b.title.startsWith(wanted)) - Number(a.title.startsWith(wanted)) || a.title.localeCompare(b.title))
      .slice(0, 8)
      .map(({ note }) => note);

    if (matches.length === 0) return this.#hideSuggest();
    const keepIndex = this.suggestion?.open === open ? Math.min(this.suggestion.index, matches.length - 1) : 0;
    this.suggestion = { open, caret, matches, index: keepIndex };
    this.#renderSuggest();
  }

  #renderSuggest() {
    const { matches, index } = this.suggestion;
    const items = matches.map((note, i) => {
      const item = element('li', i === index ? 'active' : '');
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', String(i === index));
      item.dataset.index = i;
      item.append(element('span', 'suggest-title', note.title));
      if (note.folder) item.append(element('span', 'suggest-path', note.folder));
      return item;
    });
    this.el.suggest.replaceChildren(...items);
    this.el.suggest.hidden = false;
    this.#positionSuggest();
  }

  /** Põe a lista de sugestões logo abaixo do cursor, usando uma cópia invisível do texto. */
  #positionSuggest() {
    const editor = this.el.editor;
    const style = getComputedStyle(editor);
    const mirror = element('div');
    for (const prop of ['font', 'letterSpacing', 'lineHeight', 'padding', 'border', 'boxSizing', 'whiteSpace', 'wordWrap', 'overflowWrap', 'tabSize']) {
      mirror.style[prop] = style[prop];
    }
    Object.assign(mirror.style, {
      position: 'absolute',
      visibility: 'hidden',
      whiteSpace: 'pre-wrap',
      overflowWrap: 'break-word',
      width: `${editor.clientWidth}px`,
    });
    mirror.textContent = editor.value.slice(0, this.suggestion.caret);
    const marker = element('span', null, '​');
    mirror.append(marker);
    document.body.append(mirror);
    const lineHeight = parseFloat(style.lineHeight) || 20;
    const caretTop = marker.offsetTop - editor.scrollTop + editor.offsetTop;
    const width = this.el.suggest.offsetWidth;
    const left = Math.min(marker.offsetLeft + editor.offsetLeft, editor.offsetLeft + editor.clientWidth - width);
    mirror.remove();
    // Abaixo do cursor; se não couber, acima dele.
    const height = this.el.suggest.offsetHeight;
    let top = caretTop + lineHeight;
    if (top + height > this.el.body.clientHeight && caretTop - height >= 0) top = caretTop - height;
    this.el.suggest.style.top = `${Math.max(0, top)}px`;
    this.el.suggest.style.left = `${Math.max(editor.offsetLeft, left)}px`;
  }

  #hideSuggest() {
    this.suggestion = null;
    this.el.suggest.hidden = true;
  }

  #acceptSuggestion(index) {
    const suggestion = this.suggestion;
    if (!suggestion) return;
    const note = suggestion.matches[index];
    const editor = this.el.editor;
    const current = this.currentNote();
    const text = this.vault.resolve(note.title, current)?.id === note.id ? note.title : notePath(note);
    const closing = editor.value.slice(suggestion.caret, suggestion.caret + 2) === ']]' ? 2 : 0;
    this.#hideSuggest();
    editor.focus();
    editor.setSelectionRange(suggestion.open, suggestion.caret + closing);
    insertText(editor, `[[${text}]]`);
  }

  #onEditorKeydown(event) {
    if (!this.suggestion) return;
    const count = this.suggestion.matches.length;
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      this.suggestion.index = (this.suggestion.index + step + count) % count;
      this.#renderSuggest();
    } else if (event.key === 'Enter' || event.key === 'Tab') {
      event.preventDefault();
      this.#acceptSuggestion(this.suggestion.index);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      this.#hideSuggest();
    }
  }

  // ───────────────────────── painéis: links, tags, busca ─────────────────────────

  #renderInfo() {
    const note = this.currentNote();
    const { backlinks, backlinksCount, outgoing, noteTags } = this.el;
    if (!note) {
      backlinks.replaceChildren(element('li', 'info-empty', 'Abra uma nota.'));
      outgoing.replaceChildren();
      noteTags.replaceChildren();
      backlinksCount.textContent = '';
      return;
    }

    const backs = this.vault.getBacklinks(note.id);
    backlinksCount.textContent = backs.length ? String(backs.length) : '';
    backlinks.replaceChildren(
      ...(backs.length
        ? backs.map(({ note: source, snippet }) => {
            const button = element('button', 'info-item');
            button.type = 'button';
            button.dataset.openNote = source.id;
            button.append(element('span', 'item-title', source.title), snippetNode(snippet));
            const item = element('li');
            item.append(button);
            return item;
          })
        : [element('li', 'info-empty', 'Nenhuma nota aponta para esta ainda.')]),
    );

    const links = this.vault.getOutgoingLinks(note.id);
    outgoing.replaceChildren(
      ...(links.length
        ? links.map(({ target, note: linked }) => {
            const button = element('button', `info-item${linked ? '' : ' unresolved'}`);
            button.type = 'button';
            if (linked) {
              button.dataset.openNote = linked.id;
              button.append(element('span', 'item-title', linked.title));
            } else {
              button.dataset.createNote = target;
              button.title = 'A nota não existe. Clique para criar.';
              button.append(element('span', 'item-title', target), element('span', 'item-hint', 'criar nota'));
            }
            const item = element('li');
            item.append(button);
            return item;
          })
        : [element('li', 'info-empty', 'Nenhum link. Escreva [[ para ligar a outra nota.')]),
    );

    const tags = this.vault.getTags(note.id);
    noteTags.replaceChildren(
      ...(tags.length ? tags.map((tag) => tagChip(tag)) : [element('span', 'info-empty', 'Sem tags.')]),
    );
  }

  #renderTagList() {
    if (!this.vault) return;
    const tags = this.vault.getTagCounts();
    this.el.tagsMeta.textContent = tags.length
      ? `${tags.length} ${tags.length === 1 ? 'tag' : 'tags'}`
      : 'Nenhuma tag. Escreva #assunto em uma nota.';
    this.el.tags.replaceChildren(
      ...tags.map(({ tag, count }) => {
        const button = element('button', 'tag-row');
        button.type = 'button';
        button.append(element('span', 'tag-name', `#${tag}`), element('span', 'tag-count', String(count)));
        button.addEventListener('click', () => this.#searchTag(tag));
        const item = element('li');
        item.append(button);
        return item;
      }),
    );
  }

  #searchTag(tag) {
    this.#selectTab('search');
    this.#openOverlay('side');
    this.el.search.value = `tag:${tag}`;
    this.#runSearch();
  }

  #runSearch() {
    const query = this.el.search.value;
    if (!query.trim()) {
      this.el.searchMeta.textContent = 'Digite para buscar em todas as notas.';
      this.el.results.replaceChildren();
      return;
    }
    const results = this.vault.search(query);
    this.el.searchMeta.textContent =
      results.length === 0 ? 'Nada encontrado.' : `${results.length} ${results.length === 1 ? 'nota' : 'notas'}`;
    this.el.results.replaceChildren(
      ...results.slice(0, 100).map(({ note, snippet }) => {
        const button = element('button', 'info-item');
        button.type = 'button';
        button.dataset.openNote = note.id;
        button.classList.toggle('active', note.id === this.currentId);
        button.append(element('span', 'item-title', note.title));
        if (note.folder) button.append(element('span', 'item-hint', note.folder));
        if (snippet) button.append(snippetNode(snippet));
        const item = element('li');
        item.append(button);
        return item;
      }),
    );
  }

  #selectTab(name) {
    for (const tab of this.el.tabs) tab.setAttribute('aria-selected', String(tab.dataset.tab === name));
    for (const pane of this.el.panes) pane.hidden = pane.dataset.pane !== name;
    if (name === 'search' && !this.el.search.value.trim()) this.#runSearch();
  }

  // ───────────────────────── barra de status e telas estreitas ─────────────────────────

  #renderStatus() {
    const parts = [];
    const note = this.currentNote();
    if (note) {
      const words = wordCount(note.content);
      parts.push(`${words} ${words === 1 ? 'palavra' : 'palavras'}`, `${note.content.length} caracteres`);
    }
    let state = '';
    let kind = '';
    if (this.saveError && !isOnline()) {
      state = 'offline · guardado neste aparelho';
      kind = 'offline';
    } else if (this.saveError) {
      state = `⚠ ${this.saveError}`;
      kind = 'error';
    } else if (this.dirty) {
      state = 'salvando…';
    } else if (this.lastSavedAt) {
      state = `salvo às ${timeLabel(this.lastSavedAt)}`;
    }
    if (this.flash) {
      state = this.flash.message;
      kind = this.flash.kind;
    }
    if (state) parts.push(state);
    this.el.status.textContent = parts.join(' · ');
    this.el.status.dataset.kind = kind;
  }

  #flash(message, kind = 'info') {
    this.flash = { message, kind };
    this.#renderStatus();
    clearTimeout(this.timers.flash);
    this.timers.flash = setTimeout(() => {
      this.flash = null;
      this.#renderStatus();
    }, 4000);
  }

  #toggleOverlay(which) {
    const open = !this.root.classList.contains(`show-${which}`);
    this.#closeOverlays();
    if (open) this.#openOverlay(which);
  }

  #openOverlay(which) {
    this.root.classList.add(`show-${which}`);
  }

  #closeOverlays() {
    this.root.classList.remove('show-side', 'show-info');
  }

  // ───────────────────────── utilidades ─────────────────────────

  #debounce(name, fn, delay) {
    clearTimeout(this.timers[name]);
    this.timers[name] = setTimeout(fn, delay);
  }

  #savePrefs() {
    writePrefs(this.prefsKey, { mode: this.mode, lastNote: this.lastNoteId, collapsed: [...this.collapsed] });
  }
}

/** Trecho de texto com a parte encontrada destacada (sem usar innerHTML). */
function snippetNode({ before, match, after }) {
  const node = element('span', 'snippet');
  node.append(before, element('mark', null, match), after);
  return node;
}

function tagChip(tag) {
  const link = element('a', 'tag', `#${tag}`);
  link.href = '#notas';
  link.dataset.tag = tag;
  return link;
}

/**
 * Insere texto no lugar da seleção mantendo o "desfazer" (Ctrl+Z) do navegador.
 * execCommand é antigo, mas é o único jeito de manter o histórico do campo;
 * se não existir, usa setRangeText e avisa a mudança manualmente.
 */
function insertText(textarea, text) {
  const ok = typeof document.execCommand === 'function' && document.execCommand('insertText', false, text);
  if (!ok) {
    textarea.setRangeText(text, textarea.selectionStart, textarea.selectionEnd, 'end');
    textarea.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

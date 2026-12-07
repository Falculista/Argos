/**
 * Aba Arquivos (#arquivos): um gerenciador de pastas, como o do Hermes Agent.
 *
 * À esquerda, o conteúdo da pasta aberta; à direita, os detalhes do item
 * escolhido, com as ações (estudar, renomear, mover, apagar). Os dados
 * vêm de files.js; esta tela só desenha e chama as funções de lá.
 */
import {
  allFolders, createItem, deleteItem, descendantsOf, getItem, listFolder, loadFiles, onFilesChange, pathTo, updateItem,
} from './files.js';
import { renderResultCard } from './research.js';

const ICONS = { pasta: '▣', artigo: '◆', livro: '▤', material: '◎', texto: '≡' };
const KIND_LABELS = { pasta: 'pasta', artigo: 'artigo', livro: 'livro', material: 'material', texto: 'texto' };
const MAX_UPLOAD_BYTES = 250 * 1024;
const countLabel = (n) => (n === 1 ? '1 item' : `${n} itens`);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(label, onClick, className = 'chip') {
  const node = el('button', className, label);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export class FilesView {
  /**
   * @param {HTMLElement} root  a seção #files-view
   * @param {object} options
   * @param {import('../dialogs.js').Dialog} options.dialog
   * @param {(item: object) => void} options.onStudy  abre o item no chat do orientador
   */
  constructor(root, { dialog, onStudy }) {
    this.root = root;
    this.dialog = dialog;
    this.onStudy = onStudy;
    this.folderId = null; // pasta aberta (null = raiz)
    this.selectedId = null; // item com os detalhes abertos
    this.el = {
      crumbs: root.querySelector('[data-role="crumbs"]'),
      list: root.querySelector('[data-role="list"]'),
      detail: root.querySelector('[data-role="detail"]'),
      message: root.querySelector('[data-role="message"]'),
      upload: root.querySelector('[data-role="upload"]'),
    };
    root.querySelector('[data-action="new-folder"]').addEventListener('click', () => this.#newFolder());
    root.querySelector('[data-action="new-text"]').addEventListener('click', () => this.#newText());
    root.querySelector('[data-action="upload"]').addEventListener('click', () => this.el.upload.click());
    this.el.upload.addEventListener('change', () => this.#upload([...this.el.upload.files]));
    onFilesChange(() => this.#render());
  }

  async show() {
    this.#say('');
    try {
      await loadFiles();
    } catch (error) {
      this.#say(`Não consegui carregar os arquivos: ${error.message}`, 'error');
    }
    this.#render();
  }

  #say(text, kind = '') {
    this.el.message.textContent = text;
    this.el.message.dataset.kind = kind;
  }

  /** Roda uma ação que fala com o servidor e mostra o erro, se houver. */
  async #try(work) {
    try {
      await work();
    } catch (error) {
      this.#say(error.message, 'error');
    }
  }

  // ───────────────────────── desenho ─────────────────────────

  #render() {
    if (this.folderId && !getItem(this.folderId)) this.folderId = null; // a pasta foi apagada
    if (this.selectedId && !getItem(this.selectedId)) this.selectedId = null;
    this.#renderCrumbs();
    this.#renderList();
    this.#renderDetail();
  }

  #renderCrumbs() {
    const parts = pathTo(this.folderId).map((folder, index, all) => {
      if (index === all.length - 1) return el('span', 'crumb current', folder.name);
      return button(folder.name, () => this.#open(folder.id), 'crumb');
    });
    this.el.crumbs.replaceChildren(...parts.flatMap((part, i) => (i ? [el('span', 'crumb-sep', '/'), part] : [part])));
  }

  #renderList() {
    const items = listFolder(this.folderId);
    if (items.length === 0) {
      this.el.list.replaceChildren(
        el('li', 'file-empty', this.folderId ? 'Pasta vazia.' : 'Nada aqui ainda. Crie uma pasta, envie um texto ou salve resultados das buscas.'),
      );
      return;
    }
    this.el.list.replaceChildren(
      ...items.map((item) => {
        const row = el('li', 'file-row');
        if (item.id === this.selectedId) row.classList.add('selected');
        const main = button('', () => (item.kind === 'pasta' ? this.#open(item.id) : this.#select(item.id)), 'file-main');
        main.append(el('span', `file-icon kind-${item.kind}`, ICONS[item.kind]), el('span', 'file-name', item.name));
        const count = item.kind === 'pasta' ? countLabel(listFolder(item.id).length) : KIND_LABELS[item.kind];
        main.append(el('span', 'file-kind', count));
        const more = button('⋯', () => this.#select(item.id), 'file-more');
        more.setAttribute('aria-label', `Detalhes de ${item.name}`);
        row.append(main, more);
        return row;
      }),
    );
  }

  #renderDetail() {
    const item = this.selectedId && getItem(this.selectedId);
    this.root.classList.toggle('has-detail', Boolean(item));
    this.el.detail.hidden = !item;
    if (!item) return this.el.detail.replaceChildren();

    const head = el('div', 'detail-head');
    head.append(el('span', `file-icon kind-${item.kind}`, ICONS[item.kind]), el('h3', null, item.name));
    head.append(button('✕', () => this.#select(null), 'detail-close'));
    const parts = [head];

    if (item.kind === 'pasta') {
      parts.push(el('p', 'dim', `${countLabel(listFolder(item.id).length)} dentro.`), button('Abrir pasta', () => this.#open(item.id), 'chip primary'));
    } else if (item.kind === 'texto') {
      const area = el('textarea', 'detail-text');
      area.value = item.data.texto ?? '';
      area.rows = 14;
      area.spellcheck = false;
      const save = button('Salvar texto', () => this.#try(async () => {
        await updateItem(item.id, { data: { ...item.data, texto: area.value } });
        this.#say('Texto salvo.', 'ok');
      }), 'chip');
      parts.push(area, save);
    } else {
      parts.push(renderResultCard(item.data));
    }

    const actions = el('div', 'detail-actions');
    if (item.kind === 'artigo' || item.kind === 'texto') {
      actions.append(button('Estudar com o orientador', () => this.onStudy(item), 'chip primary'));
    }
    actions.append(
      button('Renomear', () => this.#rename(item)),
      button('Mover', () => this.#move(item)),
      button('Apagar', () => this.#delete(item), 'chip danger'),
    );
    parts.push(actions);
    this.el.detail.replaceChildren(...parts);
  }

  #open(folderId) {
    this.folderId = folderId;
    this.selectedId = null;
    this.#say('');
    this.#render();
  }

  #select(id) {
    this.selectedId = id;
    this.#render();
  }

  // ───────────────────────── ações ─────────────────────────

  async #askName(title, value = '') {
    const name = await this.dialog.ask({
      title,
      input: { label: 'Nome', value },
      okLabel: 'Salvar',
      onConfirm: (text) => {
        if (!text.trim()) throw new Error('Escreva um nome.');
      },
    });
    return typeof name === 'string' ? name.trim() : null;
  }

  async #newFolder() {
    const name = await this.#askName('Nova pasta');
    if (name) await this.#try(() => createItem({ parentId: this.folderId, kind: 'pasta', name }));
  }

  async #newText() {
    const name = await this.#askName('Novo texto');
    if (!name) return;
    await this.#try(async () => {
      const item = await createItem({ parentId: this.folderId, kind: 'texto', name, data: { texto: '' } });
      this.#select(item.id);
      this.el.detail.querySelector('textarea')?.focus();
    });
  }

  /** Arquivos de texto (.txt, .md) viram itens "texto". PDF ainda não: o conteúdo precisa ser texto. */
  async #upload(files) {
    this.el.upload.value = '';
    for (const file of files) {
      if (!/\.(txt|md|markdown)$/i.test(file.name)) {
        this.#say(`${file.name}: por enquanto só .txt e .md. De um PDF, copie o texto e use "＋ Texto".`, 'error');
        continue;
      }
      if (file.size > MAX_UPLOAD_BYTES) {
        this.#say(`${file.name}: grande demais (até 250 KB).`, 'error');
        continue;
      }
      const texto = await file.text();
      await this.#try(() => createItem({ parentId: this.folderId, kind: 'texto', name: file.name, data: { texto } }));
    }
  }

  async #rename(item) {
    const name = await this.#askName('Renomear', item.name);
    if (name && name !== item.name) await this.#try(() => updateItem(item.id, { name }));
  }

  async #move(item) {
    const blocked = new Set(descendantsOf(item.id));
    const options = [{ value: '', label: 'Arquivos (raiz)' }, ...allFolders().filter((f) => !blocked.has(f.id)).map((f) => ({ value: f.id, label: f.label }))];
    const target = await this.dialog.ask({
      title: `Mover "${item.name}"`,
      select: { label: 'Para a pasta', options, value: item.parentId ?? '' },
      okLabel: 'Mover',
    });
    if (target === null) return;
    const parentId = target || null;
    if (parentId !== item.parentId) await this.#try(() => updateItem(item.id, { parentId }));
  }

  async #delete(item) {
    const inside = item.kind === 'pasta' ? descendantsOf(item.id).length - 1 : 0;
    const ok = await this.dialog.ask({
      title: `Apagar "${item.name}"?`,
      message: inside ? `A pasta e os ${inside} itens dentro dela serão apagados.` : 'Isso não pode ser desfeito.',
      okLabel: 'Apagar',
      danger: true,
    });
    if (ok) await this.#try(() => deleteItem(item.id));
  }
}

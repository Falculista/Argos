/**
 * O "cofre" de notas: pastas, notas e as regras entre elas.
 *
 * Esta classe só cuida dos dados em memória. Ela não sabe nada da tela nem
 * de onde os dados ficam guardados (isso é o trabalho de storage.js).
 * Toda mudança avisa quem estiver ouvindo via onChange().
 *
 * Conceitos:
 *   - Uma nota tem id, título, pasta, conteúdo (Markdown) e datas.
 *   - Uma pasta é um caminho como "Neurociência/Sono" ("" é a raiz).
 *   - O "caminho" de uma nota é pasta + "/" + título.
 *   - Dentro de uma pasta, não pode haver dois títulos iguais (ignorando maiúsculas).
 *   - Links [[Título]] apontam para notas pelo título (ou pelo caminho, se houver ambiguidade).
 *   - Renomear ou mover uma nota atualiza os links que apontam para ela.
 */
import { randomId } from '../ids.js';
import {
  FORBIDDEN_NAME_CHARS,
  extractTags,
  findWikilinks,
  fold,
  formatWikilink,
  hasTag,
  parseQuery,
  snippetAround,
} from './parse.js';

export const SNAPSHOT_VERSION = 1;
const DEFAULT_TITLE = 'Sem título';
const MAX_NAME_LENGTH = 120;

/** Erro de regra do cofre (nome inválido, nome repetido...). A mensagem vai direto para a tela. */
export class VaultError extends Error {
  constructor(message) {
    super(message);
    this.name = 'VaultError';
  }
}

export function emptySnapshot() {
  return { version: SNAPSHOT_VERSION, notes: [], folders: [] };
}

// ───────────────────────── nomes e caminhos ─────────────────────────

/** Confere um nome de nota ou pasta e devolve a versão limpa (sem espaços nas pontas). */
export function validateName(name, kind = 'nota') {
  const clean = String(name ?? '').trim();
  if (!clean) throw new VaultError(`O nome da ${kind} não pode ficar vazio.`);
  if (clean.length > MAX_NAME_LENGTH) throw new VaultError(`O nome da ${kind} é longo demais.`);
  if (FORBIDDEN_NAME_CHARS.test(clean)) {
    throw new VaultError('O nome não pode ter estes caracteres: \\ / : * ? " < > | # ^ [ ]');
  }
  if (clean === '.' || clean === '..') throw new VaultError('Nome inválido.');
  return clean;
}

/** "  A / B /" → "A/B". Confere cada parte do caminho. */
export function normalizeFolder(path) {
  const parts = String(path ?? '')
    .split('/')
    .map((part) => part.trim())
    .filter(Boolean);
  return parts.map((part) => validateName(part, 'pasta')).join('/');
}

export function parentOf(folder) {
  const slash = folder.lastIndexOf('/');
  return slash < 0 ? '' : folder.slice(0, slash);
}

export function baseName(folder) {
  return folder.slice(folder.lastIndexOf('/') + 1);
}

export function notePath(note) {
  return note.folder ? `${note.folder}/${note.title}` : note.title;
}

const sameName = (a, b) => a.toLowerCase() === b.toLowerCase();
const isInFolder = (folder, root) => folder === root || folder.startsWith(`${root}/`);

// ───────────────────────── o cofre ─────────────────────────

export class Vault {
  #notes = new Map(); // id → nota
  #folders = new Set(); // pastas criadas (inclusive vazias)
  #listeners = new Set();
  #titleIndex = null; // título em minúsculas → [notas]; refeito quando a estrutura muda
  #parsed = new Map(); // id → { content, links, tags }, para não reler o texto à toa
  #now;
  #newId;

  /**
   * @param {object} snapshot  dados salvos (veja toSnapshot)
   * @param {object} [options] permite trocar relógio e gerador de ids (útil nos testes)
   */
  constructor(snapshot = emptySnapshot(), { now = () => Date.now(), newId = randomId } = {}) {
    this.#now = now;
    this.#newId = newId;
    this.#load(snapshot);
  }

  /** Carrega dados salvos, tolerando dados incompletos ou repetidos. */
  #load(snapshot) {
    for (const folder of snapshot?.folders ?? []) {
      try {
        const clean = normalizeFolder(folder);
        if (clean) this.#folders.add(clean);
      } catch {
        // Pasta com nome inválido: ignorada.
      }
    }
    for (const raw of snapshot?.notes ?? []) {
      if (!raw || typeof raw.id !== 'string' || this.#notes.has(raw.id)) continue;
      let folder = '';
      let title;
      try {
        folder = normalizeFolder(raw.folder);
      } catch {
        folder = '';
      }
      try {
        title = validateName(raw.title);
      } catch {
        title = DEFAULT_TITLE;
      }
      const note = {
        id: raw.id,
        title: this.#uniqueTitle(folder, title),
        folder,
        content: typeof raw.content === 'string' ? raw.content : '',
        createdAt: Number(raw.createdAt) || this.#now(),
        updatedAt: Number(raw.updatedAt) || this.#now(),
      };
      this.#notes.set(note.id, note);
      this.#titleIndex = null;
    }
  }

  /** Cópia simples dos dados, pronta para salvar como JSON. */
  toSnapshot() {
    return {
      version: SNAPSHOT_VERSION,
      notes: [...this.#notes.values()].map((note) => ({ ...note })),
      folders: [...this.#folders].sort(),
    };
  }

  // ── avisos de mudança ──

  /**
   * Escuta mudanças. O ouvinte recebe { type, ... }:
   *   type 'structure' → pastas ou notas criadas, renomeadas, movidas ou apagadas
   *   type 'content'   → texto de uma nota mudou ({ id })
   * Devolve uma função que para de escutar.
   */
  onChange(listener) {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  #emit(event) {
    for (const listener of this.#listeners) listener(event);
  }

  #structureChanged(detail = {}) {
    this.#titleIndex = null;
    this.#emit({ type: 'structure', ...detail });
  }

  // ── leitura ──

  getNote(id) {
    return this.#notes.get(id) ?? null;
  }

  /** Notas em ordem de caminho. */
  listNotes() {
    return [...this.#notes.values()].sort((a, b) => notePath(a).localeCompare(notePath(b), 'pt-BR'));
  }

  /** Todas as pastas: as criadas e as que existem por conter notas (com as pastas-mãe). */
  listFolders() {
    const all = new Set();
    const addWithParents = (folder) => {
      for (let current = folder; current; current = parentOf(current)) all.add(current);
    };
    for (const folder of this.#folders) addWithParents(folder);
    for (const note of this.#notes.values()) addWithParents(note.folder);
    return [...all].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  }

  folderExists(path) {
    return path === '' || this.listFolders().some((folder) => sameName(folder, path));
  }

  /** Notas mais recentes primeiro. */
  recentNotes(limit = 10) {
    return [...this.#notes.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, limit);
  }

  get size() {
    return this.#notes.size;
  }

  // ── notas ──

  /**
   * Cria uma nota. Sem título, usa "Sem título", "Sem título 2"...
   * @returns a nota criada
   */
  createNote({ folder = '', title, content = '' } = {}) {
    const cleanFolder = this.#canonicalFolder(normalizeFolder(folder));
    let cleanTitle;
    if (title === undefined || title === null || String(title).trim() === '') {
      cleanTitle = this.#uniqueTitle(cleanFolder, DEFAULT_TITLE);
    } else {
      cleanTitle = validateName(title);
      this.#assertTitleFree(cleanFolder, cleanTitle);
    }
    const now = this.#now();
    const note = { id: this.#newId(), title: cleanTitle, folder: cleanFolder, content, createdAt: now, updatedAt: now };
    this.#notes.set(note.id, note);
    if (cleanFolder) this.#folders.add(cleanFolder);
    this.#structureChanged({ action: 'create', id: note.id });
    return note;
  }

  updateContent(id, content) {
    const note = this.#require(id);
    if (note.content === content) return;
    note.content = content;
    note.updatedAt = this.#now();
    this.#emit({ type: 'content', id });
  }

  /** Renomeia a nota e atualiza os links que apontam para ela. Devolve quantos links mudaram. */
  renameNote(id, newTitle) {
    const note = this.#require(id);
    const title = validateName(newTitle);
    if (title === note.title) return 0;
    this.#assertTitleFree(note.folder, title, id);
    return this.#changeNotes([note], () => {
      note.title = title;
      note.updatedAt = this.#now();
    }, { action: 'rename', id });
  }

  /** Move a nota para outra pasta ("" é a raiz). Devolve quantos links mudaram. */
  moveNote(id, folder) {
    const note = this.#require(id);
    const target = this.#canonicalFolder(normalizeFolder(folder));
    if (target === note.folder) return 0;
    this.#assertTitleFree(target, note.title, id);
    return this.#changeNotes([note], () => {
      note.folder = target;
      note.updatedAt = this.#now();
      if (target) this.#folders.add(target);
    }, { action: 'move', id });
  }

  deleteNote(id) {
    this.#require(id);
    this.#notes.delete(id);
    this.#parsed.delete(id);
    this.#structureChanged({ action: 'delete', id });
  }

  // ── pastas ──

  createFolder(path) {
    const clean = normalizeFolder(path);
    if (!clean) throw new VaultError('O nome da pasta não pode ficar vazio.');
    if (this.folderExists(clean)) throw new VaultError(`Já existe uma pasta "${clean}".`);
    this.#folders.add(this.#canonicalFolder(clean));
    this.#structureChanged({ action: 'create-folder', path: clean });
    return clean;
  }

  /** Renomeia a pasta (só o último nome do caminho). */
  renameFolder(path, newName) {
    const name = validateName(newName, 'pasta');
    const parent = parentOf(path);
    return this.#relocateFolder(path, parent ? `${parent}/${name}` : name);
  }

  /** Move a pasta (com tudo dentro) para dentro de outra ("" é a raiz). */
  moveFolder(path, newParent) {
    const parent = this.#canonicalFolder(normalizeFolder(newParent));
    if (isInFolder(parent, path)) throw new VaultError('Uma pasta não pode ir para dentro dela mesma.');
    return this.#relocateFolder(path, parent ? `${parent}/${baseName(path)}` : baseName(path));
  }

  /** Apaga a pasta e tudo dentro dela. Devolve quantas notas foram apagadas. */
  deleteFolder(path) {
    if (!path || !this.folderExists(path)) throw new VaultError('Pasta não encontrada.');
    let removed = 0;
    for (const note of [...this.#notes.values()]) {
      if (isInFolder(note.folder, path)) {
        this.#notes.delete(note.id);
        this.#parsed.delete(note.id);
        removed += 1;
      }
    }
    for (const folder of [...this.#folders]) {
      if (isInFolder(folder, path)) this.#folders.delete(folder);
    }
    this.#structureChanged({ action: 'delete-folder', path });
    return removed;
  }

  /** Quantas notas há dentro da pasta (incluindo subpastas). */
  countNotesIn(path) {
    return [...this.#notes.values()].filter((note) => isInFolder(note.folder, path)).length;
  }

  #relocateFolder(oldPath, newPath) {
    if (!oldPath || !this.folderExists(oldPath)) throw new VaultError('Pasta não encontrada.');
    const target = normalizeFolder(newPath);
    if (target === oldPath) return 0;
    const onlyCaseChange = sameName(target, oldPath);
    if (!onlyCaseChange && this.folderExists(target)) throw new VaultError(`Já existe uma pasta "${target}".`);

    const moving = [...this.#notes.values()].filter((note) => isInFolder(note.folder, oldPath));
    const swap = (folder) => target + folder.slice(oldPath.length);
    return this.#changeNotes(moving, () => {
      for (const note of moving) note.folder = swap(note.folder);
      for (const folder of [...this.#folders]) {
        if (isInFolder(folder, oldPath)) {
          this.#folders.delete(folder);
          this.#folders.add(swap(folder));
        }
      }
      // Garante que a pasta continue existindo mesmo que só existisse por conter notas.
      this.#folders.add(target);
    }, { action: 'move-folder', from: oldPath, to: target });
  }

  // ── links ──

  /**
   * Encontra a nota de um link.
   * "Nota" procura pelo título; "Pasta/Nota" pelo caminho. Se houver mais de
   * uma nota com o mesmo título, prefere a da mesma pasta de quem linka.
   */
  resolve(target, fromNote = null) {
    const wanted = String(target ?? '').trim().replace(/^\/+/, '').replace(/\.md$/i, '').toLowerCase();
    if (!wanted) return null;
    if (wanted.includes('/')) {
      return this.listNotes().find((note) => notePath(note).toLowerCase() === wanted) ?? null;
    }
    const candidates = this.#index().get(wanted) ?? [];
    if (candidates.length <= 1) return candidates[0] ?? null;
    // Sem nota na mesma pasta, vence o caminho mais curto (como no Obsidian).
    return (
      candidates.find((note) => note.folder === fromNote?.folder) ??
      [...candidates].sort((x, y) => notePath(x).length - notePath(y).length)[0]
    );
  }

  /** Links que saem da nota, sem repetição: [{ target, note | null }] */
  getOutgoingLinks(id) {
    const note = this.#require(id);
    const seen = new Map();
    for (const link of this.#parse(note).links) {
      const resolved = this.resolve(link.target, note);
      const key = resolved ? resolved.id : `?${link.target.toLowerCase()}`;
      if (!seen.has(key)) seen.set(key, { target: link.target, note: resolved });
    }
    return [...seen.values()];
  }

  /** Notas que apontam para esta, com um trecho do texto em volta do link. */
  getBacklinks(id) {
    const target = this.#require(id);
    const result = [];
    for (const note of this.listNotes()) {
      if (note.id === id) continue;
      const links = this.#parse(note).links.filter((link) => this.resolve(link.target, note)?.id === target.id);
      if (links.length === 0) continue;
      const first = links[0];
      result.push({ note, count: links.length, snippet: snippetAround(note.content, first.start, first.end - first.start, 60) });
    }
    return result;
  }

  // ── tags ──

  getTags(id) {
    return this.#parse(this.#require(id)).tags;
  }

  /** Todas as tags com a quantidade de notas que usam cada uma, em ordem alfabética. */
  getTagCounts() {
    const counts = new Map();
    for (const note of this.#notes.values()) {
      for (const tag of this.#parse(note).tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts.entries()]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => a.tag.localeCompare(b.tag, 'pt-BR'));
  }

  // ── busca ──

  /**
   * Busca por palavras (todas precisam aparecer, no título ou no texto),
   * "frases exatas" e tag:nome. Ignora maiúsculas e acentos.
   * @returns {Array<{note, snippet: {before, match, after} | null}>}
   */
  search(query) {
    const { terms, tags } = parseQuery(query);
    if (terms.length === 0 && tags.length === 0) return [];

    const results = [];
    for (const note of this.#notes.values()) {
      if (tags.length && !tags.every((tag) => hasTag(this.#parse(note).tags, tag))) continue;

      const title = fold(note.title);
      const content = fold(note.content);
      if (!terms.every((term) => title.includes(term) || content.includes(term))) continue;

      let score = 0;
      let snippet = null;
      for (const term of terms) {
        if (title.includes(term)) score += 10;
        const at = content.indexOf(term);
        if (at >= 0) {
          score += 1;
          snippet ??= snippetAround(note.content, at, term.length);
        }
      }
      results.push({ note, score, snippet });
    }
    return results
      .sort((a, b) => b.score - a.score || b.note.updatedAt - a.note.updatedAt)
      .map(({ note, snippet }) => ({ note, snippet }));
  }

  // ── auxiliares internos ──

  #require(id) {
    const note = this.#notes.get(id);
    if (!note) throw new VaultError('Nota não encontrada.');
    return note;
  }

  /** Usa a grafia já existente de uma pasta ("neuro" vira "Neuro" se essa existir). */
  #canonicalFolder(path) {
    if (!path) return '';
    return this.listFolders().find((folder) => sameName(folder, path)) ?? path;
  }

  #assertTitleFree(folder, title, exceptId = null) {
    const taken = [...this.#notes.values()].some(
      (note) => note.id !== exceptId && sameName(note.folder, folder) && sameName(note.title, title),
    );
    if (taken) {
      const where = folder ? `na pasta "${folder}"` : 'na raiz';
      throw new VaultError(`Já existe uma nota "${title}" ${where}.`);
    }
  }

  #uniqueTitle(folder, base) {
    const taken = (title) =>
      [...this.#notes.values()].some((note) => sameName(note.folder, folder) && sameName(note.title, title));
    if (!taken(base)) return base;
    for (let n = 2; ; n += 1) {
      const candidate = `${base} ${n}`;
      if (!taken(candidate)) return candidate;
    }
  }

  #index() {
    if (!this.#titleIndex) {
      this.#titleIndex = new Map();
      for (const note of this.listNotes()) {
        const key = note.title.toLowerCase();
        if (!this.#titleIndex.has(key)) this.#titleIndex.set(key, []);
        this.#titleIndex.get(key).push(note);
      }
    }
    return this.#titleIndex;
  }

  #parse(note) {
    const cached = this.#parsed.get(note.id);
    if (cached && cached.content === note.content) return cached;
    const parsed = { content: note.content, links: findWikilinks(note.content), tags: extractTags(note.content) };
    this.#parsed.set(note.id, parsed);
    return parsed;
  }

  /**
   * Aplica uma mudança de nome ou de pasta em algumas notas e conserta
   * os links que apontavam para elas. Devolve quantos links foram reescritos.
   */
  #changeNotes(changed, applyChange, detail) {
    const changedIds = new Set(changed.map((note) => note.id));

    // 1. Antes da mudança: anota quais links apontam para as notas afetadas.
    const pending = [];
    for (const source of this.#notes.values()) {
      const hits = this.#parse(source).links
        .map((link) => ({ link, target: this.resolve(link.target, source) }))
        .filter(({ target }) => target && changedIds.has(target.id));
      if (hits.length) pending.push({ source, hits });
    }

    // 2. Faz a mudança.
    applyChange();
    this.#titleIndex = null;

    // 3. Reescreve os links (do fim para o começo, para não bagunçar as posições).
    let rewritten = 0;
    for (const { source, hits } of pending) {
      let content = source.content;
      for (const { link, target } of [...hits].reverse()) {
        const replacement = formatWikilink({ ...link, target: this.#linkTextFor(target, source, link.target) });
        if (content.slice(link.start, link.end) !== replacement) {
          content = content.slice(0, link.start) + replacement + content.slice(link.end);
          rewritten += 1;
        }
      }
      if (content !== source.content) {
        source.content = content;
        source.updatedAt = this.#now();
      }
    }

    this.#structureChanged(detail);
    return rewritten;
  }

  /** Texto do link para uma nota: o título, ou o caminho se só o título for ambíguo. */
  #linkTextFor(target, source, previousText) {
    if (!previousText.includes('/') && this.resolve(target.title, source)?.id === target.id) {
      return target.title;
    }
    return notePath(target);
  }
}

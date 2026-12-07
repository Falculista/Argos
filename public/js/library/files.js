/**
 * Dados da aba Arquivos: pastas e itens salvos, guardados na conta.
 *
 * Cada item: { id, parentId, kind, name, data, createdAt, updatedAt }
 *   kind: 'pasta' | 'artigo' | 'livro' | 'material' | 'texto'
 *   parentId: id da pasta onde está (null = raiz)
 *   data: detalhes (artigo/livro/material: o resultado da busca; texto: { texto })
 *
 * Como em sessions.js, tudo é carregado uma vez e fica numa cópia na
 * memória; cada mudança atualiza a cópia na hora e avisa o servidor.
 */
import { api } from '../api.js';
import { randomId } from '../ids.js';

let cache = [];
let loaded = null;
const listeners = new Set();

const newId = () => randomId().replaceAll('-', '').slice(0, 16);
const notify = () => listeners.forEach((listener) => listener());

/** Avisa quando algo muda (para a tela redesenhar). @returns {() => void} */
export function onFilesChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Carrega uma vez (as próximas chamadas reaproveitam). */
export function loadFiles() {
  loaded ??= api('GET', '/api/files').then(({ files }) => {
    cache = files;
    notify();
  });
  loaded.catch(() => (loaded = null)); // deixa tentar de novo
  return loaded;
}

/** Conteúdo de uma pasta: pastas primeiro, depois os itens, em ordem alfabética. */
export function listFolder(parentId) {
  return cache.filter((item) => item.parentId === parentId).sort(byFoldersFirst);
}

function byFoldersFirst(a, b) {
  if ((a.kind === 'pasta') !== (b.kind === 'pasta')) return a.kind === 'pasta' ? -1 : 1;
  return a.name.localeCompare(b.name, 'pt-BR');
}

export const getItem = (id) => cache.find((item) => item.id === id) ?? null;

/** Itens que podem ser estudados com o orientador (artigos e textos), do mais novo para o mais antigo. */
export const studyableItems = () =>
  cache.filter((item) => item.kind === 'artigo' || item.kind === 'texto').sort((a, b) => b.updatedAt - a.updatedAt);

/** Caminho da raiz até a pasta: [{ id: null, name: 'Arquivos' }, ...]. */
export function pathTo(folderId) {
  const path = [];
  for (let id = folderId; id; id = getItem(id)?.parentId ?? null) path.unshift(getItem(id));
  return [{ id: null, name: 'Arquivos' }, ...path.filter(Boolean)];
}

/** Todas as pastas, com o caminho por extenso (para escolher destino). */
export function allFolders() {
  return cache
    .filter((item) => item.kind === 'pasta')
    .map((item) => ({ id: item.id, label: pathTo(item.id).slice(1).map((p) => p.name).join(' / ') }))
    .sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
}

/** Pasta e todas as subpastas (para não mover uma pasta para dentro dela mesma). */
export function descendantsOf(id) {
  const result = [id];
  for (let i = 0; i < result.length; i += 1) {
    for (const item of cache) if (item.parentId === result[i]) result.push(item.id);
  }
  return result;
}

async function put(item) {
  const { id, ...body } = item;
  await api('PUT', `/api/files/${id}`, { body });
}

/** Cria um item. @returns {Promise<object>} o item criado */
export async function createItem({ parentId = null, kind, name, data = {} }) {
  const now = Date.now();
  const item = { id: newId(), parentId, kind, name: name.trim().slice(0, 200), data, createdAt: now, updatedAt: now };
  cache = [...cache, item];
  notify();
  try {
    await put(item);
  } catch (error) {
    cache = cache.filter((i) => i.id !== item.id);
    notify();
    throw error;
  }
  return item;
}

/** Muda nome, pasta ou dados de um item. */
export async function updateItem(id, changes) {
  const before = getItem(id);
  const after = { ...before, ...changes, updatedAt: Date.now() };
  cache = cache.map((item) => (item.id === id ? after : item));
  notify();
  try {
    await put(after);
  } catch (error) {
    cache = cache.map((item) => (item.id === id ? before : item));
    notify();
    throw error;
  }
}

/** Apaga um item; se for pasta, apaga tudo o que tem dentro. */
export async function deleteItem(id) {
  const ids = descendantsOf(id).reverse(); // de dentro para fora
  cache = cache.filter((item) => !ids.includes(item.id));
  notify();
  for (const each of ids) await api('DELETE', `/api/files/${each}`);
}

/** Acha (ou cria) uma pasta pelo nome dentro de `parentId`. */
export async function ensureFolder(name, parentId = null) {
  const found = cache.find((item) => item.kind === 'pasta' && item.parentId === parentId && item.name === name);
  return found ?? createItem({ parentId, kind: 'pasta', name });
}

/** Texto que o orientador lê quando a pessoa escolhe estudar um item salvo. */
export function itemAsText(item) {
  if (item.kind === 'texto') return `${item.name}\n\n${item.data.texto ?? ''}`;
  const d = item.data;
  return [
    d.titulo ?? item.name,
    [d.fonte, d.data].filter(Boolean).join(' · '),
    d.link,
    d.etiquetas?.length ? `Etiquetas: ${d.etiquetas.join(', ')}` : '',
    d.qualidade ? `Qualidade da evidência: ${d.qualidade.nivel} (${d.qualidade.motivo})` : '',
    '',
    d.resumo,
  ]
    .filter((line) => line !== undefined && line !== null)
    .join('\n')
    .trim();
}

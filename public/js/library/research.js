/**
 * Buscas: artigos por tema (no chat de Artigos), livros e materiais gratuitos
 * (na aba Materiais). O servidor faz a busca e devolve uma lista de itens:
 *
 *   { itens: [{ titulo, link, fonte, data, resumo, etiquetas, qualidade }], observacao, verificado }
 *
 * `verificado` diz se os resultados foram conferidos na web. Aqui ficam a
 * chamada, o desenho dos cartões de resultado e o "salvar em Arquivos".
 */
import { api } from '../api.js';
import { createItem, ensureFolder } from './files.js';

export const LEVELS = ['introdutório', 'intermediário', 'avançado'];

/** Onde cada tipo de resultado é salvo em Arquivos, e com que tipo de item. */
const SAVE_AS = {
  artigos: { folder: 'Artigos', kind: 'artigo' },
  livros: { folder: 'Livros', kind: 'livro' },
  materiais: { folder: 'Materiais gratuitos', kind: 'material' },
};

/**
 * @param {{ kind: 'artigos'|'livros'|'materiais', topic: string, level?: string, model: string }} request
 * @param {AbortSignal} [signal]
 */
export const research = (request, signal) => api('POST', '/api/research', { body: request, signal });

/** Salva um resultado em Arquivos › <tipo> › <tema>. @returns {Promise<string>} o caminho, para avisar a pessoa */
export async function saveResult(kind, topic, item) {
  const { folder, kind: itemKind } = SAVE_AS[kind];
  const root = await ensureFolder(folder);
  const sub = await ensureFolder(topic.slice(0, 80), root.id);
  await createItem({ parentId: sub.id, kind: itemKind, name: item.titulo, data: item });
  return `${folder} / ${sub.name}`;
}

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

/** Título com link (só https), fonte, etiquetas, qualidade e resumo. Usado também em Arquivos. */
export function renderResultCard(item) {
  const card = el('article', 'result-card');
  const title = el('h4', 'result-title');
  if (/^https:\/\//i.test(item.link ?? '')) {
    const link = el('a', null, item.titulo);
    link.href = item.link;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    title.append(link);
  } else title.textContent = item.titulo;
  card.append(title);

  const meta = [item.fonte, item.data].filter(Boolean).join(' · ');
  if (meta) card.append(el('p', 'result-meta', meta));

  const tags = el('div', 'result-tags');
  if (item.qualidade) {
    const quality = el('span', `tag quality quality-${item.qualidade.nivel === 'média' ? 'media' : item.qualidade.nivel}`, `qualidade ${item.qualidade.nivel}`);
    quality.title = item.qualidade.motivo;
    tags.append(quality);
  }
  for (const tag of item.etiquetas ?? []) tags.append(el('span', 'tag', tag));
  if (tags.childElementCount) card.append(tags);

  if (item.resumo) card.append(el('p', 'result-summary', item.resumo));
  if (item.qualidade?.motivo) card.append(el('p', 'result-why', `Por que essa qualidade: ${item.qualidade.motivo}`));
  return card;
}

/**
 * Desenha a lista de resultados dentro de `container`.
 * @param {object} result  resposta de research()
 * @param {Array<{ label: string, run: (item: object, button: HTMLButtonElement) => void }>} actions  botões de cada cartão
 */
export function renderResults(container, result, actions) {
  container.replaceChildren();
  if (!result.verificado) {
    container.append(
      el('p', 'result-warning', 'Sem busca na web aqui: estes resultados vêm do conhecimento do Claude e podem estar desatualizados. Confira os links.'),
    );
  }
  if (result.observacao) container.append(el('p', 'result-note', result.observacao));
  if (result.itens.length === 0) container.append(el('p', 'dim', 'Nada encontrado. Tente outro tema.'));
  for (const item of result.itens) {
    const card = renderResultCard(item);
    const row = el('div', 'result-actions');
    for (const action of actions) {
      const button = el('button', 'chip', action.label);
      button.type = 'button';
      button.addEventListener('click', () => action.run(item, button));
      row.append(button);
    }
    card.append(row);
    container.append(card);
  }
}

/** Mostra o andamento ("buscando…") com o tempo que passou: buscas reais levam de 30 s a 2 min. */
export function showSearching(container, text) {
  const line = el('p', 'result-loading', text);
  container.replaceChildren(line);
  const started = Date.now();
  const timer = setInterval(() => {
    line.textContent = `${text} ${Math.round((Date.now() - started) / 1000)} s`;
  }, 1000);
  return () => clearInterval(timer);
}

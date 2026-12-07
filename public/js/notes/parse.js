/**
 * Leitura do texto das notas: links [[entre notas]], #tags e busca.
 *
 * Tudo aqui é função pura (sem tela e sem armazenamento), para poder ser
 * testado sozinho (veja test/notes.test.js).
 */

/** Caracteres proibidos em nomes de nota e de pasta (como no Obsidian). */
export const FORBIDDEN_NAME_CHARS = /[\\/:*?"<>|#^[\]]/;

// ───────────────────────── trechos de código ─────────────────────────

/**
 * Devolve os intervalos [início, fim) do texto que são código:
 * blocos cercados por ``` ou ~~~ e código em linha entre crases.
 * Links e tags dentro de código são ignorados, como no Obsidian.
 */
export function findCodeRanges(text) {
  const ranges = [];

  // Blocos cercados: uma linha que começa com ``` ou ~~~ abre, e outra igual fecha.
  const fence = /^ {0,3}(`{3,}|~{3,})[^\n]*$/gm;
  let open = null;
  let match;
  while ((match = fence.exec(text))) {
    const marker = match[1];
    if (!open) {
      open = { start: match.index, char: marker[0], length: marker.length };
    } else if (marker[0] === open.char && marker.length >= open.length) {
      ranges.push([open.start, match.index + match[0].length]);
      open = null;
    }
  }
  if (open) ranges.push([open.start, text.length]); // bloco sem fechamento vai até o fim

  // Código em linha: `assim` (fora dos blocos; não atravessa linha em branco).
  const inline = /(?<!`)(`+)(?!`)((?:(?!\n[ \t]*\n)[\s\S])+?)(?<!`)\1(?!`)/g;
  while ((match = inline.exec(text))) {
    const start = match.index;
    if (!isInside(ranges, start)) ranges.push([start, start + match[0].length]);
  }

  return ranges.sort((a, b) => a[0] - b[0]);
}

function isInside(ranges, index) {
  return ranges.some(([start, end]) => index >= start && index < end);
}

// ───────────────────────── links [[entre notas]] ─────────────────────────

/**
 * Encontra os links [[...]] do texto (fora de código).
 * Formatos aceitos: [[Nota]], [[Pasta/Nota]], [[Nota|texto]], [[Nota#Seção]].
 *
 * @returns {Array<{start: number, end: number, target: string, heading: string, alias: string}>}
 */
export function findWikilinks(text) {
  const code = findCodeRanges(text);
  const links = [];
  const pattern = /\[\[([^[\]\n]+?)\]\]/g;
  let match;
  while ((match = pattern.exec(text))) {
    if (isInside(code, match.index)) continue;
    const parsed = parseLinkInner(match[1]);
    if (!parsed.target) continue;
    links.push({ start: match.index, end: match.index + match[0].length, ...parsed });
  }
  return links;
}

/** Separa "Pasta/Nota#Seção|texto" em alvo, seção e texto. */
export function parseLinkInner(inner) {
  const pipe = inner.indexOf('|');
  const alias = pipe >= 0 ? inner.slice(pipe + 1).trim() : '';
  const withoutAlias = pipe >= 0 ? inner.slice(0, pipe) : inner;
  const hash = withoutAlias.indexOf('#');
  const heading = hash >= 0 ? withoutAlias.slice(hash + 1).trim() : '';
  const target = (hash >= 0 ? withoutAlias.slice(0, hash) : withoutAlias).trim().replace(/\.md$/i, '');
  return { target, heading, alias };
}

/** Monta o texto de um link a partir das partes (inverso de parseLinkInner). */
export function formatWikilink({ target, heading, alias }) {
  return `[[${target}${heading ? `#${heading}` : ''}${alias ? `|${alias}` : ''}]]`;
}

// ───────────────────────── #tags ─────────────────────────

/**
 * Tags: # seguido de letras, números, _, - ou / (para tags aninhadas),
 * com pelo menos uma letra. Precisam vir no início da linha ou depois de
 * espaço ou pontuação, para não confundir com títulos ("# Título") ou
 * endereços ("site.com/#parte").
 */
const TAG_PATTERN = /(^|[\s(,;!?])#([\p{L}\p{N}_\-/]*[\p{L}_][\p{L}\p{N}_\-/]*)/gu;

/** @returns {Array<{start: number, end: number, tag: string}>} posições do "#tag" (sem o prefixo) */
export function findTags(text) {
  const code = findCodeRanges(text);
  const tags = [];
  let match;
  TAG_PATTERN.lastIndex = 0;
  while ((match = TAG_PATTERN.exec(text))) {
    const start = match.index + match[1].length;
    if (isInside(code, start) || isInsideWikilink(text, start)) continue;
    const tag = match[2].replace(/\/+$/, '');
    if (tag) tags.push({ start, end: start + 1 + tag.length, tag });
  }
  return tags;
}

/** Evita ler "[[Nota#Seção]]" como a tag #Seção. */
function isInsideWikilink(text, index) {
  const open = text.lastIndexOf('[[', index);
  if (open < 0) return false;
  const close = text.indexOf(']]', open);
  const newline = text.indexOf('\n', open);
  return close > index && (newline < 0 || newline > index);
}

/** Tags normalizadas (minúsculas, sem repetição) de um texto. */
export function extractTags(text) {
  return [...new Set(findTags(text).map((t) => t.tag.toLowerCase()))];
}

// ───────────────────────── busca ─────────────────────────

/**
 * Deixa o texto em minúsculas e sem acentos, mantendo o mesmo comprimento,
 * para que a posição de um resultado no texto "dobrado" sirva no original.
 */
export function fold(text) {
  let out = '';
  for (const ch of text) {
    const base = ch.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (base.length === ch.length) out += base;
    else {
      const lower = ch.toLowerCase();
      out += lower.length === ch.length ? lower : ch;
    }
  }
  return out;
}

/**
 * Interpreta a consulta de busca.
 * Palavras soltas precisam aparecer todas; "entre aspas" busca a frase exata;
 * tag:nome filtra por tag (inclui subtags, ex.: tag:neuro pega neuro/sono).
 */
export function parseQuery(query) {
  const terms = [];
  const tags = [];
  const pattern = /tag:#?(\S+)|"([^"]+)"|(\S+)/gi;
  let match;
  while ((match = pattern.exec(query))) {
    if (match[1]) tags.push(match[1].toLowerCase().replace(/\/+$/, ''));
    else terms.push(fold(match[2] ?? match[3]));
  }
  return { terms: terms.filter(Boolean), tags: tags.filter(Boolean) };
}

/** Diz se uma nota tem a tag pedida (ou uma subtag dela). */
export function hasTag(noteTags, wanted) {
  return noteTags.some((tag) => tag === wanted || tag.startsWith(`${wanted}/`));
}

/**
 * Recorta um trecho do texto em volta da posição encontrada.
 * @returns {{before: string, match: string, after: string}}
 */
export function snippetAround(text, index, length, radius = 50) {
  const start = Math.max(0, index - radius);
  const end = Math.min(text.length, index + length + radius);
  const clean = (s) => s.replace(/\s+/g, ' ');
  return {
    before: (start > 0 ? '…' : '') + clean(text.slice(start, index)),
    match: clean(text.slice(index, index + length)),
    after: clean(text.slice(index + length, end)) + (end < text.length ? '…' : ''),
  };
}

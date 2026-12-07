/**
 * Markdown → HTML seguro, usado pelo chat e pelas notas.
 *
 * O HTML sempre passa pelo DOMPurify, que remove scripts e atributos
 * perigosos. Assim, nem o texto de uma nota nem a resposta de um agente
 * conseguem rodar código na página.
 */
import { Marked, marked } from '/vendor/marked.js';
import DOMPurify from '/vendor/purify.js';
import { findTags, parseLinkInner } from './notes/parse.js';

// Links para a web abrem em outra aba; links internos (notas, tags) não.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A' && /^https?:/i.test(node.getAttribute('href') ?? '')) {
    node.setAttribute('target', '_blank');
    node.setAttribute('rel', 'noopener noreferrer');
  }
});

/** Markdown comum (respostas dos agentes). */
export function renderMarkdown(text) {
  return DOMPurify.sanitize(marked.parse(text));
}

const escapeHtml = (text) =>
  String(text).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Cria o renderizador das notas, que entende [[links]] e #tags.
 *
 * @param {(target: string) => boolean} linkExists  diz se o link aponta para uma nota existente
 *        (links para notas que não existem aparecem apagados, como no Obsidian)
 * @returns {(text: string) => string} função que devolve HTML seguro
 */
export function createNoteRenderer(linkExists) {
  const parser = new Marked({ gfm: true, breaks: false });

  parser.use({
    extensions: [
      {
        name: 'wikilink',
        level: 'inline',
        start(src) {
          const index = src.indexOf('[[');
          return index < 0 ? undefined : index;
        },
        tokenizer(src) {
          const match = /^\[\[([^[\]\n]+?)\]\]/.exec(src);
          if (!match) return undefined;
          const link = parseLinkInner(match[1]);
          if (!link.target) return undefined;
          return { type: 'wikilink', raw: match[0], ...link };
        },
        renderer({ target, heading, alias }) {
          const label = alias || (heading ? `${target} › ${heading}` : target);
          const missing = linkExists(target) ? '' : ' is-unresolved';
          return `<a class="wikilink${missing}" href="#notas" data-target="${escapeHtml(target)}" data-heading="${escapeHtml(heading)}">${escapeHtml(label)}</a>`;
        },
      },
    ],
  });

  return (text) => {
    // style fica de fora: a política de segurança do site (CSP) não aceita estilos embutidos.
    const html = DOMPurify.sanitize(parser.parse(text), { FORBID_ATTR: ['style'] });
    return linkTags(html);
  };
}

/** Transforma #tags do texto (fora de código e de links) em elementos clicáveis. */
function linkTags(html) {
  const template = document.createElement('template');
  template.innerHTML = html;
  const walker = document.createTreeWalker(template.content, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest('code, pre, a') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT,
  });

  const textNodes = [];
  while (walker.nextNode()) textNodes.push(walker.currentNode);

  for (const node of textNodes) {
    const tags = findTags(node.data);
    if (tags.length === 0) continue;
    const fragment = document.createDocumentFragment();
    let last = 0;
    for (const { start, end, tag } of tags) {
      fragment.append(node.data.slice(last, start));
      const link = document.createElement('a');
      link.className = 'tag';
      link.href = '#notas';
      link.dataset.tag = tag.toLowerCase();
      link.textContent = node.data.slice(start, end);
      fragment.append(link);
      last = end;
    }
    fragment.append(node.data.slice(last));
    node.replaceWith(fragment);
  }
  return template.innerHTML;
}

/**
 * Desenha a conversa no terminal: mensagens do usuário, respostas do agente
 * (em Markdown), buscas na web, links lidos e avisos.
 */
import { renderMarkdown } from './markdown.js';

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class Transcript {
  /** @param {HTMLElement} container */
  constructor(container) {
    this.container = container;
  }

  clear() {
    this.container.replaceChildren();
  }

  addUser(text, userLabel) {
    const entry = element('div', 'entry entry-user');
    entry.append(element('span', 'who', `${userLabel} › `), element('span', 'user-text', text));
    this.container.append(entry);
  }

  /** Resposta completa (usada ao reabrir uma sessão salva). */
  addAssistant(text, agentLabel) {
    const reply = this.startAssistant(agentLabel);
    reply.setText(text);
    reply.finish();
  }

  /**
   * Começa uma resposta que vai chegar aos poucos.
   * Devolve um objeto para ir atualizando a mesma resposta.
   */
  startAssistant(agentLabel) {
    const entry = element('div', 'entry entry-assistant');
    const body = element('div', 'markdown');
    const spinner = element('div', 'spinner', 'pensando');
    entry.append(element('div', 'who', `◆ ${agentLabel}`), spinner, body);
    this.container.append(entry);

    let pendingFrame = 0;
    let latestText = '';

    return {
      /** Mostra uma busca na web feita pelo agente. */
      addSearch: (query) => {
        entry.insertBefore(element('div', 'tool-line', `⌕ buscando: ${query}`), spinner);
      },
      /** Mostra um link que o agente está lendo. */
      addReading: (url) => {
        entry.insertBefore(element('div', 'tool-line', `↗ lendo: ${url}`), spinner);
      },
      /** Troca o texto mostrado (renderizado no máximo uma vez por quadro). */
      setText: (text) => {
        latestText = text;
        spinner.hidden = text.length > 0;
        if (pendingFrame) return;
        pendingFrame = requestAnimationFrame(() => {
          pendingFrame = 0;
          body.innerHTML = renderMarkdown(latestText);
        });
      },
      finish: () => {
        cancelAnimationFrame(pendingFrame);
        pendingFrame = 0;
        spinner.remove();
        body.innerHTML = renderMarkdown(latestText);
      },
    };
  }

  addNotice(text, kind = 'notice') {
    this.container.append(element('div', `entry entry-${kind}`, `! ${text}`));
  }

  addSystem(lines) {
    const entry = element('div', 'entry entry-system');
    for (const line of lines) entry.append(element('div', null, line));
    this.container.append(entry);
  }
}

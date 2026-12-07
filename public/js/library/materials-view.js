/**
 * Aba Materiais (#materiais): o buscador de materiais de estudo.
 *
 * Três ferramentas, cada uma numa aba:
 *   resumo     resumo de um livro: ideia central e capítulo por capítulo (agente "leitor-livros", em streaming)
 *   livros     livros sobre um assunto, no nível de profundidade escolhido (busca)
 *   materiais  PDFs, livros abertos e cursos gratuitos de qualidade, como MIT e Harvard (busca)
 *
 * Nas duas buscas a pessoa escolhe áreas do conhecimento e tópicos (js/library/area-picker.js)
 * e/ou digita um assunto.
 *
 * Os resultados podem ser salvos em Arquivos.
 */
import { streamChat } from '../api.js';
import { renderMarkdown } from '../markdown.js';
import { createItem, ensureFolder } from './files.js';
import { createAreaPicker } from './area-picker.js';
import { LEVELS, renderResults, research, saveResult, showSearching } from './research.js';

const TABS = [
  {
    id: 'resumo',
    label: 'Resumo de livro',
    intro: 'Ideia central e resumo capítulo por capítulo, com o que a ciência diz hoje sobre o livro.',
    field: 'Livro (título e autor)',
    placeholder: 'ex.: Uma breve história do tempo, Stephen Hawking',
    submit: 'Resumir',
    levels: false,
  },
  {
    id: 'livros',
    label: 'Livros por assunto',
    intro: 'Os melhores livros sobre um assunto, na profundidade que você quiser.',
    field: 'Assunto (ou marque áreas e tópicos abaixo)',
    placeholder: 'ex.: memória de trabalho, leis de Newton',
    submit: 'Buscar livros',
    levels: true,
  },
  {
    id: 'materiais',
    label: 'PDFs e cursos gratuitos',
    intro: 'Cursos abertos (MIT, Harvard, Yale...), livros abertos e PDFs legais e gratuitos.',
    field: 'Assunto (ou marque áreas e tópicos abaixo)',
    placeholder: 'ex.: cálculo 1, química orgânica',
    submit: 'Buscar materiais',
    levels: true,
  },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

export class MaterialsView {
  /**
   * @param {HTMLElement} root  a seção #materials-view
   * @param {{ getModel: () => string }} options
   */
  constructor(root, { getModel }) {
    this.root = root;
    this.getModel = getModel;
    this.tab = 'resumo';
    this.controller = null; // existe enquanto uma busca ou resumo está rodando
    this.panels = {};

    const tabs = el('div', 'mat-tabs');
    tabs.setAttribute('role', 'tablist');
    for (const tab of TABS) {
      const button = el('button', 'mat-tab', tab.label);
      button.type = 'button';
      button.dataset.tab = tab.id;
      button.setAttribute('role', 'tab');
      button.addEventListener('click', () => this.#showTab(tab.id));
      tabs.append(button);
      this.panels[tab.id] = this.#buildPanel(tab);
    }
    root.querySelector('[data-role="body"]').append(tabs, ...Object.values(this.panels));
    this.tabButtons = [...tabs.children];
    this.#showTab(this.tab);
  }

  show() {
    this.root.querySelector('[data-role="body"]').scrollTop = 0;
    // Foca o campo só onde há teclado físico: no celular isso abriria o teclado
    // virtual sozinho e empurraria as abas para fora da tela.
    if (!window.matchMedia('(hover: none)').matches) this.panels[this.tab].querySelector('input')?.focus({ preventScroll: true });
  }

  /** Para o que estiver rodando (ao sair da tela). */
  cancel() {
    this.controller?.abort();
    this.controller = null;
  }

  #showTab(id) {
    this.tab = id;
    for (const button of this.tabButtons) button.setAttribute('aria-selected', String(button.dataset.tab === id));
    for (const [tabId, panel] of Object.entries(this.panels)) panel.hidden = tabId !== id;
  }

  /** Formulário + área de resultado de uma aba. */
  #buildPanel(tab) {
    const panel = el('div', 'mat-panel');
    const form = el('form', 'card mat-form');
    form.noValidate = true;
    form.append(el('p', 'dim', tab.intro));

    const label = el('label', 'field');
    label.append(el('span', 'field-label', tab.field));
    const input = el('input');
    input.name = 'topic';
    input.placeholder = tab.placeholder;
    input.maxLength = 300;
    input.autocomplete = 'off';
    label.append(input);
    form.append(label);

    const picker = tab.levels ? createAreaPicker() : null;
    if (tab.levels) {
      const level = el('label', 'field');
      level.append(el('span', 'field-label', 'Profundidade'));
      const select = el('select');
      select.name = 'level';
      select.append(...LEVELS.map((value) => new Option(value, value)));
      level.append(select);
      form.append(picker.element, level);
    }

    const submit = el('button', 'chip primary', tab.submit);
    submit.type = 'submit';
    const stop = el('button', 'chip', 'Parar');
    stop.type = 'button';
    stop.hidden = true;
    stop.addEventListener('click', () => this.cancel());
    const row = el('div', 'form-actions');
    row.append(submit, stop);
    form.append(row);

    const output = el('div', 'mat-output');
    output.setAttribute('aria-live', 'polite');
    panel.append(form, output);

    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      // Resumo: o livro digitado. Buscas: o assunto digitado e/ou as áreas e tópicos marcados.
      const request = picker ? picker.describe(input.value) : input.value.trim() && { topic: input.value.trim() };
      if (!request) return input.focus();
      if (this.controller) return;
      this.controller = new AbortController();
      submit.disabled = true;
      stop.hidden = false;
      try {
        if (tab.id === 'resumo') await this.#summarize(request.topic, output, this.controller.signal);
        else await this.#search(tab.id, request, form.elements.level.value, output, this.controller.signal);
      } finally {
        this.controller = null;
        submit.disabled = false;
        stop.hidden = true;
      }
    });
    return panel;
  }

  /** Resumo do livro, escrito aos poucos, com botão para salvar em Arquivos. */
  async #summarize(book, output, signal) {
    output.replaceChildren(el('p', 'result-loading', 'Lendo o livro… (pode levar um minuto)'));
    const body = el('div', 'markdown card');
    let text = '';
    try {
      await streamChat(
        { agentId: 'leitor-livros', model: this.getModel(), messages: [{ role: 'user', content: `Resuma o livro: ${book}` }] },
        (event) => {
          if (event.type === 'text') {
            text += event.text;
            if (!body.isConnected) output.replaceChildren(body);
            body.innerHTML = renderMarkdown(text);
          }
          if (event.type === 'error') throw new Error(event.message);
        },
        signal,
      );
    } catch (error) {
      if (error.name !== 'AbortError') output.append(el('p', 'result-error', error.message));
    }
    if (!text) return;
    const save = el('button', 'chip', 'Salvar em Arquivos');
    save.type = 'button';
    save.addEventListener('click', async () => {
      save.disabled = true;
      try {
        const folder = await ensureFolder('Resumos de livros');
        await createItem({ parentId: folder.id, kind: 'texto', name: book, data: { texto: text } });
        save.textContent = 'Salvo em Arquivos / Resumos de livros';
      } catch (error) {
        save.textContent = `Não salvou: ${error.message}`;
        save.disabled = false;
      }
    });
    output.append(save);
  }

  /** Busca de livros ou materiais, mostrada em cartões. `label` é o nome da pasta ao salvar. */
  async #search(kind, { topic, label }, level, output, signal) {
    const stopTimer = showSearching(output, 'Buscando e avaliando a qualidade…');
    try {
      const result = await research({ kind, topic, level, model: this.getModel() }, signal);
      renderResults(output, result, [{ label: 'Salvar em Arquivos', run: (item, button) => saveButton(kind, label, item, button) }]);
    } catch (error) {
      if (error.name === 'AbortError') output.replaceChildren(el('p', 'dim', 'Busca interrompida.'));
      else output.replaceChildren(el('p', 'result-error', error.message));
    } finally {
      stopTimer();
    }
  }
}

/** Botão "Salvar em Arquivos" de um cartão: salva e mostra onde ficou. */
export async function saveButton(kind, topic, item, button) {
  button.disabled = true;
  try {
    const where = await saveResult(kind, topic, item);
    button.textContent = `Salvo em ${where}`;
  } catch (error) {
    button.textContent = `Não salvou: ${error.message}`;
    button.disabled = false;
  }
}

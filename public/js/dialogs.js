/**
 * Janela de diálogo e menu de contexto, usados pelas notas e pelo perfil.
 *
 * O navegador tem prompt() e confirm(), mas eles são feios, travam a página
 * e não funcionam em todo lugar. Aqui usamos um <dialog> próprio.
 */

export class Dialog {
  /** @param {HTMLDialogElement} dialog  o elemento <dialog> da página (veja index.html) */
  constructor(dialog) {
    this.dialog = dialog;
    this.form = dialog.querySelector('form');
    this.title = dialog.querySelector('[data-role="title"]');
    this.message = dialog.querySelector('[data-role="message"]');
    this.field = dialog.querySelector('[data-role="field"]');
    this.label = dialog.querySelector('[data-role="label"]');
    this.input = dialog.querySelector('[data-role="input"]');
    this.select = dialog.querySelector('[data-role="select"]');
    this.error = dialog.querySelector('[data-role="error"]');
    this.ok = dialog.querySelector('[data-role="ok"]');
    this.cancel = dialog.querySelector('[data-role="cancel"]');
    this.pending = null;

    this.form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#confirm();
    });
    this.cancel.addEventListener('click', () => this.#finish(null));
    // Esc fecha o diálogo: tratamos como "cancelar".
    this.dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      this.#finish(null);
    });
  }

  /**
   * Abre o diálogo e espera a resposta.
   *
   * @param {object} options
   * @param {string} options.title
   * @param {string} [options.message]
   * @param {{label: string, value?: string, type?: string, autocomplete?: string}} [options.input]  pede um texto (type 'password' para senha)
   * @param {{label: string, options: Array<{value: string, label: string}>, value?: string}} [options.select]
   * @param {string} [options.okLabel]
   * @param {boolean} [options.danger]   botão de confirmar em vermelho
   * @param {(value: string) => void} [options.onConfirm]
   *        roda ao confirmar; se lançar erro, a mensagem aparece e o diálogo continua aberto
   * @returns {Promise<string | true | null>} o valor escolhido, true (confirmação simples) ou null (cancelou)
   */
  ask({ title, message = '', input = null, select = null, okLabel = 'OK', danger = false, onConfirm = null }) {
    this.#finish(null); // fecha um diálogo anterior que tenha ficado aberto

    this.title.textContent = title;
    this.message.textContent = message;
    this.message.hidden = !message;
    this.error.textContent = '';
    this.error.hidden = true;
    this.ok.textContent = okLabel;
    this.ok.classList.toggle('danger', danger);

    this.field.hidden = !input && !select;
    this.input.hidden = !input;
    this.select.hidden = !select;
    if (input) {
      this.label.textContent = input.label;
      this.input.type = input.type ?? 'text';
      this.input.autocomplete = input.autocomplete ?? 'off';
      this.input.value = input.value ?? '';
    }
    if (select) {
      this.label.textContent = select.label;
      this.select.replaceChildren(...select.options.map((o) => new Option(o.label, o.value)));
      this.select.value = select.value ?? select.options[0]?.value ?? '';
    }

    this.dialog.showModal();
    if (input) {
      this.input.focus();
      this.input.select();
    } else if (select) {
      this.select.focus();
    } else {
      this.ok.focus();
    }

    return new Promise((resolve) => {
      this.pending = { resolve, input, select, onConfirm };
    });
  }

  async #confirm() {
    if (!this.pending || this.ok.disabled) return;
    const { input, select, onConfirm } = this.pending;
    const value = input ? this.input.value : select ? this.select.value : true;
    // onConfirm pode ser assíncrono (ex.: conferir a senha no servidor).
    this.ok.disabled = true;
    try {
      await onConfirm?.(value);
    } catch (error) {
      this.error.textContent = error.message;
      this.error.hidden = false;
      if (input) this.input.focus();
      return;
    } finally {
      this.ok.disabled = false;
    }
    this.#finish(value);
  }

  #finish(value) {
    const pending = this.pending;
    this.pending = null;
    if (this.dialog.open) this.dialog.close();
    pending?.resolve(value);
  }
}

/** Menu flutuante (clique direito ou botão ⋯). */
export class ContextMenu {
  /** @param {HTMLElement} element  o contêiner vazio do menu */
  constructor(element) {
    this.element = element;
    this.returnFocus = null;

    const closeOnOutside = (event) => {
      if (!this.element.hidden && !this.element.contains(event.target)) this.close();
    };
    document.addEventListener('pointerdown', closeOnOutside, true);
    window.addEventListener('blur', () => this.close());
    window.addEventListener('resize', () => this.close());
    this.element.addEventListener('keydown', (event) => this.#onKeydown(event));
  }

  /**
   * @param {number} x  posição na tela
   * @param {number} y
   * @param {Array<{label: string, action: () => void, danger?: boolean} | 'separator'>} items
   */
  open(x, y, items) {
    this.returnFocus = document.activeElement;
    const buttons = items.map((item) => {
      if (item === 'separator') {
        const line = document.createElement('div');
        line.className = 'menu-separator';
        return line;
      }
      const button = document.createElement('button');
      button.type = 'button';
      button.setAttribute('role', 'menuitem');
      button.textContent = item.label;
      if (item.danger) button.classList.add('danger');
      button.addEventListener('click', () => {
        this.close({ restoreFocus: false });
        item.action();
      });
      return button;
    });
    this.element.replaceChildren(...buttons);
    this.element.hidden = false;

    // Mantém o menu dentro da tela.
    const { width, height } = this.element.getBoundingClientRect();
    const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
    const top = Math.max(8, Math.min(y, window.innerHeight - height - 8));
    this.element.style.left = `${left}px`;
    this.element.style.top = `${top}px`;
    this.element.querySelector('button')?.focus();
  }

  close({ restoreFocus = true } = {}) {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.element.replaceChildren();
    if (restoreFocus && this.returnFocus?.isConnected) this.returnFocus.focus();
  }

  #onKeydown(event) {
    const buttons = [...this.element.querySelectorAll('button')];
    const index = buttons.indexOf(document.activeElement);
    if (event.key === 'Escape') {
      event.preventDefault();
      this.close();
    } else if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      buttons[(index + step + buttons.length) % buttons.length]?.focus();
    } else if (event.key === 'Tab') {
      this.close();
    }
  }
}

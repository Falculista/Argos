/**
 * Tela de entrar e de criar conta.
 *
 * Endereços: #entrar e #cadastro. Quando dá certo, chama onSignedIn(user)
 * e o main.js abre o app.
 */
import { ApiError, api } from './api.js';
import { clearErrors, formValues, setMessage, showError, whileBusy } from './forms.js';

/** Aviso guardado para mostrar depois de recarregar a página (ex.: "sua sessão terminou"). */
const NOTICE_KEY = 'argos:aviso';

export function leaveNotice(text) {
  try {
    sessionStorage.setItem(NOTICE_KEY, text);
  } catch {
    // Sem armazenamento: o aviso simplesmente não aparece.
  }
}

function takeNotice() {
  try {
    const text = sessionStorage.getItem(NOTICE_KEY);
    sessionStorage.removeItem(NOTICE_KEY);
    return text;
  } catch {
    return null;
  }
}

export class AuthView {
  /**
   * @param {HTMLElement} root  a seção #auth-view
   * @param {{ onSignedIn: (user: object) => void }} options
   */
  constructor(root, { onSignedIn }) {
    this.root = root;
    this.onSignedIn = onSignedIn;
    this.loginForm = root.querySelector('#login-form');
    this.registerForm = root.querySelector('#register-form');
    this.closedNote = root.querySelector('#register-closed');
    this.inviteField = root.querySelector('.invite-field');
    this.tabs = [...root.querySelectorAll('[data-auth-tab]')];
    this.signupMode = null;

    this.loginForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#login();
    });
    this.registerForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#register();
    });
    // Digitar de novo num campo apaga o erro dele.
    for (const form of [this.loginForm, this.registerForm]) {
      form.addEventListener('input', (event) => {
        if (event.target.getAttribute('aria-invalid')) {
          event.target.removeAttribute('aria-invalid');
          const slot = form.querySelector(`[data-error-for="${CSS.escape(event.target.name)}"]`);
          if (slot) slot.textContent = '';
        }
      });
    }

    const notice = takeNotice();
    if (notice) setMessage(this.loginForm, notice, 'error');
  }

  /** Aviso no alto do formulário de entrar (ex.: servidor fora do ar). */
  showNotice(text) {
    setMessage(this.loginForm, text, 'error');
  }

  /** @param {'login' | 'register'} mode */
  async show(mode) {
    for (const tab of this.tabs) {
      if (tab.dataset.authTab === mode) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
    this.loginForm.hidden = mode !== 'login';
    await this.#loadOptions();
    const closed = this.signupMode === 'closed';
    this.registerForm.hidden = mode !== 'register' || closed;
    this.closedNote.hidden = mode !== 'register' || !closed;
    this.inviteField.hidden = this.signupMode !== 'invite';
    const form = mode === 'login' ? this.loginForm : this.registerForm;
    if (!form.hidden) form.querySelector('input:not([type="hidden"])')?.focus();
  }

  async #loadOptions() {
    if (this.signupMode) return;
    try {
      ({ signupMode: this.signupMode } = await api('GET', '/api/auth/options'));
    } catch {
      this.signupMode = 'open'; // sem servidor, o próprio envio vai mostrar o erro
    }
  }

  async #login() {
    const form = this.loginForm;
    clearErrors(form);
    const { email, password } = formValues(form);
    if (!email.trim()) return showError(form, 'Informe o e-mail.', 'email');
    if (!password) return showError(form, 'Informe a senha.', 'password');
    await this.#submit(form, () => api('POST', '/api/auth/login', { body: { email, password } }));
  }

  async #register() {
    const form = this.registerForm;
    clearErrors(form);
    const { name, email, password, inviteCode } = formValues(form);
    if (!name.trim()) return showError(form, 'Informe seu nome.', 'name');
    if (!email.trim()) return showError(form, 'Informe o e-mail.', 'email');
    if (password.length < 8) return showError(form, 'A senha precisa ter pelo menos 8 caracteres.', 'password');
    const body = { name, email, password };
    if (this.signupMode === 'invite') body.inviteCode = inviteCode;
    await this.#submit(form, () => api('POST', '/api/auth/register', { body }));
  }

  async #submit(form, request) {
    const button = form.querySelector('[type="submit"]');
    try {
      const { user } = await whileBusy(button, request);
      form.reset();
      this.onSignedIn(user);
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      showError(form, error.message, error.field);
    }
  }
}

/**
 * Tela de perfil (#perfil): informações profissionais, foto e segurança da conta.
 *
 * Cada parte é um formulário separado, com sua própria mensagem de resultado.
 * Quando o perfil muda, avisa o main.js (onUserChange) para atualizar o nome
 * e a foto na barra lateral.
 */
import { ApiError, api } from './api.js';
import { prepareAvatar, renderAvatar } from './avatar.js';
import { clearErrors, formValues, setMessage, showError, whileBusy } from './forms.js';

const PROFILE_FIELDS = ['name', 'headline', 'institution', 'field', 'location', 'website', 'lattes', 'orcid', 'bio'];
const BIO_MAX = 600;

const memberSince = (timestamp) =>
  `No Argos desde ${new Date(timestamp).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}`;

export class ProfileView {
  /**
   * @param {HTMLElement} root  a seção #profile-view
   * @param {object} options
   * @param {import('./dialogs.js').Dialog} options.dialog
   * @param {(user: object) => void} options.onUserChange
   * @param {(reason: string, details?: { accountDeleted?: boolean }) => void} options.onSignedOut
   */
  constructor(root, { dialog, onUserChange, onSignedOut }) {
    const $ = (id) => root.querySelector(`#${id}`);
    this.dialog = dialog;
    this.onUserChange = onUserChange;
    this.onSignedOut = onSignedOut;
    this.user = null;
    this.el = {
      avatar: $('profile-avatar'),
      nameDisplay: $('profile-name-display'),
      headlineDisplay: $('profile-headline-display'),
      since: $('profile-since'),
      photoPick: $('profile-photo-pick'),
      photoRemove: $('profile-photo-remove'),
      photoInput: $('profile-photo-input'),
      photoMessage: $('profile-photo-message'),
      profileForm: $('profile-form'),
      bioCounter: $('profile-bio-counter'),
      email: $('profile-email'),
      emailForm: $('email-form'),
      passwordForm: $('password-form'),
      sessions: $('profile-sessions'),
      logoutHere: $('logout-here'),
      logoutAll: $('logout-all'),
      deleteAccount: $('delete-account'),
    };
    this.#bindEvents();
  }

  /**
   * Abre a tela: mostra na hora o que já se sabe da conta e depois
   * atualiza com os dados mais recentes do servidor.
   * @param {object} [knownUser]
   */
  async show(knownUser) {
    if (knownUser && !this.user) this.#update({ user: knownUser }, { refillForm: true });
    try {
      const data = await api('GET', '/api/profile');
      this.#update(data, { refillForm: !this.#formChanged() });
    } catch (error) {
      setMessage(this.el.profileForm, error.message, 'error');
    }
  }

  // ───────────────────────── eventos ─────────────────────────

  #bindEvents() {
    const { el } = this;
    const form = el.profileForm;

    form.addEventListener('input', () => {
      this.#renderBioCounter();
      this.#renderSaveState();
    });
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#saveProfile();
    });

    el.photoPick.addEventListener('click', () => el.photoInput.click());
    el.photoInput.addEventListener('change', () => {
      const [file] = el.photoInput.files;
      el.photoInput.value = ''; // permite escolher o mesmo arquivo de novo
      if (file) this.#uploadPhoto(file);
    });
    el.photoRemove.addEventListener('click', () => this.#removePhoto());

    el.emailForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#changeEmail();
    });
    el.passwordForm.addEventListener('submit', (event) => {
      event.preventDefault();
      this.#changePassword();
    });

    el.logoutHere.addEventListener('click', () => this.#logout());
    el.logoutAll.addEventListener('click', () => this.#logoutAll());
    el.deleteAccount.addEventListener('click', () => this.#deleteAccount());
  }

  // ───────────────────────── mostrar dados ─────────────────────────

  #update({ user, activeSessions }, { refillForm = true } = {}) {
    this.user = user;
    const { el } = this;
    renderAvatar(el.avatar, user);
    el.nameDisplay.textContent = user.name;
    el.headlineDisplay.textContent = [user.headline, user.institution].filter(Boolean).join(' · ');
    el.since.textContent = memberSince(user.createdAt);
    el.photoRemove.hidden = !user.avatarUrl;
    el.email.textContent = user.email;
    if (activeSessions !== undefined) {
      el.sessions.textContent =
        activeSessions === 1
          ? 'Sua conta está aberta só neste aparelho.'
          : `Sua conta está aberta em ${activeSessions} aparelhos ou navegadores (contando este).`;
    }
    if (refillForm) {
      for (const name of PROFILE_FIELDS) el.profileForm.elements[name].value = user[name] ?? '';
      this.#renderBioCounter();
    }
    this.#renderSaveState();
    this.onUserChange(user);
  }

  #formChanged() {
    if (!this.user) return false;
    const values = formValues(this.el.profileForm);
    return PROFILE_FIELDS.some((name) => (values[name] ?? '') !== (this.user[name] ?? ''));
  }

  #renderSaveState() {
    const button = this.el.profileForm.querySelector('[data-role="submit"]');
    button.disabled = !this.#formChanged();
  }

  #renderBioCounter() {
    const length = [...this.el.profileForm.elements.bio.value].length;
    this.el.bioCounter.textContent = `${length}/${BIO_MAX}`;
    this.el.bioCounter.classList.toggle('over', length > BIO_MAX);
  }

  // ───────────────────────── ações ─────────────────────────

  async #saveProfile() {
    const form = this.el.profileForm;
    clearErrors(form);
    const values = formValues(form);
    if (!values.name.trim()) return showError(form, 'O nome não pode ficar vazio.', 'name');
    const body = Object.fromEntries(PROFILE_FIELDS.map((name) => [name, values[name] ?? '']));
    try {
      const data = await whileBusy(form.querySelector('[data-role="submit"]'), () => api('PATCH', '/api/profile', { body }));
      this.#update(data);
      setMessage(form, 'Perfil salvo.', 'ok');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      showError(form, error.message, error.field);
    }
    this.#renderSaveState();
  }

  #photoMessage(text, kind = '') {
    this.el.photoMessage.textContent = text;
    this.el.photoMessage.dataset.kind = kind;
  }

  async #uploadPhoto(file) {
    this.#photoMessage('Preparando a foto…');
    try {
      const blob = await prepareAvatar(file);
      const data = await whileBusy(this.el.photoPick, () => api('PUT', '/api/profile/avatar', { blob }));
      this.#update(data, { refillForm: false });
      this.#photoMessage('Foto atualizada.', 'ok');
    } catch (error) {
      this.#photoMessage(error.message, 'error');
    }
  }

  async #removePhoto() {
    try {
      const data = await whileBusy(this.el.photoRemove, () => api('DELETE', '/api/profile/avatar'));
      this.#update(data, { refillForm: false });
      this.#photoMessage('Foto removida.', 'ok');
    } catch (error) {
      this.#photoMessage(error.message, 'error');
    }
  }

  async #changeEmail() {
    const form = this.el.emailForm;
    clearErrors(form);
    const { email, password } = formValues(form);
    if (!email.trim()) return showError(form, 'Informe o novo e-mail.', 'email');
    if (!password) return showError(form, 'Confirme com a sua senha atual.', 'password');
    try {
      const data = await whileBusy(form.querySelector('[data-role="submit"]'), () =>
        api('POST', '/api/profile/email', { body: { email, password } }),
      );
      form.reset();
      this.#update(data, { refillForm: false });
      setMessage(form, 'E-mail trocado. Use o novo e-mail para entrar.', 'ok');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      showError(form, error.message, error.field);
    }
  }

  async #changePassword() {
    const form = this.el.passwordForm;
    clearErrors(form);
    const { currentPassword, newPassword, confirmPassword } = formValues(form);
    if (!currentPassword) return showError(form, 'Informe a senha atual.', 'currentPassword');
    if (newPassword.length < 8) return showError(form, 'A nova senha precisa ter pelo menos 8 caracteres.', 'newPassword');
    if (newPassword !== confirmPassword) return showError(form, 'As duas senhas não são iguais.', 'confirmPassword');
    try {
      const data = await whileBusy(form.querySelector('[data-role="submit"]'), () =>
        api('POST', '/api/profile/password', { body: { currentPassword, newPassword } }),
      );
      form.reset();
      this.#update(data, { refillForm: false });
      setMessage(form, 'Senha trocada. Os outros aparelhos precisarão entrar de novo.', 'ok');
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      showError(form, error.message, error.field);
    }
  }

  async #logout() {
    try {
      await whileBusy(this.el.logoutHere, () => api('POST', '/api/auth/logout'));
    } finally {
      this.onSignedOut('Você saiu da sua conta.');
    }
  }

  async #logoutAll() {
    const ok = await this.dialog.ask({
      title: 'Sair de todos os aparelhos?',
      message: 'Todos os computadores, celulares e navegadores (inclusive este) precisarão entrar de novo.',
      okLabel: 'Sair de todos',
    });
    if (!ok) return;
    try {
      await api('POST', '/api/auth/logout-all');
      this.onSignedOut('Você saiu de todos os aparelhos.');
    } catch (error) {
      this.#photoMessage(error.message, 'error');
    }
  }

  async #deleteAccount() {
    await this.dialog.ask({
      title: 'Apagar a sua conta?',
      message: 'O perfil, todas as notas e todas as conversas serão apagados para sempre. Para confirmar, digite a sua senha.',
      input: { label: 'Senha atual', type: 'password', autocomplete: 'current-password' },
      okLabel: 'Apagar tudo',
      danger: true,
      onConfirm: async (password) => {
        if (!password) throw new Error('Digite a senha para confirmar.');
        await api('DELETE', '/api/profile', { body: { password } });
        this.onSignedOut('Sua conta foi apagada.', { accountDeleted: true });
      },
    });
  }
}

/**
 * Ajudantes dos formulários (entrar, criar conta, perfil).
 *
 * Erros que vêm do servidor trazem, às vezes, o campo culpado
 * (ex.: { error: 'Esse e-mail não parece válido.', field: 'email' }).
 * Nesse caso a mensagem aparece embaixo do campo; senão, no rodapé do formulário.
 */

/** Valores do formulário como objeto { nome: valor }. */
export const formValues = (form) => Object.fromEntries(new FormData(form));

export function clearErrors(form) {
  for (const input of form.querySelectorAll('[aria-invalid]')) input.removeAttribute('aria-invalid');
  for (const slot of form.querySelectorAll('[data-error-for]')) slot.textContent = '';
  setMessage(form, '');
}

/** Mostra um erro: no campo (se `field` existir no formulário) ou na mensagem geral. */
export function showError(form, message, field = null) {
  const input = field ? form.querySelector(`[name="${CSS.escape(field)}"]`) : null;
  const slot = field ? form.querySelector(`[data-error-for="${CSS.escape(field)}"]`) : null;
  if (input && slot && !input.closest('[hidden]')) {
    input.setAttribute('aria-invalid', 'true');
    slot.textContent = message;
    input.focus();
  } else {
    setMessage(form, message, 'error');
  }
}

/** Mensagem no rodapé do formulário. kind: '' | 'ok' | 'error'. */
export function setMessage(form, text, kind = '') {
  const slot = form.querySelector('[data-role="message"]');
  if (!slot) return;
  slot.textContent = text;
  slot.dataset.kind = kind;
}

/**
 * Desliga o botão enquanto `work` roda (evita envio duplo) e religa no fim.
 * @template T
 * @param {HTMLButtonElement} button
 * @param {() => Promise<T>} work
 * @returns {Promise<T>}
 */
export async function whileBusy(button, work) {
  button.disabled = true;
  button.classList.add('busy');
  try {
    return await work();
  } finally {
    button.disabled = false;
    button.classList.remove('busy');
  }
}

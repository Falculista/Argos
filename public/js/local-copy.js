/**
 * Cópias da conta guardadas neste aparelho, para o Argos abrir sem internet.
 *
 * O servidor continua sendo o dono dos dados. Aqui fica só o necessário
 * para continuar trabalhando offline:
 *
 *   argos:conta                  quem entrou e a lista de agentes (monta as telas)
 *   argos:conversas:<conta>      as conversas (só leitura sem internet)
 *   argos:vault:base:<conta>     a última versão das notas que veio do servidor
 *   argos:vault:pendente:<conta> mudanças nas notas que ainda não chegaram ao servidor
 *
 * Ao sair da conta, forgetAccount() apaga essas cópias deste aparelho.
 */

const ACCOUNT_KEY = 'argos:conta';

/** Nomes das chaves de cada conta (o id separa contas diferentes no mesmo aparelho). */
export const localKeys = {
  chats: (userId) => `argos:conversas:${userId}`,
  vaultBase: (userId) => `argos:vault:base:${userId}`,
  vaultPending: (userId) => `argos:vault:pendente:${userId}`,
};

export function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? 'null');
  } catch {
    return null;
  }
}

/** Grava (ou apaga, com null). Sem espaço ou com o armazenamento bloqueado, segue só com o servidor. */
export function writeJson(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

/** Guarda a conta e/ou a lista de agentes. Só os campos passados mudam. */
export function rememberAccount({ user, info }) {
  const saved = readJson(ACCOUNT_KEY) ?? {};
  if (user && saved.user?.id !== user.id) saved.info = null; // outra conta: não mistura
  writeJson(ACCOUNT_KEY, { ...saved, ...(user && { user }), ...(info && { info }) });
}

/** A conta guardada, ou null. @returns {{ user: object, info: object | null } | null} */
export function savedAccount() {
  const saved = readJson(ACCOUNT_KEY);
  return saved?.user?.id ? { user: saved.user, info: saved.info ?? null } : null;
}

/**
 * Apaga deste aparelho as cópias da conta.
 * Mudanças nas notas que ainda não foram enviadas ficam, a menos que
 * `everything` seja true (conta apagada): na próxima entrada elas sobem.
 */
export function forgetAccount(userId, { everything = false } = {}) {
  if (savedAccount()?.user.id === userId) writeJson(ACCOUNT_KEY, null);
  writeJson(localKeys.chats(userId), null);
  writeJson(localKeys.vaultBase(userId), null);
  if (everything) writeJson(localKeys.vaultPending(userId), null);
}

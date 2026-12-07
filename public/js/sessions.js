/**
 * Conversas com os agentes, guardadas na conta (no servidor).
 *
 * Cada conversa: { id, agentId, title, updatedAt, messages: [{ role, content }] }
 *
 * As conversas são carregadas uma vez ao entrar (loadSessions) e ficam numa
 * cópia na memória, então listar e abrir é instantâneo. Salvar e apagar
 * atualizam a cópia na hora e avisam o servidor em seguida.
 *
 * Uma cópia também fica no aparelho (local-copy.js): sem internet, as
 * conversas antigas continuam abrindo para leitura.
 */
import { ApiError, api } from './api.js';
import { localKeys, readJson, writeJson } from './local-copy.js';
import { randomId } from './ids.js';

/** Onde as conversas ficavam antes das contas (etapa 1 e 2). */
const LEGACY_KEY = 'agente-cientista:sessions';

let cache = [];
let copyKey = null; // onde fica a cópia no aparelho (uma por conta)

const byRecent = (a, b) => b.updatedAt - a.updatedAt;

/**
 * Busca as conversas da conta. Na primeira vez, traz também as que estavam só neste navegador.
 * Sem internet, usa a cópia do aparelho. @returns {{ offline: boolean }}
 */
export async function loadSessions(userId) {
  copyKey = localKeys.chats(userId);
  let chats;
  try {
    ({ chats } = await api('GET', '/api/chats'));
  } catch (error) {
    const copy = readJson(copyKey);
    if (!(error instanceof ApiError) || error.status !== 0 || !Array.isArray(copy)) throw error;
    cache = copy;
    return { offline: true };
  }
  cache = chats;
  keepCopy();
  const legacy = readLegacy();
  if (legacy.length > 0 && cache.length === 0) {
    for (const session of legacy) {
      if (Array.isArray(session.messages) && session.messages.length > 0) {
        await saveSession(session, { keepTime: true }).catch(() => {});
      }
    }
    archiveLegacy();
  }
  return { offline: false };
}

function keepCopy() {
  if (copyKey) writeJson(copyKey, cache);
}

function readLegacy() {
  try {
    const parsed = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? '[]');
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function archiveLegacy() {
  try {
    localStorage.setItem(`${LEGACY_KEY}:importado`, localStorage.getItem(LEGACY_KEY));
    localStorage.removeItem(LEGACY_KEY);
  } catch {
    // Sem acesso ao armazenamento: na próxima vez tentamos de novo (sem duplicar, pois a conta já terá conversas).
  }
}

export function createSession(agentId) {
  return {
    id: randomId().replaceAll('-', '').slice(0, 12),
    agentId,
    title: 'Conversa sem título',
    updatedAt: Date.now(),
    messages: [],
  };
}

/** Conversas de um agente, da mais recente para a mais antiga. */
export function listSessions(agentId) {
  return cache.filter((s) => s.agentId === agentId).sort(byRecent);
}

export function getSession(id) {
  return cache.find((s) => s.id === id) ?? null;
}

/** Salva (ou atualiza) uma conversa. Conversas vazias não são salvas. */
export async function saveSession(session, { keepTime = false } = {}) {
  if (session.messages.length === 0) return;
  const firstUserMessage = session.messages.find((m) => m.role === 'user')?.content ?? '';
  const updated = {
    ...session,
    title: firstUserMessage.slice(0, 60) || session.title,
    updatedAt: keepTime && session.updatedAt ? session.updatedAt : Date.now(),
  };
  cache = [updated, ...cache.filter((s) => s.id !== session.id)];
  keepCopy();
  const { id, ...body } = updated;
  await api('PUT', `/api/chats/${encodeURIComponent(id)}`, { body });
}

export async function deleteSession(id) {
  cache = cache.filter((s) => s.id !== id);
  keepCopy();
  await api('DELETE', `/api/chats/${encodeURIComponent(id)}`);
}

/**
 * Onde o cofre de notas fica guardado: na conta, no servidor.
 *
 * Contrato que a tela de notas usa (veja notes-view.js):
 *   async load()            → snapshot salvo, ou null se ainda não há nada
 *   async save(snapshot)    → grava; devolve null, ou um snapshot novo quando
 *                             foi preciso juntar mudanças de outro aparelho
 *   onExternalChange(fn)    → avisa quando os dados mudaram por fora
 *                             (outro aparelho, outra aba); devolve função para parar
 *   notice                  → aviso para mostrar uma vez (ex.: notas importadas)
 *
 * Sincronização: cada gravação diz em qual "revisão" do servidor se baseou.
 * Se outro aparelho gravou antes (conflito 409), juntamos as duas versões
 * com mergeSnapshots() e gravamos o resultado. Veja merge.js.
 *
 * Segurança contra perda: antes de cada envio, uma cópia fica guardada neste
 * aparelho ("pendente"). Se a página fechar ou a internet cair no meio,
 * a cópia é enviada na próxima vez que houver conexão.
 *
 * Sem internet: o aparelho também guarda a última versão que veio do
 * servidor ("base"). Assim as notas abrem offline (base + pendente) e, quando
 * a conexão volta, as mudanças feitas aqui são juntadas às de outros
 * aparelhos com a base certa.
 */
import { ApiError, api } from '../api.js';
import { onConnectionChange } from '../connection.js';
import { localKeys, readJson, writeJson } from '../local-copy.js';
import { mergeSnapshots } from './merge.js';

/** Onde as notas ficavam antes das contas (etapa 2). */
const LEGACY_KEY = 'argos:vault:v1';
const CHECK_EVERY_MS = 30 * 1000;

export class ServerVaultStorage {
  /** @param {string} userId  separa as cópias de contas diferentes no mesmo aparelho */
  constructor(userId) {
    this.pendingKey = localKeys.vaultPending(userId);
    this.baseKey = localKeys.vaultBase(userId);
    this.revision = 0;
    this.base = null; // última versão que este aparelho e o servidor tinham em comum
    this.notice = null;
    this.queue = Promise.resolve(); // uma gravação por vez
    this.latest = null; // a última versão pedida para salvar (a que está na cópia pendente)
  }

  /** true se há mudanças guardadas aqui que o servidor ainda não tem. */
  hasPending() {
    return Boolean(readJson(this.pendingKey)?.snapshot);
  }

  async load() {
    let revision;
    let snapshot;
    try {
      ({ revision, snapshot } = await api('GET', '/api/vault'));
    } catch (error) {
      if (error instanceof ApiError && error.status === 0) return this.#loadOffline(error);
      throw error;
    }
    const previousBase = readJson(this.baseKey);
    this.#setBase(revision, snapshot);

    // 1) Sobrou uma gravação que não chegou ao servidor? Junta e envia agora.
    const pending = readJson(this.pendingKey);
    if (pending?.snapshot) {
      let toSend = pending.snapshot;
      if (pending.baseRevision !== revision) {
        // Outro aparelho gravou depois: junta, usando a base de quando a mudança foi feita.
        const commonBase = previousBase?.revision === pending.baseRevision ? previousBase.snapshot : null;
        toSend = mergeSnapshots(commonBase, pending.snapshot, snapshot).snapshot;
      }
      await this.#push(toSend);
      return this.base;
    }

    // 2) Primeira vez nesta conta e há notas antigas neste navegador? Leva para a conta.
    const legacy = readJson(LEGACY_KEY);
    if (!snapshot && legacy?.notes?.length) {
      await this.#push(legacy);
      try {
        localStorage.setItem(`${LEGACY_KEY}:importado`, localStorage.getItem(LEGACY_KEY));
        localStorage.removeItem(LEGACY_KEY);
      } catch {
        // Não tem problema: a conta já tem notas, então não importamos de novo.
      }
      this.notice = `${legacy.notes.length} ${legacy.notes.length === 1 ? 'nota deste navegador foi levada' : 'notas deste navegador foram levadas'} para a sua conta.`;
      return this.base;
    }
    return snapshot;
  }

  /** Sem internet: abre com o que está no aparelho (a versão pendente, se houver). */
  #loadOffline(error) {
    const base = readJson(this.baseKey);
    const pending = readJson(this.pendingKey);
    if (!base && !pending?.snapshot) throw describe(error); // nunca abriu as notas aqui com internet
    this.revision = pending?.baseRevision ?? base.revision;
    this.base = base?.revision === this.revision ? base.snapshot : null;
    this.notice = 'Sem internet: mostrando as notas guardadas neste aparelho.';
    return pending?.snapshot ?? base.snapshot;
  }

  #setBase(revision, snapshot) {
    this.revision = revision;
    this.base = snapshot;
    writeJson(this.baseKey, snapshot ? { revision, snapshot } : null);
  }

  save(snapshot) {
    // Guarda a cópia pendente na hora (síncrono): resiste a fechar a página.
    writeJson(this.pendingKey, { baseRevision: this.revision, snapshot });
    this.latest = snapshot;
    const run = this.queue.then(() => this.#push(snapshot));
    this.queue = run.catch(() => {});
    return run;
  }

  /** Envia, juntando com a versão do servidor quando houver conflito. Devolve o snapshot juntado ou null. */
  async #push(snapshot) {
    let toSend = snapshot;
    let merged = false;
    for (let attempt = 0; attempt < 4; attempt++) {
      try {
        const { revision } = await api('PUT', '/api/vault', { body: { baseRevision: this.revision, snapshot: toSend } });
        this.#setBase(revision, toSend);
        // Só apaga a cópia pendente se nenhuma versão mais nova foi pedida enquanto isso.
        if (this.latest === null || this.latest === snapshot) {
          writeJson(this.pendingKey, null);
          this.latest = null;
        }
        return merged ? toSend : null;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 409) throw describe(error);
        // Outro aparelho gravou antes: junta as duas versões e tenta de novo.
        const remote = error.data.snapshot;
        toSend = mergeSnapshots(this.base, toSend, remote).snapshot;
        this.revision = error.data.revision;
        this.base = remote;
        merged = true;
      }
    }
    throw new Error('As notas mudaram muitas vezes ao mesmo tempo. Tentando de novo…');
  }

  /**
   * Confere de tempos em tempos (e ao voltar para a aba ou para a internet)
   * se outro aparelho mudou as notas.
   */
  onExternalChange(listener) {
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      try {
        const result = await api('GET', `/api/vault?known=${this.revision}`);
        if (!result.unchanged && result.revision !== this.revision) listener();
      } catch {
        // Sem conexão agora: tenta na próxima.
      }
    };
    const timer = setInterval(check, CHECK_EVERY_MS);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    const stopWatchingConnection = onConnectionChange((online) => online && check());
    return () => {
      clearInterval(timer);
      stopWatchingConnection();
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }
}

function describe(error) {
  if (error instanceof ApiError && error.status === 401) return new Error('Sua sessão terminou. Entre de novo para salvar.');
  if (error instanceof ApiError && error.status === 0) return new Error('Sem internet. As notas ficam guardadas neste aparelho e sobem quando a conexão voltar.');
  return error;
}

/** Ponto único de escolha do armazenamento. */
export function createVaultStorage(user) {
  return new ServerVaultStorage(user.id);
}

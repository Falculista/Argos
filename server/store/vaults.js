/**
 * Cofre de notas de cada usuário, guardado inteiro como JSON.
 *
 * Cada gravação aumenta a "revisão". Quem grava informa em qual revisão se
 * baseou; se outro aparelho gravou antes, a gravação é recusada (conflito)
 * e o aparelho recebe a versão atual para juntar as mudanças antes de tentar
 * de novo. Assim nenhum aparelho apaga sem querer o que o outro escreveu.
 */
import { transaction } from '../db.js';

export class VaultStore {
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
  }

  /** { revision, snapshot } — revisão 0 e snapshot null quando ainda não há nada. */
  get(userId) {
    const row = this.db.prepare('SELECT revision, data FROM vaults WHERE user_id = ?').get(userId);
    return row ? { revision: row.revision, snapshot: JSON.parse(row.data) } : { revision: 0, snapshot: null };
  }

  revisionOf(userId) {
    return this.db.prepare('SELECT revision FROM vaults WHERE user_id = ?').get(userId)?.revision ?? 0;
  }

  /**
   * Grava se `baseRevision` ainda for a atual.
   * @returns {{ ok: true, revision: number } | { ok: false, revision: number, snapshot: object }}
   */
  save(userId, baseRevision, snapshot) {
    return transaction(this.db, () => {
      const current = this.get(userId);
      if (current.revision !== baseRevision) return { ok: false, ...current };
      const revision = current.revision + 1;
      this.db
        .prepare(
          `INSERT INTO vaults (user_id, revision, data, updated_at) VALUES (?, ?, ?, ?)
           ON CONFLICT(user_id) DO UPDATE SET revision = excluded.revision, data = excluded.data, updated_at = excluded.updated_at`,
        )
        .run(userId, revision, JSON.stringify(snapshot), this.now());
      return { ok: true, revision };
    });
  }
}

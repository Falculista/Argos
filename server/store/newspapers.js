/**
 * Edições do jornal diário: uma por dia, com o id "AAAA-MM-DD".
 * O conteúdo é guardado como JSON (formato em server/newspaper.js).
 */
export class NewspaperStore {
  constructor(db) {
    this.db = db;
  }

  /** Resumo das edições mais recentes (sem as notícias), da mais nova para a mais velha. */
  list(limit = 30) {
    return this.db
      .prepare('SELECT day, data, created_at FROM newspapers ORDER BY day DESC LIMIT ?')
      .all(limit)
      .map((row) => {
        const edition = JSON.parse(row.data);
        return {
          dia: row.day,
          numero: edition.numero,
          criadoEm: row.created_at,
          noticias: edition.secoes.reduce((total, section) => total + section.noticias.length, 0),
        };
      });
  }

  get(day) {
    const row = this.db.prepare('SELECT data FROM newspapers WHERE day = ?').get(day);
    return row ? JSON.parse(row.data) : null;
  }

  has(day) {
    return Boolean(this.db.prepare('SELECT 1 FROM newspapers WHERE day = ?').get(day));
  }

  /** Número da próxima edição (a primeira é a nº 1). */
  nextNumber() {
    return this.db.prepare('SELECT COUNT(*) AS total FROM newspapers').get().total + 1;
  }

  save(edition, createdAt = Date.now()) {
    this.db
      .prepare('INSERT INTO newspapers (day, data, created_at) VALUES (?, ?, ?) ON CONFLICT(day) DO UPDATE SET data = excluded.data, created_at = excluded.created_at')
      .run(edition.dia, JSON.stringify(edition), createdAt);
  }

  /** Apaga as edições anteriores a `day` (as imagens são apagadas por quem chama). @returns {string[]} os dias apagados */
  deleteBefore(day) {
    const days = this.db.prepare('SELECT day FROM newspapers WHERE day < ?').all(day).map((row) => row.day);
    this.db.prepare('DELETE FROM newspapers WHERE day < ?').run(day);
    return days;
  }
}

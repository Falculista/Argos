/**
 * Lotes do comando /new (aba Artigos), com o id "AAAA-MM-DD-n<k>" (k = 1, 2, ...).
 * Os ids "AAAA-MM-DD" sem lote são dos antigos relatórios diários, de antes do jornal.
 * São os mesmos para todas as contas.
 */
const EXTRA_ID = /^(\d{4}-\d{2}-\d{2})-n(\d+)$/;

/** Linha do banco no formato da API: { id, texto, criadoEm, tipo, dia, lote }. */
export function reportFromRow(row) {
  const extra = row.id.match(EXTRA_ID);
  return {
    id: row.id,
    texto: row.text,
    criadoEm: row.created_at,
    tipo: extra ? 'extra' : 'diario',
    dia: extra ? extra[1] : row.id,
    lote: extra ? Number(extra[2]) : null,
  };
}

export class ReportStore {
  constructor(db) {
    this.db = db;
  }

  /** Os mais recentes primeiro. */
  latest(limit = 30) {
    return this.db
      .prepare('SELECT id, text, created_at FROM reports ORDER BY created_at DESC, id DESC LIMIT ?')
      .all(limit)
      .map(reportFromRow);
  }

  get(id) {
    const row = this.db.prepare('SELECT id, text, created_at FROM reports WHERE id = ?').get(id);
    return row ? reportFromRow(row) : null;
  }

  /** Relatório e lotes de um dia (para o /new não repetir artigos). */
  ofDay(day) {
    return this.db
      .prepare("SELECT id, text, created_at FROM reports WHERE id = ? OR id LIKE ? ORDER BY created_at")
      .all(day, `${day}-n%`)
      .map(reportFromRow);
  }

  /** Próximo número de lote do /new no dia. */
  nextBatch(day) {
    return this.ofDay(day).filter((report) => report.tipo === 'extra').length + 1;
  }

  has(id) {
    return Boolean(this.db.prepare('SELECT 1 FROM reports WHERE id = ?').get(id));
  }

  save(id, text, createdAt = Date.now()) {
    this.db
      .prepare('INSERT INTO reports (id, text, created_at) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET text = excluded.text, created_at = excluded.created_at')
      .run(id, text, createdAt);
  }
}

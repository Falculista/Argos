/**
 * Aba Arquivos: pastas e itens salvos (artigos, livros, materiais, textos).
 *
 * Cada item é uma linha: { id, parentId, kind, name, data, createdAt, updatedAt }.
 * parentId = null é a raiz; uma pasta é só um item com kind "pasta".
 * `data` guarda os detalhes do item (link, resumo, texto...) como JSON.
 */
export const MAX_FILES = 3000;

const toItem = (row) => ({
  id: row.id,
  parentId: row.parent_id,
  kind: row.kind,
  name: row.name,
  data: JSON.parse(row.data),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

export class FileStore {
  constructor(db) {
    this.db = db;
  }

  list(userId) {
    return this.db
      .prepare('SELECT * FROM files WHERE user_id = ? ORDER BY kind = \'pasta\' DESC, name COLLATE NOCASE')
      .all(userId)
      .map(toItem);
  }

  count(userId) {
    return this.db.prepare('SELECT COUNT(*) AS n FROM files WHERE user_id = ?').get(userId).n;
  }

  exists(userId, id) {
    return Boolean(this.db.prepare('SELECT 1 FROM files WHERE user_id = ? AND id = ?').get(userId, id));
  }

  save(userId, { id, parentId, kind, name, data, createdAt, updatedAt }) {
    this.db
      .prepare(
        `INSERT INTO files (user_id, id, parent_id, kind, name, data, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET parent_id = excluded.parent_id, kind = excluded.kind,
           name = excluded.name, data = excluded.data, updated_at = excluded.updated_at`,
      )
      .run(userId, id, parentId, kind, name, JSON.stringify(data), createdAt, updatedAt);
  }

  delete(userId, id) {
    return this.db.prepare('DELETE FROM files WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
  }
}

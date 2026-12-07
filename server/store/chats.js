/**
 * Conversas com os agentes, uma linha por conversa.
 * Cada pessoa guarda no máximo MAX_CHATS; as mais antigas saem primeiro.
 */
export const MAX_CHATS = 100;

const toChat = (row) => ({
  id: row.id,
  agentId: row.agent_id,
  title: row.title,
  updatedAt: row.updated_at,
  messages: JSON.parse(row.messages),
});

export class ChatStore {
  constructor(db) {
    this.db = db;
  }

  list(userId) {
    return this.db
      .prepare('SELECT id, agent_id, title, messages, updated_at FROM chats WHERE user_id = ? ORDER BY updated_at DESC')
      .all(userId)
      .map(toChat);
  }

  save(userId, { id, agentId, title, messages, updatedAt }) {
    this.db
      .prepare(
        `INSERT INTO chats (user_id, id, agent_id, title, messages, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT(user_id, id) DO UPDATE SET agent_id = excluded.agent_id, title = excluded.title,
           messages = excluded.messages, updated_at = excluded.updated_at`,
      )
      .run(userId, id, agentId, title, JSON.stringify(messages), updatedAt);
    this.db
      .prepare(
        `DELETE FROM chats WHERE user_id = ? AND id NOT IN (
           SELECT id FROM chats WHERE user_id = ? ORDER BY updated_at DESC LIMIT ?)`,
      )
      .run(userId, userId, MAX_CHATS);
  }

  delete(userId, id) {
    return this.db.prepare('DELETE FROM chats WHERE user_id = ? AND id = ?').run(userId, id).changes > 0;
  }
}

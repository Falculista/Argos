/**
 * Contas de usuário no banco.
 * As rotas nunca escrevem SQL direto: pedem aqui.
 */
import { randomUUID } from 'node:crypto';
import { PROFILE_FIELDS } from '../validation.js';

const PUBLIC_COLUMNS = ['id', 'email', ...PROFILE_FIELDS, 'avatar_version', 'avatar_type', 'preferences', 'created_at'];

/** Converte a linha do banco no formato enviado ao navegador (sem hash de senha nem foto). */
export function toPublicUser(row) {
  if (!row) return null;
  const user = { id: row.id, email: row.email, createdAt: row.created_at };
  for (const field of PROFILE_FIELDS) user[field] = row[field];
  user.avatarUrl = row.avatar_type ? `/api/profile/avatar?v=${row.avatar_version}` : null;
  try {
    user.preferences = JSON.parse(row.preferences);
  } catch {
    user.preferences = {};
  }
  return user;
}

export class UserStore {
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
  }

  create({ email, name, passwordHash }) {
    const id = randomUUID();
    const now = this.now();
    this.db
      .prepare('INSERT INTO users (id, email, password_hash, name, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)')
      .run(id, email, passwordHash, name, now, now);
    return this.findById(id);
  }

  findById(id) {
    return this.db.prepare(`SELECT ${PUBLIC_COLUMNS.join(', ')} FROM users WHERE id = ?`).get(id) ?? null;
  }

  /** Inclui o hash da senha: só para conferir login. */
  findCredentialsByEmail(email) {
    return this.db.prepare('SELECT id, password_hash FROM users WHERE email = ?').get(email) ?? null;
  }

  passwordHashOf(id) {
    return this.db.prepare('SELECT password_hash FROM users WHERE id = ?').get(id)?.password_hash ?? null;
  }

  emailTaken(email, { exceptId = null } = {}) {
    const row = this.db.prepare('SELECT id FROM users WHERE email = ?').get(email);
    return Boolean(row && row.id !== exceptId);
  }

  /** Atualiza campos do perfil já validados (só os presentes em `fields`). */
  updateProfile(id, fields) {
    const keys = Object.keys(fields).filter((key) => PROFILE_FIELDS.includes(key));
    if (keys.length > 0) {
      const sets = keys.map((key) => `${key} = ?`).join(', ');
      this.db.prepare(`UPDATE users SET ${sets}, updated_at = ? WHERE id = ?`).run(...keys.map((k) => fields[k]), this.now(), id);
    }
    return this.findById(id);
  }

  updateEmail(id, email) {
    this.db.prepare('UPDATE users SET email = ?, updated_at = ? WHERE id = ?').run(email, this.now(), id);
  }

  updatePassword(id, passwordHash) {
    this.db.prepare('UPDATE users SET password_hash = ?, updated_at = ? WHERE id = ?').run(passwordHash, this.now(), id);
  }

  setAvatar(id, { data, type }) {
    this.db
      .prepare('UPDATE users SET avatar = ?, avatar_type = ?, avatar_version = avatar_version + 1, updated_at = ? WHERE id = ?')
      .run(data, type, this.now(), id);
  }

  removeAvatar(id) {
    this.db
      .prepare('UPDATE users SET avatar = NULL, avatar_type = NULL, avatar_version = avatar_version + 1, updated_at = ? WHERE id = ?')
      .run(this.now(), id);
  }

  getAvatar(id) {
    const row = this.db.prepare('SELECT avatar, avatar_type FROM users WHERE id = ?').get(id);
    return row?.avatar_type ? { data: Buffer.from(row.avatar), type: row.avatar_type } : null;
  }

  /** Apaga a conta; sessões, notas e conversas vão junto (ON DELETE CASCADE). */
  delete(id) {
    this.db.prepare('DELETE FROM users WHERE id = ?').run(id);
  }
}

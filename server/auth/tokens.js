/**
 * Sessões de login.
 *
 * Ao entrar, o navegador recebe um código aleatório de 256 bits num cookie
 * HttpOnly (o JavaScript da página não consegue lê-lo). No banco guardamos só
 * o SHA-256 desse código: quem ler o banco não consegue se passar pelo usuário.
 *
 * A sessão vale 30 dias e é renovada sozinha enquanto a pessoa usa o app.
 */
import { createHash, randomBytes } from 'node:crypto';

const DAY = 24 * 60 * 60 * 1000;
export const SESSION_LIFETIME_MS = 30 * DAY;
const RENEW_WHEN_LEFT_MS = 15 * DAY;
const TOUCH_EVERY_MS = 10 * 60 * 1000;

const hashToken = (token) => createHash('sha256').update(token).digest('hex');

export class SessionStore {
  constructor(db, { now = () => Date.now() } = {}) {
    this.db = db;
    this.now = now;
  }

  /** Cria uma sessão e devolve o código (só existe em claro aqui e no cookie). */
  create(userId, userAgent = '') {
    const token = randomBytes(32).toString('base64url');
    const now = this.now();
    this.db
      .prepare('INSERT INTO sessions (token_hash, user_id, created_at, expires_at, last_seen_at, user_agent) VALUES (?, ?, ?, ?, ?, ?)')
      .run(hashToken(token), userId, now, now + SESSION_LIFETIME_MS, now, String(userAgent).slice(0, 200));
    return { token, expiresAt: now + SESSION_LIFETIME_MS };
  }

  /**
   * Confere o código do cookie. Devolve { userId, expiresAt, renewed } ou null.
   * `renewed` avisa que o prazo foi estendido (o cookie deve ser reenviado).
   */
  check(token) {
    if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
    const tokenHash = hashToken(token);
    const row = this.db.prepare('SELECT user_id, expires_at, last_seen_at FROM sessions WHERE token_hash = ?').get(tokenHash);
    if (!row) return null;
    const now = this.now();
    if (row.expires_at <= now) {
      this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
      return null;
    }
    let expiresAt = row.expires_at;
    const renewed = expiresAt - now < RENEW_WHEN_LEFT_MS;
    if (renewed) expiresAt = now + SESSION_LIFETIME_MS;
    if (renewed || now - row.last_seen_at > TOUCH_EVERY_MS) {
      this.db.prepare('UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE token_hash = ?').run(expiresAt, now, tokenHash);
    }
    return { userId: row.user_id, expiresAt, renewed, tokenHash };
  }

  delete(token) {
    if (typeof token === 'string') this.db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashToken(token));
  }

  /** Encerra todas as sessões da pessoa, menos (opcionalmente) a atual. */
  deleteAllFor(userId, { except = null } = {}) {
    if (except) this.db.prepare('DELETE FROM sessions WHERE user_id = ? AND token_hash != ?').run(userId, hashToken(except));
    else this.db.prepare('DELETE FROM sessions WHERE user_id = ?').run(userId);
  }

  countFor(userId) {
    return this.db.prepare('SELECT COUNT(*) AS n FROM sessions WHERE user_id = ? AND expires_at > ?').get(userId, this.now()).n;
  }

  /** Limpeza de sessões vencidas (roda de tempos em tempos). */
  purgeExpired() {
    this.db.prepare('DELETE FROM sessions WHERE expires_at <= ?').run(this.now());
  }
}

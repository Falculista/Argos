/**
 * Liga as sessões de login ao Express.
 *
 * loadUser:    lê o cookie e, se a sessão for válida, põe a conta em req.user.
 * requireUser: barra (401) quem não entrou.
 */
import { HttpError } from '../http-error.js';
import { SESSION_LIFETIME_MS } from './tokens.js';

/** Lê os cookies do cabeçalho (sem precisar de biblioteca). */
export function parseCookies(header = '') {
  const cookies = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    if (!name || name in cookies) continue;
    try {
      cookies[name] = decodeURIComponent(part.slice(index + 1).trim());
    } catch {
      cookies[name] = part.slice(index + 1).trim();
    }
  }
  return cookies;
}

export class SessionCookie {
  /** Com HTTPS usamos o prefixo __Host-, que o navegador só aceita em cookies seguros do próprio site. */
  constructor({ secure }) {
    this.secure = secure;
    this.name = secure ? '__Host-argos' : 'argos_sessao';
  }

  read(req) {
    return parseCookies(req.headers.cookie)[this.name] ?? null;
  }

  set(res, token) {
    res.append('Set-Cookie', this.#serialize(token, Math.floor(SESSION_LIFETIME_MS / 1000)));
  }

  clear(res) {
    res.append('Set-Cookie', this.#serialize('', 0));
  }

  #serialize(value, maxAge) {
    const parts = [`${this.name}=${value}`, 'Path=/', 'HttpOnly', 'SameSite=Lax', `Max-Age=${maxAge}`];
    if (this.secure) parts.push('Secure');
    return parts.join('; ');
  }
}

export function loadUser({ sessions, users, cookie }) {
  return (req, res, next) => {
    req.user = null;
    const token = cookie.read(req);
    if (!token) return next();
    const session = sessions.check(token);
    if (!session) {
      cookie.clear(res);
      return next();
    }
    const user = users.findById(session.userId);
    if (!user) return next();
    req.user = user;
    req.sessionToken = token;
    if (session.renewed) cookie.set(res, token);
    next();
  };
}

export function requireUser(req, _res, next) {
  if (!req.user) return next(new HttpError(401, 'Entre na sua conta para continuar.'));
  next();
}

/**
 * Proteções gerais do site publicado.
 *
 * - Cabeçalhos de segurança: dizem ao navegador para só rodar scripts do
 *   próprio site, não deixar outros sites embutirem o Argos, etc.
 * - Mesma origem: pedidos que mudam dados (POST, PUT, PATCH, DELETE) só são
 *   aceitos se vierem de páginas do próprio Argos. Isso impede que um site
 *   malicioso use o login de alguém para agir em nome dela (ataque CSRF).
 * - Limite de tentativas: atrasa quem tenta adivinhar senhas ou abusar da IA.
 */
import { HttpError } from './http-error.js';

const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  "img-src 'self' blob: data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

export function securityHeaders({ isProduction }) {
  return (_req, res, next) => {
    res.setHeader('Content-Security-Policy', CONTENT_SECURITY_POLICY);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    if (isProduction) res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
    next();
  };
}

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Recusa pedidos que mudam dados vindos de outra origem (ou sem origem). */
export function sameOriginOnly({ allowedOrigins = [] }) {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();
    const origin = req.get('origin');
    let host = null;
    try {
      host = origin ? new URL(origin).host : null;
    } catch {
      host = null;
    }
    if (host && (host === req.get('host') || allowedOrigins.includes(origin))) return next();
    next(new HttpError(403, 'Pedido recusado: origem desconhecida.'));
  };
}

/**
 * Limite simples por janela de tempo, guardado na memória.
 * (Se um dia houver vários servidores, trocar por um guardado no banco.)
 */
export class RateLimiter {
  constructor({ limit, windowMs, message = 'Muitas tentativas. Espere um pouco e tente de novo.' }) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.message = message;
    this.hits = new Map();
    const cleanup = setInterval(() => this.#cleanup(), windowMs);
    cleanup.unref?.();
  }

  /** Conta uma tentativa; lança 429 se passou do limite. */
  hit(key) {
    const now = Date.now();
    let entry = this.hits.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + this.windowMs };
      this.hits.set(key, entry);
    }
    entry.count++;
    if (entry.count > this.limit) {
      const retryAfter = Math.ceil((entry.resetAt - now) / 1000);
      throw new HttpError(429, this.message, { retryAfter });
    }
  }

  reset(key) {
    this.hits.delete(key);
  }

  #cleanup() {
    const now = Date.now();
    for (const [key, entry] of this.hits) if (entry.resetAt <= now) this.hits.delete(key);
  }
}

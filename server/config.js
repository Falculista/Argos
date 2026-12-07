/**
 * Configuração do servidor, lida das variáveis de ambiente.
 *
 * As variáveis vêm do arquivo `.env` (carregado pelo próprio Node com
 * `--env-file-if-exists`, veja package.json) ou do ambiente do sistema.
 * Todas estão explicadas em `.env.example`.
 */
import { fileURLToPath } from 'node:url';
import { normalizeFingerprint } from './app-links.js';

/** Modelos que a interface pode escolher. O primeiro é o padrão. */
export const AVAILABLE_MODELS = [
  { id: 'claude-opus-5-5', label: 'Claude Opus 5.5' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5' },
];

const env = (name) => process.env[name]?.trim() || '';
const list = (value) => value.split(',').map((item) => item.trim()).filter(Boolean);

const apiKey = env('ANTHROPIC_API_KEY');
const requestedModel = env('CLAUDE_MODEL');
const isProduction = env('NODE_ENV') === 'production';
const inviteCodes = list(env('INVITE_CODES'));

/** Impressões digitais da chave do app Android. Uma inválida é ignorada (com aviso no log). */
function androidFingerprints() {
  return list(env('ANDROID_CERT_SHA256')).flatMap((value) => {
    const fingerprint = normalizeFingerprint(value);
    if (!fingerprint) console.warn(`[config] ANDROID_CERT_SHA256 inválida, ignorada: ${value}`);
    return fingerprint ? [fingerprint] : [];
  });
}

/**
 * Quem pode criar conta:
 *   open    qualquer pessoa
 *   invite  só quem tiver um dos códigos de INVITE_CODES (padrão em produção)
 *   closed  ninguém (contas já criadas continuam entrando)
 */
function signupMode() {
  const wanted = env('SIGNUP_MODE');
  if (['open', 'invite', 'closed'].includes(wanted)) return wanted;
  if (!isProduction) return 'open';
  return inviteCodes.length > 0 ? 'invite' : 'closed';
}

export const config = {
  port: Number(env('PORT')) || 3000,
  isProduction,
  apiKey,
  /** Sem chave de API, o app responde com texto simulado (útil para testar a interface). */
  mockMode: apiKey === '',
  defaultModel: AVAILABLE_MODELS.some((m) => m.id === requestedModel) ? requestedModel : AVAILABLE_MODELS[0].id,

  /** Pasta do banco de dados. Na hospedagem, precisa ser um disco permanente (volume). */
  dataDir: env('DATA_DIR') || fileURLToPath(new URL('../data', import.meta.url)),

  signupMode: signupMode(),
  inviteCodes,

  /** Cookie só por HTTPS. Ligado em produção; desligue só para testar sem HTTPS. */
  secureCookies: env('SECURE_COOKIES') ? env('SECURE_COOKIES') === 'true' : isProduction,
  /** Quantos proxies ficam na frente do app (a hospedagem costuma ter 1). Serve para saber o IP real. */
  trustProxy: Number(env('TRUST_PROXY')) || (isProduction ? 1 : 0),
  /** Endereços extras aceitos como origem dos pedidos (ex.: https://argos.seudominio.com). */
  allowedOrigins: list(env('ALLOWED_ORIGINS')),

  /** App Android da Google Play (veja server/app-links.js). Vazio = sem app. */
  android: {
    appId: env('ANDROID_APP_ID'),
    fingerprints: androidFingerprints(),
  },
};

export function isAvailableModel(modelId) {
  return AVAILABLE_MODELS.some((m) => m.id === modelId);
}

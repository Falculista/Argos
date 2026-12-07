/**
 * Regras para os dados que chegam do navegador.
 * Cada função devolve o valor limpo ou lança um erro 400 com a explicação.
 */
import { badRequest } from './http-error.js';

export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 200;

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function cleanEmail(value) {
  const email = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (!email) throw badRequest('Informe o e-mail.', { field: 'email' });
  if (email.length > 254 || !EMAIL_PATTERN.test(email)) throw badRequest('Esse e-mail não parece válido.', { field: 'email' });
  return email;
}

export function cleanNewPassword(value, { email = '', field = 'password' } = {}) {
  if (typeof value !== 'string' || value.length < PASSWORD_MIN) {
    throw badRequest(`A senha precisa ter pelo menos ${PASSWORD_MIN} caracteres.`, { field });
  }
  if (value.length > PASSWORD_MAX) throw badRequest(`A senha pode ter no máximo ${PASSWORD_MAX} caracteres.`, { field });
  if (!value.trim()) throw badRequest('A senha não pode ser só espaços.', { field });
  if (email && value.trim().toLowerCase() === email) throw badRequest('A senha não pode ser igual ao e-mail.', { field });
  return value;
}

/** Senha digitada para conferir (login, confirmação). Só checa o tamanho. */
export function passwordInput(value, field = 'password') {
  if (typeof value !== 'string' || value === '') throw badRequest('Informe a senha.', { field });
  if (value.length > PASSWORD_MAX) throw badRequest('Senha incorreta.', { field });
  return value;
}

/** Remove caracteres de controle (exceto quebra de linha quando permitida) e espaços das pontas. */
function cleanText(value, { multiline = false } = {}) {
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw badRequest('Formato inválido.');
  const control = multiline ? /[\u0000-\u0009\u000B-\u001F\u007F]/g : /[\u0000-\u001F\u007F]/g;
  return value.replace(/\r\n?/g, '\n').replace(control, '').trim();
}

function cleanUrl(value, field, label, { host = null } = {}) {
  const text = cleanText(value);
  if (!text) return '';
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    throw badRequest(`${label}: endereço inválido.`, { field });
  }
  if (!['http:', 'https:'].includes(url.protocol) || !url.hostname.includes('.')) {
    throw badRequest(`${label}: endereço inválido.`, { field });
  }
  if (host && !(url.hostname === host || url.hostname.endsWith(`.${host}`))) {
    throw badRequest(`${label}: use um endereço de ${host}.`, { field });
  }
  if (url.href.length > 300) throw badRequest(`${label}: endereço longo demais.`, { field });
  return url.href;
}

/** Campos do perfil: [nome no banco, rótulo, limite, opções]. */
const TEXT_FIELDS = {
  name: { label: 'Nome', max: 80, required: true },
  headline: { label: 'Cargo ou ocupação', max: 100 },
  institution: { label: 'Instituição', max: 120 },
  field: { label: 'Área de estudo', max: 100 },
  location: { label: 'Cidade', max: 80 },
  bio: { label: 'Sobre você', max: 600, multiline: true },
};

export const PROFILE_FIELDS = [...Object.keys(TEXT_FIELDS), 'website', 'lattes', 'orcid'];

export function cleanName(value) {
  return cleanProfile({ name: value }).name;
}

/**
 * Limpa só os campos presentes em `input` (atualização parcial).
 * Campos desconhecidos são recusados, para não haver surpresas.
 */
export function cleanProfile(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw badRequest('Formato inválido.');
  const result = {};
  for (const [key, raw] of Object.entries(input)) {
    if (!PROFILE_FIELDS.includes(key)) throw badRequest(`Campo desconhecido: ${key}.`);
    const rule = TEXT_FIELDS[key];
    if (rule) {
      const text = cleanText(raw, rule);
      if (rule.required && !text) throw badRequest(`${rule.label}: não pode ficar vazio.`, { field: key });
      if ([...text].length > rule.max) throw badRequest(`${rule.label}: no máximo ${rule.max} caracteres.`, { field: key });
      result[key] = text;
    } else if (key === 'website') {
      result.website = cleanUrl(raw, 'website', 'Site');
    } else if (key === 'lattes') {
      result.lattes = cleanUrl(raw, 'lattes', 'Currículo Lattes', { host: 'cnpq.br' });
    } else if (key === 'orcid') {
      result.orcid = cleanOrcid(raw);
    }
  }
  return result;
}

/** ORCID: 0000-0000-0000-000X (aceita também o endereço completo). */
function cleanOrcid(value) {
  const text = cleanText(value).replace(/^https?:\/\/(www\.)?orcid\.org\//i, '');
  if (!text) return '';
  if (!/^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/i.test(text)) {
    throw badRequest('ORCID: use o formato 0000-0000-0000-0000.', { field: 'orcid' });
  }
  const orcid = text.toUpperCase();
  if (!orcidChecksumOk(orcid)) throw badRequest('ORCID: o número não confere. Verifique os dígitos.', { field: 'orcid' });
  return orcid;
}

/** O último dígito do ORCID é um dígito verificador (norma ISO 7064 11-2). */
function orcidChecksumOk(orcid) {
  const digits = orcid.replace(/-/g, '');
  let total = 0;
  for (const digit of digits.slice(0, -1)) total = (total + Number(digit)) * 2;
  const result = (12 - (total % 11)) % 11;
  return digits.at(-1) === (result === 10 ? 'X' : String(result));
}

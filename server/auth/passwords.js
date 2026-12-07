/**
 * Senhas: nunca guardamos a senha, só um "hash" lento feito com scrypt.
 *
 * scrypt é proposital­mente caro (memória e tempo), o que torna inviável
 * testar bilhões de senhas caso o banco vaze. Cada senha tem seu próprio
 * "sal" aleatório, então senhas iguais geram hashes diferentes.
 *
 * Formato guardado: scrypt$N$r$p$sal$hash (sal e hash em base64url).
 * Guardar os parâmetros permite endurecê-los no futuro sem invalidar
 * as senhas antigas.
 */
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

const PARAMS = { N: 2 ** 15, r: 8, p: 1 };
const KEY_LENGTH = 64;
const MAX_MEMORY = 128 * PARAMS.N * PARAMS.r * 2;

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await scryptAsync(password.normalize('NFKC'), salt, KEY_LENGTH, { ...PARAMS, maxmem: MAX_MEMORY });
  return ['scrypt', PARAMS.N, PARAMS.r, PARAMS.p, salt.toString('base64url'), hash.toString('base64url')].join('$');
}

export async function verifyPassword(password, stored) {
  const [scheme, N, r, p, saltText, hashText] = String(stored).split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(hashText, 'base64url');
  const params = { N: Number(N), r: Number(r), p: Number(p) };
  const actual = await scryptAsync(password.normalize('NFKC'), Buffer.from(saltText, 'base64url'), expected.length, {
    ...params,
    maxmem: 128 * params.N * params.r * 2,
  });
  // Comparação em tempo constante: não revela quantos bytes acertaram.
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

/**
 * Hash de uma senha qualquer, usado quando o e-mail não existe:
 * assim o login demora o mesmo tanto e não denuncia quais e-mails têm conta.
 */
let dummyHash = null;
export async function burnPasswordCheck(password) {
  dummyHash ??= await hashPassword('senha-que-nao-existe');
  await verifyPassword(password, dummyHash);
  return false;
}

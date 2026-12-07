/**
 * Gera identificadores aleatórios (para notas e conversas).
 *
 * `crypto.randomUUID()` só existe em páginas seguras (https ou localhost).
 * Abrindo o Argos pelo Wi-Fi de casa (ex.: http://192.168.0.10:3000 no celular),
 * ele não existe; aí montamos o mesmo formato com `crypto.getRandomValues`,
 * que funciona em qualquer página.
 */
export function randomId() {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40; // versão 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80; // variante
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

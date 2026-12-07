/**
 * Foto de perfil: mostrar (com iniciais quando não há foto) e preparar para envio.
 */

/** Até duas iniciais do nome: "Raphael Souza" → "RS". */
export function initials(name = '') {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const letters = words.length > 1 ? [words[0], words.at(-1)] : words;
  return letters.map((word) => [...word][0]).join('').toUpperCase() || '?';
}

/** Desenha o avatar de `user` dentro de `element` (um <span class="avatar">). */
export function renderAvatar(element, user) {
  if (user?.avatarUrl) {
    const img = document.createElement('img');
    img.src = user.avatarUrl;
    img.alt = '';
    img.decoding = 'async';
    // Sem internet a foto pode não carregar: mostra as iniciais no lugar.
    img.addEventListener('error', () => element.replaceChildren(initials(user.name)), { once: true });
    element.replaceChildren(img);
  } else {
    element.replaceChildren(initials(user?.name));
  }
}

const AVATAR_SIZE = 512;
const MAX_INPUT_BYTES = 20 * 1024 * 1024;

/**
 * Recorta a imagem no centro (quadrado), reduz para 512×512 e comprime.
 * Assim a foto enviada é pequena (dezenas de KB) e perde dados escondidos
 * do arquivo original, como a localização onde a foto foi tirada.
 *
 * @param {File} file
 * @returns {Promise<Blob>} imagem WebP (ou JPEG, se o navegador não fizer WebP)
 */
export async function prepareAvatar(file) {
  if (!/^image\/(png|jpeg|webp)$/.test(file.type)) throw new Error('Escolha uma imagem PNG, JPEG ou WebP.');
  if (file.size > MAX_INPUT_BYTES) throw new Error('A imagem é grande demais (máximo 20 MB).');

  let bitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    throw new Error('Não foi possível ler essa imagem.');
  }
  const side = Math.min(bitmap.width, bitmap.height);
  const size = Math.min(AVATAR_SIZE, side);
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  context.imageSmoothingQuality = 'high';
  context.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, size, size);
  bitmap.close?.();

  const toBlob = (type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.88));
  let blob = await toBlob('image/webp');
  if (!blob || blob.type !== 'image/webp') blob = await toBlob('image/jpeg');
  if (!blob) throw new Error('Não foi possível preparar a imagem.');
  return blob;
}

/**
 * App Android (etapa 5): o arquivo /.well-known/assetlinks.json.
 *
 * O app da Google Play é uma "casca" que abre este site em tela cheia
 * (Trusted Web Activity). Para o Android esconder a barra de endereço, o
 * site precisa confirmar que o app é dele: este arquivo lista o nome do
 * app (ex.: com.argoshub.app) e a impressão digital da chave que o assinou.
 *
 * Os dois valores vêm das variáveis ANDROID_APP_ID e ANDROID_CERT_SHA256
 * (veja .env.example e docs/LOJAS.md). Sem elas, o endereço responde 404.
 */

/** SHA-256 em hexadecimal, 32 pares separados por ":" (como o Play Console mostra). */
const FINGERPRINT = /^([0-9A-F]{2}:){31}[0-9A-F]{2}$/;

/**
 * Aceita a impressão com ou sem ":" e em maiúsculas ou minúsculas.
 * @returns {string|null} no formato AA:BB:..., ou null se for inválida
 */
export function normalizeFingerprint(value) {
  const hex = value.replace(/[:\s]/g, '').toUpperCase();
  const formatted = hex.match(/.{1,2}/g)?.join(':') ?? '';
  return FINGERPRINT.test(formatted) ? formatted : null;
}

/** Conteúdo do assetlinks.json, ou null se o app Android não estiver configurado. */
export function buildAssetLinks({ appId, fingerprints }) {
  if (!appId || fingerprints.length === 0) return null;
  return [
    {
      relation: ['delegate_permission/common.handle_all_urls'],
      target: { namespace: 'android_app', package_name: appId, sha256_cert_fingerprints: fingerprints },
    },
  ];
}

/** Rota GET /.well-known/assetlinks.json */
export function assetLinksRoute(android) {
  const body = buildAssetLinks(android);
  return (_req, res) => {
    if (!body) return res.sendStatus(404);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.json(body);
  };
}

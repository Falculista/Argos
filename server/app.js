/**
 * Monta o aplicativo Express: proteções, rotas da API e arquivos da interface.
 *
 * Fica separado de index.js para que os testes criem um app com um banco
 * temporário, sem abrir porta nem tocar nos dados reais.
 */
import { join } from 'node:path';
import express from 'express';
import { fileURLToPath } from 'node:url';
import { SessionCookie, loadUser } from './auth/middleware.js';
import { SessionStore } from './auth/tokens.js';
import { HttpError } from './http-error.js';
import { assetLinksRoute } from './app-links.js';
import { assistantRouter } from './routes/assistant.js';
import { authRouter } from './routes/auth.js';
import { dataRouter } from './routes/data.js';
import { profileRouter } from './routes/profile.js';
import { serviceWorkerRoute } from './pwa.js';
import { sameOriginOnly, securityHeaders } from './security.js';
import { ChatStore } from './store/chats.js';
import { FileStore } from './store/files.js';
import { ReportStore } from './store/reports.js';
import { NewArticles } from './new-articles.js';
import { Newspaper, mockEdition } from './newspaper.js';
import { NewspaperStore } from './store/newspapers.js';
import { newspaperRouter } from './routes/newspaper.js';
import { UserStore } from './store/users.js';
import { VaultStore } from './store/vaults.js';

export function createApp({ config, db }) {
  const users = new UserStore(db);
  const sessions = new SessionStore(db);
  const vaults = new VaultStore(db);
  const chats = new ChatStore(db);
  const files = new FileStore(db);
  const reports = new ReportStore(db);
  // /new (agente de Artigos): sem chave de API, o lote é simulado para dar para testar o fluxo.
  const newArticles = new NewArticles({
    reports,
    model: config.defaultModel,
    ...(config.mockMode && { generate: async () => 'Lote simulado (modo sem chave de API): aqui viriam 10 artigos das últimas 24 horas.' }),
  });
  // Jornal diário: sem chave de API, a edição é simulada (notícias de exemplo, sem imagens).
  const newspapers = new NewspaperStore(db);
  const newspaper = new Newspaper({
    newspapers,
    model: config.defaultModel,
    imagesDir: join(config.dataDir, 'jornal'),
    ...(config.mockMode && { generate: mockEdition }),
  });
  const cookie = new SessionCookie({ secure: config.secureCookies });

  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(securityHeaders(config));

  // ── API ──
  app.get('/api/health', (_req, res) => res.json({ ok: true }));
  app.use('/api', sameOriginOnly(config), loadUser({ sessions, users, cookie }));
  app.use('/api/auth', authRouter({ config, users, sessions, cookie }));
  app.use('/api/profile', profileRouter({ users, sessions, cookie }));
  app.use('/api', dataRouter({ vaults, chats, files, reports, newArticles }));
  app.use('/api/jornal', newspaperRouter({ newspapers, newspaper, imagesDir: join(config.dataDir, 'jornal') }));
  app.use('/api', assistantRouter({ config }));
  app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Endereço da API não encontrado.')));

  // ── app Android: o site confirma que o app da loja é dele ──
  app.get('/.well-known/assetlinks.json', assetLinksRoute(config.android));

  // ── interface ──
  const publicDir = fileURLToPath(new URL('../public', import.meta.url));
  // Bibliotecas usadas no navegador, servidas direto do node_modules.
  const vendorFiles = {
    '/vendor/marked.js': fileURLToPath(new URL('../node_modules/marked/lib/marked.esm.js', import.meta.url)),
    '/vendor/purify.js': fileURLToPath(new URL('../node_modules/dompurify/dist/purify.es.mjs', import.meta.url)),
    // gera o PDF do jornal (carregada só quando a pessoa pede o PDF)
    '/vendor/jspdf.js': fileURLToPath(new URL('../node_modules/jspdf/dist/jspdf.umd.min.js', import.meta.url)),
  };

  // App instalável: guarda a interface no aparelho para abrir sem internet.
  app.get('/sw.js', serviceWorkerRoute({ publicDir, extraFiles: vendorFiles, cache: config.isProduction }));

  // "no-cache": o navegador sempre confere se há versão nova (importante depois de cada publicação).
  const noCache = { 'Cache-Control': 'no-cache' };
  app.use(express.static(publicDir, { setHeaders: (res) => res.set(noCache) }));
  app.get('/vendor/:file', (req, res) => {
    const file = vendorFiles[`/vendor/${req.params.file}`];
    if (!file) return res.sendStatus(404);
    res.sendFile(file, { headers: noCache });
  });

  app.use(errorHandler);
  return { app, sessions, newspaper };
}

/** Transforma erros em respostas JSON. Detalhes internos ficam só no log. */
function errorHandler(error, _req, res, _next) {
  let status = 500;
  let body = { error: 'Erro interno do servidor. Tente de novo.' };
  if (error instanceof HttpError) {
    status = error.status;
    body = { error: error.message, ...error.extra };
    if (error.extra?.retryAfter) res.setHeader('Retry-After', String(error.extra.retryAfter));
  } else if (error?.type === 'entity.too.large') {
    status = 413;
    body = { error: 'O conteúdo enviado é grande demais.' };
  } else if (error?.type === 'entity.parse.failed' || error?.status === 400) {
    status = 400;
    body = { error: 'Pedido em formato inválido.' };
  } else if (error?.status === 415 || error?.type === 'charset.unsupported') {
    status = 415;
    body = { error: 'Tipo de conteúdo não aceito.' };
  } else {
    console.error('[erro]', error);
  }
  if (res.headersSent) return res.end();
  res.status(status).json(body);
}

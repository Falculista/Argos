/**
 * Jornal diário (veja server/newspaper.js). As edições são as mesmas para todas as contas.
 *
 *   GET  /api/jornal                          { edicoes: [{ dia, numero, criadoEm, noticias }], montando, erro }
 *   GET  /api/jornal/:dia                     a edição inteira (formato em newspaper.js)
 *   POST /api/jornal/gerar                    monta a edição de hoje agora, se ainda não existe → { montando }
 *   GET  /api/jornal/imagens/:dia/:arquivo    imagem de uma notícia (cópia guardada no servidor)
 */
import { join } from 'node:path';
import express from 'express';
import { requireUser } from '../auth/middleware.js';
import { HttpError } from '../http-error.js';

const DAY = /^\d{4}-\d{2}-\d{2}$/;
const IMAGE_FILE = /^[a-z]+-\d{1,2}\.(jpg|png|webp|gif)$/;

export function newspaperRouter({ newspapers, newspaper, imagesDir }) {
  const router = express.Router();

  router.get('/', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ edicoes: newspapers.list(30), montando: newspaper.busy, erro: newspaper.lastError });
  });

  router.post('/gerar', requireUser, (_req, res) => {
    res.json({ montando: newspaper.start() });
  });

  router.get('/imagens/:dia/:arquivo', requireUser, (req, res) => {
    const { dia, arquivo } = req.params;
    if (!DAY.test(dia) || !IMAGE_FILE.test(arquivo)) throw new HttpError(404, 'Imagem não encontrada.');
    // a imagem de uma edição nunca muda: o navegador pode guardar por um bom tempo
    res.sendFile(join(imagesDir, dia, arquivo), { headers: { 'Cache-Control': 'private, max-age=2592000, immutable' } }, (error) => {
      if (error && !res.headersSent) res.status(404).end();
    });
  });

  router.get('/:dia', requireUser, (req, res) => {
    const edition = DAY.test(req.params.dia) ? newspapers.get(req.params.dia) : null;
    if (!edition) throw new HttpError(404, 'Edição não encontrada.');
    res.json(edition);
  });

  return router;
}

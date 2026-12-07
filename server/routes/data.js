/**
 * Dados de estudo de cada pessoa: o cofre de notas e as conversas.
 *
 *   GET    /api/vault             { revision, snapshot }  (?known=N responde só { revision, unchanged } se nada mudou)
 *   PUT    /api/vault             { baseRevision, snapshot } → { revision }  ou 409 com a versão atual
 *   GET    /api/chats             { chats: [...] }
 *   PUT    /api/chats/:id         { agentId, title, messages, updatedAt }
 *   DELETE /api/chats/:id
 *   GET    /api/files             { files: [...] }  (aba Arquivos)
 *   PUT    /api/files/:id         { parentId, kind, name, data, createdAt, updatedAt }
 *   DELETE /api/files/:id         (o navegador apaga o conteúdo de uma pasta item por item)
 *   GET    /api/reports           { reports: [{ id, texto, criadoEm, tipo: diario|extra, dia, lote }] }  lotes do /new (e relatórios antigos)
 *   POST   /api/reports/new       { tema? } → { pedido: { id, status }, disparado }   /new (aba Artigos): pede 10 artigos novos
 *   GET    /api/reports/new/:id   { status: pendente|buscando|pronto|erro, report?, erro? }
 */
import express from 'express';
import { requireUser } from '../auth/middleware.js';
import { HttpError, badRequest } from '../http-error.js';
import { MAX_FILES } from '../store/files.js';

const MAX_NOTES = 10000;
const MAX_FOLDERS = 5000;
const CHAT_ID = /^[A-Za-z0-9_-]{1,40}$/;

const isString = (value) => typeof value === 'string';
const isTime = (value) => Number.isFinite(value) && value >= 0;

/** Confere o formato do cofre antes de guardar (o conteúdo das notas é livre). */
export function checkSnapshot(snapshot) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) throw badRequest('Cofre em formato inválido.');
  const { notes, folders } = snapshot;
  if (!Array.isArray(notes) || notes.length > MAX_NOTES) throw badRequest('Cofre em formato inválido (notas).');
  if (!Array.isArray(folders) || folders.length > MAX_FOLDERS || !folders.every(isString)) {
    throw badRequest('Cofre em formato inválido (pastas).');
  }
  const ids = new Set();
  for (const note of notes) {
    const valid =
      note && isString(note.id) && note.id.length <= 100 && isString(note.title) && isString(note.folder) &&
      isString(note.content) && isTime(note.createdAt) && isTime(note.updatedAt);
    if (!valid || ids.has(note.id)) throw badRequest('Cofre em formato inválido (nota).');
    ids.add(note.id);
  }
}

function checkChat(body) {
  const { agentId, title, messages, updatedAt } = body ?? {};
  const validMessage = (m) => m && (m.role === 'user' || m.role === 'assistant') && isString(m.content);
  if (!isString(agentId) || agentId.length > 60 || !isString(title) || !Array.isArray(messages) || !messages.every(validMessage)) {
    throw badRequest('Conversa em formato inválido.');
  }
  if (messages.length === 0) throw badRequest('Conversa vazia.');
  return { agentId, title: title.slice(0, 120), messages, updatedAt: isTime(updatedAt) ? updatedAt : Date.now() };
}

export const FILE_KINDS = ['pasta', 'artigo', 'livro', 'material', 'texto'];
const MAX_FILE_DATA = 300 * 1024; // texto colado ou enviado: até ~300 KB por item

function checkFile(body) {
  const { parentId, kind, name, data, createdAt, updatedAt } = body ?? {};
  if (!FILE_KINDS.includes(kind)) throw badRequest('Tipo de item inválido.');
  if (!isString(name) || !name.trim() || name.length > 200) throw badRequest('Nome inválido (até 200 caracteres).');
  if (parentId !== null && !(isString(parentId) && CHAT_ID.test(parentId))) throw badRequest('Pasta inválida.');
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw badRequest('Item em formato inválido.');
  if (JSON.stringify(data).length > MAX_FILE_DATA) throw badRequest('O item é grande demais (até 300 KB de texto).');
  const now = Date.now();
  return {
    parentId,
    kind,
    name: name.trim(),
    data,
    createdAt: isTime(createdAt) ? createdAt : now,
    updatedAt: isTime(updatedAt) ? updatedAt : now,
  };
}

export function dataRouter({ vaults, chats, files, reports, newArticles }) {
  const router = express.Router();

  router.get('/vault', requireUser, (req, res) => {
    const known = Number(req.query.known);
    const revision = vaults.revisionOf(req.user.id);
    res.setHeader('Cache-Control', 'no-store');
    if (Number.isInteger(known) && known === revision) return res.json({ revision, unchanged: true });
    res.json(vaults.get(req.user.id));
  });

  router.put('/vault', requireUser, express.json({ limit: '10mb' }), (req, res) => {
    const { baseRevision, snapshot } = req.body ?? {};
    if (!Number.isInteger(baseRevision) || baseRevision < 0) throw badRequest('Revisão inválida.');
    checkSnapshot(snapshot);
    const result = vaults.save(req.user.id, baseRevision, snapshot);
    if (!result.ok) {
      throw new HttpError(409, 'As notas mudaram em outro aparelho.', { revision: result.revision, snapshot: result.snapshot });
    }
    res.json({ revision: result.revision });
  });

  router.get('/chats', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ chats: chats.list(req.user.id) });
  });

  router.put('/chats/:id', requireUser, express.json({ limit: '4mb' }), (req, res) => {
    if (!CHAT_ID.test(req.params.id)) throw badRequest('Conversa inválida.');
    chats.save(req.user.id, { id: req.params.id, ...checkChat(req.body) });
    res.status(204).end();
  });

  router.delete('/chats/:id', requireUser, (req, res) => {
    if (!CHAT_ID.test(req.params.id)) throw badRequest('Conversa inválida.');
    chats.delete(req.user.id, req.params.id);
    res.status(204).end();
  });

  router.get('/reports', requireUser, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ reports: reports.latest(60) });
  });

  router.post('/reports/new', requireUser, express.json({ limit: '8kb' }), (req, res) => {
    const tema = req.body?.tema ?? '';
    if (typeof tema !== 'string' || tema.length > 600) throw badRequest('Tema inválido (até 600 caracteres).');
    res.json({ pedido: newArticles.request(tema), disparado: true });
  });

  router.get('/reports/new/:id', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const result = newArticles.status(String(req.params.id));
    if (!result) throw new HttpError(404, 'Pedido não encontrado.');
    res.json(result);
  });

  router.get('/files', requireUser, (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ files: files.list(req.user.id) });
  });

  router.put('/files/:id', requireUser, express.json({ limit: '1mb' }), (req, res) => {
    const { id } = req.params;
    if (!CHAT_ID.test(id)) throw badRequest('Item inválido.');
    const item = checkFile(req.body);
    if (item.parentId === id) throw badRequest('Uma pasta não pode ficar dentro dela mesma.');
    if (!files.exists(req.user.id, id) && files.count(req.user.id) >= MAX_FILES) {
      throw badRequest(`Limite de ${MAX_FILES} itens em Arquivos atingido.`);
    }
    files.save(req.user.id, { id, ...item });
    res.status(204).end();
  });

  router.delete('/files/:id', requireUser, (req, res) => {
    if (!CHAT_ID.test(req.params.id)) throw badRequest('Item inválido.');
    files.delete(req.user.id, req.params.id);
    res.status(204).end();
  });

  return router;
}

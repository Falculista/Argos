/**
 * Agentes de IA.
 *
 *   GET  /api/info  agentes, modelos e se está em modo simulado (público)
 *   POST /api/chat  recebe a conversa e devolve a resposta em streaming,
 *                   uma linha JSON por evento (formato NDJSON). Só para quem entrou.
 *   POST /api/research { kind, topic, level?, model } → { itens, observacao, verificado }
 *                   busca de artigos, livros ou materiais (veja research.js).
 */
import express from 'express';
import { requireUser } from '../auth/middleware.js';
import { AGENTS, findAgent, toPublicAgent } from '../agents.js';
import { AVAILABLE_MODELS, isAvailableModel } from '../config.js';
import { describeError, researchWithWebSearch, streamReply } from '../claude.js';
import { HttpError, badRequest } from '../http-error.js';
import { mockResearch, streamMockReply } from '../mock.js';
import { buildResearch, parseResearch, validateResearchRequest } from '../research.js';
import { RateLimiter } from '../security.js';

export function assistantRouter({ config }) {
  const router = express.Router();
  // Protege a chave de API contra uso exagerado (cada pedido custa dinheiro).
  const chatLimit = new RateLimiter({
    limit: 40,
    windowMs: 10 * 60 * 1000,
    message: 'Você mandou muitas mensagens seguidas. Espere alguns minutos.',
  });

  router.get('/info', (_req, res) => {
    res.json({
      agents: AGENTS.map(toPublicAgent),
      models: AVAILABLE_MODELS,
      defaultModel: config.defaultModel,
      mockMode: config.mockMode,
    });
  });

  router.post('/chat', requireUser, express.json({ limit: '4mb' }), async (req, res) => {
    chatLimit.hit(req.user.id);
    const { agentId, model, messages } = req.body ?? {};
    const agent = findAgent(agentId);
    const problem = validateChatRequest({ agent, model, messages });
    if (problem) throw badRequest(problem);

    res.setHeader('Content-Type', 'application/x-ndjson; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');

    // Se o navegador fechar a conexão, cancelamos a chamada à API.
    const abort = new AbortController();
    res.on('close', () => abort.abort());

    const emit = (event) => res.write(`${JSON.stringify(event)}\n`);
    const reply = config.mockMode ? streamMockReply : streamReply;

    try {
      await reply({ agent, model, messages, emit, signal: abort.signal });
      emit({ type: 'done' });
    } catch (error) {
      if (!abort.signal.aborted) {
        console.error('[chat]', error);
        emit({ type: 'error', message: describeError(error) });
      }
    } finally {
      res.end();
    }
  });

  router.post('/research', requireUser, express.json({ limit: '16kb' }), async (req, res) => {
    chatLimit.hit(req.user.id);
    const { kind, topic, level, model } = req.body ?? {};
    const problem = validateResearchRequest({ kind, topic, level }) ?? (isAvailableModel(model) ? null : 'Modelo não disponível.');
    if (problem) throw badRequest(problem);

    const abort = new AbortController();
    res.on('close', () => abort.abort());
    let raw;
    try {
      raw = config.mockMode
        ? await mockResearch({ kind, topic })
        : await researchWithWebSearch({ ...buildResearch({ kind, topic: topic.trim(), level }), model, signal: abort.signal });
    } catch (error) {
      if (abort.signal.aborted) return;
      console.error('[research]', error);
      throw new HttpError(502, describeError(error));
    }
    res.json({ ...parseResearch(raw), verificado: !config.mockMode });
  });

  return router;
}

function validateChatRequest({ agent, model, messages }) {
  if (!agent) return 'Agente desconhecido.';
  if (!isAvailableModel(model)) return 'Modelo não disponível.';
  if (!Array.isArray(messages) || messages.length === 0) return 'Conversa vazia.';

  const isValidMessage = (m) =>
    (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content !== '';
  if (!messages.every(isValidMessage)) return 'Mensagem em formato inválido.';
  if (messages.at(-1).role !== 'user') return 'A última mensagem deve ser do usuário.';
  return null;
}

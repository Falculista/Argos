/**
 * Conversa com a API do Claude, transmitindo a resposta aos poucos (streaming).
 *
 * Quem chama passa uma função `emit(evento)`; cada pedaço da resposta vira
 * um evento. Os tipos de evento são:
 *   { type: 'text',   text }    pedaço de texto da resposta
 *   { type: 'search', query }   o modelo fez uma busca na web
 *   { type: 'read',   url }     o modelo abriu um link (ferramenta web_fetch)
 *   { type: 'notice', message } aviso (ex.: resposta cortada por tamanho)
 */
import Anthropic from '@anthropic-ai/sdk';
import { config } from './config.js';

const client = config.mockMode ? null : new Anthropic({ apiKey: config.apiKey });

/** Teto de tamanho da resposta. Com streaming, um teto alto não atrasa nada: só evita cortar no meio. */
const MAX_OUTPUT_TOKENS = 64000;

/**
 * Com busca na web, a API às vezes "pausa" a resposta (stop_reason "pause_turn")
 * e pede que a gente reenvie a conversa para ela continuar. Este é o limite
 * de vezes que aceitamos continuar, para não entrar em loop.
 */
const MAX_CONTINUATIONS = 5;

/**
 * Se o modelo recusar o pedido por segurança, a API tenta de novo
 * automaticamente com outro modelo (recurso beta "fallbacks").
 */
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

/**
 * @param {object} options
 * @param {object} options.agent     agente escolhido (veja agents.js)
 * @param {string} options.model     id do modelo
 * @param {Array<{role: 'user'|'assistant', content: string}>} options.messages  histórico
 * @param {(event: object) => void} options.emit
 * @param {AbortSignal} options.signal  cancela a chamada se o navegador desconectar
 */
export async function streamReply({ agent, model, messages, emit, signal }) {
  let conversation = [...messages];

  for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt += 1) {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: MAX_OUTPUT_TOKENS,
        system: agent.systemPrompt,
        messages: conversation,
        // Lista de ferramentas vazia não vai no pedido.
        ...(agent.tools.length > 0 && { tools: agent.tools }),
        output_config: { effort: agent.effort },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      },
      { signal },
    );

    stream.on('text', (text) => emit({ type: 'text', text }));
    stream.on('contentBlock', (block) => {
      if (block.type === 'server_tool_use' && block.name === 'web_search') {
        emit({ type: 'search', query: block.input?.query ?? '' });
      }
      if (block.type === 'server_tool_use' && block.name === 'web_fetch') {
        emit({ type: 'read', url: block.input?.url ?? '' });
      }
    });

    const message = await stream.finalMessage();

    if (message.stop_reason === 'pause_turn') {
      // Devolve o que veio até aqui para a API continuar de onde parou.
      conversation = [...conversation, { role: 'assistant', content: message.content }];
      continue;
    }
    if (message.stop_reason === 'refusal') {
      emit({ type: 'notice', message: 'O modelo recusou este pedido.' });
    }
    if (message.stop_reason === 'max_tokens') {
      emit({ type: 'notice', message: 'Resposta cortada: atingiu o tamanho máximo.' });
    }
    return;
  }

  emit({ type: 'notice', message: 'A resposta foi interrompida depois de muitas continuações.' });
}

/**
 * Uma busca com a ferramenta de busca na web, sem streaming: devolve o texto final.
 * Usada pela aba Materiais e pela busca de artigos (veja research.js).
 *
 * @param {object} options
 * @param {string} options.system   prompt da busca
 * @param {string} options.message  o pedido (tema, nível, data)
 * @param {string} options.model
 * @param {(query: string) => void} [options.onSearch]  avisa cada busca feita
 * @param {AbortSignal} options.signal
 */
export async function researchWithWebSearch({ system, message, model, onSearch = () => {}, signal }) {
  let conversation = [{ role: 'user', content: message }];
  for (let attempt = 0; attempt <= MAX_CONTINUATIONS; attempt += 1) {
    const stream = client.beta.messages.stream(
      {
        model,
        max_tokens: 16000,
        system,
        messages: conversation,
        tools: [{ type: 'web_search_20260209', name: 'web_search', max_uses: 12 }],
        output_config: { effort: 'medium' },
        betas: [FALLBACK_BETA],
        fallbacks: 'default',
      },
      { signal },
    );
    stream.on('contentBlock', (block) => {
      if (block.type === 'server_tool_use' && block.name === 'web_search') onSearch(block.input?.query ?? '');
    });
    const result = await stream.finalMessage();
    if (result.stop_reason === 'pause_turn') {
      conversation = [...conversation, { role: 'assistant', content: result.content }];
      continue;
    }
    return result.content.filter((block) => block.type === 'text').map((block) => block.text).join('');
  }
  throw new Error('A busca foi interrompida depois de muitas continuações.');
}

/** Transforma erros da API em uma mensagem curta em português. */
export function describeError(error) {
  if (error instanceof Anthropic.AuthenticationError) {
    return 'Chave de API inválida. Confira ANTHROPIC_API_KEY no arquivo .env.';
  }
  if (error instanceof Anthropic.RateLimitError) {
    return 'Limite de uso da API atingido. Espere um pouco e tente de novo.';
  }
  if (error instanceof Anthropic.APIConnectionError) {
    return 'Não consegui falar com a API do Claude. Verifique a internet.';
  }
  if (error instanceof Anthropic.APIError) {
    return `Erro da API (${error.status ?? '?'}): ${error.message}`;
  }
  return error?.message || 'Erro desconhecido.';
}

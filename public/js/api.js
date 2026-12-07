/**
 * Comunicação com o servidor.
 *
 * Todo pedido passa por `api()`, que manda e recebe JSON e transforma
 * respostas de erro em ApiError (com a mensagem em português vinda do
 * servidor). Se o servidor disser que a sessão acabou (401), avisamos o
 * resto do app com o evento "argos:sessao-expirada". Cada pedido também
 * conta para connection.js se há ou não internet.
 */
import { reportConnection } from './connection.js';

export const SESSION_EXPIRED_EVENT = 'argos:sessao-expirada';

export class ApiError extends Error {
  /**
   * @param {number} status  código HTTP (0 = sem conexão)
   * @param {string} message
   * @param {object} data    corpo da resposta (ex.: { field: 'email' })
   */
  constructor(status, message, data = {}) {
    super(message);
    this.status = status;
    this.data = data;
  }

  get field() {
    return this.data?.field ?? null;
  }
}

/**
 * @param {string} method
 * @param {string} path
 * @param {object} [options]
 * @param {any} [options.body]       vira JSON
 * @param {Blob} [options.blob]      enviado como está (ex.: foto)
 * @param {AbortSignal} [options.signal]
 * @param {boolean} [options.raw]    devolve a Response em vez do JSON (streaming)
 */
export async function api(method, path, { body, blob, signal, raw = false } = {}) {
  const init = { method, headers: {}, credentials: 'same-origin', signal };
  if (blob) {
    init.headers['Content-Type'] = blob.type;
    init.body = blob;
  } else if (body !== undefined) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }

  let response;
  try {
    response = await fetch(path, init);
  } catch (error) {
    if (error.name === 'AbortError') throw error;
    reportConnection(false);
    throw new ApiError(0, 'Sem conexão com o servidor.');
  }
  reportConnection(true);

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 && !path.startsWith('/api/auth/')) {
      window.dispatchEvent(new CustomEvent(SESSION_EXPIRED_EVENT));
    }
    throw new ApiError(response.status, data.error || `O servidor respondeu ${response.status}.`, data);
  }
  if (raw) return response;
  if (response.status === 204) return null;
  return response.json();
}

export const fetchInfo = () => api('GET', '/api/info');

/**
 * Envia a conversa e chama `onEvent` para cada evento da resposta.
 * O servidor responde em NDJSON: um objeto JSON por linha.
 *
 * @param {object} body          { agentId, model, messages }
 * @param {(event: object) => void} onEvent
 * @param {AbortSignal} signal   permite cancelar (tecla Esc)
 */
export async function streamChat(body, onEvent, signal) {
  const response = await api('POST', '/api/chat', { body, signal, raw: true });
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += value;

    const lines = buffer.split('\n');
    buffer = lines.pop(); // a última linha pode estar incompleta
    for (const line of lines) {
      if (line.trim()) onEvent(JSON.parse(line));
    }
  }
}

/**
 * Erro com código HTTP e mensagem para a pessoa (em português).
 * As rotas lançam HttpError; o tratador no fim de app.js transforma em
 * { error: mensagem } com o código certo. Qualquer outro erro vira 500
 * com mensagem genérica (o detalhe fica só no log do servidor).
 */
export class HttpError extends Error {
  constructor(status, message, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

export const badRequest = (message, extra) => new HttpError(400, message, extra);

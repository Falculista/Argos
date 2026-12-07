/**
 * /new no agente de Artigos: pede 10 artigos científicos das últimas 24 h
 * sobre as áreas e tópicos marcados (ou de todas as áreas), diferentes dos
 * que já saíram hoje e ontem. A busca leva minutos, então vira um pedido: a
 * resposta volta na hora e o app confere o pedido até ficar pronto.
 * Os lotes ficam guardados em store/reports.js (id "AAAA-MM-DD-n<k>").
 *
 * Aqui também fica o relógio de Brasília, usado pelo jornal das 6:00 (newspaper.js).
 */
import { readFileSync } from 'node:fs';
import { researchWithWebSearch } from './claude.js';

export const REPORT_TIME_ZONE = 'America/Sao_Paulo';
export const REPORT_HOUR = 6;

const PROMPT = readFileSync(new URL('./prompts/artigos-novos.md', import.meta.url), 'utf8').trim();
const JOB_TTL_MS = 2 * 60 * 60 * 1000;
/** Pedido sem áreas marcadas. */
export const ALL_AREAS = 'todas as áreas da ciência';

/** Data ("AAAA-MM-DD") e hora no fuso de Brasília. */
export function localNow(date = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', { timeZone: REPORT_TIME_ZONE, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23' })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return { day: `${parts.year}-${parts.month}-${parts.day}`, hour: Number(parts.hour) };
}

/** Pedidos ficam só na memória (se o servidor reiniciar, o app desiste e avisa). */
export class NewArticles {
  constructor({ reports, model, generate = generateBatch, now = () => new Date() }) {
    Object.assign(this, { reports, model, generate, now });
    this.jobs = new Map();
    this.queue = Promise.resolve(); // um lote por vez, para os números de lote não colidirem
  }

  /** @param {string} [tema]  áreas e tópicos marcados no app (vazio = todas as áreas) */
  request(tema = '') {
    this.#forgetOld();
    const id = `p${Date.now()}${Math.random().toString(36).slice(2, 6)}`;
    const job = { status: 'pendente', createdAt: Date.now(), tema: tema.trim() || ALL_AREAS };
    this.jobs.set(id, job);
    this.queue = this.queue.then(() => this.#run(job));
    return { id, status: job.status };
  }

  status(id) {
    const job = this.jobs.get(id);
    if (!job) return null;
    if (job.status === 'pronto') return { status: 'pronto', report: this.reports.get(job.reportId) };
    return { status: job.status, erro: job.error };
  }

  async #run(job) {
    job.status = 'buscando';
    try {
      const { day } = localNow(this.now());
      const yesterday = localNow(new Date(this.now().getTime() - 24 * 60 * 60 * 1000)).day;
      const known = [...this.reports.ofDay(yesterday), ...this.reports.ofDay(day)].map((report) => report.texto);
      const text = await this.generate({ day, model: this.model, known, tema: job.tema });
      const batch = this.reports.nextBatch(day);
      job.reportId = `${day}-n${batch}`;
      this.reports.save(job.reportId, text);
      job.status = 'pronto';
    } catch (error) {
      console.error('[/new]', error);
      job.status = 'erro';
      job.error = 'a busca na web falhou; tente de novo em alguns minutos';
    }
  }

  #forgetOld() {
    for (const [id, job] of this.jobs) if (Date.now() - job.createdAt > JOB_TTL_MS) this.jobs.delete(id);
  }
}

async function generateBatch({ day, model, known, tema }) {
  const [year, month, date] = day.split('-');
  return researchWithWebSearch({
    system: PROMPT,
    message: [
      `Hoje é ${date}/${month}/${year}. Pedido /new sobre: ${tema}.`,
      'NÃO repita nenhum artigo que já apareceu nos textos abaixo (lotes de hoje e ontem).',
      '',
      ...known.map((text, i) => `--- já enviado ${i + 1} ---\n${text}`),
    ].join('\n'),
    model,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
}

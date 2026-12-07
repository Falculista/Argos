/**
 * Jornal do Argos: todo dia às 6:00 (horário de Brasília) sai uma edição com as
 * principais notícias de ciência de cada área, 10 por seção, com imagens.
 *
 * Como uma edição é montada (generateEdition):
 *  1. para cada seção (newspaper/sections.js), o Claude busca na web e devolve
 *     10 notícias em JSON (prompts/jornal.md);
 *  2. o servidor abre a página de cada notícia, pega a imagem de capa dela
 *     (a meta tag og:image, a mesma que aparece quando se compartilha o link)
 *     e guarda uma cópia em DATA_DIR/jornal/<dia>/, servida pelo próprio app;
 *  3. a notícia de maior impacto vira a manchete da capa.
 *
 * Formato de uma edição (o mesmo na versão do Argos dentro do Claude):
 *   { dia, numero, criadoEm, manchete: { secao, indice },
 *     secoes: [{ id, nome, noticias: [{ manchete, titulo, link, fonte, data,
 *                                       resumo, naPratica, confianca, impacto, imagem }] }] }
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { researchWithWebSearch } from './claude.js';
import { localNow, REPORT_HOUR } from './new-articles.js';
import { NEWS_PER_SECTION, SECTIONS } from './newspaper/sections.js';

const PROMPT = readFileSync(new URL('./prompts/jornal.md', import.meta.url), 'utf8').trim();
/** Quantos dias de edições ficam guardados (as mais velhas são apagadas com as imagens). */
const KEEP_DAYS = 30;
const IMAGE_MAX_BYTES = 4 * 1024 * 1024;
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

/** Tira o JSON da resposta do modelo e deixa só os campos conhecidos. */
export function parseSection(raw) {
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(raw.indexOf('{'), raw.lastIndexOf('}') + 1));
  } catch {
    throw new Error('A seção não voltou no formato esperado.');
  }
  return (Array.isArray(parsed?.noticias) ? parsed.noticias : []).slice(0, NEWS_PER_SECTION).map((item) => {
    const link = text(item?.link, 500);
    const impacto = Number(item?.impacto);
    return {
      manchete: text(item?.manchete, 140) || text(item?.titulo, 140) || 'Sem título',
      titulo: text(item?.titulo, 300),
      link: /^https:\/\//i.test(link) ? link : '',
      fonte: text(item?.fonte, 200),
      data: text(item?.data, 20),
      resumo: text(item?.resumo, 1200),
      naPratica: text(item?.naPratica, 400),
      confianca: text(item?.confianca, 200),
      impacto: Number.isFinite(impacto) ? Math.min(10, Math.max(1, Math.round(impacto))) : 5,
      imagem: '',
    };
  });
}

/** A notícia de maior impacto de toda a edição (empate: a primeira da seção que vem antes). */
export function pickHeadline(sections) {
  let best = null;
  for (const section of sections) {
    section.noticias.forEach((news, i) => {
      if (!best || news.impacto > best.impacto) best = { secao: section.id, indice: i, impacto: news.impacto };
    });
  }
  return best ? { secao: best.secao, indice: best.indice } : null;
}

// ───────────────────────── imagens das notícias ─────────────────────────

/**
 * Só endereços públicos: o servidor não deve ser usado para abrir páginas da rede
 * interna (localhost, 10.x, 192.168.x...) só porque um link apontou para lá.
 */
function isPublicHttps(url) {
  let parsed;
  try {
    parsed = new URL(url);
  } catch {
    return false;
  }
  const host = parsed.hostname;
  if (parsed.protocol !== 'https:' || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal')) return false;
  if (/^\[|^\d+\.\d+\.\d+\.\d+$/.test(host)) return false; // IPs literais: notícia de verdade tem nome de site
  return true;
}

/** Endereço da imagem de capa de uma página (og:image ou twitter:image). */
export function findImageUrl(html, pageUrl) {
  const tag = html.match(/<meta[^>]+(?:property|name)=["'](?:og:image(?::secure_url)?|twitter:image)["'][^>]*>/i)?.[0];
  const content = tag?.match(/content=["']([^"']+)["']/i)?.[1];
  if (!content) return null;
  try {
    return new URL(content.replaceAll('&amp;', '&'), pageUrl).href;
  } catch {
    return null;
  }
}

/** Baixa a imagem de capa da notícia. @returns {Promise<{ bytes: Buffer, ext: string } | null>} */
async function downloadImage(link, fetchImpl = fetch) {
  if (!isPublicHttps(link)) return null;
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; ArgosJornal/1.0)' };
  const page = await fetchImpl(link, { headers, redirect: 'follow', signal: AbortSignal.timeout(10_000) });
  if (!page.ok || !/html/i.test(page.headers.get('content-type') ?? '')) return null;
  const imageUrl = findImageUrl((await page.text()).slice(0, 500_000), page.url || link);
  if (!imageUrl || !isPublicHttps(imageUrl)) return null;
  const image = await fetchImpl(imageUrl, { headers, redirect: 'follow', signal: AbortSignal.timeout(15_000) });
  const ext = IMAGE_TYPES[(image.headers.get('content-type') ?? '').split(';')[0].trim()];
  if (!image.ok || !ext) return null;
  const bytes = Buffer.from(await image.arrayBuffer());
  return bytes.length > 0 && bytes.length <= IMAGE_MAX_BYTES ? { bytes, ext } : null;
}

// ───────────────────────── montar a edição ─────────────────────────

async function researchSection({ section, day, model }) {
  const [year, month, date] = day.split('-');
  return researchWithWebSearch({
    system: PROMPT,
    message: `Hoje é ${date}/${month}/${year}. Seção: ${section.nome}. O que entra nela: ${section.foco}`,
    model,
    signal: AbortSignal.timeout(10 * 60 * 1000),
  });
}

/**
 * Monta a edição do dia, seção por seção. Uma seção que falha sai vazia
 * (o jornal sai mesmo assim); se todas falharem, dá erro.
 */
export async function generateEdition({ day, numero, model, imagesDir, research = researchSection, fetchImage = downloadImage }) {
  const dayDir = join(imagesDir, day);
  mkdirSync(dayDir, { recursive: true });
  const secoes = [];
  let failures = 0;
  for (const section of SECTIONS) {
    let noticias = [];
    try {
      noticias = parseSection(await research({ section, day, model }));
    } catch (error) {
      console.error(`[jornal] seção ${section.id}`, error);
      failures += 1;
    }
    for (const [i, news] of noticias.entries()) {
      const image = await fetchImage(news.link).catch(() => null);
      if (!image) continue;
      const file = `${section.id}-${i + 1}.${image.ext}`;
      writeFileSync(join(dayDir, file), image.bytes);
      news.imagem = `/api/jornal/imagens/${day}/${file}`;
    }
    secoes.push({ id: section.id, nome: section.nome, noticias });
  }
  if (failures === SECTIONS.length) throw new Error('Nenhuma seção do jornal pôde ser montada.');
  return { dia: day, numero, criadoEm: Date.now(), manchete: pickHeadline(secoes), secoes };
}

/** Edição de mentira, para testar a tela sem chave de API (modo simulado). */
export async function mockEdition({ day, numero }) {
  const secoes = SECTIONS.map((section) => ({
    id: section.id,
    nome: section.nome,
    noticias: Array.from({ length: NEWS_PER_SECTION }, (_, i) => ({
      manchete: `Notícia de exemplo ${i + 1} de ${section.nome.toLowerCase()}`,
      titulo: 'Example study title (simulated)',
      link: 'https://example.org/',
      fonte: 'Modo simulado · sem chave de API',
      data: day,
      resumo: 'Esta notícia é falsa: serve só para ver como o jornal fica. Com a chave de API configurada, aqui entram as notícias reais do dia, explicadas de um jeito simples.',
      naPratica: 'Nada muda: é só um exemplo.',
      confianca: 'fraca: notícia simulada',
      impacto: i === 0 && section.id === 'fisica' ? 10 : 5,
      imagem: '',
    })),
  }));
  return { dia: day, numero, criadoEm: Date.now(), manchete: pickHeadline(secoes), secoes };
}

// ───────────────────────── todo dia às 6:00 ─────────────────────────

/**
 * O jornal do servidor: gera a edição do dia (às 6:00 ou quando pedirem) e
 * diz se há uma sendo montada, para a tela mostrar "montando a edição…".
 */
export class Newspaper {
  constructor({ newspapers, model, imagesDir, generate = generateEdition, now = () => new Date() }) {
    Object.assign(this, { newspapers, model, imagesDir, generate, now });
    this.running = null; // promessa da edição em montagem
    this.lastError = '';
  }

  get busy() {
    return this.running !== null;
  }

  /** Começa a edição de hoje se ela ainda não existe. @returns {boolean} se começou (ou já estava montando) */
  start() {
    const { day } = localNow(this.now());
    if (this.newspapers.has(day)) return false;
    if (this.running) return true;
    this.lastError = '';
    this.running = this.generate({ day, numero: this.newspapers.nextNumber(), model: this.model, imagesDir: this.imagesDir })
      .then((edition) => {
        this.newspapers.save(edition);
        this.#forgetOld(day);
      })
      .catch((error) => {
        console.error('[jornal]', error);
        this.lastError = 'a edição não pôde ser montada; tente de novo mais tarde';
      })
      .finally(() => {
        this.running = null;
      });
    return true;
  }

  /** Às 6:00 em diante, gera a edição do dia se ela não existe. */
  startIfDue() {
    if (localNow(this.now()).hour < REPORT_HOUR) return false;
    return this.start();
  }

  #forgetOld(today) {
    const limit = new Date(Date.parse(today) - KEEP_DAYS * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
    for (const day of this.newspapers.deleteBefore(limit)) rmSync(join(this.imagesDir, day), { recursive: true, force: true });
  }
}

/** Confere o relógio a cada minuto (um servidor desligado às 6:00 gera a edição quando voltar). */
export function startDailyNewspaper(newspaper) {
  const tick = () => {
    if (!newspaper.lastError) newspaper.startIfDue();
  };
  tick();
  setInterval(tick, 60 * 1000).unref();
  // Uma falha é tentada de novo 30 minutos depois.
  setInterval(() => (newspaper.lastError = ''), 30 * 60 * 1000).unref();
}

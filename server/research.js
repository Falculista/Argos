/**
 * Buscas do Argos: artigos por tema, livros por assunto e materiais gratuitos.
 *
 * Cada tipo de busca é só configuração: um prompt (em server/prompts/) e a
 * mensagem que descreve o pedido. Quem faz a busca é claude.js (com a busca
 * na web da API) ou mock.js (modo simulado). A resposta do modelo é um JSON
 * (formato em prompts/pesquisa-formato.md), que aqui é conferido e limpo.
 */
import { readFileSync } from 'node:fs';

const loadPrompt = (fileName) => readFileSync(new URL(`./prompts/${fileName}`, import.meta.url), 'utf8').trim();

const FORMAT = loadPrompt('pesquisa-formato.md');

export const LEVELS = ['introdutório', 'intermediário', 'avançado'];

export const RESEARCH_KINDS = {
  artigos: { prompt: loadPrompt('pesquisa-artigos.md'), ask: ({ topic }) => `Tema: ${topic}.` },
  livros: { prompt: loadPrompt('pesquisa-livros.md'), ask: ({ topic, level }) => `Assunto: ${topic}. Nível: ${level}.` },
  materiais: { prompt: loadPrompt('pesquisa-materiais.md'), ask: ({ topic, level }) => `Assunto: ${topic}. Nível: ${level}.` },
};

/** Prompt de sistema e mensagem do usuário para uma busca. */
export function buildResearch({ kind, topic, level }) {
  const config = RESEARCH_KINDS[kind];
  const today = new Date().toISOString().slice(0, 10);
  return {
    system: `${config.prompt}\n\n${FORMAT}`,
    message: `${config.ask({ topic, level })} Data de hoje: ${today}.`,
  };
}

/** Confere o pedido. @returns {string | null} o problema, ou null se está tudo certo */
export function validateResearchRequest({ kind, topic, level }) {
  if (!RESEARCH_KINDS[kind]) return 'Tipo de busca desconhecido.';
  // até 600: o pedido pode juntar várias áreas e tópicos (veja public/js/library/area-picker.js)
  if (typeof topic !== 'string' || !topic.trim() || topic.length > 600) return 'Escreva um tema (até 600 caracteres).';
  if (kind !== 'artigos' && !LEVELS.includes(level)) return 'Nível inválido.';
  return null;
}

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');
const QUALITY = ['alta', 'média', 'baixa'];

/**
 * Tira o JSON do texto do modelo e deixa só campos conhecidos, com tamanhos limitados.
 * Links que não começam com https:// são descartados.
 * @returns {{ itens: object[], observacao: string }}
 */
export function parseResearch(raw) {
  const start = raw.indexOf('{');
  const end = raw.lastIndexOf('}');
  let parsed;
  try {
    parsed = JSON.parse(raw.slice(start, end + 1));
  } catch {
    throw new Error('A busca não voltou no formato esperado. Tente de novo.');
  }
  const itens = (Array.isArray(parsed?.itens) ? parsed.itens : []).slice(0, 10).map((item) => {
    const link = text(item?.link, 500);
    const nivel = text(item?.qualidade?.nivel, 10).toLowerCase();
    return {
      titulo: text(item?.titulo, 300) || 'Sem título',
      link: /^https:\/\//i.test(link) ? link : '',
      fonte: text(item?.fonte, 300),
      data: text(item?.data, 40),
      resumo: text(item?.resumo, 1200),
      etiquetas: (Array.isArray(item?.etiquetas) ? item.etiquetas : []).map((t) => text(t, 60)).filter(Boolean).slice(0, 6),
      qualidade: QUALITY.includes(nivel) ? { nivel, motivo: text(item?.qualidade?.motivo, 300) } : null,
    };
  });
  return { itens, observacao: text(parsed?.observacao, 400) };
}

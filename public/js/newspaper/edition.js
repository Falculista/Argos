/**
 * Ajudantes do jornal que não mexem na tela: datas, a manchete, a ordem das
 * notícias e a "cara" de cada seção (cor e símbolo).
 *
 * Uma edição chega do servidor assim (veja server/newspaper.js):
 *   { dia, numero, criadoEm, manchete: { secao, indice },
 *     secoes: [{ id, nome, noticias: [{ manchete, titulo, link, fonte, data,
 *                                       resumo, naPratica, confianca, impacto, imagem }] }] }
 */

/**
 * Cor (matiz de 0 a 360) e símbolo de cada seção. O símbolo aparece no lugar
 * da foto quando a notícia não tem imagem. Seção nova sem entrada aqui usa FALLBACK.
 */
const SECTION_LOOK = {
  neuro: { hue: 275, glyph: 'Ψ' },
  saude: { hue: 352, glyph: '✚' },
  biologia: { hue: 135, glyph: '❦' },
  fisica: { hue: 212, glyph: 'ħ' },
  espaco: { hue: 245, glyph: '✦' },
  quimica: { hue: 28, glyph: '⌬' },
  computacao: { hue: 182, glyph: 'λ' },
  terra: { hue: 95, glyph: '◐' },
};
const FALLBACK = { hue: 40, glyph: '◇' };

export const sectionLook = (id) => SECTION_LOOK[id] ?? FALLBACK;

/** "2026-12-02" → "quarta-feira, 2 de dezembro de 2026". */
export function longDate(day) {
  const [year, month, date] = day.split('-').map(Number);
  // Meio-dia em UTC: o dia não muda em nenhum fuso do Brasil.
  return new Date(Date.UTC(year, month - 1, date, 12)).toLocaleDateString('pt-BR', {
    weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

/** "2026-12-02" → "02/12/2026". */
export const shortDate = (day) => day.split('-').reverse().join('/');

/** Hoje no horário de Brasília ("AAAA-MM-DD"), o mesmo relógio do servidor. */
export const todayInBrazil = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());

/** A notícia da capa (a de maior impacto, escolhida pelo servidor) e a sua seção. */
export function headlineOf(edition) {
  const { secao, indice } = edition.manchete ?? {};
  const section = edition.secoes.find((s) => s.id === secao);
  const news = section?.noticias[indice];
  if (news) return { section, news };
  // Edição ainda sem manchete (sendo montada): a primeira notícia que houver.
  const first = edition.secoes.find((s) => s.noticias.length > 0);
  return first ? { section: first, news: first.noticias[0] } : null;
}

/** As notícias de uma seção, da maior para a menor nota de impacto (empate: a ordem original). */
export const byImpact = (section) => [...section.noticias].sort((a, b) => b.impacto - a.impacto);

export const totalNews = (edition) => edition.secoes.reduce((sum, s) => sum + s.noticias.length, 0);

/** "forte: ensaio com 12 mil pessoas" → "forte" (para a cor da etiqueta). */
export function confidenceLevel(text = '') {
  const word = text.trim().toLowerCase();
  if (word.startsWith('forte')) return 'forte';
  if (word.startsWith('moderada')) return 'moderada';
  if (word.startsWith('fraca')) return 'fraca';
  return '';
}

/** Só links https viram link na tela (o resto é texto). */
export const safeLink = (url) => (typeof url === 'string' && /^https:\/\//i.test(url) ? url : '');

/** A notícia em texto corrido, para levar ao chat do Argos ("Estudar no Argos"). */
export function newsAsText(news, section) {
  return [
    news.manchete,
    news.titulo && news.titulo !== news.manchete ? `Título original: ${news.titulo}` : '',
    [section?.nome, news.fonte, news.data].filter(Boolean).join(' · '),
    safeLink(news.link),
    '',
    news.resumo,
    news.naPratica ? `Na prática: ${news.naPratica}` : '',
    news.confianca ? `Confiança: ${news.confianca}` : '',
  ].filter((line, i) => line || i === 4).join('\n').trim();
}

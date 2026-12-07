/**
 * "Baixar PDF" do jornal: desenha a edição num PDF A4 para ler depois, sem internet.
 *
 * Usa a biblioteca jsPDF, carregada só quando a pessoa pede o PDF (ela é grande
 * e quase ninguém precisa dela ao abrir o app). No site ela vem do próprio
 * servidor (/vendor/jspdf.js); dentro do Claude, do cdnjs (window.__argosVendor).
 *
 * O PDF tem:
 *   página 1   capa: nome do jornal, data, a manchete com foto e o índice das seções
 *   depois     cada seção começa numa página nova, com as notícias em duas colunas
 *              (foto, manchete, resumo, "Na prática", confiança e link do original)
 *
 * As medidas estão em milímetros (A4 = 210 × 297).
 */
import { byImpact, headlineOf, longDate, sectionLook, shortDate, totalNews } from './edition.js';

const JSPDF_URL = window.__argosVendor?.jspdf ?? '/vendor/jspdf.js';

const PAGE = { width: 210, height: 297, margin: 14 };
const CONTENT = PAGE.width - 2 * PAGE.margin; // 182
const GAP = 8; // espaço entre as colunas
const COLUMN = (CONTENT - GAP) / 2; // 87
const BOTTOM = PAGE.height - 16; // abaixo disso fica só o rodapé
const INK = [27, 25, 22];
const SOFT = [100, 94, 84];
const RULE = [200, 192, 176];

/** Baixa a jsPDF uma vez (ela se registra em window.jspdf). */
let loading = null;
function loadJsPdf() {
  if (window.jspdf) return Promise.resolve(window.jspdf.jsPDF);
  loading ??= new Promise((resolve, reject) => {
    const script = Object.assign(document.createElement('script'), { src: JSPDF_URL, async: true });
    script.onload = () => (window.jspdf ? resolve(window.jspdf.jsPDF) : reject(new Error('a biblioteca de PDF não carregou')));
    script.onerror = () => {
      loading = null;
      reject(new Error('não consegui baixar a biblioteca de PDF (sem internet?)'));
    };
    document.head.append(script);
  });
  return loading;
}

/**
 * As fontes padrão do PDF só têm o alfabeto latino básico (com acentos).
 * Troca o resto por algo parecido, para não sair símbolo estranho.
 */
const REPLACE = { '–': '-', '—': '-', '‘': "'", '’': "'", '“': '"', '”': '"', '…': '...', '•': '·', '≈': '~', '≥': '>=', '≤': '<=', '→': '->', '−': '-', ' ': ' ' };
function pdfText(text = '') {
  return String(text)
    .replace(/[–—‘’“”…•≈≥≤→− ]/g, (c) => REPLACE[c])
    .normalize('NFC')
    .replace(/[^\x0a\x20-\x7e\xa0-\xff]/g, (c) => c.normalize('NFKD').replace(/[^\x20-\x7e]/g, ''));
}

/** "hsl(212, 60%, 40%)" em RGB, para pintar a faixa de cada seção. */
function hslToRgb(hue, saturation, lightness) {
  const s = saturation / 100;
  const l = lightness / 100;
  const k = (n) => (n + hue / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)].map((v) => Math.round(v * 255));
}

/**
 * Abre uma imagem da notícia.
 * @returns {Promise<HTMLImageElement|null>}  null se a imagem não abrir
 */
async function loadPhoto(url) {
  if (!url) return null;
  try {
    const image = new Image();
    image.src = url;
    await Promise.race([image.decode(), new Promise((_, reject) => setTimeout(() => reject(new Error('demorou')), 10_000))]);
    return image;
  } catch {
    return null; // imagem quebrada ou que demorou: a notícia sai sem foto
  }
}

/**
 * Recorta o meio da imagem na proporção pedida (largura ÷ altura) e devolve
 * em JPEG, que deixa o PDF leve. @returns {string|null} data URL
 */
function cropPhoto(image, ratio) {
  if (!image) return null;
  try {
    const canvas = Object.assign(document.createElement('canvas'), { width: 800, height: Math.round(800 / ratio) });
    const scale = Math.max(canvas.width / image.naturalWidth, canvas.height / image.naturalHeight);
    const w = image.naturalWidth * scale;
    const h = image.naturalHeight * scale;
    canvas.getContext('2d').drawImage(image, (canvas.width - w) / 2, (canvas.height - h) / 2, w, h);
    return canvas.toDataURL('image/jpeg', 0.8);
  } catch {
    return null; // imagem de outro site que o navegador não deixa ler
  }
}

/**
 * Monta o PDF da edição.
 * @param {object} edition
 * @param {(message: string) => void} [onProgress]
 * @returns {Promise<Blob>}
 */
export async function editionPdf(edition, onProgress = () => {}) {
  onProgress('carregando a biblioteca de PDF…');
  const JsPdf = await loadJsPdf();
  onProgress('preparando as fotos…');
  const photos = new Map();
  const all = edition.secoes.flatMap((section) => section.noticias);
  await Promise.all(all.map(async (news) => photos.set(news, await loadPhoto(news.imagem))));
  onProgress('desenhando as páginas…');

  const doc = new JsPdf({ unit: 'mm', format: 'a4', compress: true });
  doc.setProperties({ title: `O Argos, edição nº ${edition.numero}, ${shortDate(edition.dia)}`, creator: 'Argos' });
  const pen = makePen(doc);

  const indexTop = drawCover(doc, pen, edition, photos);
  const firstPages = edition.secoes.map((section, i) => drawSection(doc, pen, edition, section, i, photos));
  doc.setPage(1);
  drawIndex(doc, pen, edition, firstPages, indexTop);
  drawFooters(doc, edition);
  return doc.output('blob');
}

/** Funções pequenas para escrever texto com fonte, tamanho e cor numa linha só. */
function makePen(doc) {
  const style = (font, weight, size, color = INK) => {
    doc.setFont(font, weight);
    doc.setFontSize(size);
    doc.setTextColor(...color);
  };
  return {
    style,
    /** Quebra o texto nas linhas que cabem na largura (com o estilo já escolhido). */
    lines: (text, width, max = Infinity) => {
      const lines = doc.splitTextToSize(pdfText(text), width);
      if (lines.length <= max) return lines;
      const cut = lines.slice(0, max);
      cut[max - 1] = `${cut[max - 1].replace(/\s+\S*$/, '')}...`;
      return cut;
    },
    /** Altura de uma linha, em mm, para um tamanho de letra em pontos. */
    lineHeight: (size, factor = 1.25) => (size * factor * 25.4) / 72,
    rule: (x1, y, x2, width = 0.2, color = RULE) => {
      doc.setDrawColor(...color);
      doc.setLineWidth(width);
      doc.line(x1, y, x2, y);
    },
  };
}

// ───────────────────────── capa ─────────────────────────

/** Desenha nome do jornal e manchete. @returns {number} onde o índice começa (mm) */
function drawCover(doc, pen, edition, photos) {
  const { margin } = PAGE;
  const right = PAGE.width - margin;

  pen.style('helvetica', 'normal', 7.5, SOFT);
  doc.text(pdfText(`EDIÇÃO Nº ${edition.numero}`), margin, 16);
  doc.text(pdfText(longDate(edition.dia)), PAGE.width / 2, 16, { align: 'center' });
  doc.text('JORNAL DIÁRIO DE CIÊNCIA', right, 16, { align: 'right' });
  pen.rule(margin, 18.5, right, 0.3, INK);
  pen.style('times', 'bold', 58);
  doc.text('O Argos', PAGE.width / 2, 40, { align: 'center' });
  pen.style('helvetica', 'normal', 7.5, SOFT);
  const count = `O OLHO QUE ESTUDA COM VOCÊ  ·  ${totalNews(edition)} NOTÍCIAS  ·  ${edition.secoes.length} SEÇÕES`;
  doc.text(pdfText(count), PAGE.width / 2, 49, { align: 'center' });
  pen.rule(margin, 52, right, 0.8, INK);
  pen.rule(margin, 53.4, right, 0.2, INK);

  const indexHeight = 12 + Math.ceil(edition.secoes.length / 2) * 19;
  const indexTop = BOTTOM - indexHeight;
  const headline = headlineOf(edition);
  if (!headline) return indexTop;
  const { section, news } = headline;
  const color = hslToRgb(sectionLook(section.id).hue, 55, 38);

  // Mede o texto antes, para a foto ocupar só o espaço que sobra.
  pen.style('times', 'bold', 23);
  const title = pen.lines(news.manchete, CONTENT, 3);
  const titleStep = pen.lineHeight(23, 1.1);
  pen.style('times', 'normal', 10.5);
  const summary = pen.lines(news.resumo, CONTENT, 5);
  const summaryStep = pen.lineHeight(10.5);
  pen.style('times', 'bolditalic', 10);
  const practice = news.naPratica ? pen.lines(`Na prática: ${news.naPratica}`, CONTENT, 2) : [];
  const practiceStep = pen.lineHeight(10);
  const textHeight = 6 + title.length * titleStep + 2 + summary.length * summaryStep + practice.length * practiceStep + 8;

  let y = 61;
  pen.style('helvetica', 'bold', 8, color);
  doc.text(pdfText(`MANCHETE  ·  ${section.nome.toUpperCase()}`), margin, y);
  y += 3;
  // A foto ocupa o espaço que sobra (no máximo 16:9); quando sobra menos, recorta o meio dela.
  const photoHeight = Math.min(CONTENT * (9 / 16), indexTop - 8 - y - textHeight);
  if (photoHeight >= 40) {
    const photo = cropPhoto(photos.get(news), CONTENT / photoHeight);
    if (photo) doc.addImage(photo, 'JPEG', margin, y, CONTENT, photoHeight, undefined, 'FAST');
    else {
      // Sem foto: um quadro com a cor e o nome da seção, como na tela.
      doc.setFillColor(...color);
      doc.rect(margin, y, CONTENT, photoHeight, 'F');
      pen.style('times', 'bold', 30, [255, 255, 255]);
      doc.text(pdfText(section.nome), PAGE.width / 2, y + photoHeight / 2 + 4, { align: 'center' });
    }
    y += photoHeight + 3;
  }
  y += 6;
  pen.style('times', 'bold', 23);
  for (const line of title) {
    doc.text(line, margin, y);
    y += titleStep;
  }
  y += 1;
  pen.style('times', 'normal', 10.5);
  for (const line of summary) {
    doc.text(line, margin, y);
    y += summaryStep;
  }
  pen.style('times', 'bolditalic', 10);
  for (const line of practice) {
    doc.text(line, margin, y);
    y += practiceStep;
  }
  pen.style('helvetica', 'normal', 7.5, SOFT);
  doc.text(pdfText([news.fonte, news.data, news.confianca && `confiança ${news.confianca}`].filter(Boolean).join('  ·  ')).slice(0, 150), margin, y + 1.5);
  return indexTop;
}

/** "Nesta edição": as seções em duas colunas, com a melhor notícia de cada e a página. */
function drawIndex(doc, pen, edition, firstPages, top) {
  const { margin } = PAGE;
  pen.rule(margin, top, PAGE.width - margin, 0.6, INK);
  pen.style('helvetica', 'bold', 8);
  doc.text('NESTA EDIÇÃO', margin, top + 5);
  edition.secoes.forEach((section, i) => {
    const x = margin + (i % 2) * (COLUMN + GAP);
    const y = top + 12 + Math.floor(i / 2) * 19;
    const color = hslToRgb(sectionLook(section.id).hue, 55, 38);
    doc.setFillColor(...color);
    doc.rect(x, y - 2.6, 2, 2.6, 'F');
    pen.style('helvetica', 'bold', 8, color);
    doc.text(pdfText(section.nome.toUpperCase()), x + 3.5, y);
    pen.style('helvetica', 'normal', 7, SOFT);
    doc.text(`pág. ${firstPages[i]}`, x + COLUMN, y, { align: 'right' });
    const [best] = byImpact(section);
    pen.style('times', 'normal', 9.5);
    const lines = best ? pen.lines(best.manchete, COLUMN, 2) : ['Sem notícias nesta edição.'];
    lines.forEach((line, n) => doc.text(line, x, y + 4.6 + n * pen.lineHeight(9.5)));
  });
}

// ───────────────────────── seções ─────────────────────────

/** Desenha uma seção a partir de uma página nova. @returns {number} a página onde ela começa */
function drawSection(doc, pen, edition, section, index, photos) {
  doc.addPage();
  const first = doc.getNumberOfPages();
  const { margin } = PAGE;
  const color = hslToRgb(sectionLook(section.id).hue, 55, 38);

  doc.setFillColor(...color);
  doc.rect(margin, 12, CONTENT, 17, 'F');
  pen.style('times', 'bold', 21, [255, 255, 255]);
  doc.text(pdfText(section.nome), margin + 5, 23.5);
  pen.style('helvetica', 'normal', 7.5, [255, 255, 255]);
  doc.text(pdfText(`SEÇÃO ${index + 1} DE ${edition.secoes.length}  ·  ${section.noticias.length} NOTÍCIAS`), PAGE.width - margin - 5, 23, { align: 'right' });

  const top = 37;
  let column = 0;
  let y = top;
  const newPage = () => {
    doc.addPage();
    pen.style('helvetica', 'normal', 7, SOFT);
    doc.text(pdfText(`O ARGOS  ·  ${section.nome.toUpperCase()} (continuação)`), margin, 15);
    pen.rule(margin, 17, PAGE.width - margin, 0.3, INK);
    column = 0;
    y = 24;
  };

  if (section.noticias.length === 0) {
    pen.style('times', 'italic', 11, SOFT);
    doc.text('Esta seção não teve notícias nesta edição.', margin, top + 4);
    return first;
  }
  for (const news of byImpact(section)) {
    const block = measureNews(pen, news, cropPhoto(photos.get(news), 16 / 9));
    if (y + block.height > BOTTOM && y > 30) {
      if (column === 0) {
        column = 1;
        y = doc.getCurrentPageInfo().pageNumber === first ? top : 24;
      } else newPage();
    }
    drawNews(doc, pen, block, margin + column * (COLUMN + GAP), y);
    y += block.height + 7;
  }
  return first;
}

/** Quebra o texto de uma notícia em linhas e calcula a altura dela na coluna. */
function measureNews(pen, news, photo) {
  const block = { news, photo, parts: [] };
  const add = (font, weight, size, text, max, color = INK, step = pen.lineHeight(size)) => {
    if (!text) return;
    pen.style(font, weight, size, color);
    block.parts.push({ font, weight, size, color, step, lines: pen.lines(text, COLUMN, max) });
  };
  add('helvetica', 'normal', 6.8, [news.fonte, news.data].filter(Boolean).join('  ·  ').toUpperCase(), 2, SOFT);
  add('times', 'bold', 12.5, news.manchete, 4, INK, pen.lineHeight(12.5, 1.12));
  add('times', 'normal', 9.4, news.resumo, 12);
  add('times', 'bolditalic', 9, news.naPratica && `Na prática: ${news.naPratica}`, 4);
  add('helvetica', 'normal', 7, news.confianca && `Confiança: ${news.confianca}`, 2, SOFT);
  block.photoHeight = photo ? COLUMN * (9 / 16) : 0;
  block.linkHeight = /^https:\/\//i.test(news.link) ? 4.5 : 0;
  block.height =
    (photo ? block.photoHeight + 3 : 0) +
    block.parts.reduce((sum, part) => sum + part.lines.length * part.step + 1.2, 0) +
    block.linkHeight;
  return block;
}

function drawNews(doc, pen, block, x, y) {
  if (block.photo) {
    doc.addImage(block.photo, 'JPEG', x, y, COLUMN, block.photoHeight, undefined, 'FAST');
    y += block.photoHeight + 3;
  }
  for (const part of block.parts) {
    pen.style(part.font, part.weight, part.size, part.color);
    for (const line of part.lines) {
      doc.text(line, x, y + part.step * 0.8); // o PDF escreve pela linha de base, um pouco acima do pé da linha
      y += part.step;
    }
    y += 1.2;
  }
  if (block.linkHeight) {
    pen.style('helvetica', 'bold', 7, [32, 86, 170]);
    doc.textWithLink('Ler a notícia original >', x, y + 3, { url: block.news.link });
  }
  pen.rule(x, y + block.linkHeight + 2.5, x + COLUMN);
}

/** Rodapé com a edição e o número da página em todas as páginas. */
function drawFooters(doc, edition) {
  const pages = doc.getNumberOfPages();
  for (let page = 1; page <= pages; page += 1) {
    doc.setPage(page);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...SOFT);
    doc.text(pdfText(`O Argos  ·  edição nº ${edition.numero}  ·  ${shortDate(edition.dia)}`), PAGE.margin, PAGE.height - 9);
    doc.text(`página ${page} de ${pages}`, PAGE.width - PAGE.margin, PAGE.height - 9, { align: 'right' });
  }
}

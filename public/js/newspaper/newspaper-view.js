/**
 * Aba Jornal (#jornal): o jornal diário de ciência do Argos.
 *
 * Todo dia às 6:00 (Brasília) sai uma edição com 10 notícias de cada área do
 * conhecimento (o servidor monta; veja server/newspaper.js). Esta tela mostra:
 *
 *   capa      nome do jornal, a manchete do dia com foto grande e "Nesta edição"
 *             (um cartão por seção com a melhor notícia dela)
 *   seções    uma página por área: a notícia principal em destaque e as outras em grade
 *
 * Em cima ficam as edições anteriores, o "Baixar PDF" e a cor do papel
 * (claro ou escuro, guardada neste aparelho). Embaixo, "seção anterior / próxima".
 *
 * Rotas usadas: GET /api/jornal, GET /api/jornal/:dia, POST /api/jornal/gerar.
 */
import { api } from '../api.js';
import { scramble } from '../motion.js';
import { saveFile } from '../save-file.js';
import {
  byImpact, confidenceLevel, headlineOf, longDate, newsAsText, safeLink, sectionLook, shortDate, todayInBrazil, totalNews,
} from './edition.js';
import { editionPdf } from './newspaper-pdf.js';

const PAPER_KEY = 'argos:jornal:papel';
const CHECK_MS = 30_000; // enquanto a edição é montada, confere de tempos em tempos
const COVER = 'capa';

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text, onClick) {
  const node = el('button', className, text);
  node.type = 'button';
  node.addEventListener('click', onClick);
  return node;
}

export class NewspaperView {
  /**
   * @param {HTMLElement} root  a seção #jornal-view
   * @param {{ onStudy: (text: string) => void }} options  "Estudar no Argos" leva a notícia ao chat
   */
  constructor(root, { onStudy }) {
    this.root = root;
    this.onStudy = onStudy;
    this.editions = []; // [{ dia, numero, criadoEm, noticias }], a mais nova primeiro
    this.edition = null; // a edição aberta (inteira)
    this.page = COVER; // 'capa' ou o id de uma seção
    this.building = false; // o servidor está montando a edição de hoje
    this.error = '';
    this.timer = null;

    const $ = (role) => root.querySelector(`[data-role="${role}"]`);
    this.scroll = $('scroll');
    this.editionSelect = $('editions');
    this.pages = $('pages');
    this.status = $('status');
    this.paper = $('paper');
    this.pdfButton = root.querySelector('[data-action="pdf"]');
    this.paperButton = root.querySelector('[data-action="paper"]');

    this.editionSelect.addEventListener('change', () => this.openEdition(this.editionSelect.value));
    this.pdfButton.addEventListener('click', () => this.downloadPdf());
    this.paperButton.addEventListener('click', () => this.setPaper(this.root.dataset.paper === 'escuro' ? 'claro' : 'escuro'));
    this.setPaper(readPaper());
  }

  // ───────────────────────── abrir e carregar ─────────────────────────

  /** Chamado quando a aba abre: busca a lista de edições e abre a mais nova. */
  async show() {
    await this.refresh({ keepPage: false });
  }

  /** A tela fechou: para de conferir a montagem. */
  hide() {
    clearTimeout(this.timer);
  }

  isVisible() {
    return !this.root.hidden;
  }

  async refresh({ keepPage = true } = {}) {
    clearTimeout(this.timer);
    if (!this.edition) this.setStatus('carregando o jornal…');
    let answer;
    try {
      answer = await api('GET', '/api/jornal');
    } catch (error) {
      this.setStatus(`! Não consegui abrir o jornal: ${error.message}`, 'error');
      return;
    }
    this.editions = answer.edicoes ?? [];
    this.building = Boolean(answer.montando);
    this.error = answer.erro ?? '';
    this.renderEditionSelect();

    const current = this.edition?.dia;
    const wanted = keepPage && this.editions.some((e) => e.dia === current) ? current : this.editions[0]?.dia;
    if (wanted) await this.openEdition(wanted, { keepPage: keepPage && wanted === current });
    else this.renderEmpty();
    this.renderStatus();
    // Enquanto monta, a edição aparece aos poucos: confere de novo daqui a pouco.
    if (this.building && this.isVisible()) this.timer = setTimeout(() => this.refresh(), CHECK_MS);
  }

  async openEdition(day, { keepPage = false } = {}) {
    try {
      this.edition = await api('GET', `/api/jornal/${day}`);
    } catch (error) {
      this.setStatus(`! Não consegui abrir a edição de ${shortDate(day)}: ${error.message}`, 'error');
      return;
    }
    this.editionSelect.value = day;
    if (!keepPage || !this.edition.secoes.some((s) => s.id === this.page)) this.page = COVER;
    this.render({ animate: !keepPage });
  }

  /** Pede ao servidor a edição de hoje agora, sem esperar as 6:00. */
  async generateNow() {
    this.setStatus('pedindo a edição de hoje…');
    try {
      const answer = await api('POST', '/api/jornal/gerar');
      if (answer.aviso) this.setStatus(answer.aviso, 'error');
    } catch (error) {
      this.setStatus(`! O pedido não foi feito: ${error.message}`, 'error');
      return;
    }
    await this.refresh();
  }

  // ───────────────────────── barra do alto ─────────────────────────

  renderEditionSelect() {
    const options = this.editions.map((e) => new Option(`${shortDate(e.dia)} · nº ${e.numero}${e.dia === todayInBrazil() ? ' (hoje)' : ''}`, e.dia));
    this.editionSelect.replaceChildren(...options);
    // Sem nenhuma edição ainda, a escolha de edição e o PDF não fazem sentido.
    this.editionSelect.closest('label').hidden = options.length === 0;
    this.pdfButton.hidden = options.length === 0;
  }

  /** Abas "Capa", "Neurociência"...: quebram em linhas no celular (nada de rolar para o lado). */
  renderPages() {
    const tabs = [{ id: COVER, nome: 'Capa' }, ...(this.edition?.secoes ?? [])].map((page) => {
      const tab = button('jornal-tab', page.nome, () => this.goTo(page.id));
      if (page.id !== COVER) tab.style.setProperty('--hue', sectionLook(page.id).hue);
      tab.classList.toggle('active', page.id === this.page);
      if (page.id === this.page) tab.setAttribute('aria-current', 'page');
      return tab;
    });
    this.pages.replaceChildren(...tabs);
  }

  setStatus(text, kind = '') {
    this.status.textContent = text;
    this.status.dataset.kind = kind;
  }

  /** Avisos sobre a edição de hoje: montando, falhou ou ainda não saiu (com o botão de gerar). */
  renderStatus() {
    const today = todayInBrazil();
    const hasToday = this.editions.some((e) => e.dia === today);
    this.status.replaceChildren();
    this.status.dataset.kind = '';
    if (this.building) {
      this.status.textContent = '◆ Montando a edição de hoje: as notícias aparecem aqui seção por seção (leva uns 15 minutos).';
      this.status.dataset.kind = 'busy';
    } else if (this.error) {
      this.status.append(`! ${this.error}. `, button('chip', 'Tentar de novo', () => this.generateNow()));
      this.status.dataset.kind = 'error';
    } else if (!hasToday && this.editions.length > 0) {
      this.status.append('A edição de hoje ainda não saiu (ela sai às 6:00). ', button('chip', 'Gerar agora', () => this.generateNow()));
    }
  }

  setPaper(paper) {
    this.root.dataset.paper = paper;
    this.paperButton.textContent = paper === 'escuro' ? '☀ papel claro' : '☾ papel escuro';
    try {
      localStorage.setItem(PAPER_KEY, paper);
    } catch {
      // sem armazenamento: a escolha vale até fechar a página
    }
  }

  // ───────────────────────── páginas ─────────────────────────

  goTo(page) {
    this.page = page;
    this.render({ animate: true });
    this.scroll.scrollTo({ top: 0, behavior: 'instant' });
  }

  render({ animate = false } = {}) {
    this.renderPages();
    const content = this.page === COVER ? this.renderCover() : this.renderSection(this.edition.secoes.find((s) => s.id === this.page));
    this.paper.replaceChildren(this.renderMasthead(), content, this.renderPageTurn());
    if (animate) {
      this.paper.classList.remove('turning');
      void this.paper.offsetWidth; // reinicia a animação de virar a página
      this.paper.classList.add('turning');
      for (const title of this.paper.querySelectorAll('.mast-title, .section-title')) scramble(title, { duration: 520 });
    }
  }

  renderEmpty() {
    this.edition = null;
    this.renderPages();
    const box = el('div', 'paper-empty');
    box.append(
      el('h2', 'mast-title', 'O Argos'),
      el('p', 'empty-lead', 'O jornal diário de ciência do Argos: 10 notícias de cada área, com fotos, explicadas sem complicação.'),
      el('p', 'empty-note', this.building ? 'A primeira edição está sendo montada agora. Ela aparece aqui sozinha.' : 'Toda edição sai às 6:00 (horário de Brasília). A primeira ainda não foi feita.'),
    );
    if (!this.building) box.append(button('chip primary', 'Gerar a primeira edição agora', () => this.generateNow()));
    this.paper.replaceChildren(box);
  }

  /** Cabeçalho do jornal. Na capa, grande; nas seções, uma linha discreta. */
  renderMasthead() {
    const { edition } = this;
    const cover = this.page === COVER;
    const mast = el('header', cover ? 'paper-mast' : 'paper-mast small');
    const meta = el('div', 'mast-meta');
    meta.append(el('span', '', `Edição nº ${edition.numero}`), el('span', 'mast-date', longDate(edition.dia)), el('span', '', `${totalNews(edition)} notícias`));
    const title = el(cover ? 'h2' : 'div', 'mast-title', 'O Argos');
    mast.append(meta, title);
    if (cover) mast.append(el('p', 'mast-sub', 'Jornal diário de ciência · o olho que estuda com você'));
    if (edition.status === 'montando') mast.append(el('p', 'mast-building', '◆ edição sendo montada: novas seções chegam a qualquer momento'));
    return mast;
  }

  renderCover() {
    const cover = el('div', 'paper-cover');
    const headline = headlineOf(this.edition);
    if (headline) cover.append(this.renderLead(headline.news, headline.section, { cover: true }));

    const index = el('section', 'cover-index');
    index.append(el('h3', 'paper-kicker', 'Nesta edição'));
    const grid = el('div', 'index-grid');
    for (const section of this.edition.secoes) {
      const [best] = byImpact(section);
      const card = button('index-card', '', () => this.goTo(section.id));
      card.style.setProperty('--hue', sectionLook(section.id).hue);
      card.append(
        this.renderPhoto(best, section, 'index-photo'),
        el('span', 'index-section', section.nome),
        el('span', 'index-headline', best ? best.manchete : 'Seção ainda sem notícias.'),
        el('span', 'index-more', section.noticias.length > 1 ? `ler as ${section.noticias.length} notícias →` : 'abrir a seção →'),
      );
      grid.append(card);
    }
    index.append(grid);
    cover.append(index);
    return cover;
  }

  renderSection(section) {
    const page = el('div', 'paper-section');
    page.style.setProperty('--hue', sectionLook(section.id).hue);
    const position = this.edition.secoes.indexOf(section) + 1;
    const head = el('header', 'section-head');
    head.append(
      el('span', 'paper-kicker', `Seção ${position} de ${this.edition.secoes.length}`),
      el('h3', 'section-title', section.nome),
      el('span', 'section-count', `${section.noticias.length} ${section.noticias.length === 1 ? 'notícia' : 'notícias'}`),
    );
    page.append(head);
    const [lead, ...rest] = byImpact(section);
    if (!lead) {
      page.append(el('p', 'paper-empty-note', this.edition.status === 'montando' ? 'Esta seção ainda está sendo montada.' : 'Esta seção não teve notícias nesta edição.'));
      return page;
    }
    page.append(this.renderLead(lead, section));
    const grid = el('div', 'news-grid');
    for (const news of rest) grid.append(this.renderCard(news, section));
    page.append(grid);
    return page;
  }

  /** Notícia em destaque: foto grande ao lado (ou acima, no celular) do texto. */
  renderLead(news, section, { cover = false } = {}) {
    const lead = el('article', cover ? 'news-lead cover-lead' : 'news-lead');
    lead.style.setProperty('--hue', sectionLook(section.id).hue);
    const text = el('div', 'lead-text');
    text.append(
      el('span', 'news-kicker', cover ? `Manchete · ${section.nome}` : 'Destaque da seção'),
      el(cover ? 'h3' : 'h4', 'lead-title', news.manchete),
      this.renderMeta(news),
      el('p', 'news-summary', news.resumo),
      ...this.renderDetails(news, section),
    );
    lead.append(this.renderPhoto(news, section, 'lead-photo'), text);
    return lead;
  }

  renderCard(news, section) {
    const card = el('article', 'news-card');
    const body = el('div', 'card-body');
    body.append(el('h4', 'card-title', news.manchete), this.renderMeta(news), el('p', 'news-summary', news.resumo), ...this.renderDetails(news, section));
    card.append(this.renderPhoto(news, section, 'card-photo'), body);
    return card;
  }

  /** Fonte e data, com o título original quando ele é diferente da manchete. */
  renderMeta(news) {
    const meta = el('p', 'news-meta');
    meta.textContent = [news.fonte, news.data && shortDate(news.data)].filter(Boolean).join(' · ');
    if (news.titulo && news.titulo !== news.manchete) {
      meta.append(el('span', 'news-original', news.titulo));
    }
    return meta;
  }

  /** "Na prática", a confiança e os botões de ler o original e estudar. */
  renderDetails(news, section) {
    const parts = [];
    if (news.naPratica) {
      const practice = el('p', 'news-practice');
      practice.append(el('strong', '', 'Na prática: '), news.naPratica);
      parts.push(practice);
    }
    const footer = el('div', 'news-actions');
    if (news.confianca) {
      const badge = el('span', 'confidence', `confiança ${news.confianca}`);
      badge.dataset.level = confidenceLevel(news.confianca);
      footer.append(badge);
    }
    const link = safeLink(news.link);
    if (link) {
      const original = el('a', 'news-link', 'ler o original ↗');
      Object.assign(original, { href: link, target: '_blank', rel: 'noopener noreferrer' });
      footer.append(original);
    }
    footer.append(button('news-study', 'estudar no Argos', () => this.onStudy(newsAsText(news, section))));
    parts.push(footer);
    return parts;
  }

  /** Foto da notícia; sem foto (ou se ela não abrir), uma arte com a cor e o símbolo da seção. */
  renderPhoto(news, section, className) {
    const frame = el('figure', `news-photo ${className}`);
    const { hue, glyph } = sectionLook(section.id);
    frame.style.setProperty('--hue', hue);
    const art = () => {
      frame.classList.add('no-photo');
      frame.replaceChildren(el('span', 'photo-glyph', glyph), el('span', 'photo-label', section.nome));
    };
    if (!news?.imagem) {
      art();
      return frame;
    }
    const image = el('img');
    Object.assign(image, { src: news.imagem, alt: '', loading: 'lazy', decoding: 'async' });
    image.addEventListener('error', art, { once: true });
    frame.append(image);
    return frame;
  }

  /** "← seção anterior · próxima seção →" no pé da página. */
  renderPageTurn() {
    const order = [COVER, ...this.edition.secoes.map((s) => s.id)];
    const at = order.indexOf(this.page);
    const name = (id) => (id === COVER ? 'Capa' : this.edition.secoes.find((s) => s.id === id).nome);
    const nav = el('nav', 'page-turn');
    nav.setAttribute('aria-label', 'Páginas do jornal');
    if (at > 0) nav.append(button('turn prev', `← ${name(order[at - 1])}`, () => this.goTo(order[at - 1])));
    if (at < order.length - 1) nav.append(button('turn next', `${name(order[at + 1])} →`, () => this.goTo(order[at + 1])));
    return nav;
  }

  // ───────────────────────── PDF ─────────────────────────

  async downloadPdf() {
    if (!this.edition || this.pdfButton.disabled) return;
    const label = this.pdfButton.textContent;
    this.pdfButton.disabled = true;
    try {
      const blob = await editionPdf(this.edition, (step) => (this.pdfButton.textContent = `⏳ ${step}`));
      this.pdfButton.textContent = '⏳ salvando…';
      await saveFile(`O Argos - ${this.edition.dia} - edicao ${this.edition.numero}.pdf`, blob);
      this.setStatus(`PDF da edição de ${shortDate(this.edition.dia)} pronto.`, 'ok');
    } catch (error) {
      this.setStatus(`! O PDF não foi salvo: ${error.message}.`, 'error');
    } finally {
      this.pdfButton.textContent = label;
      this.pdfButton.disabled = false;
    }
  }
}

function readPaper() {
  try {
    return localStorage.getItem(PAPER_KEY) === 'escuro' ? 'escuro' : 'claro';
  } catch {
    return 'claro';
  }
}

/**
 * Aba Configurações (#configuracoes).
 *
 * - Tema: as cores do app. Quem aplica é js/layout.js (marca <html data-theme>)
 *   e as cores de cada tema ficam no começo de css/style.css.
 * - Fontes: uma para a interface e o terminal (monoespaçada) e outra para os
 *   textos longos (notas, resumos). O catálogo e quem aplica ficam em js/layout.js.
 * - Versão de celular: automático (pela largura da tela), sempre celular ou
 *   sempre computador. Quem aplica é js/layout.js, na hora.
 *
 * Todas as escolhas valem só para este aparelho (ficam no navegador), porque
 * cada aparelho tem a sua tela.
 */

const THEMES = [
  { id: 'argos', name: 'Argos', description: 'Terminal escuro com âmbar e verde-água (o original).', colors: ['#0a1314', '#f2c14e', '#4fc1b0'] },
  { id: 'black', name: 'Black', description: 'Tudo preto, em tons de cinza. Ótimo à noite e em tela OLED.', colors: ['#000000', '#dcdcdc', '#6f6f6f'] },
  { id: 'espacial', name: 'Espacial', description: 'Fundo de galáxia com nebulosas e estrelas, painéis de vidro e tons lavanda.', colors: ['#0b0824', '#c9bbff', '#84d4ff'] },
  { id: 'matrix', name: 'Matrix', description: 'Chuva de caracteres verdes caindo atrás de painéis escuros.', colors: ['#010603', '#4dff8f', '#b5efc4'] },
  { id: 'retro', name: 'Retrô', description: 'Fliperama 8-bit: céu de pixels, letras de videogame e botões com sombra dura.', colors: ['#1d0b4a', '#ffd23f', '#ff4f8b'] },
  { id: 'terminal', name: 'Terminal', description: 'Monitor antigo de fósforo âmbar, com linhas de varredura e brilho suave.', colors: ['#0d0801', '#ffb52e', '#a07a38'] },
  { id: 'synthwave', name: 'Synthwave', description: 'Pôr do sol neon dos anos 80, com o chão quadriculado andando.', colors: ['#261447', '#ff71ce', '#01cdfe'] },
  { id: 'aurora', name: 'Aurora', description: 'Noite polar com a aurora boreal ondulando devagar.', colors: ['#04122a', '#7dffcf', '#a98cff'] },
];

const LAYOUTS = [
  { id: 'auto', name: 'Automático', description: 'Celular em telas pequenas, computador nas grandes.' },
  { id: 'phone', name: 'Celular', description: 'Abas embaixo, botões grandes, uma coisa por vez.' },
  { id: 'desktop', name: 'Computador', description: 'Barra lateral e painéis lado a lado.' },
];

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Grupo de opções (botões de rádio) desenhado como cartões. */
function optionGroup(name, options, selected, onPick, renderExtra = () => null) {
  const group = el('div', 'option-group');
  group.setAttribute('role', 'radiogroup');
  for (const option of options) {
    const label = el('label', 'option-card');
    const input = el('input');
    input.type = 'radio';
    input.name = name;
    input.value = option.id;
    input.checked = option.id === selected;
    input.disabled = option.ready === false;
    input.addEventListener('change', () => onPick(option.id));
    const text = el('span', 'option-text');
    const title = el('span', 'option-name', option.name);
    if (option.fontFamily) title.style.fontFamily = option.fontFamily; // a fonte mostra a própria cara
    if (option.ready === false) title.append(el('span', 'soon', 'em breve'));
    text.append(title, el('span', 'option-desc', option.description));
    label.append(input, renderExtra(option) ?? '', text);
    if (input.disabled) label.classList.add('disabled');
    group.append(label);
  }
  return group;
}

/**
 * Baixa só as letras dos nomes das fontes (parâmetro "text" do Google Fonts),
 * para cada opção aparecer escrita na própria fonte sem baixar fontes inteiras.
 */
function loadFontPreviews(fonts) {
  if (document.getElementById('argos-font-previews')) return;
  const withFile = fonts.filter((font) => font.query);
  const families = withFile.map((font) => `family=${font.query.split(':')[0]}`).join('&');
  const letters = [...new Set(withFile.map((font) => font.name).join(''))].join('');
  const link = document.createElement('link');
  link.id = 'argos-font-previews';
  link.rel = 'stylesheet';
  link.href = `https://fonts.googleapis.com/css2?${families}&text=${encodeURIComponent(letters)}&display=swap`;
  document.head.append(link);
}

/** Opções de fonte prontas para o optionGroup: cada nome escrito na sua fonte. */
function fontOptions(fonts, fallback) {
  return fonts.map((font) => ({ ...font, fontFamily: font.query ? `'${font.name}', ${fallback}` : 'var(--font)' }));
}

export class SettingsView {
  /** @param {HTMLElement} root  a seção #settings-view */
  constructor(root) {
    this.body = root.querySelector('[data-role="body"]');
  }

  show() {
    const layout = window.argosLayout;
    const config = layout.config();

    const theme = el('section', 'card');
    theme.append(
      el('h3', null, 'Tema'),
      el('p', 'dim', 'Todos escuros e confortáveis para os olhos. Os temas com cenário ficam parados se o aparelho pedir menos movimento. Muda na hora e vale só para este aparelho.'),
      optionGroup('theme', THEMES, config.theme, (id) => layout.set('theme', id), (option) => {
        const swatch = el('span', 'swatch');
        swatch.setAttribute('aria-hidden', 'true');
        for (const color of option.colors) {
          const dot = el('span');
          dot.style.background = color;
          swatch.append(dot);
        }
        return swatch;
      }),
    );

    const { fonts } = layout;
    loadFontPreviews([...fonts.ui, ...fonts.text]);
    const typeface = el('section', 'card');
    typeface.append(
      el('h3', null, 'Fontes'),
      el('p', 'dim', 'Fontes usadas por apps e editores modernos. Cada nome aparece escrito na própria fonte. Vale só para este aparelho.'),
      el('h4', 'option-heading', 'Interface e terminal'),
      optionGroup('font-ui', fontOptions(fonts.ui, 'monospace'), config.fontUi, (id) => layout.set('fontUi', id)),
      el('h4', 'option-heading', 'Textos longos (notas, resumos, artigos)'),
      optionGroup('font-text', fontOptions(fonts.text, 'sans-serif'), config.fontText, (id) => layout.set('fontText', id)),
    );

    const mobile = el('section', 'card');
    const status = el('p', 'option-status');
    const renderStatus = () => {
      status.textContent = `Agora: versão de ${layout.current() === 'phone' ? 'celular' : layout.current() === 'tablet' ? 'tablet' : 'computador'}.`;
    };
    mobile.append(
      el('h3', null, 'Versão de celular'),
      el('p', 'dim', 'Escolha como o Argos se arruma na tela. Vale só para este aparelho.'),
      optionGroup('layout', LAYOUTS, config.layout, (id) => {
        layout.set('layout', id);
        renderStatus();
      }),
      status,
    );
    renderStatus();

    this.body.replaceChildren(theme, typeface, mobile);
  }
}

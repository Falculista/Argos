/*
 * Layout do Argos: computador, tablet ou celular.
 *
 * Antes o CSS escolhia o layout sozinho, pela largura da tela (@media).
 * Agora quem escolhe é este arquivo, para a pessoa poder forçar a versão
 * de celular (ou a de computador) na aba Configurações. Ele marca o <html>:
 *
 *   data-layout="desktop" | "tablet" | "phone"   qual layout usar (o CSS lê isso)
 *   data-narrow                                    tela estreita: as notas mostram uma coluna por vez
 *   data-phone-frame                               celular forçado numa tela larga: o app fica numa coluna no centro
 *   data-theme="black" | "espacial" | ...          tema de cores (sem ele, vale o Argos; as cores ficam em style.css)
 *   data-fx                                        o tema tem cenário de fundo (galáxia, chuva do Matrix...)
 *
 * Também aplica as fontes escolhidas: troca as variáveis --font (interface e
 * terminal) e --font-text (textos longos) e baixa a fonte do Google Fonts.
 *
 * É um script comum (não módulo) e roda no <head>, antes de a página
 * aparecer, para não "piscar" o layout errado. Os módulos usam window.argosLayout.
 */
(() => {
  const KEY = 'argos:config';
  const PHONE_MAX = 680;
  const TABLET_MAX = 1000;
  const NARROW_MAX = 760;
  const listeners = new Set();

  /** Cor da barra do sistema (celular) em cada tema. */
  const THEME_BAR = {
    argos: '#0d1b1c', black: '#000000', espacial: '#0b0824', matrix: '#010603',
    retro: '#0b0630', terminal: '#0d0801', synthwave: '#0d0221', aurora: '#020814',
  };
  /** Temas com cenário de fundo (o CSS deixa os painéis translúcidos sobre ele). */
  const FX_THEMES = new Set(['espacial', 'matrix', 'retro', 'terminal', 'synthwave', 'aurora']);

  /*
   * Fontes que a pessoa pode escolher (aba Configurações).
   * As duas primeiras de cada lista já vêm no index.html; as outras são baixadas
   * do Google Fonts só quando escolhidas. "query" é o pedaço da URL do Google Fonts.
   */
  const FALLBACK_MONO = "ui-monospace, Menlo, Consolas, monospace";
  const FALLBACK_SANS = "system-ui, -apple-system, 'Segoe UI', sans-serif";
  const FONTS = {
    ui: [
      { id: 'jetbrains', name: 'JetBrains Mono', query: 'JetBrains+Mono:wght@400;600;700', description: 'A original do Argos. Feita para código; a mais usada nos desktops Linux.' },
      { id: 'fira', name: 'Fira Code', query: 'Fira+Code:wght@400;600;700', description: 'Queridinha do VS Code, com letras arredondadas.' },
      { id: 'geistmono', name: 'Geist Mono', query: 'Geist+Mono:wght@400;600;700', description: 'Da Vercel (2023). Moderna, limpa e bem estreita.' },
      { id: 'plexmono', name: 'IBM Plex Mono', query: 'IBM+Plex+Mono:wght@400;600;700', description: 'Da IBM. Séria, com um toque de máquina de escrever.' },
      { id: 'sourcecode', name: 'Source Code Pro', query: 'Source+Code+Pro:wght@400;600;700', description: 'Da Adobe. Clássica e muito legível.' },
      { id: 'robotomono', name: 'Roboto Mono', query: 'Roboto+Mono:wght@400;600;700', description: 'A versão de terminal da fonte do Android.' },
      { id: 'victor', name: 'Victor Mono', query: 'Victor+Mono:wght@400;600;700', description: 'Fina e alta, com itálico cursivo.' },
      { id: 'spacemono', name: 'Space Mono', query: 'Space+Mono:wght@400;700', description: 'Retrô-futurista, de revista. Mais larga.' },
      { id: 'sharetech', name: 'Share Tech Mono', query: 'Share+Tech+Mono', description: 'Cara de painel de nave (HUD), ficção científica.' },
    ],
    text: [
      { id: 'plexsans', name: 'IBM Plex Sans', query: 'IBM+Plex+Sans:wght@400;600;700', description: 'A original do Argos para textos longos.' },
      { id: 'same', name: 'Igual à interface', description: 'Tudo na fonte de terminal, como no visual de Linux.' },
      { id: 'inter', name: 'Inter', query: 'Inter:wght@400;600;700', description: 'A fonte do GitHub, Figma e Linear. Neutra e muito legível.' },
      { id: 'geist', name: 'Geist', query: 'Geist:wght@400;600;700', description: 'Da Vercel. Geométrica e moderna.' },
      { id: 'manrope', name: 'Manrope', query: 'Manrope:wght@400;600;700', description: 'Arredondada e leve, comum em apps novos.' },
      { id: 'jakarta', name: 'Plus Jakarta Sans', query: 'Plus+Jakarta+Sans:wght@400;600;700', description: 'Elegante, muito usada em sites de startups.' },
      { id: 'dmsans', name: 'DM Sans', query: 'DM+Sans:wght@400;600;700', description: 'Simples e amigável, de baixo contraste.' },
      { id: 'roboto', name: 'Roboto', query: 'Roboto:wght@400;600;700', description: 'A fonte do Android e do Google.' },
      { id: 'spacegrotesk', name: 'Space Grotesk', query: 'Space+Grotesk:wght@400;600;700', description: 'Prima da Space Mono, com personalidade tech.' },
      { id: 'literata', name: 'Literata', query: 'Literata:wght@400;600;700', serif: true, description: 'Serifada do Google Play Livros. Ótima para ler muito.' },
      { id: 'sourceserif', name: 'Source Serif 4', query: 'Source+Serif+4:wght@400;600;700', serif: true, description: 'Serifada clássica da Adobe, de livro.' },
    ],
  };
  const DEFAULT_FONTS = { ui: 'jetbrains', text: 'plexsans' };

  /** Pilha de fontes do CSS: a escolhida e, se ela não carregar, as do sistema. */
  function fontStack(font, kind) {
    const fallback = kind === 'ui' ? FALLBACK_MONO : font.serif ? 'Georgia, serif' : FALLBACK_SANS;
    return `'${font.name}', ${fallback}`;
  }

  /** Baixa a fonte do Google Fonts (uma tag <link> por tipo, trocada a cada escolha). */
  function loadFont(font, kind) {
    const id = `argos-font-${kind}`;
    let link = document.getElementById(id);
    if (!font.query || font.id === DEFAULT_FONTS[kind]) return link?.remove();
    if (!link) {
      link = document.createElement('link');
      link.id = id;
      link.rel = 'stylesheet';
      document.head.append(link);
    }
    const url = `https://fonts.googleapis.com/css2?family=${font.query}&display=swap`;
    if (link.href !== url) link.href = url; // ao girar a tela, não baixa de novo
  }

  function applyFonts({ fontUi, fontText }) {
    const style = document.documentElement.style;
    const ui = FONTS.ui.find((font) => font.id === fontUi);
    const text = FONTS.text.find((font) => font.id === fontText);
    // Sem escolha (ou a padrão): vale o que está no CSS.
    if (ui && ui.id !== DEFAULT_FONTS.ui) style.setProperty('--font', fontStack(ui, 'ui'));
    else style.removeProperty('--font');
    if (text?.id === 'same') style.setProperty('--font-text', 'var(--font)');
    else if (text && text.id !== DEFAULT_FONTS.text) style.setProperty('--font-text', fontStack(text, 'text'));
    else style.removeProperty('--font-text');
    loadFont(ui ?? {}, 'ui');
    loadFont(text ?? {}, 'text');
  }

  function applyTheme(theme) {
    const root = document.documentElement;
    if (theme && theme !== 'argos' && THEME_BAR[theme]) root.dataset.theme = theme;
    else delete root.dataset.theme;
    root.toggleAttribute('data-fx', FX_THEMES.has(root.dataset.theme));
    const bar = document.querySelector('meta[name="theme-color"]');
    if (bar) bar.content = THEME_BAR[root.dataset.theme ?? 'argos'];
  }

  /** Preferências deste aparelho: { layout: 'auto' | 'phone' | 'desktop', theme, fontUi, fontText } */
  function readConfig() {
    const defaults = { layout: 'auto', theme: 'argos', fontUi: DEFAULT_FONTS.ui, fontText: DEFAULT_FONTS.text };
    try {
      return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
    } catch {
      return defaults;
    }
  }

  function apply() {
    const config = readConfig();
    const { layout } = config;
    applyTheme(config.theme);
    applyFonts(config);
    const width = window.innerWidth;
    const auto = width <= PHONE_MAX ? 'phone' : width <= TABLET_MAX ? 'tablet' : 'desktop';
    const chosen = layout === 'phone' || layout === 'desktop' ? layout : auto;
    const narrow = chosen === 'phone' || (chosen !== 'desktop' && width <= NARROW_MAX);
    const root = document.documentElement;
    const changed = root.dataset.layout !== chosen || root.hasAttribute('data-narrow') !== narrow;
    root.dataset.layout = chosen;
    root.toggleAttribute('data-narrow', narrow);
    root.toggleAttribute('data-phone-frame', chosen === 'phone' && width > PHONE_MAX);
    if (changed) listeners.forEach((listener) => listener(chosen));
  }

  window.argosLayout = {
    config: readConfig,
    /** Catálogo de fontes, para a aba Configurações montar as opções. */
    fonts: FONTS,
    /** Grava uma preferência e reaplica o layout na hora. */
    set(name, value) {
      try {
        localStorage.setItem(KEY, JSON.stringify({ ...readConfig(), [name]: value }));
      } catch {
        // sem armazenamento: vale só até recarregar
      }
      apply();
    },
    current: () => document.documentElement.dataset.layout,
    isNarrow: () => document.documentElement.hasAttribute('data-narrow'),
    /** Avisa quando o layout ou a tela estreita muda (ex.: girou o celular, mudou a configuração). */
    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  apply();
  window.addEventListener('resize', apply);
})();

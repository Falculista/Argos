/**
 * Cenários animados dos temas, desenhados num <canvas> atrás de toda a página.
 *
 *   matrix  chuva de caracteres verdes (katakana, números e letras)
 *   retro   céu de estrelas de pixel, em três camadas que descem em velocidades diferentes
 *
 * Os outros temas com cenário (Espacial, Terminal, Synthwave, Aurora) são só CSS,
 * em style.css. Este arquivo observa o atributo data-theme do <html> (quem o muda é
 * js/layout.js) e liga ou desliga o desenho na hora.
 *
 * Cuidados:
 * - Quem pediu ao sistema menos movimento vê o cenário parado (um quadro só).
 * - Com a aba escondida o desenho para, para não gastar bateria.
 * - Poucos quadros por segundo (o fundo não precisa de 60 fps).
 */

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

/** Chuva do Matrix. */
function matrixScene() {
  const GLYPHS = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワン0123456789ABCDEFZ:<>*+=';
  const SIZE = 16;      // tamanho de cada caractere, em pixels de tela
  let drops = [];

  return {
    fps: 16,
    resize(width) {
      const columns = Math.ceil(width / SIZE);
      drops = Array.from({ length: columns }, () => Math.random() * -60);
    },
    frame(ctx, width, height) {
      // um véu escuro por cima do quadro anterior deixa o "rastro" de cada gota
      ctx.fillStyle = 'rgba(1, 6, 3, 0.11)';
      ctx.fillRect(0, 0, width, height);
      ctx.font = `${SIZE}px 'JetBrains Mono', monospace`;
      for (let i = 0; i < drops.length; i += 1) {
        const y = drops[i] * SIZE;
        if (y > 0) {
          const glyph = GLYPHS[Math.floor(Math.random() * GLYPHS.length)];
          ctx.fillStyle = 'rgba(200, 255, 215, 0.85)'; // a ponta da gota, mais clara
          ctx.fillText(glyph, i * SIZE, y);
          ctx.fillStyle = 'rgba(60, 230, 120, 0.55)';
          ctx.fillText(GLYPHS[Math.floor(Math.random() * GLYPHS.length)], i * SIZE, y - SIZE);
        }
        drops[i] += 1;
        if (y > height && Math.random() > 0.975) drops[i] = Math.random() * -20;
      }
    },
    clear(ctx, width, height) {
      ctx.fillStyle = '#010603';
      ctx.fillRect(0, 0, width, height);
    },
  };
}

/** Estrelas de pixel do tema Retrô. */
function retroScene() {
  const LAYERS = [
    { count: 70, size: 2, speed: 0.25, color: 'rgba(150, 140, 255, 0.55)' },
    { count: 40, size: 3, speed: 0.6, color: 'rgba(255, 255, 255, 0.75)' },
    { count: 14, size: 4, speed: 1.2, color: 'rgba(255, 210, 63, 0.85)' },
  ];
  let stars = [];

  return {
    fps: 20,
    resize(width, height) {
      stars = LAYERS.flatMap((layer) =>
        Array.from({ length: layer.count }, () => ({ ...layer, x: Math.random() * width, y: Math.random() * height })),
      );
    },
    frame(ctx, width, height) {
      ctx.clearRect(0, 0, width, height);
      for (const star of stars) {
        star.y += star.speed;
        if (star.y > height) {
          star.y = -star.size;
          star.x = Math.random() * width;
        }
        ctx.fillStyle = star.color;
        // coordenadas inteiras: o quadradinho fica nítido, como num jogo antigo
        ctx.fillRect(Math.round(star.x / 2) * 2, Math.round(star.y / 2) * 2, star.size, star.size);
      }
    },
    clear(ctx, width, height) {
      ctx.clearRect(0, 0, width, height);
    },
  };
}

const SCENES = { matrix: matrixScene, retro: retroScene };

export function startThemeEffects() {
  const root = document.documentElement;
  let canvas = null;
  let ctx = null;
  let scene = null;
  let timer = 0;
  let width = 0;
  let height = 0;

  function resize() {
    if (!canvas) return;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    scene.clear(ctx, width, height);
    scene.resize(width, height);
    if (reducedMotion.matches) drawStill();
  }

  /** Um quadro parado, já com o cenário "cheio" (para quem pediu menos movimento). */
  function drawStill() {
    for (let i = 0; i < 80; i += 1) scene.frame(ctx, width, height);
  }

  function loop() {
    stopLoop();
    if (!scene || reducedMotion.matches || document.hidden) return;
    timer = window.setInterval(() => scene.frame(ctx, width, height), 1000 / scene.fps);
  }

  function stopLoop() {
    window.clearInterval(timer);
    timer = 0;
  }

  function update() {
    const make = SCENES[root.dataset.theme];
    stopLoop();
    if (!make) {
      canvas?.remove();
      canvas = null;
      scene = null;
      return;
    }
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'fx-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      ctx = canvas.getContext('2d');
      document.body.prepend(canvas);
    }
    scene = make();
    resize();
    // começa com o cenário já "cheio", em vez de vazio
    if (!reducedMotion.matches) for (let i = 0; i < 40; i += 1) scene.frame(ctx, width, height);
    loop();
  }

  new MutationObserver(update).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
  window.addEventListener('resize', resize);
  document.addEventListener('visibilitychange', loop);
  reducedMotion.addEventListener?.('change', update);
  update();
}

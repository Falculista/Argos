/**
 * Movimento do Argos: transição ao entrar numa tela e títulos que se "decifram".
 *
 * Inspirado nos desktops Hyprland (r/unixporn): a janela surge com um leve
 * "pop" (cresce um pouco e aparece) e os textos de terminal passam por
 * símbolos aleatórios antes de mostrar a palavra certa.
 *
 *   enterView(view)    anima a tela que acabou de abrir (o CSS fica em style.css, seção "Movimento")
 *   scramble(element)  embaralha as letras de um elemento e vai fixando o texto certo
 *
 * Quem pediu ao sistema menos movimento (prefers-reduced-motion) não vê nada disso:
 * as telas e os textos aparecem direto.
 */

/** Títulos que se decifram quando a tela abre. */
const TITLES = '.main-header h1, .tagline, .home-name, .card > h3, .profile-hero h2, .detail-head h3, .notes-info h3';
/** Itens que entram em cascata, um pouco depois do outro. */
const CASCADE = '.home-item, .option-card, .card, .file-row, .result-card';
const MAX_CASCADE = 12; // a partir daqui todos entram juntos (lista longa não fica esperando)

/** Símbolos que aparecem enquanto o texto "carrega". */
const GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789#%&*+=<>/\\|_-:;◇◆▲▼';
const FRAME_MS = 45; // de quanto em quanto tempo os símbolos trocam

const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
/** Animações em andamento, para cancelar se o mesmo título for animado de novo. */
const running = new WeakMap();

const randomGlyph = () => GLYPHS[Math.floor(Math.random() * GLYPHS.length)];

/**
 * Embaralha o texto do elemento e revela o certo da esquerda para a direita.
 * Só mexe em elementos que têm apenas texto (sem ícones ou links dentro).
 */
export function scramble(element, { duration = 650 } = {}) {
  running.get(element)?.stop();
  const text = element.textContent;
  if (reducedMotion.matches || element.children.length > 0 || !text.trim()) return;

  // Cada letra tem a sua hora de se fixar: as primeiras antes, com um pouco de sorte no meio.
  const settleAt = [...text].map((_, i) => (i / text.length) * duration * 0.7 + Math.random() * duration * 0.3);
  const start = performance.now();
  let lastFrame = 0;
  let written = text;
  let frame = 0;

  const stop = () => {
    cancelAnimationFrame(frame);
    running.delete(element);
    element.removeAttribute('aria-label');
    // Só devolve o texto certo se ninguém trocou o título no meio da animação.
    if (element.textContent === written) element.textContent = text;
  };

  const tick = (now) => {
    // Outra parte do app mudou o texto: para aqui e deixa o texto novo em paz.
    if (element.textContent !== written) return stop();
    const elapsed = now - start;
    if (elapsed >= duration) return stop();
    if (now - lastFrame >= FRAME_MS) {
      lastFrame = now;
      written = [...text].map((char, i) => (char === ' ' || elapsed >= settleAt[i] ? char : randomGlyph())).join('');
      element.textContent = written;
    }
    frame = requestAnimationFrame(tick);
  };

  element.setAttribute('aria-label', text); // leitores de tela ouvem o texto certo, não os símbolos
  running.set(element, { stop });
  frame = requestAnimationFrame(tick);
}

/** Fim do "pop" da tela (os itens de dentro também avisam; só conta o da própria tela). */
function finishEnter(event) {
  if (event.target === event.currentTarget) event.currentTarget.classList.remove('view-enter');
}

/** Anima a tela que acabou de aparecer: "pop" da tela, cascata dos itens e títulos decifrando. */
export function enterView(view) {
  if (!view || reducedMotion.matches) return;

  // Recomeça a animação mesmo se a classe já estava lá (a mesma tela aberta de novo).
  view.classList.remove('view-enter');
  void view.offsetWidth; // força o navegador a "esquecer" a animação anterior
  view.classList.add('view-enter');
  view.addEventListener('animationend', finishEnter); // a mesma função não é registrada duas vezes

  view.querySelectorAll(CASCADE).forEach((item, index) => {
    item.style.setProperty('--cascade', Math.min(index, MAX_CASCADE));
  });

  document.querySelectorAll('.main-header h1').forEach((title) => scramble(title));
  view.querySelectorAll(TITLES).forEach((title) => scramble(title));
}

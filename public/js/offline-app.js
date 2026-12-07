/**
 * Liga o service worker (/sw.js), que guarda a interface no aparelho, e
 * cuida das duas coisas que a pessoa vê disso:
 *
 * - Versão nova publicada: avisa (onUpdateReady) em vez de trocar sozinho,
 *   para não recarregar a página no meio de uma nota. applyUpdate() troca.
 * - Instalar na tela inicial: no Android/Chrome o navegador oferece um
 *   evento para mostrar o pedido de instalação (onInstallAvailable).
 *   No iPhone não existe esse evento; installHint() devolve a instrução.
 */

const CHECK_UPDATE_EVERY_MS = 60 * 60 * 1000;

let waitingWorker = null;
let installPrompt = null;

/**
 * @param {object} handlers
 * @param {() => void} handlers.onUpdateReady
 * @param {(available: boolean) => void} handlers.onInstallAvailable
 */
export async function startOfflineApp({ onUpdateReady, onInstallAvailable }) {
  window.addEventListener('beforeinstallprompt', (event) => {
    event.preventDefault(); // mostramos o nosso botão em vez da faixa do navegador
    installPrompt = event;
    onInstallAvailable(true);
  });
  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    onInstallAvailable(false);
  });

  if (!('serviceWorker' in navigator)) return;
  let registration;
  try {
    registration = await navigator.serviceWorker.register('/sw.js');
  } catch {
    return; // sem service worker o app funciona igual, só não abre offline
  }

  const offerUpdate = (worker) => {
    waitingWorker = worker;
    onUpdateReady();
  };
  // Só é "atualização" se já havia uma versão controlando a página.
  if (registration.waiting && navigator.serviceWorker.controller) offerUpdate(registration.waiting);
  registration.addEventListener('updatefound', () => {
    const worker = registration.installing;
    worker?.addEventListener('statechange', () => {
      if (worker.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(worker);
    });
  });

  // Quem deixa o app aberto por dias também recebe as versões novas.
  setInterval(() => registration.update().catch(() => {}), CHECK_UPDATE_EVERY_MS);
}

/** Troca para a versão nova e recarrega. `beforeReload` salva o que estiver pendente. */
export function applyUpdate(beforeReload = () => {}) {
  if (!waitingWorker) return;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    beforeReload();
    location.reload();
  });
  waitingWorker.postMessage('atualizar');
}

/** Mostra o pedido de instalação do navegador. @returns {Promise<boolean>} se instalou */
export async function promptInstall() {
  if (!installPrompt) return false;
  const prompt = installPrompt;
  installPrompt = null;
  await prompt.prompt();
  const { outcome } = await prompt.userChoice;
  return outcome === 'accepted';
}

/** Já está aberto como app instalado (sem a barra do navegador)? */
export const isInstalled = () =>
  window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;

/** Instrução para quem não tem o botão automático (iPhone e iPad no Safari). */
export function installHint() {
  if (isInstalled()) return null;
  const isApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(navigator.userAgent));
  return isApple ? 'No Safari, toque em Compartilhar e depois em "Adicionar à Tela de Início".' : null;
}

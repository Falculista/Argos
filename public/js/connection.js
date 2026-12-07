/**
 * Está com internet? Um ponto único para o app inteiro saber.
 *
 * Duas fontes: os avisos do navegador (online/offline) e o resultado real
 * dos pedidos ao servidor (api.js chama reportConnection). A segunda é mais
 * confiável: o celular pode dizer "online" num Wi-Fi sem internet.
 */

const listeners = new Set();
let online = navigator.onLine;

export const isOnline = () => online;

/** Atualiza o estado e avisa quem estiver ouvindo (só quando muda). */
export function reportConnection(value) {
  if (value === online) return;
  online = value;
  for (const listener of listeners) listener(online);
}

/** @param {(online: boolean) => void} listener  @returns {() => void} para parar de ouvir */
export function onConnectionChange(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

window.addEventListener('online', () => reportConnection(true));
window.addEventListener('offline', () => reportConnection(false));

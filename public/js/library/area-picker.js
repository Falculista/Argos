/**
 * Escolha de áreas e tópicos para uma busca (Materiais e busca de artigos).
 *
 * 1. A pessoa marca uma ou mais áreas (Física, Matemática...).
 * 2. Para cada área marcada aparecem os tópicos dela, em grupos; dá para marcar vários.
 * 3. describe() junta tudo (mais um texto livre, se houver) no pedido da busca.
 *
 *   const picker = createAreaPicker();
 *   form.append(picker.element);
 *   const request = picker.describe(textoLivre); // { topic, label } ou null se nada foi escolhido
 */
import { AREAS } from './areas.js';

/** O servidor aceita pedidos de até 600 caracteres. */
const MAX_TOPIC = 600;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

/** Botão que liga e desliga (aria-pressed diz se está marcado). */
function toggleChip(text, onToggle) {
  const chip = el('button', 'chip topic-chip', text);
  chip.type = 'button';
  chip.setAttribute('aria-pressed', 'false');
  chip.addEventListener('click', () => {
    const on = chip.getAttribute('aria-pressed') !== 'true';
    chip.setAttribute('aria-pressed', String(on));
    onToggle(on);
  });
  return chip;
}

export function createAreaPicker() {
  const chosenAreas = new Set(); // ids das áreas marcadas
  const chosenTopics = new Map(); // "área › tópico" → { area, topic }, na ordem em que foram marcados

  const element = el('div', 'area-picker');
  const areaRow = el('div', 'topic-chips area-chips');
  areaRow.setAttribute('aria-label', 'Áreas do conhecimento');
  const topicsBox = el('div', 'area-topics');
  element.append(el('span', 'field-label', 'Áreas do conhecimento (marque uma ou mais)'), areaRow, topicsBox);

  /** Um bloco de tópicos por área marcada, na ordem do catálogo. */
  const renderTopics = () => {
    topicsBox.replaceChildren();
    for (const area of AREAS.filter((a) => chosenAreas.has(a.id))) {
      const block = el('section', 'area-block');
      block.append(el('h4', 'area-name', area.name));
      for (const group of area.groups) {
        if (group.name) block.append(el('p', 'area-group', group.name));
        const chips = el('div', 'topic-chips');
        for (const topic of group.topics) {
          const key = `${area.name} › ${topic}`;
          const chip = toggleChip(topic, (on) => (on ? chosenTopics.set(key, { area: area.name, topic }) : chosenTopics.delete(key)));
          chip.setAttribute('aria-pressed', String(chosenTopics.has(key)));
          chips.append(chip);
        }
        block.append(chips);
      }
      topicsBox.append(block);
    }
  };

  for (const area of AREAS) {
    areaRow.append(
      toggleChip(area.name, (on) => {
        if (on) chosenAreas.add(area.id);
        else {
          chosenAreas.delete(area.id);
          // desmarcar a área desmarca os tópicos dela
          for (const [key, value] of chosenTopics) if (value.area === area.name) chosenTopics.delete(key);
        }
        renderTopics();
      }),
    );
  }

  return {
    element,

    /**
     * Junta o texto livre, as áreas e os tópicos no pedido da busca.
     * @param {string} [freeText]  o que a pessoa digitou
     * @returns {{ topic: string, label: string } | null}  topic vai para a busca; label é o nome curto (pasta em Arquivos)
     */
    describe(freeText = '') {
      const text = freeText.trim();
      const areas = AREAS.filter((a) => chosenAreas.has(a.id)).map((a) => a.name);
      const topics = [...chosenTopics.values()];
      if (!text && areas.length === 0) return null;

      const parts = [];
      if (text) parts.push(text);
      if (areas.length) parts.push(`Áreas: ${areas.join(', ')}`);
      if (topics.length) parts.push(`Tópicos: ${topics.map((t) => `${t.topic} (${t.area})`).join('; ')}`);
      const topic = parts.join('. ').slice(0, MAX_TOPIC);

      // Nome curto: o texto ou o primeiro tópico (ou área), e quantos itens a mais foram escolhidos.
      const items = [...(text ? [text] : []), ...(topics.length ? topics.map((t) => t.topic) : areas)];
      const [first] = items;
      const more = items.length - 1;
      const label = more > 0 ? `${first} e mais ${more}` : first;
      return { topic, label: label.slice(0, 80) };
    },
  };
}

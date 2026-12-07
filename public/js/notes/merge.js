/**
 * Junta duas versões do cofre que mudaram ao mesmo tempo
 * (por exemplo, o computador e o celular editando sem se ver).
 *
 * É uma "junção de três vias", a mesma ideia do Git:
 *   base   a última versão que os dois lados conheciam
 *   local  a versão deste aparelho
 *   remote a versão que está no servidor
 *
 * Regras, nota por nota:
 *   - Só um lado mudou: vale a mudança.
 *   - Um lado apagou e o outro não mexeu: a nota é apagada.
 *   - Um lado apagou e o outro editou: a edição vence (nada se perde).
 *   - Os dois editaram o texto: vale a edição mais recente, e a outra
 *     vira uma cópia "(conflito)" na mesma pasta, para a pessoa decidir.
 * Pastas vazias seguem a mesma lógica de "apagou de um lado só".
 */
import { randomId } from '../ids.js';

const SAME_FIELDS = ['title', 'folder', 'content'];
const sameNote = (a, b) => SAME_FIELDS.every((field) => a[field] === b[field]);

/**
 * @param {object|null} base
 * @param {object} local
 * @param {object} remote
 * @param {{ newId?: () => string }} [options]
 * @returns {{ snapshot: object, conflicts: number }}
 */
export function mergeSnapshots(base, local, remote, { newId = randomId } = {}) {
  const byId = (snapshot) => new Map((snapshot?.notes ?? []).map((note) => [note.id, note]));
  const baseNotes = byId(base);
  const localNotes = byId(local);
  const remoteNotes = byId(remote);
  const ids = new Set([...localNotes.keys(), ...remoteNotes.keys()]);

  const notes = [];
  let conflicts = 0;

  for (const id of ids) {
    const b = baseNotes.get(id);
    const l = localNotes.get(id);
    const r = remoteNotes.get(id);
    const changed = (note) => !b || !sameNote(note, b);

    if (l && r) {
      if (sameNote(l, r) || !changed(l)) notes.push(r);
      else if (!changed(r)) notes.push(l);
      else {
        // Os dois lados mudaram a mesma nota.
        const [winner, loser] = l.updatedAt >= r.updatedAt ? [l, r] : [r, l];
        notes.push(winner);
        if (winner.content !== loser.content) {
          conflicts++;
          notes.push({ ...loser, id: newId(), title: `${loser.title} (conflito)` });
        }
      }
    } else if (l) {
      // Não está no servidor: ou é nova aqui, ou foi apagada lá.
      if (!b || changed(l)) notes.push(l);
    } else if (r) {
      // Não está aqui: ou é nova lá, ou foi apagada aqui.
      if (!b || changed(r)) notes.push(r);
    }
  }

  return { snapshot: { version: remote?.version ?? local?.version ?? 1, notes, folders: mergeFolders(base, local, remote) }, conflicts };
}

function mergeFolders(base, local, remote) {
  const baseSet = new Set(base?.folders ?? []);
  const localSet = new Set(local?.folders ?? []);
  const remoteSet = new Set(remote?.folders ?? []);
  const result = [];
  for (const folder of new Set([...localSet, ...remoteSet])) {
    const deletedHere = baseSet.has(folder) && !localSet.has(folder);
    const deletedThere = baseSet.has(folder) && !remoteSet.has(folder);
    if (!deletedHere && !deletedThere) result.push(folder);
  }
  return result.sort();
}

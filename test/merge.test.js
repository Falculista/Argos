/** Testes da junção de versões do cofre (public/js/notes/merge.js). */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { mergeSnapshots } from '../public/js/notes/merge.js';

const note = (id, content, extra = {}) => ({ id, title: id.toUpperCase(), folder: '', content, createdAt: 1, updatedAt: 1, ...extra });
const snap = (notes, folders = []) => ({ version: 1, notes, folders });
let counter = 0;
const newId = () => `novo-${++counter}`;
const merge = (base, local, remote) => mergeSnapshots(base, local, remote, { newId });
const titles = (result) => result.snapshot.notes.map((n) => n.title).sort();

test('mudanças em notas diferentes se juntam', () => {
  const base = snap([note('a', '1'), note('b', '1')]);
  const local = snap([note('a', 'local'), note('b', '1')]);
  const remote = snap([note('a', '1'), note('b', 'remoto')]);
  const { snapshot, conflicts } = merge(base, local, remote);
  assert.equal(conflicts, 0);
  assert.equal(snapshot.notes.find((n) => n.id === 'a').content, 'local');
  assert.equal(snapshot.notes.find((n) => n.id === 'b').content, 'remoto');
});

test('notas novas dos dois lados ficam', () => {
  const base = snap([]);
  const result = merge(base, snap([note('a', '')]), snap([note('b', '')]));
  assert.deepEqual(titles(result), ['A', 'B']);
});

test('apagar de um lado sem edição do outro apaga', () => {
  const base = snap([note('a', '1'), note('b', '1')]);
  const result = merge(base, snap([note('b', '1')]), snap([note('a', '1'), note('b', '1')]));
  assert.deepEqual(titles(result), ['B']);
  const result2 = merge(base, snap([note('a', '1'), note('b', '1')]), snap([note('a', '1')]));
  assert.deepEqual(titles(result2), ['A']);
});

test('edição vence apagamento', () => {
  const base = snap([note('a', '1')]);
  assert.deepEqual(titles(merge(base, snap([]), snap([note('a', 'editada')]))), ['A']);
  assert.deepEqual(titles(merge(base, snap([note('a', 'editada')]), snap([]))), ['A']);
});

test('os dois editaram o texto: a mais recente vence e a outra vira cópia de conflito', () => {
  const base = snap([note('a', 'original')]);
  const local = snap([note('a', 'do computador', { updatedAt: 10 })]);
  const remote = snap([note('a', 'do celular', { updatedAt: 20 })]);
  const { snapshot, conflicts } = merge(base, local, remote);
  assert.equal(conflicts, 1);
  assert.equal(snapshot.notes.find((n) => n.id === 'a').content, 'do celular');
  const copy = snapshot.notes.find((n) => n.id !== 'a');
  assert.equal(copy.title, 'A (conflito)');
  assert.equal(copy.content, 'do computador');
});

test('mesma edição dos dois lados não gera conflito', () => {
  const base = snap([note('a', 'x')]);
  const { conflicts, snapshot } = merge(base, snap([note('a', 'y', { updatedAt: 5 })]), snap([note('a', 'y', { updatedAt: 9 })]));
  assert.equal(conflicts, 0);
  assert.equal(snapshot.notes.length, 1);
});

test('um lado renomeou e o outro editou: vence o mais recente, sem cópia quando o texto é igual', () => {
  const base = snap([note('a', 'x')]);
  const local = snap([note('a', 'x', { title: 'Novo nome', updatedAt: 5 })]);
  const remote = snap([note('a', 'x', { folder: 'Pasta', updatedAt: 9 })]);
  const { snapshot, conflicts } = merge(base, local, remote);
  assert.equal(conflicts, 0);
  assert.equal(snapshot.notes.length, 1);
  assert.equal(snapshot.notes[0].folder, 'Pasta');
});

test('sem base (primeira junção), nada é apagado', () => {
  const { snapshot } = merge(null, snap([note('a', '1')]), snap([note('b', '1')]));
  assert.equal(snapshot.notes.length, 2);
});

test('pastas: novas ficam, apagadas de um lado saem', () => {
  const base = snap([], ['Velha', 'Mantida']);
  const local = snap([], ['Mantida', 'Nova aqui']);
  const remote = snap([], ['Velha', 'Mantida', 'Nova lá']);
  assert.deepEqual(merge(base, local, remote).snapshot.folders, ['Mantida', 'Nova aqui', 'Nova lá']);
});

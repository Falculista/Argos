/**
 * Testes da lógica de notas (sem navegador). Rode com: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Vault, VaultError, normalizeFolder, notePath } from '../public/js/notes/vault.js';
import { extractTags, findCodeRanges, findWikilinks, fold, parseQuery } from '../public/js/notes/parse.js';

function makeVault(snapshot) {
  let id = 0;
  let clock = 1000;
  return new Vault(snapshot, { newId: () => `n${++id}`, now: () => ++clock });
}

// ───────────── parse.js ─────────────

test('acha links com seção e texto alternativo', () => {
  const links = findWikilinks('Veja [[Sono]] e [[Neuro/Memória#Consolidação|memória]].');
  assert.deepEqual(
    links.map(({ target, heading, alias }) => ({ target, heading, alias })),
    [
      { target: 'Sono', heading: '', alias: '' },
      { target: 'Neuro/Memória', heading: 'Consolidação', alias: 'memória' },
    ],
  );
});

test('ignora links dentro de código', () => {
  const text = 'fora [[A]]\n```\n[[B]]\n```\n`[[C]]` e [[D]]';
  assert.deepEqual(findWikilinks(text).map((l) => l.target), ['A', 'D']);
});

test('bloco de código sem fechamento vai até o fim', () => {
  const text = 'a [[A]]\n```\n[[B]]';
  assert.deepEqual(findWikilinks(text).map((l) => l.target), ['A']);
  assert.equal(findCodeRanges(text).length, 1);
});

test('crase solta não esconde links de outros parágrafos', () => {
  const text = 'uma crase ` solta\n\noutro parágrafo [[A]] e mais `';
  assert.deepEqual(findWikilinks(text).map((l) => l.target), ['A']);
});

test('link vazio ou com quebra de linha é ignorado', () => {
  assert.deepEqual(findWikilinks('[[ ]] [[a\nb]] [[|só texto]]'), []);
});

test('tags: aninhadas, acentos, sem títulos, números ou endereços', () => {
  const text = '# Título\n#estudo e #neuro/sono, #ação! #123 site.com/#ancora `#codigo` [[Nota#Seção]]';
  assert.deepEqual(extractTags(text), ['estudo', 'neuro/sono', 'ação']);
});

test('tags repetidas com maiúsculas contam uma vez', () => {
  assert.deepEqual(extractTags('#Estudo #estudo'), ['estudo']);
});

test('fold remove acentos sem mudar o comprimento', () => {
  const original = 'Memória ÇÃO İstanbul 😀';
  assert.equal(fold(original).length, original.length);
  assert.equal(fold('Memória ÇÃO'), 'memoria cao');
});

test('consulta com frase exata e tag', () => {
  assert.deepEqual(parseQuery('sono "ondas lentas" tag:#Neuro'), {
    terms: ['sono', 'ondas lentas'],
    tags: ['neuro'],
  });
});

// ───────────── notas e pastas ─────────────

test('cria notas com títulos únicos por pasta', () => {
  const vault = makeVault();
  assert.equal(vault.createNote().title, 'Sem título');
  assert.equal(vault.createNote().title, 'Sem título 2');
  assert.equal(vault.createNote({ folder: 'A' }).title, 'Sem título');
  assert.throws(() => vault.createNote({ title: 'sem TÍTULO' }), VaultError);
});

test('recusa nomes inválidos', () => {
  const vault = makeVault();
  const note = vault.createNote({ title: 'Ok' });
  for (const bad of ['', '   ', 'a/b', 'x#y', 'a[b]', 'p|q', '..', 'x'.repeat(121)]) {
    assert.throws(() => vault.renameNote(note.id, bad), VaultError, `aceitou "${bad}"`);
  }
  assert.equal(note.title, 'Ok');
  assert.throws(() => normalizeFolder('a/b:c'), VaultError);
  assert.equal(normalizeFolder(' A / B /'), 'A/B');
});

test('pastas-mãe aparecem mesmo sem ser criadas', () => {
  const vault = makeVault();
  vault.createNote({ folder: 'A/B/C', title: 'x' });
  assert.deepEqual(vault.listFolders(), ['A', 'A/B', 'A/B/C']);
});

test('pasta repetida (ignorando maiúsculas) é recusada e a grafia existente é reaproveitada', () => {
  const vault = makeVault();
  vault.createFolder('Neuro');
  assert.throws(() => vault.createFolder('neuro'), VaultError);
  assert.equal(vault.createNote({ folder: 'neuro', title: 'x' }).folder, 'Neuro');
});

test('renomear para o mesmo nome com outra caixa é permitido', () => {
  const vault = makeVault();
  const note = vault.createNote({ title: 'sono' });
  vault.renameNote(note.id, 'Sono');
  assert.equal(note.title, 'Sono');
});

test('mover recusa conflito de nome no destino', () => {
  const vault = makeVault();
  const a = vault.createNote({ title: 'X' });
  vault.createNote({ folder: 'P', title: 'x' });
  assert.throws(() => vault.moveNote(a.id, 'P'), VaultError);
  assert.equal(a.folder, '');
});

test('apagar pasta apaga subpastas e notas, e só elas', () => {
  const vault = makeVault();
  vault.createNote({ folder: 'A/B', title: '1' });
  vault.createNote({ folder: 'A', title: '2' });
  vault.createNote({ folder: 'AB', title: '3' }); // nome parecido, não é subpasta
  assert.equal(vault.deleteFolder('A'), 2);
  assert.deepEqual(vault.listNotes().map(notePath), ['AB/3']);
  assert.deepEqual(vault.listFolders(), ['AB']);
});

test('pasta não pode ir para dentro dela mesma', () => {
  const vault = makeVault();
  vault.createFolder('A/B');
  assert.throws(() => vault.moveFolder('A', 'A/B'), VaultError);
  assert.throws(() => vault.moveFolder('A', 'A'), VaultError);
});

test('mover pasta leva as notas e as subpastas vazias', () => {
  const vault = makeVault();
  vault.createFolder('A/Vazia');
  const n = vault.createNote({ folder: 'A', title: 'n' });
  vault.createFolder('Z');
  vault.moveFolder('A', 'Z');
  assert.equal(n.folder, 'Z/A');
  assert.deepEqual(vault.listFolders(), ['Z', 'Z/A', 'Z/A/Vazia']);
});

// ───────────── links ─────────────

test('resolve por título, por caminho, preferindo a mesma pasta e depois o caminho mais curto', () => {
  const vault = makeVault();
  const rootSono = vault.createNote({ title: 'Sono' });
  const neuroSono = vault.createNote({ folder: 'Neuro', title: 'Sono' });
  const fromNeuro = vault.createNote({ folder: 'Neuro', title: 'Origem' });
  assert.equal(vault.resolve('sono', fromNeuro).id, neuroSono.id);
  assert.equal(vault.resolve('Sono').id, rootSono.id); // sem contexto: caminho mais curto
  assert.equal(vault.resolve('Neuro/Sono').id, neuroSono.id);
  assert.equal(vault.resolve('/Sono.md').id, rootSono.id);
  assert.equal(vault.resolve('Inexistente'), null);
});

test('renomear atualiza links, mantendo seção e texto alternativo', () => {
  const vault = makeVault();
  const target = vault.createNote({ title: 'Sono' });
  const source = vault.createNote({ title: 'Diário', content: 'A [[Sono]], B [[sono#Fases|fases]], C `[[Sono]]`' });
  const changed = vault.renameNote(target.id, 'Sono REM');
  assert.equal(changed, 2);
  assert.equal(source.content, 'A [[Sono REM]], B [[Sono REM#Fases|fases]], C `[[Sono]]`');
});

test('renomear atualiza o link da nota para ela mesma', () => {
  const vault = makeVault();
  const note = vault.createNote({ title: 'A', content: 'eu: [[A]]' });
  vault.renameNote(note.id, 'B');
  assert.equal(note.content, 'eu: [[B]]');
});

test('mover nota atualiza links por caminho e mantém os por título', () => {
  const vault = makeVault();
  const target = vault.createNote({ folder: 'Velha', title: 'Alvo' });
  const source = vault.createNote({ title: 'Fonte', content: '[[Velha/Alvo]] e [[Alvo]]' });
  vault.moveNote(target.id, 'Nova');
  assert.equal(source.content, '[[Nova/Alvo]] e [[Alvo]]');
});

test('renomear pasta atualiza links por caminho de todas as notas dentro', () => {
  const vault = makeVault();
  vault.createNote({ folder: 'A/B', title: 'X' });
  const source = vault.createNote({ title: 'F', content: '[[A/B/X]]' });
  vault.renameFolder('A', 'C');
  assert.equal(source.content, '[[C/B/X]]');
  assert.deepEqual(vault.listFolders(), ['C', 'C/B']);
});

test('quando o título fica ambíguo, o link passa a usar o caminho', () => {
  const vault = makeVault();
  vault.createNote({ folder: 'P', title: 'Nota' });
  const target = vault.createNote({ folder: 'Q', title: 'Outra' });
  const source = vault.createNote({ folder: 'P', title: 'F', content: '[[Outra]]' });
  vault.renameNote(target.id, 'Nota');
  assert.equal(source.content, '[[Q/Nota]]');
  assert.equal(vault.resolve('Q/Nota', source).id, target.id);
});

test('backlinks e links de saída', () => {
  const vault = makeVault();
  const a = vault.createNote({ title: 'A', content: '[[B]] [[B]] [[Fantasma]]' });
  const b = vault.createNote({ title: 'B', content: 'volta para [[A]]' });
  const backs = vault.getBacklinks(b.id);
  assert.equal(backs.length, 1);
  assert.equal(backs[0].note.id, a.id);
  assert.equal(backs[0].count, 2);
  const out = vault.getOutgoingLinks(a.id);
  assert.deepEqual(out.map((l) => [l.target, l.note?.id ?? null]), [['B', b.id], ['Fantasma', null]]);
});

// ───────────── tags e busca ─────────────

test('contagem de tags e busca por tag com subtags', () => {
  const vault = makeVault();
  vault.createNote({ title: 'a', content: '#neuro/sono' });
  vault.createNote({ title: 'b', content: '#neuro #neuro' });
  vault.createNote({ title: 'c', content: '#outra' });
  assert.deepEqual(vault.getTagCounts(), [
    { tag: 'neuro', count: 1 },
    { tag: 'neuro/sono', count: 1 },
    { tag: 'outra', count: 1 },
  ]);
  assert.deepEqual(vault.search('tag:neuro').map((r) => r.note.title).sort(), ['a', 'b']);
});

test('busca ignora acentos, exige todos os termos e prioriza o título', () => {
  const vault = makeVault();
  vault.createNote({ title: 'Memória', content: 'consolidação durante o sono' });
  vault.createNote({ title: 'Outra', content: 'fala de memoria e sono' });
  vault.createNote({ title: 'Nada', content: 'sono apenas' });
  const results = vault.search('MEMORIA sono');
  assert.deepEqual(results.map((r) => r.note.title), ['Memória', 'Outra']);
  assert.equal(results[1].snippet.match, 'memoria');
  assert.deepEqual(vault.search('   '), []);
});

// ───────────── salvar e carregar ─────────────

test('snapshot vai e volta sem perder nada', () => {
  const vault = makeVault();
  vault.createFolder('Vazia');
  vault.createNote({ folder: 'A', title: 'x', content: 'oi' });
  const copy = makeVault(JSON.parse(JSON.stringify(vault.toSnapshot())));
  assert.deepEqual(copy.toSnapshot(), vault.toSnapshot());
});

test('carregar dados ruins não quebra: ids repetidos, nomes inválidos, títulos repetidos', () => {
  const vault = makeVault({
    folders: ['ok', 'ruim:nome', null],
    notes: [
      { id: 'a', title: 'X', folder: '', content: 'c' },
      { id: 'a', title: 'duplicado', folder: '' },
      { id: 'b', title: 'x', folder: '' },
      { id: 'c', title: 'a/b', folder: 'p:q', content: 5 },
      null,
      { title: 'sem id' },
    ],
  });
  assert.deepEqual(vault.listNotes().map((n) => n.title).sort(), ['Sem título', 'X', 'x 2']);
  assert.equal(vault.getNote('c').content, '');
  assert.deepEqual(vault.listFolders(), ['ok']);
});

test('avisa mudanças de estrutura e de conteúdo', () => {
  const vault = makeVault();
  const events = [];
  vault.onChange((e) => events.push(e.type));
  const note = vault.createNote();
  vault.updateContent(note.id, 'novo');
  vault.updateContent(note.id, 'novo'); // igual: não avisa
  vault.renameNote(note.id, 'Outro');
  assert.deepEqual(events, ['structure', 'content', 'structure']);
});

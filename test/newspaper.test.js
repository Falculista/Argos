/**
 * Jornal diário: leitura da resposta do modelo, imagem de capa, manchete e a edição das 6:00.
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { openDatabase } from '../server/db.js';
import { Newspaper, findImageUrl, generateEdition, parseSection, pickHeadline } from '../server/newspaper.js';
import { SECTIONS } from '../server/newspaper/sections.js';
import { NewspaperStore } from '../server/store/newspapers.js';

const news = (impacto, extra = {}) => ({ manchete: 'M', link: 'https://exemplo.org/a', impacto, ...extra });

test('parseSection: limpa os campos, recusa links sem https e limita o impacto', () => {
  const raw = `Aqui está: ${JSON.stringify({ noticias: [news(14, { link: 'http://x.org' }), news(3, { resumo: 'R' })] })}`;
  const [first, second] = parseSection(raw);
  assert.equal(first.link, '');
  assert.equal(first.impacto, 10);
  assert.equal(second.resumo, 'R');
  assert.equal(second.imagem, '');
  assert.throws(() => parseSection('sem json'), /formato/);
});

test('findImageUrl: lê og:image (em qualquer ordem de atributos) e resolve endereço relativo', () => {
  assert.equal(findImageUrl('<meta content="/img/a.jpg" property="og:image">', 'https://site.org/n/1'), 'https://site.org/img/a.jpg');
  assert.equal(findImageUrl('<meta name="twitter:image" content="https://cdn.org/b.png?w=1&amp;h=2">', 'https://site.org'), 'https://cdn.org/b.png?w=1&h=2');
  assert.equal(findImageUrl('<title>sem imagem</title>', 'https://site.org'), null);
});

test('pickHeadline: a notícia de maior impacto vira a manchete', () => {
  const sections = [
    { id: 'a', noticias: [news(5), news(8)] },
    { id: 'b', noticias: [news(8), news(9)] },
  ];
  assert.deepEqual(pickHeadline(sections), { secao: 'b', indice: 1 });
  assert.equal(pickHeadline([{ id: 'a', noticias: [] }]), null);
});

test('generateEdition: uma seção por área, imagens guardadas e seção com erro sai vazia', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'jornal-'));
  const originalError = console.error;
  console.error = () => {};
  try {
    const research = async ({ section }) => {
      if (section.id === 'quimica') throw new Error('busca falhou');
      return JSON.stringify({ noticias: [news(section.id === 'espaco' ? 9 : 4), news(2, { link: 'https://sem-foto.org' })] });
    };
    const fetchImage = async (link) => (link.includes('sem-foto') ? null : { bytes: Buffer.from('jpg'), ext: 'jpg' });
    const edition = await generateEdition({ day: '2026-12-02', numero: 1, model: 'm', imagesDir: dir, research, fetchImage });
    assert.equal(edition.secoes.length, SECTIONS.length);
    assert.deepEqual(edition.manchete, { secao: 'espaco', indice: 0 });
    assert.deepEqual(edition.secoes.find((s) => s.id === 'quimica').noticias, []);
    const fisica = edition.secoes.find((s) => s.id === 'fisica');
    assert.equal(fisica.noticias[0].imagem, '/api/jornal/imagens/2026-12-02/fisica-1.jpg');
    assert.equal(fisica.noticias[1].imagem, '');
    assert.equal(readFileSync(join(dir, '2026-12-02', 'fisica-1.jpg'), 'utf8'), 'jpg');
  } finally {
    console.error = originalError;
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Newspaper: só gera a partir das 6:00 de Brasília, uma vez por dia, e numera as edições', async () => {
  const newspapers = new NewspaperStore(openDatabase(':memory:'));
  let now = new Date('2026-12-02T08:30:00Z'); // 05:30 em Brasília
  let calls = 0;
  const generate = async ({ day, numero }) => {
    calls += 1;
    return { dia: day, numero, criadoEm: 1, manchete: null, secoes: [{ id: 'a', nome: 'A', noticias: [news(5)] }] };
  };
  const paper = new Newspaper({ newspapers, model: 'm', imagesDir: tmpdir(), generate, now: () => now });

  assert.equal(paper.startIfDue(), false);
  now = new Date('2026-12-02T09:01:00Z');
  assert.equal(paper.startIfDue(), true);
  assert.equal(paper.busy, true);
  await paper.running;
  assert.equal(paper.startIfDue(), false); // já saiu hoje
  now = new Date('2026-12-03T09:30:00Z');
  paper.startIfDue();
  await paper.running;

  assert.equal(calls, 2);
  assert.deepEqual(newspapers.list().map((e) => [e.dia, e.numero, e.noticias]), [['2026-12-03', 2, 1], ['2026-12-02', 1, 1]]);
});

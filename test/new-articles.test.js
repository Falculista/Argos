/**
 * /new da aba Artigos: lotes de artigos novos sob pedido, sem repetir o que já saiu.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { NewArticles, localNow } from '../server/new-articles.js';
import { openDatabase } from '../server/db.js';
import { ReportStore } from '../server/store/reports.js';

test('hora de Brasília: 08:59 UTC ainda é 05:59 lá', () => {
  assert.deepEqual(localNow(new Date('2026-12-01T08:59:00Z')), { day: '2026-12-01', hour: 5 });
  assert.deepEqual(localNow(new Date('2026-12-01T02:00:00Z')), { day: '2026-11-30', hour: 23 });
});

test('/new: cada pedido vira um lote novo do dia, sem repetir o que já saiu', async () => {
  const db = openDatabase(':memory:');
  const reports = new ReportStore(db);
  reports.save('2026-11-30', 'relatório de ontem', 1);
  reports.save('2026-12-01', 'relatório de hoje', 2);
  const seen = [];
  const temas = [];
  const generate = async ({ day, known, tema }) => {
    seen.push(known);
    temas.push(tema);
    return `lote de ${day} (${known.length} já enviados)`;
  };
  const jobs = new NewArticles({ reports, model: 'm', generate, now: () => new Date('2026-12-01T12:00:00Z') });

  const first = jobs.request('Áreas: Física. Tópicos: Cinemática (Física)');
  const second = jobs.request();
  assert.equal(first.status, 'pendente');
  await jobs.queue;

  assert.equal(jobs.status(first.id).status, 'pronto');
  assert.deepEqual(
    [jobs.status(first.id).report, jobs.status(second.id).report].map(({ id, tipo, dia, lote }) => ({ id, tipo, dia, lote })),
    [
      { id: '2026-12-01-n1', tipo: 'extra', dia: '2026-12-01', lote: 1 },
      { id: '2026-12-01-n2', tipo: 'extra', dia: '2026-12-01', lote: 2 },
    ],
  );
  // o segundo pedido já conhece o primeiro lote
  assert.deepEqual(seen[0], ['relatório de ontem', 'relatório de hoje']);
  assert.equal(seen[1].length, 3);
  assert.equal(jobs.status('nao-existe'), null);
  // sem áreas marcadas, o pedido vale para todas as áreas
  assert.deepEqual(temas, ['Áreas: Física. Tópicos: Cinemática (Física)', 'todas as áreas da ciência']);
});

test('/new: uma falha na busca vira status de erro, sem derrubar a fila', async () => {
  const db = openDatabase(':memory:');
  const reports = new ReportStore(db);
  let calls = 0;
  const generate = async () => {
    calls += 1;
    if (calls === 1) throw new Error('API fora do ar');
    return 'ok';
  };
  const jobs = new NewArticles({ reports, model: 'm', generate });
  const originalError = console.error;
  console.error = () => {};
  const failed = jobs.request();
  const ok = jobs.request();
  await jobs.queue;
  console.error = originalError;
  assert.equal(jobs.status(failed.id).status, 'erro');
  assert.equal(jobs.status(ok.id).status, 'pronto');
});

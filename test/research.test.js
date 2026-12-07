/**
 * Testes da limpeza dos resultados de busca (server/research.js).
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildResearch, parseResearch, validateResearchRequest } from '../server/research.js';

test('tira o JSON do meio do texto e mantém só campos conhecidos', () => {
  const raw = `Aqui está:\n{"itens":[{"titulo":"A","link":"http://inseguro.org","fonte":"X","etiquetas":["rct",3,""],"qualidade":{"nivel":"Alta","motivo":"bom"},"extra":"fora"}],"observacao":"ok"}\nFim.`;
  const { itens, observacao } = parseResearch(raw);
  assert.equal(observacao, 'ok');
  assert.deepEqual(itens[0], {
    titulo: 'A', link: '', fonte: 'X', data: '', resumo: '', etiquetas: ['rct'], qualidade: { nivel: 'alta', motivo: 'bom' },
  });
});

test('qualidade desconhecida vira null; resposta sem JSON dá erro claro', () => {
  assert.equal(parseResearch('{"itens":[{"titulo":"B","qualidade":{"nivel":"ótima"}}]}').itens[0].qualidade, null);
  assert.throws(() => parseResearch('não achei nada'), /formato esperado/);
});

test('pedido: tipo, tema e nível', () => {
  assert.equal(validateResearchRequest({ kind: 'artigos', topic: 'Sono' }), null);
  assert.match(validateResearchRequest({ kind: 'materiais', topic: 'Sono', level: 'médio' }), /Nível/);
  const { system, message } = buildResearch({ kind: 'livros', topic: 'Memória', level: 'introdutório' });
  assert.match(system, /FORMATO DA RESPOSTA/);
  assert.match(message, /Assunto: Memória\. Nível: introdutório\./);
});

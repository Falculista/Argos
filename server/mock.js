/**
 * Respostas simuladas, usadas quando não há chave de API.
 * Servem só para testar a interface sem gastar nada.
 * Emitem os mesmos eventos que claude.js.
 */

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export async function streamMockReply({ agent, messages, emit, signal }) {
  const lastQuestion = messages.at(-1)?.content ?? '';

  if (agent.tools.length > 0) {
    emit({ type: 'search', query: 'neuroscience behavior new studies last 24 hours' });
    await wait(400);
  }

  const reply = [
    '**Modo simulado.** Não há chave de API configurada, então esta resposta é falsa.',
    '',
    `Agente: *${agent.name}*. Você escreveu:`,
    '',
    `> ${lastQuestion.slice(0, 200)}`,
    '',
    'Para respostas reais, coloque sua chave em `ANTHROPIC_API_KEY` no arquivo `.env` e reinicie o servidor.',
  ].join('\n');

  // Envia em pedacinhos, como a API real faria.
  for (const piece of reply.match(/.{1,6}/gs)) {
    if (signal.aborted) return;
    emit({ type: 'text', text: piece });
    await wait(15);
  }
}

/** Busca simulada: o mesmo formato JSON que o modelo devolveria (veja prompts/pesquisa-formato.md). */
export async function mockResearch({ kind, topic }) {
  await wait(300);
  const label = { artigos: 'Artigo', livros: 'Livro', materiais: 'Curso' }[kind];
  return JSON.stringify({
    itens: [1, 2, 3].map((n) => ({
      titulo: `${label} de exemplo ${n} sobre ${topic}`,
      link: 'https://example.org/',
      fonte: 'Modo simulado · sem chave de API',
      data: '2026',
      resumo: 'Resultado falso, só para testar a interface. Configure ANTHROPIC_API_KEY para buscas reais.',
      etiquetas: ['exemplo', kind],
      qualidade: { nivel: ['alta', 'média', 'baixa'][n - 1], motivo: 'Exemplo.' },
    })),
    observacao: 'Modo simulado: estes resultados não são reais.',
  });
}

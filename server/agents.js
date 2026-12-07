/**
 * Definição dos agentes disponíveis no app.
 *
 * Cada agente é só configuração: um prompt de sistema (em server/prompts/),
 * as ferramentas que ele pode usar e o nível de esforço do modelo.
 * Para criar um agente novo, basta adicionar um item a AGENTS.
 */
import { readFileSync } from 'node:fs';

function loadPrompt(fileName) {
  const url = new URL(`./prompts/${fileName}`, import.meta.url);
  return readFileSync(url, 'utf8').trim();
}


export const AGENTS = [
  {
    id: 'orientador',
    name: 'Assistente de artigos',
    shortName: 'ARTIGOS',
    description: 'Orientador de estudo em qualquer área. Traga um artigo, um conceito ou um exercício e ele te faz pensar.',
    systemPrompt: loadPrompt('orientador.md'),
    // Lê os links que a pessoa colar (e o artigo original citado na página).
    tools: [{ type: 'web_fetch_20260209', name: 'web_fetch', max_uses: 5, max_content_tokens: 30000 }],
    effort: 'high',
    placeholder: 'cole o resumo de um artigo ou pergunte sobre um conceito',
    quickAction: null,
  },
  {
    // Não aparece no menu: é usado pela aba Materiais ("Resumo de livro").
    id: 'leitor-livros',
    name: 'Resumo de livros',
    shortName: 'LIVROS',
    description: 'Ideia central e resumo capítulo por capítulo de um livro.',
    systemPrompt: loadPrompt('resumo-livro.md'),
    tools: [],
    effort: 'medium',
    placeholder: 'título e autor do livro',
    quickAction: null,
    listed: false,
  },
];

export function findAgent(agentId) {
  return AGENTS.find((agent) => agent.id === agentId);
}

/** Versão do agente que pode ir para o navegador (sem o prompt de sistema). */
export function toPublicAgent(agent) {
  const { id, name, shortName, description, placeholder, quickAction, tools, listed = true } = agent;
  const usa = (nome) => tools.some((tool) => tool.name === nome);
  return { id, name, shortName, description, placeholder, quickAction, usesWebSearch: usa('web_search'), readsLinks: usa('web_fetch'), listed };
}

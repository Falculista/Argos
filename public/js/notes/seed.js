/**
 * Notas de boas-vindas, criadas só quando o cofre está vazio pela primeira vez.
 * Podem ser apagadas à vontade.
 */

const WELCOME = `Este é o seu cofre de notas no Argos. Tudo o que você escreve aqui é salvo sozinho na sua conta e aparece em todos os seus aparelhos, inclusive no celular. Sem internet, as notas continuam abrindo e as mudanças sobem quando a conexão voltar.

## O básico

- Escreva em **Markdown**: \`# título\`, \`**negrito**\`, \`*itálico*\`, listas com \`-\`.
- Ligue uma nota a outra com colchetes duplos: [[Como escrever notas]].
- Se a nota do link ainda não existe, clicar nele cria a nota.
- Marque assuntos com tags, como #argos ou #estudo/metodo.

## Onde fica cada coisa

- **Arquivos** (à esquerda): pastas e notas. Arraste para mover, ou use o menu ⋯.
- **Busca**: palavras, "frases exatas" e \`tag:nome\`.
- **Tags**: todas as tags do cofre, com a contagem.
- **Links** (à direita): quem aponta para esta nota e para onde ela aponta.
- No celular, ☰ abre os arquivos e ⧉ abre os links.

## Atalhos

- \`Ctrl+E\`: alterna entre editar e ler.
- \`Alt+N\`: nova nota.
- \`Ctrl+Shift+F\`: buscar.
`;

const WRITING = `Uma cola rápida de Markdown. Volte para [[Bem-vindo ao Argos]] quando quiser.

## Texto

**negrito**, *itálico*, ~~riscado~~ e \`código\`.

> Citações começam com >.

## Listas

1. Primeiro
2. Segundo
   - Um item dentro

- [ ] Tarefa a fazer
- [x] Tarefa feita

## Links

- Para outra nota: [[Bem-vindo ao Argos]]
- Com outro texto: [[Bem-vindo ao Argos|a página inicial]]
- Para a web: [Anthropic](https://www.anthropic.com)

## Tabela

| Conceito | Ideia em uma linha |
| --- | --- |
| Tamanho de efeito | Quanto a diferença importa, não só se existe |
| Intervalo de confiança | A faixa plausível para o valor verdadeiro |

#estudo/metodo
`;

export function seedVault(vault) {
  vault.createFolder('Comece aqui');
  const welcome = vault.createNote({ folder: 'Comece aqui', title: 'Bem-vindo ao Argos', content: WELCOME });
  vault.createNote({ folder: 'Comece aqui', title: 'Como escrever notas', content: WRITING });
  return welcome;
}

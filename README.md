# Argos

Hub mental de estudo com IA. O nome vem de Argos Panoptes, o gigante de cem olhos da mitologia grega que tudo via.

Interface web com cara de terminal para conversar com dois agentes de estudo
que usam a API do Claude, mais um cofre de notas no estilo do Obsidian.
Cada pessoa tem a sua conta (cadastro, login e perfil com foto), e as notas e
conversas ficam guardadas no servidor e sincronizam entre aparelhos. No celular,
o Argos pode ser instalado na tela inicial e funciona como app, inclusive sem internet.
A tela inicial (o "hub mental") leva a cada parte:

- **Jornal**: todo dia às 6:00 (Brasília) sai uma edição com as 10 principais notícias de ciência de cada área
  (neurociência, saúde, biologia, física, espaço, química, matemática e computação, clima), com as fotos das notícias.
  Tem capa com a manchete, uma página por área, edições anteriores, papel claro ou escuro e "Baixar PDF".
  No servidor: `server/newspaper.js` (monta a edição; as seções ficam em `server/newspaper/sections.js`) e a tela em
  `public/js/newspaper/`. No Argos dentro do Claude, a edição é montada pela tarefa agendada "Jornal do Argos".
- **Notas**: pastas, notas em Markdown, `[[links]]` entre notas, backlinks, `#tags` e busca.
- **Assistente de artigos**: orientador de estudo em qualquer área, com busca de artigos por área e tópico.
  O botão "Novos das últimas 24 h" (ou o comando `/new`) pede 10 artigos das últimas 24 h sobre as áreas marcadas
  (sem nada marcado, de todas as áreas), diferentes dos que já saíram hoje e ontem. No servidor, `NewArticles`
  (server/new-articles.js) roda a busca em segundo plano e o app confere `GET /api/reports/new/:id` até ficar pronto.
  No Argos dentro do Claude, o /new grava um pedido no banco e dispara a tarefa agendada "Argos: novos artigos".

## Como rodar

Precisa do [Node.js](https://nodejs.org) 22.13 ou mais novo (a versão LTS serve).

No Windows, basta dar dois cliques em `iniciar-argos.bat` (instala, cria o `.env` e abre o navegador).
Ou, no terminal:

```bash
npm install
cp .env.example .env      # depois coloque sua chave em ANTHROPIC_API_KEY
npm start
```

Abra http://localhost:3000 e crie uma conta (no seu computador o cadastro fica aberto).
Os dados ficam no arquivo `data/argos.db`.

Sem chave no `.env`, o app roda em **modo simulado**: a interface funciona,
mas as respostas são falsas. Serve para testar sem gastar.

A chave fica só no servidor; o navegador nunca a recebe.
Crie uma em https://console.anthropic.com.

Para colocar o Argos na internet, siga [docs/PUBLICAR.md](docs/PUBLICAR.md).
Para o app Android (Google Play ou APK) e o iPhone, siga [docs/LOJAS.md](docs/LOJAS.md).

## Onde está cada coisa

```
server/
  index.js        liga o servidor (abre o banco, monta o app, desliga com cuidado)
  app.js          monta o Express: proteções, rotas da API e arquivos da interface
  config.js       variáveis de ambiente (veja .env.example) e lista de modelos
  db.js           banco SQLite e as migrações do esquema
  security.js     cabeçalhos de segurança, proteção contra CSRF e limite de tentativas
  validation.js   regras dos dados que chegam (e-mail, senha, campos do perfil)
  http-error.js   erros com código HTTP e mensagem em português
  auth/
    passwords.js  hash de senha com scrypt
    tokens.js     sessões de login (só o hash do código fica no banco)
    middleware.js cookie de sessão; descobre quem está logado
  store/          acesso ao banco: users.js, vaults.js (notas), chats.js (conversas), files.js (Arquivos)
  routes/
    auth.js       /api/auth: cadastro, entrar, sair
    profile.js    /api/profile: perfil, foto, senha, e-mail, apagar conta
    data.js       /api/vault, /api/chats e /api/files: notas, conversas e Arquivos de cada pessoa
    assistant.js  /api/info, /api/chat e /api/research: os agentes de IA e as buscas
  agents.js       definição dos agentes (prompt, ferramentas, esforço)
  claude.js       chamada à API do Claude com streaming (e a busca com web_search)
  research.js     buscas de artigos, livros e materiais: prompts, pedido e limpeza do JSON
  mock.js         respostas simuladas (sem chave)
  prompts/        prompts de sistema de cada agente, em texto puro
  app-links.js    /.well-known/assetlinks.json: o site confirma que o app Android é dele
  pwa.js          monta o /sw.js com a lista e a versão dos arquivos da interface
  pwa/service-worker.js o service worker: guarda a interface no aparelho
public/
  index.html      estrutura da página
  manifest.webmanifest nome, ícones e cores do app instalável
  privacidade.html política de privacidade (exigida pela Google Play)
  img/            ícones (gerados do sinete; veja a pasta de ferramentas)
  css/style.css   visual (cores em variáveis no topo)
  js/layout.js    escolhe o layout (computador, tablet, celular); o CSS lê data-layout no <html>
  js/settings.js  aba Configurações (tema em rascunho e versão de celular)
  js/main.js      estado da interface, login, navegação entre telas e envio de mensagens
  js/library/     Arquivos (files.js, files-view.js), Materiais (materials-view.js) e buscas (research.js)
  js/api.js       comunicação com o servidor
  js/auth-view.js telas de entrar e de criar conta
  js/profile.js   tela de perfil
  js/avatar.js    foto de perfil (iniciais, recorte e compressão antes de enviar)
  js/forms.js     ajudantes de formulário (erros por campo)
  js/dialogs.js   janela de diálogo e menu de contexto
  js/transcript.js desenho da conversa no terminal
  js/sessions.js  conversas da conta
  js/connection.js está com internet? (um ponto único para o app)
  js/local-copy.js cópias da conta no aparelho, para abrir sem internet
  js/offline-app.js liga o service worker, avisa de versão nova e oferece instalar
  js/art.js       arte ASCII (banner com o nome)
  js/markdown.js  Markdown → HTML seguro (chat e notas; entende [[links]] e #tags)
  js/notes/
    parse.js      leitura do texto: [[links]], #tags, trechos de código, busca
    vault.js      o cofre: notas, pastas, links, backlinks, tags e busca (sem tela)
    storage.js    salva o cofre na conta e sincroniza com outros aparelhos
    merge.js      junta duas versões do cofre editadas ao mesmo tempo
    seed.js       notas de boas-vindas criadas no primeiro acesso
    notes-view.js a tela de notas: explorador, editor, pré-visualização e painéis
scripts/
  backup.js       npm run backup: cópia de segurança do banco
  reset-password.js npm run reset-password -- email: senha provisória
test/
  server.test.js  contas, sessões, perfil, segurança, notas, conversas, app instalável e app Android
  pwa.test.js     lista e versão do service worker
  merge.test.js   junção de versões do cofre
  notes.test.js   testes do cofre e da leitura do texto
android/          app Android (casca que abre o site em tela cheia); configure em gradle.properties
.github/workflows/android.yml gera o app Android (AAB e APK) no GitHub
docs/PUBLICAR.md  como colocar o Argos na internet
docs/LOJAS.md     como publicar o app (Google Play, APK direto, iPhone)
docs/loja/        ícone e imagem de destaque para a página na Google Play
```

As telas usam o endereço: `#entrar` e `#cadastro` para quem não entrou;
`#inicio` é o hub, `#notas` abre as notas, `#perfil` o perfil,
`#jornal` o jornal e `#orientador` o agente de artigos.

## Contas e segurança

- **Senhas** nunca são guardadas: só um hash lento (scrypt), com sal próprio para cada conta.
- **Login** por cookie `HttpOnly` (o JavaScript da página não consegue ler), `SameSite=Lax`
  e, no site publicado, só por HTTPS. No banco fica só o hash do código da sessão.
  A sessão dura 30 dias e se renova enquanto a pessoa usa o app.
- **Trocar a senha** desconecta os outros aparelhos. No perfil também dá para
  "sair de todos os aparelhos" e apagar a conta (que leva junto notas e conversas).
- **Pedidos de outros sites** que tentam mudar dados são recusados (proteção contra CSRF).
- **Limites**: tentativas de senha, cadastros e mensagens aos agentes têm limite por tempo.
- **Fotos**: o navegador recorta e reduz para 512×512 antes de enviar (some a localização
  escondida na foto); o servidor confere pelos bytes que é PNG, JPEG ou WebP e recusa o resto.
- **Cabeçalhos de segurança** (CSP e outros): a página só roda scripts do próprio site.
- **Cadastro aberto, por convite ou fechado**: variável `SIGNUP_MODE` (veja `.env.example`).
  No site publicado, use convite: cada conta pode gastar a sua chave da API.

As notas e conversas que estavam só no navegador (antes das contas) vão para a conta
automaticamente no primeiro acesso.

## Notas

O cofre segue a ideia do Obsidian:

- **Arquivos**: crie notas e pastas, renomeie, mova (arrastando ou pelo menu `⋯` / botão direito) e apague.
  No teclado: setas para andar, Enter para abrir, F2 para renomear, Delete para apagar.
- **Editor**: Markdown com três modos (Editar, Dividir, Ler). O título é o nome da nota.
- **Links**: escreva `[[` para ver sugestões. Também valem `[[Nota#Seção]]` e `[[Nota|texto mostrado]]`.
  Clicar num link para uma nota que não existe cria a nota. Ao renomear ou mover uma nota,
  todos os links para ela são atualizados.
- **Painel da direita**: quem aponta para a nota aberta (backlinks), para onde ela aponta e suas tags.
- **Busca**: palavras soltas, `"frase exata"` e `tag:nome` (sem diferença de acentos ou maiúsculas).
- **Tags**: `#assunto` ou `#assunto/subassunto`; a aba Tags lista todas com a contagem.
- **Atalhos**: `Ctrl+E` alterna Editar/Ler, `Alt+N` cria nota, `Ctrl+Shift+F` busca.

Tudo é salvo sozinho na conta. Se dois aparelhos editarem ao mesmo tempo, as mudanças
são juntadas (veja `public/js/notes/merge.js`); se os dois mudarem o texto da mesma nota,
a versão mais recente fica e a outra vira uma cópia "(conflito)", para nada se perder.
Se a internet cair, as notas ficam guardadas no aparelho e são enviadas quando ela voltar.

## Arquivos, Materiais e buscas

- **Arquivos** (`#arquivos`): pastas com artigos, livros, materiais e textos salvos. Crie pastas e textos,
  envie `.txt`/`.md`, renomeie, mova e apague. Artigos e textos têm "Estudar com o orientador".
- **Busca de artigos** (no agente de Artigos): escolha um tema (sono, memória, procrastinação...) ou digite um.
  O Argos busca os mais recentes e relevantes, avalia a qualidade (alta, média, baixa, e por quê),
  e cada resultado pode ser estudado na conversa ou salvo em Arquivos. "Estudar artigo salvo…" usa o que já está lá.
- **Materiais** (`#materiais`): resumo de livro (ideia central e capítulo por capítulo), livros por assunto
  com nível de profundidade, e PDFs e cursos gratuitos (MIT, Harvard, Yale...).

As buscas usam a busca na web da API (`POST /api/research`); os prompts ficam em `server/prompts/pesquisa-*.md`
e o formato da resposta em `pesquisa-formato.md`. O resumo de livros é o agente `leitor-livros`
(`prompts/resumo-livro.md`), que não aparece no menu.

## Configurações e versão de celular

A aba Configurações (`#configuracoes`, também no menu ☰ do celular) tem:
- **Versão de celular**: Automático (pela largura da tela), Celular ou Computador. Vale só para o aparelho.
  Celular escolhido num computador mostra o app numa coluna no centro.
- **Tema**: rascunho; só o tema Argos funciona por enquanto.

O CSS não usa mais `@media` de largura para o layout: `js/layout.js` marca o `<html>` com
`data-layout="desktop|tablet|phone"` (e `data-narrow`), e as regras de celular começam com
`html[data-layout='phone']`.

## Celular (app instalável)

O mesmo site vira app no celular, sem loja: é um PWA ("app da web").

- **Instalar**: no Android (Chrome), a tela inicial mostra o botão "Instalar o Argos"
  (ou menu ⋮ → Instalar app). No iPhone (Safari): Compartilhar → "Adicionar à Tela de Início".
  Abre em tela cheia, com o ícone do sinete. Só funciona no site publicado com HTTPS
  (ou em `localhost`).
- **Mesma conta, mesmos dados**: entra com o mesmo e-mail e senha; notas e conversas são
  as da conta, e as mudanças aparecem no computador em até 30 segundos (ou ao voltar para a aba).
- **Sem internet**: o service worker (`server/pwa/service-worker.js`) guarda a interface
  no aparelho, e `js/local-copy.js` guarda a conta, a última versão das notas e as conversas.
  O app abre, as notas podem ser lidas e editadas, e o aviso "offline" aparece no alto.
  Quando a conexão volta, as mudanças sobem e são juntadas às de outros aparelhos.
  Conversar com os agentes precisa de internet; as conversas antigas abrem para leitura.
- **Versão nova**: depois de publicar, o app mostra "↻ nova versão" em vez de recarregar sozinho
  (para não interromper uma nota). Em desenvolvimento isso aparece a cada arquivo editado.
- **Na tela pequena**: o menu abre pelo botão ☰ no alto, numa gaveta lateral que cobre quase a
  tela toda (fecha no ✕, tocando fora, com Esc ou ao escolher um destino), as conversas
  ficam numa gaveta (botão "conversas") e o teclado não abre sozinho.
- **Ao sair da conta**, as cópias do aparelho são apagadas (menos notas ainda não enviadas,
  que sobem na próxima entrada).

## Testes

```bash
npm test
```

Roda os testes de `test/` com o executor de testes do próprio Node (sem instalar nada a mais).
Os testes do servidor usam um banco temporário na memória e não tocam nos seus dados.

Para mudar o comportamento de um agente, edite o arquivo dele em `server/prompts/`
e reinicie o servidor. Para criar um agente novo, adicione um item em `server/agents.js`.

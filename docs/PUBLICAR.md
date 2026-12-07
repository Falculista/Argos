# Como publicar o Argos na internet

Este guia leva o Argos do seu computador para um endereço de verdade
(ex.: `https://argos.seudominio.com.br`), com HTTPS, contas e dados guardados.

## O que o Argos precisa de uma hospedagem

- **Node.js 22.13 ou mais novo** (ou Docker: o projeto já tem um `Dockerfile`).
- **Um disco permanente** (chamado "volume") para o arquivo do banco de dados.
  Sem isso, cada nova publicação apagaria todas as contas e notas.
- **Uma única cópia do app rodando.** O banco é um arquivo SQLite; duas cópias
  ao mesmo tempo não funcionam. Para o tamanho do Argos, uma cópia sobra.
- **HTTPS** (o cadeado). Todas as hospedagens abaixo dão isso de graça.

## Recomendação: Railway

É a opção mais simples para quem está começando: publica direto do GitHub,
tem volume com poucos cliques, HTTPS automático e domínio próprio.
O plano pago de entrada (Hobby) cobra pelo uso, e um app pequeno como o Argos
costuma ficar perto do valor mínimo mensal (confira o preço atual no site deles).
A conta da API do Claude é separada e cobrada pela Anthropic.

Alternativas boas: **Fly.io** (barata, mas configurada pela linha de comando)
e **Render** (simples, mas o disco permanente só existe nos planos pagos).
Os passos são parecidos em qualquer uma: Docker + volume em `/data` + variáveis.

## Passo a passo (Railway)

1. **Coloque o código no GitHub**, num repositório **privado**.
   O `.gitignore` já impede que o `.env` (com a sua chave) e a pasta `data/` subam.
2. Em railway.com, crie um projeto: **New Project → Deploy from GitHub repo** e
   escolha o repositório. O Railway encontra o `Dockerfile` sozinho.
3. **Volume:** no serviço, clique com o botão direito → **Attach Volume** e use
   o caminho de montagem **`/data`**.
4. **Variáveis** (aba *Variables*):

   | Variável | Valor |
   |---|---|
   | `NODE_ENV` | `production` |
   | `ANTHROPIC_API_KEY` | sua chave (console.anthropic.com) |
   | `SIGNUP_MODE` | `invite` |
   | `INVITE_CODES` | um ou mais códigos, separados por vírgula (ex.: `ARGOS-RAPHAEL-7Q2`) |

   `DATA_DIR=/data` já vem do Dockerfile. As outras variáveis do `.env.example`
   normalmente não precisam ser mexidas.
5. **Endereço:** em *Settings → Networking*, clique em **Generate Domain** para
   ganhar um endereço `.up.railway.app`, ou em **Custom Domain** para usar o seu
   (o Railway mostra o registro CNAME para colocar no site onde você comprou o domínio).
6. **Verificação de saúde** (opcional, recomendado): em *Settings → Healthcheck Path*,
   coloque `/api/health`.
7. Abra o endereço, crie a sua conta com um dos códigos de convite e pronto.

## Antes de divulgar o endereço

- **Defina um limite de gastos** na conta da Anthropic (console.anthropic.com →
  *Billing / Limits*). Cada mensagem aos agentes custa dinheiro na sua chave.
- **Cadastro:** deixe `SIGNUP_MODE=invite` e dê códigos só a quem você quiser.
  Para fechar de vez, use `closed` (quem já tem conta continua entrando).
- O servidor já limita tentativas de senha, cadastros por endereço de internet e
  mensagens por pessoa (40 a cada 10 minutos).

## Cópias de segurança

- No Railway, use os backups do volume, se o seu plano tiver.
- Além disso, de vez em quando, rode `npm run backup` (pelo terminal do serviço).
  Ele cria uma cópia completa em `/data/backups/`. Baixe e guarde fora do servidor.

## Alguém esqueceu a senha

Ainda não há envio de e-mail (fica para uma próxima etapa). Por enquanto, no
terminal do serviço:

```bash
npm run reset-password -- pessoa@exemplo.com
```

Isso gera uma senha provisória e desconecta a conta de todos os aparelhos.
Passe a senha para a pessoa por um canal seguro e peça que ela troque no Perfil.

## Atualizar o site

Cada `git push` no repositório publica a nova versão sozinho. O servidor termina
os pedidos em andamento antes de desligar, e os dados ficam no volume.
Quem está com o app instalado no celular vê "↻ nova versão" no alto da tela na
próxima vez que abrir o Argos com internet; um toque atualiza.

## Instalar no celular

Com o site publicado (precisa ser HTTPS), abra o endereço no celular e entre na conta:

- **Android (Chrome):** toque em "Instalar o Argos" na tela inicial do app, ou no
  menu ⋮ → *Instalar app*.
- **iPhone (Safari):** Compartilhar → *Adicionar à Tela de Início*.

O ícone do sinete aparece junto dos outros apps. O Argos abre em tela cheia, usa a
mesma conta do computador e continua abrindo sem internet (as notas sobem quando a
conexão voltar).

## App para baixar (Google Play)

Com o site no ar, o app Android sai da pasta `android/`. O passo a passo está em [LOJAS.md](LOJAS.md).

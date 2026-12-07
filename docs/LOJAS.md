# Argos para baixar: Google Play, APK e iPhone

O app Android do Argos (pasta `android/`) é uma "casca" leve: ao tocar no ícone,
ele abre o site do Argos em tela cheia, sem barra de endereço, usando o Chrome
do celular por baixo (tecnologia *Trusted Web Activity*, a mesma de apps grandes
na Play Store). Por isso:

- o visual, o login, a sincronização e o modo sem internet são **os mesmos do site**;
- **cada publicação do site já atualiza o app**. Só é preciso mandar versão nova
  para a loja quando algo da pasta `android/` mudar (ícone, nome, endereço);
- o app só funciona **depois que o site estiver publicado** (veja `PUBLICAR.md`).

## Resumo de custos

| Onde | Custo | Observação |
|---|---|---|
| APK direto (sem loja) | grátis | a pessoa baixa o arquivo e permite "instalar apps desconhecidos" |
| Google Play | US$ 25, uma vez só | conta de desenvolvedor; pede documento de identidade |
| App Store (iPhone) | US$ 99 por ano | precisa de um Mac; veja o fim deste guia |
| GitHub (gerar o app) | grátis | dentro da cota mensal de Actions |

Confira os valores atuais nos sites (podem mudar).

---

## 1. Configurar (uma vez)

Edite `android/gradle.properties`:

- `argos.host`: o endereço do site publicado, sem `https://` (ex.: `argos.seudominio.com.br`).
- `argos.appId`: o nome interno do app (ex.: `com.argoshub.app`). **Depois do primeiro
  envio à Google Play, não pode mais mudar.**

## 2. Criar a chave de assinatura (uma vez)

Todo app Android é assinado. A chave prova que as versões novas vêm de você.
Com Java instalado (o Android Studio já traz), no terminal:

```bash
keytool -genkeypair -keystore argos.jks -alias argos -keyalg RSA -keysize 2048 -validity 10000
```

Ele pede uma senha e alguns dados (pode responder só o nome).

**Guarde `argos.jks` e a senha fora do projeto** (ex.: num gerenciador de senhas
e num pendrive). Eles nunca vão para o GitHub (o `.gitignore` já barra).

Para ver a impressão digital (usada no passo 4):

```bash
keytool -list -v -keystore argos.jks -alias argos
```

Copie a linha `SHA256: AA:BB:...`.

## 3. Gerar o app no GitHub (sem instalar nada pesado)

Com o código num repositório privado do GitHub (passo 1 do `PUBLICAR.md`):

1. No repositório: **Settings → Secrets and variables → Actions → New repository secret**.
   Crie dois segredos:
   - `ARGOS_KEYSTORE_PASSWORD`: a senha da chave.
   - `ARGOS_KEYSTORE_BASE64`: a chave convertida em texto. No Windows (PowerShell),
     na pasta da chave, rode o comando abaixo e cole o resultado:
     ```powershell
     [Convert]::ToBase64String([IO.File]::ReadAllBytes("argos.jks")) | Set-Clipboard
     ```
2. Aba **Actions → App Android → Run workflow**.
3. Em poucos minutos, a execução mostra **argos-android** para baixar (cerca de 1 MB cada):
   - `argos.aab`: o arquivo que vai para a Google Play;
   - `argos.apk`: instala direto no celular.

(Alternativa: abrir a pasta `android/` no Android Studio e usar
*Build → Generate Signed App Bundle / APK*. Funciona, mas baixa vários GB.)

## 4. Ligar o site ao app

Sem isto, o app abre com uma barra de endereço no topo. Na hospedagem
(aba *Variables* do Railway), adicione:

| Variável | Valor |
|---|---|
| `ANDROID_APP_ID` | o mesmo `argos.appId` do passo 1 |
| `ANDROID_CERT_SHA256` | a impressão digital do passo 2 |

Ao publicar na Google Play, ela assina o app com uma chave própria. Pegue a impressão
dela em **Play Console → seu app → Testar e lançar → Configuração → Integridade do app**
(*Certificado da chave de assinatura do app*, SHA-256) e coloque as duas na variável,
separadas por vírgula.

Para conferir: abra `https://SEU-ENDERECO/.well-known/assetlinks.json`. Deve mostrar o app e as chaves.

## 5. Publicar na Google Play

1. Crie a conta em **play.google.com/console** (US$ 25). A verificação de identidade
   pode levar alguns dias.
2. **Criar app**: nome "Argos", idioma português (Brasil), app, gratuito.
3. **Conta pessoal nova:** a Google exige um *teste fechado* com pelo menos 12 pessoas
   por 14 dias antes de liberar para todo mundo. Convide amigos pelo e-mail deles
   (eles precisam aceitar e manter o app instalado). Confira a regra atual no Console.
4. Envie o `argos.aab` em **Testar e lançar** (comece pelo teste fechado).
5. Preencha a **página da loja** com o material de `docs/loja/`:
   - ícone: `icone-512.png`; imagem de destaque: `destaque-1024x500.png`;
   - capturas de tela: pelo menos 2, tiradas no celular (notas, tela inicial, assistente);
   - textos: veja abaixo.
6. Preencha **Conteúdo do app**:
   - *Política de privacidade*: `https://SEU-ENDERECO/privacidade.html`
     (já existe no app, com link no Perfil; revise o texto antes).
   - *Acesso ao app*: o Argos pede login. Crie uma conta de teste
     (com um código de convite) e informe e-mail e senha para a equipe de revisão.
   - *Segurança dos dados*: coleta e-mail, nome, fotos (opcional) e conteúdo do usuário
     (notas e mensagens); tudo para funcionamento do app; criptografado em trânsito;
     a pessoa pode pedir exclusão (Perfil → Apagar minha conta). Não há anúncios.
   - *Exclusão de conta*: link `https://SEU-ENDERECO/#perfil`.
   - Classificação etária, público-alvo (13+), anúncios: não.
7. Envie para revisão. A primeira costuma levar de alguns dias a uma semana.

### Textos da página na loja

**Descrição curta** (até 80 caracteres):

> Notas ligadas e agentes de IA para estudar ciência com método.

**Descrição completa:**

> O Argos é um hub mental de estudo, com cara de terminal.
>
> • Notas no estilo Obsidian: pastas, Markdown, [[links]] entre notas, backlinks, #tags e busca.
> • Assistente de artigos: um orientador de leitura científica que faz perguntas em vez de entregar respostas prontas.
> • Jornal diário de ciência: as principais notícias de cada área, com fotos e em PDF.
> • Sincroniza com a sua conta: o que você escreve no celular aparece no computador.
> • Funciona sem internet: as notas sobem quando a conexão voltar.
>
> O cadastro é feito por convite.

## 6. Distribuir sem loja (APK direto)

O `argos.apk` do passo 3 pode ser enviado por WhatsApp, Drive ou link. No celular,
a pessoa abre o arquivo e permite "instalar apps desconhecidos" quando o Android pedir.
Versões novas do site chegam sozinhas, como na loja.

## 7. iPhone

A App Store cobra US$ 99 por ano, exige um Mac com Xcode para gerar o app e costuma
recusar apps que são apenas um site dentro de uma casca (diretriz 4.2 da Apple).
Por isso, por enquanto, no iPhone o Argos é instalado pelo próprio Safari:
**Compartilhar → Adicionar à Tela de Início**. Abre em tela cheia, com ícone,
mesma conta e modo sem internet. Se um dia valer a pena entrar na App Store,
o caminho é empacotar com Capacitor e acrescentar algo próprio do iPhone (ex.: avisos).

## Mandar uma versão nova do app para a loja

Só quando algo em `android/` mudar: some 1 em `argos.versionCode` (e ajuste
`argos.versionName`), rode o passo 3 de novo e envie o novo `argos.aab`.

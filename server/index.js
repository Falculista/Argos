/**
 * Ponto de partida do servidor do Argos.
 *
 * Abre o banco de dados, monta o app (app.js) e começa a atender.
 * A chave da API e os dados das contas ficam só aqui no servidor.
 */
import { config } from './config.js';
import { openDatabase } from './db.js';
import { createApp } from './app.js';
import { startDailyNewspaper } from './newspaper.js';

const db = openDatabase(config.dataDir);
const { app, sessions, newspaper } = createApp({ config, db });

// Limpa sessões vencidas de hora em hora.
sessions.purgeExpired();
setInterval(() => sessions.purgeExpired(), 60 * 60 * 1000).unref();

// Jornal diário às 6:00 (só com chave de API: no modo simulado a edição só sai quando pedida na tela).
if (!config.mockMode) startDailyNewspaper(newspaper);

const server = app.listen(config.port, () => {
  const mode = config.mockMode ? 'SIMULADO (sem chave de API)' : `API do Claude, modelo ${config.defaultModel}`;
  console.log(`Argos rodando em http://localhost:${config.port}`);
  console.log(`Modo: ${mode}`);
  console.log(`Dados: ${config.dataDir}`);
  console.log(`Cadastro: ${{ open: 'aberto', invite: 'só com convite', closed: 'fechado' }[config.signupMode]}`);
});

// Ao desligar (ex.: nova publicação), termina os pedidos em andamento e fecha o banco direito.
function shutdown() {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 10000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

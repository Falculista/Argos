/**
 * Banco de dados: um arquivo SQLite, usando o módulo que já vem no Node (node:sqlite).
 *
 * Sem servidor de banco para instalar: o arquivo fica em DATA_DIR/argos.db.
 * O esquema evolui por "migrações": cada item de MIGRATIONS roda uma única vez,
 * em ordem, e o número da última aplicada fica guardado no próprio arquivo
 * (PRAGMA user_version). Para mudar o esquema, acrescente um item no fim;
 * nunca edite um que já foi publicado.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS = [
  // 1: contas, sessões de login, cofre de notas e conversas.
  `
  CREATE TABLE users (
    id              TEXT PRIMARY KEY,
    email           TEXT NOT NULL UNIQUE,
    password_hash   TEXT NOT NULL,
    name            TEXT NOT NULL,
    headline        TEXT NOT NULL DEFAULT '',
    institution     TEXT NOT NULL DEFAULT '',
    field           TEXT NOT NULL DEFAULT '',
    location        TEXT NOT NULL DEFAULT '',
    bio             TEXT NOT NULL DEFAULT '',
    website         TEXT NOT NULL DEFAULT '',
    lattes          TEXT NOT NULL DEFAULT '',
    orcid           TEXT NOT NULL DEFAULT '',
    avatar          BLOB,
    avatar_type     TEXT,
    avatar_version  INTEGER NOT NULL DEFAULT 0,
    preferences     TEXT NOT NULL DEFAULT '{}',
    created_at      INTEGER NOT NULL,
    updated_at      INTEGER NOT NULL
  );

  CREATE TABLE sessions (
    token_hash    TEXT PRIMARY KEY,
    user_id       TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    created_at    INTEGER NOT NULL,
    expires_at    INTEGER NOT NULL,
    last_seen_at  INTEGER NOT NULL,
    user_agent    TEXT NOT NULL DEFAULT ''
  );
  CREATE INDEX sessions_user ON sessions(user_id);

  CREATE TABLE vaults (
    user_id     TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
    revision    INTEGER NOT NULL,
    data        TEXT NOT NULL,
    updated_at  INTEGER NOT NULL
  );

  CREATE TABLE chats (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id          TEXT NOT NULL,
    agent_id    TEXT NOT NULL,
    title       TEXT NOT NULL,
    messages    TEXT NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  CREATE INDEX chats_recent ON chats(user_id, updated_at DESC);
  `,
  // 2: aba Arquivos (pastas, artigos, livros e materiais salvos).
  `
  CREATE TABLE files (
    user_id     TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    id          TEXT NOT NULL,
    parent_id   TEXT,
    kind        TEXT NOT NULL,
    name        TEXT NOT NULL,
    data        TEXT NOT NULL,
    created_at  INTEGER NOT NULL,
    updated_at  INTEGER NOT NULL,
    PRIMARY KEY (user_id, id)
  );
  `,
  // 3: relatórios diários de artigos (iguais para todas as contas).
  `
  CREATE TABLE reports (
    id          TEXT PRIMARY KEY,
    text        TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );
  `,
  // 4: edições do jornal diário (iguais para todas as contas; o conteúdo é um JSON).
  `
  CREATE TABLE newspapers (
    day         TEXT PRIMARY KEY,
    data        TEXT NOT NULL,
    created_at  INTEGER NOT NULL
  );
  `,
];

/**
 * Abre (ou cria) o banco e aplica as migrações pendentes.
 * @param {string} location  pasta dos dados, ou ':memory:' para um banco temporário (testes)
 */
export function openDatabase(location) {
  let file = location;
  if (location !== ':memory:') {
    mkdirSync(location, { recursive: true });
    file = join(location, 'argos.db');
  }
  const db = new DatabaseSync(file);
  db.exec('PRAGMA foreign_keys = ON;');
  if (file !== ':memory:') db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db);
  return db;
}

function migrate(db) {
  const { user_version: current } = db.prepare('PRAGMA user_version').get();
  for (let version = current; version < MIGRATIONS.length; version++) {
    transaction(db, () => {
      db.exec(MIGRATIONS[version]);
      db.exec(`PRAGMA user_version = ${version + 1}`);
    });
  }
}

/** Roda `work` de forma atômica: ou tudo é gravado, ou nada. */
export function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

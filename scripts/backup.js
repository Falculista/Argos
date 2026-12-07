/**
 * Cópia de segurança do banco de dados.
 *
 *   npm run backup
 *
 * Gera DATA_DIR/backups/argos-AAAA-MM-DD-HHMM.db, uma cópia completa e
 * consistente (feita pelo próprio SQLite, mesmo com o app rodando).
 * Guarde essas cópias fora do servidor de vez em quando.
 */
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { config } from '../server/config.js';
import { openDatabase } from '../server/db.js';

const folder = join(config.dataDir, 'backups');
mkdirSync(folder, { recursive: true });
const stamp = new Date().toISOString().slice(0, 16).replace('T', '-').replace(':', '');
const file = join(folder, `argos-${stamp}.db`);

const db = openDatabase(config.dataDir);
db.prepare('VACUUM INTO ?').run(file);
db.close();
console.log(`Cópia criada: ${file}`);

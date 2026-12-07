/**
 * Troca a senha de uma conta (para quem esqueceu a senha).
 *
 *   npm run reset-password -- pessoa@exemplo.com
 *
 * Gera uma senha provisória, mostra na tela e desconecta a conta de todos
 * os aparelhos. Passe a senha provisória para a pessoa por um canal seguro
 * e peça que ela troque no Perfil assim que entrar.
 *
 * (Quando o Argos tiver envio de e-mail, isso vira um link "esqueci a senha".)
 */
import { randomBytes } from 'node:crypto';
import { hashPassword } from '../server/auth/passwords.js';
import { SessionStore } from '../server/auth/tokens.js';
import { config } from '../server/config.js';
import { openDatabase } from '../server/db.js';
import { UserStore } from '../server/store/users.js';
import { cleanEmail } from '../server/validation.js';

const email = cleanEmail(process.argv[2]);
const db = openDatabase(config.dataDir);
const users = new UserStore(db);
const account = users.findCredentialsByEmail(email);
if (!account) {
  console.error(`Nenhuma conta com o e-mail ${email}.`);
  process.exit(1);
}
const temporary = randomBytes(9).toString('base64url');
users.updatePassword(account.id, await hashPassword(temporary));
new SessionStore(db).deleteAllFor(account.id);
db.close();
console.log(`Senha provisória de ${email}: ${temporary}`);

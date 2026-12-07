/**
 * Cadastro, entrada e saída.
 *
 *   GET  /api/auth/options     se o cadastro está aberto, por convite ou fechado
 *   POST /api/auth/register    { name, email, password, inviteCode? }
 *   POST /api/auth/login       { email, password }
 *   POST /api/auth/logout      sai deste aparelho
 *   POST /api/auth/logout-all  sai de todos os aparelhos
 *   GET  /api/auth/me          a conta de quem está logado ({ user: null } se ninguém)
 */
import express from 'express';
import { burnPasswordCheck, hashPassword, verifyPassword } from '../auth/passwords.js';
import { requireUser } from '../auth/middleware.js';
import { HttpError } from '../http-error.js';
import { RateLimiter } from '../security.js';
import { toPublicUser } from '../store/users.js';
import { cleanEmail, cleanName, cleanNewPassword, passwordInput } from '../validation.js';

const MINUTE = 60 * 1000;

export function authRouter({ config, users, sessions, cookie }) {
  const router = express.Router();
  const json = express.json({ limit: '16kb' });

  const limits = {
    register: new RateLimiter({ limit: 10, windowMs: 60 * MINUTE }),
    loginByIp: new RateLimiter({ limit: 30, windowMs: 15 * MINUTE }),
    loginByEmail: new RateLimiter({ limit: 8, windowMs: 15 * MINUTE }),
  };

  const startSession = (req, res, userId) => {
    // Se havia uma sessão anterior neste navegador (outra conta, por exemplo), ela é encerrada.
    sessions.delete(cookie.read(req));
    const { token } = sessions.create(userId, req.get('user-agent'));
    cookie.set(res, token);
  };

  router.get('/options', (_req, res) => {
    res.json({ signupMode: config.signupMode });
  });

  router.post('/register', json, async (req, res) => {
    const { name, email, password, inviteCode } = req.body ?? {};
    if (config.signupMode === 'closed') throw new HttpError(403, 'O cadastro de novas contas está fechado.');
    limits.register.hit(req.ip);

    const cleanedName = cleanName(name);
    const cleanedEmail = cleanEmail(email);
    if (config.signupMode === 'invite') {
      const code = typeof inviteCode === 'string' ? inviteCode.trim() : '';
      if (!config.inviteCodes.includes(code)) throw new HttpError(403, 'Código de convite inválido.', { field: 'inviteCode' });
    }
    const cleanedPassword = cleanNewPassword(password, { email: cleanedEmail });
    if (users.emailTaken(cleanedEmail)) throw new HttpError(409, 'Já existe uma conta com esse e-mail.', { field: 'email' });

    const passwordHash = await hashPassword(cleanedPassword);
    let user;
    try {
      user = users.create({ email: cleanedEmail, name: cleanedName, passwordHash });
    } catch (error) {
      // Duas pessoas cadastrando o mesmo e-mail ao mesmo tempo.
      if (String(error.message).includes('UNIQUE')) throw new HttpError(409, 'Já existe uma conta com esse e-mail.', { field: 'email' });
      throw error;
    }
    startSession(req, res, user.id);
    res.status(201).json({ user: toPublicUser(user) });
  });

  router.post('/login', json, async (req, res) => {
    const { email, password } = req.body ?? {};
    limits.loginByIp.hit(req.ip);
    const cleanedEmail = cleanEmail(email);
    const typedPassword = passwordInput(password);
    limits.loginByEmail.hit(cleanedEmail);

    const account = users.findCredentialsByEmail(cleanedEmail);
    const ok = account ? await verifyPassword(typedPassword, account.password_hash) : await burnPasswordCheck(typedPassword);
    // Mesma mensagem para e-mail inexistente e senha errada: não revela quem tem conta.
    if (!ok) throw new HttpError(401, 'E-mail ou senha incorretos.');

    limits.loginByEmail.reset(cleanedEmail);
    startSession(req, res, account.id);
    res.json({ user: toPublicUser(users.findById(account.id)) });
  });

  router.post('/logout', (req, res) => {
    sessions.delete(cookie.read(req));
    cookie.clear(res);
    res.status(204).end();
  });

  router.post('/logout-all', requireUser, (req, res) => {
    sessions.deleteAllFor(req.user.id);
    cookie.clear(res);
    res.status(204).end();
  });

  // Responde 200 mesmo sem login ({ user: null }): "ninguém entrou" não é um erro.
  router.get('/me', (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ user: req.user ? toPublicUser(req.user) : null });
  });

  return router;
}

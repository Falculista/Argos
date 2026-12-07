/**
 * Perfil de quem está logado.
 *
 *   GET    /api/profile           dados do perfil (+ quantos aparelhos conectados)
 *   PATCH  /api/profile           { name?, headline?, institution?, field?, location?, bio?, website?, lattes?, orcid? }
 *   GET    /api/profile/avatar    a foto
 *   PUT    /api/profile/avatar    envia a foto (corpo = a imagem PNG, JPEG ou WebP)
 *   DELETE /api/profile/avatar    remove a foto
 *   POST   /api/profile/password  { currentPassword, newPassword }
 *   POST   /api/profile/email     { password, email }
 *   DELETE /api/profile           { password } apaga a conta e tudo dela
 */
import express from 'express';
import { hashPassword, verifyPassword } from '../auth/passwords.js';
import { requireUser } from '../auth/middleware.js';
import { HttpError, badRequest } from '../http-error.js';
import { RateLimiter } from '../security.js';
import { toPublicUser } from '../store/users.js';
import { cleanEmail, cleanNewPassword, cleanProfile, passwordInput } from '../validation.js';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * Descobre o tipo da imagem pelos primeiros bytes do arquivo (a "assinatura"),
 * sem confiar no que o navegador declarou. SVG não é aceito: pode conter scripts.
 */
export function detectImageType(buffer) {
  if (buffer.length < 12) return null;
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.toString('ascii', 0, 4) === 'RIFF' && buffer.toString('ascii', 8, 12) === 'WEBP') return 'image/webp';
  return null;
}

export function profileRouter({ users, sessions, cookie }) {
  const router = express.Router();
  const json = express.json({ limit: '16kb' });
  const passwordLimit = new RateLimiter({ limit: 10, windowMs: 15 * 60 * 1000 });
  const avatarLimit = new RateLimiter({ limit: 30, windowMs: 60 * 60 * 1000 });

  router.use(requireUser);

  const respond = (req, res) => {
    res.json({ user: toPublicUser(users.findById(req.user.id)), activeSessions: sessions.countFor(req.user.id) });
  };

  /** Confere a senha atual antes de ações sensíveis. */
  const confirmPassword = async (req, password, field = 'password') => {
    passwordLimit.hit(req.user.id);
    const typed = passwordInput(password, field);
    if (!(await verifyPassword(typed, users.passwordHashOf(req.user.id)))) {
      throw new HttpError(403, 'Senha atual incorreta.', { field });
    }
  };

  router.get('/', respond);

  router.patch('/', json, (req, res) => {
    users.updateProfile(req.user.id, cleanProfile(req.body));
    respond(req, res);
  });

  router.get('/avatar', (req, res) => {
    const avatar = users.getAvatar(req.user.id);
    if (!avatar) throw new HttpError(404, 'Sem foto.');
    // O endereço muda a cada foto nova (?v=), então pode ficar em cache.
    res.setHeader('Cache-Control', 'private, max-age=31536000, immutable');
    res.type(avatar.type).send(avatar.data);
  });

  router.put('/avatar', express.raw({ type: IMAGE_TYPES, limit: MAX_AVATAR_BYTES }), (req, res) => {
    avatarLimit.hit(req.user.id);
    if (!req.is(IMAGE_TYPES)) throw new HttpError(415, 'Formato de imagem não aceito. Use PNG, JPEG ou WebP.');
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) throw badRequest('Envie uma imagem PNG, JPEG ou WebP.');
    const type = detectImageType(req.body);
    if (!type) throw badRequest('Formato de imagem não aceito. Use PNG, JPEG ou WebP.');
    users.setAvatar(req.user.id, { data: req.body, type });
    respond(req, res);
  });

  router.delete('/avatar', (req, res) => {
    users.removeAvatar(req.user.id);
    respond(req, res);
  });

  router.post('/password', json, async (req, res) => {
    const { currentPassword, newPassword } = req.body ?? {};
    await confirmPassword(req, currentPassword, 'currentPassword');
    const password = cleanNewPassword(newPassword, { email: req.user.email, field: 'newPassword' });
    users.updatePassword(req.user.id, await hashPassword(password));
    // Quem tiver a senha antiga perde o acesso: as outras sessões são encerradas.
    sessions.deleteAllFor(req.user.id, { except: req.sessionToken });
    respond(req, res);
  });

  router.post('/email', json, async (req, res) => {
    const { password, email } = req.body ?? {};
    await confirmPassword(req, password);
    const cleaned = cleanEmail(email);
    if (users.emailTaken(cleaned, { exceptId: req.user.id })) {
      throw new HttpError(409, 'Já existe uma conta com esse e-mail.', { field: 'email' });
    }
    users.updateEmail(req.user.id, cleaned);
    respond(req, res);
  });

  router.delete('/', json, async (req, res) => {
    await confirmPassword(req, req.body?.password);
    users.delete(req.user.id);
    cookie.clear(res);
    res.status(204).end();
  });

  return router;
}

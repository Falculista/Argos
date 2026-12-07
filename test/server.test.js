/**
 * Testes do servidor: contas, sessões, perfil, segurança, notas e conversas.
 * Cada grupo sobe um app com banco temporário (em memória) numa porta livre.
 */
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, test } from 'node:test';
import { normalizeFingerprint } from '../server/app-links.js';
import { createApp } from '../server/app.js';
import { openDatabase } from '../server/db.js';

const baseConfig = {
  dataDir: mkdtempSync(join(tmpdir(), 'argos-teste-')), // imagens do jornal
  isProduction: false,
  mockMode: true,
  defaultModel: 'claude-opus-5-5',
  signupMode: 'open',
  inviteCodes: [],
  secureCookies: false,
  trustProxy: 0,
  allowedOrigins: [],
  android: { appId: '', fingerprints: [] },
};

/** Sobe um servidor de teste e devolve funções para falar com ele. */
async function startServer(overrides = {}) {
  const db = openDatabase(':memory:');
  const { app } = createApp({ config: { ...baseConfig, ...overrides }, db });
  const server = await new Promise((resolve) => {
    const s = app.listen(0, () => resolve(s));
  });
  const origin = `http://127.0.0.1:${server.address().port}`;
  return {
    origin,
    db,
    close: () => new Promise((resolve) => server.close(resolve)),
    /** Um "navegador": guarda o cookie entre pedidos. */
    client() {
      let cookie = '';
      const call = async (method, path, { body, headers = {}, raw } = {}) => {
        const init = { method, headers: { Origin: origin, ...headers } };
        if (cookie) init.headers.Cookie = cookie;
        if (raw !== undefined) init.body = raw;
        else if (body !== undefined) {
          init.headers['Content-Type'] = 'application/json';
          init.body = JSON.stringify(body);
        }
        const response = await fetch(origin + path, init);
        const setCookie = response.headers.get('set-cookie');
        if (setCookie) {
          const [pair] = setCookie.split(';');
          cookie = /=$/.test(pair) ? '' : pair;
        }
        const type = response.headers.get('content-type') ?? '';
        const data = type.startsWith('application/json') ? await response.json() : await response.arrayBuffer();
        return { status: response.status, data, headers: response.headers };
      };
      return {
        get: (path, opts) => call('GET', path, opts),
        post: (path, body, opts) => call('POST', path, { body, ...opts }),
        put: (path, body, opts) => call('PUT', path, { body, ...opts }),
        patch: (path, body, opts) => call('PATCH', path, { body, ...opts }),
        del: (path, body, opts) => call('DELETE', path, { body, ...opts }),
        get cookie() {
          return cookie;
        },
        set cookie(value) {
          cookie = value;
        },
      };
    },
  };
}

const PASSWORD = 'senha-boa-123';
const register = (client, extra = {}) =>
  client.post('/api/auth/register', { name: 'Raphael', email: 'raphael@exemplo.com', password: PASSWORD, ...extra });

describe('contas e sessões', () => {
  let server;
  before(async () => (server = await startServer()));
  after(() => server.close());

  test('cadastro cria a conta, entra e não devolve dados secretos', async () => {
    const browser = server.client();
    const { status, data, headers } = await register(browser);
    assert.equal(status, 201);
    assert.equal(data.user.name, 'Raphael');
    assert.equal(data.user.email, 'raphael@exemplo.com');
    assert.equal(data.user.password_hash, undefined);
    assert.equal(data.user.avatar, undefined);
    const setCookie = headers.get('set-cookie');
    assert.match(setCookie, /HttpOnly/);
    assert.match(setCookie, /SameSite=Lax/);
    const me = await browser.get('/api/auth/me');
    assert.equal(me.data.user.email, 'raphael@exemplo.com');
  });

  test('a senha é guardada só como hash scrypt', () => {
    const row = server.db.prepare('SELECT password_hash FROM users WHERE email = ?').get('raphael@exemplo.com');
    assert.match(row.password_hash, /^scrypt\$32768\$8\$1\$/);
    assert.ok(!row.password_hash.includes(PASSWORD));
  });

  test('o banco guarda só o hash do código de sessão', async () => {
    const browser = server.client();
    await browser.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    const token = browser.cookie.split('=')[1];
    const rows = server.db.prepare('SELECT token_hash FROM sessions').all();
    assert.ok(rows.length >= 1);
    assert.ok(rows.every((r) => r.token_hash !== token && r.token_hash.length === 64));
  });

  test('e-mail repetido (maiúsculas e espaços não importam) é recusado', async () => {
    const { status, data } = await register(server.client(), { email: '  RAPHAEL@Exemplo.com ' });
    assert.equal(status, 409);
    assert.equal(data.field, 'email');
  });

  test('cadastro valida nome, e-mail e senha', async () => {
    const browser = server.client();
    const cases = [
      [{ name: '   ' }, 'name'],
      [{ email: 'sem-arroba' }, 'email'],
      [{ email: 'novo@exemplo.com', password: 'curta' }, 'password'],
      [{ email: 'igual@exemplo.com', password: 'igual@exemplo.com' }, 'password'],
      [{ email: 'novo@exemplo.com', password: 'x'.repeat(201) }, 'password'],
    ];
    for (const [extra, field] of cases) {
      const { status, data } = await register(browser, extra);
      assert.equal(status, 400, JSON.stringify(extra));
      assert.equal(data.field, field);
    }
    assert.equal((await browser.get('/api/auth/me')).data.user, null);
  });

  test('login errado não diz se o e-mail existe', async () => {
    const browser = server.client();
    const wrong = await browser.post('/api/auth/login', { email: 'raphael@exemplo.com', password: 'errada-1234' });
    const missing = await browser.post('/api/auth/login', { email: 'ninguem@exemplo.com', password: 'errada-1234' });
    assert.equal(wrong.status, 401);
    assert.equal(missing.status, 401);
    assert.equal(wrong.data.error, missing.data.error);
    assert.equal(browser.cookie, '');
  });

  test('sair encerra a sessão no servidor (o cookie antigo deixa de valer)', async () => {
    const browser = server.client();
    await browser.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    const stolen = browser.cookie;
    assert.equal((await browser.post('/api/auth/logout')).status, 204);
    const thief = server.client();
    thief.cookie = stolen;
    assert.equal((await thief.get('/api/auth/me')).data.user, null);
  });

  test('cookie inventado não entra', async () => {
    const browser = server.client();
    browser.cookie = 'argos_sessao=' + 'a'.repeat(43);
    assert.equal((await browser.get('/api/profile')).status, 401);
  });

  test('sair de todos os aparelhos encerra todas as sessões', async () => {
    const phone = server.client();
    const laptop = server.client();
    await phone.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    await laptop.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    assert.equal((await laptop.post('/api/auth/logout-all')).status, 204);
    assert.equal((await phone.get('/api/auth/me')).data.user, null);
    assert.equal((await laptop.get('/api/auth/me')).data.user, null);
  });

  test('muitas tentativas de senha são bloqueadas por um tempo', async () => {
    const browser = server.client();
    let last;
    for (let i = 0; i < 9; i++) last = await browser.post('/api/auth/login', { email: 'alvo@exemplo.com', password: `chute-${i}-xyz` });
    assert.equal(last.status, 429);
    assert.ok(Number(last.headers.get('retry-after')) > 0);
  });
});

describe('proteções gerais', () => {
  let server;
  before(async () => (server = await startServer()));
  after(() => server.close());

  test('pedidos de outro site são recusados (CSRF)', async () => {
    const browser = server.client();
    await register(browser);
    const response = await browser.patch('/api/profile', { name: 'Hacker' }, { headers: { Origin: 'https://site-mau.com' } });
    assert.equal(response.status, 403);
    const noOrigin = await fetch(server.origin + '/api/auth/logout', { method: 'POST', headers: { Cookie: browser.cookie } });
    assert.equal(noOrigin.status, 403);
    assert.equal((await browser.get('/api/profile')).data.user.name, 'Raphael');
  });

  test('cabeçalhos de segurança estão presentes', async () => {
    const response = await fetch(server.origin + '/');
    assert.match(response.headers.get('content-security-policy'), /script-src 'self'/);
    assert.equal(response.headers.get('x-frame-options'), 'DENY');
    assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
    assert.equal(response.headers.get('x-powered-by'), null);
  });

  test('a IA só responde a quem entrou', async () => {
    const anonymous = server.client();
    const body = { agentId: 'orientador', model: 'claude-opus-5-5', messages: [{ role: 'user', content: 'oi' }] };
    assert.equal((await anonymous.post('/api/chat', body)).status, 401);
    const browser = server.client();
    await browser.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    const ok = await browser.post('/api/chat', body);
    assert.equal(ok.status, 200);
  });

  test('JSON quebrado e endereço desconhecido dão erro claro', async () => {
    const browser = server.client();
    const broken = await browser.post('/api/auth/login', undefined, { raw: '{oi', headers: { 'Content-Type': 'application/json' } });
    assert.equal(broken.status, 400);
    assert.equal((await browser.get('/api/nada')).status, 404);
  });
});

describe('cadastro por convite', () => {
  test('modo convite exige um código válido', async () => {
    const server = await startServer({ signupMode: 'invite', inviteCodes: ['ARGOS-2026'] });
    const browser = server.client();
    assert.equal((await browser.get('/api/auth/options')).data.signupMode, 'invite');
    const without = await register(browser);
    assert.equal(without.status, 403);
    assert.equal(without.data.field, 'inviteCode');
    assert.equal((await register(browser, { inviteCode: 'errado' })).status, 403);
    assert.equal((await register(browser, { inviteCode: ' ARGOS-2026 ' })).status, 201);
    await server.close();
  });

  test('modo fechado não cria contas', async () => {
    const server = await startServer({ signupMode: 'closed' });
    assert.equal((await register(server.client())).status, 403);
    await server.close();
  });
});

describe('perfil', () => {
  let server;
  let browser;
  before(async () => {
    server = await startServer();
    browser = server.client();
    await register(browser);
  });
  after(() => server.close());

  test('atualiza campos e limpa o texto', async () => {
    const { status, data } = await browser.patch('/api/profile', {
      headline: '  Estudante de neurociência ',
      institution: 'USP',
      bio: 'Linha 1\r\nLinha 2\u0000',
      website: 'meusite.com.br',
      lattes: 'http://lattes.cnpq.br/1234567890123456',
      orcid: 'https://orcid.org/0000-0002-1825-0097',
    });
    assert.equal(status, 200);
    assert.equal(data.user.headline, 'Estudante de neurociência');
    assert.equal(data.user.bio, 'Linha 1\nLinha 2');
    assert.equal(data.user.website, 'https://meusite.com.br/');
    assert.equal(data.user.orcid, '0000-0002-1825-0097');
    assert.equal(data.activeSessions, 1);
    assert.deepEqual(data.user.preferences, {});
  });

  test('recusa dados inválidos', async () => {
    const cases = [
      [{ name: '' }, 'name'],
      [{ bio: 'x'.repeat(601) }, 'bio'],
      [{ website: 'javascript:alert(1)' }, 'website'],
      [{ lattes: 'https://site-qualquer.com/cv' }, 'lattes'],
      [{ orcid: '0000-0002-1825-0098' }, 'orcid'],
    ];
    for (const [body, field] of cases) {
      const { status, data } = await browser.patch('/api/profile', body);
      assert.equal(status, 400, JSON.stringify(body));
      assert.equal(data.field, field);
    }
    assert.equal((await browser.patch('/api/profile', { email: 'x@y.com' })).status, 400);
    assert.equal((await browser.patch('/api/profile', { avatar_type: 'image/svg+xml' })).status, 400);
  });

  test('foto: aceita PNG de verdade e recusa o resto', async () => {
    const png = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cf00000301010018dd8db00000000049454e44ae426082', 'hex');
    const sent = await browser.put('/api/profile/avatar', undefined, { raw: png, headers: { 'Content-Type': 'image/png' } });
    assert.equal(sent.status, 200);
    assert.match(sent.data.user.avatarUrl, /^\/api\/profile\/avatar\?v=1$/);
    const photo = await browser.get('/api/profile/avatar');
    assert.equal(photo.headers.get('content-type'), 'image/png');
    assert.equal(Buffer.from(photo.data).length, png.length);

    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
    assert.equal((await browser.put('/api/profile/avatar', undefined, { raw: svg, headers: { 'Content-Type': 'image/svg+xml' } })).status, 415);
    const fake = Buffer.concat([Buffer.from('nao sou imagem'), Buffer.alloc(20)]);
    assert.equal((await browser.put('/api/profile/avatar', undefined, { raw: fake, headers: { 'Content-Type': 'image/png' } })).status, 400);
    const huge = Buffer.concat([png, Buffer.alloc(2 * 1024 * 1024)]);
    assert.equal((await browser.put('/api/profile/avatar', undefined, { raw: huge, headers: { 'Content-Type': 'image/png' } })).status, 413);

    const removed = await browser.del('/api/profile/avatar');
    assert.equal(removed.data.user.avatarUrl, null);
    assert.equal((await browser.get('/api/profile/avatar')).status, 404);
  });

  test('a foto de uma pessoa não aparece para outra', async () => {
    const other = server.client();
    await register(other, { email: 'outra@exemplo.com' });
    assert.equal((await other.get('/api/profile/avatar')).status, 404);
    assert.equal((await server.client().get('/api/profile/avatar')).status, 401);
  });

  test('trocar a senha exige a atual e derruba os outros aparelhos', async () => {
    const phone = server.client();
    await phone.post('/api/auth/login', { email: 'raphael@exemplo.com', password: PASSWORD });
    const wrong = await browser.post('/api/profile/password', { currentPassword: 'errada-999', newPassword: 'nova-senha-456' });
    assert.equal(wrong.status, 403);
    assert.equal(wrong.data.field, 'currentPassword');
    const ok = await browser.post('/api/profile/password', { currentPassword: PASSWORD, newPassword: 'nova-senha-456' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.activeSessions, 1);
    assert.equal((await phone.get('/api/auth/me')).data.user, null);
    assert.equal((await browser.get('/api/auth/me')).data.user.email, 'raphael@exemplo.com');
    assert.equal((await server.client().post('/api/auth/login', { email: 'raphael@exemplo.com', password: 'nova-senha-456' })).status, 200);
  });

  test('trocar o e-mail exige a senha e não aceita e-mail de outra conta', async () => {
    assert.equal((await browser.post('/api/profile/email', { password: 'errada-999', email: 'novo@exemplo.com' })).status, 403);
    assert.equal((await browser.post('/api/profile/email', { password: 'nova-senha-456', email: 'outra@exemplo.com' })).status, 409);
    const ok = await browser.post('/api/profile/email', { password: 'nova-senha-456', email: 'Novo@Exemplo.com' });
    assert.equal(ok.data.user.email, 'novo@exemplo.com');
  });

  test('apagar a conta exige a senha e leva tudo junto', async () => {
    await browser.put('/api/vault', { baseRevision: 0, snapshot: { version: 1, notes: [], folders: ['x'] } });
    assert.equal((await browser.del('/api/profile', { password: 'errada-999' })).status, 403);
    assert.equal((await browser.del('/api/profile', { password: 'nova-senha-456' })).status, 204);
    assert.equal((await browser.get('/api/auth/me')).data.user, null);
    assert.equal(server.db.prepare("SELECT COUNT(*) n FROM users WHERE email = 'novo@exemplo.com'").get().n, 0);
    assert.equal(server.db.prepare('SELECT COUNT(*) n FROM vaults').get().n, 0);
  });
});

describe('notas e conversas no servidor', () => {
  let server;
  let ana;
  let bia;
  const note = (id, title, content = '') => ({ id, title, folder: '', content, createdAt: 1, updatedAt: 1 });

  before(async () => {
    server = await startServer();
    ana = server.client();
    bia = server.client();
    await register(ana, { email: 'ana@exemplo.com' });
    await register(bia, { email: 'bia@exemplo.com' });
  });
  after(() => server.close());

  test('cofre começa vazio e guarda com revisão', async () => {
    const empty = await ana.get('/api/vault');
    assert.deepEqual(empty.data, { revision: 0, snapshot: null });
    const saved = await ana.put('/api/vault', { baseRevision: 0, snapshot: { version: 1, notes: [note('a', 'A')], folders: [] } });
    assert.deepEqual(saved.data, { revision: 1 });
    const loaded = await ana.get('/api/vault');
    assert.equal(loaded.data.snapshot.notes[0].title, 'A');
    assert.deepEqual((await ana.get('/api/vault?known=1')).data, { revision: 1, unchanged: true });
  });

  test('gravar em cima de versão velha dá conflito com a versão atual', async () => {
    const stale = await ana.put('/api/vault', { baseRevision: 0, snapshot: { version: 1, notes: [], folders: [] } });
    assert.equal(stale.status, 409);
    assert.equal(stale.data.revision, 1);
    assert.equal(stale.data.snapshot.notes[0].id, 'a');
  });

  test('cofre em formato inválido é recusado', async () => {
    const bad = [
      null,
      { notes: 'x', folders: [] },
      { notes: [{ id: 'a' }], folders: [] },
      { notes: [note('a', 'A'), note('a', 'B')], folders: [] },
      { notes: [], folders: [1] },
    ];
    for (const snapshot of bad) assert.equal((await ana.put('/api/vault', { baseRevision: 1, snapshot })).status, 400);
    assert.equal((await ana.put('/api/vault', { baseRevision: -1, snapshot: { notes: [], folders: [] } })).status, 400);
  });

  test('cada pessoa vê só o próprio cofre', async () => {
    assert.deepEqual((await bia.get('/api/vault')).data, { revision: 0, snapshot: null });
    assert.equal((await server.client().get('/api/vault')).status, 401);
  });

  test('conversas: salvar, listar, isolar e apagar', async () => {
    const chat = { agentId: 'orientador', title: 'Pergunta', messages: [{ role: 'user', content: 'oi' }], updatedAt: 5 };
    assert.equal((await ana.put('/api/chats/c1', chat)).status, 204);
    assert.equal((await ana.put('/api/chats/c1', { ...chat, title: 'Editada' })).status, 204);
    const list = await ana.get('/api/chats');
    assert.equal(list.data.chats.length, 1);
    assert.equal(list.data.chats[0].title, 'Editada');
    assert.equal((await bia.get('/api/chats')).data.chats.length, 0);
    // Bia não consegue apagar nem sobrescrever a conversa da Ana (cada uma tem seu espaço).
    await bia.del('/api/chats/c1');
    assert.equal((await ana.get('/api/chats')).data.chats.length, 1);
    assert.equal((await ana.put('/api/chats/../x', chat)).status, 404);
    assert.equal((await ana.put('/api/chats/c2', { ...chat, messages: [{ role: 'system', content: 'x' }] })).status, 400);
    assert.equal((await ana.del('/api/chats/c1')).status, 204);
    assert.equal((await ana.get('/api/chats')).data.chats.length, 0);
  });
});

describe('arquivos e buscas', () => {
  let server;
  let ana;
  let bia;
  const folder = { parentId: null, kind: 'pasta', name: 'Artigos', data: {}, createdAt: 1, updatedAt: 1 };

  before(async () => {
    server = await startServer();
    ana = server.client();
    bia = server.client();
    await register(ana, { email: 'ana@exemplo.com' });
    await register(bia, { email: 'bia@exemplo.com' });
  });
  after(() => server.close());

  test('pastas e itens: criar, listar, mover, isolar e apagar', async () => {
    assert.equal((await ana.put('/api/files/p1', folder)).status, 204);
    const article = { ...folder, parentId: 'p1', kind: 'artigo', name: 'Sono e memória', data: { titulo: 'Sono e memória', link: 'https://x.org' } };
    assert.equal((await ana.put('/api/files/a1', article)).status, 204);
    const list = (await ana.get('/api/files')).data.files;
    assert.deepEqual(list.map((f) => f.id), ['p1', 'a1']); // pastas primeiro
    assert.equal(list[1].data.link, 'https://x.org');
    assert.equal((await ana.put('/api/files/a1', { ...article, parentId: null })).status, 204);
    assert.equal((await ana.get('/api/files')).data.files.find((f) => f.id === 'a1').parentId, null);
    assert.equal((await bia.get('/api/files')).data.files.length, 0);
    await bia.del('/api/files/a1');
    assert.equal((await ana.get('/api/files')).data.files.length, 2);
    assert.equal((await ana.del('/api/files/a1')).status, 204);
    assert.equal((await ana.get('/api/files')).data.files.length, 1);
    assert.equal((await server.client().get('/api/files')).status, 401);
  });

  test('itens inválidos são recusados', async () => {
    const bad = [
      { ...folder, kind: 'programa' },
      { ...folder, name: '  ' },
      { ...folder, parentId: '../x' },
      { ...folder, data: 'texto' },
      { ...folder, kind: 'texto', data: { texto: 'x'.repeat(400 * 1024) } },
    ];
    for (const item of bad) assert.equal((await ana.put('/api/files/b1', item)).status, 400);
    assert.equal((await ana.put('/api/files/p9', { ...folder, parentId: 'p9' })).status, 400);
  });

  test('busca (modo simulado) devolve itens no formato combinado e valida o pedido', async () => {
    const ok = await ana.post('/api/research', { kind: 'artigos', topic: 'Sono', model: 'claude-opus-5-5' });
    assert.equal(ok.status, 200);
    assert.equal(ok.data.itens.length, 3);
    assert.deepEqual(Object.keys(ok.data.itens[0]).sort(), ['data', 'etiquetas', 'fonte', 'link', 'qualidade', 'resumo', 'titulo']);
    assert.equal(ok.data.verificado, false);
    const books = await ana.post('/api/research', { kind: 'livros', topic: 'Memória', level: 'avançado', model: 'claude-opus-5-5' });
    assert.equal(books.status, 200);
    assert.equal((await ana.post('/api/research', { kind: 'livros', topic: 'Memória', model: 'claude-opus-5-5' })).status, 400);
    assert.equal((await ana.post('/api/research', { kind: 'filmes', topic: 'x', model: 'claude-opus-5-5' })).status, 400);
    assert.equal((await ana.post('/api/research', { kind: 'artigos', topic: '', model: 'claude-opus-5-5' })).status, 400);
    assert.equal((await server.client().post('/api/research', { kind: 'artigos', topic: 'x', model: 'claude-opus-5-5' })).status, 401);
  });

  test('relatórios diários: só para quem entrou, do mais novo para o mais antigo', async () => {
    const { ReportStore } = await import('../server/store/reports.js');
    const store = new ReportStore(server.db);
    store.save('2026-11-30', 'ontem');
    store.save('2026-12-01', 'hoje');
    assert.deepEqual((await ana.get('/api/reports')).data.reports.map((r) => r.texto), ['hoje', 'ontem']);
    assert.equal((await server.client().get('/api/reports')).status, 401);
  });

  test('/new: pede um lote extra e confere até ficar pronto', async () => {
    assert.equal((await ana.post('/api/reports/new', { tema: 'x'.repeat(601) })).status, 400);
    const asked = await ana.post('/api/reports/new', { tema: 'Áreas: Física' });
    assert.equal(asked.status, 200);
    assert.equal(asked.data.disparado, true);
    let result;
    for (let i = 0; i < 50; i += 1) {
      result = (await ana.get(`/api/reports/new/${asked.data.pedido.id}`)).data;
      if (result.status === 'pronto') break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    assert.equal(result.status, 'pronto');
    assert.equal(result.report.tipo, 'extra');
    assert.equal(result.report.lote, 1);
    assert.ok((await ana.get('/api/reports')).data.reports.some((r) => r.id === result.report.id));
    assert.equal((await ana.get('/api/reports/new/pnada')).status, 404);
    assert.equal((await server.client().post('/api/reports/new', {})).status, 401);
  });

  test('o agente de resumo de livros existe mas não aparece no menu', async () => {
    const { agents } = (await ana.get('/api/info')).data;
    const reader = agents.find((a) => a.id === 'leitor-livros');
    assert.equal(reader.listed, false);
    assert.ok(agents.filter((a) => a.listed).length >= 1);
    assert.equal(agents.find((a) => a.id === 'resumo-diario'), undefined); // virou o jornal
    const orientador = agents.find((a) => a.id === 'orientador');
    assert.equal(orientador.readsLinks, true); // lê os links colados no chat (web_fetch)
    assert.equal(orientador.usesWebSearch, false);
  });

  test('jornal: monta a edição de hoje sob pedido (simulada) e serve a edição inteira', async () => {
    assert.equal((await server.client().get('/api/jornal')).status, 401);
    const empty = (await ana.get('/api/jornal')).data;
    assert.deepEqual(empty.edicoes, []);

    assert.equal((await ana.post('/api/jornal/gerar', {})).data.montando, true);
    let list;
    for (let i = 0; i < 50; i += 1) {
      list = (await ana.get('/api/jornal')).data;
      if (list.edicoes.length) break;
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    const [today] = list.edicoes;
    assert.equal(today.numero, 1);
    assert.equal(today.noticias, 80);
    assert.equal((await ana.post('/api/jornal/gerar', {})).data.montando, false); // já saiu hoje

    const edition = (await ana.get(`/api/jornal/${today.dia}`)).data;
    assert.equal(edition.secoes.length, 8);
    assert.deepEqual(edition.manchete, { secao: 'fisica', indice: 0 });
    assert.equal((await ana.get('/api/jornal/2001-01-01')).status, 404);
    assert.equal((await ana.get(`/api/jornal/imagens/${today.dia}/..%2Fargos.db`)).status, 404);
    assert.equal((await ana.get(`/api/jornal/imagens/${today.dia}/fisica-1.jpg`)).status, 404);
  });
});

describe('app instalável', () => {
  let server;
  before(async () => (server = await startServer()));
  after(() => server.close());

  test('/sw.js é servido como script, sem cache, com a lista da interface', async () => {
    const response = await fetch(`${server.origin}/sw.js`);
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /javascript/);
    assert.equal(response.headers.get('cache-control'), 'no-cache');
    const body = await response.text();
    for (const file of ['"/"', '"/js/main.js"', '"/vendor/marked.js"', '"/manifest.webmanifest"']) assert.ok(body.includes(file), file);
  });

  test('manifesto e ícones existem', async () => {
    const manifest = await fetch(`${server.origin}/manifest.webmanifest`);
    assert.match(manifest.headers.get('content-type'), /manifest\+json/);
    const { icons } = await manifest.json();
    for (const icon of icons) assert.equal((await fetch(server.origin + icon.src)).status, 200, icon.src);
  });
});

describe('app Android', () => {
  const fingerprint = '0A:A0:C0:51:12:3F:90:01:E6:3E:AB:43:AA:1A:5B:4A:78:70:8B:B4:2A:2B:4D:60:47:EA:7D:FC:02:07:E3:7F';

  test('impressão digital aceita com ou sem ":" e em minúsculas; recusa tamanho errado', () => {
    assert.equal(normalizeFingerprint(fingerprint.toLowerCase()), fingerprint);
    assert.equal(normalizeFingerprint(fingerprint.replaceAll(':', '')), fingerprint);
    assert.equal(normalizeFingerprint('AB:CD'), null);
    assert.equal(normalizeFingerprint('não é hex'), null);
  });

  test('sem configuração, /.well-known/assetlinks.json responde 404; a política de privacidade existe', async () => {
    const server = await startServer();
    try {
      assert.equal((await fetch(`${server.origin}/.well-known/assetlinks.json`)).status, 404);
      assert.equal((await fetch(`${server.origin}/privacidade.html`)).status, 200);
    } finally {
      await server.close();
    }
  });

  test('configurado, lista o app e a chave', async () => {
    const server = await startServer({ android: { appId: 'com.argoshub.app', fingerprints: [fingerprint] } });
    try {
      const response = await fetch(`${server.origin}/.well-known/assetlinks.json`);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('content-type'), /application\/json/);
      const [statement] = await response.json();
      assert.deepEqual(statement.relation, ['delegate_permission/common.handle_all_urls']);
      assert.deepEqual(statement.target, {
        namespace: 'android_app',
        package_name: 'com.argoshub.app',
        sha256_cert_fingerprints: [fingerprint],
      });
    } finally {
      await server.close();
    }
  });
});

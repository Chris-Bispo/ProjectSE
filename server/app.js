import express from 'express';
import { randomBytes, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { validateSystem } from '../shared/sheet.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SESSION_MS = 30 * 24 * 3600 * 1000;
const sha = (s) => createHash('sha256').update(s).digest('hex');

function hashPw(pw) {
  const salt = randomBytes(16);
  return salt.toString('hex') + ':' + scryptSync(pw, salt, 64).toString('hex');
}
function checkPw(pw, stored) {
  const [s, h] = stored.split(':');
  const a = scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
  return a.length === b.length && timingSafeEqual(a, b);
}
const inviteCode = () => {
  const al = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  return Array.from(randomBytes(8), (b) => al[b % al.length]).join('');
};

export function loadSystems(dir = join(ROOT, 'systems')) {
  const out = {};
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const s = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    const errs = validateSystem(s);
    if (errs.length) { console.error(`Sistema ${f} ignorado:`, errs.join('; ')); continue; }
    out[s.id] = s;
  }
  return out;
}

class HttpError extends Error { constructor(status, msg) { super(msg); this.status = status; } }
const bad = (m) => new HttpError(400, m), forbid = (m = 'Sem permissão') => new HttpError(403, m), nf = (m = 'Não encontrado') => new HttpError(404, m);

export function createApp(db, { systems = loadSystems(), secureCookie = process.env.NODE_ENV === 'production' } = {}) {
  const app = express();
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    res.set('X-Content-Type-Options', 'nosniff');
    res.set('Content-Security-Policy', "default-src 'self' data:; script-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data:; frame-ancestors 'none'");
    next();
  });
  app.use(express.json({ limit: '200kb' }));

  const q = {
    userByEmail: db.prepare('SELECT * FROM users WHERE email = ?'),
    insUser: db.prepare('INSERT INTO users (email, name, pass_hash) VALUES (?,?,?)'),
    insSess: db.prepare('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?,?,?)'),
    sess: db.prepare('SELECT u.id, u.email, u.name FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?'),
    delSess: db.prepare('DELETE FROM sessions WHERE token_hash = ?'),
    role: db.prepare('SELECT role FROM members WHERE campaign_id = ? AND user_id = ?'),
    camp: db.prepare('SELECT * FROM campaigns WHERE id = ?'),
    ch: db.prepare('SELECT * FROM characters WHERE id = ?'),
  };

  // ---- sessão ----
  const cookieSid = (req) => /(?:^|;\s*)sid=([a-f0-9]{64})/.exec(req.headers.cookie || '')?.[1];
  app.use((req, _res, next) => {
    const t = cookieSid(req);
    req.user = t ? q.sess.get(sha(t), Date.now()) : null;
    next();
  });
  const auth = (req, _res, next) => (req.user ? next() : next(new HttpError(401, 'Faça login')));
  function startSession(res, userId) {
    const token = randomBytes(32).toString('hex');
    q.insSess.run(sha(token), userId, Date.now() + SESSION_MS);
    res.append('Set-Cookie', `sid=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${SESSION_MS / 1000}${secureCookie ? '; Secure' : ''}`);
  }
  const tries = new Map();
  function throttle(key) {
    const now = Date.now(), a = (tries.get(key) || []).filter((t) => now - t < 600000);
    if (a.length >= 10) throw new HttpError(429, 'Muitas tentativas. Aguarde alguns minutos.');
    a.push(now); tries.set(key, a);
  }

  app.post('/api/register', (req, res) => {
    const { email, name, password } = req.body || {};
    if (typeof email !== 'string' || !/^\S+@\S+\.\S+$/.test(email)) throw bad('E-mail inválido');
    if (typeof name !== 'string' || !name.trim() || name.length > 60) throw bad('Nome inválido');
    if (typeof password !== 'string' || password.length < 8) throw bad('A senha precisa ter ao menos 8 caracteres');
    const e = email.trim().toLowerCase();
    if (q.userByEmail.get(e)) throw bad('E-mail já cadastrado');
    const id = Number(q.insUser.run(e, name.trim(), hashPw(password)).lastInsertRowid);
    startSession(res, id);
    res.status(201).json({ id, email: e, name: name.trim() });
  });
  app.post('/api/login', (req, res) => {
    const { email, password } = req.body || {};
    const e = String(email || '').trim().toLowerCase();
    throttle(req.ip + '|' + e);
    const u = q.userByEmail.get(e);
    if (!u || typeof password !== 'string' || !checkPw(password, u.pass_hash)) throw new HttpError(401, 'E-mail ou senha incorretos');
    startSession(res, u.id);
    res.json({ id: u.id, email: u.email, name: u.name });
  });
  app.post('/api/logout', (req, res) => {
    const t = cookieSid(req);
    if (t) q.delSess.run(sha(t));
    res.append('Set-Cookie', 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
    res.json({ ok: true });
  });
  app.get('/api/me', (req, res) => res.json(req.user));

  // ---- sistemas ----
  app.get('/api/systems', auth, (_req, res) => res.json(Object.values(systems).map((s) => ({ id: s.id, nome: s.nome, versao: s.versao }))));
  app.get('/api/systems/:id', auth, (req, res) => {
    const s = systems[req.params.id];
    if (!s) throw nf('Sistema não encontrado');
    res.json(s);
  });

  // ---- mesas ----
  const memberRole = (cid, uid) => q.role.get(cid, uid)?.role || null;
  function campaignFor(req) {
    const id = Number(req.params.id);
    const c = q.camp.get(id);
    const role = c && memberRole(id, req.user.id);
    if (!c || !role) throw nf('Mesa não encontrada');
    return { c, role };
  }
  const gmOnly = (role) => { if (role !== 'gm') throw forbid('Apenas o mestre pode fazer isso'); };
  const campJson = (c, role) => ({ id: c.id, name: c.name, systemId: c.system_id, sheetsVisible: !!c.sheets_visible, role, ...(role === 'gm' ? { inviteCode: c.invite_code } : {}) });

  app.get('/api/campaigns', auth, (req, res) => {
    const rows = db.prepare('SELECT c.*, m.role FROM campaigns c JOIN members m ON m.campaign_id = c.id WHERE m.user_id = ? ORDER BY c.id DESC').all(req.user.id);
    res.json(rows.map((c) => campJson(c, c.role)));
  });
  app.post('/api/campaigns', auth, (req, res) => {
    const { name, systemId } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('Nome da mesa inválido');
    if (!systems[systemId]) throw bad('Sistema desconhecido');
    const tx = db.transaction(() => {
      const id = Number(db.prepare('INSERT INTO campaigns (name, system_id, invite_code) VALUES (?,?,?)').run(name.trim(), systemId, inviteCode()).lastInsertRowid);
      db.prepare("INSERT INTO members (campaign_id, user_id, role) VALUES (?,?, 'gm')").run(id, req.user.id);
      return id;
    });
    const id = tx();
    res.status(201).json(campJson(q.camp.get(id), 'gm'));
  });
  app.post('/api/campaigns/join', auth, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    throttle('join|' + req.user.id);
    const c = db.prepare('SELECT * FROM campaigns WHERE invite_code = ?').get(code);
    if (!c) throw nf('Código de convite inválido');
    db.prepare("INSERT OR IGNORE INTO members (campaign_id, user_id, role) VALUES (?,?, 'player')").run(c.id, req.user.id);
    res.json(campJson(c, memberRole(c.id, req.user.id)));
  });
  app.get('/api/campaigns/:id', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    const members = db.prepare('SELECT u.id, u.name, m.role FROM members m JOIN users u ON u.id = m.user_id WHERE m.campaign_id = ? ORDER BY m.role, u.name').all(c.id);
    res.json({ ...campJson(c, role), members });
  });
  app.patch('/api/campaigns/:id', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    gmOnly(role);
    const { name, sheetsVisible } = req.body || {};
    if (name !== undefined) { if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('Nome inválido'); db.prepare('UPDATE campaigns SET name = ? WHERE id = ?').run(name.trim(), c.id); }
    if (sheetsVisible !== undefined) db.prepare('UPDATE campaigns SET sheets_visible = ? WHERE id = ?').run(sheetsVisible ? 1 : 0, c.id);
    res.json(campJson(q.camp.get(c.id), role));
  });
  const gmCount = (cid) => db.prepare("SELECT COUNT(*) n FROM members WHERE campaign_id = ? AND role = 'gm'").get(cid).n;
  app.patch('/api/campaigns/:id/members/:uid', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    gmOnly(role);
    const uid = Number(req.params.uid), r = req.body?.role;
    if (!['gm', 'player'].includes(r)) throw bad('Papel inválido');
    const cur = memberRole(c.id, uid);
    if (!cur) throw nf('Membro não encontrado');
    if (cur === 'gm' && r === 'player' && gmCount(c.id) <= 1) throw bad('A mesa precisa de ao menos um mestre');
    db.prepare('UPDATE members SET role = ? WHERE campaign_id = ? AND user_id = ?').run(r, c.id, uid);
    res.json({ ok: true });
  });
  app.delete('/api/campaigns/:id/members/:uid', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    const uid = Number(req.params.uid);
    if (uid !== req.user.id) gmOnly(role);
    const cur = memberRole(c.id, uid);
    if (!cur) throw nf('Membro não encontrado');
    if (cur === 'gm' && gmCount(c.id) <= 1) throw bad('O único mestre não pode sair; promova outro mestre antes');
    db.prepare('DELETE FROM members WHERE campaign_id = ? AND user_id = ?').run(c.id, uid);
    db.prepare('DELETE FROM characters WHERE campaign_id = ? AND owner_id = ?').run(c.id, uid);
    res.json({ ok: true });
  });
  app.delete('/api/campaigns/:id', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    gmOnly(role);
    db.prepare('DELETE FROM campaigns WHERE id = ?').run(c.id);
    res.json({ ok: true });
  });

  // ---- fichas ----
  const chJson = (r, withData = true) => ({ id: r.id, campaignId: r.campaign_id, ownerId: r.owner_id, name: r.name, isNpc: !!r.is_npc, version: r.version, updatedAt: r.updated_at, ...(withData ? { data: JSON.parse(r.data) } : {}) });
  function canSee(c, role, r, uid) { return role === 'gm' || r.owner_id === uid || (!!c.sheets_visible && !r.is_npc); }
  function checkData(d) {
    if (!d || typeof d !== 'object' || Array.isArray(d)) throw bad('Dados da ficha inválidos');
    if (typeof d.modo !== 'string' || !d.modos || typeof d.modos !== 'object' || !d.modos[d.modo]) throw bad('Ficha sem modo válido');
    if (JSON.stringify(d).length > 100000) throw bad('Ficha grande demais');
  }
  app.get('/api/campaigns/:id/characters', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    const rows = db.prepare('SELECT * FROM characters WHERE campaign_id = ? ORDER BY is_npc, name').all(c.id);
    res.json(rows.filter((r) => canSee(c, role, r, req.user.id)).map((r) => chJson(r, false)));
  });
  app.post('/api/campaigns/:id/characters', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    const { name, isNpc, template } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 80) throw bad('Nome inválido');
    if (isNpc) gmOnly(role);
    const s = systems[c.system_id];
    let data = s.modelo;
    if (Number.isInteger(template) && s.exemplos?.[template]) data = s.exemplos[template].data;
    data = JSON.parse(JSON.stringify(data));
    data.cur = data.cur || {};
    const id = Number(db.prepare('INSERT INTO characters (campaign_id, owner_id, name, is_npc, data) VALUES (?,?,?,?,?)').run(c.id, req.user.id, name.trim(), isNpc ? 1 : 0, JSON.stringify(data)).lastInsertRowid);
    res.status(201).json(chJson(q.ch.get(id)));
  });
  function charFor(req) {
    const r = q.ch.get(Number(req.params.id));
    const c = r && q.camp.get(r.campaign_id);
    const role = c && memberRole(c.id, req.user.id);
    if (!r || !role || !canSee(c, role, r, req.user.id)) throw nf('Ficha não encontrada');
    return { r, c, role, canEdit: role === 'gm' || r.owner_id === req.user.id };
  }
  app.get('/api/characters/:id', auth, (req, res) => {
    const { r, canEdit } = charFor(req);
    res.json({ ...chJson(r), canEdit });
  });
  app.put('/api/characters/:id', auth, (req, res) => {
    const { r, role, canEdit } = charFor(req);
    if (!canEdit) throw forbid('Você não pode editar esta ficha');
    const { name, data, version, isNpc } = req.body || {};
    if (!Number.isInteger(version)) throw bad('Envie a versão atual da ficha');
    if (version !== r.version) throw new HttpError(409, 'A ficha foi alterada por outra pessoa. Recarregue.');
    if (name !== undefined && (typeof name !== 'string' || !name.trim() || name.length > 80)) throw bad('Nome inválido');
    if (data !== undefined) checkData(data);
    if (isNpc !== undefined) gmOnly(role);
    const info = db.prepare("UPDATE characters SET name = ?, data = ?, is_npc = ?, version = version + 1, updated_at = datetime('now') WHERE id = ? AND version = ?")
      .run(name?.trim() ?? r.name, data !== undefined ? JSON.stringify(data) : r.data, isNpc === undefined ? r.is_npc : isNpc ? 1 : 0, r.id, version);
    if (!info.changes) throw new HttpError(409, 'A ficha foi alterada por outra pessoa. Recarregue.');
    res.json(chJson(q.ch.get(r.id)));
  });
  app.delete('/api/characters/:id', auth, (req, res) => {
    const { r, canEdit } = charFor(req);
    if (!canEdit) throw forbid();
    db.prepare('DELETE FROM characters WHERE id = ?').run(r.id);
    res.json({ ok: true });
  });

  // ---- interface ----
  app.use('/shared', express.static(join(ROOT, 'shared')));
  app.use(express.static(join(ROOT, 'web')));
  app.use('/api', (_req, _res, next) => next(nf('Rota não encontrada')));
  // eslint-disable-next-line no-unused-vars
  app.use((err, _req, res, _next) => {
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    if (err.type === 'entity.parse.failed') return res.status(400).json({ error: 'JSON inválido' });
    if (err.type === 'entity.too.large') return res.status(413).json({ error: 'Requisição grande demais' });
    console.error(err);
    res.status(500).json({ error: 'Erro interno' });
  });
  return app;
}

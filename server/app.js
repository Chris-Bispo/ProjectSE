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
    // Spells
    spellsByCampaign: db.prepare('SELECT * FROM spells WHERE campaign_id = ? ORDER BY created_at'),
    spellById: db.prepare('SELECT * FROM spells WHERE id = ?'),
    insSpell: db.prepare('INSERT INTO spells (campaign_id, name, data, created_by, is_public) VALUES (?,?,?,?,?)'),
    updSpell: db.prepare('UPDATE spells SET name = ?, data = ?, is_public = ?, updated_at = datetime(\'now\') WHERE id = ?'),
    delSpell: db.prepare('DELETE FROM spells WHERE id = ?'),
    // Character spells
    charSpells: db.prepare('SELECT cs.*, s.name, s.data FROM character_spells cs JOIN spells s ON s.id = cs.spell_id WHERE cs.character_id = ?'),
    learnSpell: db.prepare('INSERT OR IGNORE INTO character_spells (character_id, spell_id) VALUES (?,?)'),
    unlearnSpell: db.prepare('DELETE FROM character_spells WHERE character_id = ? AND spell_id = ?'),
    // Maps
    mapsByCampaign: db.prepare('SELECT * FROM maps WHERE campaign_id = ? ORDER BY created_at'),
    mapById: db.prepare('SELECT * FROM maps WHERE id = ?'),
    insMap: db.prepare('INSERT INTO maps (campaign_id, name, data, grid_config, created_by) VALUES (?,?,?,?,?)'),
    updMap: db.prepare('UPDATE maps SET name = ?, data = ?, grid_config = ?, updated_at = datetime(\'now\') WHERE id = ?'),
    delMap: db.prepare('DELETE FROM maps WHERE id = ?'),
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

  // ---- magias (biblioteca) ----
  function spellJson(row) {
    return { id: row.id, campaignId: row.campaign_id, name: row.name, data: JSON.parse(row.data), createdBy: row.created_by, isPublic: !!row.is_public, createdAt: row.created_at, updatedAt: row.updated_at };
  }
  app.get('/api/campaigns/:id/spells', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    const rows = q.spellsByCampaign.all(c.id);
    res.json(rows.filter(r => role === 'gm' || r.is_public || r.created_by === req.user.id).map(spellJson));
  });
  app.post('/api/campaigns/:id/spells', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    gmOnly(role);
    const { name, data, isPublic } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 120) throw bad('Nome da magia inválido');
    if (!data || typeof data !== 'object') throw bad('Dados da magia inválidos');
    const id = Number(q.insSpell.run(c.id, name.trim(), JSON.stringify(data), req.user.id, isPublic ? 1 : 0).lastInsertRowid);
    res.status(201).json(spellJson(q.spellById.get(id)));
  });
  app.patch('/api/spells/:id', auth, (req, res) => {
    const spell = q.spellById.get(Number(req.params.id));
    if (!spell) throw nf('Magia não encontrada');
    const { c, role } = campaignFor(req);
    if (spell.campaign_id !== c.id) throw nf('Magia não encontrada');
    gmOnly(role);
    const { name, data, isPublic } = req.body || {};
    if (name !== undefined) { if (typeof name !== 'string' || !name.trim() || name.length > 120) throw bad('Nome inválido'); }
    if (data !== undefined) { if (!data || typeof data !== 'object') throw bad('Dados inválidos'); }
    q.updSpell.run(name?.trim() ?? spell.name, data !== undefined ? JSON.stringify(data) : spell.data, isPublic !== undefined ? (isPublic ? 1 : 0) : spell.is_public, spell.id);
    res.json(spellJson(q.spellById.get(spell.id)));
  });
  app.delete('/api/spells/:id', auth, (req, res) => {
    const spell = q.spellById.get(Number(req.params.id));
    if (!spell) throw nf('Magia não encontrada');
    const { c, role } = campaignFor(req);
    if (spell.campaign_id !== c.id) throw nf('Magia não encontrada');
    gmOnly(role);
    q.delSpell.run(spell.id);
    res.json({ ok: true });
  });

  // ---- magias do personagem (aprendidas) ----
  app.get('/api/characters/:id/spells', auth, (req, res) => {
    const { r, canEdit } = charFor(req);
    const rows = q.charSpells.all(r.id);
    res.json(rows.map(row => ({ spellId: row.spell_id, learnedAt: row.learned_at, name: row.name, data: JSON.parse(row.data) })));
  });
  app.post('/api/characters/:id/spells', auth, (req, res) => {
    const { r, c, canEdit, role } = charFor(req);
    if (!canEdit) throw forbid('Você não pode editar esta ficha');
    const { spellId } = req.body || {};
    if (!Number.isInteger(spellId)) throw bad('spellId obrigatório');
    const spell = q.spellById.get(spellId);
    if (!spell || spell.campaign_id !== r.campaign_id) throw nf('Magia não encontrada');
    if (!spell.is_public && spell.created_by !== req.user.id && role !== 'gm') throw forbid('Você não pode aprender esta magia');
    q.learnSpell.run(r.id, spellId);
    res.json({ ok: true });
  });
  app.delete('/api/characters/:id/spells/:spellId', auth, (req, res) => {
    const { r, canEdit } = charFor(req);
    if (!canEdit) throw forbid('Você não pode editar esta ficha');
    const spellId = Number(req.params.spellId);
    q.unlearnSpell.run(r.id, spellId);
    res.json({ ok: true });
  });

  // ---- mapas ----
  function mapJson(row) {
    return { id: row.id, campaignId: row.campaign_id, name: row.name, data: JSON.parse(row.data), gridConfig: JSON.parse(row.grid_config), createdBy: row.created_by, createdAt: row.created_at, updatedAt: row.updated_at };
  }
  app.get('/api/campaigns/:id/maps', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    if (role !== 'gm') throw forbid('Apenas o mestre acessa mapas');
    const rows = q.mapsByCampaign.all(c.id);
    res.json(rows.map(mapJson));
  });
  app.post('/api/campaigns/:id/maps', auth, (req, res) => {
    const { c, role } = campaignFor(req);
    gmOnly(role);
    const { name, data, gridConfig } = req.body || {};
    if (typeof name !== 'string' || !name.trim() || name.length > 120) throw bad('Nome do mapa inválido');
    if (!data || typeof data !== 'object') throw bad('Dados do mapa inválidos');
    if (!gridConfig || typeof gridConfig !== 'object') throw bad('Configuração de grid inválida');
    const id = Number(q.insMap.run(c.id, name.trim(), JSON.stringify(data), JSON.stringify(gridConfig), req.user.id).lastInsertRowid);
    res.status(201).json(mapJson(q.mapById.get(id)));
  });
  app.patch('/api/maps/:id', auth, (req, res) => {
    const map = q.mapById.get(Number(req.params.id));
    if (!map) throw nf('Mapa não encontrado');
    const { c, role } = campaignFor(req);
    if (map.campaign_id !== c.id) throw nf('Mapa não encontrado');
    gmOnly(role);
    const { name, data, gridConfig } = req.body || {};
    if (name !== undefined) { if (typeof name !== 'string' || !name.trim() || name.length > 120) throw bad('Nome inválido'); }
    if (data !== undefined) { if (!data || typeof data !== 'object') throw bad('Dados inválidos'); }
    if (gridConfig !== undefined) { if (!gridConfig || typeof gridConfig !== 'object') throw bad('Grid inválido'); }
    q.updMap.run(name?.trim() ?? map.name, data !== undefined ? JSON.stringify(data) : map.data, gridConfig !== undefined ? JSON.stringify(gridConfig) : map.grid_config, map.id);
    res.json(mapJson(q.mapById.get(map.id)));
  });
  app.delete('/api/maps/:id', auth, (req, res) => {
    const map = q.mapById.get(Number(req.params.id));
    if (!map) throw nf('Mapa não encontrado');
    const { c, role } = campaignFor(req);
    if (map.campaign_id !== c.id) throw nf('Mapa não encontrado');
    gmOnly(role);
    q.delMap.run(map.id);
    res.json({ ok: true });
  });

  // ---- compra de perícias ----
  app.post('/api/characters/:id/skills/buy', auth, (req, res) => {
    const { r, c, canEdit } = charFor(req);
    if (!canEdit) throw forbid('Você não pode editar esta ficha');
    const { skillName } = req.body || {};
    if (typeof skillName !== 'string' || !skillName.trim()) throw bad('Nome da perícia obrigatório');
    const sys = systems[c.system_id];
    const d = JSON.parse(r.data);
    const current = d.pericias[skillName] ?? 0;
    const costCfg = sys.periciaCustos || { formula: 'nivel * 10', maxNivel: 10, preRequisitos: {} };
    if (current >= costCfg.maxNivel) throw bad('Perícia já está no nível máximo');
    // Verificar pré-requisitos
    const preReq = costCfg.preRequisitos?.[skillName];
    if (preReq) {
      for (const [preSkill, minLevel] of Object.entries(preReq)) {
        if ((d.pericias[preSkill] ?? 0) < minLevel) throw bad(`Pré-requisito: ${preSkill} nível ${minLevel}+`);
      }
    }
    // Calcular custo
    const nextLevel = current + 1;
    let cost = nextLevel * 10;
    try { cost = Math.floor(new Function('nivel', `return ${costCfg.formula}`)(nextLevel)); } catch { cost = nextLevel * 10; }
    if ((d.xp || 0) < cost) throw bad(`XP insuficiente (precisa de ${cost}, tem ${d.xp || 0})`);
    d.xp = (d.xp || 0) - cost;
    d.pericias[skillName] = nextLevel;
    const info = db.prepare("UPDATE characters SET data = ?, version = version + 1, updated_at = datetime('now') WHERE id = ? AND version = ?")
      .run(JSON.stringify(d), r.id, r.version);
    if (!info.changes) throw new HttpError(409, 'A ficha foi alterada por outra pessoa. Recarregue.');
    res.json({ ok: true, newLevel: nextLevel, xpRemaining: d.xp, cost });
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

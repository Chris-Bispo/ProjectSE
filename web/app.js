import { run, norm, fmtRoll } from '/shared/engine.js';
import { scopeFor, resourceMax, clampResources, rollAbility } from '/shared/sheet.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
let me = null;
const sysCache = {};

async function api(method, path, body) {
  const res = await fetch('/api' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || 'Erro ' + res.status); e.status = res.status; throw e; }
  return j;
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), 3500); }
const getSystem = async (id) => (sysCache[id] ||= await api('GET', '/systems/' + id));
const view = (html) => { $('#main').innerHTML = html; };

// ---------------- roteamento ----------------
async function route() {
  if (sheet?.dirty) await save();
  sheet = null;
  try {
    me = await api('GET', '/me');
    $('#who').innerHTML = me ? `${esc(me.name)} <button class="s" data-act="logout">Sair</button>` : '';
    if (!me) return viewAuth();
    const h = location.hash;
    let m;
    if ((m = /^#\/c\/(\d+)$/.exec(h))) return await viewCampaign(+m[1]);
    if ((m = /^#\/ch\/(\d+)$/.exec(h))) return await viewSheet(+m[1]);
    return await viewHome();
  } catch (e) {
    if (e.status === 404) { toast(e.message); location.hash = '#/'; return; }
    view(`<p class="cr">${esc(e.message)}</p>`);
  }
}
addEventListener('hashchange', route);

// ---------------- autenticação ----------------
function viewAuth(mode = 'login') {
  const reg = mode === 'register';
  view(`<form class="c auth" data-form="${mode}"><h1>${reg ? 'Criar conta' : 'Entrar'}</h1>
    ${reg ? '<input name="name" placeholder="Nome" required maxlength="60">' : ''}
    <input name="email" type="email" placeholder="E-mail" required autocomplete="username">
    <input name="password" type="password" placeholder="Senha${reg ? ' (mín. 8 caracteres)' : ''}" required autocomplete="${reg ? 'new-password' : 'current-password'}">
    <button>${reg ? 'Criar conta' : 'Entrar'}</button>
    <button type="button" class="s" data-act="authmode" data-v="${reg ? 'login' : 'register'}">${reg ? 'Já tenho conta' : 'Criar conta'}</button></form>`);
}

// ---------------- início ----------------
async function viewHome() {
  const [camps, systems] = await Promise.all([api('GET', '/campaigns'), api('GET', '/systems')]);
  view(`<h1>Minhas mesas</h1>
  <div class="c list">${camps.length ? camps.map((c) => `<a href="#/c/${c.id}"><b>${esc(c.name)}</b> <span class="pill">${c.role === 'gm' ? 'Mestre' : 'Jogador'}</span> <span class="mu">${esc(c.systemId)}</span></a>`).join('') : '<span class="mu">Você ainda não participa de nenhuma mesa.</span>'}</div>
  <div class="g">
   <form class="c" data-form="newcamp"><h2>Criar mesa (você será o mestre)</h2>
     <div class="row"><input name="name" placeholder="Nome da mesa" required maxlength="80">
     <select name="systemId">${systems.map((s) => `<option value="${esc(s.id)}">${esc(s.nome)}</option>`).join('')}</select>
     <button>Criar</button></div></form>
   <form class="c" data-form="join"><h2>Entrar com código de convite</h2>
     <div class="row"><input name="code" placeholder="CÓDIGO" required maxlength="8" style="text-transform:uppercase"><button>Entrar</button></div></form>
  </div>`);
}

// ---------------- mesa ----------------
async function viewCampaign(id) {
  const [c, chars] = await Promise.all([api('GET', '/campaigns/' + id), api('GET', `/campaigns/${id}/characters`)]);
  const sys = await getSystem(c.systemId);
  const gm = c.role === 'gm', owner = (uid) => c.members.find((m) => m.id === uid)?.name || '?';
  const row = (x) => `<a href="#/ch/${x.id}"><b>${esc(x.name)}</b> <span class="mu">· ${esc(owner(x.ownerId))}</span></a>`;
  const pcs = chars.filter((x) => !x.isNpc), npcs = chars.filter((x) => x.isNpc);
  view(`<p><a href="#/">← Mesas</a></p><h1>${esc(c.name)} <span class="pill">${gm ? 'Mestre' : 'Jogador'}</span></h1>
  <p class="mu">Sistema: ${esc(sys.nome)}</p>
  ${gm ? `<div class="c"><h2>Convite e opções</h2><div class="row">Código: <span class="code">${esc(c.inviteCode)}</span>
    <button class="s" data-act="copy" data-v="${esc(c.inviteCode)}">Copiar</button></div>
    <label class="row"><input type="checkbox" data-act="vis" ${c.sheetsVisible ? 'checked' : ''}> Jogadores podem ver as fichas uns dos outros (somente leitura)</label>
    <button class="d" data-act="delcamp">Excluir mesa</button></div>` : ''}
  <div class="g"><div class="c"><h2>Personagens</h2><div class="list">${pcs.length ? pcs.map(row).join('') : '<span class="mu">Nenhum personagem visível.</span>'}</div></div>
  ${gm ? `<div class="c"><h2>NPCs e monstros (só o mestre vê)</h2><div class="list">${npcs.length ? npcs.map(row).join('') : '<span class="mu">Nenhum NPC.</span>'}</div></div>` : ''}</div>
  <form class="c" data-form="newchar"><h2>Novo personagem</h2><div class="row"><input name="name" placeholder="Nome" required maxlength="80">
   <select name="template"><option value="">Ficha em branco</option>${(sys.exemplos || []).map((e, i) => `<option value="${i}">Exemplo: ${esc(e.nome)}</option>`).join('')}</select>
   ${gm ? '<label class="row"><input type="checkbox" name="isNpc"> NPC/monstro</label>' : ''}<button>Criar</button></div></form>
  <div class="c"><h2>Membros</h2><table>${c.members.map((m) => `<tr><td>${esc(m.name)}</td><td>${gm ? `<select data-act="role" data-uid="${m.id}"><option value="player" ${m.role === 'player' ? 'selected' : ''}>Jogador</option><option value="gm" ${m.role === 'gm' ? 'selected' : ''}>Mestre</option></select>` : (m.role === 'gm' ? 'Mestre' : 'Jogador')}</td>
   <td>${gm && m.id !== me.id ? `<button class="d" data-act="kick" data-uid="${m.id}">Remover</button>` : ''}${m.id === me.id ? `<button class="s" data-act="leave">Sair da mesa</button>` : ''}</td></tr>`).join('')}</table></div>`);
  campCtx = c;
}
let campCtx = null;

// ---------------- ficha ----------------
let sheet = null; // { ch, sys, data, canEdit, log, timer, status }

async function viewSheet(id) {
  const ch = await api('GET', '/characters/' + id);
  const camp = await api('GET', '/campaigns/' + ch.campaignId);
  const sys = await getSystem(camp.systemId);
  sheet = { ch, camp, sys, data: ch.data, canEdit: ch.canEdit, log: [], timer: null, status: '' };
  data().bonus ||= {}; data().cur ||= {}; data().notas ??= '';
  clampResources(sys, data());
  drawSheet();
}
const data = () => sheet.data;
const inp = (path, val, type = 'number', extra = '') =>
  `<input type="${type}" value="${esc(val)}" data-p="${esc(JSON.stringify(path))}" ${sheet.canEdit ? '' : 'disabled'} ${extra}>`;

function drawSheet() {
  const { sys, ch, camp } = sheet, d = data(), m = d.modos[d.modo], ro = !sheet.canEdit;
  const modes = Object.keys(sys.modos);
  view(`<p><a href="#/c/${camp.id}">← ${esc(camp.name)}</a></p>
  <div class="row"><input id="nm" value="${esc(ch.name)}" ${ro ? 'disabled' : ''} maxlength="80" style="font-size:20px;font-weight:700;flex:1">
   <span id="st" class="mu"></span></div>
  ${ro ? '<p class="mu">Somente leitura.</p>' : ''}
  <div class="g"><div class="c"><h2>Atributos</h2>
   ${modes.length > 1 ? modes.map((k) => `<button class="${k === d.modo ? '' : 's'}" data-act="mode" data-v="${esc(k)}" ${ro ? 'disabled' : ''}>${esc(sys.modos[k].nome)}</button>`).join('') : ''}
   <table><tr><th>Atributo</th><th>Valor</th><th>Mod</th><th>Dados</th></tr>${sys.atributos.map((a) =>
     `<tr><td>${esc(a)}</td><td>${inp(['modos', d.modo, 'attrs', a], m.attrs[a])}</td><td data-calc="mod:${esc(a)}"></td><td data-calc="dados:${esc(a)}"></td></tr>`).join('')}</table>
   <h2 style="margin-top:12px">Recursos</h2>
   ${Object.keys(sys.recursos).map((k) => `<div class="row" style="margin-bottom:4px"><span style="width:70px">${esc(k)}</span>${inp(['cur', k], d.cur[k] ?? 0)} / ${sys.recursos[k].max ? `<span data-calc="max:${esc(k)}"></span>` : inp(['modos', d.modo, 'max', k], (m.max || {})[k] ?? 0)}</div>`).join('')}
  </div>
  <div class="c"><h2>Ações</h2>${(sys.habilidades || []).map((a, i) => `<div style="margin-bottom:10px"><b>${esc(a.nome)}</b>
    <span class="mu">${a.custo ? ' · custo ' + Object.entries(a.custo).map((e) => e[1] + ' ' + e[0]).join(', ') : ''}</span><br>
    <span class="mu">Bônus fixo</span> ${inp(['bonus', a.nome], d.bonus[a.nome] ?? a.bonusPadrao ?? 0)}
    <button data-act="ab" data-v="${i}" ${ro ? 'disabled' : ''}>Usar</button></div>`).join('') || '<span class="mu">Sem ações.</span>'}
   <h2 style="margin-top:12px">Rolagem livre</h2><div class="row"><input id="fx" placeholder="ex.: 2#d20+mod(FOR)+Espadas" style="flex:1"><button data-act="free">Rolar</button></div>
   <h2 style="margin-top:12px">Histórico</h2><div class="lg" id="log"></div></div></div>
  <div class="c"><h2>Perícias</h2><div class="mu">Teste com o atributo: <select id="pa">${sys.atributos.map((a) => `<option ${a === sheet.pa ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select></div>
   <div class="per" style="margin-top:8px">${Object.keys(d.pericias).map((k) => `<div><span>${esc(k)}</span>${inp(['pericias', k], d.pericias[k], 'number', 'style="width:56px"')}<button class="s" data-act="pe" data-v="${esc(k)}" ${ro ? 'disabled' : ''}>🎲</button></div>`).join('')}</div></div>
  <div class="c"><h2>Notas</h2><textarea data-p='["notas"]' ${ro ? 'disabled' : ''}>${esc(d.notas)}</textarea></div>
  ${ro ? '' : `<button class="d" data-act="delchar">Excluir ficha</button>`}`);
  refresh(); drawLog(); setStatus('');
}

function refresh() {
  const { sys } = sheet, d = data();
  try {
    clampResources(sys, d);
    for (const el of document.querySelectorAll('[data-calc]')) {
      const [kind, key] = el.dataset.calc.split(':');
      el.textContent = kind === 'max' ? resourceMax(sys, d, key)
        : run(kind + '(x)', { vars: { x: Number(d.modos[d.modo].attrs[key]) || 0 }, formulas: sys.formulas }).v;
    }
    for (const k in sys.recursos) {
      const i = document.querySelector(`[data-p='${JSON.stringify(['cur', k])}']`);
      if (i && Number(i.value) !== d.cur[k]) i.value = d.cur[k];
    }
  } catch (e) { toast('Fórmula do sistema inválida: ' + e.message); }
}
function drawLog() {
  const el = $('#log'); if (!el) return;
  el.innerHTML = sheet.log.map((l) => `<div><b${l.err ? ' class="cr"' : ''}>${esc(l.t)}</b>${l.lines.map((x) => `<br><span class="mu">${x}</span>`).join('')}</div>`).join('');
}
function addLog(t, lines, err) { sheet.log.unshift({ t, lines, err }); sheet.log.length = Math.min(sheet.log.length, 30); drawLog(); }
const rolls = (rs) => rs.map((r) => esc(fmtRoll(r))).join(' · ');

function setStatus(s) { sheet.status = s; const el = $('#st'); if (el) el.textContent = s; }
function queueSave() {
  if (!sheet.canEdit) return;
  sheet.dirty = true;
  setStatus('Alterações não salvas…');
  clearTimeout(sheet.timer);
  sheet.timer = setTimeout(save, 700);
}
async function save() {
  clearTimeout(sheet.timer);
  const s = sheet;
  setStatus('Salvando…');
  s.dirty = false;
  try {
    const r = await api('PUT', '/characters/' + s.ch.id, { version: s.ch.version, name: s.ch.name, data: s.data });
    s.ch.version = r.version; if (sheet === s) setStatus('Salvo ✓');
  } catch (e) {
    s.dirty = true;
    if (sheet === s) setStatus(e.status === 409 ? '⚠ Conflito: ' + e.message : '⚠ ' + e.message);
    if (e.status === 409) toast(e.message);
  }
}
addEventListener('beforeunload', (e) => { if (sheet?.dirty && sheet.canEdit) { e.preventDefault(); } });

function useAbility(i) {
  const { sys } = sheet, d = data(), ab = sys.habilidades[i];
  try {
    const r = rollAbility(sys, d, ab);
    if (r.error) return addLog(ab.nome, [esc(r.error)], true);
    for (const k in r.cost) d.cur[k] -= r.cost[k];
    addLog(ab.nome, [`Acerto: <b>${r.hit.v}</b> · ${rolls(r.hit.rolls)} (natural ${r.nat}, crítico ≥ ${r.limit})`,
      `${r.crit ? '<span class="cr">CRÍTICO</span> ' : ''}Dano: <b>${r.dmg.v}</b> · ${rolls(r.dmg.rolls)}`]);
    refresh(); queueSave();
  } catch (e) { addLog(ab.nome, [esc(e.message)], true); }
}
function freeRoll(expr, title) {
  try { const r = run(expr, scopeFor(sheet.sys, data())); addLog(title || expr, [`= <b>${r.v}</b> · ${rolls(r.rolls)}`]); }
  catch (e) { addLog(title || expr, [esc(e.message)], true); }
}

// ---------------- eventos ----------------
function setPath(obj, path, val) { let o = obj; path.slice(0, -1).forEach((k) => { o = o[k] ??= {}; }); o[path.at(-1)] = val; }
document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'nm' && sheet) { sheet.ch.name = t.value; return queueSave(); }
  if (t.dataset.p && sheet) {
    setPath(data(), JSON.parse(t.dataset.p), t.type === 'number' ? Number(t.value) || 0 : t.value);
    refresh(); queueSave();
  }
});
document.addEventListener('submit', async (e) => {
  const f = e.target.closest('[data-form]'); if (!f) return;
  e.preventDefault();
  const v = Object.fromEntries(new FormData(f));
  try {
    switch (f.dataset.form) {
      case 'login': await api('POST', '/login', v); return route();
      case 'register': await api('POST', '/register', v); return route();
      case 'newcamp': { const c = await api('POST', '/campaigns', v); location.hash = '#/c/' + c.id; return; }
      case 'join': { const c = await api('POST', '/campaigns/join', v); location.hash = '#/c/' + c.id; return; }
      case 'newchar': {
        const ch = await api('POST', `/campaigns/${campCtx.id}/characters`, { name: v.name, isNpc: !!v.isNpc, template: v.template === '' ? undefined : Number(v.template) });
        location.hash = '#/ch/' + ch.id; return;
      }
    }
  } catch (err) { toast(err.message); }
});
document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v;
  try {
    if (a === 'authmode') return viewAuth(v);
    if (a === 'logout') { await api('POST', '/logout'); location.hash = '#/'; return route(); }
    if (a === 'copy') { await navigator.clipboard?.writeText(v); return toast('Código copiado'); }
    if (a === 'delcamp' && confirm('Excluir esta mesa e todas as fichas?')) { await api('DELETE', '/campaigns/' + campCtx.id); location.hash = '#/'; }
    if (a === 'kick' && confirm('Remover este jogador e as fichas dele da mesa?')) { await api('DELETE', `/campaigns/${campCtx.id}/members/${b.dataset.uid}`); route(); }
    if (a === 'leave' && confirm('Sair da mesa? Suas fichas serão excluídas.')) { await api('DELETE', `/campaigns/${campCtx.id}/members/${me.id}`); location.hash = '#/'; }
    if (!sheet) return;
    if (a === 'mode') { data().modo = v; clampResources(sheet.sys, data()); drawSheet(); queueSave(); }
    if (a === 'ab') useAbility(+v);
    if (a === 'free') freeRoll($('#fx').value);
    if (a === 'pe') { const at = sheet.pa = $('#pa').value; freeRoll(`dados(${at})#d20+mod(${at})+${norm(v)}`, 'Teste de ' + v + ' (' + at + ')'); }
    if (a === 'delchar' && confirm('Excluir esta ficha?')) { await api('DELETE', '/characters/' + sheet.ch.id); location.hash = '#/c/' + sheet.camp.id; }
  } catch (err) { toast(err.message); }
});
document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.dataset.act === 'vis') { await api('PATCH', '/campaigns/' + campCtx.id, { sheetsVisible: t.checked }); toast('Opção salva'); }
    if (t.dataset.act === 'role') { await api('PATCH', `/campaigns/${campCtx.id}/members/${t.dataset.uid}`, { role: t.value }); toast('Papel atualizado'); route(); }
  } catch (err) { toast(err.message); route(); }
});
document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'fx') freeRoll(e.target.value); });

route();

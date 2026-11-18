import { run, norm, fmtRoll, natural } from '/shared/engine.js';
import { scopeFor, resourceMax, clampResources, rollAbility } from '/shared/sheet.js';

/* ==========================================================================
   Constants & Utilities
   ========================================================================== */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&', '<': '<', '>': '>', '"': '"', "'": "'" }[c]));

let me = null;
const sysCache = {};
let gsap = null;
let prefersReducedMotion = false;

/* ==========================================================================
   Toast System
   ========================================================================== */
function toast(message, type = 'info', duration = 3500) {
  const container = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.innerHTML = `
    <span class="toast-message">${esc(message)}</span>
    <button class="toast-close" aria-label="Fechar">&times;</button>
  `;
  el.querySelector('.toast-close').addEventListener('click', () => dismissToast(el));
  container.appendChild(el);
  setTimeout(() => dismissToast(el), duration);
  return el;
}
function dismissToast(el) {
  el.classList.add('leaving');
  el.addEventListener('transitionend', () => el.remove(), { once: true });
}

/* ==========================================================================
   Modal System
   ========================================================================== */
function openModal({ title, body, actions = [], size = 'md' }) {
  return new Promise((resolve) => {
    const root = $('#modal-root');
    root.hidden = false;
    const overlay = document.createElement('div');
    overlay.className = 'modal-overlay';
    overlay.innerHTML = `
      <div class="modal" role="document">
        <div class="modal-header">
          <h2 class="modal-title" id="modal-title">${esc(title)}</h2>
          <button class="modal-close" aria-label="Fechar">&times;</button>
        </div>
        <div class="modal-body">${body}</div>
        <div class="modal-footer"></div>
      </div>
    `;
    const modal = overlay.querySelector('.modal');
    const footer = overlay.querySelector('.modal-footer');
    const closeBtn = overlay.querySelector('.modal-close');

    actions.forEach(({ label, variant = 'ghost', onClick, autoClose = true }) => {
      const btn = document.createElement('button');
      btn.className = `btn btn-${variant}`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        if (autoClose) closeModal(overlay);
        onClick?.(resolve);
      });
      footer.appendChild(btn);
    });

    const close = () => {
      overlay.classList.add('fade-out');
      overlay.addEventListener('transitionend', () => {
        overlay.remove();
        if (!root.querySelector('.modal-overlay')) root.hidden = true;
        resolve({ cancelled: true });
      }, { once: true });
    };
    closeBtn.addEventListener('click', close);
    overlay.addEventListener('click', (e) => { if (e.target === overlay) close(); });
    document.addEventListener('keydown', function escHandler(e) { if (e.key === 'Escape') { close(); document.removeEventListener('keydown', escHandler); } });

    root.appendChild(overlay);
    requestAnimationFrame(() => overlay.style.opacity = '1');
  });
}
function closeModal(overlay) {
  overlay.style.opacity = '0';
  overlay.addEventListener('transitionend', () => overlay.remove(), { once: true });
}

/* ==========================================================================
   API Layer
   ========================================================================== */
async function api(method, path, body) {
  const res = await fetch('/api' + path, { method, headers: { 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const j = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(j.error || 'Erro ' + res.status); e.status = res.status; throw e; }
  return j;
}
const getSystem = async (id) => (sysCache[id] ||= await api('GET', '/systems/' + id));
const view = (html) => { $('#main').innerHTML = html; };

/* ==========================================================================
   Animation Helpers
   ========================================================================== */
async function loadGSAP() {
  if (gsap) return gsap;
  prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (prefersReducedMotion) return { to: (el, props) => Object.assign(el.style, props), from: (el, props) => Object.assign(el.style, props), killTweensOf: () => {} };
  const mod = await import('https://cdn.jsdelivr.net/npm/gsap@3.12.5/+esm');
  gsap = mod.gsap;
  return gsap;
}

function animateEntrance(elements, stagger = 0.05) {
  if (prefersReducedMotion || !gsap) { elements.forEach(el => el.style.opacity = '1'); return; }
  gsap.from(elements, { opacity: 0, y: 20, duration: 0.4, stagger, ease: 'power1.out' });
}

function animateDiceRoll(button, result, isCrit = false) {
  if (prefersReducedMotion || !gsap) return;
  const tl = gsap.timeline();
  tl.to(button, { scale: 0.95, duration: 0.05 })
    .to(button, { scale: 1.1, duration: 0.15, ease: 'elastic.out(1, 0.5)' })
    .to(button, { scale: 1, duration: 0.1 });
  if (isCrit) {
    tl.to('body', { backgroundColor: 'rgba(244, 63, 94, 0.1)', duration: 0.1, yoyo: true, repeat: 3 }, 0);
  }
}

function animateResourceChange(barFill, newWidth) {
  if (prefersReducedMotion || !gsap) { barFill.style.width = newWidth; return; }
  gsap.to(barFill, { width: newWidth, duration: 0.6, ease: 'power2.out' });
}

function animateLogEntry(entry) {
  if (prefersReducedMotion || !gsap) return;
  gsap.from(entry, { opacity: 0, y: -10, duration: 0.3, ease: 'power1.out' });
}

/* ==========================================================================
   Routing
   ========================================================================== */
let sheet = null;
let campCtx = null;

async function route() {
  if (sheet?.dirty) await saveSheet();
  sheet = null;
  try {
    me = await api('GET', '/me');
    updateUserMenu();
    if (!me) return viewAuth();
    const h = location.hash;
    let m;
    if ((m = /^#\/c\/(\d+)$/.exec(h))) return await viewCampaign(+m[1]);
    if ((m = /^#\/ch\/(\d+)$/.exec(h))) return await viewSheet(+m[1]);
    return await viewHome();
  } catch (e) {
    if (e.status === 404) { toast(e.message, 'warning'); location.hash = '#/'; return; }
    view(`<div class="card" style="max-width: 600px; margin: 100px auto; text-align: center;"><h2>Erro</h2><p class="text-destructive">${esc(e.message)}</p></div>`);
  }
}
addEventListener('hashchange', route);

/* ==========================================================================
   User Menu
   ========================================================================== */
function updateUserMenu() {
  const container = $('#who');
  if (!me) { container.innerHTML = ''; return; }
  container.innerHTML = `
    <span class="user-name" title="${esc(me.name)}">${esc(me.name)}</span>
    <button class="btn btn-subtle btn-sm" data-act="logout" aria-label="Sair">Sair</button>
  `;
}

/* ==========================================================================
   Auth Views
   ========================================================================== */
function viewAuth(mode = 'login') {
  const reg = mode === 'register';
  view(`
    <div class="auth-page">
      <div class="card auth-card" data-enter>
        <svg class="auth-icon" viewBox="0 0 32 32" fill="none" aria-hidden="true"><path d="M4 10a2 2 0 0 1 2-2h20a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V10Z" stroke="currentColor" stroke-width="2"/><path d="M10 14h12M10 18h8M10 22h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>
        <h1 class="auth-title">${reg ? 'Criar conta' : 'Entrar'}</h1>
        <p class="auth-subtitle">${reg ? 'Junte-se à sua mesa de RPG' : 'Acesse suas campanhas e fichas'}</p>
        <form class="auth-form" data-form="${mode}">
          ${reg ? '<div class="form-group"><label class="form-label" for="name">Nome <span class="required">*</span></label><input class="form-input" id="name" name="name" placeholder="Seu nome" required maxlength="60" autocomplete="name"></div>' : ''}
          <div class="form-group"><label class="form-label" for="email">E-mail <span class="required">*</span></label><input class="form-input" id="email" name="email" type="email" placeholder="seu@email.com" required autocomplete="${reg ? 'email' : 'username'}"></div>
          <div class="form-group"><label class="form-label" for="password">Senha <span class="required">*</span></label><input class="form-input" id="password" name="password" type="password" placeholder="${reg ? 'Mínimo 8 caracteres' : 'Sua senha'}" required autocomplete="${reg ? 'new-password' : 'current-password'}"></div>
          <button type="submit" class="btn btn-solid btn-lg btn-full">${reg ? 'Criar conta' : 'Entrar'}</button>
        </form>
        <div class="auth-switch">
          ${reg ? 'Já tem conta? ' : 'Não tem conta? '}
          <button type="button" class="btn btn-subtle" data-act="authmode" data-v="${reg ? 'login' : 'register'}">${reg ? 'Entrar' : 'Criar conta'}</button>
        </div>
      </div>
    </div>
  `);
  requestAnimationFrame(() => animateEntrance([$('.auth-card')]));
}

/* ==========================================================================
   Home / Dashboard
   ========================================================================== */
async function viewHome() {
  const [camps, systems] = await Promise.all([api('GET', '/campaigns'), api('GET', '/systems')]);
  view(`
    <div class="wrap">
      <header class="dashboard-header" data-enter>
        <div>
          <h1 class="dashboard-title">Minhas Mesas</h1>
          <p class="dashboard-subtitle">${camps.length ? `${camps.length} mesa${camps.length > 1 ? 's' : ''} ativa${camps.length > 1 ? 's' : ''}` : 'Nenhuma mesa ainda'}</p>
        </div>
        <div class="dashboard-actions">
          <button class="btn btn-solid" data-form-toggle="newcamp">Nova Mesa</button>
        </div>
      </header>

      <section class="section" data-enter>
        <div class="section-header"><h2 class="section-title">Campanhas</h2></div>
        ${camps.length ? `
          <div class="campaign-grid">
            ${camps.map(c => `
              <article class="card campaign-card card-interactive" data-campaign="${c.id}">
                <header class="campaign-card-header">
                  <h3 class="campaign-card-name">${esc(c.name)}</h3>
                  <span class="campaign-card-role ${c.role}">${c.role === 'gm' ? 'Mestre' : 'Jogador'}</span>
                </header>
                <p class="campaign-card-system">${esc(c.systemId)}</p>
                <div class="campaign-card-meta">
                  <span>${c.role === 'gm' ? '👑' : '🎲'} ${c.role === 'gm' ? 'Você é o Mestre' : 'Você é Jogador'}</span>
                </div>
                <footer class="campaign-card-actions">
                  <button class="btn btn-ghost btn-sm flex-1" data-act="enter" data-id="${c.id}">Entrar</button>
                </footer>
              </article>
            `).join('')}
          </div>
        ` : `
          <div class="empty-state" data-enter>
            <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2m-6 9l2 2 4-4"/></svg>
            <h3 class="empty-state-title">Nenhuma mesa ainda</h3>
            <p class="empty-state-description">Crie sua primeira mesa ou entre com um código de convite para começar a jogar.</p>
            <button class="btn btn-solid" data-form-toggle="newcamp">Criar Mesa</button>
          </div>
        `}
      </section>

      <div class="g" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(320px, 1fr)); gap: var(--space-6);">
        <form class="card" data-form="newcamp" id="form-newcamp" style="display: none;" data-enter>
          <div class="card-header"><h2 class="card-title">Criar Mesa</h2></div>
          <p style="color: var(--color-foreground-muted); margin-bottom: var(--space-6);">Você será o Mestre desta mesa.</p>
          <div class="form-group"><label class="form-label" for="camp-name">Nome da Mesa <span class="required">*</span></label><input class="form-input" id="camp-name" name="name" placeholder="Ex: Campanha de Sete Estações" required maxlength="80"></div>
          <div class="form-group"><label class="form-label" for="camp-system">Sistema <span class="required">*</span></label><select class="form-select" id="camp-system" name="systemId" required>${systems.map(s => `<option value="${esc(s.id)}">${esc(s.nome)}</option>`).join('')}</select></div>
          <div class="flex gap-3"><button type="submit" class="btn btn-solid btn-full">Criar Mesa</button><button type="button" class="btn btn-ghost btn-full" data-form-cancel="newcamp">Cancelar</button></div>
        </form>

        <form class="card" data-form="join" id="form-join" style="display: none;" data-enter>
          <div class="card-header"><h2 class="card-title">Entrar com Convite</h2></div>
          <p style="color: var(--color-foreground-muted); margin-bottom: var(--space-6);">Use o código de convite fornecido pelo Mestre.</p>
          <div class="form-group"><label class="form-label" for="join-code">Código de Convite <span class="required">*</span></label><input class="form-input" id="join-code" name="code" placeholder="A7K9M2P4" required maxlength="8" style="text-transform: uppercase" autocomplete="off"></div>
          <div class="flex gap-3"><button type="submit" class="btn btn-solid btn-full">Entrar na Mesa</button><button type="button" class="btn btn-ghost btn-full" data-form-cancel="join">Cancelar</button></div>
        </form>
      </div>
    </div>
  `);
  requestAnimationFrame(() => animateEntrance($$('.dashboard-header, .section, [data-enter]'), 0.1));
  setupFormToggles();
}

/* ==========================================================================
   Campaign View
   ========================================================================== */
async function viewCampaign(id) {
  const [c, chars] = await Promise.all([api('GET', '/campaigns/' + id), api('GET', `/campaigns/${id}/characters`)]);
  const sys = await getSystem(c.systemId);
  const gm = c.role === 'gm';
  const owner = (uid) => c.members.find((m) => m.id === uid)?.name || '?';
  const pcs = chars.filter((x) => !x.isNpc);
  const npcs = chars.filter((x) => x.isNpc);

  view(`
    <div class="wrap">
      <header class="dashboard-header" data-enter>
        <div class="flex items-center gap-4">
          <a href="#/" class="btn btn-subtle btn-icon" aria-label="Voltar às mesas" title="Voltar"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></a>
          <div>
            <h1 class="dashboard-title" style="margin: 0;">${esc(c.name)}</h1>
            <p class="dashboard-subtitle" style="margin: 0;">Sistema: ${esc(sys.nome)}</p>
          </div>
        </div>
        <div class="dashboard-actions">
          ${gm ? `<button class="btn btn-solid" data-act="newchar">Novo Personagem</button>` : ''}
        </div>
      </header>

      ${gm ? `
        <section class="section card" data-enter>
          <div class="card-header"><h2 class="card-title">Convite e Opções</h2></div>
          <div class="form-group">
            <label class="form-label">Código de Convite</label>
            <div class="flex gap-3">
              <code class="code flex-1" style="padding: var(--space-3) var(--space-4); background: var(--color-background); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-md); font-size: var(--text-xl); letter-spacing: 0.2em; display: flex; align-items: center;">${esc(c.inviteCode)}</code>
              <button class="btn btn-ghost" data-act="copy" data-v="${esc(c.inviteCode)}" aria-label="Copiar código"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path></svg></button>
            </div>
          </div>
          <div class="form-check" style="margin-top: var(--space-4);">
            <input type="checkbox" class="form-check-input" id="vis-toggle" data-act="vis" ${c.sheetsVisible ? 'checked' : ''}>
            <label class="form-check-label" for="vis-toggle">Jogadores podem ver as fichas uns dos outros (somente leitura)</label>
          </div>
          <button class="btn btn-destructive" data-act="delcamp" style="margin-top: var(--space-4);">Excluir Mesa</button>
        </section>
      ` : ''}

      <section class="section" data-enter>
        <div class="section-header"><h2 class="section-title">Personagens</h2></div>
        ${pcs.length ? `
          <div class="character-list">
            ${pcs.map(x => `
              <article class="character-item card-interactive" data-character="${x.id}">
                <div>
                  <div class="character-item-name">${esc(x.name)}</div>
                  <div class="character-item-meta">
                    <span class="character-item-owner">👤 ${esc(owner(x.ownerId))}</span>
                    <span class="character-item-role ${x.isNpc ? 'npc' : 'player'}">${x.isNpc ? 'NPC' : 'Jogador'}</span>
                  </div>
                </div>
                <div class="character-item-actions">
                  <a href="#/ch/${x.id}" class="btn btn-ghost btn-sm btn-icon" aria-label="Ver ficha de ${esc(x.name)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg></a>
                </div>
              </article>
            `).join('')}
          </div>
        ` : `
          <div class="empty-state" style="padding: var(--space-8);">
            <svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"></path><circle cx="9" cy="7" r="4"></circle><path d="M23 21v-2a4 4 0 0 0-3-3.87"></path><path d="M16 3.13a4 4 0 0 1 0 7.75"></path></svg>
            <h3 class="empty-state-title">Nenhum personagem</h3>
            <p class="empty-state-description">${gm ? 'Crie o primeiro personagem para esta mesa.' : 'Aguarde o Mestre criar personagens ou peça para criar o seu.'}</p>
            ${gm ? '<button class="btn btn-solid" data-act="newchar">Criar Personagem</button>' : ''}
          </div>
        `}
      </section>

      ${gm && npcs.length ? `
        <section class="section" data-enter>
          <div class="section-header"><h2 class="section-title">NPCs e Monstros</h2></div>
          <div class="character-list">
            ${npcs.map(x => `
              <article class="character-item card-interactive" data-character="${x.id}">
                <div>
                  <div class="character-item-name">${esc(x.name)}</div>
                  <div class="character-item-meta"><span class="character-item-role npc">NPC</span></div>
                </div>
                <div class="character-item-actions">
                  <a href="#/ch/${x.id}" class="btn btn-ghost btn-sm btn-icon" aria-label="Ver ficha de ${esc(x.name)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"></path><circle cx="12" cy="12" r="3"></circle></svg></a>
                </div>
              </article>
            `).join('')}
          </div>
        </section>
      ` : ''}

      ${gm ? `
        <section class="section card" data-enter>
          <div class="card-header"><h2 class="card-title">Membros</h2></div>
          <div class="table-container">
            <table class="table">
              <thead><tr><th>Nome</th><th>Papel</th><th>Ações</th></tr></thead>
              <tbody>
                ${c.members.map(m => `
                  <tr>
                    <td>${esc(m.name)}${m.id === me.id ? ' <span class="pill" style="font-size: var(--text-xs);">Você</span>' : ''}</td>
                    <td>${gm ? `<select class="form-select" data-act="role" data-uid="${m.id}" style="width: auto;"><option value="player" ${m.role === 'player' ? 'selected' : ''}>Jogador</option><option value="gm" ${m.role === 'gm' ? 'selected' : ''}>Mestre</option></select>` : (m.role === 'gm' ? '<span class="pill" style="background: rgba(124,58,237,0.2); color: var(--color-primary);">Mestre</span>' : '<span class="pill" style="background: rgba(34,197,94,0.2); color: var(--color-success);">Jogador</span>')}</td>
                    <td>
                      ${gm && m.id !== me.id ? `<button class="btn btn-destructive btn-sm btn-icon" data-act="kick" data-uid="${m.id}" aria-label="Remover ${esc(m.name)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>` : ''}
                      ${m.id === me.id ? `<button class="btn btn-ghost btn-sm" data-act="leave">Sair da Mesa</button>` : ''}
                    </td>
                  </tr>
                `).join('')}
              </tbody>
            </table>
          </div>
        </section>
      ` : ''}
    </div>
  `);
  campCtx = c;
  requestAnimationFrame(() => animateEntrance($$('.dashboard-header, .section'), 0.1));
}

/* ==========================================================================
   Character Sheet View
   ========================================================================== */
async function viewSheet(id) {
  const ch = await api('GET', '/characters/' + id);
  const camp = await api('GET', '/campaigns/' + ch.campaignId);
  const sys = await getSystem(camp.systemId);
  sheet = { ch, camp, sys, data: ch.data, canEdit: ch.canEdit, log: [], timer: null, status: '' };
  const d = sheet.data;
  d.bonus ||= {}; d.cur ||= {}; d.notas ??= '';
  clampResources(sys, d);
  drawSheet();
}
const data = () => sheet.data;

function drawSheet() {
  const { sys, ch, camp } = sheet, d = data(), m = d.modos[d.modo], ro = !sheet.canEdit;
  const modes = Object.keys(sys.modos);
  view(`
    <div class="wrap sheet-page">
      <header class="sheet-header" data-enter>
        <a href="#/c/${camp.id}" class="btn btn-subtle btn-icon" aria-label="Voltar à mesa"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M19 12H5M12 19l-7-7 7-7"/></svg></a>
        <input id="nm" class="sheet-name-input" value="${esc(ch.name)}" ${ro ? 'disabled' : ''} maxlength="80" aria-label="Nome do personagem">
        <div class="sheet-status">
          <span class="sheet-status-indicator ${sheet.dirty ? 'dirty' : ''}" aria-hidden="true"></span>
          <span id="st">${sheet.dirty ? 'Alterações não salvas' : sheet.status || 'Salvo'}</span>
        </div>
      </header>

      ${ro ? '<p class="text-center text-muted" style="padding: var(--space-4);">Somente leitura.</p>' : ''}

      <nav class="sheet-tabs" role="tablist" aria-label="Abas da ficha" data-enter>
        <button class="sheet-tab active" role="tab" aria-selected="true" data-panel="attributes" data-enter>Atributos</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="resources" data-enter>Recursos</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="abilities" data-enter>Ações</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="skills" data-enter>Perícias</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="spells" data-enter>Magias</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="story" data-enter>História</button>
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="notes" data-enter>Notas</button>
        ${sheet.camp.role === 'gm' ? `<button class="sheet-tab" role="tab" aria-selected="false" data-panel="map" data-enter>Mapa</button>` : ''}
      </nav>

      <!-- Atributos -->
      <section class="sheet-panel active" role="tabpanel" id="panel-attributes" data-enter>
        ${modes.length > 1 ? `
          <div class="mode-switcher" role="radiogroup" aria-label="Modo do personagem" style="margin-bottom: var(--space-6);">
            ${modes.map(k => `<button class="mode-btn ${k === d.modo ? 'active' : ''}" role="radio" aria-checked="${k === d.modo}" data-act="mode" data-v="${esc(k)}">${esc(sys.modos[k].nome)}</button>`).join('')}
          </div>
        ` : ''}
        <div class="stat-grid" data-enter>
          ${sys.atributos.map(a => {
            const val = m.attrs[a] || 0;
            const mod = run('mod(x)', { vars: { x: Number(val) }, formulas: sys.formulas }).v;
            const dados = run('dados(x)', { vars: { x: Number(val) }, formulas: sys.formulas }).v;
            return `
              <div class="stat-block">
                <div class="stat-block-name">${esc(a)}</div>
                <div class="stat-block-value">${inp(['modos', d.modo, 'attrs', a], val)}</div>
                <div class="stat-block-mod ${mod > 0 ? 'positive' : mod < 0 ? 'negative' : 'zero'}">${mod >= 0 ? '+' : ''}${mod}</div>
                <div class="stat-block-dados">${dados} dados</div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Recursos -->
      <section class="sheet-panel" role="tabpanel" id="panel-resources" data-enter>
        <div class="grid grid-cols-3" data-enter>
          ${Object.keys(sys.recursos).map(k => {
            const max = resourceMax(sys, d, k);
            const cur = d.cur[k] ?? max;
            const pct = max > 0 ? Math.round((cur / max) * 100) : 0;
            const low = max > 0 && cur / max <= 0.25;
            return `
              <div class="resource-bar resource-bar-${k.toLowerCase()} ${low ? 'resource-bar-low' : ''}">
                <div class="resource-bar-header">
                  <span class="resource-bar-label">${esc(k)}</span>
                  <span class="resource-bar-value">${inp(['cur', k], cur)} / ${sys.recursos[k].max ? `<span data-calc="max:${esc(k)}">${max}</span>` : inp(['modos', d.modo, 'max', k], (m.max || {})[k] ?? 0)}</span>
                </div>
                <div class="resource-bar-track" role="progressbar" aria-valuenow="${cur}" aria-valuemin="0" aria-valuemax="${max}" aria-label="${k}: ${cur} de ${max}">
                  <div class="resource-bar-fill" style="width: ${pct}%"></div>
                </div>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Ações/Habilidades -->
      <section class="sheet-panel" role="tabpanel" id="panel-abilities" data-enter>
        <div style="display: flex; flex-direction: column; gap: var(--space-4);">
          ${(sys.habilidades || []).map((a, i) => `
            <article class="card ability-card" data-enter style="transition-delay: ${i * 50}ms">
              <header class="ability-card-header">
                <h3 class="ability-card-name">${esc(a.nome)}</h3>
                ${a.custo ? `<div class="ability-card-cost">${Object.entries(a.custo).map(([k, v]) => `<span class="cost-item">${v} ${k}</span>`).join('')}</div>` : ''}
              </header>
              <div class="ability-card-formula">${esc(a.acerto)}</div>
              <div class="ability-card-bonus">
                <label for="bonus-${i}">Bônus</label>
                ${inp(['bonus', a.nome], d.bonus[a.nome] ?? a.bonusPadrao ?? 0, 'number', 'id="bonus-' + i + '" style="width: 70px; text-align: center;"')}
              </div>
              <footer class="ability-card-actions">
                <button class="btn btn-accent btn-full" data-act="ab" data-v="${i}" ${ro ? 'disabled' : ''}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 12a6 6 0 0 0-6-6 6 6 0 0 0-6 6 6 6 0 0 0 6 6 6 6 0 0 0 6-6"></path><path d="M12 6v6l4 2"></path></svg> ${a.custo ? 'Usar' : 'Rolar'}</button>
              </footer>
            </article>
          `).join('') || '<div class="empty-state" style="padding: var(--space-8);"><svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg><h3 class="empty-state-title">Sem ações</h3><p class="empty-state-description">Este sistema não define habilidades.</p></div>'}
        </div>
        <div class="card" style="margin-top: var(--space-6);" data-enter>
          <h3 class="card-title" style="margin-bottom: var(--space-4);">Rolagem Livre</h3>
          <div class="dice-roller">
            <div class="dice-roller-input form-group" style="margin: 0; flex: 1;">
              <input id="fx" class="form-input" placeholder="ex.: 2#d20+mod(FOR)+Espadas" aria-label="Fórmula de rolagem">
            </div>
            <button class="btn btn-solid" data-act="free" aria-label="Rolar dados"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 12a6 6 0 0 0-6-6 6 6 0 0 0-6 6 6 6 0 0 0 6 6 6 6 0 0 0 6-6"></path><path d="M12 6v6l4 2"></path></svg> Rolar</button>
          </div>
        </div>
        <div class="card" style="margin-top: var(--space-6);" data-enter>
          <div class="card-header"><h3 class="card-title">Histórico de Rolagens</h3></div>
          <div class="log-container" id="log" role="log" aria-live="polite" aria-label="Histórico de rolagens"></div>
        </div>
      </section>

      <!-- Perícias -->
      <section class="sheet-panel" role="tabpanel" id="panel-skills" data-enter>
        <div style="display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: var(--space-3); margin-bottom: var(--space-4);">
          <div class="flex items-center gap-3">
            <label class="form-label" for="pa" style="margin: 0;">Teste com o atributo:</label>
            <select id="pa" class="form-select" style="width: auto;">${sys.atributos.map(a => `<option ${a === sheet.pa ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
          </div>
          <div class="xp-display" style="display: flex; align-items: center; gap: var(--space-3); padding: var(--space-2) var(--space-4); background: var(--color-surface); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-md); font-family: var(--font-mono);">
            <span style="color: var(--color-foreground-muted);">XP Disponível:</span>
            <span id="xp-value" style="font-size: var(--text-lg); font-weight: bold; color: var(--color-primary);">${d.xp || 0}</span>
            <span style="color: var(--color-foreground-subtle); font-size: var(--text-xs);">(gasto ao upar perícias)</span>
          </div>
        </div>

        ${sys.periciaCustos ? `
        <div class="skill-upgrade-info" style="margin-bottom: var(--space-4); padding: var(--space-3); background: var(--color-background); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-md); font-size: var(--text-sm);">
          <strong>Sistema de Progressão:</strong>
          Custo = <code>${esc(sys.periciaCustos.formula)}</code>
          (nível = próximo nível) |
          Nível máximo: ${sys.periciaCustos.maxNivel} |
          ${Object.keys(sys.periciaCustos.preRequisitos || {}).length ? 'Pré-requisitos ativos' : 'Sem pré-requisitos'}
        </div>
        ` : ''}

        <div class="skill-grid" data-enter>
          ${Object.keys(d.pericias).map(k => {
            const current = d.pericias[k] || 0;
            const costCfg = sys.periciaCustos || { formula: 'nivel * 10', maxNivel: 10, preRequisitos: {} };
            const nextLevel = current + 1;
            let cost = nextLevel * 10;
            try { cost = Math.floor(new Function('nivel', `return ${costCfg.formula}`)(nextLevel)); } catch { cost = nextLevel * 10; }
            const canAfford = (d.xp || 0) >= cost;
            const atMax = current >= costCfg.maxNivel;
            const preReq = costCfg.preRequisitos?.[k];
            const preReqMet = preReq ? Object.entries(preReq).every(([s, lvl]) => (d.pericias[s] || 0) >= lvl) : true;
            const preReqText = preReq ? Object.entries(preReq).map(([s, lvl]) => `${s} ${lvl}+`).join(', ') : '';
            const disabled = ro || atMax || !canAfford || !preReqMet;

            return `
              <div class="skill-item skill-upgrade-item" data-skill="${esc(k)}" style="position: relative; ${atMax ? 'opacity: 0.6;' : ''}">
                <div class="skill-main">
                  <span class="skill-item-name">${esc(k)}${preReqText ? ` <span class="skill-prereq" title="Pré-requisito: ${preReqText}" style="font-size: var(--text-xs); color: var(--color-foreground-subtle);">⟳</span>` : ''}</span>
                  <span class="skill-item-value" style="font-size: var(--text-xl);">${current}</span>
                  <span class="skill-item-max" style="font-size: var(--text-xs); color: var(--color-foreground-subtle);">/${costCfg.maxNivel}</span>
                </div>
                <div class="skill-cost" style="display: flex; align-items: center; gap: var(--space-2); margin-left: auto; flex-wrap: wrap;">
                  ${!atMax ? `
                    <span class="skill-cost-text" style="font-size: var(--text-xs); color: ${canAfford && preReqMet ? 'var(--color-success)' : 'var(--color-destructive)'}; white-space: nowrap;">
                      ${canAfford && preReqMet ? '⬆' : '⬇'} ${cost} XP
                    </span>
                    <button class="btn btn-accent btn-sm skill-buy-btn" data-act="skill-buy" data-v="${esc(k)}" ${disabled ? 'disabled' : ''} title="${atMax ? 'Nível máximo' : !preReqMet ? `Requer: ${preReqText}` : !canAfford ? `XP insuficiente (tem ${d.xp || 0})` : 'Comprar próximo nível'}">
                      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 5v14M5 12h14"></path></svg>
                    </button>
                  ` : '<span class="skill-maxed" style="font-size: var(--text-xs); color: var(--color-success); font-weight: bold;">MÁX</span>'}
                </div>
                <button class="skill-item-roll" data-act="pe" data-v="${esc(k)}" ${ro ? 'disabled' : ''} aria-label="Rolar ${esc(k)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 12a6 6 0 0 0-6-6 6 6 0 0 0-6 6 6 6 0 0 0 6 6 6 6 0 0 0 6-6"></path><path d="M12 6v6l4 2"></path></svg></button>
              </div>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Notas -->
      <section class="sheet-panel" role="tabpanel" id="panel-notes" data-enter>
        <div class="form-group">
          <label class="form-label" for="notes">Notas do Personagem</label>
          <textarea id="notes" class="form-textarea" data-p='["notas"]' ${ro ? 'disabled' : ''} rows="12" placeholder="Anotações livres...">${esc(d.notas)}</textarea>
        </div>
      </section>

      <!-- Magias -->
      <section class="sheet-panel" role="tabpanel" id="panel-spells" data-enter>
        <div id="spells-panel"></div>
      </section>

      <!-- História/Diário -->
      <section class="sheet-panel" role="tabpanel" id="panel-story" data-enter>
        <div class="form-group">
          <label class="form-label" for="storyNotes">Diário de Aventuras <span style="font-weight: normal; color: var(--color-foreground-muted); font-size: var(--text-xs);">(Markdown suportado, use [[link]] para referências)</span></label>
          <div class="markdown-toolbar" style="display: flex; gap: var(--space-1); margin-bottom: var(--space-2); flex-wrap: wrap;">
            <button type="button" class="btn btn-ghost btn-sm" data-md="bold" title="Negrito"><b>B</b></button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="italic" title="Itálico"><i>I</i></button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="header" title="Título">H</button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="list" title="Lista">•</button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="link" title="Link wiki [[...]]">[[ ]]</button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="hr" title="Linha horizontal">—</button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="code" title="Código inline">&#96;</button>
            <button type="button" class="btn btn-ghost btn-sm" data-md="blockquote" title="Citação">❝</button>
          </div>
          <textarea id="storyNotes" class="form-textarea" data-p='["storyNotes"]' ${ro ? 'disabled' : ''} rows="18" placeholder="Registre sua jornada...&#10;&#10;# Sessão 1&#10;Encontramos o velho ermita na caverna...&#10;&#10;## NPCs Importantes&#10;- [[Mestre Thalos]] - Mago ancião&#10;- [[Guilda dos Ladrões]]&#10;&#10;## Missões&#10;- [ ] Encontrar a Espada da Luz&#10;- [x] Entregar a carta ao Rei">${esc(d.storyNotes || '')}</textarea>
          <div id="storyPreview" class="markdown-preview" style="display: none; margin-top: var(--space-4); padding: var(--space-4); background: var(--color-surface); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-lg); max-height: 400px; overflow-y: auto;"></div>
          <div class="flex gap-2" style="margin-top: var(--space-3);">
            <button class="btn btn-subtle btn-sm" id="toggleStoryPreview" type="button">Visualizar</button>
            <span class="text-xs text-muted" style="align-self: center;">Dica: Use [[Nome]] para criar referências rápidas a NPCs, lugares e itens</span>
          </div>
        </div>
      </section>

      <!-- Mapa (GM only) -->
      <section class="sheet-panel" role="tabpanel" id="panel-map" data-enter>
        <div id="map-panel"></div>
      </section>

      ${ro ? '' : `<button class="btn btn-destructive" data-act="delchar" style="margin-top: var(--space-6); width: 100%;">Excluir Ficha</button>`}
    </div>
  `);
  refreshSheet();
  drawLog();
  setStatus('');
  setupSheetTabs();
  requestAnimationFrame(() => animateEntrance($$('.sheet-header, .sheet-tabs, .sheet-panel.active, [data-enter]'), 0.05));
}

function setupSheetTabs() {
  $$('.sheet-tab').forEach(btn => {
    btn.addEventListener('click', async () => {
      $$('.sheet-tab').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
      $$('.sheet-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      const panel = $(`#panel-${btn.dataset.panel}`);
      panel.classList.add('active');
      animateEntrance([panel]);

      // Load panel-specific content
      if (btn.dataset.panel === 'spells') {
        await loadSpellsPanel();
      } else if (btn.dataset.panel === 'story') {
        setupStoryNotes();
      } else if (btn.dataset.panel === 'map') {
        await loadMapPanel();
      }
    });
  });
}

/* ==========================================================================
   Sheet Helpers
   ========================================================================== */
const inp = (path, val, type = 'number', extra = '') =>
  `<input type="${type}" value="${esc(val)}" data-p="${esc(JSON.stringify(path))}" ${sheet.canEdit ? '' : 'disabled'} ${extra}>`;

function refreshSheet() {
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
      const bar = document.querySelector(`.resource-bar-${k.toLowerCase()} .resource-bar-fill`);
      const valEl = document.querySelector(`.resource-bar-${k.toLowerCase()} .resource-bar-value`);
      if (i && Number(i.value) !== d.cur[k]) i.value = d.cur[k];
      if (bar) {
        const max = resourceMax(sys, d, k);
        const pct = max > 0 ? Math.round((d.cur[k] / max) * 100) : 0;
        animateResourceChange(bar, `${pct}%`);
      }
      if (valEl) {
        const max = resourceMax(sys, d, k);
        valEl.innerHTML = `${inp(['cur', k], d.cur[k])} / ${sys.recursos[k].max ? `<span data-calc="max:${esc(k)}">${max}</span>` : inp(['modos', d.modo, 'max', k], (d.modos[d.modo].max || {})[k] ?? 0)}`;
      }
    }
    // Update low state
    for (const k in sys.recursos) {
      const max = resourceMax(sys, d, k);
      const bar = document.querySelector(`.resource-bar-${k.toLowerCase()}`);
      if (bar) bar.classList.toggle('resource-bar-low', max > 0 && d.cur[k] / max <= 0.25);
    }
    // Update XP display in skills panel
    const xpEl = $('#xp-value');
    if (xpEl) xpEl.textContent = d.xp || 0;
  } catch (e) { toast('Fórmula do sistema inválida: ' + e.message, 'error'); }
}

function drawLog() {
  const el = $('#log'); if (!el) return;
  el.innerHTML = sheet.log.map(l => `
    <div class="log-entry" role="listitem">
      <div class="log-entry-header">
        <span class="log-entry-title ${l.crit ? 'crit' : ''}">${esc(l.t)}</span>
        ${l.err ? '<span class="log-entry-meta text-destructive">Erro</span>' : ''}
      </div>
      ${l.lines.map(x => `<div class="log-entry-rolls">${x}</div>`).join('')}
    </div>
  `).join('');
  $$('#log .log-entry').forEach(animateLogEntry);
}
function addLog(t, lines, err = false, crit = false) {
  sheet.log.unshift({ t, lines, err, crit });
  sheet.log.length = Math.min(sheet.log.length, 30);
  drawLog();
}
const rolls = (rs) => rs.map(r => esc(fmtRoll(r))).join(' · ');

function setStatus(s) { sheet.status = s; const el = $('#st'); if (el) el.textContent = s; }

function queueSave() {
  if (!sheet.canEdit) return;
  sheet.dirty = true;
  setStatus('Alterações não salvas…');
  clearTimeout(sheet.timer);
  sheet.timer = setTimeout(saveSheet, 700);
}
async function saveSheet() {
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
    if (e.status === 409) toast(e.message, 'error');
  }
}
addEventListener('beforeunload', (e) => { if (sheet?.dirty && sheet.canEdit) { e.preventDefault(); } });

/* ==========================================================================
   Sheet Actions
   ========================================================================== */
function useAbility(i) {
  const { sys } = sheet, d = data(), ab = sys.habilidades[i];
  const btn = $(`[data-act="ab"][data-v="${i}"]`);
  try {
    const r = rollAbility(sys, d, ab);
    if (r.error) return addLog(ab.nome, [esc(r.error)], true);
    for (const k in r.cost) d.cur[k] -= r.cost[k];
    const isCrit = r.crit;
    addLog(ab.nome, [
      `Acerto: <b>${r.hit.v}</b> · ${rolls(r.hit.rolls)} (natural ${r.nat}, crítico ≥ ${r.limit})`,
      `${isCrit ? '<span class="crit">⚡ CRÍTICO</span> ' : ''}Dano: <b>${r.dmg.v}</b> · ${rolls(r.dmg.rolls)}`
    ], false, isCrit);
    if (btn) animateDiceRoll(btn, r.hit.v, isCrit);
    refreshSheet(); queueSave();
  } catch (e) { addLog(ab.nome, [esc(e.message)], true); }
}

function freeRoll(expr, title) {
  const btn = $('#fx').nextElementSibling;
  try { const r = run(expr, scopeFor(sheet.sys, data())); addLog(title || expr, [`= <b>${r.v}</b> · ${rolls(r.rolls)}`]); if (btn) animateDiceRoll(btn, r.v); }
  catch (e) { addLog(title || expr, [esc(e.message)], true); }
}

/* ==========================================================================
   Form Handling
   ========================================================================== */
function setPath(obj, path, val) { let o = obj; path.slice(0, -1).forEach(k => { o = o[k] ??= {}; }); o[path.at(-1)] = val; }

document.addEventListener('input', (e) => {
  const t = e.target;
  if (t.id === 'nm' && sheet) { sheet.ch.name = t.value; return queueSave(); }
  if (t.dataset.p && sheet) {
    setPath(data(), JSON.parse(t.dataset.p), t.type === 'number' ? Number(t.value) || 0 : t.value);
    refreshSheet(); queueSave();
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
  } catch (err) { toast(err.message, 'error'); }
});

document.addEventListener('click', async (e) => {
  const b = e.target.closest('button[data-act]'); if (!b) return;
  const a = b.dataset.act, v = b.dataset.v;
  try {
    if (a === 'authmode') return viewAuth(v);
    if (a === 'logout') { await api('POST', '/logout'); location.hash = '#/'; return route(); }
    if (a === 'copy') { await navigator.clipboard?.writeText(v); return toast('Código copiado', 'success'); }
    if (a === 'delcamp' && confirm('Excluir esta mesa e todas as fichas?')) { await api('DELETE', '/campaigns/' + campCtx.id); location.hash = '#/'; }
    if (a === 'kick' && confirm('Remover este jogador e as fichas dele da mesa?')) { await api('DELETE', `/campaigns/${campCtx.id}/members/${b.dataset.uid}`); route(); }
    if (a === 'leave' && confirm('Sair da mesa? Suas fichas serão excluídas.')) { await api('DELETE', `/campaigns/${campCtx.id}/members/${me.id}`); location.hash = '#/'; }
    if (!sheet) return;
    if (a === 'mode') { data().modo = v; clampResources(sheet.sys, data()); drawSheet(); queueSave(); }
    if (a === 'ab') useAbility(+v);
    if (a === 'free') freeRoll($('#fx').value);
    if (a === 'pe') { const at = sheet.pa = $('#pa').value; freeRoll(`dados(${at})#d20+mod(${at})+${norm(v)}`, 'Teste de ' + v + ' (' + at + ')'); }
    if (a === 'delchar' && confirm('Excluir esta ficha?')) { await api('DELETE', '/characters/' + sheet.ch.id); location.hash = '#/c/' + sheet.camp.id; }
    if (a === 'enter') { location.hash = '#/c/' + v; }
    if (a === 'newchar') { showNewCharForm(); }

    // Spell actions
    if (a === 'spell-new') { openSpellModal(); }
    if (a === 'spell-edit') { openSpellModal(Number(v)); }
    if (a === 'spell-del' && confirm('Excluir esta magia da biblioteca?')) { await api('DELETE', `/spells/${v}`); loadSpellsPanel(); }
    if (a === 'spell-learn') {
      await api('POST', `/characters/${sheet.ch.id}/spells`, { spellId: Number(v) });
      toast('Magia aprendida!', 'success');
      loadSpellsPanel();
    }
    if (a === 'skill-buy') {
      try {
        await api('POST', `/characters/${sheet.ch.id}/skills/buy`, { skillName: v });
        toast('Perícia melhorada!', 'success');
        drawSheet(); // Redraw to update XP and skill levels
      } catch (err) { toast(err.message, 'error'); }
    }
  } catch (err) { toast(err.message, 'error'); }
});

document.addEventListener('change', async (e) => {
  const t = e.target;
  try {
    if (t.dataset.act === 'vis') { await api('PATCH', '/campaigns/' + campCtx.id, { sheetsVisible: t.checked }); toast('Opção salva', 'success'); }
    if (t.dataset.act === 'role') { await api('PATCH', `/campaigns/${campCtx.id}/members/${t.dataset.uid}`, { role: t.value }); toast('Papel atualizado', 'success'); route(); }
  } catch (err) { toast(err.message, 'error'); route(); }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.id === 'fx') freeRoll(e.target.value); });

/* ==========================================================================
   Spells Panel (Magias)
   ========================================================================== */
async function loadSpellsPanel() {
  const el = $('#spells-panel'); if (!el) return;
  const isGM = sheet.camp.role === 'gm';
  const [campSpells, charSpells] = await Promise.all([
    api('GET', `/campaigns/${sheet.camp.id}/spells`),
    api('GET', `/characters/${sheet.ch.id}/spells`)
  ]);
  const learnedIds = new Set(charSpells.map(s => s.spellId));

  el.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-4); flex-wrap: wrap; gap: var(--space-3);">
      <h3 class="card-title" style="margin: 0;">Biblioteca de Magias</h3>
      ${isGM ? `<button class="btn btn-solid btn-sm" data-act="spell-new">+ Nova Magia</button>` : ''}
    </div>
    <div class="form-group" style="margin-bottom: var(--space-4);">
      <input type="text" id="spell-search" class="form-input" placeholder="Buscar magias por nome, escola, círculo, tags...">
    </div>
    <div class="form-group" style="margin-bottom: var(--space-4);">
      <select id="spell-filter-circle" class="form-select" style="width: auto; display: inline-block; margin-right: var(--space-3);">
        <option value="">Todos os círculos</option>
        ${[...new Set(campSpells.map(s => s.data.circulo).filter(Boolean)).sort((a,b)=>a-b)].map(c => `<option value="${c}">Círculo ${c}</option>`).join('')}
      </select>
      <select id="spell-filter-school" class="form-select" style="width: auto; display: inline-block;">
        <option value="">Todas as escolas</option>
        ${[...new Set(campSpells.map(s => s.data.escola).filter(Boolean)).sort()].map(e => `<option value="${esc(e)}">${esc(e)}</option>`).join('')}
      </select>
    </div>
    <div id="spells-list" class="spells-list" style="display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: var(--space-4);"></div>
    <div id="spell-modal-root"></div>
  `;

  function renderSpellsList() {
    const search = ($('#spell-search')?.value || '').toLowerCase();
    const circle = $('#spell-filter-circle')?.value;
    const school = $('#spell-filter-school')?.value;
    const list = $('#spells-list');

    const filtered = campSpells.filter(s => {
      const d = s.data;
      if (search && !s.name.toLowerCase().includes(search) && !(d.descricao || '').toLowerCase().includes(search) && !(d.tags || []).some(t => t.toLowerCase().includes(search))) return false;
      if (circle && d.circulo != circle) return false;
      if (school && d.escola !== school) return false;
      return true;
    });

    list.innerHTML = filtered.map(s => {
      const d = s.data;
      const learned = learnedIds.has(s.id);
      return `
        <article class="card spell-card ${learned ? 'learned' : ''}" data-spell-id="${s.id}" style="position: relative;">
          ${learned ? '<span class="spell-learned-badge" style="position: absolute; top: var(--space-2); right: var(--space-2); background: var(--color-success); color: var(--color-on-success); padding: 2px 8px; border-radius: var(--radius-full); font-size: var(--text-xs); font-weight: bold;">Aprendida</span>' : ''}
          <div class="spell-card-header">
            <h4 class="spell-card-name">${esc(s.name)}</h4>
            <span class="spell-card-circle ${d.ritual ? 'ritual' : ''}">Círculo ${d.circulo || '?'}</span>
          </div>
          <div class="spell-card-meta">
            <span class="spell-school">${esc(d.escola || '—')}</span>
            ${d.ritual ? '<span class="pill" style="background: rgba(124,58,237,0.2); color: var(--color-primary); font-size: var(--text-xs);">Ritual</span>' : ''}
            ${d.concentracao ? '<span class="pill" style="background: rgba(245,158,11,0.2); color: var(--color-warning); font-size: var(--text-xs);">Concentração</span>' : ''}
          </div>
          <div class="spell-card-details">
            <div><strong>Tempo:</strong> ${esc(d.tempo || '—')}</div>
            <div><strong>Alcance:</strong> ${esc(d.alcance || '—')}</div>
            <div><strong>Duração:</strong> ${esc(d.duracao || '—')}</div>
            <div><strong>Componentes:</strong> ${esc(d.componentes || '—')}</div>
          </div>
          <div class="spell-card-desc" style="margin-top: var(--space-3); font-size: var(--text-sm); color: var(--color-foreground-muted); line-height: 1.5;">${esc(d.descricao || '')}</div>
          ${d.upcast ? `<div class="spell-card-upcast" style="margin-top: var(--space-2); padding: var(--space-2); background: var(--color-background); border-radius: var(--radius-md); font-size: var(--text-xs); color: var(--color-primary);"><strong>Em Círculos Superiores:</strong> ${esc(d.upcast)}</div>` : ''}
          <div class="spell-card-actions" style="display: flex; gap: var(--space-2); margin-top: var(--space-3);">
            ${!learned && sheet.canEdit ? `<button class="btn btn-accent btn-sm flex-1" data-act="spell-learn" data-v="${s.id}"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"></path><polyline points="17 8 12 3 7 8"></polyline><line x1="12" y1="3" x2="12" y2="15"></line></svg> Aprender</button>` : ''}
            ${isGM ? `
              <button class="btn btn-ghost btn-sm" data-act="spell-edit" data-v="${s.id}" title="Editar"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"></path><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"></path></svg></button>
              <button class="btn btn-ghost btn-sm btn-destructive" data-act="spell-del" data-v="${s.id}" title="Excluir"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"></path></svg></button>
            ` : ''}
          </div>
        </article>
      `;
    }).join('') || '<div class="empty-state" style="grid-column: 1/-1; padding: var(--space-8);"><svg class="empty-state-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg><h3 class="empty-state-title">Nenhuma magia</h3><p class="empty-state-description">' + (isGM ? 'Crie a primeira magia para a biblioteca.' : 'Peça ao Mestre para adicionar magias.') + '</p>' + (isGM ? '<button class="btn btn-solid" data-act="spell-new">Criar Magia</button>' : '') + '</div>';
  }

  $('#spell-search')?.addEventListener('input', renderSpellsList);
  $('#spell-filter-circle')?.addEventListener('change', renderSpellsList);
  $('#spell-filter-school')?.addEventListener('change', renderSpellsList);
  renderSpellsList();
}

/* ==========================================================================
   Story Notes Markdown Preview
   ========================================================================== */
function setupStoryNotes() {
  const textarea = $('#storyNotes');
  const preview = $('#storyPreview');
  const toggleBtn = $('#toggleStoryPreview');
  if (!textarea || !preview || !toggleBtn) return;

  let showingPreview = false;

  function simpleMarkdown(text) {
    return text
      .replace(/^### (.*$)/gim, '<h3>$1</h3>')
      .replace(/^## (.*$)/gim, '<h2>$1</h2>')
      .replace(/^# (.*$)/gim, '<h1>$1</h1>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`(.+?)`/g, '<code>$1</code>')
      .replace(/\[\[(.+?)\]\]/g, '<a href="#" class="wiki-link" data-link="$1">[[$1]]</a>')
      .replace(/^\- \[ \] (.+)$/gim, '<label class="task-item"><input type="checkbox" disabled> $1</label>')
      .replace(/^\- \[x\] (.+)$/gim, '<label class="task-item"><input type="checkbox" checked disabled> $1</label>')
      .replace(/^\- (.+)$/gim, '<li>$1</li>')
      .replace(/(<li>.*<\/li>)/s, '<ul>$1</ul>')
      .replace(/^> (.+)$/gim, '<blockquote>$1</blockquote>')
      .replace(/^\-\-\-$/gim, '<hr>')
      .replace(/\n\n/g, '</p><p>')
      .replace(/\n/g, '<br>');
  }

  function updatePreview() {
    preview.innerHTML = '<div style="font-family: var(--font-ui); line-height: 1.7;">' + simpleMarkdown(textarea.value) + '</div>';
    // Add click handlers for wiki links
    $$('.wiki-link', preview).forEach(a => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        const link = a.dataset.link;
        // Could open a modal or navigate to a reference
        toast(`Referência: ${link} — funcionalidade de link interno em breve`, 'info');
      });
    });
  }

  toggleBtn.addEventListener('click', () => {
    showingPreview = !showingPreview;
    preview.style.display = showingPreview ? 'block' : 'none';
    textarea.style.display = showingPreview ? 'none' : 'block';
    toggleBtn.textContent = showingPreview ? 'Editar' : 'Visualizar';
    if (showingPreview) updatePreview();
  });

  // Markdown toolbar buttons
  $$('.markdown-toolbar button[data-md]').forEach(btn => {
    btn.addEventListener('click', () => {
      const action = btn.dataset.md;
      const start = textarea.selectionStart;
      const end = textarea.selectionEnd;
      const selected = textarea.value.substring(start, end);
      let before = '', after = '';

      switch (action) {
        case 'bold': before = '**'; after = '**'; break;
        case 'italic': before = '*'; after = '*'; break;
        case 'header': before = '# '; after = ''; break;
        case 'list': before = '- '; after = ''; break;
        case 'link': before = '[['; after = ']]'; break;
        case 'hr': before = '\n---\n'; after = ''; break;
        case 'code': before = '`'; after = '`'; break;
        case 'blockquote': before = '> '; after = ''; break;
      }

      const newText = textarea.value.substring(0, start) + before + selected + after + textarea.value.substring(end);
      textarea.value = newText;
      textarea.focus();
      textarea.setSelectionRange(start + before.length, start + before.length + selected.length);

      // Trigger input event for auto-save
      textarea.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });

  // Live preview update while typing (debounced)
  let previewTimer;
  textarea.addEventListener('input', () => {
    if (showingPreview) {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(updatePreview, 300);
    }
  });
}

/* ==========================================================================
   Map Panel (GM Only)
   ========================================================================== */
async function loadMapPanel() {
  const el = $('#map-panel'); if (!el) return;
  const isGM = sheet.camp.role === 'gm';
  if (!isGM) {
    el.innerHTML = '<p class="text-center text-muted" style="padding: var(--space-8);">Apenas o Mestre pode acessar o mapa.</p>';
    return;
  }

  const maps = await api('GET', `/campaigns/${sheet.camp.id}/maps`);
  const activeMapId = sheet.data.activeMapId || (maps[0]?.id || null);

  el.innerHTML = `
    <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: var(--space-4); flex-wrap: wrap; gap: var(--space-3);">
      <h3 class="card-title" style="margin: 0;">Mapa da Campanha</h3>
      <div class="flex gap-2">
        <button class="btn btn-solid btn-sm" data-act="map-new">+ Novo Mapa</button>
      </div>
    </div>
    ${maps.length > 1 ? `
      <div class="form-group" style="margin-bottom: var(--space-4);">
        <label class="form-label" style="margin-bottom: var(--space-2); display: block;">Mapa Ativo</label>
        <select id="map-selector" class="form-select" style="width: auto;">
          ${maps.map(m => `<option value="${m.id}" ${m.id === activeMapId ? 'selected' : ''}>${esc(m.name)}</option>`).join('')}
        </select>
      </div>
    ` : ''}
    <div id="map-canvas-container" style="position: relative; background: var(--color-surface); border: 1px solid var(--color-border-subtle); border-radius: var(--radius-lg); overflow: hidden; min-height: 500px;">
      <canvas id="map-canvas" style="display: block;"></canvas>
      <div id="map-toolbar" style="position: absolute; top: var(--space-3); left: var(--space-3); display: flex; gap: var(--space-1); background: rgba(10,10,21,0.9); backdrop-filter: blur(10px); padding: var(--space-2); border-radius: var(--radius-md); border: 1px solid var(--color-border-subtle); z-index: 10;">
        <button class="btn btn-ghost btn-sm btn-icon map-tool active" data-tool="pan" title="Mover (Espaço + Arrastar)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M18 11V6a2 2 0 0 0-2-2v0a2 2 0 0 0-2 2v0"></path><path d="M14 6 8 12 14 18"></path><path d="M6 13V18a2 2 0 0 0 2 2v0a2 2 0 0 0 2-2v0"></path><path d="M10 18 16 12 10 6"></path></svg></button>
        <button class="btn btn-ghost btn-sm btn-icon map-tool" data-tool="draw" title="Desenhar (D)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 19l7-7 3 3-7 7-3-3z"></path><path d="M18 13l-1.5-7.5"></path><path d="M2 2l10 10"></path></svg></button>
        <button class="btn btn-ghost btn-sm btn-icon map-tool" data-tool="erase" title="Apagar (E)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M20 20H7.5L16 9 5 4 9 16z"></path></svg></button>
        <button class="btn btn-ghost btn-sm btn-icon map-tool" data-tool="token" title="Token (T)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"></circle><path d="M12 6v6l4 2"></path></svg></button>
        <button class="btn btn-ghost btn-sm btn-icon map-tool" data-tool="fog" title="Neblina de Guerra (F)"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M17 18a5 5 0 0 0-10 0"></path><path d="M12 2a10 10 0 1 0 10 10"></path></svg></button>
        <div style="width: 1px; background: var(--color-border-subtle); margin: var(--space-1) 0;"></div>
        <input type="color" id="map-draw-color" class="map-tool-input" value="#7C3AED" title="Cor do desenho" style="width: 32px; height: 32px; border: none; border-radius: var(--radius-sm); cursor: pointer;">
        <input type="range" id="map-draw-size" class="map-tool-input" min="1" max="50" value="5" title="Tamanho do pincel" style="width: 80px;">
        <label style="display: flex; align-items: center; gap: var(--space-1); font-size: var(--text-xs); color: var(--color-foreground-muted);"><input type="checkbox" id="map-snap-grid" checked> Snap Grid</label>
      </div>
      <div id="map-grid-config" style="position: absolute; bottom: var(--space-3); right: var(--space-3); background: rgba(10,10,21,0.9); backdrop-filter: blur(10px); padding: var(--space-3); border-radius: var(--radius-md); border: 1px solid var(--color-border-subtle); z-index: 10; display: flex; gap: var(--space-3); align-items: center; flex-wrap: wrap;">
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <label style="font-size: var(--text-xs); color: var(--color-foreground-muted);">Tamanho do Grid:</label>
          <input type="number" id="grid-size" class="form-input" style="width: 70px; text-align: center;" value="50" min="10" max="200">
          <span style="font-size: var(--text-xs); color: var(--color-foreground-subtle;">px</span>
        </div>
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <label style="font-size: var(--text-xs); color: var(--color-foreground-muted);">Opacidade:</label>
          <input type="range" id="grid-opacity" min="0" max="100" value="30" style="width: 100px;">
        </div>
        <div style="display: flex; align-items: center; gap: var(--space-2);">
          <input type="color" id="grid-color" value="#4C1D95" style="width: 32px; height: 32px; border: none; border-radius: var(--radius-sm); cursor: pointer;">
          <label style="font-size: var(--text-xs); color: var(--color-foreground-muted);">Cor</label>
        </div>
        <label style="display: flex; align-items: center; gap: var(--space-1); font-size: var(--text-xs); color: var(--color-foreground-muted);"><input type="checkbox" id="grid-visible" checked> Visível</label>
        <button class="btn btn-ghost btn-sm" id="save-map-config">Salvar Grid</button>
      </div>
    </div>
    <div class="flex gap-2" style="margin-top: var(--space-4);">
      <button class="btn btn-solid" id="save-map">Salvar Mapa</button>
      <button class="btn btn-ghost" id="export-map">Exportar Imagem</button>
    </div>
  `;

  // Initialize map canvas
  const canvas = $('#map-canvas');
  const container = $('#map-canvas-container');
  const ctx = canvas.getContext('2d');
  let mapData = maps.find(m => m.id === activeMapId)?.data || { layers: [], tokens: [], fog: [] };
  let gridConfig = maps.find(m => m.id === activeMapId)?.gridConfig || { size: 50, color: '#4C1D95', opacity: 0.3, visible: true };
  let currentTool = 'pan';
  let isDrawing = false;
  let lastPos = { x: 0, y: 0 };
  let panOffset = mapData.pan || { x: 0, y: 0 };
  let zoom = mapData.zoom || 1;

  // Apply grid config to UI
  $('#grid-size').value = gridConfig.size;
  $('#grid-opacity').value = Math.round(gridConfig.opacity * 100);
  $('#grid-color').value = gridConfig.color;
  $('#grid-visible').checked = gridConfig.visible;

  function resizeCanvas() {
    const rect = container.getBoundingClientRect();
    canvas.width = rect.width * devicePixelRatio;
    canvas.height = rect.height * devicePixelRatio;
    canvas.style.width = rect.width + 'px';
    canvas.style.height = rect.height + 'px';
    ctx.scale(devicePixelRatio, devicePixelRatio);
    drawMap();
  }

  function drawMap() {
    const w = container.clientWidth;
    const h = container.clientHeight;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, w, h);

    // Apply pan and zoom
    ctx.translate(panOffset.x, panOffset.y);
    ctx.scale(zoom, zoom);

    // Draw grid
    if (gridConfig.visible) {
      const size = gridConfig.size * zoom;
      ctx.strokeStyle = gridConfig.color;
      ctx.globalAlpha = gridConfig.opacity;
      ctx.lineWidth = 1 / zoom;

      const startX = Math.floor(-panOffset.x / (gridConfig.size * zoom)) * gridConfig.size * zoom;
      const startY = Math.floor(-panOffset.y / (gridConfig.size * zoom)) * gridConfig.size * zoom;

      for (let x = startX; x < w / zoom + gridConfig.size; x += gridConfig.size) {
        ctx.beginPath();
        ctx.moveTo(x, -panOffset.y / zoom);
        ctx.lineTo(x, h / zoom - panOffset.y / zoom);
        ctx.stroke();
      }
      for (let y = startY; y < h / zoom + gridConfig.size; y += gridConfig.size) {
        ctx.beginPath();
        ctx.moveTo(-panOffset.x / zoom, y);
        ctx.lineTo(w / zoom - panOffset.x / zoom, y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
    }

    // Draw layers (terrain, drawings)
    if (mapData.layers) {
      mapData.layers.forEach(layer => {
        if (!layer.visible) return;
        ctx.strokeStyle = layer.color;
        ctx.lineWidth = (layer.size || 5) / zoom;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        layer.strokes?.forEach(stroke => {
          if (stroke.length < 2) return;
          ctx.beginPath();
          ctx.moveTo(stroke[0].x, stroke[0].y);
          for (let i = 1; i < stroke.length; i++) {
            ctx.lineTo(stroke[i].x, stroke[i].y);
          }
          ctx.stroke();
        });
      });
    }

    // Draw tokens
    if (mapData.tokens) {
      mapData.tokens.forEach(token => {
        if (token.img) {
          const img = new Image();
          img.src = token.img;
          if (img.complete) {
            ctx.drawImage(img, token.x - token.size/2, token.y - token.size/2, token.size, token.size);
          }
        } else {
          // Draw placeholder token
          ctx.fillStyle = token.color || '#7C3AED';
          ctx.beginPath();
          ctx.arc(token.x, token.y, token.size/2, 0, Math.PI*2);
          ctx.fill();
          if (token.label) {
            ctx.fillStyle = '#fff';
            ctx.font = `${12/zoom}px var(--font-ui)`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'middle';
            ctx.fillText(token.label, token.x, token.y);
          }
        }
      });
    }

    // Draw fog of war
    if (mapData.fog) {
      ctx.fillStyle = 'rgba(0,0,0,0.85)';
      ctx.fillRect(-panOffset.x/zoom, -panOffset.y/zoom, w/zoom, h/zoom);
      ctx.globalCompositeOperation = 'destination-out';
      mapData.fog.forEach(reveal => {
        ctx.beginPath();
        if (reveal.type === 'circle') {
          ctx.arc(reveal.x, reveal.y, reveal.radius, 0, Math.PI*2);
        } else if (reveal.type === 'rect') {
          ctx.rect(reveal.x, reveal.y, reveal.w, reveal.h);
        }
        ctx.fill();
      });
      ctx.globalCompositeOperation = 'source-over';
    }
  }

  // Canvas event handlers
  function getCanvasPos(e) {
    const rect = canvas.getBoundingClientRect();
    const clientX = e.touches ? e.touches[0].clientX : e.clientX;
    const clientY = e.touches ? e.touches[0].clientY : e.clientY;
    return {
      x: (clientX - rect.left - panOffset.x) / zoom,
      y: (clientY - rect.top - panOffset.y) / zoom
    };
  }

  canvas.addEventListener('mousedown', (e) => {
    if (e.button !== 0) return;
    const pos = getCanvasPos(e);
    lastPos = pos;

    if (currentTool === 'pan' || (e.shiftKey || e.altKey || e.metaKey)) {
      isDrawing = true;
      canvas.style.cursor = 'grabbing';
    } else if (currentTool === 'draw') {
      isDrawing = true;
      const stroke = [{ x: pos.x, y: pos.y }];
      if (!mapData.layers) mapData.layers = [];
      let activeLayer = mapData.layers.find(l => l.active);
      if (!activeLayer) {
        activeLayer = { id: Date.now(), name: 'Camada ' + (mapData.layers.length + 1), color: $('#map-draw-color').value, size: Number($('#map-draw-size').value), strokes: [], visible: true, active: true };
        mapData.layers.push(activeLayer);
      } else {
        activeLayer.color = $('#map-draw-color').value;
        activeLayer.size = Number($('#map-draw-size').value);
      }
      activeLayer.strokes.push(stroke);
    } else if (currentTool === 'erase') {
      // Erase nearby strokes
      const eraseRadius = Number($('#map-draw-size').value) * 2;
      if (mapData.layers) {
        mapData.layers.forEach(layer => {
          layer.strokes = layer.strokes.filter(stroke =>
            !stroke.some(pt => Math.hypot(pt.x - pos.x, pt.y - pos.y) < eraseRadius)
          );
        });
      }
      drawMap();
    } else if (currentTool === 'token') {
      // Add token
      const token = {
        id: Date.now(),
        x: pos.x, y: pos.y,
        size: 40,
        color: $('#map-draw-color').value,
        label: 'Token'
      };
      if (!mapData.tokens) mapData.tokens = [];
      mapData.tokens.push(token);
      drawMap();
    } else if (currentTool === 'fog') {
      // Reveal fog
      if (!mapData.fog) mapData.fog = [];
      mapData.fog.push({ type: 'circle', x: pos.x, y: pos.y, radius: Number($('#map-draw-size').value) * 5 });
      drawMap();
    }
  });

  canvas.addEventListener('mousemove', (e) => {
    if (!isDrawing) return;
    const pos = getCanvasPos(e);

    if (currentTool === 'pan' || (e.shiftKey || e.altKey || e.metaKey)) {
      panOffset.x += (pos.x - lastPos.x) * zoom;
      panOffset.y += (pos.y - lastPos.y) * zoom;
      lastPos = pos;
    } else if (currentTool === 'draw') {
      const activeLayer = mapData.layers?.find(l => l.active);
      if (activeLayer && activeLayer.strokes.length) {
        const stroke = activeLayer.strokes[activeLayer.strokes.length - 1];
        let snapX = pos.x, snapY = pos.y;
        if ($('#map-snap-grid').checked) {
          snapX = Math.round(pos.x / gridConfig.size) * gridConfig.size;
          snapY = Math.round(pos.y / gridConfig.size) * gridConfig.size;
        }
        stroke.push({ x: snapX, y: snapY });
      }
    } else if (currentTool === 'erase') {
      const eraseRadius = Number($('#map-draw-size').value) * 2;
      if (mapData.layers) {
        mapData.layers.forEach(layer => {
          layer.strokes = layer.strokes.filter(stroke =>
            !stroke.some(pt => Math.hypot(pt.x - pos.x, pt.y - pos.y) < eraseRadius)
          );
        });
      }
    } else if (currentTool === 'fog') {
      if (mapData.fog && mapData.fog.length) {
        const last = mapData.fog[mapData.fog.length - 1];
        last.x = pos.x;
        last.y = pos.y;
      }
    }
    drawMap();
  });

  canvas.addEventListener('mouseup', () => {
    isDrawing = false;
    canvas.style.cursor = '';
  });
  canvas.addEventListener('mouseleave', () => {
    isDrawing = false;
    canvas.style.cursor = '';
  });

  // Wheel zoom
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const factor = e.deltaY > 0 ? 0.9 : 1.1;
    const newZoom = Math.min(Math.max(zoom * factor, 0.1), 5);
    const rect = canvas.getBoundingClientRect();
    const mouseX = (e.clientX - rect.left - panOffset.x) / zoom;
    const mouseY = (e.clientY - rect.top - panOffset.y) / zoom;
    panOffset.x = e.clientX - rect.left - mouseX * newZoom;
    panOffset.y = e.clientY - rect.top - mouseY * newZoom;
    zoom = newZoom;
    drawMap();
  }, { passive: false });

  // Toolbar
  $$('.map-tool[data-tool]').forEach(btn => {
    btn.addEventListener('click', () => {
      $$('.map-tool[data-tool]').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentTool = btn.dataset.tool;
      canvas.style.cursor = currentTool === 'pan' ? 'grab' : 'crosshair';
    });
  });

  // Grid config
  ['grid-size', 'grid-opacity', 'grid-color', 'grid-visible'].forEach(id => {
    $(`#${id}`).addEventListener('input', () => {
      gridConfig.size = Number($('#grid-size').value);
      gridConfig.opacity = Number($('#grid-opacity').value) / 100;
      gridConfig.color = $('#grid-color').value;
      gridConfig.visible = $('#grid-visible').checked;
      drawMap();
    });
  });

  $('#save-map-config').addEventListener('click', async () => {
    try {
      await api('PATCH', `/maps/${activeMapId}`, { gridConfig });
      toast('Configuração do grid salva', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  // Map selector
  $('#map-selector')?.addEventListener('change', async (e) => {
    activeMapId = Number(e.target.value);
    const map = maps.find(m => m.id === activeMapId);
    mapData = map.data || { layers: [], tokens: [], fog: [] };
    gridConfig = map.gridConfig || { size: 50, color: '#4C1D95', opacity: 0.3, visible: true };
    panOffset = mapData.pan || { x: 0, y: 0 };
    zoom = mapData.zoom || 1;
    sheet.data.activeMapId = activeMapId;
    queueSave();
    $('#grid-size').value = gridConfig.size;
    $('#grid-opacity').value = Math.round(gridConfig.opacity * 100);
    $('#grid-color').value = gridConfig.color;
    $('#grid-visible').checked = gridConfig.visible;
    resizeCanvas();
  });

  // Save map
  $('#save-map').addEventListener('click', async () => {
    mapData.pan = panOffset;
    mapData.zoom = zoom;
    try {
      await api('PATCH', `/maps/${activeMapId}`, { data: mapData, gridConfig });
      toast('Mapa salvo', 'success');
    } catch (e) { toast(e.message, 'error'); }
  });

  // Export map
  $('#export-map').addEventListener('click', () => {
    const exportCanvas = document.createElement('canvas');
    const exportCtx = exportCanvas.getContext('2d');
    exportCanvas.width = canvas.width;
    exportCanvas.height = canvas.height;
    exportCtx.drawImage(canvas, 0, 0);
    const link = document.createElement('a');
    link.download = `mapa-${maps.find(m => m.id === activeMapId)?.name || 'export'}.png`;
    link.href = exportCanvas.toDataURL('image/png');
    link.click();
  });

  // New map modal
  const newMapBtn = document.querySelector('[data-act="map-new"]');
  newMapBtn?.addEventListener('click', async () => {
    const name = prompt('Nome do novo mapa:');
    if (!name) return;
    try {
      const res = await api('POST', `/campaigns/${sheet.camp.id}/maps`, {
        name,
        data: { layers: [], tokens: [], fog: [] },
        gridConfig: { size: 50, color: '#4C1D95', opacity: 0.3, visible: true }
      });
      maps.push(res);
      activeMapId = res.id;
      mapData = res.data;
      gridConfig = res.gridConfig;
      panOffset = { x: 0, y: 0 };
      zoom = 1;
      sheet.data.activeMapId = activeMapId;
      queueSave();
      loadMapPanel();
    } catch (e) { toast(e.message, 'error'); }
  });

  // Spell actions (learn, edit, delete)
  el.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    const val = btn.dataset.v;

    if (act === 'spell-learn') {
      try {
        await api('POST', `/characters/${sheet.ch.id}/spells`, { spellId: Number(val) });
        toast('Magia aprendida!', 'success');
        loadSpellsPanel();
      } catch (err) { toast(err.message, 'error'); }
    }
  });

  // Initial draw
  resizeCanvas();
  window.addEventListener('resize', resizeCanvas);
}

/* ==========================================================================
   Spell Modal
   ========================================================================== */
async function openSpellModal(spellId = null) {
  const isEdit = !!spellId;
  let spellData = {
    nome: '',
    circulo: 1,
    escola: 'Evocação',
    tempo: '1 ação',
    alcance: '30m',
    componentes: 'V, S',
    duracao: 'Instantânea',
    descricao: '',
    ritual: false,
    concentracao: false,
    tags: [],
    upcast: ''
  };

  if (isEdit) {
    const res = await api('GET', `/spells/${spellId}`);
    spellData = res.data;
  }

  const escolas = ['Abjuração', 'Adivinhação', 'Convocação', 'Encantamento', 'Evocação', 'Ilusão', 'Necromancia', 'Transmutação'];

  const body = `
    <form id="spell-form" class="flex flex-col" style="gap: var(--space-4); max-height: 70vh; overflow-y: auto;">
      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="spell-nome">Nome <span class="required">*</span></label>
          <input class="form-input" id="spell-nome" name="nome" value="${esc(spellData.nome)}" required maxlength="120">
        </div>
        <div class="form-group" style="width: 100px;">
          <label class="form-label" for="spell-circulo">Círculo <span class="required">*</span></label>
          <input class="form-input" id="spell-circulo" name="circulo" type="number" value="${spellData.circulo}" min="0" max="9" required style="text-align: center;">
        </div>
      </div>
      <div class="form-group">
        <label class="form-label" for="spell-escola">Escola</label>
        <select class="form-select" id="spell-escola" name="escola">${escolas.map(e => `<option ${e === spellData.escola ? 'selected' : ''}>${esc(e)}</option>`).join('')}</select>
      </div>
      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="spell-tempo">Tempo de Conjuração</label>
          <input class="form-input" id="spell-tempo" name="tempo" value="${esc(spellData.tempo)}" placeholder="1 ação">
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="spell-alcance">Alcance</label>
          <input class="form-input" id="spell-alcance" name="alcance" value="${esc(spellData.alcance)}" placeholder="30m">
        </div>
      </div>
      <div class="form-row">
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="spell-componentes">Componentes</label>
          <input class="form-input" id="spell-componentes" name="componentes" value="${esc(spellData.componentes)}" placeholder="V, S, M (material)">
        </div>
        <div class="form-group" style="flex: 1;">
          <label class="form-label" for="spell-duracao">Duração</label>
          <input class="form-input" id="spell-duracao" name="duracao" value="${esc(spellData.duracao)}" placeholder="Instantânea">
        </div>
      </div>
      <div class="form-check">
        <input type="checkbox" class="form-check-input" id="spell-ritual" name="ritual" ${spellData.ritual ? 'checked' : ''}>
        <span class="form-check-mark"></span>
        <label class="form-check-label" for="spell-ritual">Ritual</label>
      </div>
      <div class="form-check">
        <input type="checkbox" class="form-check-input" id="spell-concentracao" name="concentracao" ${spellData.concentracao ? 'checked' : ''}>
        <span class="form-check-mark"></span>
        <label class="form-check-label" for="spell-concentracao">Concentração</label>
      </div>
      <div class="form-group">
        <label class="form-label" for="spell-tags">Tags (separadas por vírgula)</label>
        <input class="form-input" id="spell-tags" name="tags" value="${(spellData.tags || []).join(', ')}" placeholder="fogo, área, dano, controle">
      </div>
      <div class="form-group">
        <label class="form-label" for="spell-descricao">Descrição</label>
        <textarea class="form-textarea" id="spell-descricao" name="descricao" rows="6" placeholder="Descreva o efeito da magia...">${esc(spellData.descricao)}</textarea>
      </div>
      <div class="form-group">
        <label class="form-label" for="spell-upcast">Em Círculos Superiores</label>
        <textarea class="form-textarea" id="spell-upcast" name="upcast" rows="3" placeholder="O que muda ao conjurar em círculo superior...">${esc(spellData.upcast)}</textarea>
      </div>
      <div class="form-check" style="margin-top: var(--space-2);">
        <input type="checkbox" class="form-check-input" id="spell-public" name="isPublic" ${!isEdit || spellData.isPublic !== false ? 'checked' : ''}>
        <span class="form-check-mark"></span>
        <label class="form-check-label" for="spell-public">Visível para jogadores (desmarque para magia secreta do Mestre)</label>
      </div>
    </form>
  `;

  const { onClick } = await openModal({
    title: isEdit ? 'Editar Magia' : 'Nova Magia',
    body,
    actions: [
      { label: 'Cancelar', variant: 'ghost', onClick: () => {} },
      { label: isEdit ? 'Salvar' : 'Criar', variant: 'solid', onClick: async (resolve) => {
        const form = $('#spell-form');
        const fd = new FormData(form);
        const data = {
          nome: fd.get('nome').trim(),
          circulo: Number(fd.get('circulo')),
          escola: fd.get('escola'),
          tempo: fd.get('tempo'),
          alcance: fd.get('alcance'),
          componentes: fd.get('componentes'),
          duracao: fd.get('duracao'),
          ritual: fd.get('ritual') === 'on',
          concentracao: fd.get('concentracao') === 'on',
          tags: fd.get('tags').split(',').map(t => t.trim()).filter(Boolean),
          descricao: fd.get('descricao'),
          upcast: fd.get('upcast')
        };
        if (!data.nome) return toast('Nome é obrigatório', 'error');
        try {
          if (isEdit) {
            await api('PATCH', `/spells/${spellId}`, { ...data, isPublic: fd.get('isPublic') === 'on' });
            toast('Magia atualizada', 'success');
          } else {
            await api('POST', `/campaigns/${sheet.camp.id}/spells`, { ...data, isPublic: fd.get('isPublic') === 'on' });
            toast('Magia criada', 'success');
          }
          loadSpellsPanel();
          resolve();
        } catch (err) { toast(err.message, 'error'); }
      }}
    ]
  });
}

/* ==========================================================================
   Form Toggle Helpers
   ========================================================================== */
function setupFormToggles() {
  $$('[data-form-toggle]').forEach(btn => {
    btn.addEventListener('click', () => {
      const formId = btn.dataset.formToggle;
      $$('[data-form]').forEach(f => f.style.display = 'none');
      $(`#form-${formId}`).style.display = 'block';
      animateEntrance([$(`#form-${formId}`)]);
    });
  });
  $$('[data-form-cancel]').forEach(btn => {
    btn.addEventListener('click', () => {
      const formId = btn.dataset.formCancel;
      $(`#form-${formId}`).style.display = 'none';
    });
  });
}

function showNewCharForm() {
  $$('[data-form]').forEach(f => f.style.display = 'none');
  $('#form-newchar').style.display = 'block';
  animateEntrance([$('#form-newchar')]);
}

/* ==========================================================================
   Initialization
   ========================================================================== */
async function init() {
  try {
    await loadGSAP();
  } catch (e) {
    console.warn('GSAP failed to load, continuing without animations:', e);
  }
  route();
}

init().catch((e) => {
  console.error('App initialization failed:', e);
  document.body.innerHTML = `<div style="padding:2rem;text-align:center;color:var(--color-destructive);"><h2>Erro ao carregar o app</h2><pre style="text-align:left;max-width:600px;margin:1rem auto;background:var(--color-background);padding:1rem;border-radius:var(--radius-md);">${esc(e.stack || e.message)}</pre></div>`;
});
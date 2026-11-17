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
        <button class="sheet-tab" role="tab" aria-selected="false" data-panel="notes" data-enter>Notas</button>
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
        <div class="form-group" style="margin-bottom: var(--space-4);">
          <label class="form-label" for="pa">Teste com o atributo:</label>
          <select id="pa" class="form-select" style="width: auto;">${sys.atributos.map(a => `<option ${a === sheet.pa ? 'selected' : ''}>${esc(a)}</option>`).join('')}</select>
        </div>
        <div class="skill-grid" data-enter>
          ${Object.keys(d.pericias).map(k => `
            <div class="skill-item">
              <span class="skill-item-name">${esc(k)}</span>
              <span class="skill-item-value">${inp(['pericias', k], d.pericias[k], 'number', 'style="width: 56px; text-align: right;"')}</span>
              <button class="skill-item-roll" data-act="pe" data-v="${esc(k)}" ${ro ? 'disabled' : ''} aria-label="Rolar ${esc(k)}"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M18 12a6 6 0 0 0-6-6 6 6 0 0 0-6 6 6 6 0 0 0 6 6 6 6 0 0 0 6-6"></path><path d="M12 6v6l4 2"></path></svg></button>
            </div>
          `).join('')}
        </div>
      </section>

      <!-- Notas -->
      <section class="sheet-panel" role="tabpanel" id="panel-notes" data-enter>
        <div class="form-group">
          <label class="form-label" for="notes">Notas do Personagem</label>
          <textarea id="notes" class="form-textarea" data-p='["notas"]' ${ro ? 'disabled' : ''} rows="12" placeholder="Anotações livres...">${esc(d.notas)}</textarea>
        </div>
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
    btn.addEventListener('click', () => {
      $$('.sheet-tab').forEach(b => { b.classList.remove('active'); b.setAttribute('aria-selected', 'false'); });
      $$('.sheet-panel').forEach(p => p.classList.remove('active'));
      btn.classList.add('active');
      btn.setAttribute('aria-selected', 'true');
      $(`#panel-${btn.dataset.panel}`).classList.add('active');
      animateEntrance([$(`#panel-${btn.dataset.panel}`)]);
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
  await loadGSAP();
  route();
}

init();
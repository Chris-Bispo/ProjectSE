// Regras de ficha: escopo de variáveis, recursos, ações. Independente de interface.
import { run, norm, natural } from './engine.js';

export function scopeFor(system, data, extra = {}) {
  const mode = data.modos[data.modo];
  const v = { ...mode.attrs };
  for (const k in data.pericias) v[norm(k)] = Number(data.pericias[k]) || 0;
  return { vars: { ...v, ...extra }, formulas: system.formulas };
}

export function resourceMax(system, data, key) {
  const r = system.recursos[key];
  if (r && r.max) return run(r.max, scopeFor(system, data)).v;
  return Number((data.modos[data.modo].max || {})[key]) || 0;
}

export function clampResources(system, data) {
  for (const k in system.recursos) {
    const max = resourceMax(system, data, k);
    data.cur[k] = Math.max(0, Math.min(Number(data.cur[k] ?? max), max));
  }
}

/** Executa uma habilidade. Não altera a ficha: devolve o resultado e o custo. */
export function rollAbility(system, data, ab, rng = Math.random) {
  const cost = ab.custo || {};
  for (const k in cost) if ((data.cur[k] || 0) < cost[k]) return { error: 'Recurso insuficiente: ' + k };
  const bonus = Number((data.bonus || {})[ab.nome] ?? ab.bonusPadrao ?? 0);
  const sc = scopeFor(system, data, { bonus });
  const hit = run(ab.acerto, { ...sc, rng });
  const nat = natural(hit.rolls);
  const cr = system.critico || { base: 20, pericias: {} };
  const limit = cr.base - (cr.pericias[ab.pericia] || 0) - (ab.ameaca || 0);
  const crit = nat >= limit;
  const dmg = run(crit && ab.crit ? ab.crit : ab.dano, { ...sc, rng });
  return { cost, hit, dmg, nat, limit, crit };
}

/** Valida a definição de um sistema (também usada para sistemas da comunidade). */
export function validateSystem(s) {
  const err = [];
  const need = (c, m) => { if (!c) err.push(m); };
  need(s && typeof s === 'object', 'Sistema inválido');
  if (err.length) return err;
  need(typeof s.id === 'string' && /^[a-z0-9-]{2,40}$/.test(s.id), 'id deve ser minúsculo, números e hífen');
  need(typeof s.nome === 'string' && s.nome, 'nome obrigatório');
  need(Array.isArray(s.atributos) && s.atributos.length, 'atributos obrigatórios');
  need(s.formulas && typeof s.formulas === 'object', 'formulas obrigatório');
  need(s.recursos && typeof s.recursos === 'object', 'recursos obrigatório');
  need(s.modos && Object.keys(s.modos).length, 'modos obrigatório');
  need(s.modelo && s.modelo.modos, 'modelo da ficha obrigatório');
  if (err.length) return err;
  try {
    const data = JSON.parse(JSON.stringify(s.modelo));
    data.modo = data.modo || Object.keys(s.modos)[0];
    data.cur = data.cur || {};
    clampResources(s, data);
    for (const ab of s.habilidades || []) {
      const r = rollAbility(s, { ...data, cur: Object.fromEntries(Object.keys(s.recursos).map((k) => [k, 9999])) }, ab);
      if (r.error) err.push(`${ab.nome}: ${r.error}`);
    }
  } catch (e) { err.push('Fórmula inválida: ' + e.message); }
  return err;
}

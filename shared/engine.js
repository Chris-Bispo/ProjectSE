// Motor de fórmulas e dados. Roda no navegador e no servidor (ES module, sem dependências).
// Notação: 2d20 = soma · 2#d20 = melhor dos dados · d10 = 1d10.
export const norm = (s) =>
  String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '_');

const BUILTIN = { floor: Math.floor, ceil: Math.ceil, round: Math.round, min: Math.min, max: Math.max, abs: Math.abs };
const MAX_DICE = 100;

function roll(c, n, sides, keep) {
  n = keep ? Math.max(1, Math.floor(n)) : Math.max(0, Math.floor(n));
  n = Math.min(MAX_DICE, n);
  if (!Number.isFinite(sides) || sides < 1) throw new Error('Dado inválido');
  const r = Array.from({ length: n }, () => 1 + Math.floor(c.rng() * sides));
  const v = keep ? Math.max(...r) : r.reduce((a, b) => a + b, 0);
  c.log.push({ n, s: sides, keep, r, v });
  return v;
}

function tokenize(src) {
  const t = [];
  const re = /\s*(?:(\d+(?:\.\d+)?)|([A-Za-z_]\w*)|(.))/y;
  let m;
  while (re.lastIndex < src.length && (m = re.exec(src))) {
    if (m[1] !== undefined) t.push({ k: 'n', v: +m[1] });
    else if (m[2]) t.push(/^d\d+$/i.test(m[2]) ? { k: 'd', v: +m[2].slice(1) } : { k: 'i', v: m[2] });
    else t.push({ k: 'o', v: m[3] });
  }
  return t;
}

export function compile(src) {
  const t = tokenize(String(src));
  let p = 0;
  const pk = () => t[p], nx = () => t[p++];
  const isO = (v) => pk() && pk().k === 'o' && pk().v === v;
  const bin = (o, l, r) => (c) => {
    const x = l(c), y = r(c);
    return o === '+' ? x + y : o === '-' ? x - y : o === '*' ? x * y : x / y;
  };
  const ex = () => { let a = tm(); while (isO('+') || isO('-')) { const o = nx().v; a = bin(o, a, tm()); } return a; };
  const tm = () => { let a = un(); while (isO('*') || isO('/')) { const o = nx().v; a = bin(o, a, un()); } return a; };
  const un = () => { if (isO('-')) { nx(); const a = un(); return (c) => -a(c); } return dc(); };
  const dc = () => {
    if (pk() && pk().k === 'd') { const s = nx().v; return (c) => roll(c, 1, s, false); }
    const n = pr();
    if (pk() && pk().k === 'd') { const s = nx().v; return (c) => roll(c, n(c), s, false); }
    if (isO('#') && t[p + 1] && t[p + 1].k === 'd') { nx(); const s = nx().v; return (c) => roll(c, n(c), s, true); }
    return n;
  };
  const pr = () => {
    const x = nx();
    if (!x) throw new Error('Expressão incompleta');
    if (x.k === 'n') return () => x.v;
    if (x.k === 'o' && x.v === '(') { const a = ex(); if (!isO(')')) throw new Error('Faltou )'); nx(); return a; }
    if (x.k === 'i') {
      const nm = x.v;
      if (isO('(')) {
        nx();
        const as = [];
        if (!isO(')')) { as.push(ex()); while (isO(',')) { nx(); as.push(ex()); } }
        if (!isO(')')) throw new Error('Faltou )');
        nx();
        return (c) => {
          const a = as.map((f) => f(c));
          if (BUILTIN[nm]) return BUILTIN[nm](...a);
          const F = c.f && c.f[nm];
          if (F) return compile(F)({ ...c, v: { ...c.v, x: a[0] } });
          throw new Error('Função desconhecida: ' + nm);
        };
      }
      return (c) => {
        if (!(nm in c.v)) throw new Error('Variável desconhecida: ' + nm);
        return c.v[nm];
      };
    }
    throw new Error('Símbolo inesperado: ' + x.v);
  };
  const r = ex();
  if (p < t.length) throw new Error('Expressão inválida perto de ' + t[p].v);
  return r;
}

/** Avalia uma expressão. Retorna { v, rolls }. */
export function run(expr, { vars = {}, formulas = {}, rng = Math.random } = {}) {
  const log = [];
  const v = compile(expr)({ v: vars, f: formulas, rng, log });
  return { v: Math.round(v * 100) / 100, rolls: log };
}

export const fmtRoll = (r) => `${r.keep ? r.n + '#' : r.n}d${r.s} [${r.r.join(', ')}]${r.keep ? ' → ' + r.v : ' = ' + r.v}`;

/** Valor natural do d20 (para crítico). */
export function natural(rolls) {
  const r = rolls.find((x) => x.s === 20);
  return r ? (r.keep ? r.v : r.r[0]) : 0;
}

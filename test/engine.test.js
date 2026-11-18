import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run, natural } from '../shared/engine.js';
import { validateSystem, rollAbility, resourceMax, clampResources } from '../shared/sheet.js';

const seq = (...n) => { let i = 0; return () => n[i++ % n.length]; }; // rng determinístico
const sys = JSON.parse(readFileSync(new URL('../systems/sete-estacoes.json', import.meta.url)));

// Helper to create a test character with specific attributes
function createTestChar(attrs = {}) {
  const data = JSON.parse(JSON.stringify(sys.modelo));
  Object.assign(data.modos.base.attrs, attrs);
  Object.assign(data.modos.kakusei.attrs, attrs);
  clampResources(sys, data);
  return data;
}

test('2#d20 fica com o melhor; 2d20 soma', () => {
  const rng = seq(0.0, 0.95); // 1 e 20
  assert.equal(run('2#d20', { rng }).v, 20);
  assert.equal(run('2d20', { rng: seq(0.0, 0.95) }).v, 21);
});
test('precedência, funções e variáveis', () => {
  assert.equal(run('2+3*4').v, 14);
  assert.equal(run('round(x/10)', { vars: { x: 15 } }).v, 2);
  assert.equal(run('d4+2', { rng: () => 0.5 }).v, 5);
  assert.throws(() => run('foo+1'), /desconhecida/);
  assert.throws(() => run('2+'), /incompleta/);
});
test('sistema embutido é válido', () => {
  assert.deepEqual(validateSystem(sys), []);
});
test('resourceMax calcula Mana corretamente (INT + SAB)', () => {
  // Base: INT=15, SAB=15 -> Mana = 30
  const data = createTestChar({ INT: 15, SAB: 15 });
  assert.equal(resourceMax(sys, data, 'Mana'), 30);
  // Kakusei: INT=40, SAB=40 -> Mana = 80
  data.modo = 'kakusei';
  data.modos.kakusei.attrs = { ...data.modos.kakusei.attrs, INT: 40, SAB: 40 };
  assert.equal(resourceMax(sys, data, 'Mana'), 80);
});
test('clampResources limita Stamina ao máximo do modo', () => {
  const data = createTestChar({});
  data.cur.Stamina = 100; // acima do max (5)
  clampResources(sys, data);
  assert.equal(data.cur.Stamina, 5);
});
test('Hikari Onikiri: crítico com natural >= 17 e dano 3d10+1d6', () => {
  // Cria personagem com DES=20, Espadas=5 (mod=2, dados=2) -> crítico em 20-2-2=16? wait
  // critico.base=20, pericias.Espadas=1, ameaca=2 -> limit = 20-1-2=17
  const data = createTestChar({ DES: 20 });
  data.pericias.Espadas = 5;
  clampResources(sys, data);
  const ab = sys.habilidades[0]; // Hikari Onikiri
  const r = rollAbility(sys, data, ab, seq(0.9, 0.0)); // d20: 19 e 1 -> melhor 19
  assert.equal(r.nat, 19);
  assert.equal(r.limit, 17);
  assert.equal(r.crit, true);
  // hit = dados(DES)#d20 + Espadas + mod(DES) + bonus
  // dados(20)=2, #d20 pega melhor de 2, Espadas=5, mod(20)=2, bonus=2
  // r.hit.v = 19 + 5 + 2 + 2 = 28
  assert.equal(r.hit.v, 19 + 5 + 2 + 2);
  // crit dano = 3d10+1d6
  assert.equal(r.dmg.rolls[0].n, 3);
  // Sem stamina suficiente
  data.cur.Stamina = 2;
  assert.match(rollAbility(sys, data, ab).error, /insuficiente/);
});

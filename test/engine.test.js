import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { run, natural } from '../shared/engine.js';
import { validateSystem, rollAbility, resourceMax, clampResources } from '../shared/sheet.js';

const seq = (...n) => { let i = 0; return () => n[i++ % n.length]; }; // rng determinístico
const sys = JSON.parse(readFileSync(new URL('../systems/sete-estacoes.json', import.meta.url)));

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
test('sistema embutido é válido e o exemplo calcula', () => {
  assert.deepEqual(validateSystem(sys), []);
  const data = JSON.parse(JSON.stringify(sys.exemplos[0].data));
  assert.equal(resourceMax(sys, data, 'Mana'), 30);
  data.modo = 'kakusei';
  assert.equal(resourceMax(sys, data, 'Mana'), 80);
  data.modo = 'base';
  clampResources(sys, data);
  assert.equal(data.cur.Stamina, 26);
});
test('Hikari Onikiri: crítico com natural >= 17 e dano 3d10+1d6', () => {
  const data = JSON.parse(JSON.stringify(sys.exemplos[0].data));
  clampResources(sys, data);
  const ab = sys.habilidades[0];
  const r = rollAbility(sys, data, ab, seq(0.9, 0.0)); // d20: 19 e 1 -> melhor 19
  assert.equal(r.nat, 19);
  assert.equal(r.limit, 17);
  assert.equal(r.crit, true);
  assert.equal(r.hit.v, 19 + 5 + 2 + 2);
  assert.equal(r.dmg.rolls[0].n, 3);
  data.cur.Stamina = 2;
  assert.match(rollAbility(sys, data, ab).error, /insuficiente/);
});

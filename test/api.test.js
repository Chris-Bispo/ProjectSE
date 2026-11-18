import test from 'node:test';
import assert from 'node:assert/strict';
import { openDb } from '../server/db.js';
import { createApp } from '../server/app.js';

async function boot() {
  const server = createApp(openDb(':memory:')).listen(0, '127.0.0.1');
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const client = () => {
    let cookie = '';
    return async (method, path, body) => {
      const res = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
      const sc = res.headers.get('set-cookie');
      if (sc) cookie = sc.split(';')[0];
      return { status: res.status, body: await res.json().catch(() => null) };
    };
  };
  return { server, client };
}

test('fluxo completo: contas, mesa, papéis e fichas', async () => {
  const { server, client } = await boot();
  try {
    const gm = client(), ana = client(), bia = client(), anon = client();
    assert.equal((await anon('GET', '/api/campaigns')).status, 401);
    assert.equal((await gm('POST', '/api/register', { email: 'gm@x.com', name: 'Mestre', password: 'curta' })).status, 400);
    assert.equal((await gm('POST', '/api/register', { email: 'gm@x.com', name: 'Mestre', password: 'senha-longa-1' })).status, 201);
    await ana('POST', '/api/register', { email: 'ana@x.com', name: 'Ana', password: 'senha-longa-2' });
    await bia('POST', '/api/register', { email: 'bia@x.com', name: 'Bia', password: 'senha-longa-3' });
    assert.equal((await anon('POST', '/api/login', { email: 'ana@x.com', password: 'errada-errada' })).status, 401);

    const camp = (await gm('POST', '/api/campaigns', { name: 'Mesa 1', systemId: 'sete-estacoes' })).body;
    assert.equal(camp.role, 'gm');
    assert.ok(camp.inviteCode);
    assert.equal((await ana('GET', `/api/campaigns/${camp.id}`)).status, 404); // ainda não entrou
    const joined = (await ana('POST', '/api/campaigns/join', { code: camp.inviteCode })).body;
    assert.equal(joined.role, 'player');
    assert.equal(joined.inviteCode, undefined); // jogador não vê o código
    await bia('POST', '/api/campaigns/join', { code: camp.inviteCode });

    // ficha da Ana (sem template, ficha base)
    const f = (await ana('POST', `/api/campaigns/${camp.id}/characters`, { name: 'Rakhan' })).body;
    assert.equal(f.data.pericias.Espadas, 0); // ficha base começa com perícias em 0
    assert.equal((await ana('POST', `/api/campaigns/${camp.id}/characters`, { name: 'NPC', isNpc: true })).status, 403);
    const npc = (await gm('POST', `/api/campaigns/${camp.id}/characters`, { name: 'Dragão', isNpc: true })).body;

    // visibilidade: Bia não vê a ficha da Ana por padrão; o mestre vê tudo
    assert.equal((await bia('GET', `/api/characters/${f.id}`)).status, 404);
    assert.equal((await bia('GET', `/api/campaigns/${camp.id}/characters`)).body.length, 0);
    assert.equal((await gm('GET', `/api/campaigns/${camp.id}/characters`)).body.length, 2);
    await gm('PATCH', `/api/campaigns/${camp.id}`, { sheetsVisible: true });
    const seen = (await bia('GET', `/api/campaigns/${camp.id}/characters`)).body;
    assert.deepEqual(seen.map((c) => c.name), ['Rakhan']); // NPC continua oculto
    const ro = (await bia('GET', `/api/characters/${f.id}`)).body;
    assert.equal(ro.canEdit, false);
    assert.equal((await bia('PUT', `/api/characters/${f.id}`, { version: 1, name: 'Hack' })).status, 403);
    assert.equal((await bia('GET', `/api/characters/${npc.id}`)).status, 404);

    // edição com controle de versão
    const d = f.data; d.notas = 'oi';
    const upd = await ana('PUT', `/api/characters/${f.id}`, { version: 1, data: d });
    assert.equal(upd.body.version, 2);
    assert.equal((await ana('PUT', `/api/characters/${f.id}`, { version: 1, data: d })).status, 409);
    const byGm = await gm('PUT', `/api/characters/${f.id}`, { version: 2, name: 'Rakhan (GM)' });
    assert.equal(byGm.status, 200);
    assert.equal((await ana('PUT', `/api/characters/${f.id}`, { version: 3, data: { modo: 'x' } })).status, 400);

    // papéis
    assert.equal((await ana('PATCH', `/api/campaigns/${camp.id}/members/${joined.id}`, { role: 'gm' })).status, 403);
    const me = (await gm('GET', '/api/me')).body;
    assert.equal((await gm('PATCH', `/api/campaigns/${camp.id}/members/${me.id}`, { role: 'player' })).status, 400); // último mestre
    assert.equal((await gm('DELETE', `/api/characters/${npc.id}`)).status, 200);
  } finally { server.close(); }
});

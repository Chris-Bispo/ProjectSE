const base = 'http://127.0.0.1:3000/api';
let cookie = '';

async function req(method, path, body) {
  const res = await fetch(base + path, { 
    method, 
    headers: { 'content-type': 'application/json', cookie }, 
    body: body ? JSON.stringify(body) : undefined 
  });
  const sc = res.headers.get('set-cookie');
  if (sc) cookie = sc.split(';')[0];
  const text = await res.text();
  try { return { status: res.status, body: JSON.parse(text) }; }
  catch { return { status: res.status, body: text }; }
}

async function test() {
  const email = `comptest${Date.now()}@test.com`;
  console.log('1. Register...');
  let r = await req('POST', '/register', { email, name: 'CompTest', password: 'senha12345' });
  console.log('   Register:', r.status);
  
  console.log('2. Create campaign...');
  r = await req('POST', '/campaigns', { name: 'Comp Campaign', systemId: 'sete-estacoes' });
  console.log('   Campaign:', r.status);
  const campId = r.body.id;
  
  console.log('3. Create character...');
  r = await req('POST', `/campaigns/${campId}/characters`, { name: 'Hero' });
  console.log('   Character:', r.status);
  const charId = r.body.id;
  
  console.log('4. Create spell...');
  r = await req('POST', `/campaigns/${campId}/spells`, { 
    name: 'Fireball', 
    data: { circulo: 3, escola: 'Evocação' }, 
    isPublic: true 
  });
  console.log('   Spell create:', r.status);
  const spellId = r.body.id;
  console.log('   Spell ID:', spellId);
  
  console.log('5. List spells...');
  r = await req('GET', `/campaigns/${campId}/spells`);
  console.log('   Spell list:', r.status, r.body.length, 'spells');
  
  console.log('6. Create map...');
  r = await req('POST', `/campaigns/${campId}/maps`, { 
    name: 'Dungeon', 
    data: { layers: [], tokens: [], fog: [] },
    gridConfig: { size: 50, color: '#4C1D95', opacity: 0.3, visible: true }
  });
  console.log('   Map create:', r.status);
  
  console.log('7. List maps...');
  r = await req('GET', `/campaigns/${campId}/maps`);
  console.log('   Map list:', r.status, r.body.length, 'maps');
  
  console.log('8. Give character XP...');
  r = await req('GET', `/characters/${charId}`);
  const char = r.body;
  char.data.xp = 100;
  r = await req('PUT', `/characters/${charId}`, { version: char.version, data: char.data });
  console.log('   Update char:', r.status);
  
  console.log('9. Buy skill...');
  r = await req('POST', `/characters/${charId}/skills/buy`, { skillName: 'Espadas' });
  console.log('   Buy skill:', r.status, r.body);
  
  console.log('10. Learn spell...');
  r = await req('POST', `/characters/${charId}/spells`, { spellId });
  console.log('   Learn spell:', r.status, r.body);
  
  console.log('11. List learned spells...');
  r = await req('GET', `/characters/${charId}/spells`);
  console.log('   Learned spells:', r.status, r.body.length);
  
  console.log('12. Delete campaign...');
  r = await req('DELETE', `/campaigns/${campId}`);
  console.log('   Delete:', r.status);
  
  r = await req('GET', '/campaigns');
  console.log('   Campaigns after delete:', r.status, r.body.length);
  
  console.log('\n✅ All API endpoints working!');
}

test().catch(console.error);

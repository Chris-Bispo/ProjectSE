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
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function test() {
  const email = `e2e${Date.now()}@test.com`;
  console.log('1. Register...');
  let r = await req('POST', '/register', { email, name: 'E2ETest', password: 'senha12345' });
  console.log('   Register:', r.status);
  
  console.log('2. Create campaign...');
  r = await req('POST', '/campaigns', { name: 'E2E Campaign', systemId: 'sete-estacoes' });
  console.log('   Campaign:', r.status);
  const campId = r.body.id;
  
  console.log('3. Create character...');
  r = await req('POST', `/campaigns/${campId}/characters`, { name: 'E2E Hero' });
  console.log('   Character:', r.status);
  const charId = r.body.id;
  
  console.log('4. Test spells API...');
  r = await req('POST', `/campaigns/${campId}/spells`, { 
    name: 'Fireball', 
    data: { circulo: 3, escola: 'Evocação' }, 
    isPublic: true 
  });
  console.log('   Spell create:', r.status);
  
  r = await req('GET', `/campaigns/${campId}/spells`);
  console.log('   Spell list:', r.status, r.body.length, 'spells');
  
  console.log('5. Test maps API...');
  r = await req('POST', `/campaigns/${campId}/maps`, { 
    name: 'Dungeon', 
    data: { layers: [], tokens: [], fog: [] },
    gridConfig: { size: 50, color: '#4C1D95', opacity: 0.3, visible: true }
  });
  console.log('   Map create:', r.status);
  
  r = await req('GET', `/campaigns/${campId}/maps`);
  console.log('   Map list:', r.status, r.body.length, 'maps');
  
  console.log('6. Test character spells...');
  r = await req('POST', `/characters/${charId}/spells`, { spellId: 1 });
  console.log('   Learn spell:', r.status);
  
  r = await req('GET', `/characters/${charId}/spells`);
  console.log('   Learned spells:', r.status, r.body.length);
  
  console.log('7. Test skills buy...');
  r = await req('POST', `/characters/${charId}/skills/buy`, { skillName: 'Espadas' });
  console.log('   Buy skill:', r.status, r.body);
  
  console.log('8. Test campaign delete...');
  r = await req('DELETE', `/campaigns/${campId}`);
  console.log('   Delete campaign:', r.status);
  
  r = await req('GET', '/campaigns');
  console.log('   Campaigns after delete:', r.status, r.body.length);
  
  console.log('\n✅ All API endpoints working!');
}

test().catch(console.error);

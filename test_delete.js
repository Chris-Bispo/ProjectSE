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
  const email = `deltest${Date.now()}@test.com`;
  console.log('1. Register...');
  let r = await req('POST', '/register', { email, name: 'DelTest', password: 'senha12345' });
  console.log('   Register:', r.status, r.body);
  
  console.log('2. Create campaign...');
  r = await req('POST', '/campaigns', { name: 'Teste Delete', systemId: 'sete-estacoes' });
  console.log('   Campaign:', r.status, r.body);
  const campId = r.body.id;
  
  console.log('3. Create character...');
  r = await req('POST', `/campaigns/${campId}/characters`, { name: 'Hero' });
  console.log('   Character:', r.status, r.body);
  const charId = r.body.id;
  
  console.log('4. Create spell...');
  r = await req('POST', `/campaigns/${campId}/spells`, { 
    name: 'Test Spell', 
    data: { circulo: 1, escola: 'Teste' }, 
    isPublic: true 
  });
  console.log('   Spell:', r.status, r.body);
  
  console.log('5. Create map...');
  r = await req('POST', `/campaigns/${campId}/maps`, { 
    name: 'Test Map', 
    data: { layers: [], tokens: [], fog: [] } 
  });
  console.log('   Map:', r.status, r.body);
  
  console.log('6. Delete campaign...');
  r = await req('DELETE', `/campaigns/${campId}`);
  console.log('   Delete:', r.status, r.body);
  
  console.log('7. Verify campaigns list...');
  r = await req('GET', '/campaigns');
  console.log('   Campaigns:', r.status, r.body);
  
  console.log('Done!');
}

test().catch(console.error);

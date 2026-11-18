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
  const email = `skillstest${Date.now()}@test.com`;
  console.log('1. Register...');
  let r = await req('POST', '/register', { email, name: 'SkillsTest', password: 'senha12345' });
  console.log('   Register:', r.status);
  
  console.log('2. Create campaign...');
  r = await req('POST', '/campaigns', { name: 'Skills Campaign', systemId: 'sete-estacoes' });
  console.log('   Campaign:', r.status);
  const campId = r.body.id;
  
  console.log('3. Create character...');
  r = await req('POST', `/campaigns/${campId}/characters`, { name: 'Hero' });
  console.log('   Character:', r.status);
  const charId = r.body.id;
  
  // Give the character XP by updating it
  console.log('4. Get character to update...');
  r = await req('GET', `/characters/${charId}`);
  console.log('   Get char:', r.status);
  const char = r.body;
  char.data.xp = 100;
  console.log('5. Update character with XP...');
  r = await req('PUT', `/characters/${charId}`, { version: char.version, data: char.data });
  console.log('   Update:', r.status);
  
  console.log('6. Buy skill...');
  r = await req('POST', `/characters/${charId}/skills/buy`, { skillName: 'Espadas' });
  console.log('   Buy skill:', r.status, r.body);
  
  console.log('7. Buy skill again...');
  r = await req('POST', `/characters/${charId}/skills/buy`, { skillName: 'Espadas' });
  console.log('   Buy skill again:', r.status, r.body);
}

test().catch(console.error);

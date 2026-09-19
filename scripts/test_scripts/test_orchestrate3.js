
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const tmRes = await fetch('http://localhost:5000/api/v1/resources?search=TM_01&limit=1', {
    headers: { 'Cookie': cookie }
  });
  const tmData = await tmRes.json();
  const tmId = tmData.data.items[0].id;
  
  const availRes = await fetch('http://localhost:5000/api/v1/resources/' + tmId + '/availability?from=2026-09-18T00:00:00Z&to=2026-09-25T00:00:00Z', {
    headers: { 'Cookie': cookie }
  });
  const availData = await availRes.json();
  console.log('TM_01 availability:', availData.data);
}
test();


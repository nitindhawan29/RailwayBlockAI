
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const tmRes = await fetch('http://localhost:5000/api/v1/resources?limit=100', {
    headers: { 'Cookie': cookie }
  });
  const tmData = await tmRes.json();
  const bcms = tmData.data.items.filter(r => r.resourceType === 'BCM');
  console.log(JSON.stringify(bcms, null, 2));
}
test();


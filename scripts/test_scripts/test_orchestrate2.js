
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const reqRes = await fetch('http://localhost:5000/api/v1/resources?limit=100', {
    headers: { 'Cookie': cookie }
  });
  const reqData = await reqRes.json();
  console.log(reqData.data.items.map(r => ({ id: r.resourceId, type: r.resourceType, status: r.status })));
}
test();


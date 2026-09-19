
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const tmRes = await fetch('http://localhost:5000/api/v1/maintenance/tasks/cmu73s2ds0005xslcef7beeo3', {
    headers: { 'Cookie': cookie }
  });
  const tmData = await tmRes.json();
  console.log('Task cmu...', tmData.data);
}
test();


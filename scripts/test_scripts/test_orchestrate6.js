
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const tmRes = await fetch('http://localhost:5000/api/v1/maintenance/tasks?limit=100', {
    headers: { 'Cookie': cookie }
  });
  const tmData = await tmRes.json();
  const task = tmData.data.items.find(i => i.taskId === 'cmu73s2ds0005xslcef7beeo3');
  console.log('Task:', task);
}
test();


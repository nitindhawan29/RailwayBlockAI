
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
  tmData.data.items.forEach(t => console.log(t.taskId, t.department, t.earliestStart, t.latestFinish, t.requestedDurationMin, t.machineRequired, t.towerWagonRequired, t.requestedCrewSize));
}
test();


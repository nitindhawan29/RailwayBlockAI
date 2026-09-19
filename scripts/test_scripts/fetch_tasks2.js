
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
  const ids = ['cmu71br960000xslcn3yz6mnp', 'cmu71vquf0001xslcup4q69qc', 'cmu812mpr0000hclc1q0irlh0', 'cmu63chx000011clcpfcqflpt'];
  tmData.data.items.filter(t => ids.includes(t.taskId)).forEach(t => {
    console.log(t.taskId, 'Section:', t.sectionId, 'TrafficBlock:', t.trafficBlockRequired);
  });
}
test();


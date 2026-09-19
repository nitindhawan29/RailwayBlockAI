
const http = require('http');

async function test() {
  const loginRes = await fetch('http://localhost:5000/api/v1/auth/login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'admin@example.com', password: 'password' })
  });
  const cookie = loginRes.headers.get('set-cookie');
  
  const orchRes = await fetch('http://localhost:5000/api/v1/planning/runs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Cookie': cookie },
    body: JSON.stringify({ 
      planningWindow: { 
        start: '2026-09-24T00:00:00Z', 
        end: '2026-09-26T00:00:00Z' 
      } 
    })
  });
  const orchData = await orchRes.json();
  console.log(JSON.stringify(orchData.data, null, 2));
}
test();


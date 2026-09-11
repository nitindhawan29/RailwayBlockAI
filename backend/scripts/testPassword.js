import bcrypt from 'bcryptjs';

const hash = "$2b$12$wIZqhBcMrpUO1JKRMZF9guQDZBzCFGmC43vRtnEA4aH6SMUql9x76";

async function test() {
  const candidates = ["admin123", "Demo@12345", "password", "Password123!", "trd123", "snt123"];
  for (const c of candidates) {
    const match = await bcrypt.compare(c, hash);
    if (match) {
      console.log("MATCH FOUND:", c);
      return;
    }
  }
  console.log("NO MATCH FOUND IN CANDIDATES");
}

test();

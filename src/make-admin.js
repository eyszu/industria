import { db } from './db.js'
const email = process.argv[2]?.toLowerCase()
const result = await db`UPDATE users SET role = 'admin' WHERE email = ${email ?? ''}`
console.log(result.affectedRows ? `${email} is now an admin` : 'No such user. Usage: bun run admin you@example.com')
await db.close()

import { db } from './db.js'

const schema = await Bun.file(new URL('../db/schema.sql', import.meta.url)).text()
const statements = schema.replace(/^--.*$/gm, '').split(';').map(s => s.trim()).filter(Boolean)
for (const statement of statements) await db.unsafe(statement)
await db.close()
console.log('Database ready')

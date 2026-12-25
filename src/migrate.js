import { readdir } from 'node:fs/promises'
import { db } from './db.js'

const dir = new URL('../db/migrations/', import.meta.url)
await db`CREATE TABLE IF NOT EXISTS schema_migrations (
  name VARCHAR(190) PRIMARY KEY, applied_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP)`
const done = new Set((await db`SELECT name FROM schema_migrations`).map(r => r.name))

for (const name of (await readdir(dir)).filter(f => f.endsWith('.sql')).sort()) {
  if (done.has(name)) continue
  const sql = (await Bun.file(new URL(name, dir)).text()).replace(/^\s*--.*$/gm, '')
  // MariaDB commits DDL immediately, so keep every statement safe to re-run.
  for (const statement of sql.split(/;\s*$/m)) if (statement.trim()) await db.unsafe(statement)
  await db`INSERT INTO schema_migrations (name) VALUES (${name})`
  console.log('applied', name)
}
await db.close()

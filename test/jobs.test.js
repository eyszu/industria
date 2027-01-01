// Scheduler and payment fulfilment, run directly against the database.
import { test, expect } from 'bun:test'
import { createHmac } from 'node:crypto'
import { db } from '../src/db.js'
import { runScheduled } from '../src/scheduler.js'
import { verifyStripe, fulfil } from '../src/payments.js'

test('reminders, alert digests, signatures and fulfilment', async () => {
  const run = `s${Date.now()}`
  const { lastInsertRowid: user } = await db`INSERT INTO users (name, email, role, password_hash, is_verified) VALUES ('s', ${run + '@test.local'}, 'business', 'x', 1)`
  const { lastInsertRowid: biz } = await db`INSERT INTO businesses (public_id, user_id, name, category, city, phone, description) VALUES (${crypto.randomUUID()}, ${user}, ${run}, 'x', 'x', '1', 'x')`
  await db`INSERT INTO alerts (user_id, q, city, frequency, token, confirmed, last_sent_at) VALUES (${user}, ${run}, '', 'daily', ${run}, 1, NOW() - INTERVAL 2 DAY)`
  const { lastInsertRowid: job } = await db`INSERT INTO jobs (public_id, business_id, title, salary, description, expires_at) VALUES (${crypto.randomUUID()}, ${biz}, ${run}, 'x', 'x', NOW() + INTERVAL 2 DAY)`

  const mails = [], log = console.log
  console.log = (...args) => mails.push(args.join(' '))
  try { await runScheduled(); await runScheduled() } finally { console.log = log }
  expect(mails.filter(m => m.includes(`"${run}" expires soon`)).length).toBe(1)
  expect(mails.filter(m => m.includes(`${run}, ${run}:`)).length).toBe(1)

  const t = Math.floor(Date.now() / 1000), body = Buffer.from('{}')
  const sig = createHmac('sha256', 'k').update(`${t}.`).update(body).digest('hex')
  expect(verifyStripe(body, `t=${t},v1=${sig}`, 'k')).toBe(true)
  expect(verifyStripe(body, `t=${t},v1=${sig}`, 'wrong')).toBe(false)

  await db`INSERT INTO payments (session_id, user_id, product) VALUES (${run}, ${user}, 'pack5')`
  await fulfil(run); await fulfil(run)
  const [u] = await db`SELECT job_credits FROM users WHERE id = ${user}`
  expect(u.job_credits).toBe(5)
  await db`INSERT INTO payments (session_id, user_id, product, job_id) VALUES (${run + 'f'}, ${user}, 'featured', ${job})`
  await fulfil(run + 'f')
  const [j] = await db`SELECT featured_until > NOW() AS f FROM jobs WHERE id = ${job}`
  expect(Number(j.f)).toBe(1)
  await db`DELETE FROM users WHERE id = ${user}`
})

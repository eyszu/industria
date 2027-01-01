import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'
import { field, read, oneOf } from '../util.js'
import { createBusiness } from './dashboard.js'

export const admin = mortred.Router()
admin.use(requireUser)
admin.use((req, res, next) => {
  if (req.user.role !== 'admin') throw new HttpError(403, 'Administrators only')
  return next()
})
const done = res => res.redirect(303, '/admin')

admin.get('/', async (req, res) => {
  res.render('admin', {
    reviews: await db`SELECT r.public_id, r.kind, r.body, b.name FROM reviews r JOIN businesses b ON b.id = r.business_id WHERE r.status = 'pending'`,
    jobs: await db`SELECT j.public_id, j.title, j.description, b.name FROM jobs j JOIN businesses b ON b.id = j.business_id WHERE j.status = 'pending'`,
    claims: await db`SELECT c.id, c.proof, b.name, u.email FROM claims c JOIN businesses b ON b.id = c.business_id JOIN users u ON u.id = c.user_id WHERE c.status = 'pending'`,
    rules: await db`SELECT * FROM pay_rules ORDER BY region`,
    terms: await db`SELECT term, COUNT(*) AS n, SUM(results = 0) AS empty FROM events WHERE type = 'search' GROUP BY term ORDER BY empty DESC, n DESC LIMIT 30`,
    categories: await db`SELECT id, name FROM categories ORDER BY name`,
  })
})

admin.post('/:kind/:id', async (req, res, next) => {
  if (!['review', 'job'].includes(req.params.kind)) return next()
  const status = oneOf(field(req, 'status'), ['published', 'rejected'])
  if (req.params.kind === 'review') await db`UPDATE reviews SET status = ${status} WHERE public_id = ${req.params.id}`
  else await db`UPDATE jobs SET status = ${status} WHERE public_id = ${req.params.id}`
  done(res)
})

admin.post('/claim/:id', async (req, res) => {
  const status = oneOf(field(req, 'status'), ['approved', 'rejected'])
  await db.begin(async tx => {
    const [claim] = await tx`SELECT * FROM claims WHERE id = ${req.params.id} AND status = 'pending' FOR UPDATE`
    if (!claim) return
    if (status === 'approved') {
      const taken = await tx`UPDATE businesses SET user_id = ${claim.user_id} WHERE id = ${claim.business_id} AND user_id IS NULL`
      if (!taken.affectedRows) throw new HttpError(409, 'This business already has an owner')
      await tx`UPDATE users SET role = 'business' WHERE id = ${claim.user_id} AND role = 'seeker'`
    }
    await tx`UPDATE claims SET status = ${status} WHERE id = ${claim.id}`
  })
  done(res)
})

// Unclaimed listings that an owner can later claim.
admin.post('/businesses', async (req, res) => { await createBusiness(req, null); done(res) })

admin.post('/pay-rules', async (req, res) => {
  const { region } = read(req, { region: 80 })
  const mode = oneOf(field(req, 'mode'), ['off', 'warn', 'block'])
  if (mode === 'off') await db`DELETE FROM pay_rules WHERE region = ${region}`
  else await db`REPLACE INTO pay_rules (region, mode) VALUES (${region}, ${mode})`
  done(res)
})

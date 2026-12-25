import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'
import { field } from '../util.js'

export const dashboard = mortred.Router()
dashboard.use(requireUser)

// Returns trimmed values, or throws if one is empty or too long.
function read(req, limits) {
  return Object.fromEntries(Object.entries(limits).map(([name, max]) => {
    const value = field(req, name)
    if (!value || value.length > max) throw new HttpError(422, `${name} is required (up to ${max} characters)`)
    return [name, value]
  }))
}

dashboard.get('/', async (req, res) => {
  if (req.user.role === 'seeker') {
    const applications = await db`SELECT j.public_id, j.title, j.is_open, b.name FROM applications a
      JOIN jobs j ON j.id = a.job_id JOIN businesses b ON b.id = j.business_id
      WHERE a.user_id = ${req.user.id} ORDER BY a.id DESC`
    return res.render('seeker', { applications })
  }
  const [business] = await db`SELECT * FROM businesses WHERE user_id = ${req.user.id}`
  const id = business?.id ?? 0
  const listings = await db`SELECT * FROM listings WHERE business_id = ${id}`
  const jobs = await db`SELECT * FROM jobs WHERE business_id = ${id} ORDER BY id DESC`
  const applicants = await db`SELECT j.title, u.name, u.email, a.message FROM applications a
    JOIN jobs j ON j.id = a.job_id JOIN users u ON u.id = a.user_id
    WHERE j.business_id = ${id} ORDER BY a.id DESC`
  res.render('dashboard', { business, listings, jobs, applicants })
})

// Everything below is for business accounts.
dashboard.use((req, res, next) => {
  if (req.user.role !== 'business') throw new HttpError(403, 'Business accounts only')
  return next()
})

dashboard.post('/business', async (req, res) => {
  const b = read(req, { name: 120, category: 60, city: 80, phone: 30, description: 2000 })
  await db`INSERT INTO businesses (public_id, user_id, name, category, city, phone, description)
    VALUES (${crypto.randomUUID()}, ${req.user.id}, ${b.name}, ${b.category}, ${b.city}, ${b.phone}, ${b.description})
    ON DUPLICATE KEY UPDATE name = VALUES(name), category = VALUES(category), city = VALUES(city),
      phone = VALUES(phone), description = VALUES(description)`
  res.redirect(303, '/dashboard')
})

async function ownBusiness(req) {
  const [business] = await db`SELECT id FROM businesses WHERE user_id = ${req.user.id}`
  if (!business) throw new HttpError(422, 'Save your business profile first')
  return business.id
}

dashboard.post('/listings', async (req, res) => {
  const l = read(req, { kind: 7, name: 120, price: 13 })
  if (!['product', 'service'].includes(l.kind) || !/^\d{1,10}(\.\d{1,2})?$/.test(l.price))
    throw new HttpError(422, 'Enter a valid type and price')
  await db`INSERT INTO listings (public_id, business_id, kind, name, price)
    VALUES (${crypto.randomUUID()}, ${await ownBusiness(req)}, ${l.kind}, ${l.name}, ${l.price})`
  res.redirect(303, '/dashboard')
})

dashboard.post('/listings/:id/delete', async (req, res) => {
  await db`DELETE FROM listings WHERE public_id = ${req.params.id} AND business_id = ${await ownBusiness(req)}`
  res.redirect(303, '/dashboard')
})

dashboard.post('/jobs', async (req, res) => {
  const j = read(req, { title: 120, salary: 80, description: 5000 })
  await db`INSERT INTO jobs (public_id, business_id, title, salary, description)
    VALUES (${crypto.randomUUID()}, ${await ownBusiness(req)}, ${j.title}, ${j.salary}, ${j.description})`
  res.redirect(303, '/dashboard')
})

dashboard.post('/jobs/:id/close', async (req, res) => {
  await db`UPDATE jobs SET is_open = 0 WHERE public_id = ${req.params.id} AND business_id = ${await ownBusiness(req)}`
  res.redirect(303, '/dashboard')
})

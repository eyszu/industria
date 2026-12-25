import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { field } from '../util.js'

export const pages = mortred.Router()
const like = v => `%${String(v ?? '').trim().replace(/[\\%_]/g, '\\$&')}%`

pages.get('/', async (req, res) => {
  const { q = '', city = '' } = req.query
  const results = await db`SELECT b.public_id, b.name, b.category, b.city, b.phone FROM businesses b
    WHERE b.city LIKE ${like(city)} AND (b.name LIKE ${like(q)} OR b.category LIKE ${like(q)}
      OR EXISTS (SELECT 1 FROM listings l WHERE l.business_id = b.id AND l.name LIKE ${like(q)}))
    ORDER BY b.name LIMIT 50`
  res.render('home', { results, q, city })
})

pages.get('/business/:id', async (req, res) => {
  const [business] = await db`SELECT * FROM businesses WHERE public_id = ${req.params.id}`
  if (!business) throw new HttpError(404, 'No such business')
  const listings = await db`SELECT * FROM listings WHERE business_id = ${business.id} ORDER BY name`
  const jobs = await db`SELECT public_id, title FROM jobs WHERE business_id = ${business.id} AND is_open = 1`
  res.render('business', { business, listings, jobs })
})

pages.get('/jobs', async (req, res) => {
  const jobs = await db`SELECT j.public_id, j.title, j.salary, b.name, b.city FROM jobs j
    JOIN businesses b ON b.id = j.business_id WHERE j.is_open = 1 ORDER BY j.id DESC LIMIT 50`
  res.render('jobs', { jobs })
})

async function findJob(id) {
  const [job] = await db`SELECT j.*, b.name AS business, b.public_id AS business_public_id, b.city FROM jobs j
    JOIN businesses b ON b.id = j.business_id WHERE j.public_id = ${id} AND j.is_open = 1`
  if (!job) throw new HttpError(404, 'This job is closed or does not exist')
  return job
}

pages.get('/jobs/:id', async (req, res) => {
  const job = await findJob(req.params.id)
  const [applied] = req.user
    ? await db`SELECT id FROM applications WHERE job_id = ${job.id} AND user_id = ${req.user.id}` : []
  res.render('job', { job, applied })
})

pages.post('/jobs/:id/apply', async (req, res) => {
  if (!req.user) return res.redirect(303, '/login')
  if (req.user.role !== 'seeker') throw new HttpError(403, 'Only job seekers can apply')
  const job = await findJob(req.params.id)
  const message = field(req, 'message')
  if (!message || message.length > 3000) throw new HttpError(422, 'Write a message of up to 3,000 characters')
  // A second application to the same job is ignored.
  await db`INSERT IGNORE INTO applications (job_id, user_id, message) VALUES (${job.id}, ${req.user.id}, ${message})`
  res.redirect(303, `/jobs/${job.public_id}`)
})

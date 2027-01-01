import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'
import { field, read, oneOf } from '../util.js'

export const applications = mortred.Router()
applications.use(requireUser)

// Only the applicant and the business owner can reach an application.
async function find(req) {
  const [a] = await db`SELECT a.*, j.title, b.name AS business, b.user_id AS owner_id, u.name AS applicant, u.email,
      r.public_id AS resume FROM applications a JOIN jobs j ON j.id = a.job_id JOIN businesses b ON b.id = j.business_id
    JOIN users u ON u.id = a.user_id LEFT JOIN resumes r ON r.id = a.resume_id WHERE a.public_id = ${req.params.id}`
  if (!a || ![a.user_id, a.owner_id].includes(req.user.id)) throw new HttpError(404, 'No such application')
  return { ...a, employer: a.owner_id === req.user.id }
}

applications.get('/:id', async (req, res) => {
  const a = await find(req)
  const entries = await db`SELECT t.body, t.private, t.created_at, u.name FROM thread_entries t JOIN users u ON u.id = t.user_id
    WHERE t.application_id = ${a.id} AND (t.private = 0 OR ${a.employer}) ORDER BY t.id`
  res.render('application', { a, entries })
})

applications.post('/:id/messages', mortred.rateLimit({ name: 'message', max: 30 }), async (req, res) => {
  const a = await find(req), { body } = read(req, { body: 3000 })
  const note = a.employer && field(req, 'private') === '1'
  await db`INSERT INTO thread_entries (application_id, user_id, private, body) VALUES (${a.id}, ${req.user.id}, ${note}, ${body})`
  res.redirect(303, `/applications/${a.public_id}`)
})

applications.post('/:id/status', async (req, res) => {
  const a = await find(req)
  if (!a.employer) throw new HttpError(403, 'Only the employer can change the status')
  const status = oneOf(field(req, 'status'), ['applied', 'screening', 'interview', 'hired', 'rejected'])
  await db`UPDATE applications SET status = ${status} WHERE id = ${a.id}`
  res.redirect(303, `/applications/${a.public_id}`)
})

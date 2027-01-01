import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser, token } from '../auth.js'
import { field, read, oneOf, webUrl, uuid, honeypot, store, track, UPLOADS } from '../util.js'
import { LIVE } from '../search.js'
import { sendConfirmAlert } from '../mail.js'

export const seeker = mortred.Router()
const back = (res, to = '/me') => res.redirect(303, to)

async function liveJob(id) {
  const [job] = await db.unsafe(`SELECT j.id, j.public_id, j.apply_url FROM jobs j WHERE j.public_id = ? AND ${LIVE}`, [id])
  if (!job) throw new HttpError(404, 'This job is closed or does not exist')
  return job
}

seeker.get('/me', requireUser, async (req, res) => {
  const id = req.user.id
  const [profile] = await db`SELECT * FROM profiles WHERE user_id = ${id}`
  res.render('seeker', {
    profile,
    resumes: await db`SELECT public_id, label, file FROM resumes WHERE user_id = ${id}`,
    applications: await db`SELECT a.public_id, a.status, j.title, b.name FROM applications a
      JOIN jobs j ON j.id = a.job_id JOIN businesses b ON b.id = j.business_id WHERE a.user_id = ${id} ORDER BY a.id DESC`,
    saved: await db`SELECT j.public_id, j.title FROM saved_jobs s JOIN jobs j ON j.id = s.job_id WHERE s.user_id = ${id}`,
    alerts: await db`SELECT * FROM alerts WHERE user_id = ${id}`,
  })
})

seeker.post('/me/profile', requireUser, async (req, res) => {
  const p = read(req, { headline: -120, city: -80, skills: -300 })
  await db`INSERT INTO profiles (user_id, headline, city, skills) VALUES (${req.user.id}, ${p.headline}, ${p.city}, ${p.skills})
    ON DUPLICATE KEY UPDATE headline = VALUES(headline), city = VALUES(city), skills = VALUES(skills)`
  back(res)
})

seeker.post('/me/resumes', requireUser, mortred.multipart({ limit: '3mb', maxFiles: 1 }).single('file'), async (req, res) => {
  const r = read(req, { label: 80, content: -8000 })
  if (!r.content && !req.file) throw new HttpError(422, 'Write a resume or upload a PDF')
  const [{ n }] = await db`SELECT COUNT(*) AS n FROM resumes WHERE user_id = ${req.user.id}`
  if (Number(n) >= 5) throw new HttpError(422, 'You can keep up to 5 resumes')
  const file = req.file ? await store(req.file, ['pdf']) : null
  await db`INSERT INTO resumes (public_id, user_id, label, content, file) VALUES (${uuid()}, ${req.user.id}, ${r.label}, ${r.content}, ${file})`
  back(res)
})

// Visible to its owner and to employers who received it with an application.
seeker.get('/resumes/:id', requireUser, async (req, res) => {
  const uid = req.user.id
  const [resume] = await db`SELECT r.* FROM resumes r WHERE r.public_id = ${req.params.id} AND (r.user_id = ${uid}
    OR EXISTS (SELECT 1 FROM applications a JOIN jobs j ON j.id = a.job_id JOIN businesses b ON b.id = j.business_id
      WHERE a.resume_id = r.id AND b.user_id = ${uid}))`
  if (!resume) throw new HttpError(404, 'No such resume')
  if (resume.file) return res.download(resume.file, 'resume.pdf', { root: UPLOADS })
  res.text(resume.content)
})

seeker.post('/jobs/:id/apply', requireUser, mortred.rateLimit({ name: 'apply', max: 20 }), async (req, res) => {
  honeypot(req)
  const job = await liveJob(req.params.id)
  if (job.apply_url) return back(res, job.apply_url)
  const { message, resume } = read(req, { message: -3000, resume: -36 })
  const [chosen] = await db`SELECT id FROM resumes WHERE public_id = ${resume} AND user_id = ${req.user.id}`
  if (!chosen && !message) throw new HttpError(422, 'Attach a resume or write a message')
  const [own] = await db`SELECT 1 AS x FROM jobs j JOIN businesses b ON b.id = j.business_id WHERE j.id = ${job.id} AND b.user_id = ${req.user.id}`
  if (own) throw new HttpError(403, 'You cannot apply to your own job')
  await db`INSERT IGNORE INTO applications (public_id, job_id, user_id, message, resume_id)
    VALUES (${uuid()}, ${job.id}, ${req.user.id}, ${message}, ${chosen?.id ?? null})`
  back(res, `/jobs/${job.public_id}`)
})

seeker.post('/jobs/:id/save', requireUser, async (req, res) => {
  const job = await liveJob(req.params.id)
  const removed = await db`DELETE FROM saved_jobs WHERE user_id = ${req.user.id} AND job_id = ${job.id}`
  if (!removed.affectedRows) await db`INSERT INTO saved_jobs VALUES (${req.user.id}, ${job.id})`
  back(res, `/jobs/${job.public_id}`)
})

// Double opt-in: nothing is sent until the emailed link is confirmed.
seeker.post('/alerts', requireUser, mortred.rateLimit({ name: 'alert', max: 5 }), async (req, res) => {
  const a = read(req, { q: -100, city: -80 })
  const frequency = oneOf(field(req, 'frequency'), ['daily', 'weekly'])
  const key = token()
  await db`INSERT INTO alerts (user_id, q, city, frequency, token) VALUES (${req.user.id}, ${a.q}, ${a.city}, ${frequency}, ${key})`
  const [user] = await db`SELECT email FROM users WHERE id = ${req.user.id}`
  await sendConfirmAlert(user.email, `${process.env.APP_URL}/alerts/confirm/${key}`)
  res.render('message', { title: 'Check your email', text: 'Confirm the link to start receiving this alert.' })
})

seeker.get('/alerts/confirm/:token', async (req, res) => {
  await db`UPDATE alerts SET confirmed = 1 WHERE token = ${req.params.token}`
  res.render('message', { title: 'Alert confirmed', text: 'We will email you new matching jobs.' })
})

// GET only shows a button, so mail scanners that open links do not unsubscribe people.
seeker.get('/alerts/unsubscribe/:token', (req, res) => res.render('unsubscribe', { token: req.params.token }))
seeker.post('/alerts/unsubscribe/:token', async (req, res) => {
  await db`DELETE FROM alerts WHERE token = ${req.params.token}`
  res.render('message', { title: 'Unsubscribed', text: 'You will not receive this alert again.' })
})

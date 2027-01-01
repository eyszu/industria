import { db } from './db.js'
import { findJobs } from './search.js'
import { sendDigest, sendReminder } from './mail.js'

export async function runScheduled() {
  const base = process.env.APP_URL
  const expiring = await db`SELECT j.id, j.title, u.email FROM jobs j JOIN businesses b ON b.id = j.business_id
    JOIN users u ON u.id = b.user_id
    WHERE j.is_open = 1 AND j.reminded_at IS NULL AND j.expires_at BETWEEN NOW() AND NOW() + INTERVAL 3 DAY`
  for (const job of expiring) {
    await sendReminder(job.email, job.title, `${base}/dashboard`)
    await db`UPDATE jobs SET reminded_at = NOW() WHERE id = ${job.id}`
  }
  const due = await db`SELECT a.*, u.email FROM alerts a JOIN users u ON u.id = a.user_id WHERE a.confirmed = 1
    AND a.last_sent_at <= NOW() - INTERVAL IF(a.frequency = 'daily', 1, 7) DAY`
  for (const alert of due) {
    const jobs = await findJobs({ query: {} }, { q: alert.q, city: alert.city, type: '', workplace: '', salary: 0 })
    const fresh = await db`SELECT j.id FROM jobs j JOIN alerts a ON a.id = ${alert.id} WHERE j.created_at > a.last_sent_at`
    const ids = new Set(fresh.map(j => j.id))
    const lines = jobs.filter(j => ids.has(j.id)).map(j => `${j.title}, ${j.name}: ${base}/jobs/${j.public_id}`)
    if (lines.length) await sendDigest(alert.email, lines.join('\n'), `${base}/alerts/unsubscribe/${alert.token}`)
    await db`UPDATE alerts SET last_sent_at = NOW() WHERE id = ${alert.id}`
  }
}

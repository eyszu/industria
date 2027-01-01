import { HttpError } from 'mortred'
import { db } from './db.js'

export const token = () => Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')
const hash = value => new Bun.CryptoHasher('sha256').update(value).digest('hex')

const cookie = { httpOnly: true, sameSite: 'lax', path: '/', secure: process.env.APP_URL.startsWith('https:') }
const WEEK = 7 * 24 * 3_600_000

export async function startSession(res, userId) {
  const sid = token()
  await db`INSERT INTO sessions (id, user_id, expires_at)
           VALUES (${hash(sid)}, ${userId}, NOW() + INTERVAL 7 DAY)`
  res.cookie('sid', sid, { ...cookie, maxAge: WEEK })
}

export async function endSession(req, res) {
  if (req.cookies.sid) await db`DELETE FROM sessions WHERE id = ${hash(req.cookies.sid)}`
  res.clearCookie('sid', cookie)
}

export async function loadUser(req, res, next) {
  const sid = req.cookies.sid
  if (sid) {
    const [user] = await db`SELECT u.id, u.name, u.role FROM sessions s JOIN users u ON u.id = s.user_id
      WHERE s.id = ${hash(sid)} AND s.expires_at > NOW() AND u.is_verified = 1`
    res.locals.user = req.user = user
  }
  return next()
}

export const requireUser = (req, res, next) => req.user ? next() : res.redirect('/login')

// Mortred has no CSRF protection, so reject form posts from other origins.
export function sameOrigin(req, res, next) {
  // Stripe and one-click unsubscribe POSTs carry no Origin; each proves itself with a secret.
  const external = req.path === '/stripe/webhook' || req.path.startsWith('/alerts/unsubscribe/')
  if (req.method === 'POST' && !external && req.get('origin') !== new URL(process.env.APP_URL).origin)
    throw new HttpError(403, 'Cross-origin request blocked')
  return next()
}

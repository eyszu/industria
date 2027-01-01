import mortred from 'mortred'
import { db } from '../db.js'
import { token, startSession, endSession } from '../auth.js'
import { field, honeypot } from '../util.js'
import { sendVerification } from '../mail.js'

export const auth = mortred.Router()
const limit = name => mortred.rateLimit({ name, max: 10 })

auth.get('/register', (req, res) => res.render('register'))

auth.post('/register', limit('register'), async (req, res) => {
  const name = field(req, 'name'), email = field(req, 'email').toLowerCase()
  const password = req.body?.password
  const role = req.body?.role === 'business' ? 'business' : 'seeker'
  honeypot(req)
  if (!name || name.length > 80 || email.length > 190 || !/^\S+@\S+\.\S+$/.test(email)
      || typeof password !== 'string' || password.length < 8)
    return res.status(422).render('register', { error: 'Enter a name, a valid email and a password of 8+ characters.', name, email })

  const verifyToken = token()
  const link = `${process.env.APP_URL}/verify/${verifyToken}`
  try {
    await db`INSERT INTO users (name, email, role, password_hash, verify_token, verification_link, verify_expires_at)
      VALUES (${name}, ${email}, ${role}, ${await Bun.password.hash(password)}, ${verifyToken}, ${link}, NOW() + INTERVAL 1 DAY)`
    await sendVerification(email, link)
  } catch (error) {
    if (error.errno !== 1062) throw error // duplicate email: show the same message
  }
  res.render('message', { title: 'Check your email', text: 'If that address is new, a verification link is on its way.' })
})

auth.get('/verify/:token', async (req, res) => {
  const [user] = await db`SELECT id FROM users
    WHERE verify_token = ${req.params.token} AND verify_expires_at > NOW()`
  if (!user) return res.status(400).render('message', { title: 'Link not valid', text: 'It has expired or was already used.' })
  await db`UPDATE users SET is_verified = 1, verified_at = NOW(), verify_token = NULL WHERE id = ${user.id}`
  res.render('message', { title: 'Email verified', text: 'You can now log in.' })
})

auth.get('/login', (req, res) => res.render('login'))

auth.post('/login', limit('login'), async (req, res) => {
  const email = field(req, 'email').toLowerCase()
  const password = typeof req.body?.password === 'string' ? req.body.password : ''
  const [user] = await db`SELECT id, password_hash, is_verified FROM users WHERE email = ${email}`
  if (!user || !password || !(await Bun.password.verify(password, user.password_hash)))
    return res.status(401).render('login', { error: 'Wrong email or password.', email })
  if (!user.is_verified)
    return res.status(403).render('login', { error: 'Verify your email before logging in.', email })
  await startSession(res, user.id)
  res.redirect(303, '/me')
})

auth.post('/logout', async (req, res) => {
  await endSession(req, res)
  res.redirect(303, '/')
})

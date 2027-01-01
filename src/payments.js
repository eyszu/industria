import { HttpError } from 'mortred'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { db } from './db.js'

export const paidPosting = () => process.env.PAID_POSTING === '1'
export const stripeOn = () => Boolean(process.env.STRIPE_SECRET_KEY)

// Amounts are in centavos.
export const products = {
  single: { name: '1 job post (30 days)', amount: 49900, credits: 1 },
  pack5: { name: '5 job posts (use within 90 days)', amount: 199900, credits: 5 },
  featured: { name: 'Feature a job for 7 days', amount: 29900, credits: 0 },
}

export async function checkout(userId, key, jobId = null) {
  if (!stripeOn()) throw new HttpError(503, 'Payments are not configured')
  const p = products[key]
  const response = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.STRIPE_SECRET_KEY}` },
    body: new URLSearchParams({
      mode: 'payment',
      success_url: `${process.env.APP_URL}/dashboard`,
      cancel_url: `${process.env.APP_URL}/dashboard`,
      'line_items[0][quantity]': '1',
      'line_items[0][price_data][currency]': 'php',
      'line_items[0][price_data][unit_amount]': String(p.amount),
      'line_items[0][price_data][product_data][name]': p.name,
    }),
  })
  const session = await response.json()
  if (!response.ok) throw new HttpError(502, 'The payment provider refused the request')
  await db`INSERT INTO payments (session_id, user_id, product, job_id) VALUES (${session.id}, ${userId}, ${key}, ${jobId})`
  return session.url
}

export function verifyStripe(body, header, secret, now = Date.now() / 1000) {
  const parts = String(header ?? '').split(',').map(p => p.split('='))
  const t = parts.find(p => p[0] === 't')?.[1]
  if (!secret || !t || !(Math.abs(now - Number(t)) <= 300)) return false
  const expected = createHmac('sha256', secret).update(`${t}.`).update(body).digest()
  return parts.some(([k, v]) => k === 'v1' && v?.length === 64 && timingSafeEqual(expected, Buffer.from(v, 'hex')))
}

// Safe to call twice: only the first call finds an unpaid row.
export async function fulfil(sessionId) {
  await db.begin(async tx => {
    const [row] = await tx`SELECT * FROM payments WHERE session_id = ${sessionId} AND paid = 0 FOR UPDATE`
    if (!row) return
    await tx`UPDATE payments SET paid = 1 WHERE session_id = ${sessionId}`
    if (row.product === 'featured')
      await tx`UPDATE jobs SET featured_until = GREATEST(COALESCE(featured_until, NOW()), NOW()) + INTERVAL 7 DAY WHERE id = ${row.job_id}`
    else
      await tx`UPDATE users SET job_credits = IF(credits_expire_at > NOW(), job_credits, 0) + ${products[row.product].credits},
        credits_expire_at = NOW() + INTERVAL 90 DAY WHERE id = ${row.user_id}`
  })
}

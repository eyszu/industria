// End-to-end check against a running server. See README.
import { test, expect } from 'bun:test'
import { db } from '../src/db.js'

const base = process.env.APP_URL, run = Date.now()
async function call(path, { jar = {}, body, headers = {} } = {}) {
  const response = await fetch(base + path, {
    redirect: 'manual', method: body ? 'POST' : 'GET',
    headers: { origin: base, ...(jar.cookie && { cookie: jar.cookie }), ...headers },
    body: body && (body instanceof FormData ? body : new URLSearchParams(body)),
  })
  const cookie = response.headers.get('set-cookie')
  if (cookie) jar.cookie = cookie.split(';')[0]
  return { status: response.status, location: response.headers.get('location'), text: await response.text() }
}
async function account(name, role) {
  const email = `${name}${run}@test.local`, jar = {}
  await call('/register', { body: { name, email, password: 'password123', role } })
  const [u] = await db`SELECT verification_link FROM users WHERE email = ${email}`
  await call(new URL(u.verification_link).pathname)
  expect((await call('/login', { jar, body: { email, password: 'password123' } })).status).toBe(303)
  return { jar, email }
}
const ok = async (path, options, status = 200) => {
  const r = await call(path, options)
  if (r.status !== status) console.log(path, r.status, r.text.slice(0, 600))
  expect(r.status).toBe(status)
  return r
}

test('business, job, application and review flow', async () => {
  const owner = await account('owner', 'business'), seeker = await account('seeker', 'seeker'), boss = await account('admin', 'seeker')
  await db`UPDATE users SET role = 'admin' WHERE email = ${boss.email}`
  const o = { jar: owner.jar }, s = { jar: seeker.jar }, a = { jar: boss.jar }

  const made = await ok('/dashboard/business', { ...o, body: { name: `Cafe ${run}`, category: `Cafe ${run}`, parent: `Food ${run}`, city: 'Manila',
    phone: '0917', description: 'Coffee', lat: '14.5995', lng: '120.9842', price_level: '2', website: 'https://example.com' } }, 303)
  const root = made.location, id = root.split('/').pop()
  await ok(root + '/hours', { ...o, body: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].flatMap(d => [[`opens${d}`, '00:00'], [`closes${d}`, '00:00']])) }, 303)
  await ok(root + '/listings', { ...o, body: { kind: 'product', name: 'Latte', price: '150' } }, 303)
  const photo = new FormData()
  photo.set('photo', new Blob([new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2])]), 'a.png')
  await ok(root + '/photos', { ...o, body: photo }, 303)
  await ok(root, o)
  await ok('/dashboard', o)

  const search = await ok(`/?q=latte&open=1&lat=14.6&lng=120.98&radius=5&price=3&tab=businesses`, {})
  expect(search.text).toContain(`Cafe ${run}`)
  const [{ category_id }] = await db`SELECT category_id FROM businesses WHERE public_id = ${id}`
  const [{ parent_id }] = await db`SELECT parent_id FROM categories WHERE id = ${category_id}`
  expect((await ok(`/?category=${parent_id}`, { headers: { 'x-partial': '1' } })).text).toContain(`Cafe ${run}`)

  await ok('/admin/pay-rules', { ...a, body: { region: `R${run}`, mode: 'block' } }, 303)
  const job = { title: `Barista ${run}`, description: 'Make coffee', job_type: 'part-time', workplace: 'onsite', skills: 'coffee', salary_min: '20000' }
  await ok(root + '/jobs/new', o)
  await ok(root + '/jobs', { ...o, body: job }, 303)
  const [{ public_id: jid }] = await db`SELECT public_id FROM jobs WHERE title = ${job.title}`
  await ok('/dashboard/jobs/' + jid, o)
  await ok('/dashboard/jobs/' + jid, { ...o, body: { ...job, closes_on: '2099-01-01' } }, 303)
  await ok('/dashboard/jobs/' + jid + '/duplicate', { ...o, body: {} }, 303)

  expect((await ok(`/jobs?ask=part-time barista ${run} job in Manila paying 15k`, {})).text).toContain(job.title)
  await ok('/me/profile', { ...s, body: { headline: 'Barista', city: 'Manila', skills: 'coffee' } }, 303)
  expect((await ok('/jobs', s)).text).toContain('Recommended for you')
  const cv = new FormData()
  cv.set('label', 'Main'); cv.set('content', ''); cv.set('file', new Blob(['%PDF-1.4 test']), 'cv.pdf')
  await ok('/me/resumes', { ...s, body: cv }, 303)
  const [resume] = await db`SELECT public_id FROM resumes ORDER BY id DESC LIMIT 1`
  await ok('/jobs/' + jid, s)
  await ok('/jobs/' + jid + '/save', { ...s, body: {} }, 303)
  await ok('/jobs/' + jid + '/apply', { ...s, body: { resume: resume.public_id, message: 'Hi' } }, 303)
  await ok('/resumes/' + resume.public_id, o)
  const [app] = await db`SELECT a.public_id FROM applications a JOIN jobs j ON j.id = a.job_id WHERE j.public_id = ${jid}`
  const thread = '/applications/' + app.public_id
  await ok(thread + '/status', { ...o, body: { status: 'interview' } }, 303)
  await ok(thread + '/messages', { ...o, body: { body: 'secret-note', private: '1' } }, 303)
  expect((await ok(thread, o)).text).toContain('secret-note')
  expect((await ok(thread, s)).text).not.toContain('secret-note')
  await ok(thread, a, 404)
  await ok('/me', s)

  await ok(`/business/${id}/reviews`, { ...s, body: { kind: 'customer', rating: '4', body: 'Nice </script> place' } }, 303)
  await ok(`/business/${id}/reviews`, { ...s, body: { kind: 'employee', rating: '5', body: 'Good team' } }, 303)
  const [review] = await db`SELECT public_id FROM reviews WHERE body LIKE 'Nice%' ORDER BY id DESC LIMIT 1`
  await ok(`/reviews/${review.public_id}/vote`, { ...a, body: { vote: 'helpful' } }, 303)
  await ok(`/dashboard/reviews/${review.public_id}/respond`, { ...o, body: { response: 'Thanks' } }, 303)
  const page = await ok(`/business/${id}`, s)
  expect(page.text).toContain('aggregateRating')
  expect(page.text).not.toContain('Good team')
  expect((await ok('/admin', a)).text).toContain('Good team')
  await ok('/admin', s, 403)
  expect((await ok(`/go/${id}/website`, {}, 302)).location).toBe('https://example.com')

  await ok('/admin/businesses', { ...a, body: { name: `Unowned ${run}`, category: 'Shop', city: 'Cebu', phone: '1', description: 'x' } }, 303)
  const [free] = await db`SELECT id, public_id FROM businesses WHERE name = ${'Unowned ' + run}`
  await ok(`/business/${free.public_id}/claim`, { ...s, body: { proof: 'permit' } })
  const [claim] = await db`SELECT id FROM claims WHERE business_id = ${free.id}`
  await ok('/admin/claim/' + claim.id, { ...a, body: { status: 'approved' } }, 303)
  await ok('/dashboard/business/' + free.public_id, s)

  await ok('/alerts', { ...s, body: { q: 'barista', city: '', frequency: 'daily' } })
  const [alert] = await db`SELECT token FROM alerts ORDER BY id DESC LIMIT 1`
  await ok('/alerts/confirm/' + alert.token, {})
  await ok('/alerts/unsubscribe/' + alert.token, { body: { 'List-Unsubscribe': 'One-Click' }, headers: { origin: '' } })

  await ok('/dashboard/jobs/' + jid + '/fill', { ...o, body: {} }, 303)
  await ok('/jobs/' + jid, {}, 410)
  expect((await ok('/sitemap.xml', {})).text).toContain(id)
  await ok('/stripe/webhook', { body: { x: '1' } }, 400)
  await db`DELETE FROM pay_rules WHERE region = ${'R' + run}`
}, 30000)

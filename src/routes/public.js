import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'
import { field, param, read, oneOf, uuid, honeypot, looksSpammy, track, UPLOADS } from '../util.js'
import { findBusinesses, findJobs, parseNatural, recommend, manilaNow, LIVE } from '../search.js'
import { verifyStripe, fulfil } from '../payments.js'

export const pages = mortred.Router()
const base = () => process.env.APP_URL
const categories = () => db`SELECT id, name, parent_id FROM categories ORDER BY name`
// Stops user text from closing the <script> element.
const jsonLd = data => JSON.stringify(data).replace(/</g, '\\u003c')

async function logSearch(req, term, count) {
  if (term) await track('search', { user: req.user?.id ?? null, term: term.toLowerCase().slice(0, 100), results: count })
}

pages.get('/', async (req, res) => {
  const q = param(req, 'q'), city = param(req, 'city'), tab = param(req, 'tab') || 'all'
  const results = tab === 'jobs' ? [] : await findBusinesses(req)
  const jobs = tab === 'businesses' ? [] : (await findJobs(req, { q, city })).slice(0, tab === 'jobs' ? 50 : 10)
  // Instant-filter requests fire while typing, so only full searches are recorded.
  if (!req.get('x-partial')) await logSearch(req, q, results.length + jobs.length)
  for (const b of results) b.rating = b.rating && Number(b.rating), b.reviews = Number(b.reviews)
  res.vary('x-partial')
  res.render(req.get('x-partial') ? '_results' : 'home',
    { results, jobs, q, city, tab, query: req.query, categories: await categories() })
})

pages.get('/jobs', async (req, res) => {
  const natural = param(req, 'ask')
  const filters = natural ? parseNatural(natural) : {}
  const jobs = await findJobs(req, filters)
  await logSearch(req, filters.q ?? param(req, 'q'), jobs.length)
  for (const j of jobs) await track('impression', { job: j.id })
  res.render('jobs', {
    jobs, query: { ...req.query, ...filters }, ask: natural, categories: await categories(),
    recommended: req.user?.role === 'seeker' ? await recommend(req, req.user.id) : [],
  })
})

async function findBusiness(id) {
  const [business] = await db`SELECT * FROM businesses WHERE public_id = ${id}`
  if (!business) throw new HttpError(404, 'No such business')
  return business
}

pages.get('/business/:id', async (req, res) => {
  const business = await findBusiness(req.params.id)
  const listings = await db`SELECT * FROM listings WHERE business_id = ${business.id} ORDER BY name`
  const jobs = await db.unsafe(`SELECT j.public_id, j.title, j.salary FROM jobs j WHERE j.business_id = ? AND ${LIVE}`, [business.id])
  const reviews = await db`SELECT r.*, u.name,
      (SELECT COUNT(*) FROM review_votes v WHERE v.review_id = r.id AND v.vote = 'helpful') AS helpful,
      (SELECT COUNT(*) FROM review_votes v WHERE v.review_id = r.id AND v.vote = 'cool') AS cool
    FROM reviews r JOIN users u ON u.id = r.user_id
    WHERE r.business_id = ${business.id} AND r.status = 'published' ORDER BY r.id DESC`
  const hours = await db`SELECT * FROM business_hours WHERE business_id = ${business.id} ORDER BY day`
  const photos = await db`SELECT public_id FROM photos WHERE business_id = ${business.id}`
  const customer = reviews.filter(r => r.kind === 'customer')
  const rating = customer.length ? (customer.reduce((sum, r) => sum + r.rating, 0) / customer.length).toFixed(1) : null
  await track('view', { business: business.id })
  res.render('business', {
    business, listings, jobs, reviews, hours, photos, rating, today: manilaNow().day,
    owner: req.user && req.user.id === business.user_id,
    jsonld: jsonLd({
      '@context': 'https://schema.org', '@type': 'LocalBusiness', name: business.name,
      url: `${base()}/business/${business.public_id}`, telephone: business.phone,
      address: { '@type': 'PostalAddress', streetAddress: business.address, addressLocality: business.city, addressCountry: 'PH' },
      ...(business.lat != null && { geo: { '@type': 'GeoCoordinates', latitude: Number(business.lat), longitude: Number(business.lng) } }),
      ...(rating && { aggregateRating: { '@type': 'AggregateRating', ratingValue: rating, reviewCount: customer.length } }),
    }),
  })
})

// Counts a click, then sends the visitor on.
pages.get('/go/:id/:kind', async (req, res) => {
  const b = await findBusiness(req.params.id)
  const targets = {
    phone: b.phone && `tel:${b.phone.replace(/[^\d+]/g, '')}`,
    email: b.email && `mailto:${b.email}`,
    website: b.website,
    directions: `https://www.openstreetmap.org/search?query=${encodeURIComponent(
      b.lat != null ? `${b.lat},${b.lng}` : `${b.address} ${b.city}`)}`,
  }
  const target = Object.hasOwn(targets, req.params.kind) && targets[req.params.kind]
  if (!target) throw new HttpError(404, 'Not available')
  await track(req.params.kind, { business: b.id })
  res.redirect(target)
})

pages.get('/photos/:id', async (req, res) => {
  const [photo] = await db`SELECT file FROM photos WHERE public_id = ${req.params.id}`
  if (!photo) throw new HttpError(404, 'No such photo')
  return res.sendFile(photo.file, { root: UPLOADS })
})

pages.post('/business/:id/reviews', requireUser, mortred.rateLimit({ name: 'review', max: 5 }), async (req, res) => {
  honeypot(req)
  const business = await findBusiness(req.params.id)
  if (business.user_id === req.user.id) throw new HttpError(403, 'You cannot review your own business')
  const { body } = read(req, { body: 3000 })
  const rating = Number(oneOf(field(req, 'rating'), ['1', '2', '3', '4', '5']))
  const kind = oneOf(field(req, 'kind'), ['customer', 'employee', 'applicant'])
  if (kind === 'applicant') {
    const [applied] = await db`SELECT a.id FROM applications a JOIN jobs j ON j.id = a.job_id
      WHERE j.business_id = ${business.id} AND a.user_id = ${req.user.id} LIMIT 1`
    if (!applied) throw new HttpError(403, 'Apply to a job here before writing an applicant review')
  }
  // Employment cannot be checked automatically, so employee reviews are always moderated.
  const status = kind === 'employee' || looksSpammy(body) ? 'pending' : 'published'
  await db`INSERT INTO reviews (public_id, business_id, user_id, kind, rating, body, status)
    VALUES (${uuid()}, ${business.id}, ${req.user.id}, ${kind}, ${rating}, ${body}, ${status})
    ON DUPLICATE KEY UPDATE rating = VALUES(rating), body = VALUES(body), response = NULL,
      status = IF(status = 'rejected', 'pending', VALUES(status))`
  res.redirect(303, `/business/${business.public_id}`)
})

pages.post('/reviews/:id/vote', requireUser, async (req, res) => {
  const vote = oneOf(field(req, 'vote'), ['helpful', 'cool'])
  const [review] = await db`SELECT r.id, r.user_id, b.public_id FROM reviews r JOIN businesses b ON b.id = r.business_id
    WHERE r.public_id = ${req.params.id} AND r.status = 'published'`
  if (!review) throw new HttpError(404, 'No such review')
  if (review.user_id === req.user.id) throw new HttpError(403, 'You cannot vote on your own review')
  const [voted] = await db`SELECT 1 AS x FROM review_votes WHERE review_id = ${review.id} AND user_id = ${req.user.id} AND vote = ${vote}`
  if (voted) await db`DELETE FROM review_votes WHERE review_id = ${review.id} AND user_id = ${req.user.id} AND vote = ${vote}`
  else await db`INSERT IGNORE INTO review_votes VALUES (${review.id}, ${req.user.id}, ${vote})`
  res.redirect(303, `/business/${review.public_id}`)
})

pages.post('/business/:id/claim', requireUser, async (req, res) => {
  const business = await findBusiness(req.params.id)
  if (business.user_id) throw new HttpError(409, 'This business already has an owner')
  const { proof } = read(req, { proof: 500 })
  await db`INSERT IGNORE INTO claims (business_id, user_id, proof) VALUES (${business.id}, ${req.user.id}, ${proof})`
  res.render('message', { title: 'Claim sent', text: 'An administrator will check it.' })
})

pages.get('/jobs/:id', async (req, res) => {
  const [job] = await db`SELECT j.*, b.id AS bid, b.user_id AS owner_id, b.name AS business, b.public_id AS business_public_id,
      b.city, b.region, b.address, b.website FROM jobs j JOIN businesses b ON b.id = j.business_id WHERE j.public_id = ${req.params.id}`
  if (!job || job.status !== 'published') throw new HttpError(404, 'No such job')
  const [live] = await db.unsafe(`SELECT j.id FROM jobs j WHERE j.id = ? AND ${LIVE}`, [job.id])
  if (!live) throw new HttpError(410, 'This job is closed or has expired')
  const uid = req.user?.id ?? 0
  const [applied] = await db`SELECT public_id FROM applications WHERE job_id = ${job.id} AND user_id = ${uid}`
  const [saved] = await db`SELECT 1 AS x FROM saved_jobs WHERE job_id = ${job.id} AND user_id = ${uid}`
  const resumes = await db`SELECT public_id, label FROM resumes WHERE user_id = ${uid}`
  const [logo] = await db`SELECT public_id FROM photos WHERE business_id = ${job.bid} ORDER BY id LIMIT 1`
  await track('view', { job: job.id })
  res.render('job', {
    logo, job, applied, saved, resumes,
    jsonld: jsonLd({
      '@context': 'https://schema.org', '@type': 'JobPosting', title: job.title, description: job.description,
      datePosted: job.created_at, validThrough: job.closes_on && job.closes_on < job.expires_at ? job.closes_on : job.expires_at,
      employmentType: { 'full-time': 'FULL_TIME', 'part-time': 'PART_TIME', contract: 'CONTRACTOR', internship: 'INTERN' }[job.job_type],
      hiringOrganization: { '@type': 'Organization', name: job.business, ...(job.website && { sameAs: job.website }) },
      jobLocation: { '@type': 'Place', address: { '@type': 'PostalAddress', streetAddress: job.address, addressLocality: job.city, addressRegion: job.region, addressCountry: 'PH' } },
      ...(job.workplace === 'remote' && { jobLocationType: 'TELECOMMUTE', applicantLocationRequirements: { '@type': 'Country', name: 'Philippines' } }),
      ...(job.salary_min && { baseSalary: { '@type': 'MonetaryAmount', currency: 'PHP', value: { '@type': 'QuantitativeValue', minValue: job.salary_min, maxValue: job.salary_max ?? job.salary_min, unitText: 'MONTH' } } }),
    }),
  })
})

pages.get('/sitemap.xml', async (req, res) => {
  const businesses = await db`SELECT public_id FROM businesses LIMIT 25000`
  const jobs = await db.unsafe(`SELECT j.public_id FROM jobs j WHERE ${LIVE} LIMIT 24000`)
  const urls = ['/', '/jobs', ...businesses.map(b => `/business/${b.public_id}`), ...jobs.map(j => `/jobs/${j.public_id}`)]
  res.type('xml').send(`<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">${
    urls.map(u => `<url><loc>${base()}${u}</loc></url>`).join('')}</urlset>`)
})

pages.post('/stripe/webhook', mortred.raw({ type: 'application/json' }), async (req, res) => {
  if (!verifyStripe(req.body, req.get('stripe-signature'), process.env.STRIPE_WEBHOOK_SECRET))
    throw new HttpError(400, 'Bad signature')
  const event = JSON.parse(Buffer.from(req.body).toString())
  if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
      && event.data.object.payment_status === 'paid') await fulfil(event.data.object.id)
  res.json({ received: true })
})

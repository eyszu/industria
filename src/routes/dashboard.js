import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'
import { field, read, oneOf, webUrl, uuid, looksSpammy, store } from '../util.js'
import { checkout, paidPosting, stripeOn, products } from '../payments.js'

export const dashboard = mortred.Router()
dashboard.use(requireUser)
dashboard.use((req, res, next) => {
  if (req.user.role === 'seeker') return res.redirect('/me')
  return next()
})

async function ownBusiness(req) {
  const [business] = await db`SELECT * FROM businesses WHERE public_id = ${req.params.business} AND user_id = ${req.user.id}`
  if (!business) throw new HttpError(404, 'No such business of yours')
  return business
}
async function ownJob(req) {
  const [job] = await db`SELECT j.*, b.public_id AS business_public_id, b.region FROM jobs j
    JOIN businesses b ON b.id = j.business_id WHERE j.public_id = ${req.params.job} AND b.user_id = ${req.user.id}`
  if (!job) throw new HttpError(404, 'No such job of yours')
  return job
}
const manage = (res, business) => res.redirect(303, `/dashboard/business/${business}`)

dashboard.get('/', async (req, res) => {
  const [credits] = await db`SELECT IF(credits_expire_at > NOW(), job_credits, 0) AS n FROM users WHERE id = ${req.user.id}`
  res.render('dashboard', {
    businesses: await db`SELECT public_id, name, city FROM businesses WHERE user_id = ${req.user.id}`,
    credits: Number(credits.n ?? 0), paid: paidPosting(), stripe: stripeOn(), products,
    categories: await db`SELECT id, name FROM categories ORDER BY name`,
  })
})

async function profileValues(req) {
  const b = read(req, { name: 120, category: 60, parent: -60, city: 80, region: -80, address: -200,
    phone: 30, email: -190, website: -300, description: 2000, lat: -12, lng: -12, price_level: -1 })
  webUrl(b.website)
  const lat = b.lat ? Number(b.lat) : null, lng = b.lng ? Number(b.lng) : null
  if ((lat === null) !== (lng === null) || (lat !== null && !(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)))
    throw new HttpError(422, 'Enter both a valid latitude and longitude, or neither')
  const price = b.price_level ? Number(oneOf(b.price_level, ['1', '2', '3', '4'])) : null
  let parent = null
  if (b.parent) {
    await db`INSERT IGNORE INTO categories (name) VALUES (${b.parent})`
    ;[{ id: parent }] = await db`SELECT id FROM categories WHERE name = ${b.parent}`
  }
  // An existing category keeps its place in the tree.
  await db`INSERT IGNORE INTO categories (name, parent_id) VALUES (${b.category}, ${parent})`
  const [category] = await db`SELECT id FROM categories WHERE name = ${b.category}`
  return { ...b, lat, lng, price, category_id: category.id }
}

export async function createBusiness(req, owner) {
  const b = await profileValues(req), id = uuid()
  await db`INSERT INTO businesses (public_id, user_id, name, category, category_id, city, region, address, phone, email, website, description, lat, lng, price_level)
    VALUES (${id}, ${owner}, ${b.name}, ${b.category}, ${b.category_id}, ${b.city}, ${b.region}, ${b.address}, ${b.phone},
      ${b.email}, ${b.website}, ${b.description}, ${b.lat}, ${b.lng}, ${b.price})`
  return id
}

dashboard.post('/business', async (req, res) => manage(res, await createBusiness(req, req.user.id)))

dashboard.get('/business/:business', async (req, res) => {
  const business = await ownBusiness(req), id = business.id
  const events = await db`SELECT type, COUNT(*) AS n FROM events WHERE business_id = ${id} GROUP BY type`
  const hours = await db`SELECT * FROM business_hours WHERE business_id = ${id}`
  res.render('manage', {
    stripe: stripeOn(), business, hours: Object.fromEntries(hours.map(h => [h.day, h])),
    listings: await db`SELECT * FROM listings WHERE business_id = ${id}`,
    photos: await db`SELECT public_id FROM photos WHERE business_id = ${id}`,
    jobs: await db`SELECT j.*,
        (SELECT COUNT(*) FROM applications a WHERE a.job_id = j.id) AS applications,
        (SELECT COUNT(*) FROM events e WHERE e.job_id = j.id AND e.type = 'view') AS views,
        (SELECT COUNT(*) FROM events e WHERE e.job_id = j.id AND e.type = 'impression') AS impressions
      FROM jobs j WHERE j.business_id = ${id} ORDER BY j.id DESC`,
    applicants: await db`SELECT a.public_id, a.status, j.title, u.name FROM applications a
      JOIN jobs j ON j.id = a.job_id JOIN users u ON u.id = a.user_id WHERE j.business_id = ${id} ORDER BY a.id DESC`,
    reviews: await db`SELECT r.public_id, r.rating, r.kind, r.body, r.response, u.name FROM reviews r
      JOIN users u ON u.id = r.user_id WHERE r.business_id = ${id} AND r.status = 'published' ORDER BY r.id DESC`,
    stats: events.map(e => ({ type: e.type, n: Number(e.n) })),
    categories: await db`SELECT id, name FROM categories ORDER BY name`,
  })
})

dashboard.post('/business/:business', async (req, res) => {
  const current = await ownBusiness(req), b = await profileValues(req)
  await db`UPDATE businesses SET name = ${b.name}, category = ${b.category}, category_id = ${b.category_id}, city = ${b.city},
    region = ${b.region}, address = ${b.address}, phone = ${b.phone}, email = ${b.email}, website = ${b.website},
    description = ${b.description}, lat = ${b.lat}, lng = ${b.lng}, price_level = ${b.price} WHERE id = ${current.id}`
  manage(res, current.public_id)
})

dashboard.post('/business/:business/hours', async (req, res) => {
  const business = await ownBusiness(req), rows = []
  for (let day = 0; day < 7; day++) {
    const opens = field(req, `opens${day}`), closes = field(req, `closes${day}`)
    if (!opens && !closes) continue
    if (![opens, closes].every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t))) throw new HttpError(422, 'Give both an opening and closing time')
    rows.push([day, opens, closes])
  }
  await db.begin(async tx => {
    await tx`DELETE FROM business_hours WHERE business_id = ${business.id}`
    for (const [day, opens, closes] of rows) await tx`INSERT INTO business_hours VALUES (${business.id}, ${day}, ${opens}, ${closes})`
  })
  manage(res, business.public_id)
})

dashboard.post('/business/:business/photos', mortred.multipart({ limit: '6mb', maxFiles: 1 }).single('photo'), async (req, res) => {
  const business = await ownBusiness(req)
  if (!req.file) throw new HttpError(422, 'Choose a photo')
  const [{ n }] = await db`SELECT COUNT(*) AS n FROM photos WHERE business_id = ${business.id}`
  if (Number(n) >= 8) throw new HttpError(422, 'Up to 8 photos')
  await db`INSERT INTO photos (public_id, business_id, file) VALUES (${uuid()}, ${business.id}, ${await store(req.file, ['jpg', 'png'])})`
  manage(res, business.public_id)
})

dashboard.post('/business/:business/listings', async (req, res) => {
  const business = await ownBusiness(req), l = read(req, { kind: 7, name: 120, price: 13 })
  oneOf(l.kind, ['product', 'service'])
  if (!/^\d{1,10}(\.\d{1,2})?$/.test(l.price)) throw new HttpError(422, 'Enter a valid price')
  await db`INSERT INTO listings (public_id, business_id, kind, name, price) VALUES (${uuid()}, ${business.id}, ${l.kind}, ${l.name}, ${l.price})`
  manage(res, business.public_id)
})

dashboard.post('/business/:business/listings/:listing/delete', async (req, res) => {
  const business = await ownBusiness(req)
  await db`DELETE FROM listings WHERE public_id = ${req.params.listing} AND business_id = ${business.id}`
  manage(res, business.public_id)
})

async function jobValues(req, region) {
  const j = read(req, { title: 120, salary: -80, description: 5000, skills: -300, apply_url: -300,
    closes_on: -10, salary_min: -8, salary_max: -8, job_type: 10, workplace: 6 })
  oneOf(j.job_type, ['full-time', 'part-time', 'contract', 'internship'])
  oneOf(j.workplace, ['onsite', 'remote', 'hybrid'])
  webUrl(j.apply_url)
  if (j.closes_on && !/^\d{4}-\d\d-\d\d$/.test(j.closes_on)) throw new HttpError(422, 'Closing date must be a date')
  const [min, max] = [j.salary_min, j.salary_max].map(v => {
    if (v && !/^\d+$/.test(v)) throw new HttpError(422, 'Salary figures must be whole pesos per month')
    return v ? Number(v) : null
  })
  if (min && max && max < min) throw new HttpError(422, 'Maximum salary is below the minimum')
  const [rule] = await db`SELECT mode FROM pay_rules WHERE region = ${region}`
  if (rule?.mode === 'block' && !min) throw new HttpError(422, `Jobs in ${region} must state a salary figure`)
  const salary = j.salary || (min ? `₱${min.toLocaleString('en-PH')}${max ? ` to ₱${max.toLocaleString('en-PH')}` : ''} a month` : 'Not stated')
  return { ...j, salary, min, max, closes: j.closes_on || null,
    status: looksSpammy(`${j.title} ${j.description}`) ? 'pending' : 'published', warn: rule?.mode === 'warn' && !min }
}

// Returns false when the user has no posting credit left.
async function spendCredit(userId) {
  if (!paidPosting()) return true
  const used = await db`UPDATE users SET job_credits = job_credits - 1
    WHERE id = ${userId} AND job_credits > 0 AND credits_expire_at > NOW()`
  return used.affectedRows === 1
}
const needCredit = () => new HttpError(402, 'Buy a job post or package on your dashboard first')

dashboard.get('/business/:business/jobs/new', async (req, res) => {
  const business = await ownBusiness(req)
  const [rule] = await db`SELECT mode FROM pay_rules WHERE region = ${business.region}`
  res.render('job_form', { action: `/dashboard/business/${business.public_id}/jobs`, job: {}, rule })
})

dashboard.post('/business/:business/jobs', async (req, res) => {
  const business = await ownBusiness(req), j = await jobValues(req, business.region)
  if (!(await spendCredit(req.user.id))) throw needCredit()
  await db`INSERT INTO jobs (public_id, business_id, title, salary, description, job_type, workplace, salary_min, salary_max, skills, apply_url, closes_on, status, expires_at)
    VALUES (${uuid()}, ${business.id}, ${j.title}, ${j.salary}, ${j.description}, ${j.job_type}, ${j.workplace}, ${j.min}, ${j.max},
      ${j.skills}, ${j.apply_url}, ${j.closes}, ${j.status}, NOW() + INTERVAL 30 DAY)`
  if (j.warn) return res.render('message', { title: 'Posted, with a pay warning', text: 'This region expects a salary figure. Edit the job to add one.' })
  manage(res, business.public_id)
})

dashboard.get('/jobs/:job', async (req, res) => {
  const job = await ownJob(req)
  const [rule] = await db`SELECT mode FROM pay_rules WHERE region = ${job.region}`
  res.render('job_form', { action: `/dashboard/jobs/${job.public_id}`, job, rule })
})

dashboard.post('/jobs/:job', async (req, res) => {
  const job = await ownJob(req), j = await jobValues(req, job.region)
  // A rejected job goes back to the queue rather than straight back online.
  const status = job.status === 'published' ? j.status : 'pending'
  await db`UPDATE jobs SET title = ${j.title}, salary = ${j.salary}, description = ${j.description}, job_type = ${j.job_type},
    workplace = ${j.workplace}, salary_min = ${j.min}, salary_max = ${j.max}, skills = ${j.skills}, apply_url = ${j.apply_url},
    closes_on = ${j.closes}, status = ${status} WHERE id = ${job.id}`
  manage(res, job.business_public_id)
})

dashboard.post('/jobs/:job/:action', async (req, res) => {
  const job = await ownJob(req)
  const action = oneOf(req.params.action, ['fill', 'delete', 'duplicate', 'renew', 'feature'])
  if (action === 'feature') return res.redirect(303, await checkout(req.user.id, 'featured', job.id))
  if (action === 'fill') await db`UPDATE jobs SET is_open = 0 WHERE id = ${job.id}`
  if (action === 'delete') await db`DELETE FROM jobs WHERE id = ${job.id}`
  if (action === 'duplicate' || action === 'renew') {
    if (!(await spendCredit(req.user.id))) throw needCredit()
    if (action === 'renew') await db`UPDATE jobs SET is_open = 1, expires_at = NOW() + INTERVAL 30 DAY, reminded_at = NULL WHERE id = ${job.id}`
    else await db`INSERT INTO jobs (public_id, business_id, title, salary, description, job_type, workplace, salary_min, salary_max, skills, apply_url, status, expires_at)
      SELECT ${uuid()}, business_id, title, salary, description, job_type, workplace, salary_min, salary_max, skills, apply_url, status, NOW() + INTERVAL 30 DAY
      FROM jobs WHERE id = ${job.id}`
  }
  manage(res, job.business_public_id)
})

dashboard.post('/reviews/:review/respond', async (req, res) => {
  const { response } = read(req, { response: 2000 })
  const [review] = await db`SELECT r.id, b.public_id FROM reviews r JOIN businesses b ON b.id = r.business_id
    WHERE r.public_id = ${req.params.review} AND b.user_id = ${req.user.id} AND r.status = 'published'`
  if (!review) throw new HttpError(404, 'No such review')
  await db`UPDATE reviews SET response = ${response} WHERE id = ${review.id}`
  manage(res, review.public_id)
})

dashboard.post('/buy/:product', async (req, res) => {
  const product = oneOf(req.params.product, ['single', 'pack5'])
  res.redirect(303, await checkout(req.user.id, product))
})

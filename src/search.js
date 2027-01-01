import { db } from './db.js'
import { param } from './util.js'

const like = v => `%${v.replace(/[\\%_]/g, '\\$&')}%`
export const LIVE = `j.is_open = 1 AND j.status = 'published' AND j.expires_at > NOW()
  AND (j.closes_on IS NULL OR j.closes_on >= CURDATE())`

export function manilaNow() {
  const d = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Manila' }))
  return { day: d.getDay(), time: d.toTimeString().slice(0, 8) }
}

// Kilometres between the row's business and a point.
function distance(req, where, args) {
  const lat = Number(param(req, 'lat') || NaN), lng = Number(param(req, 'lng') || NaN)
  const radius = Number(param(req, 'radius')) || 10
  if (!(Math.abs(lat) <= 90 && Math.abs(lng) <= 180)) return
  where.push(`6371 * ACOS(LEAST(1, COS(RADIANS(b.lat)) * COS(RADIANS(?)) * COS(RADIANS(b.lng) - RADIANS(?))
    + SIN(RADIANS(b.lat)) * SIN(RADIANS(?)))) <= ?`)
  args.push(lat, lng, lat, radius)
}

export async function findBusinesses(req, q = param(req, 'q'), city = param(req, 'city')) {
  const where = ['1 = 1'], args = []
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 6)) {
    where.push(`(b.name LIKE ? OR b.category LIKE ? OR b.description LIKE ?
      OR EXISTS (SELECT 1 FROM listings l WHERE l.business_id = b.id AND l.name LIKE ?))`)
    args.push(like(word), like(word), like(word), like(word))
  }
  if (city) { where.push('b.city LIKE ?'); args.push(like(city)) }
  const category = Number(param(req, 'category'))
  if (category) {
    where.push(`b.category_id IN (WITH RECURSIVE t AS (SELECT id FROM categories WHERE id = ?
      UNION SELECT c.id FROM categories c JOIN t ON c.parent_id = t.id) SELECT id FROM t)`)
    args.push(category)
  }
  const price = Number(param(req, 'price'))
  if (price) { where.push('b.price_level <= ?'); args.push(price) }
  if (param(req, 'open')) {
    const { day, time } = manilaNow()
    // closes <= opens means the shift runs past midnight.
    where.push(`EXISTS (SELECT 1 FROM business_hours h WHERE h.business_id = b.id AND (
      (h.day = ? AND h.opens <= ? AND (h.closes > ? OR h.closes <= h.opens))
      OR (h.day = ? AND h.closes <= h.opens AND h.closes > ?)))`)
    args.push(day, time, time, (day + 6) % 7, time)
  }
  distance(req, where, args)
  args.push(Number(param(req, 'rating')) || 0)
  return db.unsafe(`SELECT b.public_id, b.name, b.category, b.city, b.address, b.phone, b.lat, b.lng, b.price_level,
      ROUND(AVG(r.rating), 1) AS rating, COUNT(r.id) AS reviews
    FROM businesses b LEFT JOIN reviews r ON r.business_id = b.id AND r.kind = 'customer' AND r.status = 'published'
    WHERE ${where.join(' AND ')} GROUP BY b.id HAVING COALESCE(rating, 0) >= ? ORDER BY b.name LIMIT 50`, args)
}

export async function findJobs(req, f = {}) {
  const q = f.q ?? param(req, 'q'), city = f.city ?? param(req, 'city')
  const where = [LIVE], args = []
  for (const word of q.split(/\s+/).filter(Boolean).slice(0, 6)) {
    where.push('(j.title LIKE ? OR j.description LIKE ? OR j.skills LIKE ? OR b.name LIKE ?)')
    args.push(like(word), like(word), like(word), like(word))
  }
  if (city) { where.push('b.city LIKE ?'); args.push(like(city)) }
  for (const [key, column] of [['type', 'j.job_type'], ['workplace', 'j.workplace']]) {
    const value = f[key] ?? param(req, key)
    if (value) { where.push(`${column} = ?`); args.push(value) }
  }
  const salary = Number(f.salary ?? param(req, 'salary'))
  if (salary) { where.push('COALESCE(j.salary_max, j.salary_min) >= ?'); args.push(salary) }
  const category = Number(param(req, 'category'))
  if (category) { where.push('b.category_id IN (SELECT id FROM categories WHERE id = ? OR parent_id = ?)'); args.push(category, category) }
  const before = param(req, 'closing')
  if (/^\d{4}-\d\d-\d\d$/.test(before)) { where.push('j.closes_on <= ?'); args.push(before) }
  distance(req, where, args)
  return db.unsafe(`SELECT j.id, j.public_id, j.title, j.salary, j.skills, j.job_type, j.workplace,
      b.name, b.city, b.category_id, (j.featured_until > NOW()) AS featured
    FROM jobs j JOIN businesses b ON b.id = j.business_id WHERE ${where.join(' AND ')}
    ORDER BY featured DESC, j.id DESC LIMIT 100`, args)
}

// Rule-based reading of "find me a remote part-time analyst job in Manila paying 30k".
export function parseNatural(text) {
  const f = {}
  let s = ` ${text.toLowerCase()} `
  const take = (re, key, value) => { const m = s.match(re); if (m) { f[key] = value(m); s = s.replace(m[0], ' ') } }
  take(/\b(full|part)[- ]?time\b/, 'type', m => `${m[1]}-time`)
  take(/\b(internship|contract)\b/, 'type', m => m[1])
  take(/\b(remote|hybrid|onsite)\b/, 'workplace', m => m[1])
  take(/\b(?:paying|salary|at least|over|above)(?: of| at least)?\s*₱?\s*([\d,]+)(k)?\b/, 'salary', m => Number(m[1].replaceAll(',', '')) * (m[2] ? 1000 : 1))
  take(/\s(?:in|near|at)\s+([\p{L} .-]+?)\s*[?.!]?\s*$/u, 'city', m => m[1].trim())
  f.q = s.replace(/\b(find|show|search|looking|look|for|me|i|am|want|need|an?|the|jobs?|work|openings?|positions?|as|please)\b/g, ' ')
    .replace(/[?!.,]/g, ' ').replace(/\s+/g, ' ').trim()
  return f
}

export async function recommend(req, userId) {
  const [profile] = await db`SELECT * FROM profiles WHERE user_id = ${userId}`
  const searches = await db`SELECT term FROM events WHERE user_id = ${userId} AND type = 'search' AND term <> '' ORDER BY id DESC LIMIT 10`
  const words = new Set([profile?.skills, profile?.headline, ...searches.map(s => s.term)]
    .join(' ').toLowerCase().split(/[\s,]+/).filter(w => w.length > 1))
  const applied = new Set((await db`SELECT job_id FROM applications WHERE user_id = ${userId}`).map(a => a.job_id))
  return (await findJobs(req, { q: '', city: '', type: '', workplace: '', salary: 0 }))
    .filter(j => !applied.has(j.id))
    .map(j => {
      const hits = `${j.title} ${j.skills}`.toLowerCase().split(/[\s,]+/).filter(w => words.has(w)).length
      const near = profile?.city && j.city.toLowerCase() === profile.city.toLowerCase() ? 1 : 0
      return { ...j, score: hits * 2 + near }
    })
    .filter(j => j.score > 0).sort((a, b) => b.score - a.score).slice(0, 5)
}

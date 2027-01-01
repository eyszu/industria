import { HttpError } from 'mortred'
import { db } from './db.js'

export const field = (req, name) => typeof req.body?.[name] === 'string' ? req.body[name].trim() : ''
export const param = (req, name) => typeof req.query[name] === 'string' ? req.query[name].trim().slice(0, 100) : ''
export const uuid = () => crypto.randomUUID()

// { name: max } is required, { name: -max } is optional.
export function read(req, limits) {
  return Object.fromEntries(Object.entries(limits).map(([name, max]) => {
    const value = field(req, name)
    if ((max > 0 && !value) || value.length > Math.abs(max))
      throw new HttpError(422, `${name} is ${max > 0 ? 'required ' : ''}(up to ${Math.abs(max)} characters)`)
    return [name, value]
  }))
}

export function oneOf(value, allowed) {
  if (!allowed.includes(value)) throw new HttpError(422, `Choose one of: ${allowed.join(', ')}`)
  return value
}

export function webUrl(value) {
  if (value && !(URL.canParse(value) && /^https?:$/.test(new URL(value).protocol)))
    throw new HttpError(422, 'Links must start with http:// or https://')
  return value
}

export function honeypot(req) {
  if (field(req, 'fax')) throw new HttpError(422, 'Submission rejected')
}

// Anything matching goes to the moderation queue instead of being published.
export const looksSpammy = text =>
  (text.match(/https?:\/\//gi)?.length ?? 0) > 1 || /(.)\1{9,}/.test(text) || /\b(casino|viagra|forex signals|crypto giveaway)\b/i.test(text)

export const track = (type, { business = null, job = null, user = null, term = null, results = null } = {}) =>
  db`INSERT INTO events (type, business_id, job_id, user_id, term, results)
     VALUES (${type}, ${business}, ${job}, ${user}, ${term}, ${results})`

// Only files whose first bytes match are stored; the browser's declared type is not trusted.
const kinds = { pdf: [0x25, 0x50, 0x44, 0x46], png: [0x89, 0x50, 0x4e, 0x47], jpg: [0xff, 0xd8, 0xff] }
export const UPLOADS = process.env.UPLOAD_DIR || './uploads'
export async function store(file, allowed) {
  const head = new Uint8Array(await file.arrayBuffer()).subarray(0, 4)
  const ext = allowed.find(k => kinds[k].every((byte, i) => head[i] === byte))
  if (!ext) throw new HttpError(415, `Upload a ${allowed.join(' or ')} file`)
  const name = `${uuid()}.${ext}`
  await file.save(UPLOADS, { filename: name })
  return name
}

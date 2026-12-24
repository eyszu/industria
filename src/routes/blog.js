import mortred, { HttpError } from 'mortred'
import { db } from '../db.js'
import { requireUser } from '../auth.js'

export const blog = mortred.Router()

blog.get('/', async (req, res) => {
  const posts = await db`SELECT b.id, b.title, b.created_at, u.name FROM blog b
    JOIN users u ON u.id = b.user_id ORDER BY b.created_at DESC, b.id DESC LIMIT 20`
  res.render('home', { posts })
})

blog.get('/posts/new', requireUser, (req, res) => res.render('new'))

blog.get('/posts/:id', async (req, res) => {
  const [post] = await db`SELECT b.title, b.body, b.created_at, u.name FROM blog b
    JOIN users u ON u.id = b.user_id WHERE b.id = ${req.params.id}`
  if (!post) throw new HttpError(404, 'No such post')
  res.render('post', { post })
})

blog.post('/posts', requireUser, async (req, res) => {
  const title = String(req.body?.title ?? '').trim()
  const body = String(req.body?.body ?? '').trim()
  if (!title || title.length > 160 || !body || body.length > 10000)
    return res.status(422).render('new', { error: 'Title (up to 160) and body (up to 10,000 characters) are required.', title, body })
  const result = await db`INSERT INTO blog (user_id, title, body) VALUES (${req.user.id}, ${title}, ${body})`
  res.redirect(303, `/posts/${result.lastInsertRowid}`)
})

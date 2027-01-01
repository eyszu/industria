import mortred, { HttpError } from 'mortred'
import nunjucks from 'nunjucks'
import { db } from './db.js'
import { loadUser, sameOrigin } from './auth.js'
import { auth } from './routes/auth.js'
import { pages } from './routes/public.js'
import { seeker } from './routes/seeker.js'
import { dashboard } from './routes/dashboard.js'
import { applications } from './routes/applications.js'
import { admin } from './routes/admin.js'
import { runScheduled } from './scheduler.js'

const app = mortred({ trustProxy: process.env.TRUST_PROXY || false })
const views = new nunjucks.Environment(new nunjucks.FileSystemLoader('views'), {
  autoescape: true,
  noCache: process.env.NODE_ENV === 'development',
})

views.addFilter('money', n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 }))
views.addFilter('day', d => d ? new Date(d).toLocaleDateString('en-CA', { timeZone: 'Asia/Manila' }) : '')
app.engine((view, context) => views.render(view + '.njk', context))
app.use(mortred.logger())
app.use('/assets', mortred.static('public'))
app.use(mortred.rateLimit({ name: 'site', windowMs: 60_000, max: 120 }))
app.use(sameOrigin)
app.use(mortred.urlencoded())
app.use(loadUser)
app.use(auth)
app.use(pages)
app.use(seeker)
app.use('/dashboard', dashboard)
app.use('/applications', applications)
app.use('/admin', admin)
app.use((error, req, res, next) => {
  if (!(error instanceof HttpError)) return next(error)
  res.status(error.status).render('message', { title: 'Sorry, that did not work', text: error.message })
})

const timer = setInterval(() => runScheduled().catch(console.error), 3_600_000)
app.onShutdown(async () => { clearInterval(timer); await db.close() })
app.listen(Number(process.env.PORT) || 3000, () => console.log(process.env.APP_URL))

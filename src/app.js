import mortred from 'mortred'
import nunjucks from 'nunjucks'
import { db } from './db.js'
import { loadUser, sameOrigin } from './auth.js'
import { auth } from './routes/auth.js'
import { pages } from './routes/public.js'
import { dashboard } from './routes/dashboard.js'

const app = mortred()
const views = new nunjucks.Environment(new nunjucks.FileSystemLoader('views'), {
  autoescape: true,
  noCache: process.env.NODE_ENV === 'development',
})

views.addFilter('money', n => '₱' + Number(n).toLocaleString('en-PH', { minimumFractionDigits: 2 }))
app.engine((view, context) => views.render(view + '.njk', context))
app.use(mortred.logger())
app.use('/assets', mortred.static('public'))
app.use(mortred.rateLimit({ name: 'site', windowMs: 60_000, max: 120 }))
app.use(sameOrigin)
app.use(mortred.urlencoded())
app.use(loadUser)
app.use(auth)
app.use(pages)
app.use('/dashboard', dashboard)
app.onShutdown(() => db.close())
app.listen(Number(process.env.PORT) || 3000, () => console.log(process.env.APP_URL))

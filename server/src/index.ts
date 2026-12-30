import { Hono } from 'hono'
import { bodyLimit } from 'hono/body-limit'
import { recipe } from './routes/recipe.js'
import { keys } from './routes/keys.js'
import { brewsRoute } from './routes/brews.js'

const MAX_BODY_BYTES = 64 * 1024
const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS'])

function isCrossSiteRequest(reqUrl: string, origin: string | undefined, secFetchSite: string | undefined, host: string | undefined, forwardedProto: string | undefined): boolean {
  if (secFetchSite === 'cross-site') return true
  if (!origin) return false
  try {
    const requestUrl = new URL(reqUrl)
    const proto = forwardedProto?.split(',')[0]?.trim()
    const scheme = proto === 'http' || proto === 'https' ? `${proto}:` : requestUrl.protocol
    const requestOrigin = new URL(`${scheme}//${host || requestUrl.host}`).origin
    return new URL(origin).origin !== requestOrigin
  } catch {
    return true
  }
}

const app = new Hono()

app.use('/api/*', bodyLimit({ maxSize: MAX_BODY_BYTES, onError: (c) => c.json({ error: ['payload too large'] }, 413) }))

app.use('/api/*', async (c, next) => {
  c.header('X-Content-Type-Options', 'nosniff')
  c.header('Cache-Control', 'no-store')
  if (SAFE_METHODS.has(c.req.method)) return next()
  if (isCrossSiteRequest(c.req.url, c.req.header('origin'), c.req.header('sec-fetch-site'), c.req.header('host'), c.req.header('x-forwarded-proto'))) {
    return c.json({ error: ['cross-site request blocked'] }, 403)
  }
  const essence = (c.req.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
  if (essence !== 'application/json') {
    return c.json({ error: ['Content-Type must be application/json'] }, 415)
  }
  return next()
})

app.get('/health', (c) => c.json({ ok: true }))
app.route('/api/recipe', recipe)
app.route('/api/keys', keys)
app.route('/api/brews', brewsRoute)

export default app

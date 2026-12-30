import { Hono } from 'hono'
import { assertSafeDns, composeSignal, readTextBounded, validateBaseUrl } from '../lib/egress.js'

const MAX_PING_BYTES = 65536
const PING_TIMEOUT_MS = 30000
const MAX_REPLY_CHARS = 300

function isNonEmptyString(v: unknown): v is string {
  return typeof v === 'string' && v.length > 0
}

function parsePingReply(raw: string): string {
  const chunks: string[] = []
  for (const line of raw.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('data:')) continue
    const payload = trimmed.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const data = JSON.parse(payload)
      const content = data?.choices?.[0]?.delta?.content ?? data?.choices?.[0]?.message?.content
      if (typeof content === 'string') chunks.push(content)
    } catch { /* skip malformed SSE chunks */ }
  }
  if (chunks.length > 0) return chunks.join('')

  // Some local gateways glue a data: [DONE] trailer onto a complete JSON reply.
  const cut = raw.indexOf('data:')
  const payload = (cut >= 0 ? raw.slice(0, cut) : raw).trim()
  let data: any = {}
  try {
    data = JSON.parse(payload || raw)
  } catch { /* keep {} */ }
  const text = data?.choices?.[0]?.message?.content ?? data?.choices?.[0]?.delta?.content ?? ''
  return typeof text === 'string' ? text : ''
}

export const keys = new Hono()
  .post('/ping', async (c) => {
    let body: any
    try {
      body = await c.req.json()
    } catch {
      return c.json({ valid: false, error: 'invalid JSON body' }, 400)
    }
    const { base_url, api_key, model } = body ?? {}
    const checked = validateBaseUrl(base_url)
    if (!checked.ok) return c.json({ valid: false, error: checked.error }, 400)
    if (!isNonEmptyString(api_key) || !isNonEmptyString(model)) {
      return c.json({ valid: false, error: 'api_key + model required' }, 400)
    }
    const dnsErr = await assertSafeDns(checked.hostname)
    if (dnsErr) return c.json({ valid: false, error: dnsErr }, 400)
    let res: Response
    try {
      res = await fetch(checked.url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${api_key}` },
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'ping' }], max_tokens: 10 }),
        redirect: 'error',
        signal: composeSignal(c.req.raw.signal, PING_TIMEOUT_MS),
      })
    } catch {
      return c.json({ valid: false, error: 'upstream unreachable' }, 502)
    }
    const raw = await readTextBounded(res, MAX_PING_BYTES)
    const text = parsePingReply(raw)
    const preview = text.slice(0, MAX_REPLY_CHARS)
    if (res.ok && /pong/i.test(text)) return c.json({ valid: true, reply: preview })
    if (res.ok && text.trim().length > 0) return c.json({ valid: true, reply: preview, note: 'non-pong reply accepted' })
    if (!res.ok) return c.json({ valid: false, status: res.status, reply: preview }, 422)
    return c.json({ valid: false, status: res.status, reply: preview, hint: 'gateway ok but empty reply' }, 422)
  })

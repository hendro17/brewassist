import { Hono } from 'hono'
import { suggestAdjust } from '../lib/adjust.js'

// In-memory session-scoped brew log (SSOT D-schema brews table lands in Supabase later).
// Bounded to MAX_BREWS_PER_SESSION per session and MAX_SESSIONS total to prevent unbounded heap growth.
const MAX_SESSIONS = 100
const MAX_BREWS_PER_SESSION = 50
const MAX_ROW_BYTES = 32768
const SESSION_RE = /^[A-Za-z0-9_-]{16,128}$/

const sessions = new Map<string, any[]>()
let nextId = 1

function readSessionId(header: string | undefined): string | null {
  if (!header || !SESSION_RE.test(header)) return null
  return header
}

function validateFeedback(fb: any): { ok: true; scores: number[] | null } | { ok: false; error: string } {
  if (!fb || typeof fb !== 'object') return { ok: true, scores: null }
  if (Object.keys(fb).length === 0) return { ok: true, scores: null }
  const scores: number[] = []
  for (const k of ['sweet', 'acid', 'body'] as const) {
    const v = fb[k]
    if (typeof v !== 'number' || !Number.isFinite(v)) return { ok: false, error: 'feedback scores 0-100' }
    if (v < 0 || v > 100) return { ok: false, error: 'feedback scores 0-100' }
    scores.push(v)
  }
  return { ok: true, scores }
}

function storeRow(sessionId: string, row: any): boolean {
  let list = sessions.get(sessionId)
  if (!list) {
    if (sessions.size >= MAX_SESSIONS) return false
    list = []
    sessions.set(sessionId, list)
  }
  if (list.length >= MAX_BREWS_PER_SESSION) list.shift()
  list.push(row)
  return true
}

export const brewsRoute = new Hono()
  .post('/', async (c) => {
    const sessionId = readSessionId(c.req.header('x-brew-session'))
    if (!sessionId) return c.json({ error: ['X-Brew-Session header required (16-128 safe chars)'] }, 401)
    let body: any
    try {
      body = await c.req.json()
    } catch {
      return c.json({ error: ['invalid JSON body'] }, 400)
    }
    if (!body?.inputs || !body?.recipe) return c.json({ error: ['inputs + recipe required'] }, 422)
    const fbCheck = validateFeedback(body.feedback)
    if (!fbCheck.ok) return c.json({ error: [fbCheck.error] }, 422)
    const fb = fbCheck.scores
      ? { sweet: fbCheck.scores[0], acid: fbCheck.scores[1], body: fbCheck.scores[2], saved_at: typeof body.feedback?.saved_at === 'string' ? body.feedback.saved_at : undefined }
      : null
    const adjust = fbCheck.scores ? suggestAdjust({ sweet: fbCheck.scores[0], acid: fbCheck.scores[1], body: fbCheck.scores[2] }) : null
    const row = { id: nextId++, inputs: body.inputs, recipe: body.recipe, feedback: fb, adjust, saved_at: new Date().toISOString() }
    if (Buffer.byteLength(JSON.stringify(row), 'utf8') > MAX_ROW_BYTES) {
      return c.json({ error: ['brew payload too large'] }, 413)
    }
    if (!storeRow(sessionId, row)) {
      return c.json({ error: ['session capacity reached'] }, 429)
    }
    return c.json(row)
  })
  .get('/', (c) => {
    const sessionId = readSessionId(c.req.header('x-brew-session'))
    if (!sessionId) return c.json({ error: ['X-Brew-Session header required (16-128 safe chars)'] }, 401)
    return c.json({ brews: sessions.get(sessionId) ?? [] })
  })

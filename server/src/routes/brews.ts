import { Hono } from 'hono'
import { suggestAdjust } from '../lib/adjust.js'

// In-memory brew log (SSOT D-schema brews table lands in Supabase later).
// shortcut: Map in process memory, reset on restart. Upgrade to Supabase when DB client lands.
const brews: any[] = []

export const brewsRoute = new Hono()
  .post('/', async (c) => {
    const body = await c.req.json()
    if (!body?.inputs || !body?.recipe) return c.json({ error: ['inputs + recipe required'] }, 422)
    const fb = body.feedback ?? {}
    const nums = ['sweet', 'acid', 'body'].map((k) => Number(fb[k]))
    if (fb && Object.keys(fb).length > 0 && (nums.some((n) => !Number.isFinite(n) || n < 0 || n > 100))) {
      return c.json({ error: ['feedback scores 0-100'] }, 422)
    }
    const adjust = Object.keys(fb).length > 0 ? suggestAdjust({ sweet: nums[0], acid: nums[1], body: nums[2] }) : null
    const row = { id: brews.length + 1, inputs: body.inputs, recipe: body.recipe, feedback: fb ?? null, adjust, saved_at: new Date().toISOString() }
    brews.push(row)
    return c.json(row)
  })
  .get('/', (c) => c.json({ brews }))

import { describe, it, expect } from 'vitest'
import app from '../index.js'

const brew = {
  inputs: { dose_g: 15, target: 'balance' },
  recipe: { volume_ml: 240, pours: [] },
  feedback: { sweet: 40, acid: 85, body: 70 },
}

describe('brews route', () => {
  it('saves brew + returns C7 adjust', async () => {
    const r = await app.request('/api/brews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(brew) })
    expect(r.status).toBe(200)
    const data = (await r.json()) as any
    expect(data.id).toBeGreaterThan(0)
    expect(data.adjust.tune).toBe('under')
    expect(data.saved_at).toBeTruthy()
  })

  it('rejects missing inputs/recipe', async () => {
    const r = await app.request('/api/brews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({}) })
    expect(r.status).toBe(422)
  })

  it('rejects out-of-range feedback', async () => {
    const r = await app.request('/api/brews', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...brew, feedback: { sweet: 999, acid: 0, body: 0 } }) })
    expect(r.status).toBe(422)
  })

  it('lists saved brews', async () => {
    const r = await app.request('/api/brews')
    expect(r.status).toBe(200)
    expect(Array.isArray((await r.json() as any).brews)).toBe(true)
  })
})

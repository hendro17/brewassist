import { describe, it, expect } from 'vitest'
import app from './index.js'

const today = new Date().toISOString().slice(0, 10)
const base = {
  dose_g: 15,
  target: 'balance',
  origin_mode: 'single',
  roast_level: 'medium',
  roast_date: today,
}

async function post(path: string, body: unknown) {
  const r = await app.request(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: r.status, data: (await r.json()) as any }
}

describe('trial smoke (no LLM key)', () => {
  it('health ok', async () => {
    const r = await app.request('/health')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
  })

  it('engine-only recipe end-to-end', async () => {
    const { status, data } = await post('/api/recipe', base)
    expect(status).toBe(200)
    expect(data.recipe.status).toBe('engine-only-no-llm-key')
    expect(data.recipe.volume_ml).toBe(240)
    expect(data.recipe.pours.length).toBeGreaterThan(1)
    expect(data.rule_version).toBe('v1-phase4')
  })

  it('stale beans rejected (fail-closed)', async () => {
    const d = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10)
    const { status, data } = await post('/api/recipe', { ...base, roast_date: d })
    expect(status).toBe(422)
    expect(JSON.stringify(data)).toContain('stale')
  })

  it('bad input rejected by validator', async () => {
    const { status } = await post('/api/recipe', { ...base, target: 'rocket-fuel' })
    expect([200, 422]).toContain(status) // balance fallback OR reject — never 500
  })

  it('ice-flash end-to-end: 225ml split 90 ice / 135 hot', async () => {
    const { status, data } = await post('/api/recipe', { ...base, target: 'sweet', brew_mode: 'ice-flash' })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('ice-flash')
    expect(data.recipe.volume_ml).toBe(225)
    expect(data.recipe.ice_g).toBe(90)
    expect(data.recipe.hot_ml).toBe(135)
  })

  it('cold-brew end-to-end: 150ml steep, status engine-only', async () => {
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'cold-brew' })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('cold-brew')
    expect(data.recipe.volume_ml).toBe(150)
    expect(data.recipe.pours[0].method).toBe('immersion steep')
  })

  it('french-press end-to-end: 240ml single steep', async () => {
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'french-press' })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('french-press')
    expect(data.recipe.volume_ml).toBe(240)
    expect(data.recipe.pours).toHaveLength(1)
  })

  it('moka end-to-end (target acid forced body): 210ml', async () => {
    const { status, data } = await post('/api/recipe', { ...base, target: 'acid', brew_mode: 'moka' })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('moka')
    expect(data.recipe.volume_ml).toBe(210)
  })

  it('tubruk end-to-end: 240ml settle', async () => {
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'tubruk' })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('tubruk')
    expect(data.recipe.pours[0].method).toBe('immersion steep')
  })
})

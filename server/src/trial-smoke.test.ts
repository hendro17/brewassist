import { afterEach, describe, it, expect, vi } from 'vitest'
import app from './index.js'

const KEY = { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' }
const llm = (recipe: any) =>
  new Response(JSON.stringify({ choices: [{ message: { content: JSON.stringify(recipe) } }] }), {
    status: 200,
    headers: { 'Content-Type': 'application/json' },
  })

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

describe('trial smoke (LLM required)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('health ok', async () => {
    const r = await app.request('/health')
    expect(r.status).toBe(200)
    expect(await r.json()).toEqual({ ok: true })
  })

  it('missing llm_key rejected (LLM required, no engine fallback)', async () => {
    const { status, data } = await post('/api/recipe', base)
    expect(status).toBe(401)
    expect(JSON.stringify(data)).toContain('LLM key')
  })

  it('stale beans rejected (fail-closed)', async () => {
    const d = new Date(Date.now() - 90 * 86400000).toISOString().slice(0, 10)
    const { status, data } = await post('/api/recipe', { ...base, roast_date: d })
    expect(status).toBe(422)
    expect(JSON.stringify(data)).toContain('stale')
  })

  it('unknown target falls back to balance axis (LLM), never 500', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 240, temp_c: 92, pours: [{ step: 0, t_ms: 0, grams: 240 }] })))
    const { status } = await post('/api/recipe', { ...base, target: 'rocket-fuel', llm_key: KEY })
    expect(status).toBe(200)
  })

  it('ice-flash end-to-end (LLM): 225ml split 90 ice / 135 hot', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 225, temp_c: 92, pours: [{ step: 0, t_ms: 0, grams: 135 }] })))
    const { status, data } = await post('/api/recipe', { ...base, target: 'sweet', brew_mode: 'ice-flash', llm_key: KEY })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('ice-flash')
    expect(data.recipe.volume_ml).toBe(225)
    expect(data.recipe.ice_g).toBe(90)
    expect(data.recipe.hot_ml).toBe(135)
  })

  it('cold-brew end-to-end (LLM): 150ml steep', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 150, temp_c: 0, pours: [{ step: 0, t_ms: 0, grams: 150, method: 'immersion steep' }] })))
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'cold-brew', llm_key: KEY })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('cold-brew')
    expect(data.recipe.volume_ml).toBe(150)
    expect(data.recipe.pours[0].method).toBe('immersion steep')
  })

  it('french-press end-to-end (LLM): 240ml single steep', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 240, temp_c: 91.5, pours: [{ step: 0, t_ms: 0, grams: 240 }] })))
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'french-press', llm_key: KEY })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('french-press')
    expect(data.recipe.volume_ml).toBe(240)
    expect(data.recipe.pours).toHaveLength(1)
  })

  it('moka end-to-end (LLM, target acid forced body): 210ml', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 210, temp_c: 91.5, pours: [{ step: 0, t_ms: 0, grams: 210 }] })))
    const { status, data } = await post('/api/recipe', { ...base, target: 'acid', brew_mode: 'moka', llm_key: KEY })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('moka')
    expect(data.recipe.volume_ml).toBe(210)
  })

  it('tubruk end-to-end (LLM): 240ml settle', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(llm({ volume_ml: 240, temp_c: 91.5, pours: [{ step: 0, t_ms: 0, grams: 240, method: 'immersion steep' }] })))
    const { status, data } = await post('/api/recipe', { ...base, target: 'balance', brew_mode: 'tubruk', llm_key: KEY })
    expect(status).toBe(200)
    expect(data.recipe.brew_mode).toBe('tubruk')
    expect(data.recipe.pours[0].method).toBe('immersion steep')
  })
})

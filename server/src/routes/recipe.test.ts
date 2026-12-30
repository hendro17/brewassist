import { afterEach, describe, expect, it, vi } from 'vitest'
import { recipe } from './recipe.js'

const dayMs = 86400000
const isoDaysAgo = (days: number) => new Date(Date.now() - dayMs * days).toISOString()

function bodyBase() {
  return {
    dose_g: 15,
    target: 'balance',
    roast_level: 'medium',
    altitude_masl: 1200,
    roast_date: isoDaysAgo(14),
  }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('recipe route', () => {
  it('rejects missing llm_key with 401', async () => {
    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(bodyBase()),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(401)
    expect(JSON.stringify(data.error)).toContain('LLM key')
    expect(data.rule_version).toBeUndefined()
  })

  it('rejects stale beans over 60 days', async () => {
    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyBase(), roast_date: isoDaysAgo(90) }),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(422)
    expect(data.error).toContain('stale >60d: reject, astringent risk')
  })

  it('returns llm status when llm output shape is valid', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[{"t_ms":0,"grams":120},{"t_ms":30000,"grams":120}]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm', label: 'demo' },
      }),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(200)
    expect(data.recipe.status).toBe('llm')
    expect(data.provider_label).toBe('demo')
    expect(data.model).toBe('m')
  })

  it('normalizes legacy time pours and derives totals', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[{"step":0,"time":0,"grams":120},{"step":1,"time":75,"grams":120}]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' },
      }),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(200)
    expect(data.recipe.status).toBe('llm')
    // legacy time:75s -> t_ms:75000; derived totals: last pour + 45s drawdown
    expect(data.recipe.pours[1].t_ms).toBe(75000)
    expect(data.recipe.pours[1].time).toBeUndefined()
    expect(data.recipe.total_ms).toBe(120000)
    expect(data.recipe.total_time).toBe('02:00')
  })

  it('derives totals from last pour for t_ms shape', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[{"step":0,"t_ms":0,"grams":120},{"step":1,"t_ms":130000,"grams":120}],"total_time":"02:45","total_ms":180000}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' },
      }),
    })
    const data = (await res.json()) as any

    // LLM-claimed totals ignored; derived: 130000 + 45000 = 175000 -> 02:55
    expect(data.recipe.total_ms).toBe(175000)
    expect(data.recipe.total_time).toBe('02:55')
  })

  it('preserves engine durations and required steps for immersion modes', async () => {
    const modes = [
      { brew_mode: 'french-press', volume_ml: 240, temp_c: 91.5, total_ms: 240000, total_time: '04:00' },
      { brew_mode: 'cold-brew', volume_ml: 150, temp_c: 0, total_ms: 14 * 3600000, total_time: '14h 00m' },
      { brew_mode: 'cold-drip', volume_ml: 150, temp_c: 0, total_ms: 3.5 * 3600000, total_time: '3h 30m' },
      { brew_mode: 'moka', volume_ml: 240, temp_c: 91.5, total_ms: 300000, total_time: '05:00' },
      { brew_mode: 'tubruk', volume_ml: 240, temp_c: 91.5, total_ms: 240000, total_time: '04:00' },
      { brew_mode: 'aeropress-ice', volume_ml: 240, temp_c: 92, total_ms: 90000, total_time: '01:30' },
    ]
    for (const mode of modes) {
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({
            choices: [{ message: { content: JSON.stringify({ volume_ml: mode.volume_ml, temp_c: mode.temp_c, pours: [{ t_ms: 0, grams: mode.volume_ml }] }) } }],
          }), { status: 200 }),
        ),
      )
      const res = await recipe.request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bodyBase(), brew_mode: mode.brew_mode, llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' } }),
      })
      const data = (await res.json()) as any
      expect(res.status, mode.brew_mode).toBe(200)
      expect(data.recipe.total_ms, mode.brew_mode).toBe(mode.total_ms)
      expect(data.recipe.total_time, mode.brew_mode).toBe(mode.total_time)
      expect(data.recipe.pours[0].method, mode.brew_mode).toBe('immersion steep')
    }
  })

  it('preserves the engine ice cue for ice-flash recipes', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({
          choices: [{ message: { content: '{"volume_ml":225,"temp_c":92,"pours":[{"t_ms":0,"grams":135}]}' } }],
        }), { status: 200 }),
      ),
    )
    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyBase(), target: 'sweet', brew_mode: 'ice-flash', llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' } }),
    })
    const data = (await res.json()) as any
    expect(res.status).toBe(200)
    expect(data.recipe.pours[0].method).toBe('ice in server')
    expect(data.recipe.pours[0].grams).toBe(90)
  })

  it('returns 502 when llm output shape is invalid (no engine fallback)', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":240,"temp_c":95,"pours":[{"t_ms":0}]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' },
      }),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(502)
    expect(Array.isArray(data.error)).toBe(true)
    expect(JSON.stringify(data.error)).toContain('temp_c')
  })

  it('returns provider status code when llm call fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('provider down', { status: 503 })))

    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' },
      }),
    })
    const data = (await res.json()) as any

    expect(res.status).toBe(503)
    expect(Array.isArray(data.error)).toBe(true)
    expect(data.rule_version).toBe('v1-phase4')
  })

  it('blocks SSRF base_url (localhost, [::1], IMDS, query suffix) without calling fetch', async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    for (const base_url of [
      'http://127.0.0.1:8080',
      'http://[::1]:11434',
      'http://169.254.169.254/latest',
      'https://example.com/v1?bypass=1',
    ]) {
      const res = await recipe.request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bodyBase(), llm_key: { base_url, api_key: 'secret-k', model: 'm' } }),
      })
      expect(res.status, base_url).toBe(400)
    }
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('strips llm_key.api_key before serializing user prompt to LLM', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({ choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[{"t_ms":0,"grams":240}]}' } }] }),
        { status: 200 },
      ),
    )
    vi.stubGlobal('fetch', fetchMock)
    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'SUPER_SECRET_BYOK_KEY', model: 'm' },
      }),
    })
    expect(res.status).toBe(200)
    const sentBody = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(sentBody.messages[1].content).not.toContain('SUPER_SECRET_BYOK_KEY')
    expect(sentBody.messages[1].content).not.toContain('llm_key')
  })

  it('prevents LLM output from overwriting engine physics fields and rejects null pours or roast-cap violation as 502', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{
              message: {
                content: '{"volume_ml":240,"temp_c":92,"dose_g":-99,"ratio":99,"brew_mode":"cold-brew","ice_g":999,"pours":[{"step":0,"t_ms":0,"grams":240}]}',
              },
            }],
          }),
          { status: 200 },
        ),
      ),
    )
    const res = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...bodyBase(),
        llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' },
      }),
    })
    const data = (await res.json()) as any
    expect(res.status).toBe(200)
    expect(data.recipe.dose_g).toBe(15)
    expect(data.recipe.ratio).toBe(16)
    expect(data.recipe.brew_mode).toBe('hot')
    expect(data.recipe.ice_g).toBe(0)

    // pours: [null] -> clean 502 (not 500 TypeError)
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[null]}' } }] }), { status: 200 }),
      ),
    )
    const rNull = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyBase(), llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' } }),
    })
    expect(rNull.status).toBe(502)

    // invalid JSON body and non-object JSON body -> 400
    const rBad = await recipe.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{bad' })
    expect(rBad.status).toBe(400)
    const rArr = await recipe.request('/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' })
    expect(rArr.status).toBe(400)

    // invalid LLM JSON text, cold-brew non-zero temp, negative volume, negative pour grams -> 502
    for (const content of [
      'not-json-at-all',
      '{"volume_ml":240,"temp_c":92,"pours":[{"t_ms":0,"grams":-5}]}',
      '{"volume_ml":-10,"temp_c":92,"pours":[{"t_ms":0}]}',
      '{"volume_ml":239,"temp_c":92,"pours":[{"t_ms":0,"grams":240}]}',
      '{"volume_ml":240,"temp_c":92,"pours":[{"t_ms":0,"grams":239}]}',
      JSON.stringify({ volume_ml: 240, temp_c: 92, pours: Array.from({ length: 21 }, (_, idx) => ({ t_ms: idx * 1000 })) }),
    ]) {
      vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content } }] }), { status: 200 })))
      const r502 = await recipe.request('/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...bodyBase(), llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' } }),
      })
      expect(r502.status, content.slice(0, 30)).toBe(502)
    }

    // cold-brew temp != 0 -> 502
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ choices: [{ message: { content: '{"volume_ml":150,"temp_c":90,"pours":[{"t_ms":0,"grams":150}]}' } }] }), { status: 200 })),
    )
    const rCold = await recipe.request('/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...bodyBase(), brew_mode: 'cold-brew', llm_key: { base_url: 'https://example.com/v1', api_key: 'k', model: 'm' } }),
    })
    expect(rCold.status).toBe(502)
  })
})

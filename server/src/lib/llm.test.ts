import { afterEach, describe, expect, it, vi } from 'vitest'
import { callBrewLlm, parseRecipeJson, type LlmKey } from './llm.js'

const key: LlmKey = {
  base_url: 'https://example.com/v1',
  api_key: 'test-key',
  model: 'test-model',
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('callBrewLlm', () => {
  it('returns text on success', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":240,"temp_c":92,"pours":[{"t_ms":0}]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    )

    const out = await callBrewLlm(key, { dose_g: 15 })
    expect(out.text).toContain('"volume_ml":240')
    expect(out.latency_ms).toBeGreaterThanOrEqual(0)
  })

  it('retries once for 5xx responses', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response('upstream down', { status: 503 }))
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            choices: [{ message: { content: '{"volume_ml":225,"temp_c":91,"pours":[{"t_ms":0}]}' } }],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      )
    vi.stubGlobal('fetch', fetchMock)

    await callBrewLlm(key, { dose_g: 15 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })

  it('system prompt demands t_ms pours shape', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await callBrewLlm(key, { dose_g: 15 }).catch(() => {})
    const body = JSON.parse(fetchMock.mock.calls[0][1].body)
    expect(body.messages[0].content).toContain('pours[{step,t_ms,grams')
  })

  it('throws with status details for non-ok responses', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('bad request', { status: 400 })))

    await expect(callBrewLlm(key, { dose_g: 15 })).rejects.toMatchObject({
      status: 400,
      message: expect.stringContaining('LLM 400'),
    })
  })
})

describe('parseRecipeJson', () => {
  it('throws type error when required numeric fields are missing', () => {
    expect(() => parseRecipeJson('{"volume_ml":"240","temp_c":92}')).toThrow('LLM JSON missing volume_ml/temp_c')
  })
})

describe('callBrewLlm SSE tolerance', () => {
  it('reads glued SSE trailer (JSON + data: [DONE] without newline)', async () => {
    const sse = JSON.stringify({ choices: [{ message: { content: '{"volume_ml":240}' } }] }) + 'data: [DONE]\n\n'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(sse, { status: 200 })))
    const out = await callBrewLlm(key, { dose_g: 15 })
    expect(out.text).toContain('"volume_ml":240')
  })

  it('merges delta chunks from streamed data: lines', async () => {
    const sse = 'data: {"choices":[{"delta":{"content":"{\\"a\\""}}]}\n\ndata: {"choices":[{"delta":{"content":"1}"}}]}\n\ndata: [DONE]\n'
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(sse, { status: 200 })))
    const out = await callBrewLlm(key, { dose_g: 15 })
    expect(out.text).toBe('{"a"1}')
  })

  it('parses markdown-fenced JSON and rejects non-object JSON', () => {
    const parsed = parseRecipeJson('```json\n{"volume_ml":240,"temp_c":92}\n```')
    expect(parsed.volume_ml).toBe(240)
    expect(() => parseRecipeJson('null')).toThrow('LLM JSON must be an object')
  })

  it('rejects blocked base_url directly and skips 5xx retry when signal is aborted', async () => {
    await expect(callBrewLlm({ ...key, base_url: 'http://169.254.169.254' }, {})).rejects.toMatchObject({ status: 400 })
    const ac = new AbortController()
    const fetchMock = vi.fn().mockImplementation(async () => {
      ac.abort()
      return new Response('down', { status: 503 })
    })
    vi.stubGlobal('fetch', fetchMock)
    await expect(callBrewLlm(key, { dose_g: 15 }, ac.signal)).rejects.toMatchObject({ status: 503 })
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
})

import { describe, it, expect, vi, beforeEach } from 'vitest'
import { keys } from './keys'

async function ping(body: unknown) {
  const res = await keys.request('/ping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  return { status: res.status, data: await res.json() as any }
}

describe('keys ping guard', () => {
  beforeEach(() => vi.unstubAllGlobals())
  it('rejects non-URL base_url', async () => {
    const r = await ping({ base_url: 'not-a-url', api_key: 'k', model: 'm' })
    expect(r.status).toBe(400)
    expect(r.data.valid).toBe(false)
  })

  it('blocks localhost base_url by default', async () => {
    const r = await ping({ base_url: 'http://localhost:11434', api_key: 'k', model: 'm' })
    expect(r.status).toBe(400)
    expect(r.data.valid).toBe(false)
    expect(r.data.error).toContain('ALLOW_LOCAL_LLM')
  })

  it('allows localhost when ALLOW_LOCAL_LLM=1', async () => {
    process.env.ALLOW_LOCAL_LLM = '1'
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = JSON.stringify({ choices: [{ message: { content: 'pong!' } }] })
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) }
      }),
    )
    const r = await ping({ base_url: 'http://localhost:11434', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
    delete process.env.ALLOW_LOCAL_LLM
  })

  it('rejects missing key/model', async () => {
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: '', model: '' })
    expect(r.status).toBe(400)
    expect(r.data.valid).toBe(false)
  })

  it('accepts pong reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = JSON.stringify({ choices: [{ message: { content: 'pong!' } }] })
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) }
      }),
    )
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
  })

  it('accepts non-empty non-pong reply from local gateways', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = JSON.stringify({ choices: [{ message: { content: 'gwvp-sesg — protocol engaged.' } }] })
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) }
      }),
    )
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
  })

  it('422 on empty 200 reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = JSON.stringify({ choices: [{ message: { content: '  ' } }] })
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) }
      }),
    )
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(422)
    expect(r.data.valid).toBe(false)
  })

  it('502 on unreachable upstream', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('down')
      }),
    )
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(502)
    expect(r.data.valid).toBe(false)
  })

  it('accepts any non-empty 200 reply', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        const body = JSON.stringify({ choices: [{ message: { content: 'hello' } }] })
        return { ok: true, status: 200, text: async () => body, json: async () => JSON.parse(body) }
      }),
    )
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
  })

  it('accepts SSE-glued reply (JSON + data: [DONE] trailer, no newline)', async () => {
    const body = JSON.stringify({ choices: [{ message: { content: 'pong!' } }] }) + 'data: [DONE]\n\n'
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => body })))
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
  })

  it('parses normal SSE delta chunks', async () => {
    const body = [
      'data: {"choices":[{"delta":{"content":"po"}}]}',
      'data: {"choices":[{"delta":{"content":"ng!"}}]}',
      'data: [DONE]',
      '',
    ].join('\n')
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, status: 200, text: async () => body })))
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.valid).toBe(true)
    expect(r.data.reply).toBe('pong!')
  })

  it('blocks IPv6 [::1], IMDS, query/fragment bypass, and invalid JSON', async () => {
    expect((await ping({ base_url: 'http://[::1]:11434', api_key: 'k', model: 'm' })).status).toBe(400)
    expect((await ping({ base_url: 'http://169.254.169.254/latest', api_key: 'k', model: 'm' })).status).toBe(400)
    expect((await ping({ base_url: 'https://api.openai.com/v1?x=1', api_key: 'k', model: 'm' })).status).toBe(400)

    const badJson = await keys.request('/ping', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{oops' })
    expect(badJson.status).toBe(400)
  })

  it('truncates pong reply to 300 chars and sets redirect: error', async () => {
    const fetchMock = vi.fn(async () => {
      const body = JSON.stringify({ choices: [{ message: { content: 'pong ' + 'x'.repeat(500) } }] })
      return new Response(body, { status: 200 })
    })
    vi.stubGlobal('fetch', fetchMock)
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(200)
    expect(r.data.reply.length).toBe(300)
    const callInit = (fetchMock.mock.calls as unknown as [string, RequestInit][])[0]?.[1]
    expect(callInit?.redirect).toBe('error')
  })

  it('returns 422 on non-ok upstream status', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('{"choices":[{"message":{"content":"unauthorized"}}]}', { status: 401 })))
    const r = await ping({ base_url: 'https://api.openai.com/v1', api_key: 'k', model: 'm' })
    expect(r.status).toBe(422)
    expect(r.data.status).toBe(401)
  })
})

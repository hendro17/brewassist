import { afterEach, describe, expect, it } from 'vitest'
import { assertSafeDns, composeSignal, isLoopbackHost, isPrivateOrMetaIp, readTextBounded, validateBaseUrl } from './egress.js'

afterEach(() => {
  delete process.env.ALLOW_LOCAL_LLM
})

describe('validateBaseUrl SSRF guards', () => {
  it('accepts clean public https base_url and normalizes completions path', () => {
    const r = validateBaseUrl('https://openrouter.ai/api/v1/')
    expect(r).toEqual({ ok: true, url: 'https://openrouter.ai/api/v1/chat/completions', hostname: 'openrouter.ai' })
  })

  it('blocks empty, non-URL, non-http(s), userinfo, query, and fragment', () => {
    expect(validateBaseUrl('').ok).toBe(false)
    expect(validateBaseUrl('not-a-url').ok).toBe(false)
    expect(validateBaseUrl('file:///etc/passwd').ok).toBe(false)
    expect(validateBaseUrl('https://user:pass@example.test/v1').ok).toBe(false)
    expect(validateBaseUrl('https://example.test/v1?x=1').ok).toBe(false)
    expect(validateBaseUrl('https://example.test/v1#frag').ok).toBe(false)
  })

  it('blocks loopback including bracketed IPv6 [::1], 127.0.0.2, localhost., and .internal by default', () => {
    for (const u of [
      'http://localhost:11434',
      'http://localhost.:11434',
      'http://127.0.0.1:11434',
      'http://127.0.0.2:8080',
      'http://[::1]:11434',
      'http://[0:0:0:0:0:0:0:1]:11434',
      'http://[::ffff:127.0.0.1]:11434',
      'http://0.0.0.0:3000',
      'http://gateway.local:8000',
      'http://api.internal:8000',
    ]) {
      const r = validateBaseUrl(u)
      expect(r.ok, u).toBe(false)
    }
  })

  it('blocks RFC1918, CGNAT, link-local IMDS, and IPv6 ULA/link-local even when ALLOW_LOCAL_LLM=1', () => {
    process.env.ALLOW_LOCAL_LLM = '1'
    for (const u of [
      'http://169.254.169.254/latest',
      'http://10.0.0.1/v1',
      'http://172.16.5.4/v1',
      'http://192.168.1.10/v1',
      'http://100.64.0.1/v1',
      'http://224.0.0.1/v1',
      'http://[fe80::1]/v1',
      'http://[fec0::1]/v1',
      'http://[64:ff9b::1]/v1',
      'http://[fc00::1]/v1',
      'http://[::ffff:169.254.169.254]/latest',
      'http://[0:0:0:0:0:ffff:a9fe:a9fe]/latest',
      'http://[::]/v1',
      'http://api.internal:8000',
    ]) {
      const r = validateBaseUrl(u)
      expect(r.ok, u).toBe(false)
    }
  })

  it('allows loopback when ALLOW_LOCAL_LLM=1', () => {
    process.env.ALLOW_LOCAL_LLM = '1'
    expect(validateBaseUrl('http://localhost:11434').ok).toBe(true)
    expect(validateBaseUrl('http://[::1]:11434').ok).toBe(true)
    expect(isLoopbackHost('[::1]')).toBe(true)
    expect(isLoopbackHost('::ffff:127.0.0.1')).toBe(true)
    expect(isLoopbackHost('0:0:0:0:0:0:0:1')).toBe(true)
    expect(isPrivateOrMetaIp('169.254.169.254')).toBe(true)
    expect(isPrivateOrMetaIp('::ffff:169.254.169.254')).toBe(true)
    expect(isPrivateOrMetaIp('0:0:0:0:0:ffff:a9fe:a9fe')).toBe(true)
    expect(isPrivateOrMetaIp('2606:4700:4700::1111')).toBe(false)
  })
})

describe('assertSafeDns, composeSignal, and readTextBounded', () => {
  it('blocks domains resolving to private/loopback IPs and fails closed on empty DNS', async () => {
    expect(await assertSafeDns('rebind.test', async () => ['169.254.169.254'])).toContain('private or metadata')
    expect(await assertSafeDns('local.test', async () => ['127.0.0.1'])).toContain('ALLOW_LOCAL_LLM')
    expect(await assertSafeDns('missing.test', async () => [])).toContain('DNS resolution failed')
    expect(await assertSafeDns('pub.test', async () => ['93.184.216.34'])).toBeNull()
    expect(await assertSafeDns('169.254.169.254')).toContain('private or metadata')
  })

  it('composes request abort signal with timeout', () => {
    const ac = new AbortController()
    const sig = composeSignal(ac.signal, 5000)
    expect(sig.aborted).toBe(false)
    ac.abort()
    expect(sig.aborted).toBe(true)
    expect(composeSignal(undefined, 5000).aborted).toBe(false)
  })

  it('truncates streamed response bodies at maxBytes and handles mock responses without body', async () => {
    const big = new Response('a'.repeat(500))
    const text = await readTextBounded(big, 100)
    expect(text).toHaveLength(100)

    const mockRes = { text: async () => 'b'.repeat(50) } as unknown as Response
    expect(await readTextBounded(mockRes, 20)).toHaveLength(20)
  })
})

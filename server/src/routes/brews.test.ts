import { describe, it, expect } from 'vitest'
import app from '../index.js'

const SESSION_A = 'session_alpha_1234567890'
const SESSION_B = 'session_bravo_0987654321'

const brew = {
  inputs: { dose_g: 15, target: 'balance' },
  recipe: { volume_ml: 240, pours: [] },
  feedback: { sweet: 40, acid: 85, body: 70 },
}

function jsonHeaders(session?: string) {
  const h: Record<string, string> = { 'Content-Type': 'application/json' }
  if (session) h['X-Brew-Session'] = session
  return h
}

describe('brews route & API request guards', () => {
  it('rejects requests without valid X-Brew-Session header (401)', async () => {
    const rPost = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(), body: JSON.stringify(brew) })
    const rGet = await app.request('/api/brews')
    expect(rPost.status).toBe(401)
    expect(rGet.status).toBe(401)
  })

  it('saves brew + returns C7 adjust and isolates sessions', async () => {
    const r = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(SESSION_A), body: JSON.stringify(brew) })
    expect(r.status).toBe(200)
    const data = (await r.json()) as any
    expect(data.id).toBeGreaterThan(0)
    expect(data.adjust.tune).toBe('under')
    expect(data.saved_at).toBeTruthy()

    const listA = await app.request('/api/brews', { headers: { 'X-Brew-Session': SESSION_A } })
    const listB = await app.request('/api/brews', { headers: { 'X-Brew-Session': SESSION_B } })
    expect(((await listA.json()) as any).brews.length).toBeGreaterThan(0)
    expect(((await listB.json()) as any).brews).toEqual([])
  })

  it('rejects missing inputs/recipe, invalid JSON, non-numeric or out-of-range feedback', async () => {
    const rMissing = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(SESSION_A), body: JSON.stringify({}) })
    expect(rMissing.status).toBe(422)

    const rBadJson = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(SESSION_A), body: '{bad' })
    expect(rBadJson.status).toBe(400)

    const rRange = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(SESSION_A), body: JSON.stringify({ ...brew, feedback: { sweet: 999, acid: 0, body: 0 } }) })
    expect(rRange.status).toBe(422)

    const rStr = await app.request('/api/brews', { method: 'POST', headers: jsonHeaders(SESSION_A), body: JSON.stringify({ ...brew, feedback: { sweet: '', acid: 0, body: 0 } }) })
    expect(rStr.status).toBe(422)
  })

  it('limits brew payloads by UTF-8 byte size', async () => {
    const r = await app.request('/api/brews', {
      method: 'POST',
      headers: jsonHeaders(SESSION_A),
      body: JSON.stringify({ ...brew, inputs: { text: 'é'.repeat(17000) } }),
    })
    expect(r.status).toBe(413)
  })

  it('blocks non-JSON Content-Type (415), cross-site Origin/Sec-Fetch-Site (403), and oversized payload (413)', async () => {
    const rText = await app.request('/api/brews', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain; x=application/json', 'X-Brew-Session': SESSION_A },
      body: JSON.stringify(brew),
    })
    expect(rText.status).toBe(415)
    expect(rText.headers.get('x-content-type-options')).toBe('nosniff')
    expect(rText.headers.get('cache-control')).toBe('no-store')

    const rCrossOrigin = await app.request('http://localhost/api/brews', {
      method: 'POST',
      headers: { ...jsonHeaders(SESSION_A), Origin: 'https://evil.example' },
      body: JSON.stringify(brew),
    })
    expect(rCrossOrigin.status).toBe(403)

    const rViteProxy = await app.request('http://127.0.0.1:3000/api/brews', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Host: 'localhost:5173', Origin: 'http://localhost:5173' },
      body: JSON.stringify(brew),
    })
    expect(rViteProxy.status).toBe(401)

    const rSecFetch = await app.request('http://localhost/api/brews', {
      method: 'POST',
      headers: { ...jsonHeaders(SESSION_A), 'Sec-Fetch-Site': 'cross-site' },
      body: JSON.stringify(brew),
    })
    expect(rSecFetch.status).toBe(403)

    const rTooBig = await app.request('/api/brews', {
      method: 'POST',
      headers: jsonHeaders(SESSION_A),
      body: JSON.stringify({ ...brew, inputs: { blob: 'x'.repeat(40000) } }),
    })
    expect(rTooBig.status).toBe(413)
  })
})

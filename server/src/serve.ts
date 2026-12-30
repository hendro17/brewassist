// Dev/trial server: node:http adapter for the Hono app. No extra deps.
import { createServer } from 'node:http'
import app from './index.js'

const port = Number(process.env.PORT ?? 3000)
const host = process.env.HOST ?? '127.0.0.1'
const urlHost = host.includes(':') ? `[${host}]` : host
const MAX_BODY_BYTES = 64 * 1024

createServer(async (req, res) => {
  const url = `http://${urlHost}:${port}${req.url}`
  const ac = new AbortController()
  res.on('close', () => {
    if (!res.writableEnded) ac.abort()
  })
  const chunks: Buffer[] = []
  let total = 0
  for await (const c of req) {
    const buf = c as Buffer
    total += buf.byteLength
    if (total > MAX_BODY_BYTES) {
      res.writeHead(413, { 'Content-Type': 'application/json' }).end('{"error":["payload too large"]}')
      req.destroy()
      return
    }
    chunks.push(buf)
  }
  const body = Buffer.concat(chunks)
  try {
    const r = await app.request(url, {
      method: req.method,
      headers: req.headers as Record<string, string>,
      body: body.length ? body : undefined,
      signal: ac.signal,
    })
    if (res.writableEnded || res.destroyed) return
    res.writeHead(r.status, Object.fromEntries(r.headers.entries()))
    res.end(Buffer.from(await r.arrayBuffer()))
  } catch {
    if (res.writableEnded || res.destroyed) return
    res.writeHead(500, { 'Content-Type': 'application/json' }).end('{"error":["internal server error"]}')
  }
}).listen(port, host, () => console.log(`brewassist server on http://${host}:${port}`))

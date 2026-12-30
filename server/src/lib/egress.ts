// Shared outbound egress guard, DNS validation, signal composition, and bounded response reader.
import { lookup } from 'node:dns/promises'
import { isIP } from 'node:net'

export type BaseUrlResult = { ok: true; url: string; hostname: string } | { ok: false; error: string }
export type DnsResolver = (hostname: string) => Promise<string[]>

const LOOPBACK_EXACT = new Set(['localhost', '::1', '0.0.0.0'])

function stripBracketsAndDot(hostname: string): string {
  const lower = hostname.toLowerCase()
  const unbracketed = lower.startsWith('[') && lower.endsWith(']') ? lower.slice(1, -1) : lower
  return unbracketed.endsWith('.') ? unbracketed.slice(0, -1) : unbracketed
}

function parseIpv4Octets(host: string): number[] | null {
  const parts = host.split('.')
  if (parts.length !== 4) return null
  const nums = parts.map((p) => (/^\d+$/.test(p) ? Number.parseInt(p, 10) : Number.NaN))
  if (nums.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return null
  return nums
}

function isIpv4Loopback(nums: number[]): boolean {
  return nums[0] === 127 || nums[0] === 0
}

function isInRange(val: number, min: number, max: number): boolean {
  return val >= min && val <= max
}

function isIpv4PrivateOrMeta(nums: number[]): boolean {
  const [a, b] = nums
  if (a === 10 || a >= 224) return true
  if (a === 169 && b === 254) return true
  if (a === 192 && b === 168) return true
  if (a === 172 && isInRange(b, 16, 31)) return true
  return a === 100 && isInRange(b, 64, 127)
}

function parseHexSide(side: string): number[] | null {
  if (!side) return []
  const parts = side.split(':')
  const groups: number[] = []
  for (let idx = 0; idx < parts.length; idx++) {
    const part = parts[idx]
    if (part.includes('.') && idx === parts.length - 1) {
      const v4 = parseIpv4Octets(part)
      if (!v4) return null
      groups.push((v4[0] << 8) | v4[1], (v4[2] << 8) | v4[3])
      continue
    }
    if (!/^[0-9a-f]{1,4}$/.test(part)) return null
    groups.push(Number.parseInt(part, 16))
  }
  return groups
}

function parseIpv6Groups(host: string): number[] | null {
  if (isIP(host) !== 6) return null
  const halves = host.split('::')
  if (halves.length > 2) return null
  const left = parseHexSide(halves[0])
  if (!left) return null
  if (halves.length === 1) return left.length === 8 ? left : null
  const right = parseHexSide(halves[1])
  if (!right) return null
  const missing = 8 - (left.length + right.length)
  if (missing < 1) return null
  return [...left, ...new Array<number>(missing).fill(0), ...right]
}

function mappedIpv4FromGroups(g: number[]): number[] | null {
  const zeroPrefix = g.slice(0, 5).every((n) => n === 0)
  if (!zeroPrefix || g[5] !== 0xffff) return null
  return [(g[6] >> 8) & 255, g[6] & 255, (g[7] >> 8) & 255, g[7] & 255]
}

function isIpv6LoopbackGroups(g: number[]): boolean {
  return g.slice(0, 7).every((n) => n === 0) && g[7] === 1
}

function isIpv6PrivateGroups(g: number[]): boolean {
  if (g.every((n) => n === 0)) return true // :: unspecified
  if (g[0] === 0x0064 && g[1] === 0xff9b) return true // 64:ff9b::/96 NAT64
  if ((g[0] & 0xfe00) === 0xfc00) return true // fc00::/7 ULA
  if ((g[0] & 0xffc0) === 0xfe80) return true // fe80::/10 link-local
  if ((g[0] & 0xffc0) === 0xfec0) return true // fec0::/10 site-local
  return (g[0] & 0xff00) === 0xff00 // ff00::/8 multicast
}

export function isLoopbackHost(rawHost: string): boolean {
  const host = stripBracketsAndDot(rawHost)
  if (LOOPBACK_EXACT.has(host) || host.endsWith('.local')) return true
  const v4 = parseIpv4Octets(host)
  if (v4) return isIpv4Loopback(v4)
  const g = parseIpv6Groups(host)
  if (!g) return false
  const mapped = mappedIpv4FromGroups(g)
  return mapped ? isIpv4Loopback(mapped) : isIpv6LoopbackGroups(g)
}

export function isPrivateOrMetaIp(rawHost: string): boolean {
  const host = stripBracketsAndDot(rawHost)
  if (host.endsWith('.internal')) return true
  const v4 = parseIpv4Octets(host)
  if (v4) return isIpv4PrivateOrMeta(v4)
  const g = parseIpv6Groups(host)
  if (!g) return false
  const mapped = mappedIpv4FromGroups(g)
  return mapped ? isIpv4PrivateOrMeta(mapped) : isIpv6PrivateGroups(g)
}

function checkHostPolicy(host: string): string | null {
  if (isPrivateOrMetaIp(host)) return 'base_url private or metadata IP blocked'
  const allowLocal = process.env.ALLOW_LOCAL_LLM === '1'
  if (isLoopbackHost(host) && !allowLocal) {
    return 'base_url host blocked (set ALLOW_LOCAL_LLM=1 for local gateway)'
  }
  return null
}

function normalizeCompletionsUrl(u: URL): string {
  const trimmedPath = u.pathname.endsWith('/') ? u.pathname.slice(0, -1) : u.pathname
  return `${u.origin}${trimmedPath}/chat/completions`
}

export function validateBaseUrl(base_url: unknown): BaseUrlResult {
  if (typeof base_url !== 'string' || base_url.length === 0) {
    return { ok: false, error: 'base_url required' }
  }
  let u: URL
  try {
    u = new URL(base_url)
  } catch {
    return { ok: false, error: 'base_url not a URL' }
  }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') {
    return { ok: false, error: 'base_url must be http(s)' }
  }
  if (u.username || u.password) return { ok: false, error: 'base_url userinfo not allowed' }
  if (u.search || u.hash) return { ok: false, error: 'base_url must not contain query or fragment' }
  const host = stripBracketsAndDot(u.hostname)
  const denied = checkHostPolicy(host)
  if (denied) return { ok: false, error: denied }
  return { ok: true, url: normalizeCompletionsUrl(u), hostname: host }
}

async function defaultResolve(hostname: string): Promise<string[]> {
  try {
    const records = await lookup(hostname, { all: true })
    return records.map((r) => r.address)
  } catch {
    return []
  }
}

export async function assertSafeDns(hostname: string, resolver: DnsResolver = defaultResolve): Promise<string | null> {
  if (isIP(hostname) !== 0) return checkHostPolicy(hostname)
  const addrs = await resolver(hostname)
  if (addrs.length === 0) return 'base_url DNS resolution failed'
  for (const addr of addrs) {
    const denied = checkHostPolicy(addr)
    if (denied) return denied
  }
  return null
}

export function composeSignal(reqSignal: AbortSignal | undefined, timeoutMs: number): AbortSignal {
  const timer = AbortSignal.timeout(timeoutMs)
  return reqSignal ? AbortSignal.any([reqSignal, timer]) : timer
}

export async function readTextBounded(res: Response, maxBytes: number): Promise<string> {
  if (!res.body || typeof res.body.getReader !== 'function') {
    const fallback = await res.text().catch(() => '')
    return fallback.slice(0, maxBytes)
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let total = 0
  let out = ''
  let finished = false
  try {
    while (total < maxBytes) {
      const { done, value } = await reader.read()
      if (done) { finished = true; break }
      if (!value) continue
      const take = Math.min(value.byteLength, maxBytes - total)
      out += decoder.decode(value.subarray(0, take), { stream: true })
      total += take
      if (value.byteLength > take) break
    }
    if (!finished) await reader.cancel().catch(() => {})
    out += decoder.decode()
  } catch {
    return out
  } finally {
    reader.releaseLock()
  }
  return out
}

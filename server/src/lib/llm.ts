// BYOK LLM client — OpenAI chat-completions shape only (findings/brewlogic-09).
// No Gemini. 90s timeout (aligned with Step2 UI). Retry 1x on 5xx if not aborted. Strict JSON output.
// NOTE: response_format json_object DIHAPUS — gateway omniroute hang (>60s, empty)
// saat flag itu dikirim (smoke 2026-11-04). JSON dipaksa via SYSTEM prompt + parseRecipeJson.
import { assertSafeDns, composeSignal, readTextBounded, validateBaseUrl } from './egress.js'

export type LlmKey = { base_url: string; api_key: string; model: string; label?: string }

const MAX_RESPONSE_BYTES = 262144
const LLM_TIMEOUT_MS = 90000

const SYSTEM = `You are a pour-over recipe engine. Use only supplied params and modifiers. Follow 6-axis rules. Change one variable per iteration. Output strict JSON. No explanation outside JSON. Numbers from rules, narrative from coffee knowledge.
Rules: acid=clarity bright pulse; sweet=round sugars low agitation; balance=middle; body=coarse big continuous; complex=split pulse; clean=gentle center minimal.
Temp caps: light 93-94, light-to-medium 92-93, medium 91-92, medium-to-dark 90-91, dark 90.
Ratio: acid 1:16, sweet 1:15, balance 1:16, body 1:14, complex 1:16, clean 1:17.
Return JSON: {volume_ml,temp_c,grind_setting,bloom_g,bloom_s,pours[{step,t_ms,grams,method,agitation,note}],total_time,expected_cup,next_tune_hint}. t_ms is milliseconds, ascending, step 0 at 0.
Cold immersion (cold-brew/cold-drip): temp_c MUST be 0, bloom_g/bloom_s 0, single steep step.
Respond with RAW JSON only. No markdown fences, no explanation, no tool calls.`

function llmBody(key: LlmKey, userPayload: unknown): string {
  return JSON.stringify({
    model: key.model,
    messages: [
      { role: 'system', content: SYSTEM },
      { role: 'user', content: JSON.stringify(userPayload) },
    ],
    temperature: 0.3,
    max_tokens: 2000,
  })
}

async function postCompletions(targetUrl: string, key: LlmKey, body: string, signal: AbortSignal): Promise<Response> {
  return fetch(targetUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key.api_key}` },
    body,
    redirect: 'error',
    signal,
  })
}

function isRetryable(status: number): boolean {
  return status >= 500 && status <= 599
}

async function throwForStatus(res: Response): Promise<never> {
  await res.body?.cancel().catch(() => {})
  throw Object.assign(new Error(`LLM ${res.status}: upstream request failed`), { status: res.status })
}

async function fetchReply(targetUrl: string, key: LlmKey, body: string, signal?: AbortSignal): Promise<{ res: Response; latency_ms: number }> {
  const started = Date.now()
  const deadline = composeSignal(signal, LLM_TIMEOUT_MS)
  let res = await postCompletions(targetUrl, key, body, deadline)
  if (isRetryable(res.status) && !deadline.aborted) {
    await res.body?.cancel().catch(() => {})
    res = await postCompletions(targetUrl, key, body, deadline)
  }
  return { res, latency_ms: Date.now() - started }
}

function parseSseChunks(raw: string): string {
  const chunks: string[] = []
  for (const line of raw.split('\n')) {
    const t = line.trim()
    if (!t.startsWith('data:')) continue
    const payload = t.slice(5).trim()
    if (!payload || payload === '[DONE]') continue
    try {
      const d = JSON.parse(payload)
      const c = d?.choices?.[0]?.delta?.content ?? d?.choices?.[0]?.message?.content ?? ''
      if (c) chunks.push(c)
    } catch { /* skip malformed chunk */ }
  }
  return chunks.join('')
}

function extractFirstJsonContent(raw: string): string {
  const cut = raw.indexOf('data:')
  const head = (cut >= 0 ? raw.slice(0, cut) : raw).trim()
  const start = head.indexOf('{')
  const end = head.lastIndexOf('}')
  if (start < 0 || end <= start) return ''
  try {
    const data = JSON.parse(head.slice(start, end + 1))
    return data?.choices?.[0]?.message?.content ?? ''
  } catch { return '' }
}

async function extractText(res: Response): Promise<string> {
  const raw = await readTextBounded(res, MAX_RESPONSE_BYTES)
  // SSE-tolerant: some local gateways stream (JSON + "data: [DONE]" trailer).
  // Also merge delta chunks if the gateway streams multiple data: lines.
  let text = ''
  try {
    const data = JSON.parse(raw)
    text = data?.choices?.[0]?.message?.content ?? ''
  } catch {
    text = parseSseChunks(raw) || extractFirstJsonContent(raw)
  }
  if (!text) throw new Error('LLM empty reply')
  return text
}

export async function callBrewLlm(key: LlmKey, userPayload: unknown, signal?: AbortSignal): Promise<{ text: string; latency_ms: number }> {
  const checked = validateBaseUrl(key.base_url)
  if (!checked.ok) throw Object.assign(new Error(checked.error), { status: 400 })
  const dnsErr = await assertSafeDns(checked.hostname)
  if (dnsErr) throw Object.assign(new Error(dnsErr), { status: 400 })
  const { res, latency_ms } = await fetchReply(checked.url, key, llmBody(key, userPayload), signal)
  if (!res.ok) await throwForStatus(res)
  return { text: await extractText(res), latency_ms }
}

function stripMarkdownFence(text: string): string {
  const open = text.indexOf('```')
  if (open < 0) return text.trim()
  const lineEnd = text.indexOf('\n', open + 3)
  const contentStart = lineEnd >= 0 ? lineEnd + 1 : open + 3
  const close = text.indexOf('```', contentStart)
  if (close < 0) return text.trim()
  return text.slice(contentStart, close).trim()
}

function isPlainObject(v: unknown): v is Record<string, any> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

export function parseRecipeJson(text: string): any {
  const clean = stripMarkdownFence(text)
  const parsed = JSON.parse(clean)
  if (!isPlainObject(parsed)) {
    throw new TypeError('LLM JSON must be an object')
  }
  if (typeof parsed.volume_ml !== 'number' || typeof parsed.temp_c !== 'number') {
    throw new TypeError('LLM JSON missing volume_ml/temp_c')
  }
  return parsed
}

import { Hono } from 'hono'
import { computeModifiers } from '../lib/modifiers.js'
import { buildEngineRecipe } from '../lib/pours.js'
import { validateRecipe } from '../lib/validator.js'
import { callBrewLlm, parseRecipeJson } from '../lib/llm.js'
import { validateBaseUrl } from '../lib/egress.js'

const RULE_VERSION = 'v1-phase4'
const MAX_LLM_POURS = 20
const LLM_KEY_FIELDS = ['base_url', 'api_key', 'model'] as const

function hasLlmKey(body: any): boolean {
  return LLM_KEY_FIELDS.every((f) => typeof body?.llm_key?.[f] === 'string' && body.llm_key[f].length > 0)
}

function staleError(mods: any): string[] | null {
  if (mods.age_days > 60) return ['stale >60d: reject, astringent risk']
  return null
}

function pourTimeMs(p: any): number {
  if (!p || typeof p !== 'object') return Number.NaN
  if (typeof p.t_ms === 'number') return p.t_ms
  if (typeof p.time === 'number') return p.time < 1000 ? p.time * 1000 : p.time
  return Number.NaN
}

function normalizePours(pours: any[]): any[] {
  return pours.map((p) => {
    const out: Record<string, unknown> = { t_ms: pourTimeMs(p) }
    if (typeof p.step === 'number' && Number.isFinite(p.step)) out.step = p.step
    if (typeof p.grams === 'number' && Number.isFinite(p.grams)) out.grams = p.grams
    if (typeof p.method === 'string') out.method = p.method
    if (typeof p.agitation === 'string') out.agitation = p.agitation
    if (typeof p.note === 'string') out.note = p.note
    return out
  })
}

function fmtTotal(ms: number): string {
  const mm = String(Math.floor(ms / 60000)).padStart(2, '0')
  const ss = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')
  return `${mm}:${ss}`
}

function fmtImmersionTotal(ms: number): string {
  const hours = Math.floor(ms / 3600000)
  if (hours > 0) return `${hours}h ${String(Math.floor((ms % 3600000) / 60000)).padStart(2, '0')}m`
  return fmtTotal(ms)
}

function isInvalidTemp(temp: unknown, cap: [number, number]): boolean {
  if (typeof temp !== 'number' || !Number.isFinite(temp)) return true
  return temp < cap[0] || temp > cap[1]
}

function isInvalidGrams(grams: unknown): boolean {
  if (typeof grams !== 'number' || !Number.isFinite(grams)) return true
  return grams < 0
}

function checkPoursShape(pours: unknown, expectedVolume: number): string | null {
  if (!Array.isArray(pours) || pours.length === 0) return 'llm pours empty'
  if (pours.length > MAX_LLM_POURS) return 'llm pours exceed maximum'
  let prev = -1
  let totalGrams = 0
  for (const p of pours) {
    const t = pourTimeMs(p)
    if (!Number.isFinite(t) || t < 0) return 'llm pours time not ascending'
    if (t <= prev) return 'llm pours time not ascending'
    if (isInvalidGrams(p.grams)) return 'llm pour grams invalid'
    totalGrams += p.grams
    prev = t
  }
  if (Math.abs(totalGrams - expectedVolume) > 0.5) return 'llm pour grams total does not match volume'
  return null
}

function isInvalidVolume(vol: unknown): boolean {
  if (typeof vol !== 'number' || !Number.isFinite(vol)) return true
  return vol <= 0
}

function llmShapeErrors(llm: any, mods: any, engine: any): string[] {
  const errs: string[] = []
  const cold = mods.brew_mode === 'cold-brew' || mods.brew_mode === 'cold-drip'
  if (isInvalidVolume(llm.volume_ml)) {
    errs.push('llm volume_ml invalid')
  } else if (llm.volume_ml !== engine.volume_ml) {
    errs.push('llm volume_ml does not match engine')
  }
  const cap: [number, number] = Array.isArray(mods.temp_cap) ? mods.temp_cap : [88, 94]
  if (cold) {
    if (llm.temp_c !== 0) errs.push('llm temp_c must be 0 for cold immersion')
  } else if (isInvalidTemp(llm.temp_c, cap)) {
    errs.push(`llm temp_c out of ${cap[0]}-${cap[1]}`)
  }
  const expectedPourVolume = engine.brew_mode === 'ice-flash' ? engine.hot_ml : engine.volume_ml
  const pourErr = checkPoursShape(llm.pours, expectedPourVolume)
  if (pourErr) errs.push(pourErr)
  return errs
}

function pickLlmFields(llm: any): Record<string, unknown> {
  const safe: Record<string, unknown> = { temp_c: llm.temp_c }
  if (typeof llm.grind_setting === 'string') safe.grind_setting = llm.grind_setting
  if (typeof llm.expected_cup === 'string') safe.expected_cup = llm.expected_cup
  if (typeof llm.next_tune_hint === 'string') safe.next_tune_hint = llm.next_tune_hint
  return safe
}

async function handleLlm(c: any, body: any, mods: any, engine: any) {
  const key = body.llm_key
  const checked = validateBaseUrl(key.base_url)
  if (!checked.ok) return c.json({ error: [checked.error], rule_version: RULE_VERSION }, 400)
  const { llm_key: _dropped, ...safeInputs } = body
  const started = Date.now()
  try {
    const { text, latency_ms } = await callBrewLlm(
      key,
      { ...safeInputs, age_days: mods.age_days, modifiers_applied: mods, engine_baseline: engine },
      c.req.raw.signal,
    )
    let llm: any
    try {
      llm = parseRecipeJson(text)
    } catch (e: any) {
      return c.json({ error: [`LLM invalid JSON: ${String(e?.message ?? e)}`], rule_version: RULE_VERSION }, 502)
    }
    const shapeErrs = llmShapeErrors(llm, mods, engine)
    if (shapeErrs.length > 0) {
      return c.json({ error: shapeErrs, rule_version: RULE_VERSION }, 502)
    }
    const llmPours = normalizePours(llm.pours)
    const immersion = engine.pours.some((p: any) => p.method === 'immersion steep')
    const requiredPours = engine.pours.filter((p: any) => p.method === 'ice in server')
    const pours = immersion
      ? engine.pours
      : [...requiredPours, ...llmPours.filter((p) => p.method !== 'ice in server')]
    const total_ms = immersion ? engine.total_ms : (llmPours.at(-1)?.t_ms ?? 0) + 45000
    const merged = {
      ...engine,
      ...pickLlmFields(llm),
      pours,
      total_ms,
      total_time: immersion ? fmtImmersionTotal(total_ms) : fmtTotal(total_ms),
      mods,
      status: 'llm',
    }
    const postCheck = validateRecipe(safeInputs, {
      mods: { ...mods, temp_c: merged.temp_c, ice_split_ok: (merged.ice_g ?? 0) + (merged.hot_ml ?? merged.volume_ml) === merged.volume_ml },
    })
    if (!postCheck.ok) {
      return c.json({ error: postCheck.errors, rule_version: RULE_VERSION }, 502)
    }
    return c.json({
      recipe: merged,
      provider_label: typeof key.label === 'string' ? key.label : null,
      model: key.model,
      latency_ms: Date.now() - started || latency_ms,
      rule_version: RULE_VERSION,
    })
  } catch (e: any) {
    const status = e?.status ?? 500
    const code = status >= 400 && status < 600 ? status : 502
    const msg = String(e?.message ?? 'LLM request failed').replaceAll(key.api_key, '[REDACTED]')
    return c.json({ error: [msg], rule_version: RULE_VERSION }, code)
  }
}

function isRequestObject(v: unknown): v is Record<string, any> {
  return v !== null && typeof v === 'object' && !Array.isArray(v)
}

// POST /api/recipe
// body: brew inputs + required { llm_key: { base_url, api_key, model, label } }
// Without llm_key -> 401, no engine fallback. With key -> LLM JSON, validator-gated.
export const recipe = new Hono().post('/', async (c) => {
  let body: any
  try {
    body = await c.req.json()
  } catch {
    return c.json({ error: ['invalid JSON body'] }, 400)
  }
  if (!isRequestObject(body)) {
    return c.json({ error: ['request body must be an object'] }, 400)
  }
  const mods = computeModifiers(body)
  const engine = buildEngineRecipe(body, mods)
  const check = validateRecipe(body, { mods: { ...mods, ice_split_ok: (engine.ice_g ?? 0) + (engine.hot_ml ?? engine.volume_ml) === engine.volume_ml } })
  if (!check.ok) return c.json({ error: check.errors }, 422)
  const stale = staleError(mods)
  if (stale) return c.json({ error: stale }, 422)
  if (!hasLlmKey(body)) {
    return c.json({ error: ['LLM key required: set default key in Key Settings.'] }, 401)
  }
  return handleLlm(c, body, mods, engine)
})

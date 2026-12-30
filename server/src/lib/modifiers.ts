// Deterministic modifiers from 06-rnd-complete SSOT.
// um-first grind, B6/B7/B9/B10 tables abbreviated; full tables in DB seed later.
const ROAST_TEMP: Record<string, number> = {
  light: 93.5, 'light-to-medium': 92.5, medium: 91.5, 'medium-to-dark': 90.5, dark: 90,
}
const ROAST_CAP: Record<string, [number, number]> = {
  light: [93, 94], 'light-to-medium': [92, 93], medium: [91, 92], 'medium-to-dark': [90, 91], dark: [90, 91],
}
const GRIND_BAND: Record<string, [number, number]> = {
  'french-press': [900, 1100], 'cold-brew': [1000, 1200], 'cold-drip': [700, 900], moka: [300, 400], tubruk: [400, 500],
}
const AXIS_RULES: Record<string, { r: number; b: number; s: number }> = {
  acid: { r: 16, b: 3, s: 45 }, sweet: { r: 15, b: 2, s: 30 },
  balance: { r: 16, b: 2, s: 35 }, body: { r: 14, b: 2, s: 30 },
  complex: { r: 16, b: 3, s: 45 }, clean: { r: 17, b: 2.5, s: 40 },
}
const VALID_MODES = new Set(['hot', 'ice-flash', 'french-press', 'cold-brew', 'cold-drip', 'moka', 'tubruk', 'aeropress-ice'])
const MODE_GRIND: Record<string, number> = {
  'french-press': 1000, 'cold-brew': 1100, 'cold-drip': 800, moka: 350, tubruk: 450,
}
const NO_BLOOM_MODES = new Set(['cold-brew', 'cold-drip', 'moka', 'tubruk'])

function ownGet<T>(map: Record<string, T>, key: unknown): T | undefined {
  if (typeof key !== 'string') return undefined
  return Object.hasOwn(map, key) ? map[key] : undefined
}

function resolveAgeDays(roastDate: unknown): number {
  const raw = Math.floor((Date.now() - new Date(roastDate as any).getTime()) / 86400000)
  if (!Number.isFinite(raw)) return 14
  return Math.max(0, raw)
}

function parseAltitude(val: unknown): number | null {
  if (val === null || val === undefined) return null
  if (val === '') return null
  const n = Number(val)
  return Number.isFinite(n) ? n : null
}

function resolveAxis(brewMode: string, target: unknown) {
  if (brewMode === 'tubruk' && target === 'clean') return AXIS_RULES.balance
  if (brewMode === 'moka') return target === 'balance' ? AXIS_RULES.balance : AXIS_RULES.body
  return ownGet(AXIS_RULES, target) ?? AXIS_RULES.balance
}

function applyAltitude(alt: number | null, state: { grind_um: number; temp: number; bloom_s: number }) {
  if (alt === null) return
  if (alt > 1370) { state.grind_um -= 60; state.temp += 1; state.bloom_s += 15; return }
  if (alt >= 1200) { state.grind_um -= 30; state.bloom_s += 10; return }
  if (alt < 1000) { state.grind_um += 60; state.temp -= 1 }
}

function applyModeAndTune(i: any, brew_mode: string, age_days: number, state: { grind_um: number; temp: number }) {
  const pourOver = brew_mode === 'hot' || brew_mode === 'ice-flash'
  if (age_days <= 7 && pourOver) { state.grind_um += 60; state.temp -= 1 }
  if (brew_mode === 'ice-flash' || brew_mode === 'aeropress-ice') { state.grind_um -= 30; state.temp += 1 }
  const fixedGrind = ownGet(MODE_GRIND, brew_mode)
  if (fixedGrind !== undefined) state.grind_um = fixedGrind

  const steps = Number(i.tune_grind_steps)
  if (Number.isFinite(steps) && steps !== 0) state.grind_um += steps * 60
  const tempDelta = Number(i.tune_temp_c)
  if (Number.isFinite(tempDelta) && tempDelta !== 0) state.temp += tempDelta

  const gb = ownGet(GRIND_BAND, brew_mode) ?? [300, 1200]
  state.grind_um = Math.min(Math.max(state.grind_um, gb[0]), gb[1])
}

function resolveBloom(brew_mode: string, age_days: number, baseBloomS: number, tg: { b: number; s: number }) {
  const cold = brew_mode === 'cold-brew' || brew_mode === 'cold-drip'
  let bloom_mult = tg.b
  if (NO_BLOOM_MODES.has(brew_mode)) bloom_mult = 0
  else if (age_days <= 7) bloom_mult = 3

  let bloom_s = Math.max(baseBloomS, tg.s)
  if (cold) bloom_s = 0
  else if (age_days <= 7) bloom_s = 45

  return { bloom_mult, bloom_s }
}

export function computeModifiers(i: any) {
  const age_days = resolveAgeDays(i.roast_date)
  const state = { grind_um: 700, bloom_s: 35, temp: ownGet(ROAST_TEMP, i.roast_level) ?? 92 }
  applyAltitude(parseAltitude(i.altitude_masl), state)

  const brew_mode = typeof i.brew_mode === 'string' && VALID_MODES.has(i.brew_mode) ? i.brew_mode : 'hot'
  applyModeAndTune(i, brew_mode, age_days, state)

  const cap = ownGet(ROAST_CAP, i.roast_level) ?? [88, 94]
  const clampedTemp = Math.min(Math.max(state.temp, cap[0]), cap[1])
  const cold = brew_mode === 'cold-brew' || brew_mode === 'cold-drip'
  const tg = resolveAxis(brew_mode, i.target)
  const ratio = cold ? 10 : tg.r
  const { bloom_mult, bloom_s } = resolveBloom(brew_mode, age_days, state.bloom_s, tg)

  return { age_days, grind_um: state.grind_um, temp_c: cold ? 0 : clampedTemp, temp_cap: cap, bloom_mult, bloom_s, ratio, brew_mode }
}

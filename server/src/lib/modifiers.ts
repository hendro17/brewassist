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

export function computeModifiers(i: any) {
  const age_days = resolveAgeDays(i.roast_date)
  let grind_um = 700
  let bloom_s = 35
  let temp = ownGet(ROAST_TEMP, i.roast_level) ?? 92

  const alt = parseAltitude(i.altitude_masl)
  if (alt !== null && alt > 1370) { grind_um -= 60; temp += 1; bloom_s += 15 }
  else if (alt !== null && alt >= 1200) { grind_um -= 30; bloom_s += 10 }
  else if (alt !== null && alt < 1000) { grind_um += 60; temp -= 1 }

  const brew_mode = typeof i.brew_mode === 'string' && VALID_MODES.has(i.brew_mode) ? i.brew_mode : 'hot'
  const cold = brew_mode === 'cold-brew' || brew_mode === 'cold-drip'
  const immersion = brew_mode !== 'hot' && brew_mode !== 'ice-flash'

  if (age_days <= 7 && !immersion) { grind_um += 60; temp -= 1 }
  if (brew_mode === 'ice-flash' || brew_mode === 'aeropress-ice') { grind_um -= 30; temp += 1 }
  const fixedGrind = ownGet(MODE_GRIND, brew_mode)
  if (fixedGrind !== undefined) grind_um = fixedGrind

  const steps = Number(i.tune_grind_steps)
  if (Number.isFinite(steps) && steps !== 0) grind_um += steps * 60
  const tempDelta = Number(i.tune_temp_c)
  if (Number.isFinite(tempDelta) && tempDelta !== 0) temp += tempDelta
  const gb = ownGet(GRIND_BAND, brew_mode) ?? [300, 1200]
  grind_um = Math.min(Math.max(grind_um, gb[0]), gb[1])

  const cap = ownGet(ROAST_CAP, i.roast_level) ?? [88, 94]
  temp = Math.min(Math.max(temp, cap[0]), cap[1])

  const tg = resolveAxis(brew_mode, i.target)
  const ratio = cold ? 10 : tg.r
  const noBloom = cold || brew_mode === 'moka' || brew_mode === 'tubruk'
  const bloom_mult = noBloom ? 0 : age_days <= 7 ? 3 : tg.b
  if (cold) bloom_s = 0
  else if (age_days <= 7) bloom_s = 45
  else bloom_s = Math.max(bloom_s, tg.s)

  return { age_days, grind_um, temp_c: cold ? 0 : temp, temp_cap: cap, bloom_mult, bloom_s, ratio, brew_mode }
}

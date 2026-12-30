// Deterministic pour builder from 06-rnd-complete C6 + C6b SSOT.
// um-first already in modifiers. This builds volume + bloom + timestamped pours.
export type Pour = {
  step: number
  t_ms: number
  grams: number
  method: string
  agitation: string
  note: string
}

const AXIS_POURS: Record<string, { n: number; method: string; agitation: string }> = {
  acid: { n: 4, method: 'spiral slow small split', agitation: 'high pulse' },
  sweet: { n: 4, method: 'small circle', agitation: 'low continuous' },
  balance: { n: 3, method: 'spiral slow', agitation: 'medium' },
  body: { n: 2, method: 'center big continuous', agitation: 'low continuous' },
  complex: { n: 5, method: 'split 4-5 pulse', agitation: 'high pulse' },
  clean: { n: 3, method: 'center gentle', agitation: 'minimal' },
}

const IMMERSION_SPECS: Record<string, { steep_s: number; cold?: boolean; note: string }> = {
  'french-press': { steep_s: 240, note: 'steep 4min, break crust, no paper' },
  'cold-brew': { steep_s: 14 * 3600, cold: true, note: '12-16h fridge, no bloom, no temp' },
  'cold-drip': { steep_s: 3.5 * 3600, cold: true, note: '3-4h tower drip, separate branch' },
  moka: { steep_s: 300, note: 'heat low, no bloom, body/balance only' },
  tubruk: { steep_s: 240, note: 'boil pour, settle, no filter' },
}

const VALID_NON_HOT = new Set(['ice-flash', 'aeropress-ice', ...Object.keys(IMMERSION_SPECS)])

function resolveDose(val: unknown): number {
  const raw = Number(val ?? 15)
  if (!Number.isFinite(raw) || raw <= 0) return 15
  return Math.min(60, Math.max(1, raw))
}

function buildAeropressIce(dose_g: number, ratio: number, volume_ml: number, mods: any) {
  const ice_g = Math.round(volume_ml * 0.4)
  const hot_ml = volume_ml - ice_g
  const note = `press over ${ice_g}g ice (40%), hot ${hot_ml}g, 2 paper filters`
  const steep = buildImmersion({ dose_g, ratio, volume_ml, temp_c: mods.temp_c, grind_um: mods.grind_um, brew_mode: 'aeropress-ice', steep_s: 90, note })
  return { ...steep, ice_g, hot_ml }
}

function buildPourList(ctx: { brew_mode: string; ice_g: number; hot_ml: number; bloom_g: number; bloom_s: number; bloom_mult: number; axisKey: string }) {
  const axis = AXIS_POURS[ctx.axisKey]
  const per = Math.round((ctx.hot_ml - ctx.bloom_g) / axis.n)
  const pours: Pour[] = []
  if (ctx.brew_mode === 'ice-flash') {
    pours.push({ step: 0, t_ms: 0, grams: ctx.ice_g, method: 'ice in server', agitation: 'none', note: `flash-chill ice ${ctx.ice_g}g (40%)` })
  }
  let t = ctx.bloom_s * 1000
  pours.push({ step: 0, t_ms: 0, grams: ctx.bloom_g, method: 'bloom center', agitation: 'swirl once', note: `bloom ${ctx.bloom_mult}x/${ctx.bloom_s}s` })
  let acc = ctx.bloom_g
  for (let i = 1; i <= axis.n; i++) {
    const g = i === axis.n ? ctx.hot_ml - acc : per
    acc += g
    t += 30000
    pours.push({ step: i, t_ms: t, grams: g, method: axis.method, agitation: axis.agitation, note: `${ctx.axisKey} pour ${i}/${axis.n}` })
  }
  return { pours, lastMs: t }
}

function formatDurationMs(totalMs: number): string {
  const mm = String(Math.floor(totalMs / 60000)).padStart(2, '0')
  const ss = String(Math.floor((totalMs % 60000) / 1000)).padStart(2, '0')
  return `${mm}:${ss}`
}

export function buildEngineRecipe(inputs: any, mods: any) {
  const dose_g = resolveDose(inputs.dose_g)
  const ratio = mods.ratio ?? 16
  const volume_ml = dose_g * ratio
  const brew_mode = typeof mods.brew_mode === 'string' && VALID_NON_HOT.has(mods.brew_mode) ? mods.brew_mode : 'hot'

  if (Object.hasOwn(IMMERSION_SPECS, brew_mode)) {
    const spec = IMMERSION_SPECS[brew_mode]
    const temp_c = spec.cold ? 0 : mods.temp_c
    return buildImmersion({ dose_g, ratio, volume_ml, temp_c, grind_um: mods.grind_um, brew_mode, steep_s: spec.steep_s, note: spec.note })
  }
  if (brew_mode === 'aeropress-ice') return buildAeropressIce(dose_g, ratio, volume_ml, mods)

  const ice_g = brew_mode === 'ice-flash' ? Math.round(volume_ml * 0.4) : 0
  const hot_ml = volume_ml - ice_g
  const bloom_g = Math.min(dose_g * mods.bloom_mult, hot_ml)
  const bloom_s = mods.bloom_s
  const axisKey = typeof inputs.target === 'string' && Object.hasOwn(AXIS_POURS, inputs.target) ? inputs.target : 'balance'
  const { pours, lastMs } = buildPourList({ brew_mode, ice_g, hot_ml, bloom_g, bloom_s, bloom_mult: mods.bloom_mult, axisKey })
  const total_ms = lastMs + 45000
  return {
    volume_ml,
    temp_c: mods.temp_c,
    dose_g,
    ratio,
    bloom_g,
    bloom_s,
    brew_mode,
    ice_g,
    hot_ml,
    pours,
    total_time: formatDurationMs(total_ms),
    total_ms,
  }
}

function formatSteepTime(steep_s: number): string {
  if (steep_s >= 3600) {
    const hours = Math.floor(steep_s / 3600)
    const mins = String(Math.floor((steep_s % 3600) / 60)).padStart(2, '0')
    return `${hours}h ${mins}m`
  }
  const mm = String(Math.floor(steep_s / 60)).padStart(2, '0')
  const ss = String(steep_s % 60).padStart(2, '0')
  return `${mm}:${ss}`
}

// Cold immersion branch (C6c): no bloom, no pour table — single steep step.
function buildImmersion(o: { dose_g: number; ratio: number; volume_ml: number; temp_c: number; grind_um: number; brew_mode: string; steep_s: number; note: string }) {
  return {
    volume_ml: o.volume_ml,
    temp_c: o.temp_c,
    dose_g: o.dose_g,
    ratio: o.ratio,
    bloom_g: 0,
    bloom_s: 0,
    brew_mode: o.brew_mode,
    ice_g: 0,
    hot_ml: o.volume_ml,
    pours: [{ step: 0, t_ms: 0, grams: o.volume_ml, method: 'immersion steep', agitation: 'none', note: o.note }],
    total_time: formatSteepTime(o.steep_s),
    total_ms: o.steep_s * 1000,
  }
}

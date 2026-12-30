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

export function buildEngineRecipe(inputs: any, mods: any) {
  const rawDose = Number(inputs.dose_g ?? 15)
  const dose_g = Number.isFinite(rawDose) && rawDose > 0 ? Math.min(60, Math.max(1, rawDose)) : 15
  const ratio = mods.ratio ?? 16
  const volume_ml = dose_g * ratio
  const brew_mode = ['ice-flash', 'aeropress-ice', 'french-press', 'cold-brew', 'cold-drip', 'moka', 'tubruk'].includes(mods.brew_mode) ? mods.brew_mode : 'hot'
  if (brew_mode === 'french-press') return buildImmersion({ dose_g, ratio, volume_ml, temp_c: mods.temp_c, grind_um: mods.grind_um, brew_mode, steep_s: 240, note: 'steep 4min, break crust, no paper' })
  if (brew_mode === 'cold-brew') return buildImmersion({ dose_g, ratio, volume_ml, temp_c: 0, grind_um: mods.grind_um, brew_mode, steep_s: 14 * 3600, note: '12-16h fridge, no bloom, no temp' })
  if (brew_mode === 'cold-drip') return buildImmersion({ dose_g, ratio, volume_ml, temp_c: 0, grind_um: mods.grind_um, brew_mode, steep_s: 3.5 * 3600, note: '3-4h tower drip, separate branch' })
  if (brew_mode === 'moka') return buildImmersion({ dose_g, ratio, volume_ml, temp_c: mods.temp_c, grind_um: mods.grind_um, brew_mode, steep_s: 300, note: 'heat low, no bloom, body/balance only' })
  if (brew_mode === 'tubruk') return buildImmersion({ dose_g, ratio, volume_ml, temp_c: mods.temp_c, grind_um: mods.grind_um, brew_mode, steep_s: 240, note: 'boil pour, settle, no filter' })
  if (brew_mode === 'aeropress-ice') {
    // 2 paper filters, 1:30 steep, press over ice. Same 60/40 split as flash-chill.
    const ice_g = Math.round(volume_ml * 0.4)
    const hot_ml = volume_ml - ice_g
    const steep = buildImmersion({ dose_g, ratio, volume_ml, temp_c: mods.temp_c, grind_um: mods.grind_um, brew_mode, steep_s: 90, note: `press over ${ice_g}g ice (40%), hot ${hot_ml}g, 2 paper filters` })
    // Immersion builder defaults ice split to 0 — restore the 60/40 split for the recipe card.
    return { ...steep, ice_g, hot_ml }
  }
  // Flash-chill + aeropress-ice share 60/40 split; aeropress variant handled above (steep branch).
  const ice_g = brew_mode === 'ice-flash' ? Math.round(volume_ml * 0.4) : 0
  const hot_ml = volume_ml - ice_g
  const bloom_g = Math.min(dose_g * mods.bloom_mult, hot_ml)
  const bloom_s = mods.bloom_s
  const axisKey = typeof inputs.target === 'string' && Object.hasOwn(AXIS_POURS, inputs.target) ? inputs.target : 'balance'
  const axis = AXIS_POURS[axisKey]
  const rest_g = hot_ml - bloom_g
  const per = Math.round(rest_g / axis.n)
  const pours: Pour[] = []
  if (brew_mode === 'ice-flash') {
    pours.push({ step: 0, t_ms: 0, grams: ice_g, method: 'ice in server', agitation: 'none', note: `flash-chill ice ${ice_g}g (40%)` })
  }
  let t = bloom_s * 1000
  // bloom is step 0 at t=0
  pours.push({ step: 0, t_ms: 0, grams: bloom_g, method: 'bloom center', agitation: 'swirl once', note: `bloom ${mods.bloom_mult}x/${bloom_s}s` })
  let acc = bloom_g
  for (let i = 1; i <= axis.n; i++) {
    const isLast = i === axis.n
    const g = isLast ? hot_ml - acc : per
    acc += g
    // 30s spacing between pours, deterministic
    t += 30000
    pours.push({ step: i, t_ms: t, grams: g, method: axis.method, agitation: axis.agitation, note: `${axisKey} pour ${i}/${axis.n}` })
  }
  const total_ms = t + 45000 // drawdown
  const mm = String(Math.floor(total_ms / 60000)).padStart(2, '0')
  const ss = String(Math.floor((total_ms % 60000) / 1000)).padStart(2, '0')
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
    total_time: `${mm}:${ss}`,
    total_ms,
  }
}

// Cold immersion branch (C6c): no bloom, no pour table — single steep step.
function buildImmersion(o: { dose_g: number; ratio: number; volume_ml: number; temp_c: number; grind_um: number; brew_mode: string; steep_s: number; note: string }) {
  const mm = String(Math.floor(o.steep_s / 3600)).padStart(2, '0')
  const rest = o.steep_s % 3600
  const ss = String(Math.floor(rest / 60)).padStart(2, '0')
  // Steeps >= 1h show as "14h 00m" instead of ambiguous "14:00" (looks like 14 minutes).
  const total_time = o.steep_s >= 3600 ? `${Math.floor(o.steep_s / 3600)}h ${String(Math.floor(rest / 60)).padStart(2, '0')}m` : `${mm}:${ss}`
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
    total_time,
    total_ms: o.steep_s * 1000,
  }
}

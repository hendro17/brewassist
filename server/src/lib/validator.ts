// KB validator: physics gates before LLM output accepted.
type Check = { pass: boolean; msg: string }

const COLD_MODES = new Set(['cold-brew', 'cold-drip'])
const NO_BLOOM_MODES = new Set(['cold-brew', 'cold-drip', 'moka', 'tubruk'])
const ICE_SPLIT_MSG: Record<string, string> = {
  'ice-flash': 'ice flash split must be 40% ice / 60% hot',
  'aeropress-ice': 'aeropress-ice split must be 40% ice / 60% hot',
}
const MODE_GRIND_BOUNDS: Record<string, [number, number]> = {
  'french-press': [900, 1100],
  'cold-brew': [1000, 1200],
  'cold-drip': [700, 900],
  moka: [300, 400],
  tubruk: [400, 500],
}

function inRange(val: number, min: number, max: number): boolean {
  return val >= min && val <= max
}

function modeSpecificChecks(m: any): Check[] {
  const out: Check[] = []
  const mode = m.brew_mode
  if (typeof mode === 'string' && Object.hasOwn(ICE_SPLIT_MSG, mode)) {
    out.push({ pass: m.ice_split_ok === true, msg: ICE_SPLIT_MSG[mode] })
  }
  if (typeof mode === 'string' && Object.hasOwn(MODE_GRIND_BOUNDS, mode)) {
    const [lo, hi] = MODE_GRIND_BOUNDS[mode]
    out.push({ pass: inRange(m.grind_um, lo, hi), msg: `${mode} grind ${m.grind_um}um out of ${lo}-${hi}` })
  }
  return out
}

export function validateRecipe(_input: any, recipe: any): { ok: boolean; errors: string[] } {
  const m = recipe.mods
  const cold = COLD_MODES.has(m.brew_mode)
  const noBloomMode = NO_BLOOM_MODES.has(m.brew_mode)
  const [ratioLo, ratioHi] = cold ? [10, 12] : [14, 17]
  const checks: Check[] = [
    { pass: cold || inRange(m.temp_c, 88, 94), msg: `temp ${m.temp_c} out of 88-94` },
    { pass: inRange(m.ratio, ratioLo, ratioHi), msg: `ratio 1:${m.ratio} out of range` },
    { pass: noBloomMode || inRange(m.bloom_mult, 2, 3), msg: `bloom ${m.bloom_mult}x out of 2-3x` },
    { pass: inRange(m.grind_um, 300, 1200), msg: `grind ${m.grind_um}um out of 300-1200` },
    ...modeSpecificChecks(m),
  ]
  const errors = checks.filter((c) => !c.pass).map((c) => c.msg)
  return { ok: errors.length === 0, errors }
}

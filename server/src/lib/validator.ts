// KB validator: physics gates before LLM output accepted.
type Check = { pass: boolean; msg: string }

export function validateRecipe(input: any, recipe: any): { ok: boolean; errors: string[] } {
  const m = recipe.mods
  const cold = m.brew_mode === 'cold-brew' || m.brew_mode === 'cold-drip'
  const noBloomMode = cold || m.brew_mode === 'moka' || m.brew_mode === 'tubruk'
  const checks: Check[] = [
    // Cold immersion has no temp (validator skips temp check per C6c routing).
    { pass: cold || (m.temp_c >= 88 && m.temp_c <= 94), msg: `temp ${m.temp_c} out of 88-94` },
    { pass: cold ? (m.ratio >= 10 && m.ratio <= 12) : (m.ratio >= 14 && m.ratio <= 17), msg: `ratio 1:${m.ratio} out of range` },
    // Cold/moka/tubruk have no bloom.
    { pass: noBloomMode || (m.bloom_mult >= 2 && m.bloom_mult <= 3), msg: `bloom ${m.bloom_mult}x out of 2-3x` },
    { pass: m.grind_um >= 300 && m.grind_um <= 1200, msg: `grind ${m.grind_um}um out of 300-1200` },
  ]
  if (m.brew_mode === 'ice-flash') {
    checks.push({ pass: m.ice_split_ok === true, msg: 'ice flash split must be 40% ice / 60% hot' })
  }
  if (m.brew_mode === 'french-press') {
    checks.push({ pass: m.grind_um >= 900 && m.grind_um <= 1100, msg: `french-press grind ${m.grind_um}um out of 900-1100` })
  }
  if (m.brew_mode === 'cold-brew') {
    checks.push({ pass: m.grind_um >= 1000 && m.grind_um <= 1200, msg: `cold-brew grind ${m.grind_um}um out of 1000-1200` })
  }
  if (m.brew_mode === 'cold-drip') {
    checks.push({ pass: m.grind_um >= 700 && m.grind_um <= 900, msg: `cold-drip grind ${m.grind_um}um out of 700-900` })
  }
  if (m.brew_mode === 'moka') {
    checks.push({ pass: m.grind_um >= 300 && m.grind_um <= 400, msg: `moka grind ${m.grind_um}um out of 300-400` })
  }
  if (m.brew_mode === 'tubruk') {
    checks.push({ pass: m.grind_um >= 400 && m.grind_um <= 500, msg: `tubruk grind ${m.grind_um}um out of 400-500` })
  }
  if (m.brew_mode === 'aeropress-ice') {
    checks.push({ pass: m.ice_split_ok === true, msg: 'aeropress-ice split must be 40% ice / 60% hot' })
  }
  const errors = checks.filter((c) => !c.pass).map((c) => c.msg)
  return { ok: errors.length === 0, errors }
}

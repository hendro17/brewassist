// Deterministic modifiers from 06-rnd-complete SSOT.
// um-first grind, B6/B7/B9/B10 tables abbreviated; full tables in DB seed later.
export function computeModifiers(i: any) {
  const raw_age = Math.floor((Date.now() - new Date(i.roast_date).getTime()) / 86400000)
  // Empty/invalid roast_date -> NaN. Treat as peak bean (14d) so bloom/temp use axis defaults.
  const age_days = Number.isFinite(raw_age) ? raw_age : 14
  const roastTemp: Record<string, number> = { light: 93.5, 'light-to-medium': 92.5, medium: 91.5, 'medium-to-dark': 90.5, dark: 90 }
  const roastCap: Record<string, [number, number]> = { light: [93, 94], 'light-to-medium': [92, 93], medium: [91, 92], 'medium-to-dark': [90, 91], dark: [90, 91] }

  let grind_um = 700
  let bloom_s = 35
  let temp = roastTemp[i.roast_level] ?? 92

  if (i.altitude_masl > 1370) { grind_um -= 60; temp += 1; bloom_s += 15 }
  else if (i.altitude_masl >= 1200) { grind_um -= 30; bloom_s += 10 }
  else if (i.altitude_masl < 1000) { grind_um += 60; temp -= 1 }

  // Brew mode routing (C6c). Cold/press use fixed coarse grind, no fresh-bean offset.
  const brew_mode = ['hot', 'ice-flash', 'french-press', 'cold-brew', 'cold-drip', 'moka', 'tubruk', 'aeropress-ice'].includes(i.brew_mode) ? i.brew_mode : 'hot'
  const cold = brew_mode === 'cold-brew' || brew_mode === 'cold-drip'
  const press = brew_mode === 'french-press'
  const immersion = cold || press || brew_mode === 'moka' || brew_mode === 'tubruk' || brew_mode === 'aeropress-ice'

  if (age_days <= 7 && !immersion) { grind_um += 60; temp -= 1 }

  // Ice flash-chill (C6c): 40% ice + 60% hot, grind -0.5 finer, temp +1C.
  // shortcut: -30um ≈ half click; refine per-grinder when click map lands. Applied before roast-cap clamp.
  if (brew_mode === 'ice-flash') { grind_um -= 30; temp += 1 }
  if (press) grind_um = 1000 // coarse immersion, steep 4min
  if (brew_mode === 'cold-brew') grind_um = 1100 // coarse 1000-1200, 12-16h fridge
  if (brew_mode === 'cold-drip') grind_um = 800 // medium-coarse 700-900, 3-4h tower
  if (brew_mode === 'moka') grind_um = 350 // fine 300-400, heat low, no bloom
  if (brew_mode === 'tubruk') grind_um = 450 // fine-medium 400-500, boil pour, settle
  if (brew_mode === 'aeropress-ice') { grind_um -= 30; temp += 1 } // flash variant: same ice offset as pour-over

  const cap = roastCap[i.roast_level] ?? [88, 94]
  temp = Math.min(Math.max(temp, cap[0]), cap[1])

  const axis: Record<string, any> = {
    acid: { r: 16, b: 3, s: 45 }, sweet: { r: 15, b: 2, s: 30 },
    balance: { r: 16, b: 2, s: 35 }, body: { r: 14, b: 2, s: 30 },
    complex: { r: 16, b: 3, s: 45 }, clean: { r: 17, b: 2.5, s: 40 },
  }
  const tg = brew_mode === 'tubruk' && i.target === 'clean'
    ? axis.balance // tubruk: clean disabled (no filter) → balance fallback
    : brew_mode === 'moka' && !['body', 'balance'].includes(i.target)
      ? axis.body // moka: 6-axis reduced to body/balance per C6c
      : (axis[i.target] ?? axis.balance)

  // Cold immersion overrides ratio per C6c: cold brew/drip 1:10, french press keeps axis.
  // Cold branch must ignore fresh-bean bloom override too (no bloom at all).
  const ratio = cold ? 10 : tg.r

  // fresh <7d forces acid bloom 3x/45s override; peak uses axis rule with altitude offset kept
  // Cold/moka/tubruk have no bloom (validator skips, engine branch emits heat/steep instead).
  const noBloom = cold || brew_mode === 'moka' || brew_mode === 'tubruk'
  const bloom_mult = noBloom ? 0 : age_days <= 7 ? 3 : tg.b
  if (cold) bloom_s = 0
  else if (age_days <= 7) bloom_s = 45
  else bloom_s = Math.max(bloom_s, tg.s)

  return { age_days, grind_um, temp_c: cold ? 0 : temp, bloom_mult, bloom_s, ratio, brew_mode }
}

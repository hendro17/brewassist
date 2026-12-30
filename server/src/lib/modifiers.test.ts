import { describe, it, expect } from 'vitest'
import { computeModifiers } from './modifiers.js'

const base = {
  roast_level: 'medium', roast_date: '2026-10-01',
  altitude_masl: 1400, target: 'balance',
}

describe('computeModifiers', () => {
  it('fresh bean forces 3x/45s bloom + coarser grind', () => {
    const m = computeModifiers({ ...base, roast_date: new Date().toISOString().slice(0, 10) })
    expect(m.age_days).toBe(0)
    expect(m.bloom_mult).toBe(3)
    expect(m.bloom_s).toBe(45)
    expect(m.grind_um).toBe(700) // 700 -60(alt>1370) +60(fresh)
  })

  it('altitude >1370 raises temp and adds bloom time on peak bean', () => {
    const m = computeModifiers({ ...base, target: 'sweet' }) // 2026-10-01 = ~28d peak
    expect(m.age_days).toBeGreaterThan(7)
    expect(m.temp_c).toBe(92) // medium 91.5 + 1 SHB, clamped to cap 92
    expect(m.bloom_mult).toBe(2) // sweet axis
    expect(m.grind_um).toBe(640)
  })

  it('altitude <1000 coarsens and cools', () => {
    const m = computeModifiers({ ...base, altitude_masl: 800, roast_date: '2026-10-01' })
    expect(m.grind_um).toBe(760) // 700 +60 low alt
    expect(m.temp_c).toBe(91) // 91.5 -1 low alt, clamped up to band min 91
  })

  it('6-axis ratio map acid->16, sweet->15, body->14, clean->17', () => {
    const d = '2026-10-01'
    expect(computeModifiers({ ...base, roast_date: d, target: 'acid' }).ratio).toBe(16)
    expect(computeModifiers({ ...base, roast_date: d, target: 'sweet' }).ratio).toBe(15)
    expect(computeModifiers({ ...base, roast_date: d, target: 'body' }).ratio).toBe(14)
    expect(computeModifiers({ ...base, roast_date: d, target: 'clean' }).ratio).toBe(17)
  })

  it('dark roast caps temp at 90', () => {
    const m = computeModifiers({ ...base, roast_level: 'dark', altitude_masl: 1400, roast_date: '2026-10-01' })
    expect(m.temp_c).toBe(91) // 90 cap + 1 SHB
  })

  it('light roast clamps to 93-94 band even with altitude bonus', () => {
    const m = computeModifiers({ ...base, roast_level: 'light', altitude_masl: 1400, roast_date: '2026-10-01' })
    expect(m.temp_c).toBe(94) // 93.5 + 1 SHB clamped to cap 94
  })

  it('ice-flash tags brew_mode, finer grind, +1C temp', () => {
    const hot = computeModifiers({ ...base, altitude_masl: 1200, roast_date: '2026-10-01' })
    const ice = computeModifiers({ ...base, altitude_masl: 1200, roast_date: '2026-10-01', brew_mode: 'ice-flash' })
    expect(ice.brew_mode).toBe('ice-flash')
    expect(hot.brew_mode).toBe('hot')
    expect(ice.grind_um).toBe(hot.grind_um - 30)
    expect(hot.temp_c).toBe(91.5) // medium base, no altitude mod
    expect(ice.temp_c).toBe(92) // +1C clamped to medium cap max 92
  })

  it('french-press fixes coarse grind, keeps axis ratio', () => {
    const m = computeModifiers({ ...base, brew_mode: 'french-press' })
    expect(m.brew_mode).toBe('french-press')
    expect(m.grind_um).toBe(1000)
    expect(m.ratio).toBe(16) // balance axis kept
  })

  it('cold-brew fixes coarse grind, ratio 1:10, no bloom/temp', () => {
    const m = computeModifiers({ ...base, brew_mode: 'cold-brew' })
    expect(m.grind_um).toBe(1100)
    expect(m.ratio).toBe(10)
    expect(m.bloom_mult).toBe(0)
    expect(m.temp_c).toBe(0)
  })

  it('cold-drip medium-coarse 800, ratio 1:10', () => {
    const m = computeModifiers({ ...base, brew_mode: 'cold-drip' })
    expect(m.grind_um).toBe(800)
    expect(m.ratio).toBe(10)
  })

  it('moka fine 350, no bloom, target forced body/balance', () => {
    const m = computeModifiers({ ...base, target: 'acid', brew_mode: 'moka' })
    expect(m.grind_um).toBe(350)
    expect(m.bloom_mult).toBe(0)
    expect(m.ratio).toBe(14) // acid forced to body axis
    expect(m.brew_mode).toBe('moka')
  })

  it('tubruk fine-medium 450, clean falls back to balance', () => {
    const m = computeModifiers({ ...base, target: 'clean', brew_mode: 'tubruk' })
    expect(m.grind_um).toBe(450)
    expect(m.ratio).toBe(16) // clean disabled, balance fallback
  })

  it('aeropress-ice shares ice offset, no bloom skip (steep branch)', () => {
    const m = computeModifiers({ ...base, altitude_masl: 1200, roast_date: '2026-10-01', brew_mode: 'aeropress-ice' })
    expect(m.brew_mode).toBe('aeropress-ice')
    expect(m.grind_um).toBe(640) // 700-30 alt-30 ice
  })

  it('empty roast_date falls back to peak bean instead of NaN', () => {
    const m = computeModifiers({ ...base, roast_date: '' })
    expect(m.age_days).toBe(14)
    expect(Number.isFinite(m.grind_um)).toBe(true)
  })

  it('tune_grind_steps shifts grind (finer negative, 60um/step)', () => {
    const finer = computeModifiers({ ...base, tune_grind_steps: -1 })
    const coarser = computeModifiers({ ...base, tune_grind_steps: 1 })
    expect(finer.grind_um).toBe(580) // 640 - 60
    expect(coarser.grind_um).toBe(700) // 640 + 60
  })

  it('tune_temp_c applies before roast cap clamp', () => {
    expect(computeModifiers({ ...base, tune_temp_c: -1 }).temp_c).toBe(91.5) // 92.5 - 1
    expect(computeModifiers({ ...base, altitude_masl: 800, tune_temp_c: 1 }).temp_c).toBe(91.5) // 91.5 -1 +1
  })

  it('tune grind clamps into per-mode validator band (moka 300-400)', () => {
    expect(computeModifiers({ ...base, brew_mode: 'moka', tune_grind_steps: -1 }).grind_um).toBe(300)
    expect(computeModifiers({ ...base, brew_mode: 'moka', tune_grind_steps: 1 }).grind_um).toBe(400)
  })
})

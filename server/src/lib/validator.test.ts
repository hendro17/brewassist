import { describe, it, expect } from 'vitest'
import { validateRecipe } from './validator.js'

describe('validateRecipe KB gates', () => {
  const goodInput = {}
  const goodRecipe = { mods: { temp_c: 92, ratio: 16, bloom_mult: 3, bloom_s: 45, grind_um: 700 } }

  it('accepts in-range recipe', () => {
    const r = validateRecipe(goodInput, goodRecipe)
    expect(r.ok).toBe(true)
    expect(r.errors).toEqual([])
  })

  it('rejects temp above cap', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, temp_c: 96 } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('temp')
  })

  it('rejects ratio out of 1:14-17', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, ratio: 13 } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('ratio')
  })

  it('rejects bloom outside 2-3x', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, bloom_mult: 4 } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('bloom')
  })

  it('rejects grind outside 300-1200um', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, grind_um: 200 } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('grind')
  })

  it('rejects ice-flash with broken split flag', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, brew_mode: 'ice-flash', ice_split_ok: false } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('ice flash split')
  })

  it('accepts ice-flash with ok split flag', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, brew_mode: 'ice-flash', ice_split_ok: true } })
    expect(r.ok).toBe(true)
  })

  it('accepts cold-brew 1:10 no bloom/temp', () => {
    const r = validateRecipe({}, { mods: { temp_c: 0, ratio: 10, bloom_mult: 0, bloom_s: 0, grind_um: 1100, brew_mode: 'cold-brew' } })
    expect(r.ok).toBe(true)
  })

  it('rejects cold-brew wrong grind band', () => {
    const r = validateRecipe({}, { mods: { temp_c: 0, ratio: 10, bloom_mult: 0, bloom_s: 0, grind_um: 700, brew_mode: 'cold-brew' } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('cold-brew grind')
  })

  it('accepts french-press coarse 1000', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, grind_um: 1000, brew_mode: 'french-press' } })
    expect(r.ok).toBe(true)
  })

  it('rejects moka coarse 700 (must be 300-400)', () => {
    const r = validateRecipe({}, { mods: { temp_c: 91, ratio: 14, bloom_mult: 0, bloom_s: 0, grind_um: 700, brew_mode: 'moka' } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('moka grind')
  })

  it('accepts moka fine 350', () => {
    const r = validateRecipe({}, { mods: { temp_c: 91, ratio: 14, bloom_mult: 0, bloom_s: 0, grind_um: 350, brew_mode: 'moka' } })
    expect(r.ok).toBe(true)
  })

  it('rejects tubruk wrong grind band', () => {
    const r = validateRecipe({}, { mods: { temp_c: 92, ratio: 16, bloom_mult: 0, bloom_s: 0, grind_um: 700, brew_mode: 'tubruk' } })
    expect(r.ok).toBe(false)
    expect(r.errors[0]).toContain('tubruk grind')
  })

  it('accepts aeropress-ice with ok split', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, brew_mode: 'aeropress-ice', ice_split_ok: true } })
    expect(r.ok).toBe(true)
  })

  it('rejects aeropress-ice with invalid split', () => {
    const r = validateRecipe({}, { mods: { ...goodRecipe.mods, brew_mode: 'aeropress-ice', ice_split_ok: false } })
    expect(r.ok).toBe(false)
  })
})

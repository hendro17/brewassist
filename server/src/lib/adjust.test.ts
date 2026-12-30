import { describe, it, expect } from 'vitest'
import { suggestAdjust } from './adjust.js'

describe('suggestAdjust C7', () => {
  it('sweet low + acid sharp = under, grind finer', () => {
    const r = suggestAdjust({ sweet: 40, acid: 85, body: 70 })
    expect(r.tune).toBe('under')
    expect(r.delta.grind_um).toBe(-1)
  })

  it('sweet low + body heavy = over, one-variable coarser tune', () => {
    const r = suggestAdjust({ sweet: 40, acid: 60, body: 85 })
    expect(r.tune).toBe('over')
    expect(r.delta.grind_um).toBe(1)
    expect(r.delta).toEqual({ grind_um: 1 })
  })

  it('body low thin = weak, dose +1', () => {
    const r = suggestAdjust({ sweet: 70, acid: 70, body: 40 })
    expect(r.tune).toBe('weak')
    expect(r.delta.dose_g).toBe(1)
  })

  it('in range = met, no delta', () => {
    const r = suggestAdjust({ sweet: 70, acid: 70, body: 70 })
    expect(r.tune).toBe('met')
    expect(r.delta).toEqual({})
  })
})

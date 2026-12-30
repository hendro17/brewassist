import { describe, it, expect } from 'vitest'
import { buildEngineRecipe } from './pours.js'

const mods = { ratio: 16, temp_c: 92, bloom_mult: 3, bloom_s: 45 }

describe('buildEngineRecipe deterministic pours', () => {
  it('15g balance 1:16 -> 240ml with timestamped pours', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, mods)
    expect(r.volume_ml).toBe(240)
    expect(r.bloom_g).toBe(45)
    expect(r.pours[0]).toMatchObject({ step: 0, t_ms: 0 })
    expect(r.pours).toHaveLength(4) // bloom + 3
    const times = r.pours.map((p) => p.t_ms)
    expect([...times].sort((a, b) => a - b)).toEqual(times)
  })

  it('body axis uses 2 big pours', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'body' }, { ...mods, ratio: 14 })
    expect(r.volume_ml).toBe(210)
    expect(r.pours).toHaveLength(3) // bloom + 2
  })

  it('total_time mm:ss format', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'clean' }, { ...mods, ratio: 17 })
    expect(r.total_time).toMatch(/^\d{2}:\d{2}$/)
  })

  it('ice-flash splits 40% ice / 60% hot, hot pours sum to hot_ml', () => {
    const iceMods = { ...mods, ratio: 15, brew_mode: 'ice-flash' } // sweet 15g -> 225ml
    const r = buildEngineRecipe({ dose_g: 15, target: 'sweet' }, iceMods)
    expect(r.volume_ml).toBe(225)
    expect(r.brew_mode).toBe('ice-flash')
    expect(r.ice_g).toBe(90)
    expect(r.hot_ml).toBe(135)
    expect(r.pours[0].method).toBe('ice in server')
    const hotPoured = r.pours.slice(1).reduce((a, p) => a + p.grams, 0)
    expect(hotPoured).toBe(135)
  })

  it('french-press single steep 4min, no bloom', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 91.5, brew_mode: 'french-press' })
    expect(r.volume_ml).toBe(240)
    expect(r.brew_mode).toBe('french-press')
    expect(r.bloom_g).toBe(0)
    expect(r.pours).toHaveLength(1)
    expect(r.pours[0].method).toBe('immersion steep')
    expect(r.total_ms).toBe(240000)
  })

  it('cold-brew 15g 1:10 -> 150ml, 14h steep', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 10, temp_c: 0, brew_mode: 'cold-brew' })
    expect(r.volume_ml).toBe(150)
    expect(r.total_ms).toBe(14 * 3600 * 1000)
  })

  it('moka 5min heat-low steep, no bloom', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'body' }, { ratio: 14, temp_c: 91, brew_mode: 'moka' })
    expect(r.volume_ml).toBe(210)
    expect(r.bloom_g).toBe(0)
    expect(r.total_ms).toBe(300000)
  })

  it('tubruk 4min settle steep', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 92, brew_mode: 'tubruk' })
    expect(r.volume_ml).toBe(240)
    expect(r.pours[0].method).toBe('immersion steep')
  })

  it('aeropress-ice 90s press over ice', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 92, brew_mode: 'aeropress-ice' })
    expect(r.brew_mode).toBe('aeropress-ice')
    expect(r.total_ms).toBe(90000)
    expect(r.pours[0].note).toContain('press over')
  })

  it('aeropress-ice keeps 40/60 ice split on the recipe card', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 92, brew_mode: 'aeropress-ice' })
    expect(r.volume_ml).toBe(240)
    expect(r.ice_g).toBe(96)
    expect(r.hot_ml).toBe(144)
  })

  it('cold-brew total_time reads as hours, not minutes', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 10, temp_c: 0, brew_mode: 'cold-brew' })
    expect(r.total_time).toBe('14h 00m')
  })

  it('cold-drip total_time reads as hours', () => {
    const r = buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 10, temp_c: 0, brew_mode: 'cold-drip' })
    expect(r.total_time).toBe('3h 30m')
  })

  it('formats short immersion steeps as MM:SS', () => {
    expect(buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 92, brew_mode: 'french-press' }).total_time).toBe('04:00')
    expect(buildEngineRecipe({ dose_g: 15, target: 'body' }, { ratio: 14, temp_c: 91, brew_mode: 'moka' }).total_time).toBe('05:00')
    expect(buildEngineRecipe({ dose_g: 15, target: 'balance' }, { ratio: 16, temp_c: 92, brew_mode: 'aeropress-ice' }).total_time).toBe('01:30')
  })
})

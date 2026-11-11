import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'
import { useBrewTimer } from './useBrewTimer'

// onUnmounted only works inside setup() — noop it for direct composable tests.
vi.mock('vue', async (importOriginal) => ({
  ...(await importOriginal<typeof import('vue')>()),
  onUnmounted: vi.fn(),
}))

// rAF manual: capture latest callback, run with controlled timestamps.
let rafCb: FrameRequestCallback | null = null
vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
  rafCb = cb
  return 1
})
vi.stubGlobal('cancelAnimationFrame', () => {
  rafCb = null
})
vi.stubGlobal('AudioContext', class {
  currentTime = 0
  createOscillator() {
    return { connect() {}, frequency: { value: 0 }, start() {}, stop() {} }
  }
  createGain() {
    return { connect() {}, gain: { value: 0 } }
  }
  get destination() {
    return {}
  }
})

const pours = [
  { step: 0, t_ms: 0, grams: 30, method: 'bloom center', agitation: 'swirl once' },
  { step: 1, t_ms: 30000, grams: 70, method: 'spiral slow', agitation: 'medium' },
]
const TOTAL = 75000

describe('useBrewTimer', () => {
  beforeEach(() => {
    rafCb = null
  })

  it('starts idle, ticks, reaches done', () => {
    const t = useBrewTimer(pours, TOTAL)
    expect(t.state.value).toBe('idle')
    t.start()
    rafCb?.(1000)
    rafCb?.(2000)
    expect(t.elapsed.value).toBeGreaterThan(0)
    expect(t.state.value).toBe('pouring')
    rafCb?.(2000 + TOTAL)
    expect(t.state.value).toBe('done')
  })

  it('pause freezes elapsed', () => {
    const t = useBrewTimer(pours, TOTAL)
    t.start()
    rafCb?.(1000)
    rafCb?.(3000)
    const e = t.elapsed.value
    t.pause()
    expect(t.elapsed.value).toBe(e)
  })

  it('reacts to ref recipe + beeps near pour without throw', () => {
    const rp = ref(pours)
    const rt = ref(TOTAL)
    const t = useBrewTimer(rp, rt)
    expect(t.nextPour.value?.step).toBe(1)
    t.reset()
    // 800ms pre-pour window triggers beep path (AudioContext stubbed)
    t.start()
    rafCb?.(1000)
    rafCb?.(1000 + 29300)
    expect(() => t.beep()).not.toThrow()
  })

  it('beeps at start (bloom go-signal at t=0)', () => {
    let starts = 0
    vi.stubGlobal('AudioContext', class {
      currentTime = 0
      createOscillator() {
        return { connect() {}, frequency: { value: 0 }, start() { starts++ }, stop() {} }
      }
      createGain() {
        return { connect() {}, gain: { value: 0 } }
      }
      get destination() {
        return {}
      }
    })
    const t = useBrewTimer(pours, TOTAL)
    t.start()
    expect(starts).toBeGreaterThan(0)
  })

  it('cue schedule includes bloom-end before first pour', () => {
    const cues = [
      { t_ms: 45000, label: 'bloom done — pour step 1' },
      { t_ms: 75000, label: 'pour step 1 (70g)', pourStep: 1 },
    ]
    const t = useBrewTimer(pours, TOTAL, cues)
    expect(t.nextCue.value?.t_ms).toBe(45000)
    expect(t.cueList.value.map((c) => c.t_ms)).toEqual([45000, 75000])
  })

  it('falls back to pour times when no cues given (immersion)', () => {
    const steep = [{ step: 0, t_ms: 0, grams: 240, method: 'immersion steep', agitation: 'none' }]
    const t = useBrewTimer(steep, 240000)
    // no pour with t_ms > 0 -> no cues, no crash; done beep still fires
    expect(t.nextCue.value).toBeNull()
    t.start()
    rafCb?.(1000)
    rafCb?.(1000 + 240000)
    expect(t.state.value).toBe('done')
  })
})

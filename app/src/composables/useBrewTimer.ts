import { ref, computed, onUnmounted, toValue, watch, type MaybeRef } from 'vue'

// Native Audio timer (findings C6b SSOT). Web Audio oscillator beep, no file download.
// States: idle, pouring, done. Pause keeps offset.
// Accepts refs so Step2 can pass computed recipe (snapshot would freeze at empty).
export type PourStep = { step: number; t_ms: number; grams: number; method: string; note?: string }
export type Cue = { t_ms: number; label: string; pourStep?: number }

export function useBrewTimer(pours: MaybeRef<PourStep[]>, total_ms: MaybeRef<number>, cues?: MaybeRef<Cue[]>) {
  const elapsed = ref(0)
  const running = ref(false)
  const state = computed(() => {
    if (elapsed.value <= 0) return 'idle'
    if (elapsed.value >= toValue(total_ms)) return 'done'
    return 'pouring'
  })
  const nextPour = computed(() => toValue(pours).find((p) => p.t_ms > elapsed.value) ?? null)
  // Cue schedule: bloom-end + every pour. Done is handled separately in tick().
  // Falls back to pour times when the recipe has no explicit cues (e.g. immersion).
  const cueList = computed<Cue[]>(() => {
    const c = toValue(cues)
    if (c && c.length > 0) return [...c].sort((a, b) => a.t_ms - b.t_ms)
    return toValue(pours)
      .filter((p) => p.t_ms > 0)
      .map((p) => ({ t_ms: p.t_ms, label: `step ${p.step}`, pourStep: p.step }))
      .sort((a, b) => a.t_ms - b.t_ms)
  })
  const nextCue = computed(() => cueList.value.find((c) => c.t_ms > elapsed.value) ?? null)
  let raf = 0
  let last = 0
  let ctx: AudioContext | null = null
  const ticked = new Set<string>()

  function beep() {
    try {
      ctx ??= new AudioContext()
      const o = ctx.createOscillator()
      const g = ctx.createGain()
      o.connect(g)
      g.connect(ctx.destination)
      o.frequency.value = 880
      g.gain.value = 0.15
      o.start()
      o.stop(ctx.currentTime + 0.25)
    } catch {
      // audio blocked — visual fallback only
    }
  }

  function isDue(t_ms: number): boolean {
    const remain = t_ms - elapsed.value
    return remain <= 800 && remain > 0
  }

  function maybeBeep() {
    const n = nextCue.value
    if (!n || !isDue(n.t_ms)) return
    const key = `${n.t_ms}:${n.label}`
    if (ticked.has(key)) return
    ticked.add(key)
    beep()
  }

  function tick(ts: number) {
    if (!running.value) return
    if (!last) last = ts
    elapsed.value += ts - last
    last = ts
    maybeBeep()
    if (elapsed.value >= toValue(total_ms)) {
      running.value = false
      beep()
      return
    }
    raf = requestAnimationFrame(tick)
  }

  function start() {
    if (running.value) return
    // Audible "go": bloom starts at t=0, so confirm start immediately.
    if (elapsed.value <= 0) beep()
    running.value = true
    last = 0
    raf = requestAnimationFrame(tick)
  }
  function pause() {
    running.value = false
    last = 0
    cancelAnimationFrame(raf)
  }
  function reset() {
    pause()
    elapsed.value = 0
    ticked.clear()
  }

  // New recipe after generate -> reset stale elapsed/beep state.
  watch(() => toValue(total_ms), () => reset())

  onUnmounted(() => cancelAnimationFrame(raf))
  return { elapsed, running, state, nextPour, nextCue, cueList, start, pause, reset, beep }
}

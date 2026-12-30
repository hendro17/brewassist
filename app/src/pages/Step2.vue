<template>
  <section class="max-w-2xl mx-auto space-y-4">
    <div>
      <RouterLink to="/s1" class="text-xs text-stone-500 hover:text-stone-800 underline underline-offset-2">← Inputs</RouterLink>
      <h1 class="text-2xl font-bold tracking-tight">Brew recipe</h1>
      <p v-if="resumeLine" class="text-sm text-stone-600 mt-1">{{ resumeLine }}</p>
    </div>

    <!-- Key gate first: recipe route 401s without a default LLM key -->
    <KeySettings />

    <div class="flex gap-2">
      <button @click="gen" :disabled="generating" class="flex-1 bg-stone-900 text-white px-4 py-3 rounded-xl font-semibold disabled:opacity-40 shadow active:scale-[0.99] transition">
        {{ generating ? 'Generating… (up to 90s)' : 'Generate recipe' }}
      </button>
      <RouterLink to="/s3" class="px-4 py-3 border border-stone-300 rounded-xl bg-white font-medium">→ Taste</RouterLink>
    </div>
    <div v-if="generating" class="h-1.5 rounded-full bg-stone-200 overflow-hidden" role="status" aria-label="Generating recipe">
      <div class="h-full w-1/2 bg-amber-500 rounded-full animate-pulse"></div>
    </div>
    <p v-if="genError" role="alert" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{{ genError }}</p>
    <p v-if="s.recipe && !fresh && !genError" class="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-xl p-3">
      Stale recipe from a previous session.
      <button @click="clearRecipe" class="underline font-medium ml-1">Clear it</button> or press Generate.
    </p>

    <!-- Recipe card (replaces raw JSON <pre>) -->
    <article v-if="rc" class="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm space-y-3">
      <div class="flex items-start justify-between gap-2">
        <div>
          <h2 class="font-bold text-lg leading-tight">{{ recipeTitle }}</h2>
          <p class="text-sm text-stone-500">{{ recipeSub }}</p>
        </div>
        <span :class="['text-xs font-semibold px-2.5 py-1 rounded-full whitespace-nowrap', statusClass]">{{ rc.status ?? 'recipe' }}</span>
      </div>
      <dl class="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
        <div class="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
          <dt class="text-[11px] uppercase tracking-wide text-stone-500">Dose</dt>
          <dd class="font-bold text-lg">{{ rc.dose_g }}g</dd>
        </div>
        <div class="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
          <dt class="text-[11px] uppercase tracking-wide text-stone-500">Water</dt>
          <dd class="font-bold text-lg">{{ rc.volume_ml }}ml</dd>
        </div>
        <div class="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
          <dt class="text-[11px] uppercase tracking-wide text-stone-500">Temp</dt>
          <dd class="font-bold text-lg">{{ rc.temp_c === 0 ? '—' : rc.temp_c + '°C' }}</dd>
        </div>
        <div class="bg-stone-50 rounded-xl p-2.5 border border-stone-100">
          <dt class="text-[11px] uppercase tracking-wide text-stone-500">Total</dt>
          <dd class="font-bold text-lg">{{ rc.total_time }}</dd>
        </div>
      </dl>
      <div v-if="(rc.ice_g ?? 0) > 0" class="text-sm bg-sky-50 border border-sky-200 rounded-xl p-2.5">
        🧊 {{ rc.ice_g }}g ice in server + {{ rc.hot_ml }}g hot water (40/60 flash-chill)
      </div>
      <div v-if="rc.bloom_g > 0" class="text-sm bg-amber-50 border border-amber-200 rounded-xl p-2.5">
        🌸 Bloom {{ rc.bloom_g }}g · {{ rc.bloom_s }}s — swirl once
      </div>
      <div v-else class="text-sm bg-stone-50 border border-stone-200 rounded-xl p-2.5 text-stone-600">
        No bloom for this mode — straight to the main step.
      </div>
      <p v-if="tuneHint" class="text-sm text-stone-800 bg-stone-100 border border-stone-300 rounded-xl p-2.5">
        🔧 Last tune: {{ tuneHint }}
      </p>
    </article>

    <!-- Timer -->
    <div v-if="pours.length" class="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm">
      <div class="flex items-baseline justify-between gap-2">
        <h2 class="font-bold">⏱ Brew timer</h2>
        <p class="font-mono text-sm tabular-nums" aria-live="polite">{{ fmt(elapsed) }} / {{ fmt(total) }}</p>
      </div>
      <div class="h-2.5 rounded-full bg-stone-100 mt-2 overflow-hidden" role="progressbar" :aria-valuenow="pct" aria-valuemin="0" aria-valuemax="100" :aria-label="`Brew progress ${pct} percent`">
        <div class="timer-bar h-full bg-stone-900 rounded-full" :style="{ width: pct + '%' }"></div>
      </div>
      <p class="text-sm mt-1 text-stone-600 capitalize" aria-live="polite">{{ state }}</p>
      <ol class="text-sm mt-3 space-y-1.5">
        <li
          v-for="p in pours"
          :key="p.t_ms + '-' + p.method"
          :class="['border rounded-xl px-3 py-2 flex items-center gap-2', isCurrent(p) ? 'pour-current border-amber-400 font-semibold' : 'border-stone-200']"
          :aria-current="isCurrent(p) ? 'step' : undefined"
        >
          <span class="font-mono tabular-nums text-stone-500 text-xs w-11 shrink-0">{{ fmt(p.t_ms) }}</span>
          <span class="flex-1">{{ stepLabel(p) }}</span>
          <span v-if="isCurrent(p)" class="text-xs" aria-hidden="true">on going</span>
        </li>
      </ol>
      <div class="flex gap-2 mt-3">
        <button @click="start" class="flex-1 bg-stone-900 text-white px-4 py-2.5 rounded-xl font-semibold active:scale-[0.99] transition">Start</button>
        <button @click="pause" class="px-4 py-2.5 border border-stone-300 rounded-xl bg-white font-medium">Pause</button>
        <button @click="reset" class="px-4 py-2.5 border border-stone-300 rounded-xl bg-white font-medium">Reset</button>
        <button @click="beep" class="px-4 py-2.5 border border-stone-300 rounded-xl bg-white" aria-label="Test beep">🔔</button>
      </div>
      <p v-if="nextCue" class="text-sm mt-2 text-stone-600">Next beep: {{ nextCue.label }} at {{ fmt(nextCue.t_ms) }} — beep 0.8s before.</p>
      <p v-else-if="pours.length" class="text-sm mt-2 text-stone-600">All cues done — wait for drawdown, then enjoy ☕</p>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { useBrewStore } from '../stores/brew'
import { useBrewTimer } from '../composables/useBrewTimer'
import KeySettings from '../components/KeySettings.vue'
const s = useBrewStore()
const genError = ref('')
// Fresh = recipe generated in this visit. Restored LS recipe is stale until re-generated.
const fresh = ref(false)
const generating = ref(false)
let activeCtrl: AbortController | null = null
onUnmounted(() => { activeCtrl?.abort() })
function clearRecipe() { s.clearRecipe(); fresh.value = false; genError.value = '' }
async function gen() {
  genError.value = ''
  generating.value = true
  fresh.value = false
  let d: any
  try {
    const keys = JSON.parse(localStorage.getItem('brewassist-keys') ?? '[]')
    d = Array.isArray(keys) ? keys.find((k: any) => k.is_default) : null
  } catch {
    genError.value = 'Saved keys unreadable — re-save in Key Settings.'
    generating.value = false
    return
  }
  if (!d) {
    genError.value = 'No default LLM key — add one in Key Settings above, then Generate.'
    generating.value = false
    return
  }
  // Explicit 90s timeout aligned with server LLM_TIMEOUT_MS (90s).
  activeCtrl?.abort()
  const ctrl = new AbortController()
  activeCtrl = ctrl
  const t = setTimeout(() => ctrl.abort(new DOMException('recipe timeout after 90s — LLM slow, no fallback; retry Generate', 'AbortError')), 90000)
  try {
    const r = await fetch('/api/recipe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...s.inputs, llm_key: { base_url: d.base_url, api_key: d.api_key, model: d.model, label: d.label } }),
      signal: ctrl.signal,
    })
    const data = await r.json()
    if (!r.ok) {
      genError.value = Array.isArray(data?.error) ? data.error.join('; ') : `Recipe failed (${r.status})`
      return
    }
    s.setRecipe(data)
    fresh.value = true
  } catch (e: any) {
    genError.value = e?.name === 'AbortError' ? String(e?.message ?? 'Recipe aborted: LLM too slow.') : 'Network error — server unreachable.'
  } finally {
    clearTimeout(t)
    if (activeCtrl === ctrl) activeCtrl = null
    generating.value = false
  }
}
// Recipe card reads the nested recipe payload (server wraps it: { recipe: {...}, provider_label, model }).
const rc = computed(() => s.recipe?.recipe ?? null)
const tuneHint = computed(() => s.tune_hint ?? s.recipe?.recipe?.next_tune_hint ?? null)
const resumeLine = computed(() => {
  const i = s.inputs ?? {}
  if (!i.origin && !i.target) return ''
  return [i.origin, i.dripper, i.brew_mode, i.target && `→ ${i.target}`, i.dose_g && `${i.dose_g}g`].filter(Boolean).join(' · ')
})
const recipeTitle = computed(() => {
  const i = s.inputs ?? {}
  return [i.brew_mode, i.target].filter(Boolean).join(' · ') || 'Your recipe'
})
const recipeSub = computed(() => {
  const i = s.inputs ?? {}
  return [i.origin, i.dripper, i.grinder].filter(Boolean).join(' · ')
})
const statusClass = computed(() => {
  const st = String(rc.value?.status ?? '')
  if (st === 'llm') return 'bg-emerald-100 text-emerald-800'
  if (st.startsWith('engine')) return 'bg-stone-200 text-stone-700'
  return 'bg-stone-100 text-stone-600'
})
const pours = computed(() => s.recipe?.recipe?.pours ?? [])
const total = computed(() => s.recipe?.recipe?.total_ms ?? 0)
// Cue schedule: bloom-end beep at bloom_s, then a beep 0.8s before every pour.
// Bloom itself starts at t=0 with an audible "go" on Start.
const cues = computed(() => {
  const r = rc.value
  if (!r) return []
  const list: { t_ms: number; label: string; pourStep?: number }[] = []
  if (r.bloom_s > 0 && r.bloom_g > 0) {
    list.push({ t_ms: r.bloom_s * 1000, label: `bloom done — pour step 1` })
  }
  for (const p of (r.pours ?? []) as any[]) {
    if (p.t_ms > 0 && p.method !== 'ice in server') {
      list.push({ t_ms: p.t_ms, label: `pour step ${p.step} (${p.grams}g)`, pourStep: p.step })
    }
  }
  return list.sort((a, b) => a.t_ms - b.t_ms)
})
const { elapsed, state, nextPour: next, nextCue, start, pause, reset, beep } = useBrewTimer(pours, total, cues)
void next
// Active phase: bloom row (t=0) is current from start until bloom ends,
// then each pour window until the next one begins.
// Prep rows (ice in server) are never current — they happen before Start.
function isCurrent(p: any): boolean {
  if (p.method === 'ice in server') return false
  const list = [...(pours.value ?? [])].filter((x: any) => x.method !== 'ice in server').sort((a: any, b: any) => a.t_ms - b.t_ms)
  if (list.length === 0) return false
  const e = elapsed.value
  if (e < 0) return false
  const i = list.indexOf(p)
  if (i < 0) return false
  const startMs = p.t_ms
  const endMs = i < list.length - 1 ? list[i + 1].t_ms : total.value
  return e >= startMs && e < endMs
}
const pct = computed(() => (total.value > 0 ? Math.min(100, Math.round((elapsed.value / total.value) * 100)) : 0))
function fmt(ms: number) {
  const m = String(Math.floor(ms / 60000)).padStart(2, '0')
  const sec = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')
  return `${m}:${sec}`
}
function stepLabel(p: any): string {
  if (p.method === 'ice in server') return `${p.grams}g ice in server`
  if (p.method === 'bloom center') return `${p.grams}g bloom — ${p.agitation ?? 'swirl once'}`
  if (p.method === 'immersion steep') return p.note ?? `Steep ${p.grams}g`
  return `step ${p.step}: ${p.grams}g ${p.method ?? ''}`.trim()
}
</script>

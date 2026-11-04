<template>
  <section>
    <h1>Step 2 — Resume + Recipe + Brew Assist</h1>
    <pre class="text-xs bg-gray-100 p-2">{{ s.inputs }}</pre>
    <div class="flex gap-2 mt-2">
      <button @click="gen" :disabled="generating" class="bg-black text-white px-4 py-2 disabled:opacity-50">{{ generating ? 'Generating…' : 'Generate recipe' }}</button>
      <button v-if="s.recipe && !fresh && !generating" @click="clearRecipe" class="px-4 py-2 border">Clear stale recipe</button>
      <RouterLink to="/s3" class="px-4 py-2 border">→ Feedback</RouterLink>
    </div>
    <p v-if="genError" role="alert" class="text-sm text-red-700 mt-2">{{ genError }}</p>
    <p v-if="s.recipe && !fresh && !genError" class="text-sm text-amber-700 mt-2">Stale recipe from previous session — press Generate or Clear.</p>
    <pre v-if="s.recipe" class="text-xs bg-green-50 p-2 mt-2">{{ s.recipe }}</pre>
    <KeySettings />
    <div v-if="pours.length" class="mt-4 border p-3">
      <h2 class="font-bold">Brew timer — {{ state }} {{ fmt(elapsed) }} / {{ fmt(total) }}</h2>
      <ol class="text-sm mt-2 space-y-1">
        <li v-for="p in pours" :key="p.step" :class="{ 'font-bold': next?.step === p.step }">
          {{ fmt(p.t_ms) }} — step {{ p.step }}: {{ p.grams }}g {{ p.method }}
        </li>
      </ol>
      <div class="flex gap-2 mt-3">
        <button @click="start" class="bg-black text-white px-4 py-2">Start</button>
        <button @click="pause" class="px-4 py-2 border">Pause</button>
        <button @click="reset" class="px-4 py-2 border">Reset</button>
        <button @click="beep" class="px-4 py-2 border" aria-label="Test beep">🔔</button>
      </div>
      <p v-if="next" class="text-sm mt-2">Next: step {{ next.step }} at {{ fmt(next.t_ms) }}</p>
    </div>
  </section>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import { useBrewStore } from '../stores/brew'
import { useBrewTimer } from '../composables/useBrewTimer'
import KeySettings from '../components/KeySettings.vue'
const s = useBrewStore()
const genError = ref('')
// Fresh = recipe generated in this visit. Restored LS recipe is stale until re-generated.
const fresh = ref(false)
const generating = ref(false)
function clearRecipe() { s.clearRecipe(); fresh.value = false; genError.value = '' }
async function gen() {
  genError.value = ''
  generating.value = true
  fresh.value = false
  let d: any
  try {
    const keys = JSON.parse(localStorage.getItem('brewassist-keys') ?? '[]')
    d = keys.find((k: any) => k.is_default)
  } catch {
    genError.value = 'Saved keys unreadable — re-save in Key Settings.'
    generating.value = false
    return
  }
  // Explicit 90s timeout (server LLM aborts at 60s). Without this the browser/proxy
  // abort surfaces as cryptic "aborted due to timeout" with stale recipe still shown.
  const ctrl = new AbortController()
  const t = setTimeout(() => ctrl.abort(new Error('recipe timeout after 90s — LLM slow, engine fallback unavailable client-side')), 90000)
  try {
    const r = await fetch('/api/recipe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...s.inputs, llm_key: d ? { ...d } : undefined }),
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
    generating.value = false
  }
}
const pours = computed(() => s.recipe?.recipe?.pours ?? [])
const total = computed(() => s.recipe?.recipe?.total_ms ?? 0)
const { elapsed, state, nextPour: next, start, pause, reset, beep } = useBrewTimer(pours, total)
function fmt(ms: number) {
  const m = String(Math.floor(ms / 60000)).padStart(2, '0')
  const sec = String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')
  return `${m}:${sec}`
}
</script>

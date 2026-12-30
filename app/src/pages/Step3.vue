<template>
  <section class="max-w-2xl mx-auto space-y-4">
    <div>
      <h1 class="text-2xl font-bold tracking-tight">How was the cup?</h1>
      <p class="text-sm text-stone-600 mt-1">Rate 0–100. The strongest miss decides the one-variable tune.</p>
    </div>
    <div v-if="summary" class="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm text-sm text-stone-600">
      {{ summary }}
    </div>
    <form @submit.prevent="save" class="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm space-y-4">
      <div v-for="field in FIELDS" :key="field.key">
        <div class="flex items-baseline justify-between mb-1">
          <label :for="'fb-' + field.key" class="text-sm font-medium">{{ field.label }}</label>
          <output class="font-mono text-sm tabular-nums font-bold" :for="'fb-' + field.key">{{ f[field.key] }}</output>
        </div>
        <input
          :id="'fb-' + field.key"
          v-model.number="f[field.key]"
          type="range"
          :min="0"
          :max="100"
          :aria-label="`${field.label} 0 to 100`"
          class="w-full accent-stone-900"
        />
        <div class="flex justify-between text-[11px] text-stone-400">
          <span>0 · {{ field.low }}</span><span>{{ field.high }} · 100</span>
        </div>
      </div>
      <button :disabled="saving" class="bg-stone-900 text-white px-4 py-3 rounded-xl w-full font-semibold disabled:opacity-50 shadow active:scale-[0.99] transition">
        {{ saving ? 'Saving…' : 'Save + get tune' }}
      </button>
    </form>
    <p v-if="saveError" role="alert" class="text-sm text-red-700 bg-red-50 border border-red-200 rounded-xl p-3">{{ saveError }}</p>
    <p v-if="saved" class="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl p-3">{{ savedMsg }}</p>
    <div v-if="adjust" class="bg-white border border-stone-200 rounded-2xl p-4 shadow-sm">
      <h2 class="font-bold text-lg">Tune: {{ TUNE_LABEL[adjust.tune] ?? adjust.tune }}</h2>
      <p class="text-sm text-stone-600 mt-1">{{ adjust.next_tune_hint }}</p>
      <div v-if="adjust.delta && Object.keys(adjust.delta).length" class="mt-2 flex flex-wrap gap-1.5">
        <span v-for="(v, k) in adjust.delta" :key="k" class="text-xs font-mono bg-stone-100 border border-stone-200 rounded-full px-2.5 py-1">
          {{ k }} {{ Number(v) > 0 ? '+' : '' }}{{ v }}
        </span>
      </div>
      <button v-if="adjust.tune !== 'met'" @click="apply" class="bg-stone-900 text-white px-4 py-2.5 rounded-xl mt-3 font-semibold active:scale-[0.99] transition">
        Apply & regenerate
      </button>
      <p v-else class="text-sm text-emerald-700 mt-2">In range — no change needed. Brew it again ☕</p>
    </div>
    <RouterLink to="/s1" class="block text-center text-sm text-stone-500 underline">← Start a new brew</RouterLink>
  </section>
</template>
<script setup lang="ts">import { computed, reactive, ref } from 'vue'; import { useRouter } from 'vue-router'; import { useBrewStore } from '../stores/brew'; const s = useBrewStore(); const r = useRouter(); const f = reactive({sweet:70,acid:70,body:70}); const saved = ref(false); const savedMsg = ref(''); const saveError = ref(''); const saving = ref(false); const adjust = ref<any>(null);
const FIELDS = [
  { key: 'sweet', label: 'Sweet', low: 'flat', high: 'syrupy' },
  { key: 'acid', label: 'Acid', low: 'dull', high: 'sharp' },
  { key: 'body', label: 'Body', low: 'thin', high: 'heavy' },
] as const
const TUNE_LABEL: Record<string,string> = { under: 'Under-extracted 📉', over: 'Over-extracted 📈', weak: 'Weak / thin 💧', met: 'Dialed in ✅' }
const summary = computed(() => {
  const i = s.inputs ?? {}
  const rc = s.recipe?.recipe ?? null
  if (!rc) return i.origin ? `Brewing ${i.origin} · ${i.brew_mode ?? ''} · ${i.target ?? ''}` : ''
  return `${i.origin ?? ''} · ${rc.brew_mode ?? ''} · ${rc.dose_g}g → ${rc.volume_ml}ml @ ${rc.temp_c === 0 ? 'cold' : rc.temp_c + '°C'} · ${rc.total_time ?? ''}`.replace(/^ · /, '')
})
const SESSION_KEY = 'brewassist-session'
let memorySessionId: string | null = null
function newSessionId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    const bytes = new Uint8Array(16)
    crypto.getRandomValues(bytes)
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  }
  throw new Error('Secure random number generation is unavailable')
}
function getSessionId(): string {
  if (memorySessionId) return memorySessionId
  try {
    const existing = localStorage.getItem(SESSION_KEY)
    if (existing && /^[A-Za-z0-9_-]{16,128}$/.test(existing)) {
      memorySessionId = existing
      return existing
    }
  } catch { /* fall through to ephemeral CSPRNG id */ }
  const id = newSessionId()
  memorySessionId = id
  try { localStorage.setItem(SESSION_KEY, id) } catch { /* memory-only session */ }
  return id
}
async function save(){ saveError.value=''; saving.value = true; const fb = {...f, saved_at: new Date().toISOString()}; s.setFeedback(fb); try { const res = await fetch('/api/brews', { method:'POST', headers:{'Content-Type':'application/json', 'X-Brew-Session': getSessionId()}, body: JSON.stringify({ inputs: s.inputs, recipe: s.recipe, feedback: fb }) }); const data = await res.json(); if (!res.ok) { saveError.value = Array.isArray(data?.error) ? data.error.join('; ') : `Save failed (${res.status})`; return } adjust.value = data.adjust; saved.value = true; savedMsg.value = `Saved to server (brew #${data.id}) — survives refresh.` } catch { saved.value = true; savedMsg.value = 'Saved locally — survives refresh.' } finally { saving.value = false } }
// BUGFIX: previously only delta.dose_g was applied, so under/over tunes (grind_um/temp_c) silently did nothing.
function apply() {
  if (!adjust.value || adjust.value.tune === 'met') return
  const d = adjust.value.delta ?? {}
  const next: any = { ...s.inputs }
  let hint = ''
  if (Number.isFinite(Number(d.dose_g))) {
    next.dose_g = Math.min(60, Math.max(1, Number(next.dose_g ?? 15) + Number(d.dose_g)))
  }
  if (Number.isFinite(Number(d.grind_um))) {
    next.tune_grind_steps = Number(next.tune_grind_steps ?? 0) + Number(d.grind_um)
    hint += `Grind ${Number(d.grind_um) > 0 ? '1 step coarser' : '1 step finer'}. `
  }
  if (Number.isFinite(Number(d.temp_c))) {
    next.tune_temp_c = Number(next.tune_temp_c ?? 0) + Number(d.temp_c)
    hint += `Temp ${d.temp_c}°C. `
  }
  hint += adjust.value.next_tune_hint ?? ''
  s.setInputs(next)
  s.setTuneHint(hint.trim())
  r.push('/s2')
}
</script>

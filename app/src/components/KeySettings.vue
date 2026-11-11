<template>
  <details class="bg-white border border-stone-200 rounded-2xl shadow-sm">
    <summary class="p-4 cursor-pointer font-bold list-none flex items-center justify-between">
      <span>🔑 BYOK key — OpenAI compatible</span>
      <span class="text-xs font-medium px-2 py-1 rounded-full" :class="hasDefault ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800'">
        {{ hasDefault ? 'key set ✓' : 'no key yet' }}
      </span>
    </summary>
    <div class="px-4 pb-4">
      <p class="text-sm text-stone-500">Max 3 keys. Default brews. Recipes need a default key — ping validates before save.</p>
      <form @submit.prevent="add" class="mt-2 space-y-2">
        <div>
          <label for="k-label" class="text-sm font-medium block mb-1">Label</label>
          <input id="k-label" v-model="f.label" class="border border-stone-300 p-2.5 w-full rounded-lg" placeholder="e.g. openrouter" />
        </div>
        <div>
          <label for="k-url" class="text-sm font-medium block mb-1">Base URL</label>
          <input id="k-url" v-model="f.base_url" class="border border-stone-300 p-2.5 w-full rounded-lg" placeholder="https://openrouter.ai/api/v1" inputmode="url" />
        </div>
        <div>
          <label for="k-key" class="text-sm font-medium block mb-1">API key</label>
          <input id="k-key" v-model="f.api_key" type="password" class="border border-stone-300 p-2.5 w-full rounded-lg" autocomplete="off" />
        </div>
        <div>
          <label for="k-model" class="text-sm font-medium block mb-1">Model</label>
          <input id="k-model" v-model="f.model" class="border border-stone-300 p-2.5 w-full rounded-lg" placeholder="e.g. anthropic/claude-3.5" />
        </div>
        <div class="flex gap-2 pt-1">
          <button :disabled="busy" class="flex-1 bg-stone-900 text-white px-4 py-2.5 rounded-xl font-semibold disabled:opacity-50">Ping + save</button>
          <button type="button" @click="test" :disabled="busy" class="px-4 py-2.5 border border-stone-300 rounded-xl bg-white font-medium disabled:opacity-50">Test default</button>
        </div>
      </form>
      <p v-if="msg" role="status" class="text-sm mt-2 rounded-lg p-2" :class="msgOk ? 'bg-emerald-50 text-emerald-800' : 'bg-stone-100 text-stone-700'">{{ msg }}</p>
      <ul class="text-sm mt-2 space-y-1.5">
        <li v-for="k in keys" :key="k.label" class="flex items-center gap-2 bg-stone-50 border border-stone-200 rounded-xl px-3 py-2">
          <span class="flex-1 truncate"><strong>{{ k.label }}</strong> <span class="text-stone-500">· {{ k.model }}</span></span>
          <span v-if="k.is_default" class="text-xs font-semibold text-emerald-700">default</span>
          <button v-else @click="setDefault(k.label)" class="underline text-xs">default</button>
          <button @click="remove(k.label)" class="underline text-xs text-red-700">delete</button>
        </li>
      </ul>
    </div>
  </details>
</template>
<script setup lang="ts">
import { computed, reactive, ref } from 'vue'

type Key = { label: string; base_url: string; api_key: string; model: string; is_default: boolean }
// BUGFIX: JSON.parse on corrupted localStorage threw at setup and crashed the whole page.
function readKeys(): Key[] {
  try {
    const v = JSON.parse(localStorage.getItem('brewassist-keys') ?? '[]')
    return Array.isArray(v) ? v : []
  } catch { return [] }
}
const keys = ref<Key[]>(readKeys())
const f = reactive({ label: '', base_url: '', api_key: '', model: '' })
const msg = ref('')
const msgOk = ref(false)
const busy = ref(false)
const hasDefault = computed(() => keys.value.some((k) => k.is_default))

function say(text: string, ok: boolean) { msg.value = text; msgOk.value = ok }

function persist() {
  localStorage.setItem('brewassist-keys', JSON.stringify(keys.value))
}

async function ping(k: Key): Promise<boolean> {
  const r = await fetch('/api/keys/ping', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ base_url: k.base_url, api_key: k.api_key, model: k.model }),
  })
  return r.ok
}

async function add() {
  if (!f.label.trim() || !f.base_url.trim() || !f.api_key || !f.model.trim()) {
    say('Fill label, base URL, key, and model first.', false)
    return
  }
  if (keys.value.length >= 3) {
    say('Max 3 keys enforced', false)
    return
  }
  if (keys.value.some((k) => k.label === f.label.trim())) {
    say('Label already used — pick another.', false)
    return
  }
  const k: Key = { ...f, label: f.label.trim(), is_default: keys.value.length === 0 }
  busy.value = true
  say('Pinging…', false)
  try {
    if (!(await ping(k))) {
      say('Invalid: ping failed, not saved', false)
      return
    }
  } catch {
    say('Ping failed: server unreachable.', false)
    return
  } finally {
    busy.value = false
  }
  keys.value.push(k)
  persist()
  say(`Saved ${k.label}${k.is_default ? ' (default)' : ''}`, true)
}

async function test() {
  const d = keys.value.find((k) => k.is_default)
  if (!d) {
    say('No default key', false)
    return
  }
  busy.value = true
  try {
    const ok = await ping(d)
    say(ok ? 'Default OK' : 'Default ping failed', ok)
  } catch {
    say('Test failed: server unreachable.', false)
  } finally {
    busy.value = false
  }
}

function setDefault(label: string) {
  keys.value.forEach((k) => (k.is_default = k.label === label))
  persist()
}

function remove(label: string) {
  const k = keys.value.find((x) => x.label === label)
  if (k?.is_default && keys.value.length > 1) {
    say('Set new default first', false)
    return
  }
  keys.value = keys.value.filter((x) => x.label !== label)
  persist()
}

function getDefaultKey(): Key | null {
  return keys.value.find((k) => k.is_default) ?? null
}
void getDefaultKey
</script>

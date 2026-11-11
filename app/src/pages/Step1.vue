<template>
  <section class="max-w-2xl mx-auto space-y-4">
    <div>
      <h1 class="text-2xl font-bold tracking-tight">What are you brewing?</h1>
      <p class="text-sm text-stone-500 mt-1">Beans + hardware + goal → recipe matched to this coffee and this setup.</p>
    </div>
    <form @submit.prevent="next" class="space-y-4">
      <fieldset class="bg-white border border-stone-200 rounded-2xl p-4 space-y-3 shadow-sm">
        <legend class="font-bold px-3 py-0.5 bg-stone-900 text-white text-sm rounded-full">🫘 Beans</legend>
        <div class="grid grid-cols-2 gap-3">
          <div class="col-span-2 sm:col-span-1">
            <label for="f-roastery" class="text-sm font-medium block mb-1">Roastery</label>
            <input id="f-roastery" v-model="f.roastery" placeholder="Roastery" class="border border-stone-300 p-2.5 w-full rounded-lg bg-white" />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label for="f-origin" class="text-sm font-medium block mb-1">Origin</label>
            <input id="f-origin" v-model="f.origin" placeholder="e.g. Gunung Tujuh Kerinci" class="border border-stone-300 p-2.5 w-full rounded-lg bg-white" />
          </div>
          <div>
            <label for="f-origin-mode" class="text-sm font-medium block mb-1">Origin mode</label>
            <UiSelect id="f-origin-mode" label="Origin mode" v-model="f.origin_mode" :options="['single','mix']" />
          </div>
          <div>
            <label for="f-variety" class="text-sm font-medium block mb-1">Variety</label>
            <input id="f-variety" v-model="f.variety" placeholder="e.g. Sigararuntang" class="border border-stone-300 p-2.5 w-full rounded-lg bg-white" />
          </div>
          <div>
            <label for="f-alt" class="text-sm font-medium block mb-1">Altitude (masl)</label>
            <UiNumber id="f-alt" label="Altitude masl" v-model="f.altitude_masl" :min="0" :max="3000" />
          </div>
          <div>
            <label for="f-process" class="text-sm font-medium block mb-1">Process</label>
            <UiSelect id="f-process" label="Process" v-model="f.process" :options="PROCESSES" />
          </div>
          <div>
            <label for="f-roast" class="text-sm font-medium block mb-1">Roast level</label>
            <UiSelect id="f-roast" label="Roast level" v-model="f.roast_level" :options="['light','light-to-medium','medium','medium-to-dark','dark']" />
          </div>
          <div>
            <label for="f-roast-date" class="text-sm font-medium block mb-1">Roast date</label>
            <input id="f-roast-date" v-model="f.roast_date" type="date" class="border border-stone-300 p-2.5 w-full rounded-lg bg-white" />
            <p class="text-xs text-stone-500 mt-1">Empty = treated as peak (14 days).</p>
          </div>
        </div>
      </fieldset>
      <fieldset class="bg-white border border-stone-200 rounded-2xl p-4 space-y-3 shadow-sm">
        <legend class="font-bold px-3 py-0.5 bg-stone-900 text-white text-sm rounded-full">⚙️ Hardware</legend>
        <div class="grid grid-cols-2 gap-3">
          <div class="col-span-2 sm:col-span-1">
            <label for="f-dripper" class="text-sm font-medium block mb-1">Dripper</label>
            <UiSelect id="f-dripper" label="Dripper" v-model="f.dripper" :options="DRIPPERS" />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label for="f-filter" class="text-sm font-medium block mb-1">Filter</label>
            <UiSelect id="f-filter" label="Filter" v-model="f.filter" :options="FILTERS" />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label for="f-grinder" class="text-sm font-medium block mb-1">Grinder</label>
            <UiSelect id="f-grinder" label="Grinder" v-model="f.grinder" :options="GRINDERS" />
          </div>
          <div class="col-span-2 sm:col-span-1">
            <label for="f-water" class="text-sm font-medium block mb-1">Water</label>
            <UiSelect id="f-water" label="Water" v-model="f.water_brand" :options="WATERS" />
          </div>
        </div>
      </fieldset>
      <fieldset class="bg-white border border-stone-200 rounded-2xl p-4 space-y-3 shadow-sm">
        <legend class="font-bold px-3 py-0.5 bg-stone-900 text-white text-sm rounded-full">🎯 Goal</legend>
        <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Brew mode">
          <button
            v-for="m in BREW_MODES"
            :key="m.value"
            type="button"
            role="radio"
            :aria-checked="f.brew_mode === m.value"
            @click="f.brew_mode = m.value"
            :class="[
              'rounded-xl border px-2 py-2.5 text-sm font-medium transition',
              f.brew_mode === m.value
                ? 'border-stone-900 bg-stone-900 text-white shadow'
                : 'border-stone-300 bg-white text-stone-700 active:bg-stone-100',
            ]"
          >
            <span aria-hidden="true">{{ m.icon }}</span> {{ m.label }}
          </button>
        </div>
        <p class="text-xs text-stone-500">{{ modeHint }}</p>
        <div class="grid grid-cols-2 gap-3">
          <div>
            <label for="f-target" class="text-sm font-medium block mb-1">Taste target</label>
            <UiSelect id="f-target" label="Target" v-model="f.target" :options="['acid','sweet','balance','body','complex','clean']" />
          </div>
          <div>
            <label for="f-dose" class="text-sm font-medium block mb-1">Dose (g)</label>
            <UiNumber id="f-dose" label="Dose g" v-model="f.dose_g" :min="1" :max="60" />
          </div>
        </div>
      </fieldset>
      <button class="bg-stone-900 text-white px-4 py-3 rounded-xl w-full text-base font-semibold shadow active:scale-[0.99] transition">
        Next → Brew recipe
      </button>
    </form>
  </section>
</template>
<script setup lang="ts">import { computed, reactive } from 'vue'; import { useRouter } from 'vue-router'; import { useBrewStore } from '../stores/brew'
import { GRINDERS, WATERS, FILTERS, DRIPPERS, PROCESSES } from '../lib/hardware'
import UiSelect from '../components/UiSelect.vue'
import UiNumber from '../components/UiNumber.vue'
const s = useBrewStore(); const r = useRouter()
// BUGFIX: default filter must exist in FILTERS mirror ('Cafec T-90' alone is not an option — select rendered empty).
const f = reactive({ roastery:'', origin:'', origin_mode:'single', variety:'', altitude_masl:1400, process:'washed', roast_level:'medium', roast_date:'', dripper:'Hario V60', filter:'Cafec T-90 Medium-Dark', grinder:'1Zpresso J-Ultra', water_brand:'Aqua', brew_mode:'hot', target:'balance', dose_g:15 })
const BREW_MODES = [
  { value:'hot', label:'Hot', icon:'🔥' },
  { value:'ice-flash', label:'Ice flash', icon:'🧊' },
  { value:'aeropress-ice', label:'AP ice', icon:'💧' },
  { value:'french-press', label:'Press', icon:'🫖' },
  { value:'cold-brew', label:'Cold brew', icon:'❄️' },
  { value:'cold-drip', label:'Cold drip', icon:'💦' },
  { value:'moka', label:'Moka', icon:'☕' },
  { value:'tubruk', label:'Tubruk', icon:'🍵' },
]
const MODE_HINTS: Record<string,string> = {
  'hot': 'Classic pour-over. 3–5 pulses, ~2–3 min.',
  'ice-flash': '40% ice / 60% hot. Finer grind, +1°C.',
  'aeropress-ice': '90s press over 40% ice, 2 paper filters.',
  'french-press': 'Coarse, 4 min steep. Break crust, no paper.',
  'cold-brew': 'Coarse 1:10, 12–16h fridge. No bloom, no temp.',
  'cold-drip': 'Medium-coarse 1:10, 3–4h tower drip.',
  'moka': 'Fine, low heat ~5 min. Body/balance only.',
  'tubruk': 'Boil pour, settle, no filter.',
}
const modeHint = computed(() => MODE_HINTS[f.brew_mode] ?? '')
function next(){ s.setInputs({...f}); r.push('/s2') }</script>

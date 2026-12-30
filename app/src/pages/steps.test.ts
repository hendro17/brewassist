// @vitest-environment happy-dom
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { createApp, h } from 'vue'
import { createPinia, setActivePinia } from 'pinia'
import { createRouter, createMemoryHistory } from 'vue-router'

const ls = (() => {
  const s: Record<string, string> = {}
  return {
    getItem: (k: string) => s[k] ?? null,
    setItem: (k: string, v: string) => { s[k] = v },
    removeItem: (k: string) => { delete s[k] },
    clear: () => { for (const k of Object.keys(s)) delete s[k] },
  }
})()
vi.stubGlobal('localStorage', ls)

function mount(comp: any) {
  const el = document.createElement('div')
  document.body.appendChild(el)
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { render: () => h('div') } },
      { path: '/s1', component: { render: () => h('div') } },
      { path: '/s2', component: { render: () => h('div') } },
      { path: '/s3', component: { render: () => h('div') } },
    ],
  })
  const app = createApp(comp)
  app.use(createPinia())
  app.use(router)
  app.mount(el)
  return { el, router, cleanup: () => { app.unmount(); el.remove() } }
}

describe('Step1 selects', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('default filter exists in FILTERS mirror (no empty select)', async () => {
    const { GRINDERS, WATERS, FILTERS, DRIPPERS } = await import('../lib/hardware')
    expect(GRINDERS).toContain('1Zpresso J-Ultra')
    expect(DRIPPERS).toContain('Hario V60')
    expect(WATERS).toContain('Aqua')
    expect(FILTERS).toContain('Cafec T-90 Medium-Dark')
    expect(FILTERS).toHaveLength(9)
  })

  it('submits inputs and routes to /s2', async () => {
    const { default: Step1 } = await import('../pages/Step1.vue')
    const { el, router, cleanup } = mount(Step1)
    await router.push('/s1')
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await router.isReady()
    await new Promise((r) => setTimeout(r, 0))
    expect(router.currentRoute.value.path).toBe('/s2')
    cleanup()
  })
})

describe('Step2 gen errors', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
    // Step2 gen() needs a default LLM key (route 401s without one).
    localStorage.setItem('brewassist-keys', JSON.stringify([{ label: 'test', base_url: 'https://x.ai', api_key: 'k', model: 'm', is_default: true }]))
  })

  function clickGenerate(el: Element) {
    // KeySettings renders first — target the Generate button by label, not index.
    const btn = [...el.querySelectorAll('button')].find((b) => b.textContent.includes('Generate recipe'))
    btn!.click()
  }

  it('warns when no default key is set', async () => {
    localStorage.removeItem('brewassist-keys')
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    expect(el.textContent).toContain('No default LLM key')
    cleanup()
  })

  it('shows error on 422 recipe failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 422,
        json: async () => ({ error: ['stale >60d: reject'] }),
      })),
    )
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    expect(el.textContent).toContain('stale >60d: reject')
    cleanup()
  })

  it('shows error on network failure', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        throw new Error('down')
      }),
    )
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    expect(el.textContent).toContain('Network error')
    cleanup()
  })

  it('renders timer on successful recipe', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          recipe: {
            status: 'llm',
            dose_g: 15,
            volume_ml: 240,
            temp_c: 92,
            total_ms: 75000,
            total_time: '01:15',
            bloom_g: 30,
            bloom_s: 45,
            pours: [{ step: 0, t_ms: 0, grams: 30, method: 'bloom center', agitation: 'swirl once' }],
          },
        }),
      })),
    )
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    expect(el.textContent).toContain('Brew timer')
    cleanup()
  })

  it('marks bloom row as next before start, not step 1', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          recipe: {
            status: 'llm',
            dose_g: 15,
            volume_ml: 240,
            temp_c: 92,
            total_ms: 120000,
            total_time: '02:00',
            bloom_g: 30,
            bloom_s: 45,
            pours: [
              { step: 0, t_ms: 0, grams: 30, method: 'bloom center', agitation: 'swirl once' },
              { step: 1, t_ms: 75000, grams: 70, method: 'spiral slow', agitation: 'medium' },
            ],
          },
        }),
      })),
    )
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    const current = el.querySelector('[aria-current="step"]')
    expect(current?.textContent).toContain('bloom')
    expect(current?.textContent).toContain('on going')
    const rows = [...el.querySelectorAll('ol li')]
    expect(rows.filter((li) => li.getAttribute('aria-current') === 'step')).toHaveLength(1)
    cleanup()
  })

  it('flags restored recipe as stale until regenerate', async () => {
    localStorage.setItem('brewassist-state', JSON.stringify({ inputs: {}, recipe: { recipe: { pours: [] } }, feedback: null }))
    const { useBrewStore } = await import('../stores/brew')
    useBrewStore().loadSaved()
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    expect(el.textContent).toContain('Stale recipe')
    cleanup()
  })

  it('clears stale recipe', async () => {
    localStorage.setItem('brewassist-state', JSON.stringify({ inputs: {}, recipe: { recipe: { pours: [] } }, feedback: null }))
    const { useBrewStore } = await import('../stores/brew')
    useBrewStore().loadSaved()
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    const clear = [...el.querySelectorAll('button')].find((b) => b.textContent.includes('Clear it'))
    clear!.click()
    await new Promise((r) => setTimeout(r, 0))
    expect(el.textContent).not.toContain('Stale recipe')
    cleanup()
  })

  it('shows abort message on timeout', async () => {
    const err = new Error('recipe timeout after 90s')
    err.name = 'AbortError'
    vi.stubGlobal('fetch', vi.fn(async () => { throw err }))
    const { default: Step2 } = await import('../pages/Step2.vue')
    const { el, cleanup } = mount(Step2)
    clickGenerate(el)
    await new Promise((r) => setTimeout(r, 50))
    expect(el.textContent).toContain('recipe timeout')
    cleanup()
  })
})

describe('Step3 save badge', () => {
  beforeEach(() => {
    localStorage.clear()
    setActivePinia(createPinia())
  })

  it('shows saved confirmation after save', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ id: 1, adjust: { tune: 'met', delta: {}, next_tune_hint: 'In range' } }) })),
    )
    const { default: Step3 } = await import('../pages/Step3.vue')
    const { el, cleanup } = mount(Step3)
    expect(el.textContent).not.toContain('survives refresh')
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise((r) => setTimeout(r, 0))
    expect(el.textContent).toContain('survives refresh')
    cleanup()
  })

  it('handles server save error, offline fallback, summary rendering, and tune apply', async () => {
    const { default: Step3 } = await import('../pages/Step3.vue')
    const { useBrewStore } = await import('../stores/brew')
    const { el, cleanup } = mount(Step3)
    const store = useBrewStore()
    store.setInputs({ origin: 'Gayo', brew_mode: 'hot', target: 'acid', dose_g: 15 })
    store.setRecipe({ recipe: { brew_mode: 'hot', dose_g: 15, volume_ml: 240, temp_c: 93, total_time: '02:30', pours: [] } })
    await new Promise((r) => setTimeout(r, 0))
    expect(el.textContent).toContain('Gayo')

    // server 422 error
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 422, json: async () => ({ error: ['bad feedback'] }) })))
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise((r) => setTimeout(r, 20))
    expect(el.textContent).toContain('bad feedback')

    // offline catch fallback + localStorage throwing falls back to ephemeral CSPRNG session id (not static)
    const origSet = localStorage.setItem
    localStorage.setItem = () => { throw new Error('quota') }
    const fetchMock = vi.fn(async () => { throw new Error('offline') })
    vi.stubGlobal('fetch', fetchMock)
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise((r) => setTimeout(r, 20))
    localStorage.setItem = origSet
    expect(el.textContent).toContain('Saved locally')
    const sentSession = (fetchMock.mock.calls as any[])[0]?.[1]?.headers?.['X-Brew-Session']
    expect(sentSession).toBeTruthy()
    expect(sentSession).not.toBe('local-fallback-session-id')

    // under-extracted tune + apply button updates tune_grind_steps / tune_temp_c / dose_g
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        status: 200,
        json: async () => ({
          id: 2,
          adjust: { tune: 'under', delta: { grind_um: -1, temp_c: 1, dose_g: 1 }, next_tune_hint: 'Finer grind.' },
        }),
      })),
    )
    el.querySelector('form')!.dispatchEvent(new Event('submit', { cancelable: true }))
    await new Promise((r) => setTimeout(r, 20))
    const applyBtn = [...el.querySelectorAll('button')].find((b) => b.textContent?.includes('Apply'))!
    applyBtn.click()
    await new Promise((r) => setTimeout(r, 20))
    expect(store.inputs.tune_grind_steps).toBe(-1)
    expect(store.inputs.tune_temp_c).toBe(1)
    expect(store.inputs.dose_g).toBe(16)
    expect(store.tune_hint).toContain('1 step finer')
    // second apply accumulates deltas instead of overwriting, and loadSaved preserves tune_hint
    applyBtn.click()
    await new Promise((r) => setTimeout(r, 10))
    expect(store.inputs.tune_grind_steps).toBe(-2)
    expect(store.inputs.tune_temp_c).toBe(2)
    store.loadSaved()
    expect(store.tune_hint).toContain('1 step finer')
    cleanup()
  })

  it('renders App shell navigation links and Step1 brew mode toggle', async () => {
    const { default: App } = await import('../App.vue')
    const { el, cleanup } = mount(App)
    expect(el.textContent).toContain('BrewAssist')
    expect(el.textContent).toContain('1 · Inputs')
    cleanup()

    const { default: Step1 } = await import('../pages/Step1.vue')
    const s1 = mount(Step1)
    const iceRadio = s1.el.querySelector('input[type="radio"][value="ice-flash"]') as HTMLInputElement
    iceRadio.checked = true
    iceRadio.dispatchEvent(new Event('change'))
    await new Promise((r) => setTimeout(r, 0))
    expect(s1.el.textContent).toContain('flash-chill')
    // exercise text input bindings on Step1
    for (const id of ['#f-roastery', '#f-origin', '#f-variety', '#f-date']) {
      const inp = s1.el.querySelector(id) as HTMLInputElement | null
      if (inp) { inp.value = id === '#f-date' ? '2026-12-20' : 'Gayo'; inp.dispatchEvent(new Event('input')) }
    }
    s1.cleanup()

    // exercise Step2 timer controls (Start/Pause/Reset/Beep) + corrupted localStorage keys
    localStorage.setItem('brewassist-keys', '{corrupted')
    const { default: Step2 } = await import('../pages/Step2.vue')
    const s2 = mount(Step2)
    const genBtn = [...s2.el.querySelectorAll('button')].find((b) => b.textContent?.includes('Generate'))!
    genBtn.click()
    await new Promise((r) => setTimeout(r, 10))
    expect(s2.el.textContent).toContain('Saved keys unreadable')
    const { useBrewStore } = await import('../stores/brew')
    useBrewStore().setRecipe({
      recipe: {
        dose_g: 15, volume_ml: 225, temp_c: 92, total_time: '02:15', total_ms: 135000,
        ice_g: 90, hot_ml: 135, bloom_g: 30, bloom_s: 35, brew_mode: 'ice-flash',
        pours: [
          { step: 0, t_ms: 0, grams: 90, method: 'ice in server', agitation: 'none', note: 'ice' },
          { step: 0, t_ms: 0, grams: 30, method: 'bloom center', agitation: 'swirl once', note: 'bloom' },
          { step: 1, t_ms: 35000, grams: 105, method: 'spiral slow', agitation: 'medium', note: 'pour 1' },
        ],
      },
    })
    await new Promise((r) => setTimeout(r, 0))
    expect(s2.el.textContent).toContain('90g ice')
    for (const label of ['Start', 'Pause', 'Reset']) {
      const btn = [...s2.el.querySelectorAll('button')].find((b) => b.textContent?.includes(label))
      btn?.click()
    }
    const beepBtn = s2.el.querySelector('button[aria-label="Test beep"]') as HTMLButtonElement | null
    beepBtn?.click()
    s2.cleanup()
  })
})

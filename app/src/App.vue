<template>
  <div class="min-h-screen">
    <header class="sticky top-0 z-10 bg-[#f5f4f0]/95 backdrop-blur border-b border-stone-200">
      <div class="max-w-2xl mx-auto px-4 py-3 flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
        <div class="flex items-center gap-2">
          <span aria-hidden="true" class="text-xl">☕</span>
          <span class="font-bold tracking-tight">BrewAssist</span>
        </div>
        <nav class="flex gap-1 text-sm w-full sm:w-auto justify-between sm:justify-end" aria-label="Brew steps">
          <RouterLink to="/s1" class="step-link" aria-current-value="step">1 · Inputs</RouterLink>
          <RouterLink to="/s2" class="step-link" aria-current-value="step">2 · Brew</RouterLink>
          <RouterLink to="/s3" class="step-link" aria-current-value="step">3 · Taste</RouterLink>
        </nav>
      </div>
    </header>
    <main class="max-w-2xl mx-auto p-4 pb-16">
      <RouterView />
    </main>
  </div>
</template>

<template>
  <SelectRoot :model-value="modelValue" @update:model-value="$emit('update:modelValue', $event)">
    <SelectTrigger :id="id" :aria-label="label" class="border border-stone-300 p-2.5 w-full flex justify-between items-center bg-white rounded-lg min-h-[44px] text-left">
      <SelectValue :placeholder="placeholder" />
      <span aria-hidden="true" class="text-stone-400">▾</span>
    </SelectTrigger>
    <SelectPortal>
      <SelectContent class="bg-white border border-stone-200 shadow-lg rounded-xl z-50 max-h-60 overflow-auto min-w-[var(--radix-select-trigger-width)]">
        <SelectViewport class="p-1">
          <SelectItem v-for="o in options" :key="o" :value="o" class="px-3 py-2.5 rounded-lg cursor-pointer text-sm data-[highlighted]:bg-stone-100 data-[state=checked]:font-semibold">
            <SelectItemText>{{ o }}</SelectItemText>
          </SelectItem>
        </SelectViewport>
      </SelectContent>
    </SelectPortal>
  </SelectRoot>
</template>
<script setup lang="ts">
import { SelectRoot, SelectTrigger, SelectValue, SelectPortal, SelectContent, SelectViewport, SelectItem, SelectItemText } from 'reka-ui'
defineProps<{ id: string; label: string; modelValue: string; options: readonly string[]; placeholder?: string }>()
defineEmits(['update:modelValue'])
</script>

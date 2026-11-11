<template>
  <NumberFieldRoot :model-value="modelValue" :min="min" :max="max" @update:model-value="$emit('update:modelValue', $event ?? min)" class="w-full">
    <NumberFieldInput :id="id" :aria-label="label" class="border border-stone-300 p-2.5 w-full rounded-lg bg-white min-h-[44px]" inputmode="numeric" />
  </NumberFieldRoot>
</template>
<script setup lang="ts">
import { NumberFieldRoot, NumberFieldInput } from 'reka-ui'
defineProps<{ id: string; label: string; modelValue: number; min?: number; max?: number }>()
defineEmits(['update:modelValue'])
</script>

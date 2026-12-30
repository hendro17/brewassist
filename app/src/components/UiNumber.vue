<template>
  <NumberFieldRoot :model-value="modelValue" :min="min" :max="max" @update:model-value="$emit('update:modelValue', $event ?? min)" class="w-full">
    <div class="field-control">
      <NumberFieldInput
        :id="id"
        :aria-label="label"
        :aria-describedby="description ? `${id}-description` : undefined"
        :class="['field-input', { 'has-unit': !!units }]"
        inputmode="numeric"
      />
      <span v-if="units" class="field-unit" aria-hidden="true">{{ units }}</span>
    </div>
    <p v-if="description" :id="`${id}-description`" class="field-description">{{ description }}</p>
  </NumberFieldRoot>
</template>
<script setup lang="ts">
import { NumberFieldRoot, NumberFieldInput } from 'reka-ui'
defineProps<{ id: string; label: string; modelValue: number; min?: number; max?: number; units?: string; description?: string }>()
defineEmits(['update:modelValue'])
</script>

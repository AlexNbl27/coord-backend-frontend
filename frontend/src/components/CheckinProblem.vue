<template>
  <div class="mt-6 p-4 rounded-xl bg-red-950/80 border border-red-500/50 text-red-200">
    <div role="alert">
      <p class="text-sm font-semibold">{{ problem.title }}</p>
      <p v-if="problem.detail" class="text-sm mt-1">{{ problem.detail }}</p>
    </div>
    <p v-if="retrySeconds > 0" class="text-sm mt-2 tabular-nums">Nouvel essai possible dans {{ retrySeconds }} s.</p>
  </div>
</template>

<script setup lang="ts">
import type { Problem } from '../services/problem';

defineProps<{ problem: Problem; retrySeconds: number }>();
</script>

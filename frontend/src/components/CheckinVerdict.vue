<template>
  <Teleport to="body">
    <div
      class="fixed inset-0 z-[60] overflow-y-auto overscroll-contain"
      :class="theme.backdrop"
      data-testid="checkin-verdict"
      :data-kind="verdict.kind"
    >
      <div class="min-h-full flex flex-col items-center justify-center px-5 py-6 sm:px-8 sm:py-10 text-center">
        <div :role="verdict.kind === 'valid' ? 'status' : 'alert'" class="flex flex-col items-center w-full max-w-xl">
          <VerdictIcon
            :kind="verdict.kind"
            class="shrink-0 w-[min(9rem,30vw,26vh)] h-[min(9rem,30vw,26vh)] sm:w-[min(11rem,26vh)] sm:h-[min(11rem,26vh)]"
            :class="theme.icon"
          />
          <p class="mt-[min(1.5rem,3vh)] font-display text-2xl sm:text-4xl font-bold text-white leading-tight break-words">{{ verdict.title }}</p>
          <p v-if="verdict.detail" class="mt-2 text-sm sm:text-lg leading-snug break-words" :class="theme.detail">{{ verdict.detail }}</p>
          <p v-if="verdict.kind === 'blocked' && retrySeconds > 0" class="mt-3 sm:mt-4 text-4xl sm:text-5xl font-bold tabular-nums text-white">{{ retrySeconds }} s</p>
        </div>
        <div class="mt-4 sm:mt-6 max-w-full"><slot name="extra" /></div>
        <div v-if="verdict.kind !== 'valid' && verdict.kind !== 'blocked'" class="mt-6 sm:mt-8 flex flex-col sm:flex-row gap-3 w-full max-w-md">
          <button
            v-if="verdict.retryable"
            type="button"
            class="flex-1 px-4 py-3 rounded-md bg-white text-cinema-dark font-bold text-sm cursor-pointer"
            @click="emit('retry')"
          >
            Réessayer
          </button>
          <button
            type="button"
            class="flex-1 px-4 py-3 rounded-md border border-white/40 text-white font-semibold text-sm cursor-pointer hover:bg-white/10"
            @click="emit('next')"
          >
            Billet suivant
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted } from 'vue';
import VerdictIcon from './VerdictIcon.vue';
import type { Verdict } from '../services/checkinVerdict';

const props = withDefaults(defineProps<{ verdict: Verdict; retrySeconds?: number; validMs?: number }>(), {
  retrySeconds: 0,
  validMs: 1500,
});
const emit = defineEmits<{ next: []; retry: [] }>();

const THEMES = {
  valid: { backdrop: 'bg-emerald-950', icon: 'text-emerald-400', detail: 'text-emerald-100' },
  invalid: { backdrop: 'bg-red-950', icon: 'text-red-400', detail: 'text-red-100' },
  early: { backdrop: 'bg-amber-950', icon: 'text-amber-400', detail: 'text-amber-100' },
  check: { backdrop: 'bg-orange-950', icon: 'text-orange-400', detail: 'text-orange-100' },
  blocked: { backdrop: 'bg-red-950', icon: 'text-red-400', detail: 'text-red-100' },
};

const theme = computed(() => THEMES[props.verdict.kind]);

let timer: ReturnType<typeof setTimeout> | undefined;

onMounted(() => {
  if (props.verdict.kind === 'valid') timer = setTimeout(() => emit('next'), props.validMs);
});

onUnmounted(() => clearTimeout(timer));
</script>

<template>
  <div class="inline-flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1.5 max-w-full" role="img" :aria-label="label">
    <ul v-if="total <= MAX_DOTS" class="flex flex-wrap justify-center gap-1.5" aria-hidden="true">
      <li
        v-for="index in total"
        :key="index"
        data-testid="entry-dot"
        :data-used="index <= used ? 'true' : 'false'"
        class="shrink-0 flex items-center justify-center rounded-full border-2"
        :class="[sizeClass, index <= used ? 'bg-accent-gold border-accent-gold text-cinema-dark' : 'border-cinema-textMuted/60']"
      >
        <svg v-if="index <= used" viewBox="0 0 12 12" class="w-2/3 h-2/3" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M2.5 6.2l2.3 2.3 4.7-5" />
        </svg>
      </li>
    </ul>
    <svg v-else data-testid="entry-ring" viewBox="0 0 36 36" class="shrink-0" :class="ringClass" aria-hidden="true">
      <circle cx="18" cy="18" r="15.5" fill="none" stroke-width="3.5" class="stroke-cinema-border" />
      <circle
        cx="18"
        cy="18"
        r="15.5"
        fill="none"
        stroke-width="3.5"
        stroke-linecap="round"
        class="stroke-accent-gold"
        :stroke-dasharray="`${(used / total) * CIRCUMFERENCE} ${CIRCUMFERENCE}`"
        transform="rotate(-90 18 18)"
      />
      <text x="18" y="21.5" text-anchor="middle" class="fill-white font-bold" font-size="9">{{ used }}/{{ total }}</text>
    </svg>
    <span v-if="showCaption" class="font-semibold tabular-nums whitespace-nowrap" :class="size === 'lg' ? 'text-base' : 'text-xs'" aria-hidden="true">
      {{ used }} / {{ total }} {{ total > 1 ? 'entrées' : 'entrée' }}
    </span>
  </div>
</template>

<script setup lang="ts">
import { computed } from 'vue';

const MAX_DOTS = 8;
const CIRCUMFERENCE = 2 * Math.PI * 15.5;

const props = withDefaults(defineProps<{ used: number; total: number; size?: 'sm' | 'lg'; showCaption?: boolean }>(), {
  size: 'sm',
  showCaption: true,
});

const label = computed(() => `${props.used} ${props.used > 1 ? 'entrées utilisées' : 'entrée utilisée'} sur ${props.total}`);
const sizeClass = computed(() => (props.size === 'lg' ? 'w-7 h-7' : 'w-4 h-4'));
const ringClass = computed(() => (props.size === 'lg' ? 'w-16 h-16' : 'w-10 h-10'));
</script>

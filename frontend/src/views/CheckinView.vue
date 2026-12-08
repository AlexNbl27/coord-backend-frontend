<template>
  <div class="min-h-screen py-8 px-4 sm:px-6 lg:px-8">
    <div class="max-w-xl mx-auto">
      <h1 class="font-display text-3xl font-bold text-white tracking-tight">Retrouver une réservation</h1>
      <p class="text-cinema-textMuted text-sm mt-1 mb-6">Contrôle d'entrée{{ cinema ? ` · ${cinema.name}` : '' }}</p>

      <form class="bg-cinema-card/60 border border-cinema-border/50 rounded-2xl p-6 space-y-4" novalidate @submit.prevent="submit">
        <div>
          <label for="entry-code" class="block text-sm font-semibold text-white mb-1">Code d'entrée</label>
          <input
            id="entry-code"
            ref="inputRef"
            :value="displayed"
            type="text"
            autofocus
            autocomplete="off"
            autocapitalize="characters"
            spellcheck="false"
            :aria-describedby="describedBy"
            :aria-invalid="localError ? 'true' : 'false'"
            class="w-full rounded-md bg-cinema-darker border border-cinema-border px-3 py-3 text-2xl font-mono tracking-[0.2em] text-white uppercase focus:outline-none focus:ring-2 focus:ring-accent-gold"
            @input="onInput"
            @keydown.enter.prevent="submit"
          />
          <p id="entry-code-help" class="text-xs text-cinema-textMuted mt-1.5">
            Scannez le QR code avec la douchette ou saisissez les 12 caractères.
          </p>
          <p v-if="localError" id="entry-code-error" role="alert" class="text-sm text-red-300 mt-1.5">{{ localError }}</p>
        </div>

        <button
          type="submit"
          :disabled="!complete || checkin.throttled || checkin.pending"
          class="w-full px-4 py-3 rounded-md bg-accent-gold text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
        >
          {{ checkin.pending ? 'Recherche…' : 'Rechercher' }}
        </button>
      </form>

      <CheckinProblem v-if="checkin.problem" :problem="checkin.problem" :retry-seconds="checkin.retrySeconds" />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useCheckinStore } from '../stores/checkin';
import CheckinProblem from '../components/CheckinProblem.vue';
import { useCurrentCinema } from '../composables/useCurrentCinema';
import { cleanEntryCode, formatEntryCode, isCompleteEntryCode } from '../services/entryCode';

const router = useRouter();
const checkin = useCheckinStore();
const { cinema } = useCurrentCinema();

const code = ref('');
const localError = ref('');
const inputRef = ref<HTMLInputElement | null>(null);

const displayed = computed(() => formatEntryCode(code.value));
const complete = computed(() => isCompleteEntryCode(code.value));
const describedBy = computed(() => (localError.value ? 'entry-code-help entry-code-error' : 'entry-code-help'));

const onInput = (event: Event) => {
  const target = event.target as HTMLInputElement;
  const typedBeforeCaret = cleanEntryCode(target.value.slice(0, target.selectionStart ?? target.value.length)).length;
  code.value = cleanEntryCode(target.value);
  target.value = displayed.value;
  const caret = formatEntryCode(code.value.slice(0, typedBeforeCaret)).length;
  target.setSelectionRange(caret, caret);
  localError.value = '';
};

const focusInput = () => nextTick(() => inputRef.value?.focus());

const submit = async () => {
  if (checkin.pending || checkin.throttled) return;
  if (!complete.value) {
    localError.value = 'Code incomplet';
    focusInput();
    return;
  }
  localError.value = '';
  const found = await checkin.lookup(code.value);
  if (found) {
    code.value = '';
    await router.push({ name: 'checkin-booking' });
    return;
  }
  focusInput();
};

onMounted(() => {
  checkin.reset();
  focusInput();
});
</script>

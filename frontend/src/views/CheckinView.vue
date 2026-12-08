<template>
  <div class="page-center">
    <section v-if="accessDenied" class="max-w-xl mx-auto w-full text-center" role="alert" data-testid="checkin-denied">
      <VerdictIcon kind="invalid" class="mx-auto w-20 h-20 sm:w-28 sm:h-28 text-red-400" />
      <h1 class="mt-4 font-display text-2xl sm:text-3xl font-bold text-white">Accès refusé</h1>
      <p class="mt-2 text-sm sm:text-base text-cinema-textMuted">
        Le contrôle d'entrée est réservé au personnel {{ cinema ? `de ${cinema.name}` : 'de ce cinéma' }}. Connectez-vous avec un compte de ce cinéma.
      </p>
    </section>

    <div v-else class="max-w-xl mx-auto w-full">
      <h1 class="font-display text-2xl sm:text-3xl font-bold text-white tracking-tight break-words">Retrouver une réservation</h1>
      <p class="text-cinema-textMuted text-sm mt-1 mb-6">Contrôle d'entrée{{ cinema ? ` · ${cinema.name}` : '' }}</p>

      <form class="bg-cinema-card/60 border border-cinema-border/50 rounded-2xl p-4 sm:p-6 space-y-4" novalidate @submit.prevent="submit">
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
            class="w-full min-w-0 rounded-md bg-cinema-darker border px-3 py-3 text-lg min-[400px]:text-xl sm:text-2xl font-mono tracking-[0.08em] min-[400px]:tracking-[0.14em] sm:tracking-[0.2em] text-white uppercase focus:outline-none focus:ring-2 focus:ring-accent-gold"
            :class="armed ? 'border-accent-gold ring-2 ring-accent-gold/60 animate-pulse' : 'border-cinema-border'"
            @input="onInput"
            @keydown.enter.prevent="onEnter"
            @blur="armed = false"
          />
          <p id="entry-code-help" class="text-xs text-cinema-textMuted mt-1.5">
            {{ armed ? 'Prêt : présentez le QR code devant la douchette.' : 'Scannez le QR code avec la douchette ou saisissez les 12 caractères.' }}
          </p>
          <p v-if="localError" id="entry-code-error" role="alert" class="text-sm text-red-300 mt-1.5">{{ localError }}</p>
        </div>

        <div class="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            class="flex-1 px-4 py-3 rounded-md bg-cinema-darker border border-accent-gold/60 text-accent-gold font-bold text-sm cursor-pointer hover:bg-accent-gold/10"
            @click="arm"
          >
            Scanner le QR code
          </button>
          <button
            type="submit"
            :disabled="!complete || checkin.throttled || checkin.pending"
            class="flex-1 px-4 py-3 rounded-md bg-accent-gold text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {{ checkin.pending ? 'Recherche…' : 'Rechercher' }}
          </button>
        </div>
      </form>
    </div>

    <CheckinVerdict
      v-if="checkin.verdict"
      :key="checkin.verdict.id"
      :verdict="checkin.verdict"
      :retry-seconds="checkin.retrySeconds"
      @next="next"
      @retry="retry"
    >
      <template #extra>
        <EntryDots
          v-if="checkin.verdict.kind === 'valid' && checkin.booking && checkin.booking.entries.total > 1"
          :used="checkin.booking.entries.used"
          :total="checkin.booking.entries.total"
          size="lg"
          class="text-white"
        />
      </template>
    </CheckinVerdict>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useCheckinStore } from '../stores/checkin';
import CheckinVerdict from '../components/CheckinVerdict.vue';
import EntryDots from '../components/EntryDots.vue';
import VerdictIcon from '../components/VerdictIcon.vue';
import { useCurrentCinema } from '../composables/useCurrentCinema';
import { cleanEntryCode, formatEntryCode, isCompleteEntryCode } from '../services/entryCode';

const router = useRouter();
const checkin = useCheckinStore();
const { cinema } = useCurrentCinema();

const code = ref('');
const lastCode = ref('');
const localError = ref('');
const armed = ref(false);
const inputRef = ref<HTMLInputElement | null>(null);

const displayed = computed(() => formatEntryCode(code.value));
const complete = computed(() => isCompleteEntryCode(code.value));
const accessDenied = computed(() => !checkin.me && checkin.problem?.status === 403);
const describedBy = computed(() => (localError.value ? 'entry-code-help entry-code-error' : 'entry-code-help'));

const focusInput = () => nextTick(() => inputRef.value?.focus());

const next = () => {
  checkin.reset();
  focusInput();
};

const submit = async () => {
  if (checkin.pending || checkin.throttled || !code.value) return;
  if (!complete.value) {
    localError.value = 'Code incomplet';
    focusInput();
    return;
  }
  localError.value = '';
  const entryCode = code.value;
  code.value = '';
  lastCode.value = entryCode;
  const outcome = await checkin.scan(entryCode);
  if (outcome === 'check') {
    await router.push({ name: 'checkin-booking' });
    return;
  }
  focusInput();
};

const retry = async () => {
  if (checkin.booking) {
    await checkin.enter();
  } else if (lastCode.value) {
    checkin.reset();
    code.value = lastCode.value;
    await submit();
  }
  focusInput();
};

const onInput = (event: Event) => {
  if (checkin.verdict) checkin.reset();
  const target = event.target as HTMLInputElement;
  const typedBeforeCaret = cleanEntryCode(target.value.slice(0, target.selectionStart ?? target.value.length)).length;
  code.value = cleanEntryCode(target.value);
  target.value = displayed.value;
  const caret = formatEntryCode(code.value.slice(0, typedBeforeCaret)).length;
  target.setSelectionRange(caret, caret);
  localError.value = '';
  if (complete.value) void submit();
};

const onEnter = () => {
  if (!code.value && checkin.verdict) {
    next();
    return;
  }
  void submit();
};

const arm = () => {
  armed.value = true;
  focusInput();
};

onMounted(() => {
  checkin.reset();
  void checkin.loadMe();
  focusInput();
});
</script>

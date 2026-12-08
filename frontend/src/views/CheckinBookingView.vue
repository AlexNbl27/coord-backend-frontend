<template>
  <div class="min-h-screen py-8 px-4 sm:px-6 lg:px-8">
    <div v-if="checkin.booking" class="max-w-2xl mx-auto">
      <div class="flex flex-wrap items-center gap-3">
        <h1 class="font-display text-3xl font-bold text-white tracking-tight">Billet à contrôler</h1>
        <span v-if="cancelled" class="px-3 py-1 rounded-full text-xs font-bold bg-red-600 text-white">Annulée</span>
        <span v-else-if="expired" class="px-3 py-1 rounded-full text-xs font-bold bg-cinema-border text-white">Expirée</span>
        <span v-else-if="booking.requiresManagerCheck" class="px-3 py-1 rounded-full text-xs font-bold bg-accent-gold/15 border border-accent-gold/50 text-accent-gold">
          Tarif réduit à vérifier
        </span>
      </div>
      <p class="text-cinema-textMuted text-sm mt-1 mb-6 min-h-[1.25rem]">
        <template v-if="checkin.me">{{ staffLabel }}</template>
      </p>

      <section aria-labelledby="holder-name" class="bg-cinema-card/60 border border-cinema-border/50 rounded-2xl p-6">
        <h2 id="holder-name" class="text-2xl font-bold text-white">{{ booking.holder.name }}</h2>
        <dl class="grid grid-cols-1 sm:grid-cols-2 gap-4 mt-4 text-sm">
          <div>
            <dt class="text-xs text-cinema-textMuted">Film</dt>
            <dd class="font-semibold text-white">{{ booking.movie.title }}</dd>
          </div>
          <div>
            <dt class="text-xs text-cinema-textMuted">Salle</dt>
            <dd class="font-semibold text-white">{{ booking.showtime.hall }}</dd>
          </div>
          <div>
            <dt class="text-xs text-cinema-textMuted">Séance</dt>
            <dd class="font-semibold text-white tabular-nums">{{ showtimeLabel }}</dd>
          </div>
          <div>
            <dt class="text-xs text-cinema-textMuted">Places</dt>
            <dd class="font-semibold text-emerald-400">{{ booking.seats.join(', ') || '—' }}</dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-xs text-cinema-textMuted">Tarifs</dt>
            <dd>
              <ul class="flex flex-wrap gap-2 mt-1">
                <li
                  v-for="ticket in booking.tickets"
                  :key="ticket.category"
                  class="px-2.5 py-1 rounded-md border text-xs font-semibold"
                  :class="REDUCED.has(ticket.category) ? 'border-accent-gold/50 text-accent-gold' : 'border-cinema-border text-white'"
                >
                  {{ ticket.quantity }} × {{ ticket.label }}
                </li>
              </ul>
            </dd>
          </div>
        </dl>

        <div class="mt-6 pt-4 border-t border-cinema-border/40">
          <p class="text-lg font-bold text-white">{{ entriesLabel }}</p>
          <div
            v-if="booking.entries.total > 1"
            role="progressbar"
            aria-label="Entrées utilisées"
            :aria-valuenow="booking.entries.used"
            aria-valuemin="0"
            :aria-valuemax="booking.entries.total"
            :aria-valuetext="`${booking.entries.used} entrée(s) utilisée(s) sur ${booking.entries.total}`"
            class="mt-2 h-3 rounded bg-cinema-border/40"
          >
            <span class="block h-3 rounded bg-accent-gold" :style="{ width: `${(booking.entries.used / booking.entries.total) * 100}%` }"></span>
          </div>
        </div>
      </section>

      <p v-if="state === 'too-early' && !checkin.closed" class="mt-6 p-4 rounded-xl bg-amber-950/80 border border-amber-500/60 text-amber-200 text-sm font-semibold">
        Portes ouvertes à {{ formatHour(booking.entries.doorsOpenAt!) }}
      </p>

      <div
        v-if="checkin.notice"
        role="status"
        class="mt-6 p-4 rounded-xl text-sm font-semibold"
        :class="checkin.notice.kind === 'success' ? 'bg-emerald-950/80 border border-emerald-500/50 text-emerald-200' : 'bg-sky-950/80 border border-sky-500/50 text-sky-200'"
      >
        {{ checkin.notice.text }}
      </div>

      <CheckinProblem v-if="checkin.problem" :problem="checkin.problem" :retry-seconds="checkin.retrySeconds" />

      <div class="mt-6 flex flex-col sm:flex-row gap-3">
        <button
          v-if="showAction"
          type="button"
          :disabled="checkin.pending || checkin.throttled"
          class="flex-1 px-4 py-3 rounded-md bg-accent-gold text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          @click="act"
        >
          {{ actionLabel }}
        </button>
        <button
          v-if="!checkin.me && checkin.problem"
          type="button"
          :disabled="checkin.pending"
          class="flex-1 px-4 py-3 rounded-md bg-accent-gold text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          @click="checkin.loadMe()"
        >
          Réessayer
        </button>
        <button
          type="button"
          :disabled="checkin.pending"
          class="flex-1 px-4 py-3 rounded-md bg-cinema-darker border border-cinema-border text-cinema-text font-semibold text-sm cursor-pointer hover:border-accent-gold/50 disabled:opacity-50 disabled:cursor-not-allowed"
          @click="next"
        >
          Billet suivant
        </button>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { useCheckinStore } from '../stores/checkin';
import CheckinProblem from '../components/CheckinProblem.vue';
import { actionFor, entryState, formatHour } from '../services/checkinRules';

const REDUCED = new Set(['YOUTH', 'SENIOR', 'CHILD']);

const router = useRouter();
const checkin = useCheckinStore();
const booking = computed(() => checkin.booking!);

const now = ref(Date.now());
let clock: ReturnType<typeof setInterval> | undefined;

const state = computed(() => entryState(booking.value, now.value));
const action = computed(() => (checkin.me ? actionFor(checkin.me.role, booking.value) : null));
const staffLabel = computed(() => {
  const { name, role, cinema } = checkin.me!;
  return [name, role === 'CINEMA_ADMIN' ? 'Responsable' : "Agent d'accueil", cinema?.name].filter(Boolean).join(' · ');
});
const showAction = computed(() => !checkin.closed && state.value === 'open' && action.value !== null);

const cancelled = computed(() => checkin.problem?.type === '/errors/cancelled');
const expired = computed(() => checkin.problem?.status === 410 && !cancelled.value);

const entriesLabel = computed(() => {
  const { used, total } = booking.value.entries;
  return used >= total ? `Toutes les entrées ont été utilisées (${total} sur ${total})` : `Entrée ${used + 1} sur ${total}`;
});

const actionLabel = computed(() => {
  const { used, total } = booking.value.entries;
  return action.value === 'request' ? 'Demander la validation' : `Valider l'entrée (${used + 1}/${total})`;
});

const showtimeLabel = computed(() => {
  const { startsAt } = booking.value.showtime;
  const day = new Date(startsAt).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  return `${day} à ${formatHour(startsAt)}`;
});

const act = () => (action.value === 'request' ? checkin.requestValidation() : checkin.enter());

const next = async () => {
  checkin.reset();
  await router.push({ name: 'checkin' });
};

onMounted(() => {
  void checkin.loadMe();
  clock = setInterval(() => {
    now.value = Date.now();
  }, 15000);
});

onUnmounted(() => clearInterval(clock));
</script>

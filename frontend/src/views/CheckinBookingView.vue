<template>
  <div class="page-center">
    <div v-if="checkin.booking" class="max-w-2xl mx-auto w-full">
      <div class="flex items-center gap-3 sm:gap-4 p-4 sm:p-5 rounded-2xl border" :class="header.box">
        <VerdictIcon :kind="header.kind" class="w-10 h-10 sm:w-14 sm:h-14 shrink-0" :class="header.icon" />
        <div>
          <h1 class="font-display text-xl sm:text-3xl font-bold text-white tracking-tight leading-tight break-words">{{ header.title }}</h1>
          <p class="text-sm mt-0.5" :class="header.detail">{{ header.subtitle }}</p>
        </div>
      </div>
      <p class="text-cinema-textMuted text-sm mt-3 mb-6 min-h-[1.25rem]">
        <template v-if="checkin.me">{{ staffLabel }}</template>
      </p>

      <section aria-labelledby="holder-name" class="bg-cinema-card/60 border border-cinema-border/50 rounded-2xl p-4 sm:p-6">
        <h2 id="holder-name" class="text-xl sm:text-2xl font-bold text-white break-words">{{ booking.holder.name }}</h2>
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
            <dd class="font-semibold text-emerald-400">{{ booking.seats.join(', ') || '-' }}</dd>
          </div>
          <div class="sm:col-span-2">
            <dt class="text-xs text-cinema-textMuted">Tarifs</dt>
            <dd>
              <ul class="flex flex-wrap gap-2 mt-1">
                <li
                  v-for="ticket in booking.tickets"
                  :key="ticket.category"
                  class="px-2.5 py-1 rounded-md border text-xs font-semibold"
                  :class="REDUCED.has(ticket.category) ? 'border-orange-400/60 text-orange-300' : 'border-cinema-border text-white'"
                >
                  {{ ticket.quantity }} × {{ ticket.label }}
                </li>
              </ul>
            </dd>
          </div>
        </dl>

        <div class="mt-6 pt-4 border-t border-cinema-border/40 text-white">
          <EntryDots :used="booking.entries.used" :total="booking.entries.total" size="lg" />
        </div>
      </section>

      <p v-if="action === 'request'" class="mt-6 text-sm font-semibold text-orange-200">
        Appelez un responsable pour vérifier les justificatifs.
      </p>

      <div class="mt-6 flex flex-col sm:flex-row gap-3">
        <button
          v-if="action === 'enter'"
          type="button"
          :disabled="checkin.pending || checkin.throttled"
          class="flex-1 px-4 py-3 rounded-md bg-accent-gold text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
          @click="checkin.enter()"
        >
          Valider l'entrée ({{ booking.entries.used + 1 }}/{{ booking.entries.total }})
        </button>
        <button
          v-if="action === 'request'"
          type="button"
          :disabled="checkin.pending || checkin.throttled || checkin.validationRequested"
          class="flex-1 px-4 py-3 rounded-md bg-orange-400 text-cinema-dark font-bold text-sm cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
          @click="checkin.requestValidation()"
        >
          {{ checkin.validationRequested ? 'Responsable signalé' : 'Signaler au responsable' }}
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
      <p v-if="!checkin.me && checkin.problem" role="alert" class="mt-3 text-sm text-red-300">{{ checkin.problem.title }}</p>
    </div>

    <CheckinVerdict
      v-if="checkin.verdict"
      :key="checkin.verdict.id"
      :verdict="checkin.verdict"
      :retry-seconds="checkin.retrySeconds"
      @next="next"
      @retry="checkin.enter()"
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
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { useCheckinStore } from '../stores/checkin';
import CheckinVerdict from '../components/CheckinVerdict.vue';
import EntryDots from '../components/EntryDots.vue';
import VerdictIcon from '../components/VerdictIcon.vue';
import { actionFor, formatHour } from '../services/checkinRules';

const REDUCED = new Set(['YOUTH', 'SENIOR', 'CHILD']);

const router = useRouter();
const checkin = useCheckinStore();
const booking = computed(() => checkin.booking!);

const action = computed(() => (checkin.me ? actionFor(checkin.me.role, booking.value) : null));

const header = computed(() =>
  booking.value.requiresManagerCheck
    ? {
        kind: 'check' as const,
        title: 'Tarif réduit à vérifier',
        subtitle: 'Contrôlez le justificatif de chaque tarif réduit.',
        box: 'bg-orange-950/70 border-orange-500/50',
        icon: 'text-orange-400',
        detail: 'text-orange-100',
      }
    : {
        kind: 'valid' as const,
        title: 'Billet à contrôler',
        subtitle: 'Vérifiez le billet puis validez l\'entrée.',
        box: 'bg-cinema-card/60 border-cinema-border/50',
        icon: 'text-emerald-400',
        detail: 'text-cinema-textMuted',
      },
);

const staffLabel = computed(() => {
  const { name, role, cinema } = checkin.me!;
  return [name, role === 'CINEMA_ADMIN' ? 'Responsable' : "Agent d'accueil", cinema?.name].filter(Boolean).join(' · ');
});

const showtimeLabel = computed(() => {
  const { startsAt } = booking.value.showtime;
  const day = new Date(startsAt).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Europe/Paris' });
  return `${day} à ${formatHour(startsAt)}`;
});

const next = async () => {
  checkin.reset();
  await router.push({ name: 'checkin' });
};

onMounted(() => {
  if (!checkin.me) void checkin.loadMe();
});
</script>

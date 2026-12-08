<template>
  <div class="min-h-screen py-8 px-4 sm:px-6 lg:px-8">
    <div class="max-w-7xl mx-auto">
      <!-- Header -->
      <div class="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 mb-8">
        <div>
          <div class="flex items-center gap-3">
            <h1 class="font-display text-3xl font-bold text-white tracking-tight">Mes Réservations</h1>
          </div>
          <p class="text-cinema-textMuted text-sm mt-1">
            Retrouvez tous vos billets de cinéma et gérez vos séances en temps réel
          </p>
        </div>

        <div class="flex items-center gap-2 bg-cinema-card/80 p-1 rounded-xl border border-cinema-border/50 backdrop-blur-sm self-start sm:self-auto" role="group" aria-label="Filtrer les réservations par statut">
          <button
            @click="filter = 'ALL'"
            :aria-pressed="filter === 'ALL' ? 'true' : 'false'"
            class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
            :class="filter === 'ALL' ? 'bg-accent-gold text-cinema-dark shadow-sm' : 'text-cinema-textMuted hover:text-white'"
          >
            Toutes ({{ bookings.length }})
          </button>
          <button
            @click="filter = 'ACTIVE'"
            :aria-pressed="filter === 'ACTIVE' ? 'true' : 'false'"
            class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
            :class="filter === 'ACTIVE' ? 'bg-emerald-500 text-cinema-dark shadow-sm' : 'text-cinema-textMuted hover:text-white'"
          >
            Actives ({{ activeBookingsCount }})
          </button>
          <button
            @click="filter = 'CANCELLED'"
            :aria-pressed="filter === 'CANCELLED' ? 'true' : 'false'"
            class="px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer"
            :class="filter === 'CANCELLED' ? 'bg-red-500/80 text-white shadow-sm' : 'text-cinema-textMuted hover:text-white'"
          >
            Annulées ({{ cancelledCount }})
          </button>
        </div>
      </div>

      <!-- Notification Toast -->
      <transition
        enter-active-class="transition duration-300 ease-out"
        leave-active-class="transition duration-200 ease-in"
        enter-from-class="opacity-0 -translate-y-2"
        leave-to-class="opacity-0 -translate-y-2"
      >
        <div
          v-if="toastMessage"
          role="alert"
          aria-live="assertive"
          class="mb-6 p-4 rounded-xl flex items-center justify-between shadow-lg"
          :class="toastType === 'success' ? 'bg-emerald-950/80 border border-emerald-500/50 text-emerald-200' : 'bg-red-950/80 border border-red-500/50 text-red-200'"
        >
          <div class="flex items-center gap-3">
            <span aria-hidden="true" class="text-base font-bold">{{ toastType === 'success' ? '✓' : '!' }}</span>
            <p class="text-sm font-medium">{{ toastMessage }}</p>
          </div>
          <button @click="toastMessage = ''" class="text-sm opacity-70 hover:opacity-100 cursor-pointer" aria-label="Fermer la notification">✕</button>
        </div>
      </transition>

      <!-- Empty State -->
      <div
        v-if="displayedBookings.length === 0"
        class="bg-cinema-card/50 border border-cinema-border/50 rounded-2xl p-12 text-center max-w-xl mx-auto backdrop-blur-sm"
      >
        <h2 class="text-xl font-bold text-white mb-2">
          {{ filter === 'ALL' ? 'Aucune réservation enregistrée' : filter === 'ACTIVE' ? 'Aucune séance active' : 'Aucune réservation annulée' }}
        </h2>
        <p class="text-cinema-textMuted text-sm mb-6 max-w-md mx-auto">
          {{ filter === 'ALL' ? 'Vous n\'avez pas encore réservé de billet. Découvrez notre programmation et réservez votre fauteuil en quelques clics !' : 'Toutes vos réservations à venir apparaîtront ici.' }}
        </p>
        <router-link
          to="/slots"
          class="inline-flex items-center gap-2 px-6 py-3 rounded-md bg-accent-gold hover:bg-accent-goldLight text-cinema-dark font-bold text-sm transition-colors cursor-pointer"
        >
          <span>Voir les séances disponibles</span>
          <span>→</span>
        </router-link>
      </div>

      <!-- Ticket Cards Grid -->
      <div v-else class="space-y-6">
        <div
          v-for="booking in displayedBookings"
          :key="booking.bookingId"
          class="relative bg-cinema-card rounded-2xl border border-cinema-border/60 overflow-hidden shadow-cinema hover:border-cinema-border transition-all flex flex-col md:flex-row group print-ticket"
        >
          <div class="w-full md:w-52 h-48 md:h-auto relative bg-cinema-darker overflow-hidden shrink-0">
            <img
              v-if="posterFor(booking)"
              :src="posterFor(booking)"
              :alt="`Affiche de ${booking.movieTitle}`"
              class="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
            />
            <div v-else class="w-full h-full flex items-center justify-center bg-cinema-darker text-xs text-cinema-textMuted" aria-hidden="true">
              Affiche indisponible
            </div>
            <div class="absolute inset-0 bg-gradient-to-t from-cinema-card md:from-transparent md:bg-gradient-to-r md:via-transparent md:to-cinema-card/40" aria-hidden="true"></div>
            
            <div class="absolute top-3 left-3 z-10">
              <span
                v-if="booking.status === 'ACTIVE'"
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-emerald-500 text-cinema-dark shadow-md"
              >
                Billet Valide
              </span>
              <span
                v-else-if="booking.status === 'PENDING_SYNC'"
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-500 text-cinema-dark shadow-md"
              >
                En attente de synchronisation
              </span>
              <span
                v-else-if="booking.status === 'CANCELLED_PENDING_SYNC'"
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-600 text-white shadow-md"
              >
                Annulation différée
              </span>
              <span
                v-else
                class="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-red-600 text-white shadow-md"
              >
                Annulé
              </span>
            </div>
          </div>

          <div class="flex-1 p-6 flex flex-col justify-between">
            <div>
              <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2 sm:gap-4">
                <div class="min-w-0">
                  <h2 class="text-xl sm:text-2xl font-bold text-white group-hover:text-accent-gold transition-colors break-words">
                    {{ booking.movieTitle }}
                  </h2>
                  <div class="flex flex-wrap items-center gap-2 mt-1.5">
                    <a
                      v-if="booking.cinemaSlug && isValidSlug(booking.cinemaSlug)"
                      :href="tenantUrl(booking.cinemaSlug, '/slots')"
                      class="inline-block px-2.5 py-0.5 rounded-md bg-cinema-darker border border-cinema-border/60 text-white hover:border-accent-gold text-xs font-semibold transition-colors"
                    >
                      {{ booking.cinemaName || booking.cinemaSlug }}
                    </a>
                    <span class="inline-block px-2.5 py-0.5 rounded-md bg-accent-gold/10 border border-accent-gold/30 text-accent-gold text-xs font-semibold">
                      {{ booking.hall }}
                    </span>
                    <span class="inline-block px-2 py-0.5 rounded-md bg-cinema-darker border border-cinema-border/50 text-cinema-textMuted text-[11px] font-medium">
                      e-Billet Borne
                    </span>
                  </div>
                </div>

                <div class="sm:text-right shrink-0">
                  <span class="text-[11px] uppercase tracking-wider text-cinema-textMuted font-mono">Billet N°</span>
                  <p class="inline-block sm:block ml-2 sm:ml-0 font-mono text-xs text-cinema-text font-bold select-all bg-black/40 px-2 py-1 rounded border border-cinema-border/40 mt-0.5" :title="booking.bookingId">
                    #{{ booking.bookingId.slice(0, 8).toUpperCase() }}
                  </p>
                </div>
              </div>

              <!-- Details Grid -->
              <div class="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4 mt-5 pt-4 border-t border-cinema-border/40">
                <div>
                  <span class="text-xs text-cinema-textMuted">Date & Heure</span>
                  <p class="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
                    <span>{{ formatDateTime(booking.startsAt) }}</span>
                  </p>
                </div>
                <div>
                  <span class="text-xs text-cinema-textMuted">Places & Fauteuils</span>
                  <p class="text-sm font-semibold text-emerald-400 mt-0.5 break-words">
                    <span>{{ booking.seat || 'Rangée E · Fauteuil 12' }}</span>
                  </p>
                  <p v-if="(booking.totalQuantity || 1) > 1 || typeof booking.totalAmount === 'number'" class="text-xs text-cinema-textMuted mt-0.5">
                    {{ booking.totalQuantity || 1 }} place{{ (booking.totalQuantity || 1) > 1 ? 's' : '' }}
                    <span v-if="typeof booking.totalAmount === 'number'"> · {{ booking.totalAmount.toFixed(2).replace('.', ',') }} €</span>
                  </p>
                </div>
                <div>
                  <span class="text-xs text-cinema-textMuted">Réservé le</span>
                  <p class="text-sm font-mono tabular-nums font-semibold text-white mt-0.5">
                    <span>{{ formatDate(booking.bookedAt) }}</span>
                  </p>
                </div>
              </div>
            </div>

            <!-- Ticket Footer / Actions -->
            <div class="flex flex-col gap-3 mt-5 pt-4 border-t border-cinema-border/30">
              <div class="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
                <div class="flex flex-wrap items-center gap-2">
                  <TicketPdfButton
                    v-if="booking.status === 'ACTIVE'"
                    :booking-id="booking.bookingId"
                    :movie-title="booking.movieTitle"
                    :cinema-slug="booking.cinemaSlug"
                  />
                  <div
                    v-if="booking.status === 'ACTIVE' || booking.status === 'PENDING_SYNC'"
                    class="grid grid-cols-1 sm:grid-cols-3 md:flex md:flex-wrap items-center gap-2 w-full sm:w-auto"
                  >
                    <button
                      @click="downloadCalendarFile(booking)"
                      class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cinema-darker hover:bg-cinema-border text-cinema-text hover:text-white border border-cinema-border transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      :aria-label="`Ajouter la séance de ${booking.movieTitle} du ${formatDateTime(booking.startsAt)} à mon agenda`"
                      title="Ajouter cet événement à mon calendrier"
                    >
                      <span>Agenda (.ics)</span>
                    </button>
                    <button
                      @click="openGoogleCalendar(booking)"
                      class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cinema-darker hover:bg-cinema-border text-cinema-text hover:text-white border border-cinema-border transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      :aria-label="`Exporter vers Google Agenda la séance de ${booking.movieTitle} du ${formatDateTime(booking.startsAt)}`"
                      title="Ajouter à Google Agenda"
                    >
                      <span>Google Agenda</span>
                    </button>
                    <button
                      @click="printTicket"
                      class="px-3 py-1.5 rounded-lg text-xs font-semibold bg-cinema-darker hover:bg-cinema-border text-cinema-text hover:text-white border border-cinema-border transition-all flex items-center justify-center gap-1.5 cursor-pointer"
                      :aria-label="`Imprimer le billet pour ${booking.movieTitle}, fauteuil ${booking.seat || 'non spécifié'}`"
                      title="Imprimer ce billet"
                    >
                      <span>Imprimer</span>
                    </button>
                  </div>
                </div>

                <div class="w-full md:w-auto md:shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-cinema-border/20 flex justify-end">
                  <button
                    v-if="isActive(booking) && !hasEntered(booking)"
                    @click="confirmCancel(booking)"
                    :disabled="cancellingSlotId === booking.slotId"
                    :aria-label="`Annuler ma réservation pour le film ${booking.movieTitle}, séance du ${formatDateTime(booking.startsAt)}`"
                    class="w-full md:w-auto justify-center px-4 py-2 rounded-xl text-xs font-bold text-red-400 bg-red-950/40 hover:bg-red-900/60 border border-red-800/50 hover:border-red-600 transition-all flex items-center gap-1.5 disabled:opacity-50 cursor-pointer whitespace-nowrap"
                  >
                    <span>{{ cancellingSlotId === booking.slotId ? 'Annulation...' : 'Annuler ma réservation' }}</span>
                  </button>
                  <button
                    v-else-if="!isActive(booking)"
                    @click="deleteFromHistory(booking.bookingId)"
                    :aria-label="`Supprimer de mon historique le billet pour ${booking.movieTitle}`"
                    class="w-full md:w-auto px-3.5 py-2 rounded-xl text-xs font-medium text-cinema-textMuted hover:text-white bg-cinema-darker/50 hover:bg-cinema-darker border border-cinema-border/40 transition-all cursor-pointer whitespace-nowrap"
                    title="Supprimer de l'historique"
                  >
                    Supprimer
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- QR Code Section -->
          <div class="flex flex-col items-center justify-center p-4 sm:p-6 bg-cinema-darker/60 border-t lg:border-t-0 lg:border-l border-cinema-border/40 shrink-0 text-center">
            <template v-if="qrCodes.has(booking.bookingId)">
              <div class="p-2.5 bg-white rounded-xl shadow-md mb-2" aria-hidden="true">
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  class="w-24 h-24"
                  :viewBox="`0 0 ${qrCodes.get(booking.bookingId)?.size ?? 0} ${qrCodes.get(booking.bookingId)?.size ?? 0}`"
                  shape-rendering="crispEdges"
                  aria-hidden="true"
                >
                  <rect
                    v-for="(cell, idx) in qrCodes.get(booking.bookingId)?.cells ?? []"
                    :key="idx"
                    :x="cell.x"
                    :y="cell.y"
                    width="1"
                    height="1"
                    fill="black"
                  />
                </svg>
              </div>
              <span class="text-[10px] font-mono text-cinema-textMuted uppercase tracking-wider">Code d'entrée</span>
              <span class="font-mono text-sm font-bold text-white tracking-wider whitespace-nowrap select-all mt-0.5">{{ formatEntryCode(booking.entryCode!) }}</span>
              <span v-if="booking.entries" class="text-[11px] font-semibold text-accent-gold mt-1 max-w-[9rem]">{{ entriesLabel(booking.entries) }}</span>
            </template>
            <span v-else-if="isActive(booking)" class="text-[11px] text-cinema-textMuted max-w-[8rem]">Code d'entrée bientôt disponible</span>
          </div>
        </div>
      </div>
    </div>

    <Teleport to="body">
      <transition
        enter-active-class="transition duration-200 ease-out"
        leave-active-class="transition duration-150 ease-in"
        enter-from-class="opacity-0 scale-95"
        leave-to-class="opacity-0 scale-95"
      >
        <div
          v-if="showConfirmModal && selectedForCancel"
        ref="confirmModalRef"
        tabindex="-1"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-cancel-title"
        aria-describedby="confirm-cancel-desc"
        class="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 focus:outline-none"
        @click.self="showConfirmModal = false"
      >
        <div class="bg-cinema-card border border-cinema-border rounded-2xl p-6 sm:p-8 max-w-md w-full max-h-[90vh] overflow-y-auto shadow-2xl">
          <div class="w-12 h-12 mx-auto mb-4 bg-red-950/60 rounded-full flex items-center justify-center border border-red-500/30 text-red-400 text-xl font-bold" aria-hidden="true">
            !
          </div>
          <h2 id="confirm-cancel-title" class="text-xl font-bold text-white text-center mb-2">Annuler la réservation ?</h2>
          <p id="confirm-cancel-desc" class="text-cinema-textMuted text-sm text-center mb-6">
            Êtes-vous sûr de vouloir annuler {{ (selectedForCancel.totalQuantity || 1) > 1 ? `vos ${selectedForCancel.totalQuantity} places` : 'votre place' }} pour <strong class="text-white">{{ selectedForCancel.movieTitle }}</strong> ({{ selectedForCancel.seat }}) ? Le créneau sera immédiatement libéré pour les autres spectateurs.
          </p>

          <form class="flex flex-col gap-4" @submit.prevent="executeCancel">
            <div class="flex flex-col gap-1.5 text-left">
              <label for="cancel-reason" class="text-xs font-semibold text-cinema-text">Motif de l'annulation</label>
              <select
                id="cancel-reason"
                v-model="cancelReason"
                required
                class="w-full rounded-md bg-cinema-darker border border-cinema-border px-3 py-2 text-sm text-white"
              >
                <option value="" disabled>Choisir un motif</option>
                <option v-for="option in CANCELLATION_REASONS" :key="option.value" :value="option.value">{{ option.label }}</option>
              </select>
            </div>
            <div class="flex flex-col gap-1.5 text-left">
              <label for="cancel-comment" class="text-xs font-semibold text-cinema-text">Commentaire (facultatif)</label>
              <textarea
                id="cancel-comment"
                v-model.trim="cancelComment"
                rows="3"
                maxlength="500"
                class="w-full rounded-md bg-cinema-darker border border-cinema-border px-3 py-2 text-sm text-white resize-none"
              ></textarea>
            </div>

            <div class="flex flex-col-reverse sm:flex-row gap-3">
              <button
                ref="keepButtonRef"
                type="button"
                @click="showConfirmModal = false"
                :aria-label="`Conserver ma réservation pour le film ${selectedForCancel.movieTitle}`"
                class="flex-1 py-2.5 rounded-xl bg-cinema-darker text-cinema-text font-semibold text-sm hover:bg-cinema-border transition-colors border border-cinema-border cursor-pointer"
              >
                Conserver
              </button>
              <button
                type="submit"
                :disabled="!cancelReason"
                :aria-label="`Confirmer définitivement l'annulation de ma place pour ${selectedForCancel.movieTitle}`"
                class="flex-1 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm shadow-lg shadow-red-600/30 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
              >
                Confirmer l'annulation
              </button>
            </div>
          </form>
        </div>
      </div>
      </transition>
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import QRCode from 'qrcode';
import { ref, computed, onMounted } from 'vue';
import { useReservations, type CancellationReason, type UserBooking } from '../composables/useReservations';
import { formatEntryCode } from '../services/entryCode';
import { useMovies } from '../composables/useMovies';
import { useMoviesStore } from '../stores/movies';
import { useConnectionStore } from '../stores/connection';
import { useAccessibleDialog } from '../composables/useAccessibleDialog';
import { currentHostContext, isValidSlug, tenantUrl } from '../services/tenant';
import TicketPdfButton from '../components/TicketPdfButton.vue';

const {
  bookings,
  activeBookingsCount,
  cancelBooking,
  cancelWithReason,
  deleteFromHistory,
  fetchAllCinemasBookings,
  refreshFromServer,
  downloadCalendarFile,
  openGoogleCalendar,
} = useReservations();

const CANCELLATION_REASONS: Array<{ value: CancellationReason; label: string }> = [
  { value: 'CHANGE_OF_PLANS', label: 'Changement de programme' },
  { value: 'WRONG_SHOWTIME', label: 'Erreur de séance' },
  { value: 'WRONG_SEATS', label: 'Erreur de places' },
  { value: 'DUPLICATE', label: 'Réservation en double' },
  { value: 'OTHER', label: 'Autre motif' },
];
const { fetchMovies } = useMovies();
const moviesStore = useMoviesStore();
const connectionStore = useConnectionStore();

onMounted(() => {
  const plane = currentHostContext().plane;
  if (plane === 'public') {
    void fetchAllCinemasBookings();
  } else if (plane === 'tenant') {
    void refreshFromServer();
  }
  if (moviesStore.movies.length === 0) {
    void fetchMovies();
  }
});

const posterFor = (booking: UserBooking): string | undefined => {
  if (booking.poster) return booking.poster;
  const title = booking.movieTitle?.trim().toLowerCase();
  return moviesStore.movies.find((m) => m.title.trim().toLowerCase() === title)?.poster;
};

const filter = ref<'ALL' | 'ACTIVE' | 'CANCELLED'>('ALL');
const cancellingSlotId = ref<string | null>(null);
const showConfirmModal = ref(false);
const selectedForCancel = ref<UserBooking | null>(null);
const cancelReason = ref<CancellationReason | ''>('');
const cancelComment = ref('');

const isActive = (booking: UserBooking) => booking.status === 'ACTIVE' || booking.status === 'PENDING_SYNC';
const hasEntered = (booking: UserBooking) => (booking.entries?.used ?? 0) > 0;

const entriesLabel = ({ total, used }: { total: number; used: number }) =>
  `Valable pour ${total} entrée${total > 1 ? 's' : ''} (${used} utilisée${used > 1 ? 's' : ''})`;

const confirmModalRef = ref<HTMLElement | null>(null);
const keepButtonRef = ref<HTMLButtonElement | null>(null);

useAccessibleDialog({
  isOpen: showConfirmModal,
  dialogRef: confirmModalRef,
  initialFocusRef: keepButtonRef,
  onClose: () => {
    showConfirmModal.value = false;
  },
});

const toastMessage = ref('');
const toastType = ref<'success' | 'error'>('success');

const cancelledCount = computed(() => {
  return bookings.value.filter(b => b.status === 'CANCELLED' || b.status === 'CANCELLED_PENDING_SYNC').length;
});

const displayedBookings = computed(() => {
  if (filter.value === 'ACTIVE') {
    return bookings.value.filter(b => b.status === 'ACTIVE' || b.status === 'PENDING_SYNC');
  }
  if (filter.value === 'CANCELLED') {
    return bookings.value.filter(b => b.status === 'CANCELLED' || b.status === 'CANCELLED_PENDING_SYNC');
  }
  return bookings.value;
});

const confirmCancel = (booking: UserBooking) => {
  selectedForCancel.value = booking;
  cancelReason.value = '';
  cancelComment.value = '';
  showConfirmModal.value = true;
};

const executeCancel = async () => {
  if (!selectedForCancel.value || !cancelReason.value) return;
  const booking = selectedForCancel.value;
  const reason = cancelReason.value;
  showConfirmModal.value = false;
  cancellingSlotId.value = booking.slotId;

  try {
    if (booking.status === 'ACTIVE') {
      const problem = await cancelWithReason(booking, reason, cancelComment.value || undefined);
      if (problem) {
        toastType.value = problem.type === '/errors/already-cancelled' ? 'success' : 'error';
        toastMessage.value = problem.detail ? `${problem.title} ${problem.detail}` : problem.title;
        return;
      }
    } else {
      await cancelBooking(booking.slotId, booking.cinemaSlug);
    }
    toastType.value = 'success';
    if (connectionStore.isOffline || booking.status === 'CANCELLED_PENDING_SYNC') {
      toastMessage.value = `Annulation enregistrée pour "${booking.movieTitle}". Elle sera synchronisée avec le serveur dès le retour de la connexion.`;
    } else {
      toastMessage.value = `Votre réservation pour "${booking.movieTitle}" a bien été annulée.`;
    }
  } catch (err: any) {
    toastType.value = 'error';
    toastMessage.value = 'Une erreur est survenue lors de l\'annulation. Veuillez réessayer.';
  } finally {
    cancellingSlotId.value = null;
    selectedForCancel.value = null;
  }
};

const printTicket = () => {
  window.print();
};

const formatDateTime = (dateStr: string) => {
  if (!dateStr) return 'Horaire à confirmer';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleString('fr-FR', {
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Paris'
    });
  } catch {
    return dateStr;
  }
};

const qrCode = (entryCode: string) => {
  const { modules } = QRCode.create(entryCode, { errorCorrectionLevel: 'M' });
  const cells: Array<{ x: number; y: number }> = [];
  for (let y = 0; y < modules.size; y += 1) {
    for (let x = 0; x < modules.size; x += 1) {
      if (modules.get(y, x)) cells.push({ x, y });
    }
  }
  return { size: modules.size, cells };
};
const qrCodes = computed(() => {
  const codes = new Map<string, ReturnType<typeof qrCode>>();
  for (const b of displayedBookings.value) {
    if (b.status === 'ACTIVE' && b.entryCode) codes.set(b.bookingId, qrCode(b.entryCode));
  }
  return codes;
});

const formatDate = (dateStr: string) => {
  if (!dateStr) return '';
  try {
    const d = new Date(dateStr);
    if (isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString('fr-FR', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
      timeZone: 'Europe/Paris'
    });
  } catch {
    return dateStr;
  }
};
</script>

<style scoped>
@media print {
  .print-ticket {
    border: 2px solid #000 !important;
    box-shadow: none !important;
    page-break-inside: avoid;
  }
}
</style>

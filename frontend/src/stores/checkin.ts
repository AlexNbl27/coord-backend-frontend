import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { apiClient } from '../services/apiClient';
import { formatHour, type CheckinBooking, type CheckinRole } from '../services/checkinRules';
import { readProblem, type Problem } from '../services/problem';

interface CheckinMe {
  name: string;
  role: CheckinRole;
  cinema?: { slug: string; name: string };
}

interface EntryResult {
  entryNumber: number;
  remaining: number;
  enteredAt: string;
}

const CHECKIN_REQUEST = {
  skipRetry: true,
  skipOfflineTrigger: true,
  timeout: 8000,
  headers: { Accept: 'application/json, application/problem+json' },
};

export const useCheckinStore = defineStore('checkin', () => {
  const me = ref<CheckinMe | null>(null);
  const booking = ref<CheckinBooking | null>(null);
  const code = ref('');
  const problem = ref<Problem | null>(null);
  const notice = ref<{ kind: 'success' | 'info'; text: string } | null>(null);
  const pending = ref(false);
  const closed = ref(false);
  const retrySeconds = ref(0);

  let pendingKey: string | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;

  const throttled = computed(() => retrySeconds.value > 0);

  function stopTicker() {
    if (ticker) clearInterval(ticker);
    ticker = null;
  }

  function startCountdown(seconds: number) {
    retrySeconds.value = seconds;
    stopTicker();
    ticker = setInterval(() => {
      retrySeconds.value -= 1;
      if (retrySeconds.value <= 0) {
        if (problem.value?.status === 429) problem.value = null;
        stopTicker();
      }
    }, 1000);
  }

  function fail(err: unknown): Problem {
    const p = readProblem(err);
    problem.value = p;
    if (p.retryAfter !== undefined) startCountdown(p.retryAfter);
    return p;
  }

  async function loadMe() {
    try {
      const { data } = await apiClient.get<CheckinMe>('/api/checkin/me', CHECKIN_REQUEST);
      me.value = data;
      clearProblem();
    } catch (err) {
      me.value = null;
      fail(err);
    }
  }

  async function lookup(entryCode: string): Promise<boolean> {
    if (pending.value || throttled.value) return false;
    pending.value = true;
    try {
      const { data } = await apiClient.post<CheckinBooking>('/api/checkin/lookup', { code: entryCode }, CHECKIN_REQUEST);
      booking.value = data;
      code.value = entryCode;
      problem.value = null;
      notice.value = null;
      closed.value = false;
      pendingKey = null;
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      pending.value = false;
    }
  }

  function closeOn(p: Problem) {
    if (p.type === '/errors/already-used' && booking.value) booking.value.entries.used = booking.value.entries.total;
    if (p.type === '/errors/already-used' || p.status === 410) closed.value = true;
  }

  async function enter(): Promise<void> {
    const current = booking.value;
    if (!current || pending.value || throttled.value) return;
    const key = pendingKey ?? crypto.randomUUID();
    pendingKey = key;
    pending.value = true;
    notice.value = null;
    try {
      const { data } = await apiClient.post<EntryResult>(
        `/api/checkin/bookings/${encodeURIComponent(current.id)}/entries`,
        { code: code.value },
        { ...CHECKIN_REQUEST, headers: { ...CHECKIN_REQUEST.headers, 'Idempotency-Key': key } },
      );
      pendingKey = null;
      problem.value = null;
      current.entries.used = Math.min(current.entries.total, data.entryNumber);
      notice.value = {
        kind: 'success',
        text: `Entrée ${data.entryNumber} enregistrée à ${formatHour(data.enteredAt)}. Reste ${data.remaining} entrée(s).`,
      };
    } catch (err) {
      const p = fail(err);
      if (p.status > 0 && p.status < 500) pendingKey = null;
      closeOn(p);
    } finally {
      pending.value = false;
    }
  }

  async function requestValidation(): Promise<void> {
    if (!booking.value || pending.value || throttled.value) return;
    pending.value = true;
    notice.value = null;
    try {
      await apiClient.post(
        `/api/checkin/bookings/${encodeURIComponent(booking.value.id)}/validation-requests`,
        { code: code.value },
        CHECKIN_REQUEST,
      );
      problem.value = null;
      notice.value = { kind: 'info', text: 'Demande envoyée au responsable' };
    } catch (err) {
      closeOn(fail(err));
    } finally {
      pending.value = false;
    }
  }

  function clearProblem() {
    if (problem.value?.status !== 429) problem.value = null;
  }

  function reset() {
    booking.value = null;
    code.value = '';
    notice.value = null;
    closed.value = false;
    pendingKey = null;
    clearProblem();
  }

  function signOut() {
    reset();
    stopTicker();
    retrySeconds.value = 0;
    problem.value = null;
    me.value = null;
  }

  return {
    me,
    booking,
    problem,
    notice,
    pending,
    closed,
    retrySeconds,
    throttled,
    loadMe,
    lookup,
    enter,
    requestValidation,
    clearProblem,
    reset,
    signOut,
  };
});

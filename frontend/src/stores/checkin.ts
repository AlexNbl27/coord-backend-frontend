import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { apiClient } from '../services/apiClient';
import { actionFor, entryState, type CheckinBooking, type CheckinRole } from '../services/checkinRules';
import { earlyVerdict, fullVerdict, problemVerdict, validVerdict, type Verdict } from '../services/checkinVerdict';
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

export type ScanOutcome = 'busy' | 'ignored' | 'verdict' | 'check';

const CHECKIN_REQUEST = {
  skipRetry: true,
  skipOfflineTrigger: true,
  timeout: 8000,
  headers: { Accept: 'application/json, application/problem+json' },
};

// A scanner can read the same QR code twice in a row; only a deliberate rescan admits the next person.
export const RESCAN_GUARD_MS = 2000;

export const useCheckinStore = defineStore('checkin', () => {
  const me = ref<CheckinMe | null>(null);
  const booking = ref<CheckinBooking | null>(null);
  const code = ref('');
  const problem = ref<Problem | null>(null);
  const verdict = ref<(Verdict & { id: number }) | null>(null);
  const validationRequested = ref(false);
  const pending = ref(false);
  const retrySeconds = ref(0);

  let verdictId = 0;
  let retryKey: { bookingId: string; key: string } | null = null;
  let lastAdmitted: { code: string; at: number } | null = null;
  let ticker: ReturnType<typeof setInterval> | null = null;

  const throttled = computed(() => retrySeconds.value > 0);

  function show(next: Verdict) {
    verdictId += 1;
    verdict.value = { ...next, id: verdictId };
  }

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
        if (verdict.value?.kind === 'blocked') verdict.value = null;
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

  async function loadMe(): Promise<boolean> {
    try {
      const { data } = await apiClient.get<CheckinMe>('/api/checkin/me', CHECKIN_REQUEST);
      me.value = data;
      clearProblem();
      return true;
    } catch (err) {
      me.value = null;
      fail(err);
      return false;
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
      validationRequested.value = false;
      return true;
    } catch (err) {
      fail(err);
      return false;
    } finally {
      pending.value = false;
    }
  }

  async function scan(entryCode: string, now: () => number = Date.now): Promise<ScanOutcome> {
    if (pending.value || throttled.value) return 'busy';
    if (lastAdmitted && lastAdmitted.code === entryCode && now() - lastAdmitted.at < RESCAN_GUARD_MS) return 'ignored';
    verdict.value = null;

    if (!me.value && !(await loadMe())) {
      show(problemVerdict(problem.value!));
      return 'verdict';
    }
    if (!(await lookup(entryCode))) {
      show(problemVerdict(problem.value!));
      return 'verdict';
    }

    const current = booking.value!;
    const state = entryState(current, now());
    if (state === 'full') {
      show(fullVerdict(current));
      return 'verdict';
    }
    if (state === 'too-early') {
      show(earlyVerdict(current));
      return 'verdict';
    }
    if (current.requiresManagerCheck || actionFor(me.value!.role, current) !== 'enter') return 'check';

    await enter(now);
    return 'verdict';
  }

  async function enter(now: () => number = Date.now): Promise<void> {
    const current = booking.value;
    if (!current || pending.value || throttled.value) return;
    // A stray key press on the validate button while the green screen is up must not admit a second person.
    if (verdict.value?.kind === 'valid' || current.entries.used >= current.entries.total) return;
    const key = retryKey?.bookingId === current.id ? retryKey.key : crypto.randomUUID();
    retryKey = { bookingId: current.id, key };
    pending.value = true;
    try {
      const { data } = await apiClient.post<EntryResult>(
        `/api/checkin/bookings/${encodeURIComponent(current.id)}/entries`,
        { code: code.value },
        { ...CHECKIN_REQUEST, headers: { ...CHECKIN_REQUEST.headers, 'Idempotency-Key': key } },
      );
      retryKey = null;
      problem.value = null;
      current.entries.used = Math.min(current.entries.total, data.entryNumber);
      lastAdmitted = { code: code.value, at: now() };
      show(validVerdict(current, data.entryNumber));
    } catch (err) {
      const p = fail(err);
      if (p.status > 0 && p.status < 500) retryKey = null;
      if (p.type === '/errors/already-used') current.entries.used = current.entries.total;
      show(problemVerdict(p, current));
    } finally {
      pending.value = false;
    }
  }

  async function requestValidation(): Promise<void> {
    if (!booking.value || pending.value || throttled.value) return;
    pending.value = true;
    try {
      await apiClient.post(
        `/api/checkin/bookings/${encodeURIComponent(booking.value.id)}/validation-requests`,
        { code: code.value },
        CHECKIN_REQUEST,
      );
      problem.value = null;
      validationRequested.value = true;
    } catch (err) {
      show(problemVerdict(fail(err), booking.value));
    } finally {
      pending.value = false;
    }
  }

  function clearProblem() {
    if (problem.value?.status !== 429) problem.value = null;
  }

  function dismiss() {
    if (verdict.value?.kind !== 'blocked') verdict.value = null;
  }

  function reset() {
    booking.value = null;
    code.value = '';
    validationRequested.value = false;
    dismiss();
    clearProblem();
  }

  function signOut() {
    reset();
    stopTicker();
    retrySeconds.value = 0;
    problem.value = null;
    verdict.value = null;
    retryKey = null;
    lastAdmitted = null;
    me.value = null;
  }

  return {
    me,
    booking,
    problem,
    verdict,
    validationRequested,
    pending,
    retrySeconds,
    throttled,
    loadMe,
    lookup,
    scan,
    enter,
    requestValidation,
    clearProblem,
    dismiss,
    reset,
    signOut,
  };
});

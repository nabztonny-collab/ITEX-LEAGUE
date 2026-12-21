/**
 * Tracks cumulative active foreground usage time across sessions using localStorage.
 * Counts only while the app/tab is actively visible (never wall-clock time while closed or backgrounded),
 * with a leader-tab lease so multiple open browser tabs do not double-count.
 */

const ACTIVE_USAGE_MS_KEY = 'itex_active_usage_ms';
const REVIEW_STATE_KEY = 'itex_app_review_state';
const ACTIVE_LEADER_KEY = 'itex_active_usage_leader';

export const REVIEW_PROMPT_THRESHOLD_MS = 72 * 60 * 60 * 1000; // 72 active hours
const TICK_INTERVAL_MS = 10_000; // Flush every 10s
const MAX_SINGLE_TICK_MS = 15_000; // Guard against device sleep jumps
const LEADER_LEASE_MS = 25_000; // Another tab takes over if leader goes quiet
const FIRST_SNOOZE_MS = 24 * 60 * 60 * 1000; // 24 hours
const REPEAT_SNOOZE_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

export interface AppReviewState {
  status: 'pending' | 'submitted';
  submittedAt?: string;
  lastRating?: number;
  snoozedUntil?: number;
  dismissedCount?: number;
}

const TAB_ID = `tab-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;

function safeReadNumber(key: string): number {
  try {
    const raw = Number(window.localStorage.getItem(key) || '0');
    return Number.isFinite(raw) && raw > 0 ? raw : 0;
  } catch {
    return 0;
  }
}

export function getActiveUsageMs(): number {
  if (typeof window === 'undefined') return 0;
  return safeReadNumber(ACTIVE_USAGE_MS_KEY);
}

export function getActiveUsageHours(): number {
  return Math.floor(getActiveUsageMs() / (60 * 60 * 1000));
}

export function getAppReviewState(): AppReviewState {
  if (typeof window === 'undefined') return { status: 'pending', dismissedCount: 0 };
  try {
    const raw = window.localStorage.getItem(REVIEW_STATE_KEY);
    if (!raw) return { status: 'pending', dismissedCount: 0 };
    const parsed = JSON.parse(raw) as Partial<AppReviewState>;
    return {
      status: parsed.status === 'submitted' ? 'submitted' : 'pending',
      submittedAt: typeof parsed.submittedAt === 'string' ? parsed.submittedAt : undefined,
      lastRating: typeof parsed.lastRating === 'number' ? parsed.lastRating : undefined,
      snoozedUntil: typeof parsed.snoozedUntil === 'number' ? parsed.snoozedUntil : 0,
      dismissedCount: typeof parsed.dismissedCount === 'number' ? parsed.dismissedCount : 0,
    };
  } catch {
    return { status: 'pending', dismissedCount: 0 };
  }
}

function saveAppReviewState(next: AppReviewState): void {
  try {
    window.localStorage.setItem(REVIEW_STATE_KEY, JSON.stringify(next));
  } catch {
    // ignore storage errors
  }
}

export function markAppReviewSubmitted(rating: number): void {
  const prev = getAppReviewState();
  saveAppReviewState({
    ...prev,
    status: 'submitted',
    submittedAt: new Date().toISOString(),
    lastRating: rating,
    snoozedUntil: 0,
  });
}

export function snoozeAppReviewPrompt(): void {
  const prev = getAppReviewState();
  const nextDismissCount = (prev.dismissedCount || 0) + 1;
  const snoozeDuration = nextDismissCount >= 2 ? REPEAT_SNOOZE_MS : FIRST_SNOOZE_MS;
  saveAppReviewState({
    ...prev,
    status: prev.status === 'submitted' ? 'submitted' : 'pending',
    dismissedCount: nextDismissCount,
    snoozedUntil: Date.now() + snoozeDuration,
  });
}

export function shouldShowAppReviewPrompt(usageMs = getActiveUsageMs()): boolean {
  if (typeof window === 'undefined') return false;
  if (usageMs < REVIEW_PROMPT_THRESHOLD_MS) return false;
  const state = getAppReviewState();
  if (state.status === 'submitted') return false;
  if (state.snoozedUntil && Date.now() < state.snoozedUntil) return false;
  return true;
}

export function detectAppPlatform(): 'android' | 'pwa' | 'web' {
  if (typeof window === 'undefined') return 'web';
  try {
    if (window.ItexAndroid?.isNativeApp?.()) return 'android';
  } catch {
    // ignore bridge errors
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/ITEXLeagueApp/i.test(ua)) return 'android';
  if (
    window.matchMedia?.('(display-mode: standalone)').matches ||
    window.matchMedia?.('(display-mode: fullscreen)').matches ||
    (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true)
  ) {
    return 'pwa';
  }
  return 'web';
}

function claimLeaderLease(now: number): boolean {
  try {
    const raw = window.localStorage.getItem(ACTIVE_LEADER_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as { id?: string; expiresAt?: number };
      if (parsed.id && parsed.id !== TAB_ID && (parsed.expiresAt || 0) > now) {
        return false;
      }
    }
    window.localStorage.setItem(
      ACTIVE_LEADER_KEY,
      JSON.stringify({ id: TAB_ID, expiresAt: now + LEADER_LEASE_MS })
    );
    return true;
  } catch {
    return true;
  }
}

function releaseLeaderLease(): void {
  try {
    const raw = window.localStorage.getItem(ACTIVE_LEADER_KEY);
    if (!raw) return;
    const parsed = JSON.parse(raw) as { id?: string };
    if (parsed.id === TAB_ID) {
      window.localStorage.removeItem(ACTIVE_LEADER_KEY);
    }
  } catch {
    // ignore
  }
}

/**
 * Starts tracking active foreground usage time.
 * Invokes `onThresholdReached` whenever accumulated active usage reaches 72 hours
 * and the prompt has not been submitted or snoozed.
 */
export function startActiveUsageTracking(onThresholdReached: () => void): () => void {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return () => {};
  }

  let lastTickAt = document.visibilityState === 'visible' ? Date.now() : 0;
  let notifiedCurrentEligibleWindow = false;

  const flushActiveDelta = (resetAnchor: boolean) => {
    const now = Date.now();
    if (lastTickAt > 0 && document.visibilityState === 'visible') {
      const rawDelta = now - lastTickAt;
      const clampedDelta = Math.max(0, Math.min(rawDelta, MAX_SINGLE_TICK_MS));
      if (clampedDelta > 0 && claimLeaderLease(now)) {
        const nextTotal = safeReadNumber(ACTIVE_USAGE_MS_KEY) + clampedDelta;
        try {
          window.localStorage.setItem(ACTIVE_USAGE_MS_KEY, String(nextTotal));
        } catch {
          // ignore quota errors
        }
        if (!notifiedCurrentEligibleWindow && shouldShowAppReviewPrompt(nextTotal)) {
          notifiedCurrentEligibleWindow = true;
          onThresholdReached();
        }
      }
    }
    lastTickAt = resetAnchor && document.visibilityState === 'visible' ? now : 0;
  };

  // Immediate check on startup in case the user already crossed 72h in a prior session.
  if (shouldShowAppReviewPrompt()) {
    notifiedCurrentEligibleWindow = true;
    onThresholdReached();
  }

  const timer = window.setInterval(() => {
    if (document.visibilityState === 'visible') {
      flushActiveDelta(true);
    }
  }, TICK_INTERVAL_MS);

  const handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      lastTickAt = Date.now();
      claimLeaderLease(lastTickAt);
      if (!notifiedCurrentEligibleWindow && shouldShowAppReviewPrompt()) {
        notifiedCurrentEligibleWindow = true;
        onThresholdReached();
      }
    } else {
      flushActiveDelta(false);
      releaseLeaderLease();
    }
  };

  const handlePageHide = () => {
    flushActiveDelta(false);
    releaseLeaderLease();
  };

  const handleStorage = (e: StorageEvent) => {
    if (e.key === REVIEW_STATE_KEY) {
      const next = getAppReviewState();
      if (next.status === 'submitted' || (next.snoozedUntil && Date.now() < next.snoozedUntil)) {
        notifiedCurrentEligibleWindow = true;
      } else if (shouldShowAppReviewPrompt()) {
        notifiedCurrentEligibleWindow = true;
        onThresholdReached();
      }
    }
  };

  document.addEventListener('visibilitychange', handleVisibilityChange);
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('beforeunload', handlePageHide);
  window.addEventListener('storage', handleStorage);

  return () => {
    flushActiveDelta(false);
    releaseLeaderLease();
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('beforeunload', handlePageHide);
    window.removeEventListener('storage', handleStorage);
  };
}

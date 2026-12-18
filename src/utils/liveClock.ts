import { useEffect, useState } from 'react';
import type { FixtureItem } from '../types/league.ts';

/**
 * Computes the live match minute from server-authoritative base minute + kickoff/resume timestamp,
 * respecting each fixture's configurable half duration (default 45 mins per half).
 */
export function getDisplayLiveMinute(
  fixture: Pick<
    FixtureItem,
    | 'status'
    | 'liveMinute'
    | 'liveBaseMinute'
    | 'liveClockStartedAt'
    | 'livePeriod'
    | 'addedTimeFirstHalf'
    | 'addedTimeSecondHalf'
    | 'halfDurationMinutes'
  >
): number {
  const halfDur = Math.max(5, Math.min(60, fixture.halfDurationMinutes || 45));
  const fullDur = halfDur * 2;
  if (fixture.status !== 'live') {
    return fixture.liveMinute ?? 0;
  }
  const base = fixture.liveBaseMinute ?? fixture.liveMinute ?? 1;
  if (!fixture.liveClockStartedAt) {
    return base;
  }
  const startedMs = new Date(fixture.liveClockStartedAt).getTime();
  if (!Number.isFinite(startedMs)) {
    return base;
  }
  const elapsedMins = Math.max(0, Math.floor((Date.now() - startedMs) / 60000));
  const raw = base + elapsedMins;
  if (fixture.livePeriod === '1st Half') {
    const cap = halfDur + Math.max(0, fixture.addedTimeFirstHalf || 0);
    return fixture.addedTimeFirstHalf ? Math.min(cap, raw) : Math.min(halfDur + 15, raw);
  }
  if (fixture.livePeriod === '2nd Half' || fixture.livePeriod === 'Added Time') {
    const cap = fullDur + Math.max(0, fixture.addedTimeSecondHalf || 0);
    return fixture.addedTimeSecondHalf ? Math.min(cap, raw) : Math.min(fullDur + 40, raw);
  }
  return Math.min(fullDur + 40, raw);
}

export function formatLiveClockBadge(
  fixture: Pick<
    FixtureItem,
    | 'status'
    | 'liveMinute'
    | 'liveBaseMinute'
    | 'liveClockStartedAt'
    | 'livePeriod'
    | 'addedTimeFirstHalf'
    | 'addedTimeSecondHalf'
    | 'halfDurationMinutes'
  >
): string {
  if (fixture.status !== 'live') return '';
  if (fixture.livePeriod === 'Half Time') return 'HT';
  const halfDur = Math.max(5, Math.min(60, fixture.halfDurationMinutes || 45));
  const fullDur = halfDur * 2;
  const min = getDisplayLiveMinute(fixture);
  if (fixture.livePeriod === '1st Half' && min > halfDur) {
    return `${halfDur}+${min - halfDur}'`;
  }
  if ((fixture.livePeriod === '2nd Half' || fixture.livePeriod === 'Added Time') && min > fullDur) {
    return `${fullDur}+${min - fullDur}'`;
  }
  return `${min}'`;
}

/**
 * Triggers lightweight UI re-renders while any live match has a running clock.
 */
export function useLiveClockTick(active: boolean): number {
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!active) return;
    const id = window.setInterval(() => {
      setTick((t) => (t + 1) % 100000);
    }, 5000);
    return () => window.clearInterval(id);
  }, [active]);

  return tick;
}

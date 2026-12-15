import { useEffect, useState } from 'react';
import type { FixtureItem } from '../types/league.ts';

/**
 * Computes the live match minute from server-authoritative base minute + kickoff/resume timestamp.
 */
export function getDisplayLiveMinute(
  fixture: Pick<FixtureItem, 'status' | 'liveMinute' | 'liveBaseMinute' | 'liveClockStartedAt' | 'livePeriod'>
): number {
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
  return Math.min(130, base + elapsedMins);
}

export function formatLiveClockBadge(
  fixture: Pick<FixtureItem, 'status' | 'liveMinute' | 'liveBaseMinute' | 'liveClockStartedAt' | 'livePeriod'>
): string {
  if (fixture.status !== 'live') return '';
  if (fixture.livePeriod === 'Half Time') return 'HT';
  const min = getDisplayLiveMinute(fixture);
  if (fixture.livePeriod === '1st Half' && min > 45) {
    return `45+${min - 45}'`;
  }
  if ((fixture.livePeriod === '2nd Half' || fixture.livePeriod === 'Added Time') && min > 90) {
    return `90+${min - 90}'`;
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

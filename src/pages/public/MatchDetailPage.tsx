import { useCallback, useEffect, useState } from 'react';
import {
  Award,
  ChevronLeft,
  Clock,
  FileText,
  MapPin,
  Radio,
  RefreshCw,
  Shield,
  Users,
} from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { MatchChatPanel } from '../../components/MatchChatPanel.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { PlayerAvatar } from '../../components/PlayerAvatar.tsx';
import { TacticalLineupPitch } from '../../components/TacticalLineupPitch.tsx';
import {
  CornerFlagIcon,
  FootballBallIcon,
  FootballBootIcon,
  GloveSaveIcon,
  ModernTrophyIcon,
  PenaltyMissedIcon,
  PenaltyScoredIcon,
  RedCardIcon,
  SecondYellowCardIcon,
  YellowCardIcon,
} from '../../components/MatchEventIcons.tsx';
import type {
  FixtureItem,
  MatchCommentaryItem,
  MatchEventItem,
  MatchLineupPlayer,
  MatchLineups,
  MatchStats,
  PlayerItem,
  StandingRow,
  TeamSummary,
} from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, getDisplayLiveMinute, useLiveClockTick } from '../../utils/liveClock.ts';
import {
  formatEventMinuteCore,
  formatLineupPlayerName,
  formatStageLabel,
  formatSummaryEventMinute,
  getPositionShortCode,
  isFirstHalfEvent,
  resolveShortJerseyName,
  sortCommentaryNewestFirst,
} from '../../utils/matchHelpers.ts';

interface MatchDetailPayload {
  match: FixtureItem;
  result: {
    homeGoals: number;
    awayGoals: number;
    halfTimeHome: number | null;
    halfTimeAway: number | null;
    attendance: number | null;
    referee: string;
    matchReport: string;
    status?: string;
  } | null;
  stats: MatchStats | null;
  lineups: MatchLineups | null;
  commentary: MatchCommentaryItem[];
  motmPlayer: PlayerItem | null;
  events: MatchEventItem[];
  standings: StandingRow[];
  hasLiveTableAdjustments?: boolean;
  headToHead: FixtureItem[];
  chatCount?: number;
}

type MatchTab = 'summary' | 'lineups' | 'stats' | 'commentary' | 'chat' | 'standings' | 'h2h';

interface MatchDetailPageProps {
  matchId: number;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

function SubArrowsIcon() {
  return (
    <svg viewBox="0 0 20 20" className="w-4 h-4 shrink-0" aria-hidden="true">
      <path d="M4 7h8V4.5L16.5 8 12 11.5V9H4V7z" fill="#22C55E" />
      <path d="M16 13H8v2.5L3.5 12 8 8.5V11h8v2z" fill="#EF4444" />
    </svg>
  );
}

const ALLOWED_MATCH_TABS: MatchTab[] = [
  'summary',
  'lineups',
  'stats',
  'commentary',
  'chat',
  'standings',
  'h2h',
];

function parseTabFromUrl(): MatchTab {
  if (typeof window === 'undefined') return 'summary';
  const raw = new URLSearchParams(window.location.search).get('tab');
  return raw && ALLOWED_MATCH_TABS.includes(raw as MatchTab) ? (raw as MatchTab) : 'summary';
}

export function MatchDetailPage({ matchId, onNavigate, syncVersion }: MatchDetailPageProps) {
  const [data, setData] = useState<MatchDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [activeTab, setActiveTab] = useState<MatchTab>(() => parseTabFromUrl());
  const [chatCount, setChatCount] = useState<number>(0);
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  const selectTab = useCallback(
    (nextTab: MatchTab) => {
      if (nextTab === activeTab) return;
      const url = new URL(window.location.href);
      if (nextTab === 'summary') {
        url.searchParams.delete('tab');
      } else {
        url.searchParams.set('tab', nextTab);
      }
      const nextFull = `${url.pathname}${url.search}`;
      const currentFull = `${window.location.pathname}${window.location.search}`;
      if (nextFull !== currentFull) {
        const currentDepth = Number((window.history.state as { itexDepth?: number } | null)?.itexDepth || 0);
        window.history.pushState({ itexDepth: currentDepth + 1 }, '', nextFull);
      }
      setActiveTab(nextTab);
    },
    [activeTab]
  );

  useEffect(() => {
    setActiveTab(parseTabFromUrl());
  }, [matchId]);

  useEffect(() => {
    const onPop = () => {
      setActiveTab(parseTabFromUrl());
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const fetchMatch = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await fetch(`/api/public/matches/${matchId}`, { cache: 'no-store' });
        if (res.ok) {
          const json = (await res.json()) as MatchDetailPayload;
          setData(json);
          if (typeof json.chatCount === 'number') {
            setChatCount(json.chatCount);
          }
          setLastUpdated(
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
        } else if (!data) {
          setData(null);
        }
      } catch {
        // Keep previously loaded match center visible on transient network blips
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [matchId]
  );

  useEffect(() => {
    setLoading((prev) => (!data || data.match.id !== matchId ? true : prev));
    void fetchMatch(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fetchMatch, syncVersion]);

  useLiveClockTick(Boolean(data?.match?.status === 'live' && data?.match?.liveClockRunning));

  // Keep live match center synced every 8s and on tab focus so ended matches stop immediately
  useEffect(() => {
    const onFocus = () => void fetchMatch(false);
    window.addEventListener('focus', onFocus);
    let intervalId: number | undefined;
    if (data?.match?.status === 'live') {
      intervalId = window.setInterval(() => {
        void fetchMatch(false);
      }, 8000);
    }
    return () => {
      window.removeEventListener('focus', onFocus);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, [data?.match?.status, fetchMatch]);

  if (loading && !data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="h-56 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
        <div className="h-12 rounded-xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">Match record not found.</p>
        <button
          type="button"
          onClick={() => onNavigate('/fixtures')}
          className="px-4 py-2 rounded-xl bg-[#1D6FF2] text-white text-sm font-semibold"
        >
          Back to Fixtures
        </button>
      </div>
    );
  }

  const { match, result, stats, lineups, commentary, motmPlayer, events, standings, headToHead } =
    data;
  const isCompleted = match.status === 'full_time';
  const isLive = match.status === 'live';

  const homeScoreVal = result?.homeGoals ?? match.homeScore ?? 0;
  const awayScoreVal = result?.awayGoals ?? match.awayScore ?? 0;
  const hasHalfTime =
    result !== null &&
    result.halfTimeHome !== null &&
    result.halfTimeHome !== undefined &&
    result.halfTimeAway !== null &&
    result.halfTimeAway !== undefined;

  const htHome = hasHalfTime ? Number(result!.halfTimeHome) : null;
  const htAway = hasHalfTime ? Number(result!.halfTimeAway) : null;
  const shHome = htHome !== null ? Math.max(0, homeScoreVal - htHome) : null;
  const shAway = htAway !== null ? Math.max(0, awayScoreVal - htAway) : null;

  const summaryHighlightTypes = new Set([
    'goal',
    'penalty_goal',
    'penalty_missed',
    'own_goal',
    'yellow_card',
    'second_yellow',
    'red_card',
    'substitution',
    'corner',
    'save',
  ]);

  const halfDur = Math.max(5, Math.min(60, match.halfDurationMinutes || 45));
  const highlightEvents = events.filter((ev) => summaryHighlightTypes.has(ev.eventType));
  const firstHalfEvents = highlightEvents
    .filter((ev) => isFirstHalfEvent(ev, halfDur))
    .sort((a, b) => b.minute - a.minute || b.id - a.id);
  const secondHalfEvents = highlightEvents
    .filter((ev) => !isFirstHalfEvent(ev, halfDur))
    .sort((a, b) => b.minute - a.minute || b.id - a.id);

  const liveClockMinute = getDisplayLiveMinute(match);
  const liveClockBadge = formatLiveClockBadge(match);

  const showSecondHalfSection =
    secondHalfEvents.length > 0 ||
    isCompleted ||
    (isLive &&
      (liveClockMinute > halfDur ||
        match.livePeriod === '2nd Half' ||
        match.livePeriod === 'Added Time'));

  const teamShort = (teamId: number) =>
    teamId === match.homeTeamId
      ? match.homeTeam?.shortName || 'HOME'
      : match.awayTeam?.shortName || 'AWAY';

  const h2hSummary = headToHead.reduce(
    (acc, h) => {
      const hs = h.homeScore ?? 0;
      const as = h.awayScore ?? 0;
      const matchHomeGoals = h.homeTeamId === match.homeTeamId ? hs : as;
      const matchAwayGoals = h.homeTeamId === match.homeTeamId ? as : hs;
      if (matchHomeGoals > matchAwayGoals) acc.homeWins += 1;
      else if (matchAwayGoals > matchHomeGoals) acc.awayWins += 1;
      else acc.draws += 1;
      return acc;
    },
    { homeWins: 0, draws: 0, awayWins: 0 }
  );

  const playerEventBadges = (pl: MatchLineupPlayer, teamId: number) => {
    const names = new Set(
      [
        pl.name.trim().toLowerCase(),
        (pl.jerseyName || '').trim().toLowerCase(),
        resolveShortJerseyName(pl.name, pl.jerseyName).trim().toLowerCase(),
      ].filter(Boolean)
    );
    const pId = pl.playerId && pl.playerId > 0 ? pl.playerId : null;
    return events.filter((ev) => {
      if (ev.teamId !== teamId) return false;
      const primaryMatch =
        pId && ev.playerId && ev.playerId > 0
          ? ev.playerId === pId
          : Boolean(
              ((ev.playerName || '').trim() && names.has((ev.playerName || '').trim().toLowerCase())) ||
                ((ev.playerJerseyName || '').trim() && names.has((ev.playerJerseyName || '').trim().toLowerCase()))
            );
      const assistMatch =
        pId && ev.assistPlayerId && ev.assistPlayerId > 0
          ? ev.assistPlayerId === pId
          : Boolean(
              ((ev.assistPlayerName || '').trim() && names.has((ev.assistPlayerName || '').trim().toLowerCase())) ||
                ((ev.assistJerseyName || '').trim() && names.has((ev.assistJerseyName || '').trim().toLowerCase()))
            );
      return primaryMatch || assistMatch;
    });
  };

  const renderEventRow = (ev: MatchEventItem) => {
    const shortCode = teamShort(ev.teamId);
    const minuteDisplay = formatEventMinuteCore(ev);

    if (ev.eventType === 'substitution') {
      const subInJersey = resolveShortJerseyName(ev.playerName, ev.playerJerseyName) || 'Sub On';
      const subOutJersey = resolveShortJerseyName(ev.assistPlayerName, ev.assistJerseyName);
      const subBadgeLabel =
        ev.subReason === 'injury'
          ? 'Injury Sub'
          : ev.subReason === 'tactical'
            ? 'Tactical Sub'
            : 'Sub';
      const subBadgeClass =
        ev.subReason === 'injury'
          ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300 border-rose-500/30'
          : ev.subReason === 'tactical'
            ? 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30'
            : 'bg-slate-100 dark:bg-[#071428] text-slate-500 dark:text-slate-400 border-slate-200 dark:border-[#1E3A6B]';
      return (
        <div
          key={ev.id}
          className="py-2.5 px-2.5 sm:px-3 flex items-center justify-between gap-1.5 sm:gap-2 text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-[#0B1E3D]"
        >
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0">
            <span className="font-mono-tabular font-bold text-slate-600 dark:text-slate-300 w-9 sm:w-10 shrink-0">
              {minuteDisplay}
            </span>
            <SubArrowsIcon />
            <p className="text-slate-900 dark:text-white truncate">
              <span className="font-semibold">{subInJersey}</span>
              {subOutJersey && (
                <span className="text-slate-500 dark:text-slate-300 font-normal"> ({subOutJersey})</span>
              )}{' '}
              <span className="text-[11px] sm:text-xs font-bold text-[#1D6FF2] dark:text-[#60A5FA]">
                [{shortCode}]
              </span>
            </p>
          </div>
          <span className={`px-2 py-0.5 rounded border text-[10px] font-bold shrink-0 ${subBadgeClass}`}>
            {subBadgeLabel}
          </span>
        </div>
      );
    }

    if (
      ev.eventType === 'yellow_card' ||
      ev.eventType === 'second_yellow' ||
      ev.eventType === 'red_card'
    ) {
      const cardLabel =
        ev.eventType === 'yellow_card'
          ? 'Yellow Card'
          : ev.eventType === 'second_yellow'
            ? '2nd Yellow / Red'
            : ev.dismissalReason === 'violent_conduct'
              ? 'Red Card (Violent Conduct)'
              : 'Red Card';
      return (
        <div
          key={ev.id}
          className="py-2.5 px-2.5 sm:px-3 flex items-center justify-between gap-2 text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-[#0B1E3D]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-tabular font-bold text-slate-600 dark:text-slate-300 w-10 sm:w-12 shrink-0">
              {minuteDisplay}
            </span>
            {ev.eventType === 'yellow_card' ? (
              <YellowCardIcon className="w-4 h-4" />
            ) : ev.eventType === 'second_yellow' ? (
              <SecondYellowCardIcon className="w-4 h-4" />
            ) : (
              <RedCardIcon className="w-4 h-4" />
            )}
            <p className="text-slate-900 dark:text-white truncate">
              <span className="font-semibold">
                {ev.playerId ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/player/${ev.playerId}`)}
                    className="hover:underline text-left"
                  >
                    {resolveShortJerseyName(ev.playerName, ev.playerJerseyName) || 'Player'}
                  </button>
                ) : (
                  resolveShortJerseyName(ev.playerName, ev.playerJerseyName) || 'Player'
                )}
              </span>{' '}
              <span className="text-xs font-bold text-[#1D6FF2] dark:text-[#60A5FA]">[{shortCode}]</span>
            </p>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
            {cardLabel}
          </span>
        </div>
      );
    }

    if (ev.eventType === 'corner' || ev.eventType === 'save') {
      const isCorner = ev.eventType === 'corner';
      const keeperJersey = resolveShortJerseyName(ev.playerName || 'Goalkeeper', ev.playerJerseyName);
      return (
        <div
          key={ev.id}
          className="py-2.5 px-2.5 sm:px-3 flex items-center justify-between gap-2 text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-[#0B1E3D]"
        >
          <div className="flex items-center gap-2 min-w-0">
            <span className="font-mono-tabular font-bold text-slate-600 dark:text-slate-300 w-10 sm:w-12 shrink-0">
              {minuteDisplay}
            </span>
            {isCorner ? <CornerFlagIcon className="w-4 h-4" /> : <GloveSaveIcon className="w-4 h-4" />}
            <p className="text-slate-900 dark:text-white truncate">
              <span className="font-semibold">
                {isCorner ? (
                  'Corner Kick'
                ) : ev.playerId ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/player/${ev.playerId}`)}
                    className="hover:underline text-left"
                  >
                    {keeperJersey}
                  </button>
                ) : (
                  keeperJersey
                )}
              </span>{' '}
              <span className="text-xs font-bold text-[#1D6FF2] dark:text-[#60A5FA]">[{shortCode}]</span>
            </p>
          </div>
          <span className="text-[11px] text-slate-500 dark:text-slate-400 shrink-0 hidden sm:inline">
            {isCorner ? 'Corner' : 'GK Save'}
          </span>
        </div>
      );
    }

    const isPenalty = ev.eventType === 'penalty_goal';
    const isPenMissed = ev.eventType === 'penalty_missed';
    const isOwn = ev.eventType === 'own_goal';
    return (
      <div
        key={ev.id}
        className="py-2.5 px-2.5 sm:px-3 flex items-center justify-between gap-2 text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-[#0B1E3D]"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span
            className={`font-mono-tabular font-bold w-10 sm:w-12 shrink-0 ${
              isPenMissed ? 'text-red-600 dark:text-red-400' : 'text-[#B45309] dark:text-[#F5C518]'
            }`}
          >
            {minuteDisplay}
          </span>
          {isPenalty ? (
            <PenaltyScoredIcon className="w-7 h-4" />
          ) : isPenMissed ? (
            <PenaltyMissedIcon className="w-7 h-4" />
          ) : (
            <FootballBallIcon ownGoal={isOwn} className="w-4 h-4" />
          )}
          <div className="min-w-0">
            <p className="text-slate-900 dark:text-white truncate">
              <span className="font-bold">
                {ev.playerId ? (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/player/${ev.playerId}`)}
                    className="hover:underline text-left"
                  >
                    {resolveShortJerseyName(ev.playerName, ev.playerJerseyName) || 'Player'}
                  </button>
                ) : (
                  resolveShortJerseyName(ev.playerName, ev.playerJerseyName) || 'Player'
                )}
              </span>
              {isPenalty && (
                <span className="text-emerald-700 dark:text-emerald-300 font-semibold"> (Penalty)</span>
              )}
              {isPenMissed && (
                <span className="text-red-600 dark:text-red-300 font-semibold"> (Missed penalty)</span>
              )}
              {isOwn && (
                <span className="text-pink-600 dark:text-pink-300 font-semibold"> (Own goal)</span>
              )}{' '}
              <span className="text-xs font-bold text-[#1D6FF2] dark:text-[#60A5FA]">[{shortCode}]</span>
            </p>
            {ev.assistPlayerName && !isOwn && !isPenMissed && (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 truncate max-w-full">
                <FootballBootIcon className="w-3.5 h-3.5" />
                <span className="truncate">
                  {resolveShortJerseyName(ev.assistPlayerName, ev.assistJerseyName)} ({minuteDisplay})
                </span>
              </p>
            )}
          </div>
        </div>
        <span
          className={`text-[11px] font-semibold shrink-0 hidden sm:inline ${
            isPenMissed
              ? 'text-red-600 dark:text-red-400'
              : isOwn
                ? 'text-pink-600 dark:text-pink-400'
                : 'text-emerald-700 dark:text-emerald-400'
          }`}
        >
          {isPenalty ? 'Penalty' : isPenMissed ? 'Missed Pen' : isOwn ? 'Own Goal' : 'Goal'}
        </span>
      </div>
    );
  };

  const renderLineupList = (
    playersList: MatchLineupPlayer[],
    teamId: number,
    emptyText: string
  ) => {
    if (!playersList || playersList.length === 0) {
      return <p className="text-xs text-slate-500 dark:text-slate-400 py-2">{emptyText}</p>;
    }
    return (
      <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
        {playersList.map((pl, idx) => {
          const evs = playerEventBadges(pl, teamId);
          const plNames = new Set(
            [
              pl.name.trim().toLowerCase(),
              (pl.jerseyName || '').trim().toLowerCase(),
              resolveShortJerseyName(pl.name, pl.jerseyName).trim().toLowerCase(),
            ].filter(Boolean)
          );
          const plId = pl.playerId && pl.playerId > 0 ? pl.playerId : null;
          return (
            <div
              key={`${pl.name}-${idx}`}
              className="py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518] w-6 text-right shrink-0">
                  {pl.shirtNumber ?? '-'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] text-slate-700 dark:text-slate-300 w-10 text-center shrink-0">
                  {getPositionShortCode(pl.position)}
                </span>
                <span className="font-semibold text-slate-900 dark:text-white truncate">
                  {pl.playerId ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(`/player/${pl.playerId}`)}
                      className="hover:underline text-left"
                    >
                      {formatLineupPlayerName(pl.name, pl.jerseyName)}
                    </button>
                  ) : (
                    formatLineupPlayerName(pl.name, pl.jerseyName)
                  )}
                  {pl.isCaptain && <span className="text-[#B45309] dark:text-[#F5C518] ml-1 font-black">(C)</span>}
                </span>
              </div>
              {evs.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {evs.map((e) => {
                    const minLabel = formatEventMinuteCore(e);
                    const pMatches =
                      plId && e.playerId && e.playerId > 0
                        ? e.playerId === plId
                        : plNames.has((e.playerName || '').trim().toLowerCase()) ||
                          plNames.has((e.playerJerseyName || '').trim().toLowerCase());
                    const aMatches =
                      plId && e.assistPlayerId && e.assistPlayerId > 0
                        ? e.assistPlayerId === plId
                        : plNames.has((e.assistPlayerName || '').trim().toLowerCase()) ||
                          plNames.has((e.assistJerseyName || '').trim().toLowerCase());
                    const isSubOn = e.eventType === 'substitution' && pMatches;
                    const isSubOff = e.eventType === 'substitution' && aMatches;
                    const isAssist = e.eventType !== 'substitution' && aMatches;
                    if (isAssist) {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-1 text-[10px] text-[#60A5FA] font-mono-tabular"
                          title={`Assist ${minLabel}`}
                        >
                          <FootballBootIcon className="w-3.5 h-3.5" />
                          {minLabel}
                        </span>
                      );
                    }
                    if (isSubOn) {
                      return (
                        <span
                          key={e.id}
                          className="text-[10px] text-emerald-400 font-mono-tabular"
                          title={`Subbed On ${minLabel}`}
                        >
                          ↑{minLabel}
                        </span>
                      );
                    }
                    if (isSubOff) {
                      return (
                        <span
                          key={e.id}
                          className="text-[10px] text-red-400 font-mono-tabular"
                          title={`Subbed Off ${minLabel}`}
                        >
                          ↓{minLabel}
                        </span>
                      );
                    }
                    if (e.eventType === 'yellow_card') {
                      return <YellowCardIcon key={e.id} className="w-3.5 h-3.5" title={`Yellow Card ${minLabel}`} />;
                    }
                    if (e.eventType === 'second_yellow') {
                      return <SecondYellowCardIcon key={e.id} className="w-3.5 h-3.5" title={`Second Yellow ${minLabel}`} />;
                    }
                    if (e.eventType === 'red_card') {
                      return <RedCardIcon key={e.id} className="w-3.5 h-3.5" title={`Red Card ${minLabel}`} />;
                    }
                    if (e.eventType === 'save') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-sky-300 font-mono-tabular"
                          title={`Save ${minLabel}`}
                        >
                          <GloveSaveIcon className="w-3.5 h-3.5" />
                          {minLabel}
                        </span>
                      );
                    }
                    if (e.eventType === 'penalty_goal') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-mono-tabular"
                          title={`Penalty Scored ${minLabel}`}
                        >
                          <PenaltyScoredIcon className="w-6 h-3.5" />
                          {minLabel}
                        </span>
                      );
                    }
                    if (e.eventType === 'penalty_missed') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-red-300 font-mono-tabular"
                          title={`Penalty Missed ${minLabel}`}
                        >
                          <PenaltyMissedIcon className="w-6 h-3.5" />
                          {minLabel}
                        </span>
                      );
                    }
                    if (e.eventType === 'goal' || e.eventType === 'own_goal') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-mono-tabular"
                          title={`${e.eventType === 'own_goal' ? 'Own Goal' : 'Goal'} ${minLabel}`}
                        >
                          <FootballBallIcon ownGoal={e.eventType === 'own_goal'} className="w-3.5 h-3.5" />
                          {minLabel}
                        </span>
                      );
                    }
                    return null;
                  })}
                </div>
              )}
            </div>
          );
        })}
      </div>
    );
  };

  const statRows: Array<{ label: string; home: number; away: number; suffix?: string }> = stats
    ? [
        { label: 'Ball Possession', home: stats.possessionHome, away: stats.possessionAway, suffix: '%' },
        { label: 'Total Shots', home: stats.shotsHome, away: stats.shotsAway },
        { label: 'Shots on Target', home: stats.shotsOnTargetHome, away: stats.shotsOnTargetAway },
        { label: 'Corner Kicks', home: stats.cornersHome, away: stats.cornersAway },
        { label: 'Throw-ins', home: stats.throwInsHome ?? 0, away: stats.throwInsAway ?? 0 },
        { label: 'Free Kicks', home: stats.freeKicksHome ?? 0, away: stats.freeKicksAway ?? 0 },
        { label: 'Goal Kicks', home: stats.goalKicksHome ?? 0, away: stats.goalKicksAway ?? 0 },
        { label: 'Fouls', home: stats.foulsHome, away: stats.foulsAway },
        { label: 'Offsides', home: stats.offsidesHome, away: stats.offsidesAway },
        { label: 'Goalkeeper Saves', home: stats.savesHome, away: stats.savesAway },
        {
          label: 'Yellow Cards',
          home: stats.yellowCardsHome ?? 0,
          away: stats.yellowCardsAway ?? 0,
        },
        {
          label: 'Red Cards',
          home: stats.redCardsHome ?? 0,
          away: stats.redCardsAway ?? 0,
        },
      ]
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-7 space-y-4">
      {/* Top Action Bar: Back + Refresh Now */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => {
            const depth = Number((window.history.state as { itexDepth?: number } | null)?.itexDepth || 0);
            if (depth > 0) {
              window.history.back();
              return;
            }
            onNavigate(isCompleted ? '/results' : '/fixtures');
          }}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-semibold min-h-[36px]"
        >
          <ChevronLeft className="w-4 h-4" />
          {activeTab !== 'summary'
            ? 'Back to Match Details'
            : Number((window.history.state as { itexDepth?: number } | null)?.itexDepth || 0) > 0
              ? 'Back'
              : `Back to ${isCompleted ? 'Results' : 'Fixtures'}`}
        </button>

        <div className="flex items-center gap-2.5">
          {lastUpdated && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-tabular hidden sm:inline">
              Updated {lastUpdated}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchMatch(true)}
            disabled={refreshing}
            className="min-h-[36px] px-3 rounded-lg bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] hover:border-[#1D6FF2] text-[#1D6FF2] dark:text-[#60A5FA] hover:text-slate-900 dark:hover:text-white text-xs font-bold tracking-wide inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            REFRESH NOW
          </button>
        </div>
      </div>

      {/* Flashscore-Inspired ITEX Match Header & Scoreboard */}
      <section className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-[#1B335C] bg-[#0A1A36]">
        <img
          src="/assets/hero/itex_match_backdrop_1797172072901.jpg"
          alt="Stadium matchday backdrop"
          decoding="async"
          referrerPolicy="no-referrer"
          className="w-full h-64 sm:h-72 object-cover"
        />
        <div className="absolute inset-0 bg-[#071428]/82" />
        <div className="absolute inset-0 p-4 sm:p-7 flex flex-col justify-between items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-[#F5C518] tracking-wide">
            <span>
              {match.seasonName} · {formatStageLabel(match.stage, match.matchweek)}
              {match.groupName ? ` · ${match.groupName}` : ''}
              {match.halfDurationMinutes && match.halfDurationMinutes !== 45
                ? ` · ${match.halfDurationMinutes}m halves`
                : ''}
            </span>
            {isLive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF0000] text-white text-[11px] font-extrabold font-mono-tabular shadow-sm">
                <Radio className="w-3 h-3 animate-pulse text-white" />
                LIVE {liveClockBadge}
              </span>
            )}
          </div>

          <div className="w-full grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:gap-x-6 gap-y-2">
            <div className="flex justify-center min-w-0">
              <button
                type="button"
                onClick={() =>
                  match.homeTeam && setSelectedClub({ team: match.homeTeam, seasonId: match.seasonId })
                }
                title="View club Last 5 form"
                className="group cursor-pointer rounded-full shrink-0"
              >
                <TeamBadge
                  name={match.homeTeam?.name ?? 'Home'}
                  shortName={match.homeTeam?.shortName}
                  badgeUrl={match.homeTeam?.badgeUrl}
                  primaryColor={match.homeTeam?.primaryColor}
                  secondaryColor={match.homeTeam?.secondaryColor}
                  redCardsCount={match.redCardsHome}
                  size={56}
                  zoomable
                />
              </button>
            </div>

            <div className="flex flex-col items-center gap-1.5 px-1 shrink-0 whitespace-nowrap">
              {isCompleted || isLive ? (
                <>
                  <div className="font-mono-tabular text-[clamp(1.75rem,7vw,3rem)] font-extrabold text-white tracking-tight leading-none whitespace-nowrap">
                    {homeScoreVal} - {awayScoreVal}
                  </div>
                  {hasHalfTime && (
                    <div className="font-mono-tabular text-[11px] sm:text-xs font-semibold text-slate-300 whitespace-nowrap">
                      ({htHome}-{htAway}
                      {showSecondHalfSection && shHome !== null && shAway !== null
                        ? `, ${shHome}-${shAway}`
                        : ''}
                      )
                    </div>
                  )}
                  {match.penaltiesHomeScore !== null &&
                    match.penaltiesHomeScore !== undefined &&
                    match.penaltiesAwayScore !== null &&
                    match.penaltiesAwayScore !== undefined && (
                      <div className="px-2.5 py-0.5 rounded-full bg-[#F5C518]/20 border border-[#F5C518]/60 font-mono-tabular text-[11px] sm:text-xs font-extrabold text-[#F5C518] whitespace-nowrap">
                        Pens: {match.penaltiesHomeScore} - {match.penaltiesAwayScore}
                      </div>
                    )}
                </>
              ) : (
                <div className="font-mono-tabular text-[clamp(1.35rem,5vw,1.875rem)] font-extrabold text-[#F5C518] whitespace-nowrap">
                  {match.kickoffTime}
                </div>
              )}

              {!isLive && (
                <span
                  className={`px-3 py-1 rounded-lg text-[11px] sm:text-xs font-bold font-mono-tabular whitespace-nowrap ${
                    isCompleted
                      ? 'bg-[#1D6FF2] text-white'
                      : 'bg-[#0E2242] border border-[#2B4E8A] text-slate-200'
                  }`}
                >
                  {isCompleted
                    ? match.extraTimeEnabled
                      ? 'Finished · AET'
                      : 'Finished'
                    : statusLabel(match.status)}
                </span>
              )}
            </div>

            <div className="flex justify-center min-w-0">
              <button
                type="button"
                onClick={() =>
                  match.awayTeam && setSelectedClub({ team: match.awayTeam, seasonId: match.seasonId })
                }
                title="View club Last 5 form"
                className="group cursor-pointer rounded-full shrink-0"
              >
                <TeamBadge
                  name={match.awayTeam?.name ?? 'Away'}
                  shortName={match.awayTeam?.shortName}
                  badgeUrl={match.awayTeam?.badgeUrl}
                  primaryColor={match.awayTeam?.primaryColor}
                  secondaryColor={match.awayTeam?.secondaryColor}
                  redCardsCount={match.redCardsAway}
                  size={56}
                  zoomable
                />
              </button>
            </div>

            <div className="@container col-span-3 grid grid-cols-2 gap-3 items-center min-w-0">
              <button
                type="button"
                onClick={() =>
                  match.homeTeam && setSelectedClub({ team: match.homeTeam, seasonId: match.seasonId })
                }
                className="min-w-0 w-full font-display text-[clamp(0.85rem,4.6cqw,1.5rem)] font-extrabold text-white hover:text-[#F5C518] transition-colors leading-tight whitespace-nowrap overflow-hidden text-ellipsis text-center cursor-pointer"
              >
                {match.homeTeam?.name}
              </button>
              <button
                type="button"
                onClick={() =>
                  match.awayTeam && setSelectedClub({ team: match.awayTeam, seasonId: match.seasonId })
                }
                className="min-w-0 w-full font-display text-[clamp(0.85rem,4.6cqw,1.5rem)] font-extrabold text-white hover:text-[#F5C518] transition-colors leading-tight whitespace-nowrap overflow-hidden text-ellipsis text-center cursor-pointer"
              >
                {match.awayTeam?.name}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-200">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#F5C518]" />
              {formatDateShort(match.matchDate)} · {match.kickoffTime} {match.timezone}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#60A5FA]" />
              {match.venueName}
            </span>
          </div>
        </div>
      </section>

      {/* Flashscore-Style 6-Tab Navigation Strip */}
      <nav
        aria-label="Match Center Sections"
        className="flex items-center gap-1 p-1 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl overflow-x-auto"
      >
        {(
          [
            { key: 'summary', label: 'Summary' },
            { key: 'lineups', label: 'Lineups' },
            { key: 'stats', label: 'Stats' },
            ...(isLive || chatCount > 0 || activeTab === 'chat'
              ? [{ key: 'chat' as MatchTab, label: 'Chat', badge: chatCount }]
              : []),
            { key: 'commentary', label: 'Commentary' },
            { key: 'standings', label: 'Standings' },
            { key: 'h2h', label: 'H2H' },
          ] as Array<{ key: MatchTab; label: string; badge?: number }>
        ).map((tab) => {
          const isTabActive = activeTab === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              aria-current={isTabActive ? 'page' : undefined}
              onClick={() => selectTab(tab.key)}
              className={`min-h-[40px] px-3 sm:px-4 flex-1 whitespace-nowrap rounded-lg text-[11px] sm:text-sm font-bold transition-colors inline-flex items-center justify-center gap-1 ${
                isTabActive
                  ? 'bg-[#1D6FF2] text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:text-[#1D6FF2] dark:hover:text-white hover:bg-blue-50 dark:hover:bg-[#15315E]'
              }`}
            >
              {tab.key === 'chat' && isLive && (
                <span
                  className={`w-1.5 h-1.5 rounded-full animate-pulse ${
                    isTabActive ? 'bg-white' : 'bg-[#FF0000]'
                  }`}
                />
              )}
              <span>{tab.label}</span>
              {tab.key === 'chat' && typeof tab.badge === 'number' && tab.badge > 0 && (
                <span
                  className={`px-1.5 py-0.5 rounded-full text-[10px] font-mono-tabular font-extrabold ${
                    isTabActive
                      ? 'bg-white/25 text-white'
                      : 'bg-[#1D6FF2]/15 dark:bg-[#F5C518]/20 text-[#1D6FF2] dark:text-[#F5C518]'
                  }`}
                >
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      {/* TAB 1: SUMMARY (Goals/Assists/Penalties Strip + 1st Half / 2nd Half Breakdown) */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          {/* Goals, Assists & Penalties Tag Card (DLS-style Ball + Boot + Goalpost Pen Icons) */}
          {events.some((ev) =>
            ['goal', 'penalty_goal', 'penalty_missed', 'own_goal'].includes(ev.eventType)
          ) && (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
              <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-2 border-b border-slate-200 dark:border-[#18315A] flex items-center justify-between text-[11px] text-slate-600 dark:text-slate-300 font-semibold">
                <span>Goals, Assists &amp; Penalties</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-slate-200 dark:divide-[#172D52]">
                {[match.homeTeamId ?? 0, match.awayTeamId ?? 0].map((sideTeamId, sideIdx) => {
                  const sideEvents = events
                    .filter((ev) => {
                      if (!sideTeamId) return false;
                      const isScoringSide =
                        ev.eventType === 'own_goal' ? ev.teamId !== sideTeamId : ev.teamId === sideTeamId;
                      return (
                        isScoringSide &&
                        ['goal', 'penalty_goal', 'penalty_missed', 'own_goal'].includes(ev.eventType)
                      );
                    })
                    .sort((a, b) => a.minute - b.minute || a.id - b.id);

                  return (
                    <div key={`${sideIdx}-${sideTeamId}`} className="p-3.5 space-y-2">
                      <p className="text-[11px] font-bold text-[#B45309] dark:text-[#F5C518] uppercase tracking-wider">
                        {sideIdx === 0 ? (match.homeTeam?.name ?? match.homePlaceholder ?? 'Home') : (match.awayTeam?.name ?? match.awayPlaceholder ?? 'Away')}
                      </p>
                      {sideEvents.length === 0 ? (
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          No goals or penalties recorded.
                        </p>
                      ) : (
                        <div className="space-y-1.5">
                          {sideEvents.map((ev) => (
                            <div key={`tag-${ev.id}`} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                                <span
                                  className={`font-semibold truncate ${
                                    ev.eventType === 'penalty_missed'
                                      ? 'text-red-600 dark:text-red-300'
                                      : 'text-slate-900 dark:text-white'
                                  }`}
                                >
                                  {resolveShortJerseyName(ev.playerName, ev.playerJerseyName)} ({formatSummaryEventMinute(ev)})
                                </span>
                                {ev.eventType === 'penalty_goal' ? (
                                  <PenaltyScoredIcon className="w-7 h-4" />
                                ) : ev.eventType === 'penalty_missed' ? (
                                  <PenaltyMissedIcon className="w-7 h-4" />
                                ) : (
                                  <FootballBallIcon
                                    ownGoal={ev.eventType === 'own_goal'}
                                    className="w-4 h-4"
                                  />
                                )}
                              </div>
                              {ev.assistPlayerName &&
                                ev.eventType !== 'own_goal' &&
                                ev.eventType !== 'penalty_missed' && (
                                  <div className="flex items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300 pl-2">
                                    <span className="truncate">
                                      {resolveShortJerseyName(ev.assistPlayerName, ev.assistJerseyName)} ({formatEventMinuteCore(ev)})
                                    </span>
                                    <FootballBootIcon className="w-4 h-4" />
                                  </div>
                                )}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {events.length === 0 ? (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-6 text-center text-sm text-slate-600 dark:text-slate-300">
              {isLive
                ? 'Match is underway — live goals, cards, and substitutions will appear here as they happen.'
                : isCompleted
                  ? 'No minute-by-minute match events have been logged for this match.'
                  : 'Kickoff has not taken place yet. Live events will appear here once the match starts.'}
            </section>
          ) : (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
              {/* 2nd Half Header */}
              {showSecondHalfSection && (
                <>
                  <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-2.5 flex items-center justify-between border-b border-slate-200 dark:border-[#18315A]">
                    <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                      2nd Half:
                    </span>
                    <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#B45309] dark:text-[#F5C518]">
                      {shHome !== null && shAway !== null ? `${shHome} - ${shAway}` : 'In Play'}
                    </span>
                  </div>
                  {secondHalfEvents.length > 0 ? (
                    <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                      {secondHalfEvents.map(renderEventRow)}
                    </div>
                  ) : (
                    <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      {isLive ? '2nd half currently in progress.' : 'No major events in the 2nd half.'}
                    </p>
                  )}
                </>
              )}

              {/* 1st Half Header */}
              <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-2.5 flex items-center justify-between border-y border-slate-200 dark:border-[#18315A]">
                <span className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                  1st Half:
                </span>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#B45309] dark:text-[#F5C518]">
                  {htHome !== null && htAway !== null ? `${htHome} - ${htAway}` : '—'}
                </span>
              </div>
              {firstHalfEvents.length > 0 ? (
                <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                  {firstHalfEvents.map(renderEventRow)}
                </div>
              ) : (
                <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                  No major events in the 1st half.
                </p>
              )}
            </section>
          )}

          {/* Match Report & Official Facts */}
          {(result?.matchReport || result?.referee || result?.attendance || motmPlayer) && (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#B45309] dark:text-[#F5C518]" />
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                  Official Match Report
                </h2>
              </div>

              {result?.matchReport && (
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {result.matchReport}
                </p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-[#172D52] text-xs">
                {motmPlayer && (
                  <button
                    type="button"
                    onClick={() => onNavigate(`/player/${motmPlayer.id}`)}
                    className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center gap-3 text-left transition-colors"
                  >
                    <PlayerAvatar
                      name={motmPlayer.fullName}
                      photoUrl={motmPlayer.photoUrl}
                      shirtNumber={motmPlayer.shirtNumber}
                      size={40}
                    />
                    <div className="min-w-0">
                      <p className="text-[11px] font-semibold text-[#B45309] dark:text-[#F5C518] flex items-center gap-1">
                        <Award className="w-3.5 h-3.5 shrink-0" />
                        Player of the Match
                      </p>
                      <p className="font-bold text-slate-900 dark:text-white truncate">
                        {motmPlayer.fullName}
                      </p>
                      {(motmPlayer.teamName ||
                        (motmPlayer.teamId === match.homeTeamId
                          ? match.homeTeam?.name
                          : match.awayTeam?.name)) && (
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                          {motmPlayer.teamName ||
                            (motmPlayer.teamId === match.homeTeamId
                              ? match.homeTeam?.name
                              : match.awayTeam?.name)}
                        </span>
                      )}
                    </div>
                  </button>
                )}
                {result?.referee && (
                  <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3">
                    <p className="text-slate-500 dark:text-slate-400">Match Referee</p>
                    <p className="font-bold text-slate-900 dark:text-white mt-0.5">{result.referee}</p>
                  </div>
                )}
                {result?.attendance && (
                  <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3 flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-[#1D6FF2] dark:text-[#60A5FA] shrink-0" />
                    <div>
                      <p className="text-slate-500 dark:text-slate-400">Attendance</p>
                      <p className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                        {result.attendance.toLocaleString()}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* TAB 2: LINEUPS (Tactical Pitch + Substitutions + Substitute Players + Coaches) */}
      {activeTab === 'lineups' && (
        <div className="space-y-4">
          {!lineups || (lineups.homeStarting.length === 0 && lineups.awayStarting.length === 0) ? (
            <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-6 text-center text-sm text-slate-600 dark:text-slate-300">
              Official starting lineups for this match have not been published yet.
            </div>
          ) : (
            <>
              <TacticalLineupPitch
                match={match}
                lineups={lineups}
                events={events}
                lastUpdatedLabel={`${formatDateShort(match.matchDate)} ${match.kickoffTime} ${match.timezone}`}
              />

              <details className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
                <summary className="px-4 py-3 text-xs sm:text-sm font-bold text-[#1D6FF2] dark:text-[#60A5FA] cursor-pointer hover:bg-slate-50 dark:hover:bg-[#13294E] select-none">
                  View Full Squad List &amp; Shirt Numbers
                </summary>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border-t border-slate-200 dark:border-[#18315A]">
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#B45309] dark:text-[#F5C518] uppercase tracking-wider">
                      {match.homeTeam?.name ?? match.homePlaceholder ?? 'Home'} · Starting XI
                    </p>
                    {renderLineupList(lineups.homeStarting, match.homeTeamId ?? 0, 'No starting XI recorded.')}
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#B45309] dark:text-[#F5C518] uppercase tracking-wider">
                      {match.awayTeam?.name ?? match.awayPlaceholder ?? 'Away'} · Starting XI
                    </p>
                    {renderLineupList(lineups.awayStarting, match.awayTeamId ?? 0, 'No starting XI recorded.')}
                  </div>
                </div>
              </details>
            </>
          )}
        </div>
      )}

      {/* TAB 3: STATS */}
      {activeTab === 'stats' && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-4">
          {!stats || statRows.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300 text-center py-4">
              Detailed match statistics are not available for this fixture yet.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs font-bold pb-2 border-b border-slate-200 dark:border-[#18315A]">
                <span className="text-slate-900 dark:text-white">{match.homeTeam?.name}</span>
                <span className="text-[#B45309] dark:text-[#F5C518] uppercase tracking-wider">
                  Team Statistics
                </span>
                <span className="text-slate-900 dark:text-white">{match.awayTeam?.name}</span>
              </div>

              <div className="space-y-3.5">
                {statRows.map((row) => {
                  const isBothZero = row.home === 0 && row.away === 0;
                  const total = row.home + row.away || 1;
                  const homePct = isBothZero ? 50 : Math.round((row.home / total) * 100);
                  const awayPct = isBothZero ? 50 : 100 - homePct;
                  return (
                    <div key={row.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                          {row.home}
                          {row.suffix || ''}
                        </span>
                        <span className="text-xs text-slate-600 dark:text-slate-300 font-medium">
                          {row.label}
                        </span>
                        <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                          {row.away}
                          {row.suffix || ''}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-slate-200 dark:bg-[#071428] overflow-hidden flex gap-0.5">
                        <div
                          className="h-full bg-[#1D6FF2] transition-all"
                          style={{ width: `${homePct}%` }}
                        />
                        <div
                          className="h-full bg-[#F5C518] transition-all"
                          style={{ width: `${awayPct}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </section>
      )}

      {/* TAB 4: COMMENTARY */}
      {activeTab === 'commentary' && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-3 border-b border-slate-200 dark:border-[#18315A] flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Live Match Commentary
            </h2>
            {isLive && (
              <span className="text-xs font-semibold text-red-600 dark:text-red-400 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-red-600 dark:bg-red-500 animate-pulse" />
                Live Feed
              </span>
            )}
          </div>

          {!commentary || commentary.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-600 dark:text-slate-300">
              No live commentary entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
              {sortCommentaryNewestFirst(commentary, halfDur).map((c) => {
                  const kind = (c.eventType || c.type || '').toLowerCase();
                  return (
                    <div key={c.id} className="p-4 flex items-start gap-3">
                      <span className="font-mono-tabular text-xs font-extrabold px-2 py-1 rounded bg-slate-100 dark:bg-[#071428] text-[#B45309] dark:text-[#F5C518] shrink-0 min-w-[48px] text-center">
                        {c.displayMinute || `${c.minute}'`}
                      </span>
                      <div className="mt-0.5 shrink-0">
                        {kind === 'goal' ? (
                          <FootballBallIcon className="w-4 h-4" />
                        ) : kind === 'assist' ? (
                          <FootballBootIcon className="w-4 h-4" />
                        ) : kind === 'penalty_goal' ? (
                          <PenaltyScoredIcon className="w-7 h-4" />
                        ) : kind === 'penalty_missed' ? (
                          <PenaltyMissedIcon className="w-7 h-4" />
                        ) : kind === 'own_goal' ? (
                          <FootballBallIcon ownGoal className="w-4 h-4" />
                        ) : kind === 'yellow_card' ? (
                          <YellowCardIcon className="w-4 h-4" />
                        ) : kind === 'second_yellow' ? (
                          <SecondYellowCardIcon className="w-4 h-4" />
                        ) : kind === 'red_card' ? (
                          <RedCardIcon className="w-4 h-4" />
                        ) : kind === 'corner' ? (
                          <CornerFlagIcon className="w-4 h-4" />
                        ) : kind === 'save' ? (
                          <GloveSaveIcon className="w-4 h-4" />
                        ) : null}
                      </div>
                      <div className="space-y-1 min-w-0">
                        <span className="text-[10px] font-bold uppercase tracking-wider text-[#1D6FF2] dark:text-[#60A5FA]">
                          {kind === 'assist' ? 'ASSIST' : (c.type || 'update').replace(/_/g, ' ')}
                        </span>
                        <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-100 leading-relaxed">
                          {c.text}
                        </p>
                      </div>
                    </div>
                  );
                })}
            </div>
          )}
        </section>
      )}

      {/* TAB: CHAT (EMAIL-GATED LIVE MATCH DISCUSSION) */}
      {activeTab === 'chat' && (
        <MatchChatPanel
          fixtureId={match.id}
          isLive={isLive}
          matchLabel={`${match.homeTeam?.name ?? 'Home'} vs ${match.awayTeam?.name ?? 'Away'}`}
          initialCount={chatCount}
          onCountChange={setChatCount}
        />
      )}

      {/* TAB 5: STANDINGS */}
      {activeTab === 'standings' && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-slate-50 dark:bg-[#050E1E] border-b border-slate-200 dark:border-[#18315A] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <ModernTrophyIcon className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {match.seasonName} Standings
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/table')}
              className="text-xs font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:underline"
            >
              Full Table →
            </button>
          </div>
          <div className="w-full overflow-hidden">
            <table className="w-full table-auto border-collapse text-[10px] min-[390px]:text-[11px] sm:text-sm">
              <thead>
                <tr className="text-[9px] sm:text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#18315A]">
                  <th className="py-2 pl-2 sm:pl-4 pr-0.5 sm:pr-2 text-left">#</th>
                  <th className="py-2 px-1 sm:px-2 text-left">Team</th>
                  <th className="py-2 px-0.5 sm:px-2 text-center">P</th>
                  <th className="py-2 px-0.5 sm:px-2 text-center">W</th>
                  <th className="py-2 px-0.5 sm:px-2 text-center">D</th>
                  <th className="py-2 px-0.5 sm:px-2 text-center">L</th>
                  <th className="py-2 px-0.5 sm:px-2 text-center">GD</th>
                  <th className="py-2 px-1 sm:px-2 text-center">Pts</th>
                  <th className="py-2 pl-0.5 sm:pl-2 pr-2 sm:pr-4 text-center whitespace-nowrap">Last 5</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#172D52]">
                {standings.map((row) => {
                  const isMatchTeam =
                    row.teamId === match.homeTeamId || row.teamId === match.awayTeamId;
                  return (
                    <tr
                      key={row.teamId}
                      onClick={() => onNavigate(`/team/${row.teamId}`)}
                      className={`cursor-pointer ${
                        isMatchTeam
                          ? 'bg-blue-50 dark:bg-[#1D6FF2]/25 hover:bg-blue-100 dark:hover:bg-[#1D6FF2]/35'
                          : 'hover:bg-slate-50 dark:hover:bg-[#13294E]'
                      }`}
                    >
                      <td className="py-2.5 pl-2 sm:pl-4 pr-0.5 sm:pr-2 font-mono-tabular font-bold text-slate-900 dark:text-white">
                        {row.position}
                      </td>
                      <td className="py-2.5 px-1 sm:px-2">
                        <div className="flex items-center gap-1 sm:gap-2 min-w-0 flex-wrap">
                          <TeamBadge
                            name={row.teamName}
                            shortName={row.shortName}
                            badgeUrl={row.badgeUrl}
                            primaryColor={row.primaryColor}
                            secondaryColor={row.secondaryColor}
                            size={18}
                            className="sm:w-6 sm:h-6"
                          />
                          <span
                            className={`leading-tight break-words ${
                              isMatchTeam
                                ? 'font-bold text-[#1D6FF2] dark:text-[#F5C518]'
                                : 'font-medium text-slate-900 dark:text-white'
                            }`}
                          >
                            {row.teamName}
                          </span>
                          {row.liveTag && (
                            <span
                              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-mono-tabular font-bold text-white shrink-0 ${
                                row.liveTag.outcome === 'winning'
                                  ? 'bg-emerald-600'
                                  : row.liveTag.outcome === 'losing'
                                    ? 'bg-red-600'
                                    : 'bg-slate-500'
                              }`}
                            >
                              {row.liveTag.score} · {row.liveTag.minuteDisplay}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                        {row.played}
                      </td>
                      <td className="py-2.5 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                        {row.won}
                      </td>
                      <td className="py-2.5 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                        {row.drawn}
                      </td>
                      <td className="py-2.5 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                        {row.lost}
                      </td>
                      <td className="py-2.5 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                        {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                      </td>
                      <td className="py-2.5 px-1 sm:px-2 text-center font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                        {row.points}
                      </td>
                      <td className="py-2.5 pl-0.5 sm:pl-2 pr-2 sm:pr-4">
                        <FormBadges form={row.form} size="xs" align="center" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* TAB 6: HEAD TO HEAD */}
      {activeTab === 'h2h' && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#B45309] dark:text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
              Head-to-Head Meetings
            </h2>
          </div>

          {headToHead.length === 0 ? (
            <p className="text-sm text-slate-600 dark:text-slate-300">
              No previous completed meetings recorded between these two clubs.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {match.homeTeam?.shortName} Wins
                  </p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-[#1D6FF2] mt-0.5">
                    {h2hSummary.homeWins}
                  </p>
                </div>
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Draws</p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-slate-700 dark:text-slate-200 mt-0.5">
                    {h2hSummary.draws}
                  </p>
                </div>
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {match.awayTeam?.shortName} Wins
                  </p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-[#B45309] dark:text-[#F5C518] mt-0.5">
                    {h2hSummary.awayWins}
                  </p>
                </div>
              </div>

              <div className="space-y-2.5">
                {headToHead.map((h) => (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => onNavigate(`/match/${h.id}`)}
                    className="w-full text-left bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between text-xs sm:text-sm"
                  >
                    <span className="text-slate-500 dark:text-slate-400">
                      {formatDateShort(h.matchDate)}
                    </span>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {h.homeTeam?.shortName} {h.homeScore} - {h.awayScore} {h.awayTeam?.shortName}
                    </span>
                    <span className="text-slate-500 dark:text-slate-400 hidden sm:inline">
                      {h.seasonName}
                    </span>
                  </button>
                ))}
              </div>
            </>
          )}
        </section>
      )}

      <ClubFormModal
        team={selectedClub?.team ?? null}
        seasonId={selectedClub?.seasonId ?? match.seasonId}
        onClose={() => setSelectedClub(null)}
        onNavigate={onNavigate}
      />
    </div>
  );
}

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
  Trophy,
  Users,
} from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { TacticalLineupPitch } from '../../components/TacticalLineupPitch.tsx';
import {
  FootballBallIcon,
  FootballBootIcon,
  PenaltyMissedIcon,
  PenaltyScoredIcon,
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
  headToHead: FixtureItem[];
}

type MatchTab = 'summary' | 'lineups' | 'stats' | 'commentary' | 'standings' | 'h2h';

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

export function MatchDetailPage({ matchId, onNavigate, syncVersion }: MatchDetailPageProps) {
  const [data, setData] = useState<MatchDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState<string>('');
  const [activeTab, setActiveTab] = useState<MatchTab>('summary');
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  const fetchMatch = useCallback(
    async (isManual = false) => {
      if (isManual) setRefreshing(true);
      try {
        const res = await fetch(`/api/public/matches/${matchId}`, { cache: 'no-store' });
        if (res.ok) {
          const json = (await res.json()) as MatchDetailPayload;
          setData(json);
          setLastUpdated(
            new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
          );
        } else if (!data) {
          setData(null);
        }
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [matchId]
  );

  useEffect(() => {
    setLoading(true);
    void fetchMatch(false);
  }, [fetchMatch, syncVersion]);

  useLiveClockTick(Boolean(data?.match?.status === 'live' && data?.match?.liveClockRunning));

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="h-56 rounded-2xl bg-[#0E2242] animate-pulse" />
        <div className="h-12 rounded-xl bg-[#0E2242] animate-pulse" />
        <div className="h-64 rounded-2xl bg-[#0E2242] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
        <p className="text-lg font-semibold text-white">Match record not found.</p>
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

  const firstHalfEvents = events
    .filter((ev) => ev.minute <= 45)
    .sort((a, b) => a.minute - b.minute || a.id - b.id);
  const secondHalfEvents = events
    .filter((ev) => ev.minute > 45)
    .sort((a, b) => a.minute - b.minute || a.id - b.id);

  const liveClockMinute = getDisplayLiveMinute(match);
  const liveClockBadge = formatLiveClockBadge(match);

  const showSecondHalfSection =
    secondHalfEvents.length > 0 ||
    isCompleted ||
    (isLive &&
      (liveClockMinute > 45 ||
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

  const playerEventBadges = (playerName: string, teamId: number) => {
    const clean = playerName.trim().toLowerCase();
    return events.filter(
      (ev) =>
        ev.teamId === teamId &&
        (ev.playerName.trim().toLowerCase() === clean ||
          ev.assistPlayerName.trim().toLowerCase() === clean)
    );
  };

  const renderEventRow = (ev: MatchEventItem) => {
    const shortCode = teamShort(ev.teamId);
    const minuteDisplay = ev.notes?.trim() ? ev.notes.trim() : `${ev.minute}'`;

    if (ev.eventType === 'substitution') {
      return (
        <div
          key={ev.id}
          className="py-2.5 px-3 flex items-center justify-between gap-2.5 text-xs sm:text-sm hover:bg-[#0B1E3D]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono-tabular font-bold text-slate-300 w-10 shrink-0">
              {minuteDisplay}
            </span>
            <SubArrowsIcon />
            <p className="text-white truncate">
              <span className="font-semibold">{ev.playerName || 'Substitute On'}</span>
              {ev.assistPlayerName && (
                <span className="text-slate-300 font-normal"> ({ev.assistPlayerName})</span>
              )}{' '}
              <span className="text-xs font-bold text-[#60A5FA]">[{shortCode}]</span>
            </p>
          </div>
          <span className="text-[11px] text-slate-400 shrink-0 hidden sm:inline">Sub</span>
        </div>
      );
    }

    if (ev.eventType === 'yellow_card' || ev.eventType === 'red_card') {
      return (
        <div
          key={ev.id}
          className="py-2.5 px-3 flex items-center justify-between gap-2.5 text-xs sm:text-sm hover:bg-[#0B1E3D]"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="font-mono-tabular font-bold text-slate-300 w-10 shrink-0">
              {minuteDisplay}
            </span>
            {ev.eventType === 'yellow_card' ? (
              <span className="w-3 h-4 rounded-xs bg-[#F5C518] shrink-0" title="Yellow Card" />
            ) : (
              <span className="w-3 h-4 rounded-xs bg-[#DC2626] shrink-0" title="Red Card" />
            )}
            <p className="text-white truncate">
              <span className="font-semibold">{ev.playerName || 'Player'}</span>{' '}
              <span className="text-xs font-bold text-[#60A5FA]">[{shortCode}]</span>
            </p>
          </div>
          <span className="text-[11px] text-slate-400 shrink-0 hidden sm:inline">
            {ev.eventType === 'yellow_card' ? 'Yellow Card' : 'Red Card'}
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
        className="py-2.5 px-3 flex items-center justify-between gap-2.5 text-xs sm:text-sm hover:bg-[#0B1E3D]"
      >
        <div className="flex items-center gap-2.5 min-w-0">
          <span
            className={`font-mono-tabular font-bold w-10 shrink-0 ${
              isPenMissed ? 'text-red-400' : 'text-[#F5C518]'
            }`}
          >
            {minuteDisplay}
          </span>
          {isPenalty ? (
            <PenaltyScoredIcon className="w-5 h-4" />
          ) : isPenMissed ? (
            <PenaltyMissedIcon className="w-5 h-4" />
          ) : (
            <FootballBallIcon ownGoal={isOwn} className="w-4 h-4" />
          )}
          <div className="min-w-0">
            <p className="text-white truncate">
              <span className="font-bold">{ev.playerName || 'Player'}</span>
              {isPenalty && <span className="text-emerald-300 font-semibold"> (Penalty)</span>}
              {isPenMissed && (
                <span className="text-red-300 font-semibold"> (Missed penalty)</span>
              )}
              {isOwn && <span className="text-red-300 font-semibold"> (Own goal)</span>}{' '}
              <span className="text-xs font-bold text-[#60A5FA]">[{shortCode}]</span>
            </p>
            {ev.assistPlayerName && !isOwn && !isPenMissed && (
              <p className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 mt-0.5 truncate max-w-full">
                <FootballBootIcon className="w-3.5 h-3.5" />
                <span className="truncate">
                  {ev.assistPlayerName} ({ev.minute}&apos;)
                </span>
              </p>
            )}
          </div>
        </div>
        <span
          className={`text-[11px] font-semibold shrink-0 hidden sm:inline ${
            isPenMissed || isOwn ? 'text-red-400' : 'text-emerald-400'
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
      return <p className="text-xs text-slate-400 py-2">{emptyText}</p>;
    }
    return (
      <div className="divide-y divide-[#172D52]">
        {playersList.map((pl, idx) => {
          const evs = playerEventBadges(pl.name, teamId);
          return (
            <div
              key={`${pl.name}-${idx}`}
              className="py-2 flex items-center justify-between gap-2 text-xs"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="font-mono-tabular font-bold text-[#F5C518] w-6 text-right shrink-0">
                  {pl.shirtNumber ?? '-'}
                </span>
                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#071428] text-slate-300 w-9 text-center shrink-0">
                  {pl.position}
                </span>
                <span className="font-semibold text-white truncate">
                  {pl.name}
                  {pl.isCaptain && <span className="text-[#F5C518] ml-1">(C)</span>}
                </span>
              </div>
              {evs.length > 0 && (
                <div className="flex items-center gap-1.5 shrink-0">
                  {evs.map((e) => {
                    const isSubOn =
                      e.eventType === 'substitution' &&
                      e.playerName.trim().toLowerCase() === pl.name.trim().toLowerCase();
                    const isSubOff =
                      e.eventType === 'substitution' &&
                      e.assistPlayerName.trim().toLowerCase() === pl.name.trim().toLowerCase();
                    const isAssist =
                      e.eventType !== 'substitution' &&
                      e.assistPlayerName.trim().toLowerCase() === pl.name.trim().toLowerCase();
                    if (isAssist) {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-1 text-[10px] text-[#60A5FA] font-mono-tabular"
                          title={`Assist ${e.minute}'`}
                        >
                          <FootballBootIcon className="w-3.5 h-3.5" />
                          {e.minute}&apos;
                        </span>
                      );
                    }
                    if (isSubOn) {
                      return (
                        <span
                          key={e.id}
                          className="text-[10px] text-emerald-400 font-mono-tabular"
                          title={`Subbed On ${e.minute}'`}
                        >
                          ↑{e.minute}&apos;
                        </span>
                      );
                    }
                    if (isSubOff) {
                      return (
                        <span
                          key={e.id}
                          className="text-[10px] text-red-400 font-mono-tabular"
                          title={`Subbed Off ${e.minute}'`}
                        >
                          ↓{e.minute}&apos;
                        </span>
                      );
                    }
                    if (e.eventType === 'yellow_card') {
                      return (
                        <span
                          key={e.id}
                          className="w-2.5 h-3.5 rounded-xs bg-[#F5C518]"
                          title={`Yellow Card ${e.minute}'`}
                        />
                      );
                    }
                    if (e.eventType === 'red_card') {
                      return (
                        <span
                          key={e.id}
                          className="w-2.5 h-3.5 rounded-xs bg-[#DC2626]"
                          title={`Red Card ${e.minute}'`}
                        />
                      );
                    }
                    if (e.eventType === 'penalty_goal') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-mono-tabular"
                          title={`Penalty Scored ${e.minute}'`}
                        >
                          <PenaltyScoredIcon className="w-4 h-3.5" />
                          {e.minute}&apos;
                        </span>
                      );
                    }
                    if (e.eventType === 'penalty_missed') {
                      return (
                        <span
                          key={e.id}
                          className="inline-flex items-center gap-0.5 text-[10px] text-red-300 font-mono-tabular"
                          title={`Penalty Missed ${e.minute}'`}
                        >
                          <PenaltyMissedIcon className="w-4 h-3.5" />
                          {e.minute}&apos;
                        </span>
                      );
                    }
                    return (
                      <span
                        key={e.id}
                        className="inline-flex items-center gap-0.5 text-[10px] text-emerald-300 font-mono-tabular"
                        title={`Goal ${e.minute}'`}
                      >
                        <FootballBallIcon ownGoal={e.eventType === 'own_goal'} className="w-3.5 h-3.5" />
                        {e.minute}&apos;
                      </span>
                    );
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
        { label: 'Fouls', home: stats.foulsHome, away: stats.foulsAway },
        { label: 'Offsides', home: stats.offsidesHome, away: stats.offsidesAway },
        { label: 'Goalkeeper Saves', home: stats.savesHome, away: stats.savesAway },
        { label: 'Completed Passes', home: stats.passesHome, away: stats.passesAway },
      ]
    : [];

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-4 sm:py-7 space-y-4">
      {/* Top Action Bar: Back + Refresh Now */}
      <div className="flex items-center justify-between gap-3">
        <button
          type="button"
          onClick={() => onNavigate(isCompleted ? '/results' : '/fixtures')}
          className="inline-flex items-center gap-1.5 text-xs sm:text-sm text-slate-300 hover:text-white font-semibold min-h-[36px]"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to {isCompleted ? 'Results' : 'Fixtures'}
        </button>

        <div className="flex items-center gap-2.5">
          {lastUpdated && (
            <span className="text-[11px] text-slate-400 font-mono-tabular hidden sm:inline">
              Updated {lastUpdated}
            </span>
          )}
          <button
            type="button"
            onClick={() => void fetchMatch(true)}
            disabled={refreshing}
            className="min-h-[36px] px-3 rounded-lg bg-[#0E2242] border border-[#1E3A6B] hover:border-[#1D6FF2] text-[#60A5FA] hover:text-white text-xs font-bold tracking-wide inline-flex items-center gap-1.5 transition-colors"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            REFRESH NOW
          </button>
        </div>
      </div>

      {/* Flashscore-Inspired ITEX Match Header & Scoreboard */}
      <section className="relative rounded-2xl overflow-hidden border border-[#1B335C] bg-[#0A1A36]">
        <img
          src="/src/assets/images/itex_match_backdrop_1797172072901.jpg"
          alt="Stadium matchday backdrop"
          referrerPolicy="no-referrer"
          className="w-full h-64 sm:h-72 object-cover"
        />
        <div className="absolute inset-0 bg-[#071428]/82" />
        <div className="absolute inset-0 p-4 sm:p-7 flex flex-col justify-between items-center text-center">
          <div className="flex flex-wrap items-center justify-center gap-2 text-xs font-semibold text-[#F5C518] tracking-wide">
            <span>
              {match.seasonName} · Matchday {match.matchweek}
            </span>
            {isLive && (
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded bg-emerald-600 text-white text-[11px] font-extrabold font-mono-tabular">
                <Radio className="w-3 h-3 animate-pulse" />
                LIVE {liveClockBadge}
              </span>
            )}
          </div>

          <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            <button
              type="button"
              onClick={() =>
                match.homeTeam && setSelectedClub({ team: match.homeTeam, seasonId: match.seasonId })
              }
              title="View club Last 5 form"
              className="flex flex-col items-center gap-2 group min-w-0 cursor-pointer"
            >
              <TeamBadge
                name={match.homeTeam?.name ?? 'Home'}
                shortName={match.homeTeam?.shortName}
                badgeUrl={match.homeTeam?.badgeUrl}
                primaryColor={match.homeTeam?.primaryColor}
                secondaryColor={match.homeTeam?.secondaryColor}
                size={64}
              />
              <span className="font-display text-lg sm:text-2xl font-extrabold text-white group-hover:text-[#F5C518] transition-colors truncate max-w-full">
                {match.homeTeam?.name}
              </span>
            </button>

            <div className="flex flex-col items-center gap-1.5">
              {isCompleted || isLive ? (
                <>
                  <div className="font-mono-tabular text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
                    {homeScoreVal} - {awayScoreVal}
                  </div>
                  {hasHalfTime && (
                    <div className="font-mono-tabular text-xs font-semibold text-slate-300">
                      ({htHome}-{htAway}
                      {showSecondHalfSection && shHome !== null && shAway !== null
                        ? `, ${shHome}-${shAway}`
                        : ''}
                      )
                    </div>
                  )}
                </>
              ) : (
                <div className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#F5C518]">
                  {match.kickoffTime}
                </div>
              )}

              <span
                className={`px-3 py-1 rounded-lg text-xs font-bold ${
                  isLive
                    ? 'bg-[#16A34A] text-white'
                    : isCompleted
                      ? 'bg-[#1D6FF2] text-white'
                      : 'bg-[#0E2242] border border-[#2B4E8A] text-slate-200'
                }`}
              >
                {isLive
                  ? `${liveClockBadge}${match.livePeriod && match.livePeriod !== 'Half Time' ? ` · ${match.livePeriod}` : ''}`
                  : isCompleted
                    ? 'Finished'
                    : statusLabel(match.status)}
              </span>
            </div>

            <button
              type="button"
              onClick={() =>
                match.awayTeam && setSelectedClub({ team: match.awayTeam, seasonId: match.seasonId })
              }
              title="View club Last 5 form"
              className="flex flex-col items-center gap-2 group min-w-0 cursor-pointer"
            >
              <TeamBadge
                name={match.awayTeam?.name ?? 'Away'}
                shortName={match.awayTeam?.shortName}
                badgeUrl={match.awayTeam?.badgeUrl}
                primaryColor={match.awayTeam?.primaryColor}
                secondaryColor={match.awayTeam?.secondaryColor}
                size={64}
              />
              <span className="font-display text-lg sm:text-2xl font-extrabold text-white group-hover:text-[#F5C518] transition-colors truncate max-w-full">
                {match.awayTeam?.name}
              </span>
            </button>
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
        className="flex items-center bg-[#0E2242] border border-[#1B335C] rounded-xl overflow-x-auto"
      >
        {(
          [
            { key: 'summary', label: 'Summary' },
            { key: 'lineups', label: 'Lineups' },
            { key: 'stats', label: 'Stats' },
            { key: 'commentary', label: 'Commentary' },
            { key: 'standings', label: 'Standings' },
            { key: 'h2h', label: 'H2H' },
          ] as Array<{ key: MatchTab; label: string }>
        ).map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setActiveTab(tab.key)}
            className={`min-h-[44px] px-4 flex-1 whitespace-nowrap text-xs sm:text-sm font-bold border-b-2 transition-colors ${
              activeTab === tab.key
                ? 'border-[#F5C518] text-[#F5C518] bg-[#132C56]'
                : 'border-transparent text-slate-300 hover:text-white hover:bg-[#11274C]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </nav>

      {/* TAB 1: SUMMARY (Goals/Assists/Penalties Strip + 1st Half / 2nd Half Breakdown) */}
      {activeTab === 'summary' && (
        <div className="space-y-4">
          {/* Goals, Assists & Penalties Tag Card (DLS-style Ball + Boot + Goalpost Pen Icons) */}
          {events.some((ev) =>
            ['goal', 'penalty_goal', 'penalty_missed', 'own_goal'].includes(ev.eventType)
          ) && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
              <div className="bg-[#050E1E] px-4 py-2 border-b border-[#18315A] flex items-center justify-between text-[11px] text-slate-300 font-semibold">
                <span>Goals, Assists &amp; Penalties</span>
                <div className="flex items-center gap-3">
                  <span className="inline-flex items-center gap-1">
                    <FootballBallIcon className="w-3.5 h-3.5" /> Goal
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <FootballBootIcon className="w-3.5 h-3.5" /> Assist
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PenaltyScoredIcon className="w-4 h-3.5" /> Pen
                  </span>
                  <span className="inline-flex items-center gap-1">
                    <PenaltyMissedIcon className="w-4 h-3.5" /> Miss
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 divide-y sm:divide-y-0 sm:divide-x divide-[#172D52]">
                {[match.homeTeamId, match.awayTeamId].map((sideTeamId, sideIdx) => {
                  const sideEvents = events
                    .filter((ev) => {
                      const isScoringSide =
                        ev.eventType === 'own_goal' ? ev.teamId !== sideTeamId : ev.teamId === sideTeamId;
                      return (
                        isScoringSide &&
                        ['goal', 'penalty_goal', 'penalty_missed', 'own_goal'].includes(ev.eventType)
                      );
                    })
                    .sort((a, b) => a.minute - b.minute || a.id - b.id);

                  return (
                    <div key={sideTeamId} className="p-3.5 space-y-2">
                      <p className="text-[11px] font-bold text-[#F5C518] uppercase tracking-wider">
                        {sideIdx === 0 ? match.homeTeam?.name : match.awayTeam?.name}
                      </p>
                      {sideEvents.length === 0 ? (
                        <p className="text-xs text-slate-400">No goals or penalties recorded.</p>
                      ) : (
                        <div className="space-y-1.5">
                          {sideEvents.map((ev) => (
                            <div key={`tag-${ev.id}`} className="space-y-1">
                              <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                                <span
                                  className={`font-semibold truncate ${
                                    ev.eventType === 'penalty_missed'
                                      ? 'text-red-300'
                                      : 'text-white'
                                  }`}
                                >
                                  {ev.playerName} ({ev.minute}&apos;)
                                  {ev.eventType === 'own_goal' ? ' OG' : ''}
                                </span>
                                {ev.eventType === 'penalty_goal' ? (
                                  <PenaltyScoredIcon className="w-5 h-4" />
                                ) : ev.eventType === 'penalty_missed' ? (
                                  <PenaltyMissedIcon className="w-5 h-4" />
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
                                  <div className="flex items-center justify-between gap-2 text-xs text-slate-300 pl-2">
                                    <span className="truncate">
                                      {ev.assistPlayerName} ({ev.minute}&apos;)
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
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-6 text-center text-sm text-slate-300">
              {isLive
                ? 'Match is underway — live goals, cards, and substitutions will appear here as they happen.'
                : isCompleted
                  ? 'No minute-by-minute match events have been logged for this match.'
                  : 'Kickoff has not taken place yet. Live events will appear here once the match starts.'}
            </section>
          ) : (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
              {/* 1st Half Header */}
              <div className="bg-[#050E1E] px-4 py-2.5 flex items-center justify-between border-b border-[#18315A]">
                <span className="text-xs sm:text-sm font-bold text-white">1st Half:</span>
                <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518]">
                  {htHome !== null && htAway !== null ? `${htHome} - ${htAway}` : '—'}
                </span>
              </div>
              {firstHalfEvents.length > 0 ? (
                <div className="divide-y divide-[#172D52]">
                  {firstHalfEvents.map(renderEventRow)}
                </div>
              ) : (
                <p className="px-4 py-3 text-xs text-slate-400">No major events in the 1st half.</p>
              )}

              {/* 2nd Half Header */}
              {showSecondHalfSection && (
                <>
                  <div className="bg-[#050E1E] px-4 py-2.5 flex items-center justify-between border-y border-[#18315A]">
                    <span className="text-xs sm:text-sm font-bold text-white">2nd Half:</span>
                    <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518]">
                      {shHome !== null && shAway !== null ? `${shHome} - ${shAway}` : 'In Play'}
                    </span>
                  </div>
                  {secondHalfEvents.length > 0 ? (
                    <div className="divide-y divide-[#172D52]">
                      {secondHalfEvents.map(renderEventRow)}
                    </div>
                  ) : (
                    <p className="px-4 py-3 text-xs text-slate-400">
                      {isLive ? '2nd half currently in progress.' : 'No major events in the 2nd half.'}
                    </p>
                  )}
                </>
              )}
            </section>
          )}

          {/* Match Report & Official Facts */}
          {(result?.matchReport || result?.referee || result?.attendance || motmPlayer) && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
              <div className="flex items-center gap-2">
                <FileText className="w-5 h-5 text-[#F5C518]" />
                <h2 className="font-display text-xl font-bold text-white tracking-wide">
                  Official Match Report
                </h2>
              </div>

              {result?.matchReport && (
                <p className="text-sm text-slate-200 leading-relaxed">{result.matchReport}</p>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#172D52] text-xs">
                {motmPlayer && (
                  <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3 flex items-center gap-2.5">
                    <Award className="w-5 h-5 text-[#F5C518] shrink-0" />
                    <div>
                      <p className="text-slate-400">Player of the Match</p>
                      <p className="font-bold text-white">{motmPlayer.fullName}</p>
                    </div>
                  </div>
                )}
                {result?.referee && (
                  <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3">
                    <p className="text-slate-400">Match Referee</p>
                    <p className="font-bold text-white mt-0.5">{result.referee}</p>
                  </div>
                )}
                {result?.attendance && (
                  <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3 flex items-center gap-2.5">
                    <Users className="w-4 h-4 text-[#60A5FA] shrink-0" />
                    <div>
                      <p className="text-slate-400">Attendance</p>
                      <p className="font-mono-tabular font-bold text-white">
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
            <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-6 text-center text-sm text-slate-300">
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

              <details className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
                <summary className="px-4 py-3 text-xs sm:text-sm font-bold text-[#60A5FA] cursor-pointer hover:bg-[#13294E] select-none">
                  View Full Squad List &amp; Shirt Numbers
                </summary>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 p-4 border-t border-[#18315A]">
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#F5C518] uppercase tracking-wider">
                      {match.homeTeam?.name} · Starting XI
                    </p>
                    {renderLineupList(lineups.homeStarting, match.homeTeamId, 'No starting XI recorded.')}
                  </div>
                  <div className="space-y-2">
                    <p className="text-xs font-bold text-[#F5C518] uppercase tracking-wider">
                      {match.awayTeam?.name} · Starting XI
                    </p>
                    {renderLineupList(lineups.awayStarting, match.awayTeamId, 'No starting XI recorded.')}
                  </div>
                </div>
              </details>
            </>
          )}
        </div>
      )}

      {/* TAB 3: STATS */}
      {activeTab === 'stats' && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
          {!stats || statRows.length === 0 ? (
            <p className="text-sm text-slate-300 text-center py-4">
              Detailed match statistics are not available for this fixture yet.
            </p>
          ) : (
            <>
              <div className="flex items-center justify-between text-xs font-bold pb-2 border-b border-[#18315A]">
                <span className="text-white">{match.homeTeam?.name}</span>
                <span className="text-[#F5C518] uppercase tracking-wider">Team Statistics</span>
                <span className="text-white">{match.awayTeam?.name}</span>
              </div>

              <div className="space-y-3.5">
                {statRows.map((row) => {
                  const total = row.home + row.away || 1;
                  const homePct = Math.round((row.home / total) * 100);
                  const awayPct = 100 - homePct;
                  return (
                    <div key={row.label} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs sm:text-sm">
                        <span className="font-mono-tabular font-bold text-white">
                          {row.home}
                          {row.suffix || ''}
                        </span>
                        <span className="text-xs text-slate-300 font-medium">{row.label}</span>
                        <span className="font-mono-tabular font-bold text-white">
                          {row.away}
                          {row.suffix || ''}
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-[#071428] overflow-hidden flex gap-0.5">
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
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="bg-[#050E1E] px-4 py-3 border-b border-[#18315A] flex items-center justify-between">
            <h2 className="font-display text-lg font-bold text-white">Live Match Commentary</h2>
            {isLive && (
              <span className="text-xs font-semibold text-emerald-400 inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Live Feed
              </span>
            )}
          </div>

          {!commentary || commentary.length === 0 ? (
            <p className="p-6 text-center text-sm text-slate-300">
              No live commentary entries recorded yet.
            </p>
          ) : (
            <div className="divide-y divide-[#172D52]">
              {[...commentary]
                .sort((a, b) => b.minute - a.minute)
                .map((c) => (
                  <div key={c.id} className="p-4 flex items-start gap-3">
                    <span className="font-mono-tabular text-xs font-extrabold px-2 py-1 rounded bg-[#071428] text-[#F5C518] shrink-0 min-w-[44px] text-center">
                      {c.minute}&apos;
                    </span>
                    <div className="space-y-1 min-w-0">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-[#60A5FA]">
                        {c.type}
                      </span>
                      <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">{c.text}</p>
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {/* TAB 5: STANDINGS */}
      {activeTab === 'standings' && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="px-4 py-3 bg-[#050E1E] border-b border-[#18315A] flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Trophy className="w-4 h-4 text-[#F5C518]" />
              <h2 className="font-display text-lg font-bold text-white">
                {match.seasonName} Standings
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/table')}
              className="text-xs font-semibold text-[#60A5FA] hover:text-white"
            >
              Full Table →
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm min-w-[600px]">
              <thead>
                <tr className="text-slate-400 border-b border-[#18315A]">
                  <th className="py-2.5 pl-4 pr-2 text-left">#</th>
                  <th className="py-2.5 px-2 text-left">Team</th>
                  <th className="py-2.5 px-2 text-right">P</th>
                  <th className="py-2.5 px-2 text-right">W</th>
                  <th className="py-2.5 px-2 text-right">D</th>
                  <th className="py-2.5 px-2 text-right">L</th>
                  <th className="py-2.5 px-2 text-right">GD</th>
                  <th className="py-2.5 px-2 text-right">Pts</th>
                  <th className="py-2.5 pl-2 pr-4 text-center">Last 5</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#172D52]">
                {standings.map((row) => {
                  const isMatchTeam =
                    row.teamId === match.homeTeamId || row.teamId === match.awayTeamId;
                  return (
                    <tr
                      key={row.teamId}
                      onClick={() => onNavigate(`/team/${row.teamId}`)}
                      className={`cursor-pointer ${
                        isMatchTeam
                          ? 'bg-[#1D6FF2]/25 hover:bg-[#1D6FF2]/35'
                          : 'hover:bg-[#13294E]'
                      }`}
                    >
                      <td className="py-2.5 pl-4 pr-2 font-mono-tabular font-bold text-white">
                        {row.position}
                      </td>
                      <td className="py-2.5 px-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <TeamBadge
                            name={row.teamName}
                            shortName={row.shortName}
                            badgeUrl={row.badgeUrl}
                            primaryColor={row.primaryColor}
                            secondaryColor={row.secondaryColor}
                            size={22}
                          />
                          <span
                            className={`truncate ${
                              isMatchTeam ? 'font-bold text-[#F5C518]' : 'font-medium text-white'
                            }`}
                          >
                            {row.teamName}
                          </span>
                        </div>
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-200">
                        {row.played}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-200">
                        {row.won}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-200">
                        {row.drawn}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-200">
                        {row.lost}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular text-slate-200">
                        {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                      </td>
                      <td className="py-2.5 px-2 text-right font-mono-tabular font-extrabold text-white">
                        {row.points}
                      </td>
                      <td className="py-2.5 pl-2 pr-4">
                        <FormBadges form={row.form} size="sm" align="center" />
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
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <Shield className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              Head-to-Head Meetings
            </h2>
          </div>

          {headToHead.length === 0 ? (
            <p className="text-sm text-slate-300">
              No previous completed meetings recorded between these two clubs.
            </p>
          ) : (
            <>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-400 truncate">
                    {match.homeTeam?.shortName} Wins
                  </p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-[#1D6FF2] mt-0.5">
                    {h2hSummary.homeWins}
                  </p>
                </div>
                <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-400">Draws</p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-slate-200 mt-0.5">
                    {h2hSummary.draws}
                  </p>
                </div>
                <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3">
                  <p className="text-[11px] text-slate-400 truncate">
                    {match.awayTeam?.shortName} Wins
                  </p>
                  <p className="font-mono-tabular text-2xl font-extrabold text-[#F5C518] mt-0.5">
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
                    className="w-full text-left bg-[#091833] border border-[#18315A] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between text-xs sm:text-sm"
                  >
                    <span className="text-slate-400">{formatDateShort(h.matchDate)}</span>
                    <span className="font-bold text-white">
                      {h.homeTeam?.shortName} {h.homeScore} - {h.awayScore} {h.awayTeam?.shortName}
                    </span>
                    <span className="text-slate-400 hidden sm:inline">{h.seasonName}</span>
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

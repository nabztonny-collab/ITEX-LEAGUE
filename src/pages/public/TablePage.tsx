import { useEffect, useState } from 'react';
import { ArrowRight, Crown, Radio } from 'lucide-react';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { PlayerAvatar } from '../../components/PlayerAvatar.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import type { GroupTablePayload, PlayerRanking, Season, StandingRow } from '../../types/league.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface TablePageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

function LiveScoreChip({ liveTag }: { liveTag: NonNullable<StandingRow['liveTag']> }) {
  const colorCls =
    liveTag.outcome === 'winning'
      ? 'bg-emerald-600 text-white'
      : liveTag.outcome === 'losing'
        ? 'bg-red-600 text-white'
        : 'bg-slate-500 text-white';
  return (
    <span
      title={`Live vs ${liveTag.opponentShortName} (${liveTag.score} at ${liveTag.minuteDisplay})`}
      className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] sm:text-[10px] font-mono-tabular font-bold leading-none shrink-0 ${colorCls}`}
    >
      {liveTag.score} · {liveTag.minuteDisplay}
    </span>
  );
}

export function TablePage({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  syncVersion,
}: TablePageProps) {
  const [season, setSeason] = useState<Season | null>(null);
  const [standings, setStandings] = useState<StandingRow[]>([]);
  const [groupTables, setGroupTables] = useState<GroupTablePayload[]>([]);
  const [hasLiveAdjustments, setHasLiveAdjustments] = useState(false);
  const [showMainLeagueTable, setShowMainLeagueTable] = useState(true);
  const [topScorers, setTopScorers] = useState<PlayerRanking[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedSeasonId) return;
    const controller = new AbortController();
    setLoading((prev) => (standings.length === 0 && groupTables.length === 0 ? true : prev));
    void safeFetchJson<{
      season?: Season | null;
      standings?: StandingRow[];
      groupTables?: GroupTablePayload[];
      hasLiveAdjustments?: boolean;
      showMainLeagueTable?: boolean;
      topScorers?: PlayerRanking[];
    }>(`/api/public/standings?seasonId=${selectedSeasonId}`, { signal: controller.signal })
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        setSeason(data.season || null);
        setStandings(data.standings || []);
        setGroupTables(data.groupTables || []);
        setHasLiveAdjustments(Boolean(data.hasLiveAdjustments));
        setShowMainLeagueTable(data.showMainLeagueTable !== false);
        setTopScorers(data.topScorers || []);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [selectedSeasonId, syncVersion]);

  const tieBreakerLabels = (season?.tieBreakerOrder || 'goal_diff,goals_for')
    .split(',')
    .map((s) => {
      if (s === 'goal_diff') return 'Goal Difference';
      if (s === 'goals_for') return 'Goals Scored';
      if (s === 'head_to_head') return 'Head-to-Head';
      if (s === 'wins') return 'Most Wins';
      return s;
    })
    .join(' · ');

  const renderStandingsTableRows = (rows: StandingRow[], isGroupTable = false) =>
    rows.map((row) => {
      const isLeader = row.position === 1;
      const isQualifying = isGroupTable && Boolean(row.qualifies);
      return (
        <tr
          key={row.teamId}
          onClick={() => onNavigate(`/team/${row.teamId}`)}
          className={`cursor-pointer transition-colors ${
            isLeader
              ? 'bg-[#1D6FF2] hover:bg-[#155AD0] text-white'
              : isQualifying
                ? 'bg-emerald-50/70 dark:bg-emerald-950/35 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/45'
                : 'hover:bg-slate-50 dark:hover:bg-[#13294E]'
          }`}
        >
          <td
            className={`py-2.5 sm:py-3.5 pl-1.5 sm:pl-4 pr-0.5 sm:pr-1.5 font-mono-tabular font-bold ${
              isLeader
                ? 'border-l-4 border-[#F5C518] text-white'
                : isQualifying
                  ? 'border-l-4 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                  : 'text-slate-900 dark:text-white'
            }`}
          >
            {isLeader ? (
              <span className="inline-flex flex-col items-center justify-center leading-tight">
                <Crown className="w-3 h-3 text-[#F5C518] fill-[#F5C518] mb-0.5" aria-hidden="true" />
                <span>{row.position}</span>
              </span>
            ) : (
              row.position
            )}
          </td>
          <td className="py-2.5 sm:py-3.5 px-1 sm:px-2">
            <div className="flex items-center gap-1 sm:gap-2.5 min-w-0 flex-wrap">
              <span className="shrink-0 hidden min-[350px]:inline-flex">
                <TeamBadge
                  name={row.teamName}
                  shortName={row.shortName}
                  badgeUrl={row.badgeUrl}
                  primaryColor={row.primaryColor}
                  secondaryColor={row.secondaryColor}
                  size={20}
                  className="sm:w-7 sm:h-7"
                />
              </span>
              <span
                className={`font-bold leading-tight break-words ${
                  isLeader ? 'text-white' : 'text-slate-900 dark:text-white'
                }`}
              >
                {row.teamName}
              </span>
              {isGroupTable && isLeader && isQualifying && (
                <span
                  title="Table Leader & Qualifying Spot"
                  className="px-1.5 py-0.5 rounded bg-emerald-500 text-white text-[9px] font-extrabold uppercase tracking-wider shrink-0"
                >
                  Q
                </span>
              )}
              {row.liveTag && <LiveScoreChip liveTag={row.liveTag} />}
            </div>
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-700 dark:text-slate-100'
            }`}
          >
            {row.played}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular font-semibold ${
              isLeader ? 'text-white' : 'text-slate-900 dark:text-white'
            }`}
          >
            {row.won}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-700 dark:text-slate-100'
            }`}
          >
            {row.drawn}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-700 dark:text-slate-100'
            }`}
          >
            {row.lost}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-600 dark:text-slate-200'
            }`}
          >
            {row.goalsFor}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-600 dark:text-slate-200'
            }`}
          >
            {row.goalsAgainst}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-0.5 sm:px-2 text-center font-mono-tabular ${
              isLeader ? 'text-white' : 'text-slate-700 dark:text-slate-100'
            }`}
          >
            {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
          </td>
          <td
            className={`py-2.5 sm:py-3.5 px-1 sm:px-2.5 text-center font-mono-tabular font-extrabold ${
              isLeader ? 'text-white' : 'text-slate-900 dark:text-white'
            }`}
          >
            {row.points}
          </td>
          <td className="py-2.5 sm:py-3.5 pl-0.5 sm:pl-2 pr-1.5 sm:pr-4">
            <FormBadges form={row.form} size="xs" align="center" />
          </td>
        </tr>
      );
    });

  return (
    <div className="max-w-7xl mx-auto px-2.5 sm:px-6 py-4 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 px-1 sm:px-0">
        <div className="flex items-center gap-2.5">
          <ModernTrophyIcon className="w-7 h-7 text-[#1D6FF2] dark:text-[#F5C518]" />
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
                {groupTables.length > 0 && !showMainLeagueTable ? 'Group Standings' : 'League Table'}
              </h1>
              {hasLiveAdjustments && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[11px] font-bold">
                  <Radio className="w-3 h-3 animate-pulse" />
                  LIVE Adjusted
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {showMainLeagueTable
                ? 'Calculated exclusively from League Matchday fixtures (excluding knockouts & friendlies), updated concurrently during live matches.'
                : groupTables.length > 0
                  ? 'Independent group stage standings determining knockout qualifiers, updated concurrently during live matches.'
                  : 'Knockout and friendly competitions do not affect the league points table.'}
            </p>
          </div>
        </div>

        <select
          aria-label="Select Season"
          value={selectedSeasonId ?? ''}
          onChange={(e) => onSelectSeason(Number(e.target.value))}
          className="min-h-[42px] bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-xs sm:text-sm font-semibold rounded-xl px-3 sm:px-4"
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {/* Main League Table (Shown for League competitions) */}
      {showMainLeagueTable && (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden shadow-xs">
          {loading && standings.length === 0 ? (
            <div className="p-5 space-y-3">
              {[1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className="h-10 rounded-lg bg-slate-200 dark:bg-[#142D57] animate-pulse" />
              ))}
            </div>
          ) : (
            <div className="w-full overflow-hidden">
              <table className="w-full table-auto border-collapse text-[10px] min-[390px]:text-[11px] sm:text-xs md:text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#091833] text-slate-500 dark:text-slate-300 border-b border-slate-200 dark:border-[#1B335C] text-[9px] min-[390px]:text-[10px] sm:text-[11px] uppercase tracking-tight sm:tracking-wider">
                    <th className="py-2.5 pl-1.5 sm:pl-4 pr-0.5 sm:pr-1.5 text-left font-bold">#</th>
                    <th className="py-2.5 px-1 sm:px-2 text-left font-bold">Club</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">MP</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">W</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">D</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">L</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">GF</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">GA</th>
                    <th className="py-2.5 px-0.5 sm:px-2 text-center font-bold">GD</th>
                    <th className="py-2.5 px-1 sm:px-2.5 text-center font-bold text-slate-900 dark:text-white">PTS</th>
                    <th className="py-2.5 pl-0.5 sm:pl-2 pr-1.5 sm:pr-4 text-center font-bold whitespace-nowrap">
                      Last 5
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#172D52]">
                  {renderStandingsTableRows(standings, false)}
                  {standings.length === 0 && (
                    <tr>
                      <td colSpan={11} className="py-8 text-center text-sm text-slate-500 dark:text-slate-300">
                        No teams registered in this competition yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {season && (
            <div className="px-3 sm:px-5 py-3 bg-slate-50 dark:bg-[#091833] border-t border-slate-200 dark:border-[#1B335C] text-[11px] sm:text-xs text-slate-600 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-3">
                <span>
                  Points: Win {season.pointsWin} · Draw {season.pointsDraw} · Loss {season.pointsLoss}
                </span>
                {hasLiveAdjustments && (
                  <span className="inline-flex items-center gap-2 text-[10px] font-semibold">
                    <span className="inline-block w-2 h-2 rounded-full bg-emerald-600" /> Winning
                    <span className="inline-block w-2 h-2 rounded-full bg-slate-500" /> Drawing
                    <span className="inline-block w-2 h-2 rounded-full bg-red-600" /> Losing
                  </span>
                )}
              </div>
              <span>Form: oldest → latest · Tie-breakers: {tieBreakerLabels}</span>
            </div>
          )}
        </div>
      )}

      {/* Independent Group Stage Tables */}
      {groupTables.length > 0 && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 px-1">
            <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0A2558] dark:text-[#F5C518] tracking-wide">
              Group Stage Tables
            </h2>
            <span className="text-xs text-slate-600 dark:text-slate-300">
              Blue &amp; Gold Crown (#1): Table Leader · Emerald: Qualifying spots.
            </span>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-2 gap-4">
            {groupTables.map((gt) => (
              <div
                key={gt.groupName}
                className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden shadow-xs"
              >
                <div className="px-4 py-3 bg-slate-50 dark:bg-[#091833] border-b border-slate-200 dark:border-[#1B335C] flex items-center justify-between gap-2">
                  <span className="font-display text-lg font-extrabold text-slate-900 dark:text-white">
                    {gt.groupName}
                  </span>
                  <span className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
                    Top {gt.qualifiersCount} Advance
                  </span>
                </div>
                <div className="w-full overflow-hidden">
                  <table className="w-full table-auto border-collapse text-[10px] min-[390px]:text-[11px] sm:text-xs">
                    <thead>
                      <tr className="bg-slate-50/70 dark:bg-[#071428]/70 text-slate-500 dark:text-slate-300 border-b border-slate-200 dark:border-[#1B335C] text-[9px] sm:text-[10px] uppercase">
                        <th className="py-2 pl-2 pr-1 text-left font-bold">#</th>
                        <th className="py-2 px-1.5 text-left font-bold">Club</th>
                        <th className="py-2 px-1 text-center font-bold">MP</th>
                        <th className="py-2 px-1 text-center font-bold">W</th>
                        <th className="py-2 px-1 text-center font-bold">D</th>
                        <th className="py-2 px-1 text-center font-bold">L</th>
                        <th className="py-2 px-1 text-center font-bold">GF</th>
                        <th className="py-2 px-1 text-center font-bold">GA</th>
                        <th className="py-2 px-1 text-center font-bold">GD</th>
                        <th className="py-2 px-1.5 text-center font-bold text-slate-900 dark:text-white">PTS</th>
                        <th className="py-2 pl-1 pr-2 text-center font-bold">Last 5</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-[#172D52]">
                      {renderStandingsTableRows(gt.standings, true)}
                      {gt.standings.length === 0 && (
                        <tr>
                          <td colSpan={11} className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                            No teams assigned to {gt.groupName} yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!showMainLeagueTable && groupTables.length === 0 && !loading && (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-8 text-center">
          <ModernTrophyIcon className="w-8 h-8 text-[#1D6FF2] dark:text-[#F5C518] mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            This competition uses a Knockout / Friendly format
          </p>
          <p className="text-xs text-slate-600 dark:text-slate-300 mt-1">
            Fixtures in this competition do not affect the league standings table. View Fixtures or Results for match brackets and scores.
          </p>
        </div>
      )}

      {/* Top Scorers Section */}
      <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 shadow-xs">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#0A2558] dark:text-[#F5C518] tracking-wide">
            Top Scorers
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/stats')}
            className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1"
          >
            View All <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {topScorers.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-300">No goalscorers recorded for this competition yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
            {topScorers.slice(0, 5).map((sc, idx) => (
              <button
                key={`${sc.playerName}-${sc.teamId}`}
                type="button"
                onClick={() => onNavigate(sc.playerId ? `/player/${sc.playerId}` : `/team/${sc.teamId}`)}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#13294E] px-2 -mx-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-tabular text-sm font-bold text-slate-500 dark:text-slate-400 w-5">
                    {idx + 1}
                  </span>
                  <PlayerAvatar
                    name={sc.playerName}
                    photoUrl={sc.playerPhotoUrl}
                    size={34}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{sc.playerName}</p>
                    <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full">
                      {sc.teamName}
                    </span>
                  </div>
                </div>
                <span className="font-mono-tabular text-lg font-extrabold text-[#1D6FF2] dark:text-white shrink-0">
                  {sc.goals}
                </span>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

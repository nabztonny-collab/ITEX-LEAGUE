import { useEffect, useState } from 'react';
import { ArrowRight, Trophy } from 'lucide-react';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import type { PlayerRanking, Season, StandingRow } from '../../types/league.ts';

interface TablePageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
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
  const [topScorers, setTopScorers] = useState<PlayerRanking[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedSeasonId) return;
    let cancelled = false;
    setLoading(true);
    fetch(`/api/public/standings?seasonId=${selectedSeasonId}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelled) return;
        setSeason(data.season || null);
        setStandings(data.standings || []);
        setTopScorers(data.topScorers || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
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

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Trophy className="w-7 h-7 text-[#F5C518]" />
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide">
              League Table
            </h1>
            <p className="text-xs sm:text-sm text-slate-300">
              Automatically calculated from confirmed tournament results.
            </p>
          </div>
        </div>

        <select
          aria-label="Select Season"
          value={selectedSeasonId ?? ''}
          onChange={(e) => onSelectSeason(Number(e.target.value))}
          className="min-h-[44px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm font-semibold rounded-xl px-4"
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {/* Standings Table */}
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-6 space-y-3">
            {[1, 2, 3, 4, 5, 6].map((i) => (
              <div key={i} className="h-10 rounded-lg bg-[#142D57] animate-pulse" />
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm min-w-[680px]">
              <thead>
                <tr className="bg-[#091833] text-slate-300 border-b border-[#1B335C] text-[11px] uppercase tracking-wider">
                  <th className="py-3 pl-3 sm:pl-5 pr-2 text-left font-bold">#</th>
                  <th className="py-3 px-2 text-left font-bold">Club</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">MP</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">W</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">D</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">L</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">GF</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">GA</th>
                  <th className="py-3 px-1.5 sm:px-2.5 text-center font-bold">GD</th>
                  <th className="py-3 px-2 sm:px-3 text-center font-bold text-white">PTS</th>
                  <th className="py-3 pl-2 pr-4 text-center font-bold">Last 5</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#172D52]">
                {standings.map((row) => (
                  <tr
                    key={row.teamId}
                    onClick={() => onNavigate(`/team/${row.teamId}`)}
                    className={`cursor-pointer transition-colors ${
                      row.position === 1
                        ? 'bg-[#15803D]/85 hover:bg-[#166534]'
                        : 'hover:bg-[#13294E]'
                    }`}
                  >
                    <td
                      className={`py-3.5 pl-3 sm:pl-5 pr-2 font-mono-tabular font-bold text-white ${
                        row.position === 1 ? 'border-l-2 border-[#F5C518]' : ''
                      }`}
                    >
                      {row.position}
                    </td>
                    <td className="py-3.5 px-2">
                      <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                        <TeamBadge
                          name={row.teamName}
                          shortName={row.shortName}
                          badgeUrl={row.badgeUrl}
                          primaryColor={row.primaryColor}
                          secondaryColor={row.secondaryColor}
                          size={28}
                        />
                        <span className="font-bold text-white whitespace-nowrap">
                          {row.teamName}
                        </span>
                      </div>
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-100">
                      {row.played}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-white font-semibold">
                      {row.won}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-100">
                      {row.drawn}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-100">
                      {row.lost}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-200">
                      {row.goalsFor}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-200">
                      {row.goalsAgainst}
                    </td>
                    <td className="py-3.5 px-1.5 sm:px-2.5 text-center font-mono-tabular text-slate-100">
                      {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                    </td>
                    <td className="py-3.5 px-2 sm:px-3 text-center font-mono-tabular font-extrabold text-white">
                      {row.points}
                    </td>
                    <td className="py-3.5 pl-2 pr-4">
                      <FormBadges form={row.form} align="center" />
                    </td>
                  </tr>
                ))}
                {standings.length === 0 && (
                  <tr>
                    <td colSpan={11} className="py-8 text-center text-sm text-slate-300">
                      No teams registered in this season yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {season && (
          <div className="px-4 sm:px-5 py-3 bg-[#091833] border-t border-[#1B335C] text-xs text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>
              Points: Win {season.pointsWin} · Draw {season.pointsDraw} · Loss {season.pointsLoss}
            </span>
            <span>Tie-breakers: {tieBreakerLabels}</span>
          </div>
        )}
      </div>

      {/* Top Scorers Section (matches League Table screenshot) */}
      <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-display text-xl sm:text-2xl font-bold text-[#F5C518] tracking-wide">
            Top Scorers
          </h2>
          <button
            type="button"
            onClick={() => onNavigate('/stats')}
            className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
          >
            View All <ArrowRight className="w-4 h-4" />
          </button>
        </div>

        {topScorers.length === 0 ? (
          <p className="text-sm text-slate-300">No goalscorers recorded for this season yet.</p>
        ) : (
          <div className="divide-y divide-[#172D52]">
            {topScorers.slice(0, 5).map((sc, idx) => (
              <button
                key={`${sc.playerName}-${sc.teamId}`}
                type="button"
                onClick={() => onNavigate(sc.playerId ? `/player/${sc.playerId}` : `/team/${sc.teamId}`)}
                className="w-full py-3 flex items-center justify-between gap-3 text-left hover:bg-[#13294E] px-2 -mx-2 rounded-lg transition-colors"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="font-mono-tabular text-sm font-bold text-slate-400 w-5">
                    {idx + 1}
                  </span>
                  <TeamBadge
                    name={sc.teamName}
                    badgeUrl={sc.badgeUrl}
                    primaryColor={sc.primaryColor}
                    secondaryColor={sc.secondaryColor}
                    size={32}
                  />
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-white truncate">{sc.playerName}</p>
                    <p className="text-xs text-slate-400 truncate">({sc.teamName})</p>
                  </div>
                </div>
                <span className="font-mono-tabular text-lg font-extrabold text-white shrink-0">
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

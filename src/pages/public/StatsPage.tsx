import { useEffect, useState } from 'react';
import { Award, BarChart3, Shield, TrendingUp } from 'lucide-react';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { PlayerAvatar } from '../../components/PlayerAvatar.tsx';
import type { PlayerRanking, Season, StandingRow } from '../../types/league.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface StatsPayload {
  season: Season | null;
  teamStats: {
    standings: StandingRow[];
    mostWins: StandingRow[];
    mostGoals: StandingRow[];
    bestDefence: StandingRow[];
    highestGD: StandingRow[];
    mostPoints: StandingRow[];
    winningStreaks: StandingRow[];
  };
  playerStats: {
    topScorers: PlayerRanking[];
    topAssists: PlayerRanking[];
    mostAppearances: PlayerRanking[];
    motmLeaders: PlayerRanking[];
  };
}

interface StatsPageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function StatsPage({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  syncVersion,
}: StatsPageProps) {
  const [data, setData] = useState<StatsPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!selectedSeasonId) return;
    const controller = new AbortController();
    setLoading((prev) => (!data ? true : prev));
    void safeFetchJson<StatsPayload>(`/api/public/stats?seasonId=${selectedSeasonId}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && res) setData(res);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeasonId, syncVersion]);

  const maxGoals = Math.max(1, ...(data?.teamStats.mostGoals.map((t) => t.goalsFor) ?? [1]));

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="w-7 h-7 text-[#B45309] dark:text-[#F5C518]" />
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
              Statistics Centre
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              Team attack, defensive records, streaks, and verified player leaderboards.
            </p>
          </div>
        </div>

        <select
          aria-label="Select Season"
          value={selectedSeasonId ?? ''}
          onChange={(e) => onSelectSeason(Number(e.target.value))}
          className="min-h-[44px] bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm font-semibold rounded-xl px-4"
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>
      </div>

      {loading && !data ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-60 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : !data ? null : (
        <>
          {/* Visual Attack vs Defence Bar Chart */}
          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-wide">
                Goals Scored vs Goals Conceded
              </h2>
              <div className="flex items-center gap-4 text-xs text-slate-600 dark:text-slate-300">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#1D6FF2]" /> Goals For (GF)
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-3 h-3 rounded-xs bg-[#F5C518]" /> Goals Against (GA)
                </span>
              </div>
            </div>

            <div className="space-y-3.5">
              {data.teamStats.standings.map((team) => {
                const gfPct = Math.round((team.goalsFor / maxGoals) * 100);
                const gaPct = Math.round((team.goalsAgainst / maxGoals) * 100);
                return (
                  <div key={team.teamId} className="space-y-1">
                    <div className="flex items-center justify-between text-xs sm:text-sm">
                      <button
                        type="button"
                        onClick={() => onNavigate(`/team/${team.teamId}`)}
                        className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white hover:text-[#1D6FF2] dark:hover:text-[#F5C518]"
                      >
                        <TeamBadge
                          name={team.teamName}
                          shortName={team.shortName}
                          badgeUrl={team.badgeUrl}
                          primaryColor={team.primaryColor}
                          secondaryColor={team.secondaryColor}
                          size={22}
                        />
                        <span>{team.teamName}</span>
                      </button>
                      <span className="font-mono-tabular text-xs text-slate-600 dark:text-slate-300">
                        {team.goalsFor} GF / {team.goalsAgainst} GA
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2.5 w-full bg-slate-200 dark:bg-[#071428] rounded-full overflow-hidden">
                        <div
                          style={{ width: `${gfPct}%` }}
                          className="h-full bg-[#1D6FF2] rounded-full"
                        />
                      </div>
                      <div className="h-2 w-full bg-slate-200 dark:bg-[#071428] rounded-full overflow-hidden">
                        <div
                          style={{ width: `${gaPct}%` }}
                          className="h-full bg-[#F5C518] rounded-full"
                        />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          {/* 6 Team Stat Leaderboards */}
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                title: 'Most Points',
                icon: ModernTrophyIcon,
                rows: data.teamStats.mostPoints,
                metric: (t: StandingRow) => `${t.points} PTS`,
              },
              {
                title: 'Most Wins',
                icon: Award,
                rows: data.teamStats.mostWins,
                metric: (t: StandingRow) => `${t.won} W`,
              },
              {
                title: 'Most Goals Scored',
                icon: TrendingUp,
                rows: data.teamStats.mostGoals,
                metric: (t: StandingRow) => `${t.goalsFor} GF`,
              },
              {
                title: 'Best Defence (Fewest Conceded)',
                icon: Shield,
                rows: data.teamStats.bestDefence,
                metric: (t: StandingRow) => `${t.goalsAgainst} GA`,
              },
              {
                title: 'Highest Goal Difference',
                icon: BarChart3,
                rows: data.teamStats.highestGD,
                metric: (t: StandingRow) =>
                  t.goalDifference > 0 ? `+${t.goalDifference}` : `${t.goalDifference}`,
              },
              {
                title: 'Best Winning Streaks',
                icon: TrendingUp,
                rows: data.teamStats.winningStreaks,
                metric: (t: StandingRow) => `${t.bestWinStreak ?? 0} W streak`,
              },
            ].map((card) => {
              const Icon = card.icon;
              return (
                <section
                  key={card.title}
                  className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 space-y-3"
                >
                  <div className="flex items-center gap-2 border-b border-slate-200 dark:border-[#18315A] pb-2.5">
                    <Icon className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
                    <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white tracking-wide">
                      {card.title}
                    </h3>
                  </div>
                  <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                    {card.rows.slice(0, 5).map((t, i) => (
                      <button
                        key={t.teamId}
                        type="button"
                        onClick={() => onNavigate(`/team/${t.teamId}`)}
                        className="w-full py-2 flex items-center justify-between text-xs sm:text-sm hover:bg-slate-50 dark:hover:bg-[#13294E] px-1.5 -mx-1.5 rounded-lg"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400 w-4">
                            {i + 1}
                          </span>
                          <TeamBadge
                            name={t.teamName}
                            shortName={t.shortName}
                            badgeUrl={t.badgeUrl}
                            primaryColor={t.primaryColor}
                            secondaryColor={t.secondaryColor}
                            size={24}
                          />
                          <span className="font-semibold text-slate-900 dark:text-white truncate">
                            {t.teamName}
                          </span>
                        </div>
                        <span className="font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518] shrink-0">
                          {card.metric(t)}
                        </span>
                      </button>
                    ))}
                  </div>
                </section>
              );
            })}
          </div>

          {/* Player Statistics */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {[
              { title: 'Top Scorers', rows: data.playerStats.topScorers, unit: 'Goals' },
              { title: 'Top Assists', rows: data.playerStats.topAssists, unit: 'Assists' },
              { title: 'Most Appearances', rows: data.playerStats.mostAppearances, unit: 'Apps' },
              { title: 'Player of the Match Awards', rows: data.playerStats.motmLeaders, unit: 'Awards' },
            ].map((board) => (
              <section
                key={board.title}
                className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 space-y-3"
              >
                <div className="flex items-center justify-between border-b border-slate-200 dark:border-[#18315A] pb-2.5">
                  <h3 className="font-display text-xl font-bold text-[#B45309] dark:text-[#F5C518] tracking-wide">
                    {board.title}
                  </h3>
                  <span className="text-xs text-slate-500 dark:text-slate-400">{board.unit}</span>
                </div>
                {board.rows.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                    No verified {board.unit.toLowerCase()} recorded for this season yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                    {board.rows.slice(0, 6).map((p, idx) => (
                      <button
                        key={`${p.playerName}-${p.teamId}-${idx}`}
                        type="button"
                        onClick={() => onNavigate(p.playerId ? `/player/${p.playerId}` : `/team/${p.teamId}`)}
                        className="w-full py-2.5 flex items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-[#13294E] px-2 -mx-2 rounded-lg"
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span className="font-mono-tabular text-xs text-slate-500 dark:text-slate-400 w-4">
                            {idx + 1}
                          </span>
                          <PlayerAvatar
                            name={p.playerName}
                            photoUrl={p.playerPhotoUrl}
                            size={32}
                          />
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">
                              {p.playerName}
                            </p>
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full">
                              {p.teamName}
                            </span>
                          </div>
                        </div>
                        <span className="font-mono-tabular text-base font-extrabold text-slate-900 dark:text-white shrink-0">
                          {p.value ?? p.goals ?? 0}
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

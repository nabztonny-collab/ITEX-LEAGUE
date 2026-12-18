import { useEffect, useState } from 'react';
import { Award, History } from 'lucide-react';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { Season, StandingRow, TeamSummary } from '../../types/league.ts';
import { formatDateShort, formatLabel } from '../../utils/format.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface SeasonArchiveItem extends Season {
  championTeam: TeamSummary | null;
  teamCount: number;
  totalMatches: number;
  completedMatches: number;
  topStandings: StandingRow[];
  awards: Array<{
    id: number;
    title: string;
    category: string;
    recipientName: string;
    metricValue: string;
  }>;
}

interface SeasonsPageProps {
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function SeasonsPage({ onSelectSeason, onNavigate, syncVersion }: SeasonsPageProps) {
  const [seasons, setSeasons] = useState<SeasonArchiveItem[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (seasons.length === 0 ? true : prev));
    void safeFetchJson<{ seasons?: SeasonArchiveItem[] }>('/api/public/seasons', {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted && res) setSeasons(res.seasons || []);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncVersion]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      <div className="flex items-center gap-2.5">
        <History className="w-7 h-7 text-[#B45309] dark:text-[#F5C518]" />
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
            Seasons Archive
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Historical tournament editions, champions, awards, and preserved competition records.
          </p>
        </div>
      </div>

      {loading && seasons.length === 0 ? (
        <div className="space-y-4">
          {[1, 2].map((i) => (
            <div key={i} className="h-52 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : (
        <div className="space-y-5">
          {seasons.map((s) => (
            <section
              key={s.id}
              className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 sm:p-6 space-y-5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-200 dark:border-[#18315A] pb-4">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span
                      className={`font-bold ${
                        s.status === 'active'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : s.status === 'upcoming'
                            ? 'text-[#1D6FF2] dark:text-[#60A5FA]'
                            : 'text-[#B45309] dark:text-[#F5C518]'
                      }`}
                    >
                      {s.status.toUpperCase()}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatLabel(s.competitionFormat)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {formatDateShort(s.startDate)} – {formatDateShort(s.endDate)}
                    </span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white mt-1">
                    {s.name}
                  </h2>
                  {s.description && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1">
                      {s.description}
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSeason(s.id);
                      onNavigate('/table');
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs sm:text-sm font-semibold"
                  >
                    View Full Standings
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onSelectSeason(s.id);
                      onNavigate('/results');
                    }}
                    className="min-h-[42px] px-4 py-2 rounded-xl bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1E3A6B] hover:border-[#F5C518] text-slate-900 dark:text-white text-xs sm:text-sm font-semibold"
                  >
                    Season Results
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                {/* Champion & Summary */}
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-4 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-bold text-[#B45309] dark:text-[#F5C518]">
                    <ModernTrophyIcon className="w-4 h-4" />
                    <span>{s.championTeam ? 'Season Champion' : 'Edition Overview'}</span>
                  </div>
                  {s.championTeam ? (
                    <button
                      type="button"
                      onClick={() => onNavigate(`/team/${s.championTeam!.id}`)}
                      className="flex items-center gap-3 text-left hover:opacity-90"
                    >
                      <TeamBadge
                        name={s.championTeam.name}
                        shortName={s.championTeam.shortName}
                        badgeUrl={s.championTeam.badgeUrl}
                        primaryColor={s.championTeam.primaryColor}
                        secondaryColor={s.championTeam.secondaryColor}
                        size={44}
                      />
                      <div>
                        <p className="font-display text-xl font-bold text-slate-900 dark:text-white">
                          {s.championTeam.name}
                        </p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Title Holder</p>
                      </div>
                    </button>
                  ) : (
                    <p className="text-sm text-slate-600 dark:text-slate-300">
                      Title race currently in progress.
                    </p>
                  )}

                  <div className="pt-2 border-t border-slate-200 dark:border-[#172D52] flex items-center justify-between text-xs text-slate-600 dark:text-slate-300 font-mono-tabular">
                    <span>{s.teamCount} Clubs</span>
                    <span>
                      {s.completedMatches}/{s.totalMatches} Matches Played
                    </span>
                  </div>
                </div>

                {/* Top Standings Preview */}
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-4 space-y-2">
                  <p className="text-xs font-bold text-slate-600 dark:text-slate-300">Top Standings</p>
                  {s.topStandings.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">No standings recorded.</p>
                  ) : (
                    <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                      {s.topStandings.map((st) => (
                        <div
                          key={st.teamId}
                          className="py-1.5 flex items-center justify-between text-xs"
                        >
                          <span className="text-slate-900 dark:text-white font-semibold truncate">
                            {st.position}. {st.teamName}
                          </span>
                          <span className="font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518]">
                            {st.points} PTS
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Honours & Awards */}
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-4 space-y-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                    <Award className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
                    <span>Honours &amp; Awards</span>
                  </div>
                  {s.awards.length === 0 ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Awards pending season completion.
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {s.awards.map((aw) => (
                        <div key={aw.id} className="text-xs">
                          <p className="text-slate-500 dark:text-slate-400">{aw.title}</p>
                          <p className="font-bold text-slate-900 dark:text-white">
                            {aw.recipientName}{' '}
                            {aw.metricValue && (
                              <span className="text-[#B45309] dark:text-[#F5C518]">
                                ({aw.metricValue})
                              </span>
                            )}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

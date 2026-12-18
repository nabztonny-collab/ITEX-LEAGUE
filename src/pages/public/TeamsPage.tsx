import { useEffect, useState } from 'react';
import { ChevronRight, Search, Users } from 'lucide-react';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { Season, TeamDetail } from '../../types/league.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface TeamsPageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function TeamsPage({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  syncVersion,
}: TeamsPageProps) {
  const [teams, setTeams] = useState<TeamDetail[]>([]);
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (teams.length === 0 ? true : prev));
    const qs = selectedSeasonId ? `?seasonId=${selectedSeasonId}` : '';
    void safeFetchJson<{ teams?: TeamDetail[] }>(`/api/public/teams${qs}`, {
      signal: controller.signal,
    })
      .then((data) => {
        if (!controller.signal.aborted && data) setTeams(data.teams || []);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSeasonId, syncVersion]);

  const filtered = teams.filter((t) =>
    `${t.name} ${t.shortName} ${t.managerName}`.toLowerCase().includes(query.trim().toLowerCase())
  );

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
            Teams Directory
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Explore club profiles, managers, registered squads, and season form.
          </p>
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

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search club name or manager..."
          className="w-full min-h-[44px] pl-10 pr-4 rounded-xl bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
        />
      </div>

      {loading && teams.length === 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {[1, 2, 3, 4, 5, 6].map((i) => (
            <div key={i} className="h-44 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-10 text-center">
          <Users className="w-9 h-9 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No clubs matched your search.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map((team) => (
            <button
              key={team.id}
              type="button"
              onClick={() => onNavigate(`/team/${team.id}`)}
              className="w-full text-left bg-white dark:bg-[#0E2242] hover:bg-slate-50 dark:hover:bg-[#122B52] border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] rounded-2xl p-5 flex flex-col justify-between gap-4 transition-colors"
            >
              <div className="flex items-start gap-4">
                <TeamBadge
                  name={team.name}
                  shortName={team.shortName}
                  badgeUrl={team.badgeUrl}
                  primaryColor={team.primaryColor}
                  secondaryColor={team.secondaryColor}
                  size={56}
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white truncate">
                      {team.name}
                    </h2>
                    {team.standing && (
                      <span className="font-mono-tabular text-xs font-bold text-[#B45309] dark:text-[#F5C518] shrink-0">
                        #{team.standing.position}
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                    {team.motto || 'ITEX League Club'}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-1.5">
                    Manager:{' '}
                    <span className="text-slate-800 dark:text-slate-200 font-medium">
                      {team.managerName || 'TBA'}
                    </span>
                  </p>
                </div>
              </div>

              <div className="pt-3 border-t border-slate-200 dark:border-[#18315A] flex items-center justify-between text-xs">
                <div className="flex items-center gap-3 font-mono-tabular text-slate-600 dark:text-slate-300">
                  <span>P {team.standing?.played ?? 0}</span>
                  <span>W {team.standing?.won ?? 0}</span>
                  <span className="text-[#B45309] dark:text-[#F5C518] font-bold">
                    PTS {team.standing?.points ?? 0}
                  </span>
                </div>
                <span className="text-[#1D6FF2] dark:text-[#60A5FA] font-semibold inline-flex items-center gap-1">
                  Profile <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

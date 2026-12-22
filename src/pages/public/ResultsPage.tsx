import { useEffect, useState } from 'react';
import { Award, MapPin } from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, Season, TeamDetail, TeamSummary } from '../../types/league.ts';
import { formatDateShort } from '../../utils/format.ts';
import { formatStageLabel } from '../../utils/matchHelpers.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface ResultsPageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function ResultsPage({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  syncVersion,
}: ResultsPageProps) {
  const [results, setResults] = useState<FixtureItem[]>([]);
  const [teams, setTeams] = useState<TeamDetail[]>([]);
  const [teamFilter, setTeamFilter] = useState('');
  const [seasonFilter, setSeasonFilter] = useState<string>('all');
  const [loading, setLoading] = useState(true);
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (results.length === 0 ? true : prev));
    const params = new URLSearchParams({ seasonId: seasonFilter || 'all' });
    if (teamFilter) params.set('teamId', teamFilter);

    const teamsUrl =
      seasonFilter && seasonFilter !== 'all'
        ? `/api/public/teams?seasonId=${seasonFilter}`
        : selectedSeasonId
          ? `/api/public/teams?seasonId=${selectedSeasonId}`
          : '/api/public/teams';

    void Promise.all([
      safeFetchJson<{ results?: FixtureItem[] }>(`/api/public/results?${params.toString()}`, {
        signal: controller.signal,
      }),
      safeFetchJson<{ teams?: TeamDetail[] }>(teamsUrl, { signal: controller.signal }),
    ])
      .then(([resData, tmData]) => {
        if (controller.signal.aborted) return;
        if (resData) setResults(resData.results || []);
        if (tmData) setTeams(tmData.teams || []);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [seasonFilter, selectedSeasonId, teamFilter, syncVersion]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
            Match Results
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            Latest confirmed scores across league fixtures, cups, group matches, and friendlies.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter Results by Team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="min-h-[44px] bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm rounded-xl px-3"
          >
            <option value="">All Clubs</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

          <select
            aria-label="Select Competition"
            value={seasonFilter}
            onChange={(e) => {
              const val = e.target.value;
              setSeasonFilter(val);
              if (val !== 'all') onSelectSeason(Number(val));
            }}
            className="min-h-[44px] bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm font-semibold rounded-xl px-4"
          >
            <option value="all">All Competitions &amp; Friendlies</option>
            {seasons.map((s) => (
              <option key={s.id} value={String(s.id)}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      {loading && results.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-10 text-center">
          <Award className="w-9 h-9 text-[#1D6FF2] dark:text-[#F5C518] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">No confirmed results yet</h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
            Completed match results will appear here automatically once published by league officials.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {results.map((m) => (
            <div
              key={m.id}
              role="button"
              tabIndex={0}
              onClick={() => onNavigate(`/match/${m.id}`)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onNavigate(`/match/${m.id}`);
                }
              }}
              className="@container w-full min-w-0 text-left cursor-pointer bg-white dark:bg-[#0E2242] hover:bg-slate-50 dark:hover:bg-[#122B52] border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] rounded-2xl p-3 sm:p-4 transition-colors shadow-xs"
            >
              <div className="flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mb-3">
                <span className="truncate min-w-0">
                  {m.seasonName ? `${m.seasonName} · ` : ''}
                  {formatStageLabel(m.stage, m.matchweek)}
                  {m.groupName ? ` · ${m.groupName}` : ''} · {formatDateShort(m.matchDate)}
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-bold shrink-0 whitespace-nowrap">Full Time</span>
              </div>

              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:gap-x-3 gap-y-2">
                <div className="flex items-center justify-center sm:justify-start gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.homeTeam) {
                        setSelectedClub({ team: m.homeTeam, seasonId: m.seasonId });
                      }
                    }}
                    title="View club Last 5 form"
                    aria-label={`View ${m.homeTeam?.name ?? 'Home'} Last 5 form`}
                    className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                  >
                    <TeamBadge
                      name={m.homeTeam?.name ?? 'Home'}
                      shortName={m.homeTeam?.shortName}
                      badgeUrl={m.homeTeam?.badgeUrl}
                      primaryColor={m.homeTeam?.primaryColor}
                      secondaryColor={m.homeTeam?.secondaryColor}
                      redCardsCount={m.redCardsHome}
                      size={36}
                    />
                  </button>
                  <span className="hidden sm:block min-w-0 text-[clamp(0.75rem,3cqw,1rem)] font-bold tracking-tight text-slate-900 dark:text-white leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                    {m.homeTeam?.name}
                  </span>
                </div>

                <div className="shrink-0 whitespace-nowrap px-2.5 sm:px-3.5 py-1.5 rounded-xl bg-[#0D2B6B] dark:bg-[#071428] border border-[#1F427A] text-center leading-tight min-w-[62px] sm:min-w-[78px]">
                  <div className="font-mono-tabular text-[clamp(0.95rem,5cqw,1.25rem)] font-extrabold text-[#F5C518] leading-none whitespace-nowrap">
                    {m.homeScore ?? 0} - {m.awayScore ?? 0}
                  </div>
                  {m.penaltiesHomeScore !== null &&
                  m.penaltiesHomeScore !== undefined &&
                  m.penaltiesAwayScore !== null &&
                  m.penaltiesAwayScore !== undefined ? (
                    <div className="font-mono-tabular text-[10px] font-bold text-slate-200 mt-0.5 whitespace-nowrap">
                      Pens {m.penaltiesHomeScore}-{m.penaltiesAwayScore}
                    </div>
                  ) : m.extraTimeEnabled ? (
                    <div className="text-[10px] font-bold text-slate-200 mt-0.5 whitespace-nowrap">AET</div>
                  ) : null}
                </div>

                <div className="flex items-center justify-center sm:justify-end gap-2 min-w-0">
                  <span className="hidden sm:block min-w-0 text-[clamp(0.75rem,3cqw,1rem)] font-bold tracking-tight text-slate-900 dark:text-white leading-tight whitespace-nowrap overflow-hidden text-ellipsis text-right">
                    {m.awayTeam?.name}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.awayTeam) {
                        setSelectedClub({ team: m.awayTeam, seasonId: m.seasonId });
                      }
                    }}
                    title="View club Last 5 form"
                    aria-label={`View ${m.awayTeam?.name ?? 'Away'} Last 5 form`}
                    className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                  >
                    <TeamBadge
                      name={m.awayTeam?.name ?? 'Away'}
                      shortName={m.awayTeam?.shortName}
                      badgeUrl={m.awayTeam?.badgeUrl}
                      primaryColor={m.awayTeam?.primaryColor}
                      secondaryColor={m.awayTeam?.secondaryColor}
                      redCardsCount={m.redCardsAway}
                      size={36}
                    />
                  </button>
                </div>

                <div className="col-span-3 grid grid-cols-2 gap-2 items-center min-w-0 sm:hidden">
                  <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                    {m.homeTeam?.name}
                  </span>
                  <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                    {m.awayTeam?.name}
                  </span>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-slate-200 dark:border-[#172D52] flex items-center justify-between gap-2 text-[11px] sm:text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 truncate min-w-0">
                  <MapPin className="w-3.5 h-3.5 text-[#1D6FF2] dark:text-[#60A5FA] shrink-0" />
                  <span className="truncate">{m.venueName}</span>
                </span>
                <span className="text-[#1D6FF2] dark:text-[#60A5FA] font-semibold shrink-0 whitespace-nowrap">Match Details →</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <ClubFormModal
        team={selectedClub?.team ?? null}
        seasonId={selectedClub?.seasonId ?? selectedSeasonId}
        onClose={() => setSelectedClub(null)}
        onNavigate={onNavigate}
      />
    </div>
  );
}

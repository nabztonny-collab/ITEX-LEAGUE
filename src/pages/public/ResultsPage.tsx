import { useEffect, useState } from 'react';
import { Award, MapPin } from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, Season, TeamDetail, TeamSummary } from '../../types/league.ts';
import { formatDateShort } from '../../utils/format.ts';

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
  const [loading, setLoading] = useState(true);
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  useEffect(() => {
    if (!selectedSeasonId) return;
    let cancelled = false;
    setLoading(true);
    const params = new URLSearchParams({ seasonId: String(selectedSeasonId) });
    if (teamFilter) params.set('teamId', teamFilter);

    Promise.all([
      fetch(`/api/public/results?${params.toString()}`).then((r) => r.json()),
      fetch(`/api/public/teams?seasonId=${selectedSeasonId}`).then((r) => r.json()),
    ])
      .then(([resData, tmData]) => {
        if (cancelled) return;
        setResults(resData.results || []);
        setTeams(tmData.teams || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSeasonId, teamFilter, syncVersion]);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide">
            Match Results
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Official confirmed scores. Tap any completed match for goalscorers, cards, and report.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <select
            aria-label="Filter Results by Team"
            value={teamFilter}
            onChange={(e) => setTeamFilter(e.target.value)}
            className="min-h-[44px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm rounded-xl px-3"
          >
            <option value="">All Clubs</option>
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>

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
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((i) => (
            <div key={i} className="h-24 rounded-2xl bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : results.length === 0 ? (
        <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-10 text-center">
          <Award className="w-9 h-9 text-[#F5C518] mx-auto mb-3" />
          <h2 className="text-base font-semibold text-white">No confirmed results yet</h2>
          <p className="text-xs text-slate-300 mt-1">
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
              className="w-full text-left cursor-pointer bg-[#0E2242] hover:bg-[#122B52] border border-[#1B335C] hover:border-[#1D6FF2] rounded-2xl p-4 transition-colors"
            >
              <div className="flex items-center justify-between text-xs text-slate-400 mb-3">
                <span>
                  Matchweek {m.matchweek} · {formatDateShort(m.matchDate)}
                </span>
                <span className="text-emerald-400 font-semibold">Full Time</span>
              </div>

              <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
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
                      size={40}
                    />
                  </button>
                  <span className="text-sm sm:text-base font-bold text-white truncate">
                    {m.homeTeam?.name}
                  </span>
                </div>

                <div className="px-3.5 py-1.5 rounded-xl bg-[#071428] border border-[#1F427A] font-mono-tabular text-xl font-extrabold text-[#F5C518]">
                  {m.homeScore ?? 0} - {m.awayScore ?? 0}
                </div>

                <div className="flex items-center justify-end gap-2.5 min-w-0">
                  <span className="text-sm sm:text-base font-bold text-white truncate text-right">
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
                      size={40}
                    />
                  </button>
                </div>
              </div>

              <div className="mt-3 pt-2.5 border-t border-[#172D52] flex items-center justify-between text-xs text-slate-400">
                <span className="inline-flex items-center gap-1">
                  <MapPin className="w-3.5 h-3.5 text-[#60A5FA]" />
                  {m.venueName}
                </span>
                <span className="text-[#60A5FA] font-semibold">Match Details →</span>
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

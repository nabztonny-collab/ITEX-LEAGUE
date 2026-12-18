import { useEffect, useState } from 'react';
import { ArrowRight, Calendar, X } from 'lucide-react';
import { TeamBadge } from './TeamBadge.tsx';
import { FormBadges } from './FormBadges.tsx';
import type { FixtureItem, StandingRow, TeamSummary } from '../types/league.ts';
import { formatDateShort } from '../utils/format.ts';
import { safeFetchJson } from '../utils/safeFetch.ts';

interface ClubFormModalProps {
  team: TeamSummary | null;
  seasonId: number | null;
  onClose: () => void;
  onNavigate: (path: string) => void;
}

interface TeamQuickResponse {
  currentStanding: StandingRow | null;
  recentResults: FixtureItem[];
}

export function ClubFormModal({ team, seasonId, onClose, onNavigate }: ClubFormModalProps) {
  const [detail, setDetail] = useState<TeamQuickResponse | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!team) {
      setDetail(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    const qs = seasonId ? `?seasonId=${seasonId}` : '';
    void safeFetchJson<{ currentStanding?: StandingRow | null; recentResults?: FixtureItem[] }>(
      `/api/public/teams/${team.id}${qs}`,
      { signal: controller.signal }
    )
      .then((data) => {
        if (controller.signal.aborted || !data) return;
        setDetail({
          currentStanding: data.currentStanding ?? null,
          recentResults: Array.isArray(data.recentResults) ? data.recentResults : [],
        });
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [team?.id, seasonId]);

  useEffect(() => {
    if (!team) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [team, onClose]);

  if (!team) return null;

  const standing = detail?.currentStanding ?? team.standing ?? null;
  const formValue = standing?.form ?? team.form ?? '';
  const lastFiveMatches = (detail?.recentResults || []).slice(0, 5);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${team.name} Last 5 Form`}
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl bg-white dark:bg-[#0B172B] border border-slate-200 dark:border-[#1E3A6B] rounded-t-2xl sm:rounded-2xl overflow-hidden shadow-2xl"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 bg-slate-50 dark:bg-[#071122] border-b border-slate-200 dark:border-[#18315A] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <TeamBadge
              name={team.name}
              shortName={team.shortName}
              badgeUrl={team.badgeUrl}
              primaryColor={team.primaryColor}
              secondaryColor={team.secondaryColor}
              size={38}
            />
            <div className="min-w-0">
              <h2 className="font-display text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white truncate">
                {team.name}
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">Club Standings &amp; Last 5 Form</p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close club form"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-200/80 dark:bg-[#0E2242] hover:bg-slate-300 dark:hover:bg-[#15315E] text-slate-700 dark:text-slate-200"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Standings Row Snapshot */}
        <div className="bg-slate-50 dark:bg-[#0E1A2F] border-b border-slate-200 dark:border-[#18315A] w-full overflow-hidden">
          <table className="w-full table-auto border-collapse text-[10px] min-[390px]:text-[11px] sm:text-xs">
            <thead>
              <tr className="text-[9px] sm:text-[11px] uppercase tracking-tight sm:tracking-wider text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#18315A]">
                <th className="py-2 pl-2 sm:pl-4 pr-0.5 sm:pr-2 text-left font-bold">#</th>
                <th className="py-2 px-1 sm:px-2 text-left font-bold">Club</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">MP</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">W</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">D</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">L</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">GF</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">GA</th>
                <th className="py-2 px-0.5 sm:px-2 text-center font-bold">GD</th>
                <th className="py-2 px-1 sm:px-2 text-center font-bold text-slate-900 dark:text-white">PTS</th>
                <th className="py-2 pl-0.5 sm:pl-2 pr-2 sm:pr-4 text-center font-bold whitespace-nowrap">
                  Last 5
                </th>
              </tr>
            </thead>
            <tbody>
              <tr className="bg-white dark:bg-[#11203A]">
                <td className="py-3 pl-2 sm:pl-4 pr-0.5 sm:pr-2 font-mono-tabular font-bold text-slate-900 dark:text-white border-l-2 border-[#1D6FF2] dark:border-[#F5C518]">
                  {standing?.position ?? '-'}
                </td>
                <td className="py-3 px-1 sm:px-2">
                  <div className="flex items-center gap-1 sm:gap-2 min-w-0">
                    <TeamBadge
                      name={team.name}
                      shortName={team.shortName}
                      badgeUrl={team.badgeUrl}
                      primaryColor={team.primaryColor}
                      secondaryColor={team.secondaryColor}
                      size={20}
                      className="sm:w-6 sm:h-6"
                    />
                    <span className="font-bold text-slate-900 dark:text-white leading-tight break-words">{team.name}</span>
                  </div>
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {standing?.played ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-900 dark:text-white font-semibold">
                  {standing?.won ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {standing?.drawn ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {standing?.lost ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {standing?.goalsFor ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {standing?.goalsAgainst ?? 0}
                </td>
                <td className="py-3 px-0.5 sm:px-2 text-center font-mono-tabular text-slate-700 dark:text-slate-200">
                  {(standing?.goalDifference ?? 0) > 0
                    ? `+${standing?.goalDifference}`
                    : (standing?.goalDifference ?? 0)}
                </td>
                <td className="py-3 px-1 sm:px-2 text-center font-mono-tabular font-extrabold text-slate-900 dark:text-white">
                  {standing?.points ?? 0}
                </td>
                <td className="py-3 pl-0.5 sm:pl-2 pr-2 sm:pr-4">
                  <FormBadges form={formValue} size="xs" align="center" />
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Last 5 Matches Breakdown */}
        <div className="p-4 sm:p-5 space-y-3 max-h-[55vh] overflow-y-auto">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#1D6FF2] dark:text-[#F5C518]" />
              Last 5 Match Results
            </h3>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Tap any match for details</span>
          </div>

          {loading && lastFiveMatches.length === 0 ? (
            <div className="space-y-2">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-12 rounded-xl bg-slate-200 dark:bg-[#112242] animate-pulse" />
              ))}
            </div>
          ) : lastFiveMatches.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
              No completed matches recorded for this club in the current season yet.
            </p>
          ) : (
            <div className="space-y-2">
              {lastFiveMatches.map((m) => {
                const isHome = m.homeTeamId === team.id;
                const hg = m.homeScore ?? 0;
                const ag = m.awayScore ?? 0;
                const teamGoals = isHome ? hg : ag;
                const oppGoals = isHome ? ag : hg;
                const outcome: 'W' | 'D' | 'L' =
                  teamGoals > oppGoals ? 'W' : teamGoals === oppGoals ? 'D' : 'L';
                const opponent = isHome ? m.awayTeam : m.homeTeam;

                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      onClose();
                      onNavigate(`/match/${m.id}`);
                    }}
                    className="w-full text-left bg-slate-50 dark:bg-[#0E2242] hover:bg-slate-100 dark:hover:bg-[#14305C] border border-slate-200 dark:border-[#1B335C] rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 transition-colors"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className={`w-6 h-6 rounded-full text-[11px] font-extrabold text-white inline-flex items-center justify-center shrink-0 ${
                          outcome === 'W'
                            ? 'bg-[#22C55E]'
                            : outcome === 'D'
                              ? 'bg-[#475569]'
                              : 'bg-[#EF4444]'
                        }`}
                      >
                        {outcome}
                      </span>
                      <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 w-7 shrink-0">
                        {isHome ? 'vs' : '@'}
                      </span>
                      <TeamBadge
                        name={opponent?.name ?? 'Opponent'}
                        shortName={opponent?.shortName}
                        badgeUrl={opponent?.badgeUrl}
                        primaryColor={opponent?.primaryColor}
                        secondaryColor={opponent?.secondaryColor}
                        size={24}
                      />
                      <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white truncate">
                        {opponent?.name ?? 'Opponent'}
                      </span>
                    </div>

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="hidden sm:inline text-[11px] text-slate-500 dark:text-slate-400">
                        {formatDateShort(m.matchDate)}
                      </span>
                      <span className="font-mono-tabular text-sm font-extrabold text-[#1D6FF2] dark:text-[#F5C518] px-2.5 py-0.5 rounded-lg bg-slate-200/80 dark:bg-[#071428]">
                        {hg} - {ag}
                      </span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 bg-slate-50 dark:bg-[#071122] border-t border-slate-200 dark:border-[#18315A] flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 rounded-xl bg-slate-200 dark:bg-[#0E2242] hover:bg-slate-300 dark:hover:bg-[#15315E] text-xs sm:text-sm font-semibold text-slate-800 dark:text-slate-200"
          >
            Close
          </button>
          <button
            type="button"
            onClick={() => {
              onClose();
              onNavigate(`/team/${team.id}`);
            }}
            className="min-h-[40px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-xs sm:text-sm font-bold text-white inline-flex items-center gap-1.5"
          >
            Full Club Profile <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

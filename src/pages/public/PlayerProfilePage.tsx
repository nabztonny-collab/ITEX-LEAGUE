import { useEffect, useState } from 'react';
import { ArrowRightLeft, Award, ChevronLeft, Shield, User } from 'lucide-react';
import { CountryFlag } from '../../components/CountryFlag.tsx';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { ImageLightboxModal } from '../../components/ImageLightboxModal.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { PlayerItem, PlayerTransferItem, TeamDetail } from '../../types/league.ts';
import { formatDateShort } from '../../utils/format.ts';
import { normalizePlayerPosition } from '../../utils/matchHelpers.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface PlayerProfileData {
  player: PlayerItem;
  team: TeamDetail | null;
  transfers: PlayerTransferItem[];
  recentEvents: Array<{
    id: number;
    fixtureId: number;
    teamId: number;
    teamName: string;
    eventType: string;
    minute: number;
    matchDate: string;
    matchweek: number;
    seasonName: string;
    homeTeamName: string;
    awayTeamName: string;
    homeScore: number | null;
    awayScore: number | null;
  }>;
  awards: Array<{
    id: number;
    title: string;
    category: string;
    metricValue: string;
    seasonName: string;
    notes: string;
  }>;
}

interface PlayerProfilePageProps {
  playerId: number;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function PlayerProfilePage({
  playerId,
  onNavigate,
  syncVersion,
}: PlayerProfilePageProps) {
  const [data, setData] = useState<PlayerProfileData | null>(null);
  const [loading, setLoading] = useState(true);
  const [zoomOpen, setZoomOpen] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (!data || data.player.id !== playerId ? true : prev));
    void safeFetchJson<PlayerProfileData>(`/api/public/players/${playerId}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setData(res);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playerId, syncVersion]);

  if (loading && !data) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="h-44 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">Player profile not found.</p>
        <button
          type="button"
          onClick={() => onNavigate('/teams')}
          className="px-4 py-2 rounded-xl bg-[#1D6FF2] text-white text-sm font-semibold"
        >
          Browse Teams &amp; Squads
        </button>
      </div>
    );
  }

  const { player, team, transfers, recentEvents, awards } = data;
  const manualAwards = (player.awardsSummary || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-6">
      {team && (
        <button
          type="button"
          onClick={() => onNavigate(`/team/${team.id}`)}
          className="hidden md:inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
        >
          <ChevronLeft className="w-4 h-4" />
          Back to {team.name}
        </button>
      )}

      {/* Player Header Card */}
      <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4 sm:gap-5">
          {player.photoUrl ? (
            <>
              <img
                src={player.photoUrl}
                alt={player.fullName}
                referrerPolicy="no-referrer"
                loading="eager"
                decoding="async"
                onClick={() => setZoomOpen(true)}
                title="Tap to zoom"
                className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl object-cover border-2 border-[#F5C518] bg-slate-100 dark:bg-[#071428] shrink-0 cursor-zoom-in"
              />
              <ImageLightboxModal
                open={zoomOpen}
                src={player.photoUrl}
                alt={player.fullName}
                caption={player.shirtNumber ? `#${player.shirtNumber} ${player.fullName}` : player.fullName}
                onClose={() => setZoomOpen(false)}
              />
            </>
          ) : (
            <div className="w-20 h-20 sm:w-24 sm:h-24 rounded-2xl bg-slate-100 dark:bg-[#071428] border-2 border-slate-200 dark:border-[#1E3A6B] flex flex-col items-center justify-center shrink-0">
              <User className="w-8 h-8 text-[#1D6FF2] dark:text-[#60A5FA]" />
              <span className="font-mono-tabular text-xs font-bold text-[#B45309] dark:text-[#F5C518] mt-1">
                #{player.shirtNumber ?? '-'}
              </span>
            </div>
          )}

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="px-2 py-0.5 rounded bg-[#1D6FF2] text-white text-xs font-bold">
                {normalizePlayerPosition(player.position)}
              </span>
              {player.shirtNumber && (
                <span className="font-mono-tabular text-sm font-extrabold text-[#B45309] dark:text-[#F5C518]">
                  Jersey #{player.shirtNumber}
                </span>
              )}
              {player.jerseyName && (
                <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-xs font-semibold text-slate-700 dark:text-slate-200">
                  Kit Name: {player.jerseyName}
                </span>
              )}
            </div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide mt-1">
              {player.fullName}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5 font-medium">
                <CountryFlag country={player.nationality || 'Uganda'} size="sm" />
                {player.nationality || 'Uganda'}
              </span>
              {team && (
                <button
                  type="button"
                  onClick={() => onNavigate(`/team/${team.id}`)}
                  className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white hover:border-[#1D6FF2] hover:text-[#1D6FF2] dark:hover:text-[#F5C518] font-semibold transition-colors"
                >
                  <TeamBadge name={team.name} badgeUrl={team.badgeUrl} size={18} zoomable />
                  <span>{team.name}</span>
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2 sm:gap-3 bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1B335C] rounded-xl p-3 shrink-0">
          <div className="text-center px-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Apps</p>
            <p className="font-mono-tabular text-xl font-extrabold text-slate-900 dark:text-white">
              {player.appearances}
            </p>
          </div>
          <div className="text-center px-2 border-x border-slate-200 dark:border-[#18315A]">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Goals</p>
            <p className="font-mono-tabular text-xl font-extrabold text-[#B45309] dark:text-[#F5C518]">
              {player.goals}
            </p>
          </div>
          <div className="text-center px-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Assists</p>
            <p className="font-mono-tabular text-xl font-extrabold text-[#1D6FF2] dark:text-[#60A5FA]">
              {player.assists}
            </p>
          </div>
        </div>
      </section>

      {/* Complete Tournament Statistics Grid */}
      <section className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          { label: 'Appearances', value: player.appearances, tone: 'text-slate-900 dark:text-white' },
          { label: 'Goals Scored', value: player.goals, tone: 'text-[#B45309] dark:text-[#F5C518]' },
          { label: 'Assists', value: player.assists, tone: 'text-[#1D6FF2] dark:text-[#60A5FA]' },
          { label: 'Yellow Cards', value: player.yellowCards, tone: 'text-amber-600 dark:text-amber-300' },
          { label: 'Red Cards', value: player.redCards, tone: 'text-red-600 dark:text-red-400' },
          { label: 'MOTM Awards', value: player.motmAwards, tone: 'text-emerald-600 dark:text-emerald-400' },
        ].map((stat) => (
          <div
            key={stat.label}
            className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl p-3.5 text-center"
          >
            <p className="text-xs text-slate-500 dark:text-slate-400">{stat.label}</p>
            <p className={`font-mono-tabular text-2xl font-extrabold mt-1 ${stat.tone}`}>
              {stat.value}
            </p>
          </div>
        ))}
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Biography & Awards */}
        <div className="lg:col-span-6 space-y-5">
          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-2.5">
            <div className="flex items-center gap-2">
              <Shield className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                Player Biography
              </h2>
            </div>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
              {player.biography ||
                `${player.fullName} represents ${team?.name ?? 'an ITEX League club'} as a ${normalizePlayerPosition(player.position)}, competing in the official ITEX League championship.`}
            </p>
          </section>

          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ModernTrophyIcon className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                Player Awards &amp; Honours
              </h2>
            </div>
            {awards.length === 0 && manualAwards.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No individual tournament awards recorded yet.
              </p>
            ) : (
              <div className="space-y-2">
                {awards.map((aw) => (
                  <div
                    key={aw.id}
                    className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] rounded-xl p-3 flex items-center justify-between gap-2"
                  >
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">{aw.title}</p>
                      <p className="text-xs text-slate-500 dark:text-slate-400">{aw.seasonName}</p>
                    </div>
                    {aw.metricValue && (
                      <span className="font-mono-tabular text-xs font-bold text-[#B45309] dark:text-[#F5C518]">
                        {aw.metricValue}
                      </span>
                    )}
                  </div>
                ))}
                {manualAwards.map((label, idx) => (
                  <div
                    key={idx}
                    className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] rounded-xl p-3 flex items-center gap-2 text-sm text-slate-900 dark:text-white"
                  >
                    <Award className="w-4 h-4 text-[#B45309] dark:text-[#F5C518] shrink-0" />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            )}
          </section>
        </div>

        {/* Transfer & Club History + Recent Match Events */}
        <div className="lg:col-span-6 space-y-5">
          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                Club History &amp; Transfers
              </h2>
            </div>
            {transfers.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Currently registered with {team?.name ?? 'current club'}. No club transfers recorded.
              </p>
            ) : (
              <div className="space-y-2.5">
                {transfers.map((tr) => (
                  <div
                    key={tr.id}
                    className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] rounded-xl p-3 space-y-1 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {tr.fromTeamName} → {tr.toTeamName}
                      </span>
                      <span className="text-[#B45309] dark:text-[#F5C518] font-semibold">
                        {tr.transferType}
                      </span>
                    </div>
                    <p className="text-slate-500 dark:text-slate-400">
                      {formatDateShort(tr.transferDate)}
                      {tr.seasonName ? ` · ${tr.seasonName}` : ''}
                    </p>
                    {tr.transferType === 'Loan' && (tr.loanEndDate || tr.loanEndSeasonName) && (
                      <p className="text-[11px] font-medium text-[#B45309] dark:text-[#F5C518]">
                        {tr.loanReturnStatus === 'returned' ? 'Loan completed · Returned to parent club' : 'Loan spell ends: '}
                        {tr.loanReturnStatus !== 'returned'
                          ? [
                              tr.loanEndDate ? formatDateShort(tr.loanEndDate) : '',
                              tr.loanEndSeasonName ? `End of ${tr.loanEndSeasonName}` : '',
                            ]
                              .filter(Boolean)
                              .join(' or ')
                          : ''}
                      </p>
                    )}
                    {tr.notes && <p className="text-slate-600 dark:text-slate-300">{tr.notes}</p>}
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
              Verified Match Contributions
            </h2>
            {recentEvents.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                No verified match events recorded yet.
              </p>
            ) : (
              <div className="space-y-2">
                {recentEvents.map((ev) => (
                  <button
                    key={ev.id}
                    type="button"
                    onClick={() => onNavigate(`/match/${ev.fixtureId}`)}
                    className="w-full text-left bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold text-slate-900 dark:text-white truncate">
                        {ev.homeTeamName} {ev.homeScore ?? 0} - {ev.awayScore ?? 0} {ev.awayTeamName}
                      </p>
                      <p className="text-slate-500 dark:text-slate-400">
                        {ev.seasonName} · MW {ev.matchweek} · {ev.teamName}
                      </p>
                    </div>
                    <span className="font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518] shrink-0">
                      {ev.minute}&apos; {ev.eventType.replace(/_/g, ' ').toUpperCase()}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

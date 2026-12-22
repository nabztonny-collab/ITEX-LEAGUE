import { useEffect, useState } from 'react';
import { Calendar, ChevronLeft, MapPin, Shield, Users } from 'lucide-react';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { PlayerAvatar } from '../../components/PlayerAvatar.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { ImageLightboxModal } from '../../components/ImageLightboxModal.tsx';
import type { FixtureItem, PlayerItem, StandingRow, TeamDetail } from '../../types/league.ts';
import { formatDateShort } from '../../utils/format.ts';
import { comparePlayersByPosition, formatStageLabel, normalizePlayerPosition } from '../../utils/matchHelpers.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface TeamProfileData {
  team: TeamDetail;
  squad: PlayerItem[];
  currentStanding: StandingRow | null;
  recentResults: FixtureItem[];
  upcomingFixtures: FixtureItem[];
  historicalStandings: Array<{
    seasonId: number;
    seasonName: string;
    seasonStatus: string;
    position: number;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    goalsFor: number;
    goalsAgainst: number;
    goalDifference: number;
    points: number;
  }>;
}

interface TeamProfilePageProps {
  teamId: number;
  selectedSeasonId: number | null;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function TeamProfilePage({
  teamId,
  selectedSeasonId,
  onNavigate,
  syncVersion,
}: TeamProfilePageProps) {
  const [data, setData] = useState<TeamProfileData | null>(null);
  const [tab, setTab] = useState<'overview' | 'players' | 'matches'>('overview');
  const [loading, setLoading] = useState(true);
  const [zoomPhoto, setZoomPhoto] = useState<{ src: string; alt: string } | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (!data || data.team.id !== teamId ? true : prev));
    const qs = selectedSeasonId ? `?seasonId=${selectedSeasonId}` : '';
    void safeFetchJson<TeamProfileData>(`/api/public/teams/${teamId}${qs}`, {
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
  }, [teamId, selectedSeasonId, syncVersion]);

  if (loading && !data) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="h-40 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
        <div className="h-64 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-5xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
        <p className="text-lg font-semibold text-slate-900 dark:text-white">Team profile not found.</p>
        <button
          type="button"
          onClick={() => onNavigate('/teams')}
          className="px-4 py-2 rounded-xl bg-[#1D6FF2] text-white text-sm font-semibold"
        >
          Back to Teams Directory
        </button>
      </div>
    );
  }

  const { team, squad, currentStanding, recentResults, upcomingFixtures, historicalStandings } = data;

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <button
        type="button"
        onClick={() => onNavigate('/teams')}
        className="hidden md:inline-flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white font-medium"
      >
        <ChevronLeft className="w-4 h-4" />
        All Teams
      </button>

      {/* Team Hero Header */}
      <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 sm:p-7 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
        <div className="flex items-center gap-4 sm:gap-5">
          <TeamBadge
            name={team.name}
            shortName={team.shortName}
            badgeUrl={team.badgeUrl}
            primaryColor={team.primaryColor}
            secondaryColor={team.secondaryColor}
            size={76}
            zoomable
          />
          <div>
            <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
              {team.name}
            </h1>
            <p className="text-sm text-[#B45309] dark:text-[#F5C518] font-medium mt-0.5">
              {team.motto || 'ITEX League Member Club'}
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600 dark:text-slate-300">
              <span className="inline-flex items-center gap-1.5">
                {team.managerPhotoUrl && (
                  <img
                    src={team.managerPhotoUrl}
                    alt={team.managerName || 'Head Coach'}
                    onClick={() =>
                      setZoomPhoto({
                        src: team.managerPhotoUrl!,
                        alt: `${team.managerName || 'Head Coach'} (${team.name})`,
                      })
                    }
                    title="Tap to zoom"
                    className="w-6 h-6 rounded-full object-cover border border-[#1D6FF2]/40 dark:border-[#F5C518]/60 cursor-zoom-in shrink-0"
                    referrerPolicy="no-referrer"
                  />
                )}
                <span>Head Coach: {team.managerName || 'TBA'}</span>
              </span>
              {team.assistantManagers && team.assistantManagers.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>Assistants: {team.assistantManagers.join(', ')}</span>
                </>
              )}
              {team.homeVenue && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="inline-flex items-center gap-1">
                    <MapPin className="w-3.5 h-3.5 text-[#1D6FF2] dark:text-[#60A5FA]" />
                    {team.homeVenue.name}
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {currentStanding && (
          <div className="flex flex-wrap items-center gap-4 bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1B335C] rounded-xl px-4 py-3 shrink-0">
            <div className="text-center">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Position</p>
              <p className="font-mono-tabular text-2xl font-extrabold text-[#B45309] dark:text-[#F5C518]">
                #{currentStanding.position}
              </p>
            </div>
            <div className="w-px h-8 bg-slate-200 dark:bg-[#1B335C]" />
            <div className="text-center">
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Points</p>
              <p className="font-mono-tabular text-2xl font-extrabold text-slate-900 dark:text-white">
                {currentStanding.points}
              </p>
            </div>
            <div className="w-px h-8 bg-slate-200 dark:bg-[#1B335C]" />
            <div className="text-center">
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mb-1">Last 5</p>
              <FormBadges form={currentStanding.form} size="sm" align="center" />
            </div>
          </div>
        )}
      </section>

      {/* Segmented Tabs */}
      <div className="flex items-center gap-1 p-1 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl w-full sm:w-fit">
        {[
          { key: 'overview', label: 'Overview' },
          { key: 'players', label: `Players (${squad.length})` },
          { key: 'matches', label: 'Fixtures & History' },
        ].map((item) => (
          <button
            key={item.key}
            type="button"
            onClick={() => setTab(item.key as typeof tab)}
            className={`flex-1 sm:flex-initial min-h-[42px] px-5 py-2 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors ${
              tab === item.key
                ? 'bg-[#1D6FF2] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#15315E]'
            }`}
          >
            {item.label}
          </button>
        ))}
      </div>

      {tab === 'overview' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-4">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
              Season Statistics
            </h2>
            <div className="divide-y divide-slate-200 dark:divide-[#172D52] text-sm">
              {[
                { label: 'Head Coach', value: team.managerName || 'TBA' },
                ...(team.assistantManagers && team.assistantManagers.length > 0
                  ? [{ label: 'Assistant Coaches', value: team.assistantManagers.join(', ') }]
                  : []),
                { label: 'Matches Played', value: currentStanding?.played ?? 0 },
                { label: 'Wins', value: currentStanding?.won ?? 0 },
                { label: 'Draws', value: currentStanding?.drawn ?? 0 },
                { label: 'Losses', value: currentStanding?.lost ?? 0 },
                { label: 'Goals Scored (GF)', value: currentStanding?.goalsFor ?? 0 },
                { label: 'Goals Conceded (GA)', value: currentStanding?.goalsAgainst ?? 0 },
                {
                  label: 'Goal Difference (GD)',
                  value:
                    (currentStanding?.goalDifference ?? 0) > 0
                      ? `+${currentStanding?.goalDifference}`
                      : (currentStanding?.goalDifference ?? 0),
                },
                { label: 'Points', value: currentStanding?.points ?? 0 },
                {
                  label: 'Current League Position',
                  value: currentStanding ? `${currentStanding.position}` : 'Unranked',
                },
              ].map((stat) => (
                <div key={stat.label} className="py-2.5 flex items-center justify-between">
                  <span className="text-slate-600 dark:text-slate-300">{stat.label}</span>
                  <span className="font-mono-tabular font-bold text-slate-900 dark:text-white">
                    {stat.value}
                  </span>
                </div>
              ))}
              <div className="py-2.5 flex items-center justify-between gap-3">
                <span className="text-slate-600 dark:text-slate-300">Last 5 Form</span>
                <FormBadges form={currentStanding?.form} size="sm" align="right" />
              </div>
            </div>
          </div>

          <div className="lg:col-span-6 space-y-5">
            <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-3">
                <Shield className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                  Club Profile
                </h2>
              </div>
              {team.teamPhotoUrl && (
                <div className="mb-3 rounded-xl overflow-hidden border border-slate-200 dark:border-[#1B335C] bg-slate-100 dark:bg-[#071428]">
                  <img
                    src={team.teamPhotoUrl}
                    alt={`${team.name} squad`}
                    onClick={() => setZoomPhoto({ src: team.teamPhotoUrl!, alt: `${team.name} squad` })}
                    title="Tap to zoom"
                    className="w-full h-44 object-cover cursor-zoom-in"
                    referrerPolicy="no-referrer"
                  />
                </div>
              )}
              <ImageLightboxModal
                open={Boolean(zoomPhoto)}
                src={zoomPhoto?.src || ''}
                alt={zoomPhoto?.alt || ''}
                caption={zoomPhoto?.alt}
                onClose={() => setZoomPhoto(null)}
              />
              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                {team.description || 'Official registered club competing in the ITEX League.'}
              </p>
            </div>

            <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                Coaching Staff
              </h2>
              <div className="space-y-3">
                <div className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3 flex items-start gap-3">
                  {team.managerPhotoUrl ? (
                    <img
                      src={team.managerPhotoUrl}
                      alt={team.managerName || 'Head Coach'}
                      onClick={() =>
                        setZoomPhoto({
                          src: team.managerPhotoUrl!,
                          alt: `${team.managerName || 'Head Coach'} (${team.name})`,
                        })
                      }
                      title="Tap to zoom"
                      className="w-12 h-12 rounded-full object-cover border-2 border-[#1D6FF2]/40 dark:border-[#F5C518]/60 cursor-zoom-in shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-[#13294E] border border-slate-300 dark:border-[#1E3A6B] flex items-center justify-center text-xs font-extrabold text-slate-600 dark:text-slate-300 shrink-0">
                      HC
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {team.managerName || 'TBA'}
                    </p>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-[#1D6FF2] dark:text-[#F5C518]">
                      Head Coach
                    </p>
                  </div>
                </div>

                {(team.assistantManagerProfiles && team.assistantManagerProfiles.length > 0
                  ? team.assistantManagerProfiles
                  : (team.assistantManagers || []).map((name) => ({ name, photoUrl: '', bio: '' }))
                ).map((asst, idx) => (
                  <div
                    key={`${asst.name}-${idx}`}
                    className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3 flex items-start gap-3"
                  >
                    {asst.photoUrl ? (
                      <img
                        src={asst.photoUrl}
                        alt={asst.name}
                        onClick={() =>
                          setZoomPhoto({
                            src: asst.photoUrl!,
                            alt: `${asst.name} — Assistant Coach (${team.name})`,
                          })
                        }
                        title="Tap to zoom"
                        className="w-12 h-12 rounded-full object-cover border-2 border-[#1D6FF2]/40 dark:border-[#F5C518]/60 cursor-zoom-in shrink-0"
                        referrerPolicy="no-referrer"
                      />
                    ) : (
                      <div className="w-12 h-12 rounded-full bg-slate-200 dark:bg-[#13294E] border border-slate-300 dark:border-[#1E3A6B] flex items-center justify-center text-xs font-extrabold text-slate-600 dark:text-slate-300 shrink-0">
                        {asst.name
                          .trim()
                          .split(/\s+/)
                          .filter(Boolean)
                          .slice(0, 2)
                          .map((w) => w[0]?.toUpperCase() || '')
                          .join('') || 'AC'}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {asst.name}
                      </p>
                      <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        Assistant Coach
                      </p>
                      {asst.bio && (
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-1 leading-relaxed whitespace-pre-line">
                          {asst.bio}
                        </p>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5">
              <div className="flex items-center gap-2 mb-3">
                <ModernTrophyIcon className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                  Previous Season Performance
                </h2>
              </div>
              {historicalStandings.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  No historical season archive recorded yet.
                </p>
              ) : (
                <div className="space-y-2.5">
                  {historicalStandings.map((hs) => (
                    <div
                      key={hs.seasonId}
                      className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#18315A] rounded-xl p-3 flex items-center justify-between text-xs sm:text-sm"
                    >
                      <div>
                        <p className="font-bold text-slate-900 dark:text-white">{hs.seasonName}</p>
                        <p className="text-xs text-slate-500 dark:text-slate-400">
                          {hs.played} P · {hs.won} W · {hs.drawn} D · {hs.lost} L
                        </p>
                      </div>
                      <div className="text-right font-mono-tabular">
                        <p className="font-bold text-[#B45309] dark:text-[#F5C518]">
                          #{hs.position} Place
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-300">{hs.points} PTS</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === 'players' && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-slate-200 dark:border-[#1B335C] flex items-center gap-2">
            <Users className="w-5 h-5 text-[#B45309] dark:text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
              Registered Squad
            </h2>
          </div>
          {squad.length === 0 ? (
            <p className="p-6 text-sm text-slate-600 dark:text-slate-300">
              No players currently registered for this squad.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#091833] text-slate-600 dark:text-slate-300 border-b border-slate-200 dark:border-[#1B335C]">
                    <th className="py-3 pl-5 pr-2 text-left whitespace-nowrap">#</th>
                    <th className="py-3 px-2 text-center whitespace-nowrap">Shirt No.</th>
                    <th className="py-3 px-2 text-left">Player</th>
                    <th className="py-3 px-2 text-left">Pos</th>
                    <th className="py-3 px-2 text-right">Apps</th>
                    <th className="py-3 px-2 text-right">Goals</th>
                    <th className="py-3 px-2 text-right">Assists</th>
                    <th className="py-3 pl-2 pr-5 text-right whitespace-nowrap">Cards (Y/R)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-[#172D52]">
                  {[...squad].sort(comparePlayersByPosition).map((p, idx) => (
                    <tr
                      key={p.id}
                      onClick={() => onNavigate(`/player/${p.id}`)}
                      className="hover:bg-slate-50 dark:hover:bg-[#13294E] cursor-pointer transition-colors"
                    >
                      <td className="py-3 pl-5 pr-2 font-mono-tabular font-semibold text-slate-500 dark:text-slate-400 whitespace-nowrap">
                        {idx + 1}
                      </td>
                      <td className="py-3 px-2 text-center font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518] whitespace-nowrap">
                        {p.shirtNumber != null ? `#${p.shirtNumber}` : '-'}
                      </td>
                      <td className="py-3 px-2 font-semibold text-slate-900 dark:text-white">
                        <span className="inline-flex items-center gap-2.5">
                          <PlayerAvatar
                            name={p.fullName}
                            photoUrl={p.photoUrl}
                            shirtNumber={p.shirtNumber}
                            size={30}
                            zoomable
                          />
                          <span className="min-w-0">
                            <span className="block hover:text-[#1D6FF2] dark:hover:text-[#F5C518] transition-colors">
                              {p.fullName}
                              {p.jerseyName ? (
                                <span className="ml-1.5 text-[11px] font-normal text-slate-500 dark:text-slate-400">
                                  ({p.jerseyName})
                                </span>
                              ) : null}
                            </span>
                            <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-semibold text-slate-600 dark:text-slate-300">
                              {team.name}
                            </span>
                          </span>
                        </span>
                      </td>
                      <td className="py-3 px-2 text-slate-600 dark:text-slate-300">
                        {normalizePlayerPosition(p.position)}
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular text-slate-700 dark:text-slate-200">
                        {p.appearances}
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular font-bold text-slate-900 dark:text-white">
                        {p.goals}
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular text-slate-700 dark:text-slate-200">
                        {p.assists}
                      </td>
                      <td className="py-3 pl-2 pr-5 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                        {p.yellowCards}/{p.redCards}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {tab === 'matches' && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
              Recent Results
            </h2>
            {recentResults.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                No recent completed matches in this season.
              </p>
            ) : (
              recentResults.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate(`/match/${m.id}`)}
                  className="w-full text-left bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatStageLabel(m.stage, m.matchweek)} · {formatDateShort(m.matchDate)}
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {m.homeTeam?.name} vs {m.awayTeam?.name}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-base font-extrabold text-[#B45309] dark:text-[#F5C518] shrink-0">
                    {m.homeScore} - {m.awayScore}
                  </span>
                </button>
              ))
            )}
          </section>

          <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-5 space-y-3">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#B45309] dark:text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                Upcoming Fixtures
              </h2>
            </div>
            {upcomingFixtures.length === 0 ? (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                No upcoming scheduled fixtures.
              </p>
            ) : (
              upcomingFixtures.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onNavigate(`/match/${m.id}`)}
                  className="w-full text-left bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between gap-2"
                >
                  <div className="min-w-0">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      {formatStageLabel(m.stage, m.matchweek)} · {m.venueName}
                    </p>
                    <p className="text-sm font-bold text-slate-900 dark:text-white truncate">
                      {m.homeTeam?.name} vs {m.awayTeam?.name}
                    </p>
                  </div>
                  <div className="text-right font-mono-tabular shrink-0">
                    <p className="text-xs text-slate-600 dark:text-slate-300">
                      {formatDateShort(m.matchDate)}
                    </p>
                    <p className="text-sm font-bold text-[#1D6FF2] dark:text-[#60A5FA]">
                      {m.kickoffTime}
                    </p>
                  </div>
                </button>
              ))
            )}
          </section>
        </div>
      )}
    </div>
  );
}

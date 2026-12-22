import { useEffect, useMemo, useState } from 'react';
import { Calendar, Filter, MapPin, RotateCcw } from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, Season, TeamDetail, TeamSummary } from '../../types/league.ts';
import { formatDateLong, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, useLiveClockTick } from '../../utils/liveClock.ts';
import { formatStageLabel } from '../../utils/matchHelpers.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface FixturesPageProps {
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  syncVersion: number;
  initialStatus?: string;
}

export function FixturesPage({
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  syncVersion,
  initialStatus = 'all',
}: FixturesPageProps) {
  const [fixtures, setFixtures] = useState<FixtureItem[]>([]);
  const [teams, setTeams] = useState<TeamDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useLiveClockTick(fixtures.some((f) => f.status === 'live' && f.liveClockRunning));

  const [statusFilter, setStatusFilter] = useState<string>(initialStatus);
  const [teamFilter, setTeamFilter] = useState<string>('');
  const [matchweekFilter, setMatchweekFilter] = useState<string>('');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  useEffect(() => {
    setStatusFilter(initialStatus);
  }, [initialStatus]);

  const isGlobalLiveView = statusFilter === 'live';

  useEffect(() => {
    if (!isGlobalLiveView && !selectedSeasonId) return;
    const controller = new AbortController();
    setLoading((prev) => (fixtures.length === 0 ? true : prev));
    setError('');

    const loadFixtures = () => {
      const params = new URLSearchParams();
      if (!isGlobalLiveView && selectedSeasonId) {
        params.set('seasonId', String(selectedSeasonId));
      }
      if (statusFilter !== 'all') params.set('status', statusFilter);
      if (teamFilter) params.set('teamId', teamFilter);
      if (matchweekFilter) params.set('matchweek', matchweekFilter);
      if (dateFilter) params.set('date', dateFilter);

      const requests: [Promise<{ fixtures?: FixtureItem[] } | null>, Promise<{ teams?: TeamDetail[] } | null>] = [
        safeFetchJson<{ fixtures?: FixtureItem[] }>(`/api/public/fixtures?${params.toString()}`, {
          signal: controller.signal,
        }),
        selectedSeasonId
          ? safeFetchJson<{ teams?: TeamDetail[] }>(`/api/public/teams?seasonId=${selectedSeasonId}`, {
              signal: controller.signal,
            })
          : Promise.resolve(null),
      ];

      void Promise.all(requests)
        .then(([fxRes, tmRes]) => {
          if (controller.signal.aborted) return;
          if (fxRes) setFixtures(fxRes.fixtures || []);
          if (tmRes) setTeams(tmRes.teams || []);
          if (!fxRes && fixtures.length === 0) {
            setError('Unable to load fixtures right now.');
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    };

    loadFixtures();
    const shouldPoll = statusFilter === 'live' || fixtures.some((f) => f.status === 'live');
    const intervalId = shouldPoll ? window.setInterval(loadFixtures, 10000) : undefined;

    return () => {
      controller.abort();
      if (intervalId) window.clearInterval(intervalId);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGlobalLiveView, selectedSeasonId, statusFilter, teamFilter, matchweekFilter, dateFilter, syncVersion]);

  const matchweeks = useMemo(() => {
    const set = new Set<number>();
    fixtures.forEach((f) => set.add(f.matchweek));
    return Array.from(set).sort((a, b) => a - b);
  }, [fixtures]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, FixtureItem[]>();
    for (const fx of fixtures) {
      const list = groups.get(fx.matchDate) || [];
      list.push(fx);
      groups.set(fx.matchDate, list);
    }
    return Array.from(groups.entries());
  }, [fixtures]);

  const clearFilters = () => {
    setStatusFilter('all');
    setTeamFilter('');
    setMatchweekFilter('');
    setDateFilter('');
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
            {isGlobalLiveView ? 'Live Matches Center' : 'Fixtures Schedule'}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
            {isGlobalLiveView
              ? 'Showing all live matches in play across every active competition and tournament.'
              : 'Select any match card for lineups, events, venues, and head-to-head records.'}
          </p>
        </div>

        {!isGlobalLiveView && (
          <select
            aria-label="Filter by Season"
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
        )}
      </div>

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl w-fit max-w-full overflow-x-auto shadow-xs">
        {[
          { key: 'all', label: 'All' },
          { key: 'scheduled', label: 'Upcoming' },
          { key: 'live', label: 'Live' },
          { key: 'full_time', label: 'Full Time' },
          { key: 'postponed', label: 'Postponed' },
          { key: 'cancelled', label: 'Cancelled' },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            onClick={() => setStatusFilter(tab.key)}
            className={`min-h-[40px] px-4 py-1.5 rounded-lg text-xs sm:text-sm font-semibold whitespace-nowrap shrink-0 transition-colors ${
              statusFilter === tab.key
                ? 'bg-[#1D6FF2] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#15315E]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Secondary Filters: Team, Matchweek, Date */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl p-3.5 shadow-xs">
        <select
          aria-label="Filter by Team"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="min-h-[44px] bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm rounded-lg px-3"
        >
          <option value="">All Teams</option>
          {teams.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Filter by Matchweek"
          value={matchweekFilter}
          onChange={(e) => setMatchweekFilter(e.target.value)}
          className="min-h-[44px] bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm rounded-lg px-3"
        >
          <option value="">All Matchweeks</option>
          {Array.from(new Set([...matchweeks, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]))
            .sort((a, b) => a - b)
            .map((mw) => (
              <option key={mw} value={mw}>
                Matchweek {mw}
              </option>
            ))}
        </select>

        <input
          type="date"
          aria-label="Filter by Date"
          value={dateFilter}
          onChange={(e) => setDateFilter(e.target.value)}
          className="min-h-[44px] bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm rounded-lg px-3"
        />

        <button
          type="button"
          onClick={clearFilters}
          className="min-h-[44px] px-4 rounded-lg bg-slate-200 dark:bg-[#15315E] hover:bg-slate-300 dark:hover:bg-[#1D407A] text-slate-900 dark:text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          Reset Filters
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-50 dark:bg-red-950/60 border border-red-300 dark:border-red-700 text-red-700 dark:text-red-200 text-sm">
          {error}
        </div>
      )}

      {loading && fixtures.length === 0 ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : groupedByDate.length === 0 ? (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-10 text-center">
          <Filter className="w-9 h-9 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">No fixtures match these filters</h2>
          <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
            Try clearing the matchweek, date, or status filter to view all scheduled matches.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByDate.map(([dateStr, items]) => (
            <section key={dateStr} className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#1D6FF2] dark:text-[#F5C518]">
                <Calendar className="w-4 h-4" />
                <h2>{formatDateLong(dateStr)}</h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {items.map((fx) => {
                  const isCompleted = fx.status === 'full_time';
                  const isLive = fx.status === 'live';
                  return (
                    <div
                      key={fx.id}
                      role="button"
                      tabIndex={0}
                      onClick={() => onNavigate(`/match/${fx.id}`)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onNavigate(`/match/${fx.id}`);
                        }
                      }}
                      className="@container w-full min-w-0 text-left cursor-pointer bg-white dark:bg-[#0E2242] hover:bg-slate-50 dark:hover:bg-[#122B52] text-slate-900 dark:text-white rounded-2xl p-3 sm:p-4 shadow-xs border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400 mb-2">
                        <span className="truncate">
                          {isGlobalLiveView && fx.seasonName ? `${fx.seasonName} · ` : ''}
                          {formatStageLabel(fx.stage, fx.matchweek)}
                          {fx.groupName ? ` · ${fx.groupName}` : ''}
                        </span>
                        {!isLive && (
                          <span
                            className={
                              fx.status === 'cancelled' || fx.status === 'postponed'
                                ? 'text-[#FF0000] font-bold'
                                : fx.status === 'full_time'
                                  ? 'text-[#0D2B6B] dark:text-[#60A5FA] font-bold'
                                  : 'text-[#0D2B6B] dark:text-[#60A5FA]'
                            }
                          >
                            {statusLabel(fx.status)}
                          </span>
                        )}
                      </div>

                      {isLive && (
                        <div className="flex justify-center mb-2">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF0000] text-white text-[11px] font-extrabold font-mono-tabular shadow-xs whitespace-nowrap">
                            <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
                            <span>
                              LIVE {formatLiveClockBadge(fx)}
                              {fx.livePeriod && fx.livePeriod !== 'Half Time' ? ` · ${fx.livePeriod}` : ''}
                            </span>
                          </span>
                        </div>
                      )}

                      <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:gap-x-3 gap-y-2">
                        <div className="flex justify-center min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (fx.homeTeam) {
                                setSelectedClub({ team: fx.homeTeam, seasonId: fx.seasonId });
                              }
                            }}
                            title="View club Last 5 form"
                            aria-label={`View ${fx.homeTeam?.name ?? 'Home'} Last 5 form`}
                            className="shrink-0 rounded-full p-0.5 hover:ring-2 hover:ring-[#1D6FF2] transition-all cursor-pointer"
                          >
                            <TeamBadge
                              name={fx.homeTeam?.name ?? 'Home'}
                              shortName={fx.homeTeam?.shortName}
                              badgeUrl={fx.homeTeam?.badgeUrl}
                              primaryColor={fx.homeTeam?.primaryColor}
                              secondaryColor={fx.homeTeam?.secondaryColor}
                              redCardsCount={fx.redCardsHome}
                              size={40}
                            />
                          </button>
                        </div>

                        <div className="flex flex-col items-center gap-0.5 shrink-0">
                          <div
                            className={`shrink-0 whitespace-nowrap inline-flex flex-col items-center justify-center px-3 sm:px-3.5 py-1.5 sm:py-2 rounded-xl text-center min-w-[66px] sm:min-w-[84px] ${
                              isLive
                                ? 'bg-[#15803D] text-white'
                                : 'bg-[#0D2B6B] text-white'
                            }`}
                          >
                            {isCompleted || isLive ? (
                              <span className="font-mono-tabular text-[clamp(0.95rem,5cqw,1.15rem)] font-extrabold leading-none whitespace-nowrap">
                                {fx.homeScore ?? 0} - {fx.awayScore ?? 0}
                              </span>
                            ) : (
                              <>
                                <p className="font-mono-tabular text-[clamp(0.85rem,4.5cqw,1rem)] font-extrabold leading-tight whitespace-nowrap">
                                  {fx.kickoffTime}
                                </p>
                                <p className="text-[10px] text-slate-200 font-medium whitespace-nowrap">
                                  ({fx.timezone || 'EAT'})
                                </p>
                              </>
                            )}
                          </div>
                          {fx.penaltiesHomeScore !== null &&
                          fx.penaltiesHomeScore !== undefined &&
                          fx.penaltiesAwayScore !== null &&
                          fx.penaltiesAwayScore !== undefined ? (
                            <span className="font-mono-tabular text-[10px] font-bold text-[#B45309] dark:text-[#F5C518] whitespace-nowrap leading-none">
                              P {fx.penaltiesHomeScore}-{fx.penaltiesAwayScore}
                            </span>
                          ) : fx.extraTimeEnabled && isCompleted ? (
                            <span className="text-[10px] font-bold text-[#B45309] dark:text-[#F5C518] whitespace-nowrap leading-none">AET</span>
                          ) : null}
                        </div>

                        <div className="flex justify-center min-w-0">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              if (fx.awayTeam) {
                                setSelectedClub({ team: fx.awayTeam, seasonId: fx.seasonId });
                              }
                            }}
                            title="View club Last 5 form"
                            aria-label={`View ${fx.awayTeam?.name ?? 'Away'} Last 5 form`}
                            className="shrink-0 rounded-full p-0.5 hover:ring-2 hover:ring-[#1D6FF2] transition-all cursor-pointer"
                          >
                            <TeamBadge
                              name={fx.awayTeam?.name ?? 'Away'}
                              shortName={fx.awayTeam?.shortName}
                              badgeUrl={fx.awayTeam?.badgeUrl}
                              primaryColor={fx.awayTeam?.primaryColor}
                              secondaryColor={fx.awayTeam?.secondaryColor}
                              redCardsCount={fx.redCardsAway}
                              size={40}
                            />
                          </button>
                        </div>

                        <div className="col-span-3 grid grid-cols-2 gap-2 items-center min-w-0">
                          <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                            {fx.homeTeam?.name}
                          </span>
                          <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                            {fx.awayTeam?.name}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2 border-t border-slate-200 dark:border-[#172D52] flex items-center justify-center gap-1.5 text-xs font-medium text-slate-500 dark:text-slate-300">
                        <MapPin className="w-3.5 h-3.5 text-[#1D6FF2] dark:text-[#60A5FA]" />
                        <span>{fx.venueName}</span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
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

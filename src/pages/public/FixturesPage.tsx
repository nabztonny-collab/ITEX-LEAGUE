import { useEffect, useMemo, useState } from 'react';
import { Calendar, Filter, MapPin, RotateCcw } from 'lucide-react';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, Season, TeamDetail, TeamSummary } from '../../types/league.ts';
import { formatDateLong, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, useLiveClockTick } from '../../utils/liveClock.ts';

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

  useEffect(() => {
    if (!selectedSeasonId) return;
    let cancelled = false;
    setLoading(true);
    setError('');

    const params = new URLSearchParams({ seasonId: String(selectedSeasonId) });
    if (statusFilter !== 'all') params.set('status', statusFilter);
    if (teamFilter) params.set('teamId', teamFilter);
    if (matchweekFilter) params.set('matchweek', matchweekFilter);
    if (dateFilter) params.set('date', dateFilter);

    Promise.all([
      fetch(`/api/public/fixtures?${params.toString()}`).then((r) => r.json()),
      fetch(`/api/public/teams?seasonId=${selectedSeasonId}`).then((r) => r.json()),
    ])
      .then(([fxRes, tmRes]) => {
        if (cancelled) return;
        setFixtures(fxRes.fixtures || []);
        setTeams(tmRes.teams || []);
      })
      .catch(() => {
        if (!cancelled) setError('Unable to load fixtures right now.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [selectedSeasonId, statusFilter, teamFilter, matchweekFilter, dateFilter, syncVersion]);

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
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide">
            Fixtures Schedule
          </h1>
          <p className="text-xs sm:text-sm text-slate-300 mt-0.5">
            Select any match card for lineups, events, venues, and head-to-head records.
          </p>
        </div>

        <select
          aria-label="Filter by Season"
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

      {/* Status Filter Tabs */}
      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#0E2242] border border-[#1B335C] rounded-xl w-fit max-w-full overflow-x-auto">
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
                : 'text-slate-300 hover:text-white hover:bg-[#15315E]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Secondary Filters: Team, Matchweek, Date */}
      <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 bg-[#0E2242] border border-[#1B335C] rounded-xl p-3.5">
        <select
          aria-label="Filter by Team"
          value={teamFilter}
          onChange={(e) => setTeamFilter(e.target.value)}
          className="min-h-[44px] bg-[#071428] border border-[#1E3A6B] text-white text-sm rounded-lg px-3"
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
          className="min-h-[44px] bg-[#071428] border border-[#1E3A6B] text-white text-sm rounded-lg px-3"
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
          className="min-h-[44px] bg-[#071428] border border-[#1E3A6B] text-white text-sm rounded-lg px-3"
        />

        <button
          type="button"
          onClick={clearFilters}
          className="min-h-[44px] px-4 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
        >
          <RotateCcw className="w-4 h-4" />
          Reset Filters
        </button>
      </div>

      {error && (
        <div className="p-4 rounded-xl bg-red-950/60 border border-red-700 text-red-200 text-sm">
          {error}
        </div>
      )}

      {loading ? (
        <div className="space-y-4">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-28 rounded-2xl bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : groupedByDate.length === 0 ? (
        <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-10 text-center">
          <Filter className="w-9 h-9 text-slate-400 mx-auto mb-3" />
          <h2 className="text-base font-semibold text-white">No fixtures match these filters</h2>
          <p className="text-xs text-slate-300 mt-1">
            Try clearing the matchweek, date, or status filter to view all scheduled matches.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groupedByDate.map(([dateStr, items]) => (
            <section key={dateStr} className="space-y-2.5">
              <div className="flex items-center gap-2 text-sm font-bold text-[#F5C518]">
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
                      className="w-full text-left cursor-pointer bg-[#F8FAFC] hover:bg-white text-[#0A1A36] rounded-2xl p-4 shadow-sm border border-slate-200 transition-transform active:scale-[0.99]"
                    >
                      <div className="flex items-center justify-between text-[11px] font-semibold text-slate-500 mb-2">
                        <span>Matchweek {fx.matchweek}</span>
                        <span
                          className={
                            isLive
                              ? 'text-emerald-700 font-bold inline-flex items-center gap-1'
                              : fx.status === 'cancelled' || fx.status === 'postponed'
                                ? 'text-red-600 font-bold'
                                : 'text-[#0D2B6B]'
                          }
                        >
                          {isLive ? (
                            <>
                              <span className="w-2 h-2 rounded-full bg-emerald-600 animate-pulse" />
                              LIVE {formatLiveClockBadge(fx)}
                              {fx.livePeriod && fx.livePeriod !== 'Half Time' ? ` · ${fx.livePeriod}` : ''}
                            </>
                          ) : (
                            statusLabel(fx.status)
                          )}
                        </span>
                      </div>

                      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
                        <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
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
                            className="rounded-full p-0.5 hover:ring-2 hover:ring-[#1D6FF2] transition-all cursor-pointer"
                          >
                            <TeamBadge
                              name={fx.homeTeam?.name ?? 'Home'}
                              shortName={fx.homeTeam?.shortName}
                              badgeUrl={fx.homeTeam?.badgeUrl}
                              primaryColor={fx.homeTeam?.primaryColor}
                              secondaryColor={fx.homeTeam?.secondaryColor}
                              size={44}
                            />
                          </button>
                          <span className="text-xs sm:text-sm font-bold text-[#071428] truncate max-w-full">
                            {fx.homeTeam?.name}
                          </span>
                        </div>

                        <div
                          className={`px-3.5 py-2 rounded-xl text-center min-w-[84px] ${
                            isLive
                              ? 'bg-[#15803D] text-white'
                              : 'bg-[#0D2B6B] text-white'
                          }`}
                        >
                          {isCompleted || isLive ? (
                            <span className="font-mono-tabular text-lg font-extrabold">
                              {fx.homeScore ?? 0} - {fx.awayScore ?? 0}
                            </span>
                          ) : (
                            <>
                              <p className="font-mono-tabular text-base font-extrabold leading-tight">
                                {fx.kickoffTime}
                              </p>
                              <p className="text-[10px] text-slate-200 font-medium">
                                ({fx.timezone || 'EAT'})
                              </p>
                            </>
                          )}
                        </div>

                        <div className="flex flex-col items-center text-center gap-1.5 min-w-0">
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
                            className="rounded-full p-0.5 hover:ring-2 hover:ring-[#1D6FF2] transition-all cursor-pointer"
                          >
                            <TeamBadge
                              name={fx.awayTeam?.name ?? 'Away'}
                              shortName={fx.awayTeam?.shortName}
                              badgeUrl={fx.awayTeam?.badgeUrl}
                              primaryColor={fx.awayTeam?.primaryColor}
                              secondaryColor={fx.awayTeam?.secondaryColor}
                              size={44}
                            />
                          </button>
                          <span className="text-xs sm:text-sm font-bold text-[#071428] truncate max-w-full">
                            {fx.awayTeam?.name}
                          </span>
                        </div>
                      </div>

                      <div className="mt-3 pt-2 border-t border-slate-200 flex items-center justify-center gap-1.5 text-xs font-medium text-slate-600">
                        <MapPin className="w-3.5 h-3.5 text-[#1D6FF2]" />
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

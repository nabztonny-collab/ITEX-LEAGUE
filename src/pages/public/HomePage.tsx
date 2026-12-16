import { useState } from 'react';
import { ArrowRight, Calendar, ChevronRight, MapPin, Megaphone, Newspaper, ShieldAlert, Trophy, Users } from 'lucide-react';
import { AnimatedHero } from '../../components/AnimatedHero.tsx';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type {
  FixtureItem,
  NewsItem,
  PlayerRanking,
  Season,
  SiteConfigBundle,
  StandingRow,
  TeamSummary,
} from '../../types/league.ts';
import { DEFAULT_SITE_CONFIG_BUNDLE } from '../../services/siteDefaults.ts';
import { categoryLabel, formatDateShort, formatTimestamp } from '../../utils/format.ts';
import { formatLiveClockBadge, useLiveClockTick } from '../../utils/liveClock.ts';

interface HomeData {
  season: Season | null;
  liveMatches: FixtureItem[];
  latestResults: FixtureItem[];
  upcomingFixtures: FixtureItem[];
  topStandings: StandingRow[];
  topScorers: PlayerRanking[];
  featuredTeams: Array<TeamSummary & { motto: string; managerName: string }>;
  recentNews: NewsItem[];
  summaryStats: {
    totalTeams: number;
    matchesPlayed: number;
    totalGoals: number;
    upcomingCount: number;
  };
  siteConfig?: SiteConfigBundle;
}

interface HomePageProps {
  data: HomeData | null;
  loading: boolean;
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onNavigate: (path: string) => void;
  siteConfig?: SiteConfigBundle;
}

export function HomePage({
  data,
  loading,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  siteConfig = DEFAULT_SITE_CONFIG_BUNDLE,
}: HomePageProps) {
  useLiveClockTick(Boolean(data?.liveMatches?.some((m) => m.liveClockRunning)));
  const [selectedClub, setSelectedClub] = useState<{ team: TeamSummary; seasonId: number } | null>(null);

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="h-64 rounded-2xl bg-[#0E2242] animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="h-52 rounded-2xl bg-[#0E2242] animate-pulse" />
          <div className="h-52 rounded-2xl bg-[#0E2242] animate-pulse" />
          <div className="h-52 rounded-2xl bg-[#0E2242] animate-pulse" />
        </div>
      </div>
    );
  }

  const season = data?.season;
  const activeCfg = data?.siteConfig || siteConfig;
  const { branding, hero, content } = activeCfg;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {/* Optional Promotional Banner */}
      {(content.promoBannerEnabled || content.sections.showPromoBanner) && content.promoBannerText && (
        <div
          style={{ borderColor: branding.highlightColor || '#F5C518' }}
          className="rounded-xl bg-[#0E2242] border px-4 py-3 flex flex-wrap items-center justify-between gap-3"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Megaphone style={{ color: branding.highlightColor || '#F5C518' }} className="w-4 h-4 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold text-white">{content.promoBannerText}</p>
          </div>
          {content.promoBannerCtaLabel && (
            <button
              type="button"
              onClick={() => onNavigate(content.promoBannerCtaPath || '/fixtures')}
              style={{ backgroundColor: branding.accentColor || '#1D6FF2' }}
              className="min-h-[36px] px-3.5 rounded-lg text-xs font-semibold text-white shrink-0"
            >
              {content.promoBannerCtaLabel}
            </button>
          )}
        </div>
      )}

      {/* Animated Hero Stadium Banner */}
      <AnimatedHero
        branding={branding}
        hero={hero}
        content={content}
        season={season}
        seasons={seasons}
        selectedSeasonId={selectedSeasonId}
        onSelectSeason={onSelectSeason}
        onNavigate={onNavigate}
      />

      {/* Optional Homepage Branding Banner */}
      {branding.homepageBannerEnabled && branding.homepageBannerUrl && (
        <section className="relative rounded-2xl overflow-hidden border border-[#1B335C] h-32 sm:h-40">
          <img
            src={branding.homepageBannerUrl}
            alt={branding.homepageBannerTitle || 'Tournament banner'}
            referrerPolicy="no-referrer"
            className="w-full h-full object-cover"
          />
          <div className="absolute inset-0 bg-[#071428]/70 flex items-center justify-between px-5 sm:px-8">
            <div>
              <p className="font-display text-2xl sm:text-3xl font-extrabold text-[#F5C518]">
                {branding.homepageBannerTitle || branding.leagueName}
              </p>
              <p className="text-xs sm:text-sm text-slate-200">{content.tournamentDescription}</p>
            </div>
          </div>
        </section>
      )}

      {/* Season Summary Statistics Bar */}
      {content.sections.showSummaryStats && (
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[
            { label: 'Competing Clubs', value: data?.summaryStats.totalTeams ?? 0 },
            { label: 'Matches Completed', value: data?.summaryStats.matchesPlayed ?? 0 },
            { label: 'Total Goals Scored', value: data?.summaryStats.totalGoals ?? 0 },
            { label: 'Upcoming Fixtures', value: data?.summaryStats.upcomingCount ?? 0 },
          ].map((stat) => (
            <div
              key={stat.label}
              style={{ backgroundColor: branding.secondaryBg || '#0E2242' }}
              className="border border-[#1B335C] rounded-xl px-4 py-3.5 flex items-center justify-between"
            >
              <span className="text-xs sm:text-sm text-slate-300 font-medium">{stat.label}</span>
              <span
                style={{ color: branding.highlightColor || '#F5C518' }}
                className="font-mono-tabular text-xl sm:text-2xl font-bold"
              >
                {stat.value}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Live Matches (only rendered if real verified live fixtures exist) */}
      {data && data.liveMatches.length > 0 && (
        <section className="bg-[#0E2242] border border-[#16A34A] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-pulse" />
              <h2 className="font-display text-xl font-bold text-white tracking-wide">
                Live Matches In Play
              </h2>
            </div>
            <span className="text-xs font-semibold text-emerald-400">Tap for Live Match Center</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {data.liveMatches.map((m) => (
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
                className="w-full text-left cursor-pointer bg-[#091833] border border-[#1C3B6E] hover:border-[#1D6FF2] rounded-xl p-4 flex items-center justify-between gap-3 transition-colors"
              >
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.homeTeam) setSelectedClub({ team: m.homeTeam, seasonId: m.seasonId });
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
                      size={36}
                    />
                  </button>
                  <span className="text-sm font-semibold text-white truncate">
                    {m.homeTeam?.name}
                  </span>
                </div>
                <div className="flex flex-col items-center shrink-0 gap-1">
                  <div className="px-3 py-1 rounded-lg bg-[#16A34A] text-white font-mono-tabular text-base font-bold">
                    {m.homeScore ?? 0} - {m.awayScore ?? 0}
                  </div>
                  <span className="text-[11px] font-bold text-emerald-400 font-mono-tabular">
                    {formatLiveClockBadge(m) || 'LIVE'}
                    {m.livePeriod && m.livePeriod !== 'Half Time' ? ` · ${m.livePeriod}` : ''}
                  </span>
                </div>
                <div className="flex items-center justify-end gap-2.5 min-w-0 flex-1">
                  <span className="text-sm font-semibold text-white truncate text-right">
                    {m.awayTeam?.name}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      if (m.awayTeam) setSelectedClub({ team: m.awayTeam, seasonId: m.seasonId });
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
                      size={36}
                    />
                  </button>
                </div>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Main Grid: Latest Results, Upcoming Fixtures, Top 5 Standings */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left/Center Column (7 cols): Latest Results & Upcoming Fixtures */}
        <div className="lg:col-span-7 space-y-6">
          {/* Latest Results */}
          {content.sections.showLatestResults && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-wide">
                  {content.sectionTitles.latestResults || 'Latest Results'}
                </h2>
              <button
                type="button"
                onClick={() => onNavigate('/results')}
                className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1 min-h-[36px]"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {!data || data.latestResults.length === 0 ? (
              <p className="text-sm text-slate-300 py-4">
                No completed match results recorded for this season yet.
              </p>
            ) : (
              <div className="space-y-3">
                {data.latestResults.map((match) => (
                  <div
                    key={match.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onNavigate(`/match/${match.id}`)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onNavigate(`/match/${match.id}`);
                      }
                    }}
                    className="w-full text-left cursor-pointer bg-[#091833] border border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3.5 sm:p-4 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5 min-w-0 flex-1">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (match.homeTeam) {
                              setSelectedClub({ team: match.homeTeam, seasonId: match.seasonId });
                            }
                          }}
                          title="View club Last 5 form"
                          aria-label={`View ${match.homeTeam?.name ?? 'Home'} Last 5 form`}
                          className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                        >
                          <TeamBadge
                            name={match.homeTeam?.name ?? 'Home'}
                            shortName={match.homeTeam?.shortName}
                            badgeUrl={match.homeTeam?.badgeUrl}
                            primaryColor={match.homeTeam?.primaryColor}
                            secondaryColor={match.homeTeam?.secondaryColor}
                            size={38}
                          />
                        </button>
                        <span className="text-sm sm:text-base font-bold text-white truncate">
                          {match.homeTeam?.name}
                        </span>
                      </div>

                      <div className="flex flex-col items-center shrink-0 px-2">
                        <span className="font-mono-tabular text-xl sm:text-2xl font-extrabold text-white">
                          {match.homeScore ?? 0} - {match.awayScore ?? 0}
                        </span>
                        <span className="text-[11px] font-semibold text-[#60A5FA]">FT</span>
                      </div>

                      <div className="flex items-center justify-end gap-2.5 min-w-0 flex-1">
                        <span className="text-sm sm:text-base font-bold text-white truncate text-right">
                          {match.awayTeam?.name}
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (match.awayTeam) {
                              setSelectedClub({ team: match.awayTeam, seasonId: match.seasonId });
                            }
                          }}
                          title="View club Last 5 form"
                          aria-label={`View ${match.awayTeam?.name ?? 'Away'} Last 5 form`}
                          className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                        >
                          <TeamBadge
                            name={match.awayTeam?.name ?? 'Away'}
                            shortName={match.awayTeam?.shortName}
                            badgeUrl={match.awayTeam?.badgeUrl}
                            primaryColor={match.awayTeam?.primaryColor}
                            secondaryColor={match.awayTeam?.secondaryColor}
                            size={38}
                          />
                        </button>
                      </div>
                    </div>
                    <div className="mt-2 pt-2 border-t border-[#152B50] flex items-center justify-center gap-2 text-xs text-slate-400">
                      <span>Matchday {match.matchweek}</span>
                      <span aria-hidden="true">·</span>
                      <span>{formatDateShort(match.matchDate)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{match.venueName}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}
            </section>
          )}

          {/* Upcoming Fixtures */}
          {content.sections.showUpcomingFixtures && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-wide">
                  {content.sectionTitles.upcomingFixtures || 'Upcoming Fixtures'}
                </h2>
              <button
                type="button"
                onClick={() => onNavigate('/fixtures')}
                className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1 min-h-[36px]"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {!data || data.upcomingFixtures.length === 0 ? (
              <p className="text-sm text-slate-300 py-4">
                No upcoming scheduled fixtures in this season.
              </p>
            ) : (
              <div className="space-y-3">
                {data.upcomingFixtures.map((fx) => (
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
                    className="w-full text-left cursor-pointer bg-[#091833] border border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3.5 flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="flex items-center gap-2 min-w-0 flex-1">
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
                        className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                      >
                        <TeamBadge
                          name={fx.homeTeam?.name ?? 'Home'}
                          shortName={fx.homeTeam?.shortName}
                          badgeUrl={fx.homeTeam?.badgeUrl}
                          primaryColor={fx.homeTeam?.primaryColor}
                          secondaryColor={fx.homeTeam?.secondaryColor}
                          size={36}
                        />
                      </button>
                      <span className="text-xs sm:text-sm font-bold text-white truncate">
                        {fx.homeTeam?.name}
                      </span>
                    </div>

                    <div className="shrink-0 bg-[#102A54] border border-[#1F4480] rounded-lg px-3 py-1.5 text-center">
                      <p className="text-[11px] text-slate-300 font-medium">
                        {formatDateShort(fx.matchDate)}
                      </p>
                      <p className="font-mono-tabular text-sm font-bold text-[#F5C518]">
                        {fx.kickoffTime}
                      </p>
                    </div>

                    <div className="flex items-center justify-end gap-2 min-w-0 flex-1">
                      <span className="text-xs sm:text-sm font-bold text-white truncate text-right">
                        {fx.awayTeam?.name}
                      </span>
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
                        className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                      >
                        <TeamBadge
                          name={fx.awayTeam?.name ?? 'Away'}
                          shortName={fx.awayTeam?.shortName}
                          badgeUrl={fx.awayTeam?.badgeUrl}
                          primaryColor={fx.awayTeam?.primaryColor}
                          secondaryColor={fx.awayTeam?.secondaryColor}
                          size={36}
                        />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
            </section>
          )}
        </div>

        {/* Right Column (5 cols): Top 5 Standings & Top Scorers */}
        <div className="lg:col-span-5 space-y-6">
          {/* League Standings Top 5 */}
          {content.sections.showTopStandings && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
              <div className="px-4 sm:px-5 py-4 flex items-center justify-between border-b border-[#1B335C]">
                <div className="flex items-center gap-2">
                  <Trophy className="w-5 h-5 text-[#F5C518]" />
                  <h2 className="font-display text-xl font-bold text-white tracking-wide">
                    {content.sectionTitles.topStandings || 'League Standings (Top 5)'}
                  </h2>
                </div>
              <button
                type="button"
                onClick={() => onNavigate('/table')}
                className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-sm min-w-[460px]">
                <thead>
                  <tr className="text-xs text-slate-400 border-b border-[#193058]">
                    <th className="py-2.5 pl-4 pr-2 text-left font-semibold">#</th>
                    <th className="py-2.5 px-2 text-left font-semibold">Team</th>
                    <th className="py-2.5 px-2 text-right font-semibold">P</th>
                    <th className="py-2.5 px-2 text-right font-semibold">GD</th>
                    <th className="py-2.5 px-2 text-right font-semibold">Pts</th>
                    <th className="py-2.5 pl-2 pr-4 text-center font-semibold">Last 5</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#172D52]">
                  {data?.topStandings.map((row) => (
                    <tr
                      key={row.teamId}
                      onClick={() => onNavigate(`/team/${row.teamId}`)}
                      className={`cursor-pointer transition-colors ${
                        row.position === 1
                          ? 'bg-[#15803D] hover:bg-[#166534]'
                          : 'hover:bg-[#13294E]'
                      }`}
                    >
                      <td className="py-3 pl-4 pr-2 font-mono-tabular font-bold text-white">
                        {row.position}
                      </td>
                      <td className="py-3 px-2">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <TeamBadge
                            name={row.teamName}
                            shortName={row.shortName}
                            badgeUrl={row.badgeUrl}
                            primaryColor={row.primaryColor}
                            secondaryColor={row.secondaryColor}
                            size={26}
                          />
                          <span className="font-semibold text-white truncate">{row.teamName}</span>
                        </div>
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular text-slate-200">
                        {row.played}
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular text-slate-200">
                        {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                      </td>
                      <td className="py-3 px-2 text-right font-mono-tabular font-extrabold text-white">
                        {row.points}
                      </td>
                      <td className="py-3 pl-2 pr-4">
                        <FormBadges form={row.form} size="sm" align="center" />
                      </td>
                    </tr>
                  ))}
                  {(!data || data.topStandings.length === 0) && (
                    <tr>
                      <td colSpan={6} className="py-6 text-center text-xs text-slate-400">
                        Standings will appear once teams are registered.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            </section>
          )}

          {/* Top Scorers */}
          {content.sections.showTopScorers && (
            <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-xl font-bold text-white tracking-wide">
                  {content.sectionTitles.topScorers || 'Top Scorers'}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/stats')}
                  className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
                >
                  Full Stats <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {!data || data.topScorers.length === 0 ? (
                <p className="text-xs text-slate-300 py-3">
                  No verified goalscorer events recorded for this season yet.
                </p>
              ) : (
                <div className="divide-y divide-[#172D52]">
                  {data.topScorers.map((sc, idx) => (
                    <button
                      key={`${sc.playerName}-${sc.teamId}`}
                      type="button"
                      onClick={() => onNavigate(sc.playerId ? `/player/${sc.playerId}` : `/team/${sc.teamId}`)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[#13294E] px-2 -mx-2 rounded-lg transition-colors"
                    >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-tabular text-xs font-bold text-slate-400 w-4">
                        {idx + 1}
                      </span>
                      <TeamBadge
                        name={sc.teamName}
                        badgeUrl={sc.badgeUrl}
                        primaryColor={sc.primaryColor}
                        secondaryColor={sc.secondaryColor}
                        size={28}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-white truncate">{sc.playerName}</p>
                        <p className="text-xs text-slate-400 truncate">{sc.teamName}</p>
                      </div>
                    </div>
                    <span className="font-mono-tabular text-base font-extrabold text-[#F5C518] shrink-0">
                      {sc.goals}
                    </span>
                  </button>
                ))}
              </div>
              )}
            </section>
          )}
        </div>
      </div>

      {/* Featured Teams */}
      {content.sections.showFeaturedTeams && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-[#F5C518]" />
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-wide">
                {content.sectionTitles.featuredTeams || 'Participating Clubs'}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('/teams')}
              className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
            >
              Team Directory <ArrowRight className="w-4 h-4" />
            </button>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            {data?.featuredTeams.map((team) => (
              <button
                key={team.id}
                type="button"
                onClick={() => onNavigate(`/team/${team.id}`)}
                className="bg-[#091833] border border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3.5 flex flex-col items-center text-center gap-2 transition-colors"
              >
                <TeamBadge
                  name={team.name}
                  shortName={team.shortName}
                  badgeUrl={team.badgeUrl}
                  primaryColor={team.primaryColor}
                  secondaryColor={team.secondaryColor}
                  size={48}
                />
                <div>
                  <p className="text-sm font-bold text-white truncate max-w-[140px]">{team.name}</p>
                  <p className="text-[11px] text-slate-400 truncate max-w-[140px]">
                    {team.motto || 'ITEX Club'}
                  </p>
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Recent Announcements */}
      {content.sections.showRecentNews && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Newspaper className="w-5 h-5 text-[#F5C518]" />
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white tracking-wide">
                {content.sectionTitles.recentNews || 'Recent Announcements'}
              </h2>
            </div>
          <button
            type="button"
            onClick={() => onNavigate('/news')}
            className="text-xs sm:text-sm font-semibold text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
          >
            All News <ArrowRight className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {data?.recentNews.slice(0, 3).map((article) => (
            <button
              key={article.id}
              type="button"
              onClick={() => onNavigate('/news')}
              className="bg-[#091833] border border-[#1A335C] hover:border-[#1D6FF2] rounded-xl overflow-hidden text-left flex flex-col transition-colors"
            >
              {article.imageUrl ? (
                <img
                  src={article.imageUrl}
                  alt={article.title}
                  referrerPolicy="no-referrer"
                  className="w-full h-36 object-cover"
                />
              ) : (
                <div className="w-full h-36 bg-[#102A54] flex items-center justify-center">
                  <Calendar className="w-8 h-8 text-[#F5C518]" />
                </div>
              )}
              <div className="p-4 flex-1 flex flex-col justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                    <span className="text-[#F5C518] font-medium">
                      {categoryLabel(article.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTimestamp(article.publishedAt || article.createdAt)}</span>
                  </div>
                  <h3 className="text-sm font-bold text-white line-clamp-2">{article.title}</h3>
                  <p className="text-xs text-slate-300 mt-1 line-clamp-2">{article.summary}</p>
                </div>
                <span className="text-xs font-semibold text-[#60A5FA] inline-flex items-center gap-1">
                  Read update <ChevronRight className="w-3.5 h-3.5" />
                </span>
              </div>
            </button>
          ))}
          </div>
        </section>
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

void MapPin;
void ShieldAlert;

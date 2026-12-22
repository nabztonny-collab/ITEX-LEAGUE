import { useState } from 'react';
import { ArrowRight, Calendar, ChevronRight, Crown, MapPin, Megaphone, Newspaper, ShieldAlert } from 'lucide-react';
import { AnimatedHero } from '../../components/AnimatedHero.tsx';
import { ClubFormModal } from '../../components/ClubFormModal.tsx';
import { FormBadges } from '../../components/FormBadges.tsx';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { PlayerAvatar } from '../../components/PlayerAvatar.tsx';
import type {
  FixtureItem,
  GroupTablePayload,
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
import { useTheme } from '../../utils/theme.tsx';

interface HomeData {
  season: Season | null;
  liveMatches: FixtureItem[];
  latestResults: FixtureItem[];
  upcomingFixtures: FixtureItem[];
  topStandings: StandingRow[];
  groupTables?: GroupTablePayload[];
  hasLiveTableAdjustments?: boolean;
  showMainLeagueTable?: boolean;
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
  const { theme } = useTheme();
  const isDark = theme === 'dark';

  const season = data?.season;
  const activeCfg = data?.siteConfig || siteConfig;
  const { branding, hero, content } = activeCfg;

  if (loading && !data) {
    return (
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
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
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          <div className="h-52 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          <div className="h-52 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          <div className="h-52 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 py-4 sm:py-6 space-y-6">
      {/* Optional Promotional Banner */}
      {(content.promoBannerEnabled || content.sections.showPromoBanner) && content.promoBannerText && (
        <div
          style={isDark ? { borderColor: branding.highlightColor || '#F5C518' } : undefined}
          className="rounded-xl bg-white dark:bg-[#0E2242] border border-amber-400/70 dark:border-[#F5C518] px-4 py-3 flex flex-wrap items-center justify-between gap-3 shadow-xs"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <Megaphone style={{ color: isDark ? branding.highlightColor || '#F5C518' : '#1D6FF2' }} className="w-4 h-4 shrink-0" />
            <p className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white">{content.promoBannerText}</p>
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
              style={isDark ? { backgroundColor: branding.secondaryBg || '#0E2242' } : undefined}
              className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl px-3 py-3 sm:px-4 sm:py-3.5 flex items-center justify-between gap-2 min-w-0 shadow-xs"
            >
              <span className="text-[clamp(0.7rem,2.4vw,0.875rem)] text-slate-600 dark:text-slate-300 font-medium leading-snug min-w-0">
                {stat.label}
              </span>
              <span
                style={isDark ? { color: branding.highlightColor || '#F5C518' } : undefined}
                className="font-mono-tabular text-[clamp(1.15rem,3.6vw,1.5rem)] font-bold text-[#1D6FF2] dark:text-[#F5C518] shrink-0 whitespace-nowrap"
              >
                {stat.value}
              </span>
            </div>
          ))}
        </section>
      )}

      {/* Live Matches (only rendered if real verified live fixtures exist) */}
      {data && data.liveMatches.length > 0 && (
        <section className="bg-emerald-50/80 dark:bg-[#0E2242] border border-emerald-500 dark:border-[#16A34A] rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2 min-w-0">
              <span className="w-2.5 h-2.5 rounded-full bg-red-600 dark:bg-red-500 animate-pulse shrink-0" />
              <h2 className="font-display text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-wide truncate">
                Live Matches In Play
              </h2>
            </div>
            <span className="text-[11px] sm:text-xs font-semibold text-emerald-700 dark:text-emerald-400 whitespace-nowrap">
              Tap for Live Match Center
            </span>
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
                className="@container w-full min-w-0 text-left cursor-pointer bg-white dark:bg-[#091833] border border-slate-200 dark:border-[#1C3B6E] hover:border-[#1D6FF2] rounded-xl p-3 sm:p-4 transition-colors shadow-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {m.seasonName && (
                    <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-bold text-slate-700 dark:text-[#F5C518] truncate max-w-[190px]">
                      {m.seasonName}
                    </span>
                  )}
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-[#FF0000] text-white text-[10px] sm:text-[11px] font-extrabold font-mono-tabular whitespace-nowrap shadow-xs">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse shrink-0" />
                    <span>
                      LIVE {formatLiveClockBadge(m)}
                      {m.livePeriod && m.livePeriod !== 'Half Time' ? ` · ${m.livePeriod}` : ''}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:gap-x-3 gap-y-2">
                  <div className="flex justify-center min-w-0">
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
                        redCardsCount={m.redCardsHome}
                        size={38}
                      />
                    </button>
                  </div>
                  <div className="flex flex-col items-center gap-0.5 shrink-0">
                    <div className="whitespace-nowrap inline-flex items-center justify-center px-3 sm:px-3.5 py-1.5 rounded-lg bg-[#16A34A] text-white font-mono-tabular text-[clamp(0.95rem,5cqw,1.15rem)] font-extrabold leading-none text-center min-w-[64px] sm:min-w-[78px]">
                      {m.homeScore ?? 0} - {m.awayScore ?? 0}
                    </div>
                    {m.penaltiesHomeScore !== null &&
                      m.penaltiesHomeScore !== undefined &&
                      m.penaltiesAwayScore !== null &&
                      m.penaltiesAwayScore !== undefined && (
                        <span className="text-[10px] font-mono-tabular font-bold text-[#B45309] dark:text-[#F5C518] whitespace-nowrap leading-none">
                          P {m.penaltiesHomeScore}-{m.penaltiesAwayScore}
                        </span>
                      )}
                  </div>
                  <div className="flex justify-center min-w-0">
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
                        redCardsCount={m.redCardsAway}
                        size={38}
                      />
                    </button>
                  </div>

                  <div className="col-span-3 grid grid-cols-2 gap-2 items-center min-w-0">
                    <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-semibold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                      {m.homeTeam?.name}
                    </span>
                    <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-semibold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                      {m.awayTeam?.name}
                    </span>
                  </div>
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
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-wide">
                  {content.sectionTitles.latestResults || 'Latest Results'}
                </h2>
              <button
                type="button"
                onClick={() => onNavigate('/results')}
                className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1 min-h-[36px]"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {!data || data.latestResults.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-300 py-4">
                No completed match results recorded for this season yet.
              </p>
            ) : (
              <div className="space-y-3">
                {data.latestResults.slice(0, 3).map((match) => (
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
                    className="@container w-full min-w-0 text-left cursor-pointer bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3 sm:p-4 transition-colors"
                  >
                    <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-2 sm:gap-x-3 gap-y-2">
                      <div className="flex justify-center min-w-0">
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
                            redCardsCount={match.redCardsHome}
                            size={38}
                          />
                        </button>
                      </div>

                      <div className="flex flex-col items-center gap-0.5 px-1.5 sm:px-2 shrink-0 whitespace-nowrap">
                        <span className="font-mono-tabular text-[clamp(1.05rem,5.5cqw,1.5rem)] font-extrabold text-slate-900 dark:text-white leading-none whitespace-nowrap">
                          {match.homeScore ?? 0} - {match.awayScore ?? 0}
                        </span>
                        <span className="text-[10px] sm:text-[11px] font-bold text-[#1D6FF2] dark:text-[#60A5FA] text-center whitespace-nowrap leading-none">
                          {match.penaltiesHomeScore !== null &&
                          match.penaltiesHomeScore !== undefined &&
                          match.penaltiesAwayScore !== null &&
                          match.penaltiesAwayScore !== undefined
                            ? `P ${match.penaltiesHomeScore}-${match.penaltiesAwayScore}`
                            : match.extraTimeEnabled
                              ? 'AET'
                              : 'FT'}
                        </span>
                      </div>

                      <div className="flex justify-center min-w-0">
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
                            redCardsCount={match.redCardsAway}
                            size={38}
                          />
                        </button>
                      </div>

                      <div className="col-span-3 grid grid-cols-2 gap-2 items-center min-w-0">
                        <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                          {match.homeTeam?.name}
                        </span>
                        <span className="min-w-0 text-[clamp(0.62rem,4.1cqw,0.875rem)] font-bold tracking-tight text-slate-900 dark:text-white text-center leading-tight whitespace-nowrap overflow-hidden text-ellipsis">
                          {match.awayTeam?.name}
                        </span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
            </section>
          )}

          {/* Upcoming Fixtures */}
          {content.sections.showUpcomingFixtures && (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="flex items-center justify-between mb-4">
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-wide">
                  {content.sectionTitles.upcomingFixtures || 'Upcoming Fixtures'}
                </h2>
              <button
                type="button"
                onClick={() => onNavigate('/fixtures')}
                className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1 min-h-[36px]"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {!data || data.upcomingFixtures.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-300 py-4">
                No upcoming scheduled fixtures in this season.
              </p>
            ) : (
              <div className="space-y-3">
                {data.upcomingFixtures.slice(0, 3).map((fx) => (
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
                    className="@container w-full min-w-0 text-left cursor-pointer bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl p-3 sm:p-3.5 transition-colors"
                  >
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
                          className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                        >
                          <TeamBadge
                            name={fx.homeTeam?.name ?? 'Home'}
                            shortName={fx.homeTeam?.shortName}
                            badgeUrl={fx.homeTeam?.badgeUrl}
                            primaryColor={fx.homeTeam?.primaryColor}
                            secondaryColor={fx.homeTeam?.secondaryColor}
                            redCardsCount={fx.redCardsHome}
                            size={38}
                          />
                        </button>
                      </div>

                      <div className="shrink-0 whitespace-nowrap bg-[#0D2B6B] dark:bg-[#102A54] border border-[#1F4480] rounded-lg px-2.5 sm:px-3 py-1.5 text-center">
                        <p className="text-[10px] sm:text-[11px] text-slate-200 font-medium leading-tight whitespace-nowrap">
                          {formatDateShort(fx.matchDate)}
                        </p>
                        <p className="font-mono-tabular text-xs sm:text-sm font-bold text-[#F5C518] leading-tight whitespace-nowrap">
                          {fx.kickoffTime}
                        </p>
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
                          className="shrink-0 rounded-full hover:ring-2 hover:ring-[#F5C518] transition-all cursor-pointer"
                        >
                          <TeamBadge
                            name={fx.awayTeam?.name ?? 'Away'}
                            shortName={fx.awayTeam?.shortName}
                            badgeUrl={fx.awayTeam?.badgeUrl}
                            primaryColor={fx.awayTeam?.primaryColor}
                            secondaryColor={fx.awayTeam?.secondaryColor}
                            redCardsCount={fx.redCardsAway}
                            size={38}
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
                  </div>
                ))}
              </div>
            )}
            </section>
          )}
        </div>

        {/* Right Column (5 cols): Top 3 Standings & Top Scorers */}
        <div className="lg:col-span-5 space-y-6">
          {/* League Standings Top 3 (or Group Stage Preview) */}
          {content.sections.showTopStandings && (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden shadow-xs">
              <div className="px-4 sm:px-5 py-4 flex items-center justify-between border-b border-slate-200 dark:border-[#1B335C]">
                <div className="flex items-center gap-2 flex-wrap">
                  <ModernTrophyIcon className="w-5 h-5 text-[#1D6FF2] dark:text-[#F5C518]" />
                  <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                    {data?.showMainLeagueTable === false && data.groupTables && data.groupTables.length > 0
                      ? `${data.groupTables[0].groupName} Standings`
                      : (content.sectionTitles.topStandings || 'League Standings (Top 3)').replace(/Top\s+5/i, 'Top 3')}
                  </h2>
                  {data?.hasLiveTableAdjustments && (
                    <span className="px-2 py-0.5 rounded-full bg-[#FF0000] text-white text-[10px] font-extrabold">
                      LIVE
                    </span>
                  )}
                </div>
              <button
                type="button"
                onClick={() => onNavigate('/table')}
                className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1"
              >
                View All <ArrowRight className="w-4 h-4" />
              </button>
            </div>

            {(() => {
              const displayRows =
                data?.showMainLeagueTable === false && data.groupTables && data.groupTables.length > 0
                  ? data.groupTables[0].standings.slice(0, 3)
                  : (data?.topStandings || []).slice(0, 3);
              return (
                <div className="w-full overflow-hidden">
                  <table className="w-full table-auto border-collapse text-[11px] sm:text-sm">
                    <thead>
                      <tr className="text-[10px] sm:text-xs text-slate-500 dark:text-slate-400 border-b border-slate-200 dark:border-[#193058] bg-slate-50 dark:bg-transparent">
                        <th className="py-2.5 pl-2.5 sm:pl-4 pr-1 text-left font-semibold">#</th>
                        <th className="py-2.5 px-1 sm:px-2 text-left font-semibold">Team</th>
                        <th className="py-2.5 px-1 sm:px-2 text-center font-semibold">P</th>
                        <th className="py-2.5 px-1 sm:px-2 text-center font-semibold">GD</th>
                        <th className="py-2.5 px-1 sm:px-2 text-center font-semibold">Pts</th>
                        <th className="py-2.5 pl-1 sm:pl-2 pr-2 sm:pr-4 text-center font-semibold whitespace-nowrap">
                          Last 5
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 dark:divide-[#172D52]">
                      {displayRows.map((row) => {
                        const isLeader = row.position === 1;
                        const isGroupPreview =
                          data?.showMainLeagueTable === false && Boolean(data.groupTables?.length);
                        const isQualifying = isGroupPreview && Boolean(row.qualifies);
                        return (
                          <tr
                            key={row.teamId}
                            onClick={() => onNavigate(`/team/${row.teamId}`)}
                            className={`cursor-pointer transition-colors ${
                              isLeader
                                ? 'bg-[#1D6FF2] hover:bg-[#155AD0] text-white'
                                : isQualifying
                                  ? 'bg-emerald-50/70 dark:bg-emerald-950/35 hover:bg-emerald-100/80 dark:hover:bg-emerald-900/45'
                                  : 'hover:bg-slate-50 dark:hover:bg-[#13294E]'
                            }`}
                          >
                            <td
                              className={`py-2.5 sm:py-3 pl-2.5 sm:pl-4 pr-1 font-mono-tabular font-bold ${
                                isLeader
                                  ? 'border-l-4 border-[#F5C518] text-white'
                                  : isQualifying
                                    ? 'border-l-4 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                    : 'text-slate-900 dark:text-white'
                              }`}
                            >
                              {isLeader ? (
                                <span className="inline-flex flex-col items-center justify-center leading-tight">
                                  <Crown className="w-2.5 h-2.5 text-[#F5C518] fill-[#F5C518] mb-0.5" aria-hidden="true" />
                                  <span>{row.position}</span>
                                </span>
                              ) : (
                                row.position
                              )}
                            </td>
                            <td className="py-2.5 sm:py-3 px-1 sm:px-2">
                              <div className="flex items-center gap-1.5 sm:gap-2.5 min-w-0 flex-wrap">
                                <TeamBadge
                                  name={row.teamName}
                                  shortName={row.shortName}
                                  badgeUrl={row.badgeUrl}
                                  primaryColor={row.primaryColor}
                                  secondaryColor={row.secondaryColor}
                                  size={22}
                                  className="sm:w-6 sm:h-6"
                                />
                                <span className={`font-semibold leading-tight break-words ${isLeader ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                                  {row.teamName}
                                </span>
                                {isGroupPreview && isLeader && isQualifying && (
                                  <span className="px-1.5 py-0.5 rounded bg-emerald-500 text-white text-[9px] font-extrabold uppercase shrink-0">
                                    Q
                                  </span>
                                )}
                                {row.liveTag && (
                                  <span
                                    className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9px] font-mono-tabular font-bold text-white shrink-0 ${
                                      row.liveTag.outcome === 'winning'
                                        ? 'bg-emerald-600'
                                        : row.liveTag.outcome === 'losing'
                                          ? 'bg-red-600'
                                          : 'bg-slate-500'
                                    }`}
                                  >
                                    {row.liveTag.score} · {row.liveTag.minuteDisplay}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className={`py-2.5 sm:py-3 px-1 sm:px-2 text-center font-mono-tabular ${isLeader ? 'text-white' : 'text-slate-600 dark:text-slate-200'}`}>
                              {row.played}
                            </td>
                            <td className={`py-2.5 sm:py-3 px-1 sm:px-2 text-center font-mono-tabular ${isLeader ? 'text-white' : 'text-slate-600 dark:text-slate-200'}`}>
                              {row.goalDifference > 0 ? `+${row.goalDifference}` : row.goalDifference}
                            </td>
                            <td className={`py-2.5 sm:py-3 px-1 sm:px-2 text-center font-mono-tabular font-extrabold ${isLeader ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
                              {row.points}
                            </td>
                            <td className="py-2.5 sm:py-3 pl-1 sm:pl-2 pr-2 sm:pr-4">
                              <FormBadges form={row.form} size="xs" align="center" />
                            </td>
                          </tr>
                        );
                      })}
                      {displayRows.length === 0 && (
                        <tr>
                          <td colSpan={6} className="py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                            {data?.showMainLeagueTable === false
                              ? 'Standings table applies to League Matchday & Group Stage fixtures.'
                              : 'Standings will appear once teams are registered.'}
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              );
            })()}
            </section>
          )}

          {/* Top Scorers */}
          {content.sections.showTopScorers && (
            <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 shadow-xs">
              <div className="flex items-center justify-between mb-3">
                <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white tracking-wide">
                  {content.sectionTitles.topScorers || 'Top Scorers'}
                </h2>
                <button
                  type="button"
                  onClick={() => onNavigate('/stats')}
                  className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1"
                >
                  Full Stats <ArrowRight className="w-4 h-4" />
                </button>
              </div>
              {!data || data.topScorers.length === 0 ? (
                <p className="text-xs text-slate-500 dark:text-slate-300 py-3">
                  No verified goalscorer events recorded for this season yet.
                </p>
              ) : (
                <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
                  {data.topScorers.slice(0, 3).map((sc, idx) => (
                    <button
                      key={`${sc.playerName}-${sc.teamId}`}
                      type="button"
                      onClick={() => onNavigate(sc.playerId ? `/player/${sc.playerId}` : `/team/${sc.teamId}`)}
                      className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:bg-slate-50 dark:hover:bg-[#13294E] px-2 -mx-2 rounded-lg transition-colors"
                    >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="font-mono-tabular text-xs font-bold text-slate-500 dark:text-slate-400 w-4">
                        {idx + 1}
                      </span>
                      <PlayerAvatar
                        name={sc.playerName}
                        photoUrl={sc.playerPhotoUrl}
                        size={32}
                      />
                      <div className="min-w-0">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{sc.playerName}</p>
                        <span className="inline-block mt-0.5 px-1.5 py-0.5 rounded bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B] text-[10px] font-semibold text-slate-600 dark:text-slate-300 truncate max-w-full">
                          {sc.teamName}
                        </span>
                      </div>
                    </div>
                    <span className="font-mono-tabular text-base font-extrabold text-[#1D6FF2] dark:text-[#F5C518] shrink-0">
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

      {/* Recent Announcements */}
      {content.sections.showRecentNews && (
        <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-4 sm:p-5 shadow-xs">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Newspaper className="w-5 h-5 text-[#1D6FF2] dark:text-[#F5C518]" />
              <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 dark:text-white tracking-wide">
                {content.sectionTitles.recentNews || 'Recent Announcements'}
              </h2>
            </div>
          <button
            type="button"
            onClick={() => onNavigate('/news')}
            className="text-xs sm:text-sm font-semibold text-[#1D6FF2] dark:text-[#60A5FA] hover:text-[#0A2558] dark:hover:text-white inline-flex items-center gap-1"
          >
            All News <ArrowRight className="w-4 h-4" />
          </button>
        </div>
        <div className="grid grid-cols-1 gap-4">
          {data?.recentNews.slice(0, 1).map((article) => (
            <button
              key={article.id}
              type="button"
              onClick={() => onNavigate(`/news?article=${article.id}`)}
              className="bg-slate-50 dark:bg-[#091833] border border-slate-200 dark:border-[#1A335C] hover:border-[#1D6FF2] rounded-xl overflow-hidden text-left flex flex-col sm:flex-row transition-colors"
            >
              {article.imageUrl ? (
                <div className="w-full sm:w-64 md:w-72 h-44 sm:h-40 shrink-0 bg-slate-100 dark:bg-[#050E1E] flex items-center justify-center overflow-hidden">
                  <img
                    src={article.imageUrl}
                    alt={article.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                </div>
              ) : (
                <div className="w-full sm:w-64 md:w-72 h-40 shrink-0 bg-slate-200 dark:bg-[#102A54] flex items-center justify-center">
                  <Calendar className="w-8 h-8 text-[#1D6FF2] dark:text-[#F5C518]" />
                </div>
              )}
              <div className="p-4 flex-1 flex flex-col justify-between gap-2 min-w-0">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                    <span className="text-[#1D6FF2] dark:text-[#F5C518] font-medium">
                      {categoryLabel(article.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTimestamp(article.publishedAt || article.createdAt)}</span>
                  </div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white line-clamp-2">{article.title}</h3>
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-1 line-clamp-2">{article.summary}</p>
                </div>
                <span className="text-xs font-semibold text-[#1D6FF2] dark:text-[#60A5FA] inline-flex items-center gap-1">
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

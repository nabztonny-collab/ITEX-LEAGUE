export type RoleName = 'SUPER_ADMIN' | 'LEAGUE_ADMIN' | 'EDITOR' | 'TEAM_MANAGER' | 'VIEWER';

export interface Season {
  id: number;
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  status: 'upcoming' | 'active' | 'closed' | 'archived';
  competitionFormat: string;
  pointsWin: number;
  pointsDraw: number;
  pointsLoss: number;
  tieBreakerOrder: string;
  championTeamId: number | null;
  description: string;
  isDemo: boolean;
}

export interface Venue {
  id: number;
  name: string;
  location: string;
  capacity: number | null;
  surfaceType: string;
  isActive: boolean;
}

export interface TeamSummary {
  id: number;
  name: string;
  shortName: string;
  badgeUrl: string;
  primaryColor: string;
  secondaryColor: string;
  form?: string;
  standing?: {
    position: number;
    played: number;
    won: number;
    drawn: number;
    lost: number;
    goalsFor: number;
    goalsAgainst: number;
    goalDifference: number;
    points: number;
    form: string;
  } | null;
}

export interface FixtureItem {
  id: number;
  seasonId: number;
  seasonName: string;
  matchweek: number;
  homeTeamId: number;
  awayTeamId: number;
  venueId: number | null;
  venueName: string;
  venueLocation: string;
  matchDate: string;
  kickoffTime: string;
  timezone: string;
  status: 'scheduled' | 'live' | 'full_time' | 'postponed' | 'cancelled';
  liveMinute?: number | null;
  liveBaseMinute?: number | null;
  liveClockStartedAt?: string | null;
  liveClockRunning?: boolean;
  livePeriod?: string;
  homeScore: number | null;
  awayScore: number | null;
  notes: string;
  homeTeam: TeamSummary | null;
  awayTeam: TeamSummary | null;
  resultStatus: string | null;
  hasReport: boolean;
}

export interface MatchStats {
  possessionHome: number;
  possessionAway: number;
  shotsHome: number;
  shotsAway: number;
  shotsOnTargetHome: number;
  shotsOnTargetAway: number;
  cornersHome: number;
  cornersAway: number;
  foulsHome: number;
  foulsAway: number;
  offsidesHome: number;
  offsidesAway: number;
  savesHome: number;
  savesAway: number;
  passesHome: number;
  passesAway: number;
}

export interface MatchLineupPlayer {
  playerId?: number | null;
  name: string;
  shirtNumber: number | null;
  position: string;
  isCaptain?: boolean;
}

export interface MatchLineups {
  homeFormation: string;
  awayFormation: string;
  homeManager: string;
  awayManager: string;
  homeStarting: MatchLineupPlayer[];
  homeSubs: MatchLineupPlayer[];
  awayStarting: MatchLineupPlayer[];
  awaySubs: MatchLineupPlayer[];
}

export interface MatchCommentaryItem {
  id: string;
  minute: number;
  type: 'kickoff' | 'goal' | 'chance' | 'save' | 'card' | 'sub' | 'halftime' | 'fulltime' | 'info';
  text: string;
}

export interface StandingRow {
  position: number;
  teamId: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  cleanSheets?: number;
  winStreak?: number;
  bestWinStreak?: number;
  form: string;
  teamName: string;
  shortName: string;
  badgeUrl: string;
  primaryColor: string;
  secondaryColor: string;
}

export interface PlayerRanking {
  playerId: number | null;
  playerName: string;
  playerPhotoUrl?: string;
  teamId: number;
  teamName: string;
  badgeUrl: string;
  primaryColor: string;
  secondaryColor: string;
  goals?: number;
  value?: number;
}

export interface NewsItem {
  id: number;
  title: string;
  slug: string;
  category: string;
  summary: string;
  content: string;
  imageUrl: string;
  seasonId: number | null;
  status: 'draft' | 'scheduled' | 'published' | 'archived';
  isImportant: boolean;
  publishedAt: string | null;
  scheduledFor: string | null;
  createdAt: string;
}

export interface NotificationItem {
  id: number;
  type: string;
  title: string;
  message: string;
  linkUrl: string;
  seasonId: number | null;
  isImportant: boolean;
  createdAt: string;
}

export interface TeamDetail {
  id: number;
  name: string;
  shortName: string;
  slug: string;
  motto: string;
  description: string;
  badgeUrl: string;
  teamPhotoUrl?: string;
  primaryColor: string;
  secondaryColor: string;
  managerName: string;
  managerEmail: string;
  homeVenueId: number | null;
  homeVenueName?: string;
  homeVenue?: Venue | null;
  isActive: boolean;
  isArchived?: boolean;
  isDemo: boolean;
  squadCount?: number;
  standing?: StandingRow | null;
}

export interface PlayerItem {
  id: number;
  teamId: number;
  teamName?: string;
  teamShortName?: string;
  teamBadgeUrl?: string;
  teamPrimaryColor?: string;
  teamSecondaryColor?: string;
  fullName: string;
  photoUrl?: string;
  shirtNumber: number | null;
  position: string;
  nationality: string;
  biography?: string;
  awardsSummary?: string;
  appearances: number;
  goals: number;
  assists: number;
  yellowCards: number;
  redCards: number;
  motmAwards: number;
  isActive: boolean;
}

export interface PlayerTransferItem {
  id: number;
  playerId: number;
  fromTeamId: number | null;
  fromTeamName: string;
  toTeamId: number;
  toTeamName: string;
  seasonId: number | null;
  seasonName?: string;
  transferDate: string;
  transferType: string;
  notes: string;
  createdAt: string;
}

export interface MatchEventItem {
  id: number;
  fixtureId: number;
  teamId: number;
  playerId: number | null;
  playerName: string;
  assistPlayerId: number | null;
  assistPlayerName: string;
  eventType: string;
  minute: number;
  notes: string;
}

export interface AuthUserProfile {
  id: number;
  uid: string;
  email: string;
  displayName: string;
  photoUrl: string;
  roleName: RoleName;
  managedTeamId: number | null;
  isActive: boolean;
}

export type DisplayFontOption =
  | 'Barlow Condensed'
  | 'Oswald'
  | 'Outfit'
  | 'Playfair Display'
  | 'Plus Jakarta Sans';

export type BodyFontOption =
  | 'Plus Jakarta Sans'
  | 'Manrope'
  | 'DM Sans'
  | 'Lora'
  | 'Public Sans';

export type UiRadiusPreset = 'sharp' | 'balanced' | 'rounded';

export interface BrandingConfig {
  leagueName: string;
  tagline: string;
  logoUrl: string;
  logoLightUrl: string;
  logoDarkUrl: string;
  appIconUrl: string;
  faviconUrl: string;
  primaryBg: string;
  secondaryBg: string;
  accentColor: string;
  highlightColor: string;
  textPrimaryColor: string;
  textSecondaryColor: string;
  displayFont: DisplayFontOption;
  bodyFont: BodyFontOption;
  fontScalePct: number;
  uiRadiusPreset: UiRadiusPreset;
  homepageBannerUrl: string;
  homepageBannerTitle: string;
  homepageBannerEnabled: boolean;
  footerBrandText: string;
  footerTagline: string;
  footerCopyright: string;
}

export interface HeroSlideItem {
  id: string;
  imageUrl: string;
  mobileImageUrl?: string;
  title: string;
  category: string;
  enabled: boolean;
}

export type HeroTransitionEffect = 'crossfade' | 'zoom_fade' | 'slide_fade';

export interface HeroSlideshowConfig {
  autoRotate: boolean;
  intervalSeconds: number;
  transitionEffect: HeroTransitionEffect;
  transitionDurationMs: number;
  showSlideIndicators: boolean;
  slides: HeroSlideItem[];
}

export interface HeroConfig {
  backgroundType: 'slideshow' | 'image' | 'video' | 'animated_scene';
  activeImageUrl: string;
  activeVideoUrl: string;
  mobileBackgroundUrl: string;
  staticFallbackUrl: string;
  useStaticOnMobile: boolean;
  slideshow: HeroSlideshowConfig;
  effects: {
    stadiumLights: boolean;
    movingBall: boolean;
    cinematicZoom: boolean;
    floatingParticles: boolean;
    actionOverlay: boolean;
  };
  animationIntensity: number;
  animationSpeed: number;
  brightness: number;
  darkOverlayOpacity: number;
}

export interface ContentConfig {
  heroEyebrow: string;
  heroHeading: string;
  heroSubheading: string;
  heroDescription: string;
  primaryCtaLabel: string;
  secondaryCtaLabel: string;
  tournamentDescription: string;
  contactEmail: string;
  contactPhone: string;
  contactAddress: string;
  promoBannerEnabled: boolean;
  promoBannerText: string;
  promoBannerCtaLabel: string;
  promoBannerCtaPath: string;
  promoBannerImageUrl: string;
  featuredTeamIds: number[];
  navLabels: {
    home: string;
    fixtures: string;
    results: string;
    table: string;
    teams: string;
    stats: string;
    news: string;
    seasons: string;
  };
  sections: {
    showSummaryStats: boolean;
    showLatestResults: boolean;
    showUpcomingFixtures: boolean;
    showTopStandings: boolean;
    showTopScorers: boolean;
    showFeaturedTeams: boolean;
    showRecentNews: boolean;
    showPromoBanner: boolean;
  };
  sectionTitles: {
    latestResults: string;
    upcomingFixtures: string;
    topStandings: string;
    topScorers: string;
    featuredTeams: string;
    recentNews: string;
  };
}

export interface SiteConfigBundle {
  branding: BrandingConfig;
  hero: HeroConfig;
  content: ContentConfig;
}

export type SiteConfigKey = 'branding' | 'hero' | 'content';

export interface SiteConfigAdminEntry<T> {
  key: SiteConfigKey;
  draft: T;
  published: T;
  hasPrevious: boolean;
  hasUnpublishedChanges: boolean;
  updatedByEmail: string;
  draftUpdatedAt: string;
  publishedAt: string;
}

export type MediaCategory =
  | 'league_logos'
  | 'team_badges'
  | 'player_photos'
  | 'team_photos'
  | 'stadium_backgrounds'
  | 'hero_videos'
  | 'news_images'
  | 'promo_banners'
  | 'award_images';

export interface MediaAssetItem {
  id: number;
  title: string;
  fileName: string;
  category: MediaCategory | string;
  mediaType: 'image' | 'video' | 'icon';
  mimeType: string;
  sizeBytes: number;
  url: string;
  uploadedByEmail: string;
  createdAt: string;
  updatedAt: string;
  usageCount: number;
  usedBy: string[];
}


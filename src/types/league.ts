export type RoleName = 'SUPER_ADMIN' | 'LEAGUE_ADMIN' | 'EDITOR' | 'TEAM_MANAGER' | 'VIEWER';

export interface CompetitionGroup {
  id?: number;
  seasonId?: number;
  name: string;
  qualifiersCount: number;
  sortOrder: number;
  teamIds?: number[];
}

export interface KnockoutTeamSource {
  type: 'group_rank' | 'match_winner' | 'team' | 'tbd';
  group?: string;
  rank?: number;
  bracketKey?: string;
  teamId?: number | null;
  label?: string;
}

export interface KnockoutPairingRule {
  bracketKey: string;
  stage: 'round_of_16' | 'quarter_final' | 'semi_final' | 'final' | string;
  label: string;
  homeSource: KnockoutTeamSource;
  awaySource: KnockoutTeamSource;
  matchDate?: string;
  kickoffTime?: string;
}

export interface Season {
  id: number;
  name: string;
  slug: string;
  startDate: string;
  endDate: string;
  status: 'upcoming' | 'active' | 'closed' | 'archived';
  competitionFormat: string;
  competitionType?: 'league' | 'cup_groups_knockout' | 'knockout' | 'friendly' | string;
  defaultHalfMinutes?: number;
  qualifiersPerGroup?: number;
  knockoutRounds?: string;
  knockoutRulesJson?: string;
  currentStage?: string;
  currentStageLabel?: string;
  pointsWin: number;
  pointsDraw: number;
  pointsLoss: number;
  tieBreakerOrder: string;
  championTeamId: number | null;
  description: string;
  isDemo: boolean;
  groups?: CompetitionGroup[];
  registeredTeamIds?: number[];
  groupAssignments?: Record<string, number[]>;
}

export interface Venue {
  id: number;
  name: string;
  location: string;
  capacity: number | null;
  surfaceType: string;
  isActive: boolean;
}

export interface AssistantManagerProfile {
  name: string;
  photoUrl?: string;
  bio?: string;
}

export interface TeamSummary {
  id: number;
  name: string;
  shortName: string;
  badgeUrl: string;
  primaryColor: string;
  secondaryColor: string;
  managerName?: string;
  managerPhotoUrl?: string;
  assistantManagers?: string[];
  assistantManagerProfiles?: AssistantManagerProfile[];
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
  stage?: string;
  groupName?: string;
  halfDurationMinutes?: number;
  homeTeamId: number | null;
  awayTeamId: number | null;
  homePlaceholder?: string;
  awayPlaceholder?: string;
  bracketKey?: string;
  homeSourceRule?: string;
  awaySourceRule?: string;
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
  addedTimeFirstHalf?: number;
  addedTimeSecondHalf?: number;
  extraTimeEnabled?: boolean;
  addedTimeEtFirstHalf?: number;
  addedTimeEtSecondHalf?: number;
  penaltiesHomeScore?: number | null;
  penaltiesAwayScore?: number | null;
  activePlayersHome?: number;
  activePlayersAway?: number;
  redCardsHome?: number;
  redCardsAway?: number;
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
  throwInsHome?: number;
  throwInsAway?: number;
  freeKicksHome?: number;
  freeKicksAway?: number;
  goalKicksHome?: number;
  goalKicksAway?: number;
  yellowCardsHome?: number;
  yellowCardsAway?: number;
  redCardsHome?: number;
  redCardsAway?: number;
  passesHome?: number;
  passesAway?: number;
}

export interface MatchLineupPlayer {
  playerId?: number | null;
  name: string;
  jerseyName?: string;
  shirtNumber: number | null;
  position: string;
  isCaptain?: boolean;
  slotX?: number;
  slotY?: number;
}

export interface MatchLineups {
  published?: boolean;
  publishedAt?: string;
  homeFormation: string;
  awayFormation: string;
  homeManager: string;
  awayManager: string;
  homeManagerPhotoUrl?: string;
  awayManagerPhotoUrl?: string;
  homeKitColor?: string;
  homeNumberColor?: string;
  homeGkKitColor?: string;
  homeGkNumberColor?: string;
  awayKitColor?: string;
  awayNumberColor?: string;
  awayGkKitColor?: string;
  awayGkNumberColor?: string;
  homeStarting: MatchLineupPlayer[];
  homeSubs: MatchLineupPlayer[];
  awayStarting: MatchLineupPlayer[];
  awaySubs: MatchLineupPlayer[];
}

export interface ChatParticipant {
  id: number;
  email: string;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
}

export interface MatchChatReplyPreview {
  id: number;
  participantId: number;
  displayName: string;
  avatarColor: string;
  message: string;
  deleted?: boolean;
}

export interface MatchChatMessage {
  id: number;
  fixtureId: number;
  participantId: number;
  displayName: string;
  avatarColor: string;
  avatarUrl?: string;
  replyToMessageId?: number | null;
  replyTo?: MatchChatReplyPreview | null;
  message: string;
  createdAt: string;
}

export interface MatchCommentaryItem {
  id: string;
  minute: number;
  displayMinute?: string;
  teamId?: number | null;
  playerId?: number | null;
  eventType?: string;
  type:
    | 'kickoff'
    | 'goal'
    | 'assist'
    | 'penalty_goal'
    | 'penalty_missed'
    | 'own_goal'
    | 'chance'
    | 'save'
    | 'card'
    | 'yellow_card'
    | 'second_yellow'
    | 'red_card'
    | 'corner'
    | 'foul'
    | 'offside'
    | 'throw_in'
    | 'free_kick'
    | 'goal_kick'
    | 'sub'
    | 'halftime'
    | 'fulltime'
    | 'info';
  text: string;
}

export interface LiveTeamMatchTag {
  fixtureId: number;
  score: string; // e.g. "2-1"
  minuteDisplay: string; // e.g. "34'" or "HT"
  outcome: 'winning' | 'losing' | 'drawing';
  opponentShortName: string;
  isHome: boolean;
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
  liveTag?: LiveTeamMatchTag | null;
  qualifies?: boolean;
  clinchedQualification?: boolean;
  clinchedPosition?: number | null;
  eliminated?: boolean;
  remainingMatches?: number;
  maxPossiblePoints?: number;
}

export interface GroupTablePayload {
  groupId: number | null;
  groupName: string;
  qualifiersCount: number;
  standings: StandingRow[];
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
  managerPhotoUrl?: string;
  assistantManagers?: string[];
  assistantManagerProfiles?: AssistantManagerProfile[];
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
  jerseyName?: string;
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
  loanEndDate?: string | null;
  loanEndSeasonId?: number | null;
  loanEndSeasonName?: string;
  loanReturnStatus?: 'none' | 'active' | 'returned' | string;
  loanReturnedAt?: string | null;
  originalShirtNumber?: number | null;
  notes: string;
  createdAt: string;
}

export interface MatchEventItem {
  id: number;
  fixtureId: number;
  teamId: number;
  playerId: number | null;
  playerName: string;
  playerJerseyName?: string;
  assistPlayerId: number | null;
  assistPlayerName: string;
  assistJerseyName?: string;
  eventType: string;
  minute: number;
  displayMinute?: string;
  dismissalReason?: string;
  subReason?: 'tactical' | 'injury' | '' | string;
  recordedByEmail?: string;
  notes: string;
}

export interface AdminInvitationItem {
  id: number;
  email: string;
  displayName: string;
  roleName: RoleName;
  managedTeamId: number | null;
  status: 'pending' | 'verified' | 'accepted' | 'revoked';
  attempts: number;
  invitedByEmail: string;
  expiresAt: string;
  acceptedAt: string | null;
  createdAt: string;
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
  categories?: string[];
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


import type {
  BrandingConfig,
  ContentConfig,
  HeroConfig,
  HeroSlideItem,
  SiteConfigBundle,
} from '../types/league.ts';

export const OFFICIAL_ITEX_LOGO_URL = '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png';

export const DEFAULT_BRANDING_CONFIG: BrandingConfig = {
  leagueName: 'ITEX LEAGUE',
  tagline: 'Play · Compete · Excel',
  logoUrl: OFFICIAL_ITEX_LOGO_URL,
  logoLightUrl: OFFICIAL_ITEX_LOGO_URL,
  logoDarkUrl: OFFICIAL_ITEX_LOGO_URL,
  appIconUrl: OFFICIAL_ITEX_LOGO_URL,
  faviconUrl: OFFICIAL_ITEX_LOGO_URL,
  primaryBg: '#071428',
  secondaryBg: '#0E2242',
  accentColor: '#1D6FF2',
  highlightColor: '#F5C518',
  textPrimaryColor: '#FFFFFF',
  textSecondaryColor: '#CBD5E1',
  displayFont: 'Barlow Condensed',
  bodyFont: 'Plus Jakarta Sans',
  fontScalePct: 100,
  uiRadiusPreset: 'balanced',
  homepageBannerUrl: '/src/assets/images/itex_match_backdrop_1797172072901.jpg',
  homepageBannerTitle: 'Official Regional Championship Hub',
  homepageBannerEnabled: false,
  footerBrandText: 'ITEX LEAGUE',
  footerTagline: 'Play · Compete · Excel — Official Football Tournament Management Platform.',
  footerCopyright: '© 2026 NABZ TECHNOLOGIES. All rights reserved.',
};

export const HERO_SLIDE_CATEGORIES = [
  'Football stadiums',
  'Competitive football matches',
  'Players in action',
  'Goal celebrations',
  'Football supporters',
  'Goalkeepers & football action',
  'Football pitches',
  'Championship trophies & celebrations',
] as const;

export const DEFAULT_HERO_SLIDES: HeroSlideItem[] = [
  {
    id: 'slide-stadium',
    imageUrl: '/src/assets/images/itex_stadium_hero_1797172074292.jpg',
    title: 'Floodlit Championship Stadium Arena',
    category: 'Football stadiums',
    enabled: true,
  },
  {
    id: 'slide-competitive-match',
    imageUrl: '/src/assets/images/itex_match_backdrop_1797172072901.jpg',
    title: 'Competitive League Matchday Clash',
    category: 'Competitive football matches',
    enabled: true,
  },
  {
    id: 'slide-players-action',
    imageUrl: '/src/assets/images/hero_players_action_1797176148895.jpg',
    title: 'Players Driving Forward in Action',
    category: 'Players in action',
    enabled: true,
  },
  {
    id: 'slide-goal-celebration',
    imageUrl: '/src/assets/images/hero_goal_celebration_1797176148023.jpg',
    title: 'Passionate Goal Celebration on the Touchline',
    category: 'Goal celebrations',
    enabled: true,
  },
  {
    id: 'slide-supporters',
    imageUrl: '/src/assets/images/hero_supporters_crowd_1797176148138.jpg',
    title: 'ITEX League Supporters Backing Their Clubs',
    category: 'Football supporters',
    enabled: true,
  },
  {
    id: 'slide-goalkeeper',
    imageUrl: '/src/assets/images/hero_goalkeeper_save_1797176148510.jpg',
    title: 'Acrobatic Goalkeeper Save Under Pressure',
    category: 'Goalkeepers & football action',
    enabled: true,
  },
  {
    id: 'slide-pitch',
    imageUrl: '/src/assets/images/hero_football_pitch_1797176148618.jpg',
    title: 'Prepared Championship Turf at Dusk',
    category: 'Football pitches',
    enabled: true,
  },
  {
    id: 'slide-trophy',
    imageUrl: '/src/assets/images/itex_trophy_news_1797172074585.jpg',
    title: 'ITEX Championship Trophy & Honours',
    category: 'Championship trophies & celebrations',
    enabled: true,
  },
];

export const DEFAULT_HERO_CONFIG: HeroConfig = {
  backgroundType: 'slideshow', // 'slideshow' | 'image' | 'video' | 'animated_scene'
  activeImageUrl: '/src/assets/images/itex_stadium_hero_1797172074292.jpg',
  activeVideoUrl: '',
  mobileBackgroundUrl: '/src/assets/images/itex_stadium_hero_1797172074292.jpg',
  staticFallbackUrl: '/src/assets/images/itex_stadium_hero_1797172074292.jpg',
  useStaticOnMobile: false,
  slideshow: {
    autoRotate: true,
    intervalSeconds: 6,
    transitionEffect: 'crossfade',
    transitionDurationMs: 1100,
    showSlideIndicators: true,
    categories: [...HERO_SLIDE_CATEGORIES],
    slides: DEFAULT_HERO_SLIDES,
  },
  effects: {
    stadiumLights: true,
    movingBall: false,
    cinematicZoom: true,
    floatingParticles: true,
    actionOverlay: false,
  },
  animationIntensity: 55,
  animationSpeed: 45,
  brightness: 92,
  darkOverlayOpacity: 68,
};

export const DEFAULT_CONTENT_CONFIG: ContentConfig = {
  heroEyebrow: 'Official Tournament Hub',
  heroHeading: 'ITEX LEAGUE',
  heroSubheading: 'Play · Compete · Excel',
  heroDescription: 'Follow every fixture, live matchday result, league standing, club squad, and player milestone across the regional championship.',
  primaryCtaLabel: 'View Fixtures',
  secondaryCtaLabel: 'League Table',
  tournamentDescription: 'ITEX League brings regional clubs, players, managers, and supporters together on one synchronized matchday platform.',
  contactEmail: 'competitions@itexleague.org',
  contactPhone: '+256 700 000 000',
  contactAddress: 'ITEX Sports Complex, Kamukuzi, Mbarara',
  promoBannerEnabled: false,
  promoBannerText: 'Matchday 6 Tickets & Stadium Gates Open 2 Hours Before Kick-off',
  promoBannerCtaLabel: 'View Schedule',
  promoBannerCtaPath: '/fixtures',
  promoBannerImageUrl: '',
  featuredTeamIds: [],
  navLabels: {
    home: 'Home',
    fixtures: 'Fixtures',
    results: 'Results',
    table: 'Table',
    teams: 'Teams',
    stats: 'Stats',
    news: 'News',
    seasons: 'Seasons',
  },
  sections: {
    showSummaryStats: true,
    showLatestResults: true,
    showUpcomingFixtures: true,
    showTopStandings: true,
    showTopScorers: true,
    showFeaturedTeams: true,
    showRecentNews: true,
    showPromoBanner: false,
  },
  sectionTitles: {
    latestResults: 'Latest Results',
    upcomingFixtures: 'Upcoming Fixtures',
    topStandings: 'League Standings (Top 3)',
    topScorers: 'Top Scorers',
    featuredTeams: 'Participating Clubs',
    recentNews: 'Recent Announcements',
  },
};

export function mergeSiteConfig<T extends object>(defaults: T, rawJson: string | null | undefined): T {
  if (!rawJson) return structuredClone(defaults);
  try {
    const parsed = JSON.parse(rawJson) as Record<string, unknown>;
    const out: Record<string, unknown> = { ...(defaults as unknown as Record<string, unknown>) };
    for (const [k, defVal] of Object.entries(defaults)) {
      const val = parsed[k];
      if (val === undefined) continue;
      if (defVal && typeof defVal === 'object' && !Array.isArray(defVal) && val && typeof val === 'object' && !Array.isArray(val)) {
        out[k] = { ...(defVal as Record<string, unknown>), ...(val as Record<string, unknown>) };
      } else {
        out[k] = val;
      }
    }
    return out as T;
  } catch {
    return structuredClone(defaults);
  }
}

export const DEFAULT_SITE_CONFIG_BUNDLE: SiteConfigBundle = {
  branding: DEFAULT_BRANDING_CONFIG,
  hero: DEFAULT_HERO_CONFIG,
  content: DEFAULT_CONTENT_CONFIG,
};

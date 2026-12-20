import { eq } from 'drizzle-orm';
import { db } from '../db/index.ts';
import { siteConfigs } from '../db/schema.ts';
import type {
  BodyFontOption,
  BrandingConfig,
  ContentConfig,
  DisplayFontOption,
  HeroConfig,
  HeroSlideItem,
  HeroTransitionEffect,
  SiteConfigAdminEntry,
  SiteConfigBundle,
  SiteConfigKey,
  UiRadiusPreset,
} from '../types/league.ts';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_CONTENT_CONFIG,
  DEFAULT_HERO_CONFIG,
  DEFAULT_HERO_SLIDES,
  mergeSiteConfig,
} from './siteDefaults.ts';

export function sanitizeHexColor(val: unknown, fallback: string): string {
  if (typeof val !== 'string') return fallback;
  const trimmed = val.trim();
  return /^#[0-9A-Fa-f]{6}$/.test(trimmed) ? trimmed.toUpperCase() : fallback;
}

export function sanitizeAssetUrl(val: unknown, allowVideo = false): string {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (!trimmed) return '';
  if (/^\/api\/public\/media\/\d+(\?v=\d+)?$/.test(trimmed)) return trimmed;
  if (trimmed.startsWith('/src/assets/')) return trimmed;
  if (/^\/assets\/[A-Za-z0-9_.\-/]+$/.test(trimmed) && !trimmed.includes('..')) return trimmed;
  if (/^https?:\/\//i.test(trimmed)) return trimmed.slice(0, 1200);
  if (/^data:image\/(png|jpeg|jpg|webp|x-icon|vnd\.microsoft\.icon);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    if (trimmed.length > 1_200_000) {
      throw new Error('Inline image exceeds size limit. Upload via the Media Library instead.');
    }
    return trimmed;
  }
  if (allowVideo && /^data:video\/(mp4|webm);base64,[A-Za-z0-9+/=]+$/i.test(trimmed)) {
    throw new Error('Upload video files directly via the Media Library uploader.');
  }
  throw new Error('Unsupported or unsafe media URL.');
}

function clampPct(val: unknown, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(100, Math.round(num)));
}

const ALLOWED_DISPLAY_FONTS: DisplayFontOption[] = [
  'Barlow Condensed',
  'Oswald',
  'Outfit',
  'Playfair Display',
  'Plus Jakarta Sans',
];

const ALLOWED_BODY_FONTS: BodyFontOption[] = [
  'Plus Jakarta Sans',
  'Manrope',
  'DM Sans',
  'Lora',
  'Public Sans',
];

const ALLOWED_RADIUS_PRESETS: UiRadiusPreset[] = ['sharp', 'balanced', 'rounded'];

export function sanitizeBrandingConfig(input: unknown): BrandingConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<BrandingConfig>;
  const scaleNum = Number(raw.fontScalePct);
  const fontScalePct = Number.isFinite(scaleNum)
    ? Math.max(85, Math.min(125, Math.round(scaleNum)))
    : DEFAULT_BRANDING_CONFIG.fontScalePct;

  const displayFont: DisplayFontOption = ALLOWED_DISPLAY_FONTS.includes(
    raw.displayFont as DisplayFontOption
  )
    ? (raw.displayFont as DisplayFontOption)
    : DEFAULT_BRANDING_CONFIG.displayFont;

  const bodyFont: BodyFontOption = ALLOWED_BODY_FONTS.includes(raw.bodyFont as BodyFontOption)
    ? (raw.bodyFont as BodyFontOption)
    : DEFAULT_BRANDING_CONFIG.bodyFont;

  const uiRadiusPreset: UiRadiusPreset = ALLOWED_RADIUS_PRESETS.includes(
    raw.uiRadiusPreset as UiRadiusPreset
  )
    ? (raw.uiRadiusPreset as UiRadiusPreset)
    : DEFAULT_BRANDING_CONFIG.uiRadiusPreset;

  return {
    leagueName:
      typeof raw.leagueName === 'string' && raw.leagueName.trim()
        ? raw.leagueName.trim().slice(0, 80)
        : DEFAULT_BRANDING_CONFIG.leagueName,
    tagline:
      typeof raw.tagline === 'string'
        ? raw.tagline.trim().slice(0, 140)
        : DEFAULT_BRANDING_CONFIG.tagline,
    logoUrl: sanitizeAssetUrl(raw.logoUrl ?? ''),
    logoLightUrl: sanitizeAssetUrl(raw.logoLightUrl ?? ''),
    logoDarkUrl: sanitizeAssetUrl(raw.logoDarkUrl ?? ''),
    appIconUrl: sanitizeAssetUrl(raw.appIconUrl ?? ''),
    faviconUrl: sanitizeAssetUrl(raw.faviconUrl ?? ''),
    primaryBg: sanitizeHexColor(raw.primaryBg, DEFAULT_BRANDING_CONFIG.primaryBg),
    secondaryBg: sanitizeHexColor(raw.secondaryBg, DEFAULT_BRANDING_CONFIG.secondaryBg),
    accentColor: sanitizeHexColor(raw.accentColor, DEFAULT_BRANDING_CONFIG.accentColor),
    highlightColor: sanitizeHexColor(raw.highlightColor, DEFAULT_BRANDING_CONFIG.highlightColor),
    textPrimaryColor: sanitizeHexColor(raw.textPrimaryColor, DEFAULT_BRANDING_CONFIG.textPrimaryColor),
    textSecondaryColor: sanitizeHexColor(raw.textSecondaryColor, DEFAULT_BRANDING_CONFIG.textSecondaryColor),
    displayFont,
    bodyFont,
    fontScalePct,
    uiRadiusPreset,
    homepageBannerUrl: sanitizeAssetUrl(raw.homepageBannerUrl ?? ''),
    homepageBannerTitle:
      typeof raw.homepageBannerTitle === 'string'
        ? raw.homepageBannerTitle.trim().slice(0, 140)
        : DEFAULT_BRANDING_CONFIG.homepageBannerTitle,
    homepageBannerEnabled: Boolean(raw.homepageBannerEnabled),
    footerBrandText:
      typeof raw.footerBrandText === 'string' && raw.footerBrandText.trim()
        ? raw.footerBrandText.trim().slice(0, 80)
        : DEFAULT_BRANDING_CONFIG.footerBrandText,
    footerTagline:
      typeof raw.footerTagline === 'string'
        ? raw.footerTagline.trim().slice(0, 220)
        : DEFAULT_BRANDING_CONFIG.footerTagline,
    footerCopyright:
      typeof raw.footerCopyright === 'string'
        ? raw.footerCopyright.trim().slice(0, 220)
        : DEFAULT_BRANDING_CONFIG.footerCopyright,
  };
}

export function sanitizeHeroConfig(input: unknown): HeroConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<HeroConfig>;
  const bgType = ['slideshow', 'image', 'video', 'animated_scene'].includes(String(raw.backgroundType))
    ? (String(raw.backgroundType) as HeroConfig['backgroundType'])
    : DEFAULT_HERO_CONFIG.backgroundType;

  const fx = (raw.effects && typeof raw.effects === 'object' ? raw.effects : {}) as Partial<HeroConfig['effects']>;
  const rawSlideshow = (raw.slideshow && typeof raw.slideshow === 'object'
    ? raw.slideshow
    : {}) as Partial<HeroConfig['slideshow']>;

  const transitionEffect: HeroTransitionEffect = ['crossfade', 'zoom_fade', 'slide_fade'].includes(
    String(rawSlideshow.transitionEffect)
  )
    ? (String(rawSlideshow.transitionEffect) as HeroTransitionEffect)
    : DEFAULT_HERO_CONFIG.slideshow.transitionEffect;

  const intervalNum = Number(rawSlideshow.intervalSeconds);
  const intervalSeconds = Number.isFinite(intervalNum)
    ? Math.max(3, Math.min(20, Math.round(intervalNum)))
    : DEFAULT_HERO_CONFIG.slideshow.intervalSeconds;

  const durationNum = Number(rawSlideshow.transitionDurationMs);
  const transitionDurationMs = Number.isFinite(durationNum)
    ? Math.max(300, Math.min(2500, Math.round(durationNum / 50) * 50))
    : DEFAULT_HERO_CONFIG.slideshow.transitionDurationMs;

  let slides: HeroSlideItem[] = DEFAULT_HERO_SLIDES;
  if (Array.isArray(rawSlideshow.slides)) {
    const cleaned: HeroSlideItem[] = [];
    const seenIds = new Set<string>();
    for (let i = 0; i < Math.min(rawSlideshow.slides.length, 24); i++) {
      const item = rawSlideshow.slides[i];
      if (!item || typeof item !== 'object') continue;
      const safeImageUrl = sanitizeAssetUrl(item.imageUrl ?? '');
      if (!safeImageUrl) continue;
      const safeMobileUrl = item.mobileImageUrl ? sanitizeAssetUrl(item.mobileImageUrl) : '';
      const baseId = typeof item.id === 'string' && item.id.trim() ? item.id.trim().slice(0, 56) : `slide-${i + 1}`;
      let uniqueId = baseId;
      let suffix = 2;
      while (seenIds.has(uniqueId)) {
        uniqueId = `${baseId}-${suffix++}`;
      }
      seenIds.add(uniqueId);
      cleaned.push({
        id: uniqueId,
        imageUrl: safeImageUrl,
        ...(safeMobileUrl ? { mobileImageUrl: safeMobileUrl } : {}),
        title: typeof item.title === 'string' ? item.title.trim().slice(0, 120) : 'ITEX League Highlight',
        category: typeof item.category === 'string' ? item.category.trim().slice(0, 80) : 'Matchday Highlights',
        enabled: item.enabled !== undefined ? Boolean(item.enabled) : true,
      });
    }
    slides = cleaned;
  }

  let categories: string[] = [...(DEFAULT_HERO_CONFIG.slideshow.categories ?? [])];
  if (Array.isArray(rawSlideshow.categories)) {
    const seenCats = new Set<string>();
    const cleanedCats: string[] = [];
    for (const c of rawSlideshow.categories) {
      if (typeof c !== 'string') continue;
      const clean = c.trim().slice(0, 80);
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seenCats.has(key)) continue;
      seenCats.add(key);
      cleanedCats.push(clean);
      if (cleanedCats.length >= 40) break;
    }
    categories = cleanedCats;
  }

  return {
    backgroundType: bgType,
    activeImageUrl: sanitizeAssetUrl(raw.activeImageUrl ?? DEFAULT_HERO_CONFIG.activeImageUrl),
    activeVideoUrl: sanitizeAssetUrl(raw.activeVideoUrl ?? '', true),
    mobileBackgroundUrl: sanitizeAssetUrl(raw.mobileBackgroundUrl ?? DEFAULT_HERO_CONFIG.mobileBackgroundUrl),
    staticFallbackUrl: sanitizeAssetUrl(raw.staticFallbackUrl ?? DEFAULT_HERO_CONFIG.staticFallbackUrl),
    useStaticOnMobile: Boolean(raw.useStaticOnMobile),
    slideshow: {
      autoRotate:
        rawSlideshow.autoRotate !== undefined
          ? Boolean(rawSlideshow.autoRotate)
          : DEFAULT_HERO_CONFIG.slideshow.autoRotate,
      intervalSeconds,
      transitionEffect,
      transitionDurationMs,
      showSlideIndicators:
        rawSlideshow.showSlideIndicators !== undefined
          ? Boolean(rawSlideshow.showSlideIndicators)
          : DEFAULT_HERO_CONFIG.slideshow.showSlideIndicators,
      categories,
      slides,
    },
    effects: {
      stadiumLights: fx.stadiumLights !== undefined ? Boolean(fx.stadiumLights) : true,
      movingBall: Boolean(fx.movingBall),
      cinematicZoom: fx.cinematicZoom !== undefined ? Boolean(fx.cinematicZoom) : true,
      floatingParticles: fx.floatingParticles !== undefined ? Boolean(fx.floatingParticles) : true,
      actionOverlay: Boolean(fx.actionOverlay),
    },
    animationIntensity: clampPct(raw.animationIntensity, DEFAULT_HERO_CONFIG.animationIntensity),
    animationSpeed: clampPct(raw.animationSpeed, DEFAULT_HERO_CONFIG.animationSpeed),
    brightness: Math.max(25, Math.min(140, Number(raw.brightness) || DEFAULT_HERO_CONFIG.brightness)),
    darkOverlayOpacity: clampPct(raw.darkOverlayOpacity, DEFAULT_HERO_CONFIG.darkOverlayOpacity),
  };
}

export function sanitizeContentConfig(input: unknown): ContentConfig {
  const raw = (input && typeof input === 'object' ? input : {}) as Partial<ContentConfig>;
  const nav = (raw.navLabels && typeof raw.navLabels === 'object' ? raw.navLabels : {}) as Partial<
    ContentConfig['navLabels']
  >;
  const sec = (raw.sections && typeof raw.sections === 'object' ? raw.sections : {}) as Partial<
    ContentConfig['sections']
  >;
  const titles = (raw.sectionTitles && typeof raw.sectionTitles === 'object' ? raw.sectionTitles : {}) as Partial<
    ContentConfig['sectionTitles']
  >;

  const safeStr = (val: unknown, fallback: string, max = 200) =>
    typeof val === 'string' && val.trim() ? val.trim().slice(0, max) : fallback;

  const allowedPaths = ['/', '/fixtures', '/results', '/table', '/teams', '/stats', '/news', '/seasons'];

  return {
    heroEyebrow: typeof raw.heroEyebrow === 'string' ? raw.heroEyebrow.trim().slice(0, 80) : DEFAULT_CONTENT_CONFIG.heroEyebrow,
    heroHeading: safeStr(raw.heroHeading, DEFAULT_CONTENT_CONFIG.heroHeading, 90),
    heroSubheading: typeof raw.heroSubheading === 'string' ? raw.heroSubheading.trim().slice(0, 140) : DEFAULT_CONTENT_CONFIG.heroSubheading,
    heroDescription: typeof raw.heroDescription === 'string' ? raw.heroDescription.trim().slice(0, 320) : DEFAULT_CONTENT_CONFIG.heroDescription,
    primaryCtaLabel: safeStr(raw.primaryCtaLabel, DEFAULT_CONTENT_CONFIG.primaryCtaLabel, 40),
    secondaryCtaLabel: safeStr(raw.secondaryCtaLabel, DEFAULT_CONTENT_CONFIG.secondaryCtaLabel, 40),
    tournamentDescription:
      typeof raw.tournamentDescription === 'string'
        ? raw.tournamentDescription.trim().slice(0, 600)
        : DEFAULT_CONTENT_CONFIG.tournamentDescription,
    contactEmail: typeof raw.contactEmail === 'string' ? raw.contactEmail.trim().slice(0, 120) : DEFAULT_CONTENT_CONFIG.contactEmail,
    contactPhone: typeof raw.contactPhone === 'string' ? raw.contactPhone.trim().slice(0, 50) : DEFAULT_CONTENT_CONFIG.contactPhone,
    contactAddress: typeof raw.contactAddress === 'string' ? raw.contactAddress.trim().slice(0, 160) : DEFAULT_CONTENT_CONFIG.contactAddress,
    promoBannerEnabled: Boolean(raw.promoBannerEnabled),
    promoBannerText: typeof raw.promoBannerText === 'string' ? raw.promoBannerText.trim().slice(0, 220) : DEFAULT_CONTENT_CONFIG.promoBannerText,
    promoBannerCtaLabel: safeStr(raw.promoBannerCtaLabel, DEFAULT_CONTENT_CONFIG.promoBannerCtaLabel, 40),
    promoBannerCtaPath:
      typeof raw.promoBannerCtaPath === 'string' && allowedPaths.includes(raw.promoBannerCtaPath)
        ? raw.promoBannerCtaPath
        : '/fixtures',
    promoBannerImageUrl: sanitizeAssetUrl(raw.promoBannerImageUrl ?? ''),
    featuredTeamIds: Array.isArray(raw.featuredTeamIds)
      ? Array.from(new Set(raw.featuredTeamIds.map(Number).filter((n) => Number.isInteger(n) && n > 0)))
      : [],
    navLabels: {
      home: safeStr(nav.home, DEFAULT_CONTENT_CONFIG.navLabels.home, 24),
      fixtures: safeStr(nav.fixtures, DEFAULT_CONTENT_CONFIG.navLabels.fixtures, 24),
      results: safeStr(nav.results, DEFAULT_CONTENT_CONFIG.navLabels.results, 24),
      table: safeStr(nav.table, DEFAULT_CONTENT_CONFIG.navLabels.table, 24),
      teams: safeStr(nav.teams, DEFAULT_CONTENT_CONFIG.navLabels.teams, 24),
      stats: safeStr(nav.stats, DEFAULT_CONTENT_CONFIG.navLabels.stats, 24),
      news: safeStr(nav.news, DEFAULT_CONTENT_CONFIG.navLabels.news, 24),
      seasons: safeStr(nav.seasons, DEFAULT_CONTENT_CONFIG.navLabels.seasons, 24),
    },
    sections: {
      showSummaryStats: sec.showSummaryStats !== undefined ? Boolean(sec.showSummaryStats) : true,
      showLatestResults: sec.showLatestResults !== undefined ? Boolean(sec.showLatestResults) : true,
      showUpcomingFixtures: sec.showUpcomingFixtures !== undefined ? Boolean(sec.showUpcomingFixtures) : true,
      showTopStandings: sec.showTopStandings !== undefined ? Boolean(sec.showTopStandings) : true,
      showTopScorers: sec.showTopScorers !== undefined ? Boolean(sec.showTopScorers) : true,
      showFeaturedTeams: sec.showFeaturedTeams !== undefined ? Boolean(sec.showFeaturedTeams) : true,
      showRecentNews: sec.showRecentNews !== undefined ? Boolean(sec.showRecentNews) : true,
      showPromoBanner: Boolean(sec.showPromoBanner),
    },
    sectionTitles: {
      latestResults: safeStr(titles.latestResults, DEFAULT_CONTENT_CONFIG.sectionTitles.latestResults, 60),
      upcomingFixtures: safeStr(titles.upcomingFixtures, DEFAULT_CONTENT_CONFIG.sectionTitles.upcomingFixtures, 60),
      topStandings: safeStr(titles.topStandings, DEFAULT_CONTENT_CONFIG.sectionTitles.topStandings, 60),
      topScorers: safeStr(titles.topScorers, DEFAULT_CONTENT_CONFIG.sectionTitles.topScorers, 60),
      featuredTeams: safeStr(titles.featuredTeams, DEFAULT_CONTENT_CONFIG.sectionTitles.featuredTeams, 60),
      recentNews: safeStr(titles.recentNews, DEFAULT_CONTENT_CONFIG.sectionTitles.recentNews, 60),
    },
  };
}

export async function getPublishedSiteConfigBundle(): Promise<SiteConfigBundle> {
  const rows = await db.select().from(siteConfigs);
  const byKey = new Map(rows.map((r) => [r.key, r]));

  return {
    branding: mergeSiteConfig(DEFAULT_BRANDING_CONFIG, byKey.get('branding')?.publishedJson),
    hero: mergeSiteConfig(DEFAULT_HERO_CONFIG, byKey.get('hero')?.publishedJson),
    content: mergeSiteConfig(DEFAULT_CONTENT_CONFIG, byKey.get('content')?.publishedJson),
  };
}

export async function getAdminSiteConfigs(): Promise<{
  branding: SiteConfigAdminEntry<BrandingConfig>;
  hero: SiteConfigAdminEntry<HeroConfig>;
  content: SiteConfigAdminEntry<ContentConfig>;
}> {
  const rows = await db.select().from(siteConfigs);
  const byKey = new Map(rows.map((r) => [r.key, r]));

  function buildEntry<T extends object>(
    key: SiteConfigKey,
    defaults: T
  ): SiteConfigAdminEntry<T> {
    const row = byKey.get(key);
    const draft = mergeSiteConfig(defaults, row?.draftJson);
    const published = mergeSiteConfig(defaults, row?.publishedJson);
    return {
      key,
      draft,
      published,
      hasPrevious: Boolean(row?.previousPublishedJson),
      hasUnpublishedChanges: JSON.stringify(draft) !== JSON.stringify(published),
      updatedByEmail: row?.updatedByEmail ?? 'system',
      draftUpdatedAt: (row?.draftUpdatedAt ?? new Date()).toISOString(),
      publishedAt: (row?.publishedAt ?? new Date()).toISOString(),
    };
  }

  return {
    branding: buildEntry('branding', DEFAULT_BRANDING_CONFIG),
    hero: buildEntry('hero', DEFAULT_HERO_CONFIG),
    content: buildEntry('content', DEFAULT_CONTENT_CONFIG),
  };
}

export async function ensureSiteConfigRow(key: SiteConfigKey) {
  const defaults =
    key === 'branding'
      ? DEFAULT_BRANDING_CONFIG
      : key === 'hero'
        ? DEFAULT_HERO_CONFIG
        : DEFAULT_CONTENT_CONFIG;
  const json = JSON.stringify(defaults);
  await db
    .insert(siteConfigs)
    .values({
      key,
      draftJson: json,
      publishedJson: json,
      previousPublishedJson: '',
      updatedByEmail: 'system',
    })
    .onConflictDoNothing();
  const [row] = await db.select().from(siteConfigs).where(eq(siteConfigs.key, key)).limit(1);
  return row;
}

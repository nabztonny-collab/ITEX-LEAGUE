import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { ItexLogo } from './TeamBadge.tsx';
import { DEFAULT_HERO_SLIDES } from '../services/siteDefaults.ts';
import type { BrandingConfig, ContentConfig, HeroConfig, HeroSlideItem, Season } from '../types/league.ts';

interface AnimatedHeroProps {
  branding: BrandingConfig;
  hero: HeroConfig;
  content: ContentConfig;
  season?: Season | null;
  seasons?: Season[];
  selectedSeasonId?: number | null;
  onSelectSeason?: (id: number) => void;
  onNavigate?: (path: string) => void;
  compactPreview?: boolean;
}

const PARTICLE_SEEDS = [
  { left: '10%', top: '24%', size: 4, delay: '0s' },
  { left: '22%', top: '68%', size: 3, delay: '1.2s' },
  { left: '38%', top: '32%', size: 5, delay: '0.6s' },
  { left: '55%', top: '74%', size: 4, delay: '2.1s' },
  { left: '68%', top: '22%', size: 3, delay: '1.7s' },
  { left: '79%', top: '58%', size: 5, delay: '0.9s' },
  { left: '89%', top: '34%', size: 4, delay: '2.6s' },
];

const BUILTIN_FALLBACK_IMAGE = '/assets/hero/itex_stadium_hero_1797172074292.jpg';

function toFastHeroUrl(rawUrl: string | undefined, targetWidth: 720 | 960): string {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return BUILTIN_FALLBACK_IMAGE;
  // Transparently map legacy /src/assets/images/<file>.jpg paths to our progressive compressed /assets/hero/<file>.jpg assets
  if (trimmed.startsWith('/src/assets/images/')) {
    const fileName = trimmed.slice('/src/assets/images/'.length);
    if (fileName && !fileName.includes('..') && !fileName.includes('/')) {
      return `/assets/hero/${fileName}`;
    }
  }
  // Request server-side resized progressive JPEG variant for uploaded media assets
  if (trimmed.startsWith('/api/public/media/')) {
    const sep = trimmed.includes('?') ? '&' : '?';
    if (!/[?&]w=/.test(trimmed)) {
      return `${trimmed}${sep}opt=hero&w=${targetWidth}`;
    }
  }
  return trimmed;
}

export function AnimatedHero({
  branding,
  hero,
  content,
  season,
  seasons = [],
  selectedSeasonId,
  onSelectSeason,
  onNavigate,
  compactPreview = false,
}: AnimatedHeroProps) {
  const [reducedMotion, setReducedMotion] = useState(false);
  const [isMobileViewport, setIsMobileViewport] = useState(false);
  const [isSaveData, setIsSaveData] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [failedUrls, setFailedUrls] = useState<Record<string, boolean>>({});
  const [loadedUrls, setLoadedUrls] = useState<Record<string, boolean>>({});

  const [activeIndex, setActiveIndex] = useState(0);
  const [prevIndex, setPrevIndex] = useState<number | null>(null);
  const transitionTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const mqMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
    const mqMobile = window.matchMedia('(max-width: 767px)');

    const check = () => {
      setReducedMotion(mqMotion.matches);
      setIsMobileViewport(mqMobile.matches);
      const navConn = (
        navigator as Navigator & {
          connection?: { saveData?: boolean; effectiveType?: string };
        }
      ).connection;
      const saveData =
        Boolean(navConn?.saveData) ||
        navConn?.effectiveType === '2g' ||
        navConn?.effectiveType === 'slow-2g';
      setIsSaveData(saveData);
    };

    check();
    mqMotion.addEventListener('change', check);
    mqMobile.addEventListener('change', check);
    return () => {
      mqMotion.removeEventListener('change', check);
      mqMobile.removeEventListener('change', check);
    };
  }, []);

  useEffect(() => {
    setVideoFailed(false);
  }, [hero.activeVideoUrl]);

  const slideshow = hero.slideshow;
  const enabledSlides: HeroSlideItem[] = useMemo(() => {
    const rawList = (slideshow?.slides || []).filter((s) => s.enabled && s.imageUrl);
    const list =
      rawList.length > 0
        ? rawList
        : hero.backgroundType === 'slideshow' && !slideshow?.slides?.length
          ? DEFAULT_HERO_SLIDES
          : [];
    const seen = new Set<string>();
    return list.map((item, idx) => {
      const base = (item.id || `slide-${idx + 1}`).trim() || `slide-${idx + 1}`;
      let id = base;
      let counter = 2;
      while (seen.has(id)) {
        id = `${base}-${counter++}`;
      }
      seen.add(id);
      return id === item.id ? item : { ...item, id };
    });
  }, [hero.backgroundType, slideshow?.slides]);

  // Only respect explicit OS reduced-motion or admin's mobile-static toggle; never kill slideshow/animation on slow connections.
  const forceStaticFallback = Boolean(hero.useStaticOnMobile && isMobileViewport);
  const isSlideshowMode =
    hero.backgroundType === 'slideshow' && enabledSlides.length > 0 && !forceStaticFallback;
  const targetHeroWidth: 720 | 960 = isMobileViewport || isSaveData ? 720 : 960;

  const safeActiveIndex = enabledSlides.length > 0 ? activeIndex % enabledSlides.length : 0;
  const safePrevIndex =
    prevIndex !== null && enabledSlides.length > 1 && prevIndex !== safeActiveIndex
      ? prevIndex % enabledSlides.length
      : null;

  const transitionDurationMs = Math.max(300, Math.min(2500, slideshow?.transitionDurationMs || 1100));
  const intervalMs = Math.max(3000, Math.min(20000, (slideshow?.intervalSeconds || 6) * 1000));
  const transitionEffect = slideshow?.transitionEffect || 'crossfade';

  // Trigger slide transitions via a controlled helper
  const advanceSlideTo = (nextIdx: number) => {
    if (enabledSlides.length <= 1) return;
    setActiveIndex((curr) => {
      const normalizedCurr = curr % enabledSlides.length;
      if (nextIdx === normalizedCurr) return curr;
      setPrevIndex(normalizedCurr);
      if (transitionTimerRef.current) {
        window.clearTimeout(transitionTimerRef.current);
      }
      transitionTimerRef.current = window.setTimeout(() => {
        setPrevIndex(null);
      }, transitionDurationMs + 100);
      return nextIdx;
    });
  };

  // Automatic rotation timer
  useEffect(() => {
    if (!isSlideshowMode || slideshow?.autoRotate === false || enabledSlides.length <= 1 || reducedMotion) {
      return;
    }

    const id = window.setInterval(() => {
      setActiveIndex((curr) => {
        const normalizedCurr = curr % enabledSlides.length;
        const next = (normalizedCurr + 1) % enabledSlides.length;
        setPrevIndex(normalizedCurr);
        if (transitionTimerRef.current) {
          window.clearTimeout(transitionTimerRef.current);
        }
        transitionTimerRef.current = window.setTimeout(() => {
          setPrevIndex(null);
        }, transitionDurationMs + 100);
        return next;
      });
    }, intervalMs);

    return () => {
      window.clearInterval(id);
    };
  }, [isSlideshowMode, slideshow?.autoRotate, enabledSlides.length, intervalMs, transitionDurationMs, reducedMotion]);

  useEffect(() => {
    return () => {
      if (transitionTimerRef.current) {
        window.clearTimeout(transitionTimerRef.current);
      }
    };
  }, []);

  const resolveSlideSrc = (slide: HeroSlideItem | undefined): string => {
    if (!slide) {
      return toFastHeroUrl(hero.staticFallbackUrl || hero.activeImageUrl, targetHeroWidth);
    }
    const rawCandidate =
      isMobileViewport && slide.mobileImageUrl ? slide.mobileImageUrl : slide.imageUrl;
    const candidate = toFastHeroUrl(rawCandidate, targetHeroWidth);
    if (failedUrls[candidate]) {
      return toFastHeroUrl(hero.staticFallbackUrl || BUILTIN_FALLBACK_IMAGE, targetHeroWidth);
    }
    return candidate;
  };

  // Warm the Service Worker media cache in the background with all optimized slideshow URLs
  useEffect(() => {
    if (!isSlideshowMode || enabledSlides.length === 0) return;
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
    const urls = Array.from(
      new Set([
        BUILTIN_FALLBACK_IMAGE,
        ...enabledSlides.map((s) =>
          toFastHeroUrl(isMobileViewport && s.mobileImageUrl ? s.mobileImageUrl : s.imageUrl, targetHeroWidth)
        ),
      ])
    ).filter((u) => u.startsWith('/assets/hero/') || u.startsWith('/api/public/media/'));
    if (urls.length === 0) return;
    navigator.serviceWorker.ready
      .then((reg) => {
        reg.active?.postMessage({ type: 'WARM_MEDIA_CACHE', urls });
      })
      .catch(() => {});
  }, [enabledSlides, isMobileViewport, isSlideshowMode, targetHeroWidth]);

  // Preload the next upcoming slide and record loaded URLs so slow connections never flash blank frames
  useEffect(() => {
    if (!isSlideshowMode || enabledSlides.length === 0) return;
    const indicesToPreload =
      enabledSlides.length > 1
        ? [safeActiveIndex, (safeActiveIndex + 1) % enabledSlides.length]
        : [safeActiveIndex];

    for (const idx of indicesToPreload) {
      const slide = enabledSlides[idx];
      const src = resolveSlideSrc(slide);
      if (!src || loadedUrls[src] || failedUrls[src]) continue;
      const preloadImg = new Image();
      preloadImg.referrerPolicy = 'no-referrer';
      preloadImg.decoding = 'async';
      preloadImg.onload = () => {
        setLoadedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
      };
      preloadImg.onerror = () => {
        setFailedUrls((prev) => (prev[src] ? prev : { ...prev, [src]: true }));
      };
      preloadImg.src = src;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isSlideshowMode, enabledSlides, safeActiveIndex, isMobileViewport, targetHeroWidth]);

  const speedFactor = Math.max(0.4, Math.min(2.2, 0.4 + (hero.animationSpeed / 100) * 1.6));
  const zoomDuration = `${Math.round(22 / speedFactor)}s`;
  const lightsDuration = `${Math.round(13 / speedFactor)}s`;
  const ballDuration = `${Math.round(16 / speedFactor)}s`;
  const particleDuration = `${Math.round(8 / speedFactor)}s`;
  const intensity = Math.max(0, Math.min(1, hero.animationIntensity / 100));

  const fallbackImg = toFastHeroUrl(
    (forceStaticFallback && hero.mobileBackgroundUrl) ||
      hero.staticFallbackUrl ||
      enabledSlides[0]?.imageUrl ||
      hero.activeImageUrl ||
      BUILTIN_FALLBACK_IMAGE,
    targetHeroWidth
  );

  const shouldRenderVideo =
    hero.backgroundType === 'video' &&
    Boolean(hero.activeVideoUrl) &&
    !videoFailed &&
    !forceStaticFallback &&
    !isSaveData &&
    !reducedMotion;

  const animationsAllowed = !reducedMotion && intensity > 0;

  const styleVars = {
    '--hero-duration': zoomDuration,
    '--lights-duration': lightsDuration,
    '--ball-duration': ballDuration,
    '--particle-duration': particleDuration,
    '--slide-fade-ms': `${transitionDurationMs}ms`,
    '--slide-zoom-ms': `${intervalMs}ms`,
  } as CSSProperties;

  const accentColor = branding.accentColor || '#1D6FF2';
  const highlightColor = branding.highlightColor || '#F5C518';
  const secondaryBg = branding.secondaryBg || '#0E2242';
  const overlayAlpha = Math.max(0.2, Math.min(0.95, hero.darkOverlayOpacity / 100));

  const currentSlide = enabledSlides[safeActiveIndex];
  const previousSlide = safePrevIndex !== null ? enabledSlides[safePrevIndex] : undefined;

  const incomingTransitionClass = !reducedMotion
    ? hero.effects.cinematicZoom || isSlideshowMode
      ? 'animate-slide-full-zoom'
      : safePrevIndex !== null
        ? `animate-slide-${transitionEffect}`
        : ''
    : '';

  return (
    <section
      style={styleVars}
      className={`relative rounded-2xl overflow-hidden border border-[#1B335C] bg-[#061124] ${
        compactPreview ? 'min-h-[260px]' : 'min-h-[290px] sm:min-h-[320px] md:min-h-[350px]'
      }`}
    >
      {/* Background Visual Layer */}
      <div
        style={{
          filter: `brightness(${hero.brightness}%)`,
          background:
            'radial-gradient(circle at 75% 28%, rgba(29,111,242,0.34), rgba(6,17,36,0.96) 62%, #050E1E 100%)',
        }}
        className="absolute inset-0 overflow-hidden bg-[#061124]"
      >
        {isSlideshowMode ? (
          <>
            {/* Ambient blurred full-bleed backdrop matching active photograph so top-to-bottom framing fills cleanly */}
            <img
              src={currentSlide ? resolveSlideSrc(currentSlide) : BUILTIN_FALLBACK_IMAGE}
              alt=""
              aria-hidden="true"
              loading="eager"
              decoding="async"
              referrerPolicy="no-referrer"
              className="absolute inset-0 z-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
            />
            {previousSlide && (
              <img
                key={`prev-${previousSlide.id}-${safePrevIndex}`}
                src={resolveSlideSrc(previousSlide)}
                alt={previousSlide.title || 'ITEX League football action'}
                referrerPolicy="no-referrer"
                decoding="async"
                className="absolute inset-0 z-[1] w-full h-full object-contain object-center will-change-transform"
              />
            )}
            {currentSlide && (
              <img
                key={`curr-${currentSlide.id}-${safeActiveIndex}`}
                src={resolveSlideSrc(currentSlide)}
                alt={currentSlide.title || 'ITEX League football photography'}
                referrerPolicy="no-referrer"
                loading="eager"
                decoding="async"
                fetchPriority={safeActiveIndex === 0 ? 'high' : 'auto'}
                onLoad={() => {
                  const loadedSrc = resolveSlideSrc(currentSlide);
                  if (loadedSrc && !loadedUrls[loadedSrc]) {
                    setLoadedUrls((prev) => ({ ...prev, [loadedSrc]: true }));
                  }
                }}
                onError={() => {
                  const badUrl = resolveSlideSrc(currentSlide);
                  if (badUrl && !failedUrls[badUrl]) {
                    setFailedUrls((prev) => ({ ...prev, [badUrl]: true }));
                  }
                }}
                className={`absolute inset-0 z-[2] w-full h-full object-contain object-center will-change-transform ${
                  loadedUrls[resolveSlideSrc(currentSlide)] ||
                  resolveSlideSrc(currentSlide) === BUILTIN_FALLBACK_IMAGE
                    ? 'opacity-100'
                    : 'opacity-0'
                } transition-opacity duration-500 ${incomingTransitionClass}`}
              />
            )}
          </>
        ) : shouldRenderVideo ? (
          <video
            key={hero.activeVideoUrl}
            autoPlay
            muted
            loop
            playsInline
            preload="metadata"
            poster={fallbackImg}
            onError={() => setVideoFailed(true)}
            className={`w-full h-full object-cover ${
              animationsAllowed && hero.effects.cinematicZoom ? 'animate-itex-zoom' : ''
            }`}
          >
            <source
              src={hero.activeVideoUrl}
              type={hero.activeVideoUrl.toLowerCase().includes('.webm') ? 'video/webm' : 'video/mp4'}
            />
          </video>
        ) : (
          <>
            <img
              src={
                forceStaticFallback
                  ? fallbackImg
                  : toFastHeroUrl(hero.activeImageUrl || fallbackImg, targetHeroWidth)
              }
              alt=""
              aria-hidden="true"
              referrerPolicy="no-referrer"
              className="absolute inset-0 z-0 w-full h-full object-cover blur-2xl scale-110 opacity-45"
            />
            <img
              src={
                forceStaticFallback
                  ? fallbackImg
                  : toFastHeroUrl(hero.activeImageUrl || fallbackImg, targetHeroWidth)
              }
              alt="ITEX League football stadium arena"
              referrerPolicy="no-referrer"
              loading="eager"
              decoding="async"
              fetchPriority="high"
              className={`relative z-[1] w-full h-full object-contain object-center will-change-transform ${
                animationsAllowed && hero.effects.cinematicZoom ? 'animate-slide-full-zoom' : ''
              }`}
            />
          </>
        )}
      </div>

      {/* Stadium Floodlight Beams */}
      {animationsAllowed && hero.effects.stadiumLights && (
        <div
          aria-hidden="true"
          style={{ opacity: 0.16 + intensity * 0.3 }}
          className="pointer-events-none absolute inset-0 z-[3] overflow-hidden"
        >
          <div
            style={{
              background: `linear-gradient(125deg, transparent 25%, ${accentColor}55 48%, ${highlightColor}22 52%, transparent 72%)`,
            }}
            className="animate-itex-lights absolute -inset-y-16 left-0 w-2/3 blur-2xl"
          />
        </div>
      )}

      {/* Optional Pitch Action Lines Layer */}
      {hero.effects.actionOverlay && (
        <div
          aria-hidden="true"
          style={{ opacity: 0.12 + intensity * 0.22 }}
          className="pointer-events-none absolute inset-0 z-[3]"
        >
          <svg
            viewBox="0 0 800 320"
            preserveAspectRatio="xMidYMid slice"
            className="w-full h-full"
          >
            <circle cx="640" cy="160" r="88" stroke={highlightColor} strokeWidth="2" fill="none" strokeDasharray="8 6" />
            <line x1="552" y1="0" x2="552" y2="320" stroke="#FFFFFF" strokeWidth="1.5" strokeOpacity="0.35" />
          </svg>
        </div>
      )}

      {/* Floating Stadium Particles */}
      {animationsAllowed && hero.effects.floatingParticles && (
        <div
          aria-hidden="true"
          style={{ opacity: 0.22 + intensity * 0.5 }}
          className="pointer-events-none absolute inset-0 z-[3] overflow-hidden"
        >
          {PARTICLE_SEEDS.map((p, i) => (
            <span
              key={i}
              style={{
                left: p.left,
                top: p.top,
                width: `${p.size}px`,
                height: `${p.size}px`,
                animationDelay: p.delay,
                backgroundColor: i % 2 === 0 ? highlightColor : '#FFFFFF',
              }}
              className="animate-itex-particle absolute rounded-full blur-[0.5px]"
            />
          ))}
        </div>
      )}

      {/* Moving Football Crest Accent */}
      {animationsAllowed && hero.effects.movingBall && (
        <div
          aria-hidden="true"
          style={{ opacity: 0.2 + intensity * 0.45 }}
          className="pointer-events-none absolute z-[3] right-6 bottom-6 sm:right-12 sm:bottom-10"
        >
          <svg
            width="64"
            height="64"
            viewBox="0 0 64 64"
            fill="none"
            className="animate-itex-ball"
          >
            <circle cx="32" cy="32" r="26" fill="#FFFFFF" fillOpacity="0.9" stroke="#071428" strokeWidth="3" />
            <polygon points="32,17 42,24 38,36 26,36 22,24" fill="#071428" />
            <path d="M32 6V17M7 25L22 24M57 25L42 24M16 53L26 36M48 53L38 36" stroke="#071428" strokeWidth="2.4" />
          </svg>
        </div>
      )}

      {/* Readability Dark Scrim (always preserves clear contrast for stationary logo & buttons) */}
      <div
        aria-hidden="true"
        style={{
          background: `linear-gradient(90deg, rgba(6,17,36,${Math.min(0.96, overlayAlpha + 0.16)}) 0%, rgba(7,20,40,${overlayAlpha}) 58%, rgba(7,20,40,${Math.max(0.28, overlayAlpha - 0.18)}) 100%)`,
        }}
        className="absolute inset-0 z-[4]"
      />

      {/* Stationary Foreground Content */}
      <div
        className={`relative z-10 p-5 sm:p-8 flex flex-col justify-between gap-6 ${
          compactPreview ? 'min-h-[260px]' : 'min-h-[290px] sm:min-h-[320px] md:min-h-[350px]'
        }`}
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3.5">
            <ItexLogo size={54} branding={branding} />
            <div>
              {content.heroEyebrow && (
                <p className="text-[11px] font-bold uppercase tracking-widest text-slate-200/90">
                  {content.heroEyebrow}
                </p>
              )}
              <h1
                style={{ color: highlightColor }}
                className="font-display text-3xl sm:text-5xl font-extrabold tracking-wide leading-none"
              >
                {content.heroHeading || branding.leagueName}
              </h1>
              <p className="text-xs sm:text-sm font-medium text-white/95 mt-1">
                {content.heroSubheading || branding.tagline}
              </p>
            </div>
          </div>

          {seasons.length > 0 && onSelectSeason && (
            <select
              aria-label="Hero Season Selector"
              value={selectedSeasonId ?? ''}
              onChange={(e) => onSelectSeason(Number(e.target.value))}
              style={{
                borderColor: `${highlightColor}99`,
                color: highlightColor,
              }}
              className="min-h-[42px] bg-[#0A1A36]/90 border font-display text-lg font-bold rounded-xl px-3.5 py-1.5 focus:outline-none"
            >
              {seasons.map((s) => (
                <option key={s.id} value={s.id} className="bg-[#0A1A36] text-white">
                  {s.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
            <div className="max-w-xl">
              <p className="text-xs sm:text-sm text-slate-100 leading-relaxed">
                {content.heroDescription || season?.description || 'Official football competition hub.'}
              </p>
              {season?.isDemo && (
                <p style={{ color: highlightColor }} className="text-[11px] mt-1 font-medium opacity-90">
                  Demonstration Tournament Dataset · Live synchronized database
                </p>
              )}
            </div>

            <div className="flex items-center gap-2.5 shrink-0">
              <button
                type="button"
                onClick={() => onNavigate?.('/fixtures')}
                style={{ backgroundColor: accentColor }}
                className="min-h-[44px] px-4 py-2 rounded-xl hover:opacity-90 text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-opacity"
              >
                {content.primaryCtaLabel || 'View Fixtures'}
              </button>
              <button
                type="button"
                onClick={() => onNavigate?.('/table')}
                style={{ backgroundColor: `${secondaryBg}E6` }}
                className="min-h-[44px] px-4 py-2 rounded-xl border border-[#274B84] hover:border-white text-white text-xs sm:text-sm font-semibold whitespace-nowrap transition-colors"
              >
                {content.secondaryCtaLabel || 'League Table'}
              </button>
            </div>
          </div>

          {isSlideshowMode && slideshow?.showSlideIndicators !== false && enabledSlides.length > 1 && (
            <div className="flex items-center justify-between gap-3 pt-1">
              <span className="text-[11px] font-medium text-slate-300/90 truncate">
                {currentSlide?.category || currentSlide?.title || 'Matchday Highlights'}
              </span>
              <div className="flex items-center gap-1" role="tablist" aria-label="Hero slideshow photographs">
                {enabledSlides.map((slide, idx) => {
                  const isActive = idx === safeActiveIndex;
                  return (
                    <button
                      key={`${slide.id}-${idx}`}
                      type="button"
                      role="tab"
                      aria-selected={isActive}
                      aria-label={`Show slide ${idx + 1}: ${slide.title || slide.category}`}
                      onClick={() => advanceSlideTo(idx)}
                      className="min-h-[28px] px-1 flex items-center justify-center group"
                    >
                      <span
                        style={{
                          backgroundColor: isActive ? highlightColor : 'rgba(255,255,255,0.34)',
                        }}
                        className={`block h-1 rounded-full transition-all ${
                          isActive ? 'w-6' : 'w-2.5 group-hover:w-3.5'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

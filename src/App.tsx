/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { PublicShell } from './components/PublicShell.tsx';
import { NotificationDrawer } from './components/NotificationDrawer.tsx';
import { AppReviewModal } from './components/AppReviewModal.tsx';
import { HomePage } from './pages/public/HomePage.tsx';
import { FixturesPage } from './pages/public/FixturesPage.tsx';
import { ResultsPage } from './pages/public/ResultsPage.tsx';
import { TablePage } from './pages/public/TablePage.tsx';
import { TeamsPage } from './pages/public/TeamsPage.tsx';
import { TeamProfilePage } from './pages/public/TeamProfilePage.tsx';
import { PlayerProfilePage } from './pages/public/PlayerProfilePage.tsx';
import { MatchDetailPage } from './pages/public/MatchDetailPage.tsx';
import { StatsPage } from './pages/public/StatsPage.tsx';
import { NewsPage } from './pages/public/NewsPage.tsx';
import { SeasonsPage } from './pages/public/SeasonsPage.tsx';
import { AdminPortal } from './pages/admin/AdminPortal.tsx';
import { ThemeProvider } from './utils/theme.tsx';
import { DEFAULT_SITE_CONFIG_BUNDLE } from './services/siteDefaults.ts';
import {
  isPhoneNotificationsActive,
  isPushPromptDismissed,
  registerAppServiceWorker,
  seedSwNotifBaseline,
  subscribePhoneNotifications,
  syncExistingPushSubscription,
  warmSwMediaCache,
} from './utils/pushNotifications.ts';
import { safeFetchJson } from './utils/safeFetch.ts';
import { getOrCreateDeviceId } from './utils/deviceId.ts';
import { startActiveUsageTracking } from './utils/appUsageTracker.ts';
import type {
  FixtureItem,
  NewsItem,
  NotificationItem,
  PlayerRanking,
  Season,
  SiteConfigBundle,
  StandingRow,
  TeamSummary,
} from './types/league.ts';

interface HomeDataPayload {
  season: Season | null;
  siteConfig?: SiteConfigBundle;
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
}

export default function App() {
  const [path, setPath] = useState<string>(() => window.location.pathname || '/');
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [vapidPublicKey, setVapidPublicKey] = useState('');
  const [siteConfig, setSiteConfig] = useState<SiteConfigBundle>(() => {
    try {
      const raw = window.localStorage.getItem('itex_cached_site_config');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<SiteConfigBundle>;
        if (parsed && parsed.branding && parsed.hero && parsed.content) {
          return {
            branding: { ...DEFAULT_SITE_CONFIG_BUNDLE.branding, ...parsed.branding },
            hero: {
              ...DEFAULT_SITE_CONFIG_BUNDLE.hero,
              ...parsed.hero,
              effects: { ...DEFAULT_SITE_CONFIG_BUNDLE.hero.effects, ...(parsed.hero.effects || {}) },
              slideshow: parsed.hero.slideshow
                ? { ...DEFAULT_SITE_CONFIG_BUNDLE.hero.slideshow, ...parsed.hero.slideshow }
                : DEFAULT_SITE_CONFIG_BUNDLE.hero.slideshow,
            },
            content: {
              ...DEFAULT_SITE_CONFIG_BUNDLE.content,
              ...parsed.content,
              navLabels: { ...DEFAULT_SITE_CONFIG_BUNDLE.content.navLabels, ...(parsed.content.navLabels || {}) },
              sectionTitles: {
                ...DEFAULT_SITE_CONFIG_BUNDLE.content.sectionTitles,
                ...(parsed.content.sectionTitles || {}),
              },
              sections: { ...DEFAULT_SITE_CONFIG_BUNDLE.content.sections, ...(parsed.content.sections || {}) },
            },
          };
        }
      }
    } catch {
      // ignore invalid cache
    }
    return DEFAULT_SITE_CONFIG_BUNDLE;
  });
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastSeenNotifId, setLastSeenNotifId] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('itex_last_seen_notif_id') || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [notifBaselineSeeded, setNotifBaselineSeeded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('itex_notif_baseline_seeded') === '1';
    } catch {
      return false;
    }
  });
  const [newsMeta, setNewsMeta] = useState<Array<{ id: number; publishedAt: string | null; createdAt: string }>>([]);
  const [lastSeenNewsId, setLastSeenNewsId] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('itex_last_seen_news_id') || '0');
      return Number.isFinite(saved) ? saved : 0;
    } catch {
      return 0;
    }
  });
  const [newsBaselineSeeded, setNewsBaselineSeeded] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('itex_news_baseline_seeded') === '1';
    } catch {
      return false;
    }
  });
  const [pushBannerVisible, setPushBannerVisible] = useState<boolean>(() => {
    try {
      if (typeof window === 'undefined') return false;
      if (isPushPromptDismissed()) return false;
      if (window.ItexAndroid?.isNativeApp?.()) {
        return !isPhoneNotificationsActive();
      }
      if (!('Notification' in window)) return false;
      return Notification.permission === 'default';
    } catch {
      return false;
    }
  });
  const [pushBannerBusy, setPushBannerBusy] = useState(false);
  const [liveMatchCount, setLiveMatchCount] = useState<number>(0);
  const [syncVersion, setSyncVersion] = useState(0);

  const [homeData, setHomeData] = useState<HomeDataPayload | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [bootError, setBootError] = useState('');
  const [reviewOpen, setReviewOpen] = useState(false);
  const [reviewManualOpen, setReviewManualOpen] = useState(false);
  const [autoReviewPending, setAutoReviewPending] = useState(false);

  const persistSeenNotifId = useCallback((maxId: number) => {
    setLastSeenNotifId((prev) => {
      const next = Math.max(prev, maxId);
      try {
        window.localStorage.setItem('itex_last_seen_notif_id', String(next));
        window.localStorage.setItem('itex_notif_baseline_seeded', '1');
      } catch {
        // ignore storage restrictions
      }
      seedSwNotifBaseline(next);
      return next;
    });
    setNotifBaselineSeeded(true);
  }, []);

  const persistSeenNewsId = useCallback((maxId: number) => {
    setLastSeenNewsId((prev) => {
      const next = Math.max(prev, maxId);
      try {
        window.localStorage.setItem('itex_last_seen_news_id', String(next));
        window.localStorage.setItem('itex_news_baseline_seeded', '1');
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
    setNewsBaselineSeeded(true);
  }, []);

  // Ensure every device has a persistent ID & install timestamp and register SW immediately for fast offline caching.
  useEffect(() => {
    getOrCreateDeviceId();
    void registerAppServiceWorker();
    return startActiveUsageTracking(() => {
      setAutoReviewPending(true);
    });
  }, []);

  useEffect(() => {
    if (!autoReviewPending) return;
    if (path === '/admin' || notifOpen || reviewOpen) return;
    setReviewManualOpen(false);
    setReviewOpen(true);
    setAutoReviewPending(false);
  }, [autoReviewPending, path, notifOpen, reviewOpen]);

  const navigate = useCallback((nextPath: string) => {
    const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    const currentFull = `${window.location.pathname}${window.location.search}`;
    if (currentFull !== clean) {
      const currentDepth = Number((window.history.state as { itexDepth?: number } | null)?.itexDepth || 0);
      window.history.pushState({ itexDepth: currentDepth + 1 }, '', clean);
    }
    const cleanPathname = clean.split('?')[0] || '/';
    setPath(cleanPathname);
    setSyncVersion((v) => v + 1);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const curState = (window.history.state || {}) as { itexDepth?: number };
    if (typeof curState.itexDepth !== 'number') {
      window.history.replaceState({ ...curState, itexDepth: 0 }, '');
    }
    const onPop = () => {
      setPath(window.location.pathname || '/');
      setSyncVersion((v) => v + 1);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  // Dynamically apply published branding colors, document title, favicon, and app icon
  useEffect(() => {
    const { branding } = siteConfig;
    const root = document.documentElement;
    root.style.setProperty('--itex-bg-primary', branding.primaryBg || '#071428');
    root.style.setProperty('--itex-bg-secondary', branding.secondaryBg || '#0E2242');
    root.style.setProperty('--itex-accent', branding.accentColor || '#1D6FF2');
    root.style.setProperty('--itex-highlight', branding.highlightColor || '#F5C518');
    root.style.setProperty('--itex-text-primary', branding.textPrimaryColor || '#FFFFFF');
    root.style.setProperty('--itex-text-secondary', branding.textSecondaryColor || '#CBD5E1');

    const displayFont = branding.displayFont || 'Barlow Condensed';
    const bodyFont = branding.bodyFont || 'Plus Jakarta Sans';
    root.style.setProperty('--font-display', `'${displayFont}', system-ui, sans-serif`);
    root.style.setProperty('--font-sans', `'${bodyFont}', system-ui, sans-serif`);

    const scale = Math.max(0.85, Math.min(1.25, (branding.fontScalePct || 100) / 100));
    root.style.setProperty('--itex-font-scale', String(scale));

    const preset = branding.uiRadiusPreset || 'balanced';
    if (preset === 'sharp') {
      root.style.setProperty('--itex-card-radius', 'clamp(0.35rem, 0.25rem + 0.3vw, 0.5rem)');
      root.style.setProperty('--itex-btn-radius', 'clamp(0.25rem, 0.2rem + 0.2vw, 0.375rem)');
    } else if (preset === 'rounded') {
      root.style.setProperty('--itex-card-radius', 'clamp(1.1rem, 0.85rem + 0.9vw, 1.65rem)');
      root.style.setProperty('--itex-btn-radius', 'clamp(0.75rem, 0.6rem + 0.5vw, 1.1rem)');
    } else {
      root.style.setProperty('--itex-card-radius', 'clamp(0.75rem, 0.5rem + 0.7vw, 1.125rem)');
      root.style.setProperty('--itex-btn-radius', 'clamp(0.5rem, 0.4rem + 0.35vw, 0.75rem)');
    }

    const titleBase = branding.leagueName || 'ITEX LEAGUE';
    const tagline = branding.tagline ? ` · ${branding.tagline}` : '';
    document.title = `${titleBase}${tagline}`;

    const setFaviconHref = (href: string, type = 'image/png') => {
      for (const rel of ['icon', 'shortcut icon'] as const) {
        const nodes = document.querySelectorAll<HTMLLinkElement>(`link[rel="${rel}"]`);
        if (nodes.length === 0) {
          const el = document.createElement('link');
          el.rel = rel;
          el.type = type;
          el.href = href;
          document.head.appendChild(el);
        } else {
          nodes.forEach((el) => {
            el.type = type;
            const sizes = (el.getAttribute('sizes') || '').trim();
            if (href === '/logo-circle.png?v=3' && sizes === '192x192') {
              el.href = '/logo-circle-192.png?v=3';
            } else if (href === '/logo-circle.png?v=3' && sizes === '512x512') {
              el.href = '/logo-circle-512.png?v=3';
            } else {
              el.href = href;
            }
          });
        }
      }
    };

    const rawFavicon = (branding.faviconUrl || '').trim();
    const isDefaultLogo =
      !rawFavicon ||
      rawFavicon.includes('EAL_ITEX_LOGO_438f4501.png') ||
      rawFavicon.includes('favicon-circle.png') ||
      rawFavicon.includes('logo-circle');

    let cancelled = false;
    if (isDefaultLogo) {
      setFaviconHref('/logo-circle.png?v=3', 'image/png');
    } else {
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => {
        if (cancelled) return;
        try {
          const size = 128;
          const canvas = document.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          if (!ctx) {
            setFaviconHref(rawFavicon);
            return;
          }
          ctx.clearRect(0, 0, size, size);
          ctx.save();
          ctx.beginPath();
          ctx.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2);
          ctx.closePath();
          ctx.clip();
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, size, size);
          const iw = img.naturalWidth || size;
          const ih = img.naturalHeight || size;
          const scale = Math.max(size / iw, size / ih);
          const dw = iw * scale;
          const dh = ih * scale;
          ctx.drawImage(img, (size - dw) / 2, (size - dh) / 2, dw, dh);
          ctx.restore();
          ctx.beginPath();
          ctx.arc(size / 2, size / 2, size / 2 - 3, 0, Math.PI * 2);
          ctx.strokeStyle = '#0A2558';
          ctx.lineWidth = 4;
          ctx.stroke();
          setFaviconHref(canvas.toDataURL('image/png'), 'image/png');
        } catch {
          setFaviconHref(rawFavicon);
        }
      };
      img.onerror = () => {
        if (!cancelled) setFaviconHref('/logo-circle.png?v=3', 'image/png');
      };
      img.src = rawFavicon;
    }

    const rawAppIcon = (branding.appIconUrl || '').trim();
    const isDefaultAppIcon =
      !rawAppIcon ||
      rawAppIcon.includes('EAL_ITEX_LOGO_438f4501.png') ||
      rawAppIcon.includes('favicon-circle.png') ||
      rawAppIcon.includes('logo-circle');
    let appleEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
    if (!appleEl) {
      appleEl = document.createElement('link');
      appleEl.rel = 'apple-touch-icon';
      document.head.appendChild(appleEl);
    }
    appleEl.href = isDefaultAppIcon ? '/logo-circle-512.png?v=3' : rawAppIcon;

    return () => {
      cancelled = true;
    };
  }, [siteConfig]);

  // Load bootstrap config (seasons, active season, notifications, VAPID key, siteConfig)
  const fetchBootstrap = useCallback(async () => {
    const data = await safeFetchJson<{
      seasons?: Season[];
      notifications?: NotificationItem[];
      vapidPublicKey?: string;
      siteConfig?: SiteConfigBundle;
      liveMatchCount?: number;
      activeSeasonId?: number | null;
    }>('/api/public/bootstrap', { retries: 2 });
    if (!data) {
      setBootError('Offline');
      return;
    }
    setSeasons(data.seasons || []);
    const loadedNotifs = data.notifications || [];
    setNotifications(loadedNotifs);
    if (loadedNotifs.length > 0) {
      const maxId = Math.max(...loadedNotifs.map((n) => n.id));
      try {
        window.ItexAndroid?.seedLatestNotificationId?.(maxId);
      } catch {
        // ignore bridge error
      }
      // Fresh install: seed baseline to current latest notification so old alerts never flag as unread
      const alreadySeeded = (() => {
        try {
          return window.localStorage.getItem('itex_notif_baseline_seeded') === '1';
        } catch {
          return false;
        }
      })();
      if (!alreadySeeded) {
        persistSeenNotifId(maxId);
      } else {
        seedSwNotifBaseline(maxId);
      }
    } else {
      try {
        if (window.localStorage.getItem('itex_notif_baseline_seeded') !== '1') {
          window.localStorage.setItem('itex_notif_baseline_seeded', '1');
          setNotifBaselineSeeded(true);
          seedSwNotifBaseline(0);
        }
      } catch {
        // ignore
      }
    }
    setVapidPublicKey(data.vapidPublicKey || '');
    if (data.siteConfig) {
      setSiteConfig(data.siteConfig);
      try {
        window.localStorage.setItem('itex_cached_site_config', JSON.stringify(data.siteConfig));
      } catch {
        // ignore storage quota
      }
      warmSwMediaCache([
        data.siteConfig.branding?.logoUrl,
        data.siteConfig.branding?.logoLightUrl,
        data.siteConfig.branding?.logoDarkUrl,
        data.siteConfig.branding?.appIconUrl,
      ]);
    }
    if (typeof data.liveMatchCount === 'number') {
      setLiveMatchCount(data.liveMatchCount);
    }
    setSelectedSeasonId((prev) => prev ?? data.activeSeasonId ?? data.seasons?.[0]?.id ?? null);
    setBootError('');
  }, [persistSeenNotifId]);

  useEffect(() => {
    void fetchBootstrap();
    const controller = new AbortController();
    void safeFetchJson<{ news?: NewsItem[] }>('/api/public/news', { signal: controller.signal }).then((res) => {
      if (controller.signal.aborted || !res?.news) return;
      const mapped = res.news.map((n) => ({
        id: n.id,
        publishedAt: n.publishedAt ?? null,
        createdAt: n.createdAt,
      }));
      setNewsMeta(mapped);
      // Fresh install: seed news baseline to current max ID so past news never flags as unread
      try {
        if (window.localStorage.getItem('itex_news_baseline_seeded') !== '1') {
          const maxNewsId = mapped.length > 0 ? Math.max(...mapped.map((n) => n.id)) : 0;
          persistSeenNewsId(maxNewsId);
        }
      } catch {
        // ignore
      }
    });
    return () => {
      controller.abort();
    };
  }, [fetchBootstrap, persistSeenNewsId, syncVersion]);

  // Automatically mark all published news as read when viewing the News page
  useEffect(() => {
    if (path === '/news' && newsMeta.length > 0) {
      persistSeenNewsId(Math.max(...newsMeta.map((n) => n.id)));
    }
  }, [path, newsMeta, persistSeenNewsId]);

  // Silently keep existing push subscriptions & Android background polling active across restarts
  useEffect(() => {
    if (!vapidPublicKey) return;
    void syncExistingPushSubscription(vapidPublicKey);
    if (isPhoneNotificationsActive()) {
      setPushBannerVisible(false);
    }
  }, [vapidPublicKey]);

  // Automatically mark incoming notifications as read while the drawer is open
  useEffect(() => {
    if (notifOpen && notifications.length > 0) {
      persistSeenNotifId(Math.max(...notifications.map((n) => n.id)));
    }
  }, [notifOpen, notifications, persistSeenNotifId]);

  // Real-time Server-Sent Events synchronization + focus/live polling fallback
  useEffect(() => {
    let es: EventSource | null = null;
    if (typeof EventSource !== 'undefined') {
      try {
        es = new EventSource('/api/public/events');
      } catch {
        es = null;
      }
    }
    const handleSync = () => {
      setSyncVersion((v) => v + 1);
    };
    const handleNotif = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as NotificationItem;
        setNotifications((prev) => [payload, ...prev.filter((n) => n.id !== payload.id)].slice(0, 30));
        if (payload.id) {
          try {
            window.ItexAndroid?.seedLatestNotificationId?.(payload.id);
          } catch {
            // ignore bridge error
          }
        }
        if (window.ItexAndroid?.isNativeApp?.() && isPhoneNotificationsActive()) {
          window.ItexAndroid.showNotification?.(
            payload.title,
            payload.message,
            payload.linkUrl || '/',
            payload.id || Date.now()
          );
        } else if (
          !window.location.pathname.startsWith('/admin') &&
          isPhoneNotificationsActive()
        ) {
          const notifTag = payload.id ? `itex-notif-${payload.id}` : `itex-live-${Date.now()}`;
          const notifOpts: NotificationOptions = {
            body: payload.message,
            icon: '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png',
            badge: '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png',
            tag: notifTag,
            data: { url: payload.linkUrl || '/' },
          };
          if ('serviceWorker' in navigator) {
            navigator.serviceWorker.ready
              .then((reg) => reg.showNotification(payload.title, notifOpts))
              .catch(() => {
                try {
                  new Notification(payload.title, {
                    body: payload.message,
                    icon: '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png',
                    tag: notifTag,
                  });
                } catch {
                  // ignore
                }
              });
          } else {
            try {
              new Notification(payload.title, {
                body: payload.message,
                icon: '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png',
                tag: notifTag,
              });
            } catch {
              // ignore
            }
          }
        }
      } catch {
        // Ignore malformed event
      }
      setSyncVersion((v) => v + 1);
    };
    const onFocusOrVisible = () => {
      if (document.visibilityState === 'visible') {
        setSyncVersion((v) => v + 1);
      }
    };
    es?.addEventListener('sync', handleSync);
    es?.addEventListener('notification', handleNotif);
    window.addEventListener('focus', onFocusOrVisible);
    document.addEventListener('visibilitychange', onFocusOrVisible);
    return () => {
      es?.removeEventListener('sync', handleSync);
      es?.removeEventListener('notification', handleNotif);
      window.removeEventListener('focus', onFocusOrVisible);
      document.removeEventListener('visibilitychange', onFocusOrVisible);
      es?.close();
    };
  }, []);

  // Lightweight polling while matches are live so ended matches clear without page refresh
  useEffect(() => {
    const shouldPoll = liveMatchCount > 0 || path === '/live' || path === '/' || path === '/table';
    if (!shouldPoll) return;
    const ms = liveMatchCount > 0 || path === '/live' ? 10000 : 25000;
    const id = window.setInterval(() => {
      setSyncVersion((v) => v + 1);
    }, ms);
    return () => window.clearInterval(id);
  }, [liveMatchCount, path]);

  // Fetch home data whenever on `/` or selectedSeasonId/syncVersion changes
  useEffect(() => {
    if (path !== '/' || !selectedSeasonId) return;
    const controller = new AbortController();
    setHomeLoading((prev) => (homeData === null || homeData.season?.id !== selectedSeasonId ? true : prev));
    void safeFetchJson<HomeDataPayload>(`/api/public/home?seasonId=${selectedSeasonId}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        setHomeData(res);
        if (res?.siteConfig) {
          setSiteConfig(res.siteConfig);
          try {
            window.localStorage.setItem('itex_cached_site_config', JSON.stringify(res.siteConfig));
          } catch {
            // ignore storage quota
          }
        }
        // Warm offline cache for club badges and top scorer photos so they render instantaneously offline
        warmSwMediaCache([
          ...(res.topStandings || []).map((r) => r.badgeUrl),
          ...(res.featuredTeams || []).map((t) => t.badgeUrl),
          ...(res.topScorers || []).flatMap((p) => [p.badgeUrl, p.playerPhotoUrl]),
        ]);
      })
      .finally(() => {
        if (!controller.signal.aborted) setHomeLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [path, selectedSeasonId, syncVersion]);

  // Dismiss the persistent frame-0 #itex-boot-splash seamlessly (350ms alpha fade) once the app is ready.
  useEffect(() => {
    const isAdminRoute = path === '/admin' || path.startsWith('/admin/');
    const isReady =
      isAdminRoute ||
      (path === '/' ? !homeLoading || Boolean(bootError) : selectedSeasonId !== null || Boolean(bootError));
    if (!isReady) return;
    const splashEl = document.getElementById('itex-boot-splash');
    if (!splashEl || splashEl.dataset.dismissed === '1') return;
    splashEl.dataset.dismissed = '1';
    splashEl.classList.add('itex-boot-splash-hidden');
    window.setTimeout(() => {
      splashEl.remove();
    }, 380);
  }, [path, homeLoading, selectedSeasonId, bootError]);

  // Completely separate Admin Portal route
  if (path === '/admin' || path.startsWith('/admin/')) {
    return (
      <AdminPortal
        onExitAdmin={() => navigate('/')}
        syncVersion={syncVersion}
        branding={siteConfig.branding}
      />
    );
  }

  const unreadCount =
    notifOpen || !notifBaselineSeeded
      ? 0
      : notifications.filter((n) => n.id > lastSeenNotifId).length;
  const unreadNewsCount = (() => {
    if (path === '/news' || newsMeta.length === 0 || !newsBaselineSeeded) return 0;
    return newsMeta.filter((n) => n.id > lastSeenNewsId).length;
  })();
  const openNotifications = () => {
    setNotifOpen(true);
    if (notifications.length > 0) {
      persistSeenNotifId(Math.max(...notifications.map((n) => n.id)));
    }
  };
  const closeNotifications = () => {
    if (notifications.length > 0) {
      persistSeenNotifId(Math.max(...notifications.map((n) => n.id)));
    }
    setNotifOpen(false);
  };

  const handleEnablePhonePushBanner = async () => {
    setPushBannerBusy(true);
    try {
      const res = await subscribePhoneNotifications(vapidPublicKey);
      if (res.ok) {
        setPushBannerVisible(false);
      }
    } finally {
      setPushBannerBusy(false);
    }
  };

  const dismissPhonePushBanner = () => {
    setPushBannerVisible(false);
    try {
      window.localStorage.setItem('itex_push_prompt_dismissed', '1');
    } catch {
      // ignore
    }
  };

  // Match, Team, or Player detail IDs
  const matchMatch = path.match(/^\/match\/(\d+)/);
  const teamMatch = path.match(/^\/team\/(\d+)/);
  const playerMatch = path.match(/^\/player\/(\d+)/);

  const pageMeta = (() => {
    const labels = siteConfig.content.navLabels;
    if (path === '/fixtures') return { title: labels.fixtures || 'Fixtures', showBack: false };
    if (path === '/live') return { title: 'Live Matches', showBack: false };
    if (path === '/results') return { title: labels.results || 'Results', showBack: false };
    if (path === '/table') return { title: labels.table || 'League Table', showBack: false };
    if (path === '/teams') return { title: labels.teams || 'Teams', showBack: false };
    if (path === '/stats') return { title: labels.stats || 'Statistics Centre', showBack: false };
    if (path === '/news') return { title: labels.news || 'News & Announcements', showBack: false };
    if (path === '/seasons') return { title: labels.seasons || 'Seasons Archive', showBack: false };
    if (matchMatch) return { title: 'Match Details', showBack: true };
    if (teamMatch) return { title: 'Team Profile', showBack: true };
    if (playerMatch) return { title: 'Player Profile', showBack: true };
    return { title: siteConfig.branding.leagueName || 'ITEX LEAGUE', showBack: false };
  })();

  const handleBack = () => {
    const depth = Number((window.history.state as { itexDepth?: number } | null)?.itexDepth || 0);
    if (depth > 0) {
      window.history.back();
      return;
    }
    if (matchMatch) navigate('/fixtures');
    else if (teamMatch) navigate('/teams');
    else if (playerMatch) navigate('/teams');
    else navigate('/');
  };

  return (
    <ThemeProvider>
      <PublicShell
        currentPath={path}
        pageTitle={pageMeta.title}
        showBack={pageMeta.showBack}
        onBack={handleBack}
        onNavigate={navigate}
        seasons={seasons}
        selectedSeasonId={selectedSeasonId}
        onSelectSeason={(id) => setSelectedSeasonId(id)}
        unreadCount={unreadCount}
        unreadNewsCount={unreadNewsCount}
        liveCount={liveMatchCount}
        onOpenNotifications={openNotifications}
        onOpenReview={() => {
          setReviewManualOpen(true);
          setReviewOpen(true);
        }}
        siteConfig={siteConfig}
      >
        {bootError && (
          <div className="flex justify-center px-4 pt-3">
            <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-red-950/85 border border-red-700/80 text-red-100 text-xs font-semibold shadow-sm">
              <span className="w-1.5 h-1.5 rounded-full bg-red-400" />
              <span>{bootError}</span>
            </div>
          </div>
        )}

        {pushBannerVisible && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-3">
            <div className="rounded-xl bg-[#0D2B6B] dark:bg-[#0E2242] border border-[#1D6FF2]/60 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-white shadow-xs">
              <div className="text-xs sm:text-sm">
                <span className="font-bold text-[#F5C518]">Live Phone Alerts:</span>{' '}
                <span>Allow ITEX League to send goals, kickoffs &amp; results directly to your phone notification bar.</span>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={dismissPhonePushBanner}
                  className="px-2.5 py-1.5 rounded-lg text-xs font-semibold text-slate-300 hover:text-white"
                >
                  Not now
                </button>
                <button
                  type="button"
                  disabled={pushBannerBusy}
                  onClick={() => void handleEnablePhonePushBanner()}
                  className="px-3.5 py-1.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold disabled:opacity-60"
                >
                  {pushBannerBusy ? 'Enabling...' : 'Allow Notifications'}
                </button>
              </div>
            </div>
          </div>
        )}

        {path === '/' && (
          <HomePage
            data={homeData}
            loading={homeLoading}
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            siteConfig={siteConfig}
          />
        )}

        {(path === '/fixtures' || path === '/live') && (
          <FixturesPage
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
            initialStatus={path === '/live' ? 'live' : 'all'}
          />
        )}

        {path === '/results' && (
          <ResultsPage
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {path === '/table' && (
          <TablePage
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {path === '/teams' && (
          <TeamsPage
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {teamMatch && (
          <TeamProfilePage
            teamId={Number(teamMatch[1])}
            selectedSeasonId={selectedSeasonId}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {playerMatch && (
          <PlayerProfilePage
            playerId={Number(playerMatch[1])}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {matchMatch && (
          <MatchDetailPage
            matchId={Number(matchMatch[1])}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {path === '/stats' && (
          <StatsPage
            seasons={seasons}
            selectedSeasonId={selectedSeasonId}
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}

        {path === '/news' && <NewsPage syncVersion={syncVersion} />}

        {path === '/seasons' && (
          <SeasonsPage
            onSelectSeason={(id) => setSelectedSeasonId(id)}
            onNavigate={navigate}
            syncVersion={syncVersion}
          />
        )}
      </PublicShell>

      <NotificationDrawer
        open={notifOpen}
        onClose={closeNotifications}
        notifications={notifications}
        vapidPublicKey={vapidPublicKey}
        onNavigate={navigate}
        onPushStatusChange={(enabled) => {
          if (enabled) setPushBannerVisible(false);
        }}
      />

      <AppReviewModal
        open={reviewOpen}
        manualOpen={reviewManualOpen}
        branding={siteConfig.branding}
        onClose={() => {
          setReviewOpen(false);
          setReviewManualOpen(false);
        }}
      />
    </ThemeProvider>
  );
}

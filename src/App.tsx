/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { PublicShell } from './components/PublicShell.tsx';
import { NotificationDrawer } from './components/NotificationDrawer.tsx';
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
import { DEFAULT_SITE_CONFIG_BUNDLE } from './services/siteDefaults.ts';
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
  const [siteConfig, setSiteConfig] = useState<SiteConfigBundle>(DEFAULT_SITE_CONFIG_BUNDLE);
  const [notifOpen, setNotifOpen] = useState(false);
  const [lastSeenNotifId, setLastSeenNotifId] = useState<number>(0);
  const [liveMatchCount, setLiveMatchCount] = useState<number>(0);
  const [syncVersion, setSyncVersion] = useState(0);

  const [homeData, setHomeData] = useState<HomeDataPayload | null>(null);
  const [homeLoading, setHomeLoading] = useState(true);
  const [bootError, setBootError] = useState('');

  const navigate = useCallback((nextPath: string) => {
    const clean = nextPath.startsWith('/') ? nextPath : `/${nextPath}`;
    if (window.location.pathname !== clean) {
      window.history.pushState({}, '', clean);
    }
    setPath(clean);
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
  }, []);

  useEffect(() => {
    const onPop = () => setPath(window.location.pathname || '/');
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

    if (branding.faviconUrl) {
      let iconEl = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!iconEl) {
        iconEl = document.createElement('link');
        iconEl.rel = 'icon';
        document.head.appendChild(iconEl);
      }
      iconEl.href = branding.faviconUrl;
    }

    if (branding.appIconUrl) {
      let appleEl = document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]');
      if (!appleEl) {
        appleEl = document.createElement('link');
        appleEl.rel = 'apple-touch-icon';
        document.head.appendChild(appleEl);
      }
      appleEl.href = branding.appIconUrl;
    }
  }, [siteConfig]);

  // Load bootstrap config (seasons, active season, notifications, VAPID key, siteConfig)
  const fetchBootstrap = useCallback(async () => {
    try {
      const res = await fetch('/api/public/bootstrap');
      if (!res.ok) throw new Error('Bootstrap failed');
      const data = await res.json();
      setSeasons(data.seasons || []);
      setNotifications(data.notifications || []);
      setVapidPublicKey(data.vapidPublicKey || '');
      if (data.siteConfig) {
        setSiteConfig(data.siteConfig);
      }
      if (typeof data.liveMatchCount === 'number') {
        setLiveMatchCount(data.liveMatchCount);
      }
      setSelectedSeasonId((prev) => prev ?? data.activeSeasonId ?? data.seasons?.[0]?.id ?? null);
      setBootError('');
    } catch {
      setBootError('Unable to reach the ITEX League server. Please refresh.');
    }
  }, []);

  useEffect(() => {
    void fetchBootstrap();
  }, [fetchBootstrap, syncVersion]);

  // Real-time Server-Sent Events synchronization across public & admin
  useEffect(() => {
    const es = new EventSource('/api/public/events');
    const handleSync = () => {
      setSyncVersion((v) => v + 1);
    };
    const handleNotif = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as NotificationItem;
        setNotifications((prev) => [payload, ...prev.filter((n) => n.id !== payload.id)].slice(0, 30));
      } catch {
        // Ignore malformed event
      }
      setSyncVersion((v) => v + 1);
    };
    es.addEventListener('sync', handleSync);
    es.addEventListener('notification', handleNotif);
    return () => {
      es.removeEventListener('sync', handleSync);
      es.removeEventListener('notification', handleNotif);
      es.close();
    };
  }, []);

  // Fetch home data whenever on `/` or selectedSeasonId/syncVersion changes
  useEffect(() => {
    if (path !== '/' || !selectedSeasonId) return;
    let cancelled = false;
    setHomeLoading(true);
    fetch(`/api/public/home?seasonId=${selectedSeasonId}`)
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) {
          setHomeData(res);
          if (res?.siteConfig) {
            setSiteConfig(res.siteConfig);
          }
        }
      })
      .finally(() => {
        if (!cancelled) setHomeLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [path, selectedSeasonId, syncVersion]);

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

  const unreadCount = notifications.filter((n) => n.id > lastSeenNotifId).length;
  const openNotifications = () => {
    setNotifOpen(true);
    if (notifications.length > 0) {
      setLastSeenNotifId(Math.max(...notifications.map((n) => n.id)));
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
    if (matchMatch) navigate('/fixtures');
    else if (teamMatch) navigate('/teams');
    else if (playerMatch) navigate('/teams');
    else navigate('/');
  };

  return (
    <>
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
        liveCount={liveMatchCount}
        onOpenNotifications={openNotifications}
        siteConfig={siteConfig}
      >
        {bootError && (
          <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-4">
            <div className="p-3.5 rounded-xl bg-red-950/60 border border-red-700 text-red-200 text-sm">
              {bootError}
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
        onClose={() => setNotifOpen(false)}
        notifications={notifications}
        vapidPublicKey={vapidPublicKey}
        onNavigate={navigate}
      />
    </>
  );
}

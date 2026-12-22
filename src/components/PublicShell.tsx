import { useEffect, useState, type ReactNode } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Calendar,
  ChevronLeft,
  Download,
  History,
  Home,
  Menu,
  Moon,
  Newspaper,
  Radio,
  Smartphone,
  Star,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { ModernTrophyIcon } from './MatchEventIcons.tsx';
import { ItexLogo } from './TeamBadge.tsx';
import type { Season, SiteConfigBundle } from '../types/league.ts';
import { DEFAULT_SITE_CONFIG_BUNDLE } from '../services/siteDefaults.ts';
import { useTheme } from '../utils/theme.tsx';

interface PublicShellProps {
  currentPath: string;
  pageTitle?: string;
  showBack?: boolean;
  onBack?: () => void;
  onNavigate: (path: string) => void;
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  unreadCount: number;
  unreadNewsCount?: number;
  liveCount?: number;
  onOpenNotifications: () => void;
  onOpenReview?: () => void;
  siteConfig?: SiteConfigBundle;
  children: ReactNode;
}

const APK_DOWNLOAD_URL = '/downloads/itex-league.apk?v=2.4.0';
const APK_PROMPT_DISMISSED_KEY = 'itex_apk_prompt_dismissed';

function isInstalledApp(): boolean {
  if (typeof window === 'undefined') return true;
  try {
    if (window.ItexAndroid?.isNativeApp?.()) return true;
  } catch {
    // ignore bridge errors
  }
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent || '' : '';
  if (/ITEXLeagueApp/i.test(ua)) return true;
  if (window.matchMedia?.('(display-mode: standalone)').matches) return true;
  if (window.matchMedia?.('(display-mode: fullscreen)').matches) return true;
  if (typeof navigator !== 'undefined' && (navigator as Navigator & { standalone?: boolean }).standalone === true) {
    return true;
  }
  if (typeof document !== 'undefined' && document.referrer.startsWith('android-app://')) {
    return true;
  }
  return false;
}

export function PublicShell({
  currentPath,
  pageTitle,
  showBack = false,
  onBack,
  onNavigate,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  unreadCount,
  unreadNewsCount = 0,
  liveCount = 0,
  onOpenNotifications,
  onOpenReview,
  siteConfig = DEFAULT_SITE_CONFIG_BUNDLE,
  children,
}: PublicShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => isInstalledApp());
  const [promptDismissed, setPromptDismissed] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true;
    try {
      return window.sessionStorage.getItem(APK_PROMPT_DISMISSED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const { branding, content } = siteConfig;
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';

  useEffect(() => {
    const syncInstalledState = () => setIsInstalled(isInstalledApp());
    syncInstalledState();
    const mq = window.matchMedia?.('(display-mode: standalone)');
    const handleMediaChange = () => syncInstalledState();
    mq?.addEventListener?.('change', handleMediaChange);
    window.addEventListener('appinstalled', syncInstalledState);
    return () => {
      mq?.removeEventListener?.('change', handleMediaChange);
      window.removeEventListener('appinstalled', syncInstalledState);
    };
  }, []);

  const dismissApkPrompt = () => {
    setPromptDismissed(true);
    try {
      window.sessionStorage.setItem(APK_PROMPT_DISMISSED_KEY, '1');
    } catch {
      // ignore storage errors
    }
  };

  const isActive = (prefix: string) => {
    if (prefix === '/') return currentPath === '/';
    return currentPath.startsWith(prefix);
  };

  const navTo = (path: string) => {
    setMoreOpen(false);
    onNavigate(path);
  };

  const navItems = [
    { label: content.navLabels.home || 'Home', path: '/' },
    { label: content.navLabels.fixtures || 'Fixtures', path: '/fixtures' },
    { label: 'Live', path: '/live' },
    { label: content.navLabels.results || 'Results', path: '/results' },
    { label: content.navLabels.table || 'Table', path: '/table' },
    { label: content.navLabels.teams || 'Teams', path: '/teams' },
    { label: content.navLabels.stats || 'Stats', path: '/stats' },
    { label: content.navLabels.news || 'News', path: '/news' },
    { label: content.navLabels.seasons || 'Seasons', path: '/seasons' },
  ];

  return (
    <div
      style={isDark ? { backgroundColor: branding.primaryBg || '#071428' } : undefined}
      className="itex-public-site min-h-screen bg-[#c8cfc9] dark:bg-[#071428] text-slate-900 dark:text-white flex flex-col pb-20 xl:pb-0 transition-colors"
    >
      {/* Desktop / Tablet Header (always keeps Logo, Nav, Season, Theme, Alerts & Menu visible) */}
      <header
        style={isDark ? { backgroundColor: `${branding.primaryBg || '#071428'}F2` } : undefined}
        className="hidden md:block sticky top-0 z-40 w-full bg-white/95 dark:bg-[#071428]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#162C50]"
      >
        <div className="w-full max-w-[1440px] mx-auto px-4 xl:px-6 h-16 flex items-center justify-between gap-3 2xl:gap-5">
          {/* Zone 1: Brand badge + wordmark */}
          <button
            type="button"
            onClick={() => navTo('/')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left group"
          >
            <ItexLogo size={36} branding={branding} variant={isDark ? 'dark' : 'light'} />
            <span
              style={isDark ? { color: branding.highlightColor || '#F5C518' } : undefined}
              className="font-display text-xl 2xl:text-2xl font-extrabold tracking-wide text-[#0A2558] dark:text-[#F5C518] group-hover:text-[#1D6FF2] dark:group-hover:text-white transition-colors"
            >
              {branding.leagueName || 'ITEX LEAGUE'}
            </span>
          </button>

          {/* Zone 2: Inline navigation on full desktop (xl+). Inner w-max mx-auto centers safely without ever clipping the left edge of Home */}
          <nav
            aria-label="Primary Navigation"
            className="hidden xl:block min-w-0 flex-1 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
          >
            <div className="flex items-center gap-0.5 2xl:gap-1.5 mx-auto w-max px-1 text-[13px] 2xl:text-sm font-medium">
              {navItems.map((item) => {
                const isLiveLink = item.path === '/live';
                const isNewsLink = item.path === '/news';
                const hasUnreadNews = isNewsLink && unreadNewsCount > 0;
                const active = isActive(item.path);
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => navTo(item.path)}
                    aria-current={active ? 'page' : undefined}
                    style={
                      active
                        ? { backgroundColor: branding.accentColor || '#1D6FF2' }
                        : undefined
                    }
                    className={`whitespace-nowrap shrink-0 px-2.5 2xl:px-3 py-1.5 rounded-lg transition-colors inline-flex items-center gap-1 ${
                      active
                        ? 'font-bold text-white shadow-sm'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-blue-50 dark:hover:bg-[#13294E] hover:text-[#1D6FF2] dark:hover:text-white'
                    }`}
                  >
                    {isLiveLink && liveCount > 0 && (
                      <Radio className={`w-3.5 h-3.5 animate-pulse ${active ? 'text-white' : 'text-rose-500'}`} />
                    )}
                    <span>{item.label}</span>
                    {isLiveLink && liveCount > 0 && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-tabular inline-flex items-center justify-center animate-pulse ring-1 ring-white/40">
                        {liveCount > 9 ? '9+' : liveCount}
                      </span>
                    )}
                    {hasUnreadNews && (
                      <span
                        aria-label={`${unreadNewsCount} new article${unreadNewsCount === 1 ? '' : 's'}`}
                        className="min-w-[18px] h-[18px] px-1 rounded-full bg-[#F5C518] text-[#071428] text-[10px] font-extrabold font-mono-tabular inline-flex items-center justify-center shadow-xs animate-pulse"
                      >
                        {unreadNewsCount > 9 ? '9+' : unreadNewsCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </nav>

          {/* Zone 3: Season + Theme Toggle + Alerts + Menu (never hidden or clipped in any desktop/fullscreen view) */}
          <div className="flex items-center gap-1.5 xl:gap-2 shrink-0">
            {seasons.length > 0 && (
              <select
                aria-label="Select Season"
                value={selectedSeasonId ?? ''}
                onChange={(e) => onSelectSeason(Number(e.target.value))}
                style={isDark ? { backgroundColor: branding.secondaryBg || '#0E2242' } : undefined}
                className="max-w-[132px] xl:max-w-[168px] truncate bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-xs font-semibold rounded-lg px-2.5 py-2 focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
              >
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              style={isDark ? { backgroundColor: branding.secondaryBg || '#0E2242' } : undefined}
              className="min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-700 dark:text-amber-300 hover:text-[#1D6FF2] dark:hover:text-white hover:border-[#1D6FF2] transition-colors"
            >
              {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={onOpenNotifications}
              aria-label="League alerts"
              title="League alerts"
              style={isDark ? { backgroundColor: branding.secondaryBg || '#0E2242' } : undefined}
              className="relative min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-700 dark:text-slate-200 hover:text-[#1D6FF2] dark:hover:text-white hover:border-[#1D6FF2] transition-colors"
            >
              <Bell className="w-4 h-4" />
              {unreadCount > 0 && (
                <span
                  style={{ backgroundColor: branding.highlightColor || '#F5C518' }}
                  className="absolute -top-1.5 -right-1.5 min-w-[18px] h-[18px] px-1 rounded-full text-[#071428] text-[10px] font-bold flex items-center justify-center"
                >
                  {unreadCount > 9 ? '9+' : unreadCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setMoreOpen(true)}
              aria-label="Open menu"
              title="Open menu"
              style={isDark ? { backgroundColor: branding.secondaryBg || '#0E2242' } : undefined}
              className="min-h-[38px] min-w-[38px] shrink-0 flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-700 dark:text-slate-200 hover:text-[#1D6FF2] dark:hover:text-white hover:border-[#1D6FF2] transition-colors"
            >
              <Menu className="w-4 h-4" />
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Compact Sticky Top Bar (56px) */}
      <header
        style={isDark ? { backgroundColor: `${branding.primaryBg || '#071428'}F2` } : undefined}
        className="md:hidden sticky top-0 z-40 h-14 bg-white/95 dark:bg-[#071428]/95 backdrop-blur-md border-b border-slate-200 dark:border-[#162C50] px-3 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          {showBack && onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-[#0E2242]"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navTo('/')}
              className="flex items-center gap-2 min-h-[44px]"
            >
              <span className="inline-flex items-center justify-center w-[30px] h-[30px] rounded-full overflow-hidden shrink-0">
                <ItexLogo size={30} branding={branding} variant={isDark ? 'dark' : 'light'} />
              </span>
            </button>
          )}
          <span className="font-display text-lg font-extrabold tracking-wide text-slate-900 dark:text-white truncate">
            {pageTitle || branding.leagueName || 'ITEX LEAGUE'}
          </span>
        </div>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-700 dark:text-amber-300 hover:bg-slate-100 dark:hover:bg-[#0E2242]"
          >
            {isDark ? <Sun className="w-5 h-5" /> : <Moon className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="League alerts"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#0E2242]"
          >
            <Bell className="w-5 h-5" />
            {unreadCount > 0 && (
              <span
                style={{ backgroundColor: branding.highlightColor || '#F5C518' }}
                className="absolute top-2 right-2 min-w-[16px] h-[16px] px-1 rounded-full text-[#071428] text-[9px] font-bold flex items-center justify-center"
              >
                {unreadCount > 9 ? '9+' : unreadCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setMoreOpen(true)}
            aria-label="Open menu"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#0E2242]"
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">{children}</main>

      {/* Footer */}
      <footer className="bg-white dark:bg-[#050E1E] border-t border-slate-200 dark:border-[#162C50] mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 pt-8 pb-5 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <ItexLogo size={32} branding={branding} variant={isDark ? 'dark' : 'light'} />
              <span
                style={isDark ? { color: branding.highlightColor || '#F5C518' } : undefined}
                className="font-display text-xl font-extrabold text-[#0A2558] dark:text-[#F5C518]"
              >
                {branding.footerBrandText || branding.leagueName || 'ITEX LEAGUE'}
              </span>
            </div>
            <p className="text-slate-600 dark:text-slate-300 text-xs leading-relaxed">
              {branding.footerTagline || `${branding.tagline} — Official Football Tournament Platform.`}
            </p>
            {(content.contactEmail || content.contactAddress) && (
              <p className="text-slate-500 dark:text-slate-400 text-[11px] mt-2">
                {content.contactEmail}
                {content.contactEmail && content.contactAddress ? ' · ' : ''}
                {content.contactAddress}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-600 dark:text-slate-300">
            <button type="button" onClick={() => navTo('/fixtures')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              {content.navLabels.fixtures || 'Fixtures'} Schedule
            </button>
            <button type="button" onClick={() => navTo('/results')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              Match {content.navLabels.results || 'Results'}
            </button>
            <button type="button" onClick={() => navTo('/table')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              League Standings
            </button>
            <button type="button" onClick={() => navTo('/teams')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              {content.navLabels.teams || 'Teams'} Directory
            </button>
            <button type="button" onClick={() => navTo('/stats')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              Statistics Centre
            </button>
            <button type="button" onClick={() => navTo('/seasons')} className="text-left hover:text-slate-900 dark:hover:text-white py-1">
              {content.navLabels.seasons || 'Seasons'} Archive
            </button>
          </div>
          <div className="flex flex-col items-start md:items-end justify-start gap-2 text-xs text-slate-500 dark:text-slate-400">
            <span className="font-semibold text-slate-700 dark:text-slate-300">Matchday Updates &amp; News</span>
            <button type="button" onClick={() => navTo('/live')} className="hover:text-slate-900 dark:hover:text-white">
              Live Match Centre
            </button>
            <button type="button" onClick={() => navTo('/news')} className="hover:text-slate-900 dark:hover:text-white">
              {content.navLabels.news || 'News'} &amp; Announcements
            </button>
            {onOpenReview && (
              <button
                type="button"
                onClick={onOpenReview}
                className="inline-flex items-center gap-1.5 font-semibold text-[#1D6FF2] dark:text-[#F5C518] hover:underline"
              >
                <Star className="w-3.5 h-3.5 fill-current" />
                <span>Rate &amp; Review App</span>
              </button>
            )}
          </div>
        </div>
        <div className="border-t border-slate-200 dark:border-[#122645] px-4 sm:px-6 py-3.5 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-2 text-left max-w-7xl mx-auto">
          <p className="text-[11px] sm:text-xs font-semibold text-slate-600 dark:text-slate-300">
            {branding.footerCopyright || '© 2026 NABZ TECHNOLOGIES. All rights reserved.'}
          </p>
          {!isInstalled && (
            <a
              href={APK_DOWNLOAD_URL}
              download="itex-league.apk"
              className="inline-flex items-center gap-1.5 text-[11px] sm:text-xs font-bold text-[#1D6FF2] dark:text-[#F5C518] hover:underline"
            >
              <Smartphone className="w-3.5 h-3.5" />
              <span>Download Android App (APK)</span>
              <Download className="w-3.5 h-3.5" />
            </a>
          )}
        </div>
      </footer>

      {/* Browser-only App Download Prompt Alert */}
      {!isInstalled && !promptDismissed && (
        <div
          role="alert"
          aria-live="polite"
          className="fixed bottom-[72px] xl:bottom-5 left-3 right-3 md:left-auto md:right-5 md:w-[360px] z-40 rounded-2xl bg-white dark:bg-[#0B1D3B] border border-[#1D6FF2]/30 dark:border-[#F5C518]/35 shadow-xl p-3.5 flex items-center gap-3"
        >
          <ItexLogo size={38} branding={branding} variant={isDark ? 'dark' : 'light'} />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-tight truncate">
              Get the {branding.leagueName || 'ITEX League'} App
            </p>
            <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
              Download the Android app for faster access and live match alerts.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={APK_DOWNLOAD_URL}
              download="itex-league.apk"
              onClick={dismissApkPrompt}
              className="inline-flex items-center gap-1 rounded-xl bg-[#1D6FF2] hover:bg-[#1559C7] text-white text-[11px] font-bold px-3 py-2 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Download</span>
            </a>
            <button
              type="button"
              onClick={dismissApkPrompt}
              aria-label="Dismiss app download alert"
              className="min-w-[30px] min-h-[30px] flex items-center justify-center rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-[#13294E]"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Responsive Bottom Navigation Bar — shown on mobile, tablet & halved desktop screens (< 1280px) */}
      <nav
        aria-label="Bottom Navigation"
        className="xl:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-[#050E1E]/95 backdrop-blur-md border-t border-slate-200 dark:border-[#162C50] pb-safe"
      >
        <div className="grid grid-cols-6 sm:grid-cols-9 max-w-5xl mx-auto h-16 items-center px-1 sm:px-2 gap-0.5 sm:gap-1">
          {[
            { label: content.navLabels.home || 'Home', ariaLabel: 'Home', path: '/', icon: Home, active: isActive('/'), isLive: false, mobileVisible: true },
            { label: content.navLabels.fixtures || 'Fixtures', ariaLabel: 'Fixtures', path: '/fixtures', icon: Calendar, active: isActive('/fixtures'), isLive: false, mobileVisible: true },
            { label: 'Live', ariaLabel: liveCount > 0 ? `Live Matches (${liveCount})` : 'Live Matches', path: '/live', icon: Radio, active: isActive('/live'), isLive: true, mobileVisible: true },
            { label: content.navLabels.results || 'Results', ariaLabel: 'Results', path: '/results', icon: Award, active: isActive('/results'), isLive: false, mobileVisible: false },
            { label: content.navLabels.table || 'Table', ariaLabel: 'Table', path: '/table', icon: ModernTrophyIcon, active: isActive('/table'), isLive: false, mobileVisible: true },
            {
              label: content.navLabels.teams || 'Teams',
              ariaLabel: 'Teams',
              path: '/teams',
              icon: Users,
              active: isActive('/teams') || isActive('/team/') || isActive('/player/'),
              isLive: false,
              mobileVisible: true,
            },
            { label: content.navLabels.stats || 'Stats', ariaLabel: 'Statistics', path: '/stats', icon: BarChart3, active: isActive('/stats'), isLive: false, mobileVisible: false },
            {
              label: content.navLabels.news || 'News',
              ariaLabel: unreadNewsCount > 0 ? `News & Updates (${unreadNewsCount} new)` : 'News & Updates',
              path: '/news',
              icon: Newspaper,
              active: isActive('/news'),
              isLive: false,
              isNews: true,
              mobileVisible: true,
            },
            { label: content.navLabels.seasons || 'Seasons', ariaLabel: 'Seasons', path: '/seasons', icon: History, active: isActive('/seasons'), isLive: false, mobileVisible: false },
          ].map((tab) => {
            const Icon = tab.icon;
            const hasLive = tab.isLive && liveCount > 0;
            const hasUnreadNews = 'isNews' in tab && Boolean(tab.isNews) && unreadNewsCount > 0;
            return (
              <button
                key={tab.path}
                type="button"
                aria-label={tab.ariaLabel}
                aria-current={tab.active ? 'page' : undefined}
                onClick={() => navTo(tab.path)}
                style={
                  tab.active
                    ? { backgroundColor: branding.accentColor || '#1D6FF2' }
                    : undefined
                }
                className={`${
                  tab.mobileVisible ? 'flex' : 'hidden sm:flex'
                } min-h-[48px] rounded-xl flex-col items-center justify-center gap-0.5 px-0.5 transition-all ${
                  tab.active
                    ? 'text-white font-bold shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:bg-blue-50 dark:hover:bg-[#0E2242] hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-5 h-5 ${
                      hasLive
                        ? tab.active
                          ? 'text-white animate-pulse'
                          : 'text-rose-500 animate-pulse'
                        : hasUnreadNews && !tab.active
                          ? 'text-[#B45309] dark:text-[#F5C518]'
                          : ''
                    }`}
                  />
                  {hasLive && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold font-mono-tabular flex items-center justify-center animate-pulse shadow-sm ring-1 ring-white/50">
                      {liveCount > 9 ? '9+' : liveCount}
                    </span>
                  )}
                  {hasUnreadNews && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-[#F5C518] text-[#071428] text-[9px] font-extrabold font-mono-tabular flex items-center justify-center animate-pulse shadow-sm">
                      {unreadNewsCount > 9 ? '9+' : unreadNewsCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] tracking-tight truncate max-w-full px-0.5 ${
                    tab.active
                      ? 'font-bold text-white'
                      : hasLive
                        ? 'text-rose-600 dark:text-rose-400 font-bold'
                        : hasUnreadNews
                          ? 'text-[#B45309] dark:text-[#F5C518] font-bold'
                          : 'font-medium'
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Unified Menu Sheet / Drawer (available across mobile, tablet, desktop & fullscreen) */}
      {moreOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end md:items-center justify-center p-0 md:p-4"
          onClick={() => setMoreOpen(false)}
        >
          <div
            className="w-full max-w-md max-h-[88vh] overflow-y-auto bg-white dark:bg-[#0A1A36] border-t md:border border-slate-200 dark:border-[#1C355E] rounded-t-2xl md:rounded-2xl p-5 pb-8"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex items-center justify-center w-7 h-7 rounded-full overflow-hidden shrink-0">
                  <ItexLogo size={28} branding={branding} variant={isDark ? 'dark' : 'light'} />
                </span>
                <span
                  style={isDark ? { color: branding.highlightColor || '#F5C518' } : undefined}
                  className="font-display text-lg font-bold text-[#0A2558] dark:text-[#F5C518]"
                >
                  {branding.leagueName || 'ITEX LEAGUE'} MENU
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                aria-label="Close menu"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13294E]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {seasons.length > 0 && (
              <div className="mb-4">
                <label className="block text-xs text-slate-500 dark:text-slate-400 mb-1.5 font-medium">
                  Active Tournament Season
                </label>
                <select
                  value={selectedSeasonId ?? ''}
                  onChange={(e) => {
                    onSelectSeason(Number(e.target.value));
                    setMoreOpen(false);
                  }}
                  className="w-full min-h-[44px] bg-slate-100 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] text-slate-900 dark:text-white text-sm font-semibold rounded-xl px-3"
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5 mb-3">
              <button
                type="button"
                onClick={() => {
                  toggleTheme();
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] flex items-center gap-2 text-left transition-colors"
              >
                {isDark ? (
                  <Sun className="w-4 h-4 text-amber-400 shrink-0" />
                ) : (
                  <Moon className="w-4 h-4 text-[#1D6FF2] shrink-0" />
                )}
                <span className="text-xs font-bold text-slate-900 dark:text-white truncate">
                  {isDark ? 'Light Mode' : 'Dark Mode'}
                </span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMoreOpen(false);
                  onOpenNotifications();
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] flex items-center gap-2 text-left transition-colors"
              >
                <Bell className="w-4 h-4 text-[#1D6FF2] dark:text-[#F5C518] shrink-0" />
                <span className="text-xs font-bold text-slate-900 dark:text-white flex-1 truncate">
                  Alerts
                </span>
                {unreadCount > 0 && (
                  <span
                    style={{ backgroundColor: branding.highlightColor || '#F5C518' }}
                    className="min-w-[18px] h-[18px] px-1 rounded-full text-[#071428] text-[10px] font-extrabold font-mono-tabular inline-flex items-center justify-center"
                  >
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: content.navLabels.home || 'Home', path: '/', icon: Home },
                { label: content.navLabels.fixtures || 'Fixtures', path: '/fixtures', icon: Calendar },
                { label: 'Live Matches', path: '/live', icon: Radio },
                { label: `Match ${content.navLabels.results || 'Results'}`, path: '/results', icon: Award },
                { label: `${content.navLabels.table || 'Table'}`, path: '/table', icon: ModernTrophyIcon },
                { label: `${content.navLabels.teams || 'Teams'}`, path: '/teams', icon: Users },
                { label: 'Statistics Centre', path: '/stats', icon: BarChart3 },
                { label: `${content.navLabels.news || 'News'} & Updates`, path: '/news', icon: Newspaper },
                { label: `${content.navLabels.seasons || 'Seasons'} Archive`, path: '/seasons', icon: History },
              ].map((item) => {
                const Icon = item.icon;
                const active = isActive(item.path);
                const isLiveItem = item.path === '/live' && liveCount > 0;
                const isNewsItem = item.path === '/news' && unreadNewsCount > 0;
                return (
                  <button
                    key={item.path}
                    type="button"
                    aria-current={active ? 'page' : undefined}
                    onClick={() => navTo(item.path)}
                    style={
                      active
                        ? { backgroundColor: branding.accentColor || '#1D6FF2' }
                        : undefined
                    }
                    className={`min-h-[48px] px-3.5 py-2.5 rounded-xl border text-left flex items-center gap-2.5 transition-colors ${
                      active
                        ? 'border-transparent text-white shadow-sm'
                        : 'bg-slate-50 dark:bg-[#0E2242] border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2]'
                    }`}
                  >
                    <Icon
                      className={`w-4 h-4 shrink-0 ${
                        active
                          ? 'text-white'
                          : isLiveItem
                            ? 'text-rose-500 animate-pulse'
                            : 'text-[#1D6FF2] dark:text-[#F5C518]'
                      }`}
                    />
                    <span
                      className={`text-xs sm:text-sm flex-1 truncate ${
                        active ? 'font-bold text-white' : 'font-semibold text-slate-900 dark:text-white'
                      }`}
                    >
                      {item.label}
                    </span>
                    {isLiveItem && (
                      <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold font-mono-tabular inline-flex items-center justify-center">
                        {liveCount > 9 ? '9+' : liveCount}
                      </span>
                    )}
                    {isNewsItem && (
                      <span className="min-w-[18px] h-[18px] px-1.5 rounded-full bg-[#F5C518] text-[#071428] text-[10px] font-extrabold font-mono-tabular inline-flex items-center justify-center">
                        {unreadNewsCount > 9 ? '9+' : unreadNewsCount}
                      </span>
                    )}
                  </button>
                );
              })}
              {onOpenReview && (
                <button
                  type="button"
                  onClick={() => {
                    setMoreOpen(false);
                    onOpenReview();
                  }}
                  className="min-h-[48px] px-3.5 py-2.5 rounded-xl bg-amber-50 dark:bg-[#13294E] border border-amber-300/70 dark:border-[#F5C518]/40 hover:border-[#F5C518] text-left flex items-center gap-2.5"
                >
                  <Star className="w-4 h-4 text-amber-500 dark:text-[#F5C518] fill-current shrink-0" />
                  <span className="text-xs sm:text-sm font-semibold text-slate-900 dark:text-white flex-1">Rate App</span>
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

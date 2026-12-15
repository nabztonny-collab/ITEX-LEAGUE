import { useState, type ReactNode } from 'react';
import {
  Award,
  BarChart3,
  Bell,
  Calendar,
  ChevronLeft,
  History,
  Home,
  Menu,
  Newspaper,
  Radio,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { ItexLogo } from './TeamBadge.tsx';
import type { Season, SiteConfigBundle } from '../types/league.ts';
import { DEFAULT_SITE_CONFIG_BUNDLE } from '../services/siteDefaults.ts';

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
  liveCount?: number;
  onOpenNotifications: () => void;
  siteConfig?: SiteConfigBundle;
  children: ReactNode;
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
  liveCount = 0,
  onOpenNotifications,
  siteConfig = DEFAULT_SITE_CONFIG_BUNDLE,
  children,
}: PublicShellProps) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { branding, content } = siteConfig;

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
      style={{ backgroundColor: branding.primaryBg || '#071428' }}
      className="itex-public-site min-h-screen text-white flex flex-col pb-20 md:pb-0"
    >
      {/* Desktop Header (3-zone contract) */}
      <header
        style={{ backgroundColor: `${branding.primaryBg || '#071428'}F2` }}
        className="hidden md:block sticky top-0 z-40 backdrop-blur-md border-b border-[#162C50]"
      >
        <div className="max-w-7xl mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Brand wordmark */}
          <button
            type="button"
            onClick={() => navTo('/')}
            className="flex items-center gap-2.5 whitespace-nowrap shrink-0 text-left group"
          >
            <ItexLogo size={36} branding={branding} />
            <span
              style={{ color: branding.highlightColor || '#F5C518' }}
              className="font-display text-2xl font-extrabold tracking-wide group-hover:text-white transition-colors"
            >
              {branding.leagueName || 'ITEX LEAGUE'}
            </span>
          </button>

          {/* Zone 2: Concise single-line navigation links */}
          <nav className="flex items-center gap-6 text-sm font-medium">
            {navItems.map((item) => {
              const isLiveLink = item.path === '/live';
              return (
                <button
                  key={item.path}
                  type="button"
                  onClick={() => navTo(item.path)}
                  style={
                    isActive(item.path)
                      ? {
                          color: branding.highlightColor || '#F5C518',
                          borderColor: branding.highlightColor || '#F5C518',
                        }
                      : undefined
                  }
                  className={`whitespace-nowrap shrink-0 py-1 border-b-2 transition-colors inline-flex items-center gap-1.5 ${
                    isActive(item.path)
                      ? 'font-semibold'
                      : 'text-slate-300 border-transparent hover:text-white hover:border-[#1D6FF2]'
                  }`}
                >
                  {isLiveLink && liveCount > 0 && (
                    <Radio className="w-3.5 h-3.5 text-rose-500 animate-pulse" />
                  )}
                  <span>{item.label}</span>
                  {isLiveLink && liveCount > 0 && (
                    <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold font-mono-tabular inline-flex items-center justify-center animate-pulse">
                      {liveCount > 9 ? '9+' : liveCount}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: Season + Alerts + Admin */}
          <div className="flex items-center gap-3 shrink-0">
            {seasons.length > 0 && (
              <select
                aria-label="Select Season"
                value={selectedSeasonId ?? ''}
                onChange={(e) => onSelectSeason(Number(e.target.value))}
                style={{ backgroundColor: branding.secondaryBg || '#0E2242' }}
                className="border border-[#1E3A6B] text-white text-xs font-semibold rounded-lg px-3 py-2 focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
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
              onClick={onOpenNotifications}
              aria-label="League alerts"
              style={{ backgroundColor: branding.secondaryBg || '#0E2242' }}
              className="relative min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg border border-[#1E3A6B] text-slate-200 hover:text-white hover:border-[#1D6FF2] transition-colors"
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
          </div>
        </div>
      </header>

      {/* Mobile Compact Sticky Top Bar (56px) */}
      <header
        style={{ backgroundColor: `${branding.primaryBg || '#071428'}F2` }}
        className="md:hidden sticky top-0 z-40 h-14 backdrop-blur-md border-b border-[#162C50] px-3 flex items-center justify-between gap-2"
      >
        <div className="flex items-center gap-2 min-w-0">
          {showBack && onBack ? (
            <button
              type="button"
              onClick={onBack}
              aria-label="Go back"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-white hover:bg-[#0E2242]"
            >
              <ChevronLeft className="w-6 h-6" />
            </button>
          ) : (
            <button
              type="button"
              onClick={() => navTo('/')}
              className="flex items-center gap-2 min-h-[44px]"
            >
              <ItexLogo size={30} branding={branding} />
            </button>
          )}
          <span className="font-display text-lg font-extrabold tracking-wide text-white truncate">
            {pageTitle || branding.leagueName || 'ITEX LEAGUE'}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onOpenNotifications}
            aria-label="League alerts"
            className="relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-[#0E2242]"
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
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-200 hover:bg-[#0E2242]"
          >
            <Menu className="w-6 h-6" />
          </button>
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 w-full">{children}</main>

      {/* Footer */}
      <footer className="bg-[#050E1E] border-t border-[#162C50] mt-12">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-8 grid grid-cols-1 md:grid-cols-3 gap-6 text-sm">
          <div>
            <div className="flex items-center gap-2.5 mb-2">
              <ItexLogo size={32} branding={branding} />
              <span
                style={{ color: branding.highlightColor || '#F5C518' }}
                className="font-display text-xl font-extrabold"
              >
                {branding.footerBrandText || branding.leagueName || 'ITEX LEAGUE'}
              </span>
            </div>
            <p className="text-slate-300 text-xs leading-relaxed">
              {branding.footerTagline || `${branding.tagline} — Official Football Tournament Platform.`}
            </p>
            {(content.contactEmail || content.contactAddress) && (
              <p className="text-slate-400 text-[11px] mt-2">
                {content.contactEmail}
                {content.contactEmail && content.contactAddress ? ' · ' : ''}
                {content.contactAddress}
              </p>
            )}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs text-slate-300">
            <button type="button" onClick={() => navTo('/fixtures')} className="text-left hover:text-white py-1">
              {content.navLabels.fixtures || 'Fixtures'} Schedule
            </button>
            <button type="button" onClick={() => navTo('/results')} className="text-left hover:text-white py-1">
              Match {content.navLabels.results || 'Results'}
            </button>
            <button type="button" onClick={() => navTo('/table')} className="text-left hover:text-white py-1">
              League Standings
            </button>
            <button type="button" onClick={() => navTo('/teams')} className="text-left hover:text-white py-1">
              {content.navLabels.teams || 'Teams'} Directory
            </button>
            <button type="button" onClick={() => navTo('/stats')} className="text-left hover:text-white py-1">
              Statistics Centre
            </button>
            <button type="button" onClick={() => navTo('/seasons')} className="text-left hover:text-white py-1">
              {content.navLabels.seasons || 'Seasons'} Archive
            </button>
          </div>
          <div className="flex flex-col items-start md:items-end justify-end gap-2">
            <p className="text-xs font-semibold text-slate-300 md:text-right">
              {branding.footerCopyright || '© 2026 NABZ TECHNOLOGIES. All rights reserved.'}
            </p>
          </div>
        </div>
      </footer>

      {/* Mobile Bottom Navigation Bar (64px) */}
      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-[#050E1E]/95 backdrop-blur-md border-t border-[#162C50] pb-safe"
      >
        <div className="grid grid-cols-6 h-16 items-center">
          {[
            { label: content.navLabels.home || 'Home', ariaLabel: 'Home', path: '/', icon: Home, active: isActive('/'), isLive: false },
            { label: content.navLabels.fixtures || 'Fixtures', ariaLabel: 'Fixtures', path: '/fixtures', icon: Calendar, active: isActive('/fixtures'), isLive: false },
            { label: 'Live', ariaLabel: liveCount > 0 ? `Live Matches (${liveCount})` : 'Live Matches', path: '/live', icon: Radio, active: isActive('/live'), isLive: true },
            { label: content.navLabels.table || 'Table', ariaLabel: 'Table', path: '/table', icon: Trophy, active: isActive('/table'), isLive: false },
            {
              label: content.navLabels.teams || 'Teams',
              ariaLabel: 'Teams',
              path: '/teams',
              icon: Users,
              active: isActive('/teams') || isActive('/team/') || isActive('/player/'),
              isLive: false,
            },
            { label: content.navLabels.news || 'News', ariaLabel: 'News & Updates', path: '/news', icon: Newspaper, active: isActive('/news'), isLive: false },
          ].map((tab) => {
            const Icon = tab.icon;
            const hasLive = tab.isLive && liveCount > 0;
            return (
              <button
                key={tab.path}
                type="button"
                aria-label={tab.ariaLabel}
                onClick={() => navTo(tab.path)}
                style={tab.active ? { color: branding.accentColor || '#257CFF' } : undefined}
                className={`min-h-[44px] flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  tab.active ? '' : 'text-slate-400 hover:text-white'
                }`}
              >
                <span className="relative inline-flex items-center justify-center">
                  <Icon
                    className={`w-5 h-5 ${
                      hasLive ? 'text-rose-500 animate-pulse' : ''
                    }`}
                  />
                  {hasLive && (
                    <span className="absolute -top-1.5 -right-2.5 min-w-[16px] h-[16px] px-1 rounded-full bg-rose-600 text-white text-[9px] font-extrabold font-mono-tabular flex items-center justify-center animate-pulse shadow-sm">
                      {liveCount > 9 ? '9+' : liveCount}
                    </span>
                  )}
                </span>
                <span
                  className={`text-[10px] font-medium tracking-tight truncate max-w-full px-0.5 ${
                    hasLive && !tab.active ? 'text-rose-400 font-bold' : ''
                  }`}
                >
                  {tab.label}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      {/* Mobile "More" Sheet / Drawer */}
      {moreOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end md:items-center justify-center">
          <div className="w-full max-w-md bg-[#0A1A36] border-t md:border border-[#1C355E] rounded-t-2xl md:rounded-2xl p-5 pb-8">
            <div className="flex items-center justify-between mb-4">
              <div className="flex items-center gap-2">
                <ItexLogo size={28} branding={branding} />
                <span
                  style={{ color: branding.highlightColor || '#F5C518' }}
                  className="font-display text-lg font-bold"
                >
                  {branding.leagueName || 'ITEX LEAGUE'} MENU
                </span>
              </div>
              <button
                type="button"
                onClick={() => setMoreOpen(false)}
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-[#13294E]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {seasons.length > 0 && (
              <div className="mb-4">
                <label className="block text-xs text-slate-400 mb-1.5 font-medium">
                  Active Tournament Season
                </label>
                <select
                  value={selectedSeasonId ?? ''}
                  onChange={(e) => {
                    onSelectSeason(Number(e.target.value));
                    setMoreOpen(false);
                  }}
                  className="w-full min-h-[44px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm font-semibold rounded-xl px-3"
                >
                  {seasons.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name} ({s.status})
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-2 gap-2.5">
              {[
                { label: 'Live Matches', path: '/live', icon: Radio },
                { label: `Match ${content.navLabels.results || 'Results'}`, path: '/results', icon: Award },
                { label: 'Statistics Centre', path: '/stats', icon: BarChart3 },
                { label: `${content.navLabels.news || 'News'} & Updates`, path: '/news', icon: Newspaper },
                { label: `${content.navLabels.seasons || 'Seasons'} Archive`, path: '/seasons', icon: History },
              ].map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.path}
                    type="button"
                    onClick={() => navTo(item.path)}
                    className="min-h-[52px] px-4 py-3 rounded-xl bg-[#0E2242] border border-[#1B335C] hover:border-[#1D6FF2] text-left flex items-center gap-2.5"
                  >
                    <Icon className="w-5 h-5 text-[#F5C518] shrink-0" />
                    <span className="text-sm font-semibold text-white">{item.label}</span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

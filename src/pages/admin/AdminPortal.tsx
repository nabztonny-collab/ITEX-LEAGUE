import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  Activity,
  ArrowLeft,
  Calendar,
  CheckSquare,
  FileText,
  FolderOpen,
  KeyRound,
  LayoutDashboard,
  LogIn,
  LogOut,
  Mail,
  Newspaper,
  Palette,
  Radio,
  RefreshCw,
  Shield,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Star,
  UserCheck,
  Users,
} from 'lucide-react';
import {
  auth,
  authFetch,
  logOut,
  setCustomAdminSessionToken,
  signInWithGoogle,
} from '../../lib/firebase.ts';
import { ModernTrophyIcon } from '../../components/MatchEventIcons.tsx';
import { ItexLogo } from '../../components/TeamBadge.tsx';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_CONTENT_CONFIG,
} from '../../services/siteDefaults.ts';
import type {
  AuthUserProfile,
  BrandingConfig,
  ContentConfig,
  FixtureItem,
  HeroConfig,
  MatchEventItem,
  MediaAssetItem,
  NewsItem,
  PlayerItem,
  Season,
  SiteConfigAdminEntry,
  TeamDetail,
  Venue,
} from '../../types/league.ts';
import { AdminTeamsTab } from './AdminTeamsTab.tsx';
import { AdminPlayersTab, type AdminPlayerRecord } from './AdminPlayersTab.tsx';
import { AdminFixturesTab } from './AdminFixturesTab.tsx';
import { AdminResultsTab } from './AdminResultsTab.tsx';
import { AdminSeasonsTab } from './AdminSeasonsTab.tsx';
import { AdminNewsTab } from './AdminNewsTab.tsx';
import { AdminBrandingTab } from './AdminBrandingTab.tsx';
import { AdminHeroTab } from './AdminHeroTab.tsx';
import { AdminContentTab } from './AdminContentTab.tsx';
import { AdminMediaTab } from './AdminMediaTab.tsx';
import { AdminAccountsTab } from './AdminAccountsTab.tsx';
import { AdminReviewsTab } from './AdminReviewsTab.tsx';
import { formatStageLabel } from '../../utils/matchHelpers.ts';

type AdminTab =
  | 'overview'
  | 'teams'
  | 'players'
  | 'fixtures'
  | 'live'
  | 'results'
  | 'seasons'
  | 'news'
  | 'branding'
  | 'hero'
  | 'content'
  | 'media'
  | 'reviews'
  | 'accounts';

interface AdminOverviewData {
  activeSeason: Season | null;
  seasons: Array<Season & { registeredTeamIds?: number[] }>;
  venues: Venue[];
  teams: TeamDetail[];
  stats: {
    registeredTeams: number;
    totalActiveTeams: number;
    totalMatches: number;
    completedMatches: number;
    upcomingMatches: number;
    liveMatches: number;
    pendingResults: number;
  };
  recentLogs: Array<{
    id: number;
    actorEmail: string;
    actorRole: string;
    action: string;
    entityType: string;
    summary: string;
    createdAt: string;
  }>;
}

interface AdminPortalProps {
  onExitAdmin: () => void;
  syncVersion: number;
  branding?: BrandingConfig;
}

interface SiteConfigMap {
  branding: SiteConfigAdminEntry<BrandingConfig> | null;
  hero: SiteConfigAdminEntry<HeroConfig> | null;
  content: SiteConfigAdminEntry<ContentConfig> | null;
}

export function AdminPortal({ onExitAdmin, syncVersion, branding }: AdminPortalProps) {
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<AuthUserProfile | null>(null);
  const [canClaimSuperAdmin, setCanClaimSuperAdmin] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  // Login Gate mode & forms
  const [authMode, setAuthMode] = useState<'google' | 'password' | 'invite'>('google');
  const [captchaToken, setCaptchaToken] = useState('');
  const [captchaImageUrl, setCaptchaImageUrl] = useState('');
  const [captchaAnswer, setCaptchaAnswer] = useState('');
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Co-admin invite activation state
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [inviteVerifiedInfo, setInviteVerifiedInfo] = useState<{
    email: string;
    displayName: string;
    roleName: string;
  } | null>(null);
  const [inviteDisplayName, setInviteDisplayName] = useState('');
  const [invitePassword, setInvitePassword] = useState('');
  const [invitePasswordConfirm, setInvitePasswordConfirm] = useState('');

  const [tab, setTab] = useState<AdminTab>('overview');
  const [liveTargetFixtureId, setLiveTargetFixtureId] = useState<number | null>(null);
  const [selectedSeasonId, setSelectedSeasonId] = useState<number | null>(null);
  const [overview, setOverview] = useState<AdminOverviewData | null>(null);
  const [adminTeams, setAdminTeams] = useState<
    Array<TeamDetail & { hasHistoricalMatches: boolean; players: PlayerItem[] }>
  >([]);
  const [adminPlayers, setAdminPlayers] = useState<AdminPlayerRecord[]>([]);
  const [adminFixtures, setAdminFixtures] = useState<
    Array<
      FixtureItem & {
        resultDetail: {
          homeGoals: number;
          awayGoals: number;
          halfTimeHome: number | null;
          halfTimeAway: number | null;
          attendance: number | null;
          referee: string;
          matchReport: string;
          motmPlayerId: number | null;
          status: string;
          statsJson?: string;
          lineupsJson?: string;
          commentaryJson?: string;
        } | null;
        events: MatchEventItem[];
      }
    >
  >([]);
  const [allLiveFixtures, setAllLiveFixtures] = useState<typeof adminFixtures>([]);
  const [adminSeasons, setAdminSeasons] = useState<Array<Season & { registeredTeamIds: number[] }>>([]);
  const [adminNews, setAdminNews] = useState<NewsItem[]>([]);
  const [adminMedia, setAdminMedia] = useState<{
    assets: MediaAssetItem[];
    totalBytes: number;
    quotaBytes: number;
  }>({ assets: [], totalBytes: 0, quotaBytes: 2 * 1024 * 1024 * 1024 });
  const [siteConfigs, setSiteConfigs] = useState<SiteConfigMap>({
    branding: null,
    hero: null,
    content: null,
  });
  const [adminUsers, setAdminUsers] = useState<AuthUserProfile[]>([]);
  const [adminLogs, setAdminLogs] = useState<AdminOverviewData['recentLogs']>([]);
  const [reviewSummary, setReviewSummary] = useState<{
    totalReviews: number;
    averageRating: number;
  }>({ totalReviews: 0, averageRating: 0 });
  const [loadingData, setLoadingData] = useState(false);
  const initialLoadedRef = useRef(false);

  const refreshCaptcha = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/captcha', { cache: 'no-store' });
      if (!res.ok) return;
      const body = await res.json();
      setCaptchaToken(body.captchaToken || '');
      setCaptchaImageUrl(body.imageDataUrl || '');
      setCaptchaAnswer('');
    } catch {
      // Ignore network blip
    }
  }, []);

  useEffect(() => {
    void refreshCaptcha();
  }, [refreshCaptcha]);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setAuthError('');
      try {
        const res = await authFetch('/api/auth/me');
        if (res.status === 401) {
          setProfile(null);
          setCanClaimSuperAdmin(false);
          return;
        }
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Authentication failed.');
        setProfile(body.user);
        setCanClaimSuperAdmin(Boolean(body.canClaimSuperAdmin));
      } catch (err: unknown) {
        if (u) {
          setAuthError(err instanceof Error ? err.message : 'Unable to verify session.');
        }
        setProfile(null);
      } finally {
        setAuthReady(true);
      }
    });
    return () => unsub();
  }, []);

  const hasAdminAccess =
    profile && ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'].includes(profile.roleName);

  const loadAdminWorkspace = useCallback(
    async (silent = false) => {
      if (!profile || !hasAdminAccess) return;
      if (!silent) setLoadingData(true);
      try {
        const seasonQuery = selectedSeasonId ? `?seasonId=${selectedSeasonId}` : '';
        const ovRes = await authFetch(`/api/admin/overview${seasonQuery}`);
        if (!ovRes.ok) throw new Error('Failed to load overview');
        const ovData: AdminOverviewData = await ovRes.json();
        setOverview(ovData);

        const resolvedSeason = selectedSeasonId ?? ovData.activeSeason?.id ?? ovData.seasons[0]?.id ?? null;
        if (!selectedSeasonId && resolvedSeason) {
          setSelectedSeasonId(resolvedSeason);
        }

        const requests: Array<Promise<void>> = [
          authFetch('/api/admin/seasons')
            .then((r) => (r.ok ? r.json() : { seasons: [] }))
            .then((d) => setAdminSeasons(d.seasons || [])),
          authFetch('/api/admin/media')
            .then((r) => (r.ok ? r.json() : { assets: [], totalBytes: 0, quotaBytes: 2 * 1024 * 1024 * 1024 }))
            .then((d) =>
              setAdminMedia({
                assets: d.assets || [],
                totalBytes: d.totalBytes || 0,
                quotaBytes: d.quotaBytes || 2 * 1024 * 1024 * 1024,
              })
            ),
        ];

        if (['SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'].includes(profile.roleName)) {
          requests.push(
            authFetch('/api/admin/teams')
              .then((r) => (r.ok ? r.json() : { teams: [] }))
              .then((d) => setAdminTeams(d.teams || [])),
            authFetch('/api/admin/players')
              .then((r) => (r.ok ? r.json() : { players: [] }))
              .then((d) => setAdminPlayers(d.players || []))
          );
        }

        if (['SUPER_ADMIN', 'LEAGUE_ADMIN'].includes(profile.roleName)) {
          const fxQs = resolvedSeason ? `?seasonId=${resolvedSeason}` : '';
          requests.push(
            authFetch(`/api/admin/fixtures${fxQs}`)
              .then((r) => (r.ok ? r.json() : { fixtures: [], allLiveFixtures: [] }))
              .then((d) => {
                setAdminFixtures(d.fixtures || []);
                setAllLiveFixtures(d.allLiveFixtures || []);
              }),
            authFetch('/api/admin/logs')
              .then((r) => (r.ok ? r.json() : { logs: [] }))
              .then((d) => setAdminLogs(d.logs || [])),
            authFetch('/api/admin/app-reviews')
              .then((r) => (r.ok ? r.json() : { summary: { totalReviews: 0, averageRating: 0 } }))
              .then((d) =>
                setReviewSummary({
                  totalReviews: Number(d?.summary?.totalReviews || 0),
                  averageRating: Number(d?.summary?.averageRating || 0),
                })
              )
          );
        }

        if (['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'].includes(profile.roleName)) {
          requests.push(
            authFetch('/api/admin/news')
              .then((r) => (r.ok ? r.json() : { news: [] }))
              .then((d) => setAdminNews(d.news || [])),
            authFetch('/api/admin/site-config')
              .then((r) => (r.ok ? r.json() : { configs: null }))
              .then((d) => {
                if (d.configs) setSiteConfigs(d.configs);
              })
          );
        }

        if (profile.roleName === 'SUPER_ADMIN') {
          requests.push(
            authFetch('/api/admin/users')
              .then((r) => (r.ok ? r.json() : { users: [] }))
              .then((d) => setAdminUsers(d.users || []))
          );
        }

        await Promise.all(requests);
      } catch (err) {
        console.error('Admin load error:', err);
      } finally {
        if (!silent) setLoadingData(false);
      }
    },
    [profile, hasAdminAccess, selectedSeasonId]
  );

  useEffect(() => {
    const silent = initialLoadedRef.current;
    initialLoadedRef.current = true;
    void loadAdminWorkspace(silent);
  }, [loadAdminWorkspace, syncVersion]);

  const handleSilentRefresh = useCallback(() => {
    void loadAdminWorkspace(true);
  }, [loadAdminWorkspace]);

  const handleFixturePatched = useCallback(
    (patched: (typeof adminFixtures)[number]) => {
      if (!patched || !patched.id) return;
      setAdminFixtures((prev) =>
        prev.some((fx) => fx.id === patched.id)
          ? prev.map((fx) => (fx.id === patched.id ? { ...fx, ...patched } : fx))
          : prev
      );
      setAllLiveFixtures((prev) => {
        if (patched.status === 'live') {
          return prev.some((fx) => fx.id === patched.id)
            ? prev.map((fx) => (fx.id === patched.id ? { ...fx, ...patched } : fx))
            : [...prev, patched];
        }
        return prev.filter((fx) => fx.id !== patched.id);
      });
    },
    []
  );

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithGoogle();
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Google sign-in was cancelled.');
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail.trim(),
          password: loginPassword,
          captchaToken,
          captchaAnswer,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        await refreshCaptcha();
        throw new Error(body.error || 'Sign-in failed.');
      }
      if (body.sessionToken) setCustomAdminSessionToken(body.sessionToken);
      setProfile(body.user);
      setLoginPassword('');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Sign-in failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleVerifyInvite = async (e: FormEvent) => {
    e.preventDefault();
    setSigningIn(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/verify-invite', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          code: inviteCode.trim(),
          captchaToken,
          captchaAnswer,
        }),
      });
      const body = await res.json();
      await refreshCaptcha();
      if (!res.ok) throw new Error(body.error || 'Code verification failed.');
      setInviteVerifiedInfo({
        email: body.email,
        displayName: body.displayName || '',
        roleName: body.roleName,
      });
      setInviteDisplayName(body.displayName || '');
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Verification failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleAcceptInvite = async (e: FormEvent) => {
    e.preventDefault();
    if (invitePassword !== invitePasswordConfirm) {
      setAuthError('Passwords do not match.');
      return;
    }
    setSigningIn(true);
    setAuthError('');
    try {
      const res = await fetch('/api/auth/accept-invite', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: inviteEmail.trim(),
          code: inviteCode.trim(),
          password: invitePassword,
          displayName: inviteDisplayName.trim(),
          captchaToken,
          captchaAnswer,
        }),
      });
      const body = await res.json();
      if (!res.ok) {
        await refreshCaptcha();
        throw new Error(body.error || 'Account activation failed.');
      }
      if (body.sessionToken) setCustomAdminSessionToken(body.sessionToken);
      setProfile(body.user);
      setInvitePassword('');
      setInvitePasswordConfirm('');
      setInviteCode('');
      setInviteVerifiedInfo(null);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Account activation failed.');
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await logOut();
    setProfile(null);
    setCanClaimSuperAdmin(false);
    void refreshCaptcha();
  };

  const handleClaimSuperAdmin = async () => {
    setAuthError('');
    try {
      const res = await authFetch('/api/auth/claim-super-admin', { method: 'POST' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Could not claim Super Admin.');
      setProfile(body.user);
      setCanClaimSuperAdmin(false);
    } catch (err: unknown) {
      setAuthError(err instanceof Error ? err.message : 'Setup claim failed.');
    }
  };

  const openLiveUpdater = (fixtureId?: number, seasonId?: number) => {
    if (seasonId && seasonId !== selectedSeasonId) {
      setSelectedSeasonId(seasonId);
    }
    if (fixtureId) setLiveTargetFixtureId(fixtureId);
    setTab('live');
  };

  // Loading auth state
  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#071428] flex items-center justify-center p-6">
        <div className="text-center space-y-3">
          <ItexLogo size={56} branding={branding} />
          <p className="text-sm text-slate-300">Verifying administrator session...</p>
        </div>
      </div>
    );
  }

  // Unauthenticated or Insufficient Role Gate
  if (!profile || !hasAdminAccess) {
    return (
      <div className="min-h-screen bg-[#071428] text-white flex flex-col justify-between p-4">
        <div />
        <div className="w-full max-w-md mx-auto bg-[#0E2242] border border-[#1E3A6B] rounded-2xl p-6 sm:p-8 space-y-5">
          <div className="flex items-center gap-3">
            <ItexLogo size={46} branding={branding} />
            <div>
              <h1 className="font-display text-2xl font-extrabold text-[#F5C518]">
                {branding?.leagueName || 'ITEX LEAGUE'} ADMIN
              </h1>
              <p className="text-xs text-slate-300">Protected Tournament Control Center</p>
            </div>
          </div>

          {authError && (
            <div className="p-3 rounded-xl bg-red-950/60 border border-red-600 text-xs text-red-200">
              {authError}
            </div>
          )}

          {!profile ? (
            <div className="space-y-4">
              <div className="grid grid-cols-3 gap-1.5 bg-[#091833] p-1 rounded-xl border border-[#18315A]">
                {(
                  [
                    { key: 'google', label: 'Google' },
                    { key: 'password', label: 'Email & Pass' },
                    { key: 'invite', label: 'Accept Invite' },
                  ] as const
                ).map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => {
                      setAuthMode(item.key);
                      setAuthError('');
                    }}
                    className={`min-h-[34px] px-2 rounded-lg text-[11px] font-bold transition-colors ${
                      authMode === item.key
                        ? 'bg-[#1D6FF2] text-white'
                        : 'text-slate-300 hover:text-white'
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>

              {authMode === 'google' && (
                <div className="space-y-4">
                  <p className="text-sm text-slate-300 leading-relaxed">
                    Sign in with your authorized administrator Google account to manage matches, standings, players, and official updates.
                  </p>
                  <button
                    type="button"
                    disabled={signingIn}
                    onClick={handleSignIn}
                    className="w-full min-h-[48px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-bold flex items-center justify-center gap-2 transition-colors"
                  >
                    <LogIn className="w-4 h-4" />
                    {signingIn ? 'Signing In...' : 'Sign In with Google'}
                  </button>
                </div>
              )}

              {authMode === 'password' && (
                <form onSubmit={handlePasswordLogin} className="space-y-3">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Admin Email *</label>
                    <input
                      type="email"
                      required
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      placeholder="admin@itexleague.org"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Password *</label>
                    <input
                      type="password"
                      required
                      value={loginPassword}
                      onChange={(e) => setLoginPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />
                  </div>

                  {/* Server SVG Security CAPTCHA */}
                  <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1">
                        <ShieldCheck className="w-3.5 h-3.5 text-[#F5C518]" /> Security Check
                      </span>
                      <button
                        type="button"
                        onClick={() => void refreshCaptcha()}
                        className="text-[11px] text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
                      >
                        <RefreshCw className="w-3 h-3" /> Refresh
                      </button>
                    </div>
                    <div className="flex items-center gap-2.5">
                      {captchaImageUrl && (
                        <img
                          src={captchaImageUrl}
                          alt="Security arithmetic check"
                          className="h-[44px] w-[148px] rounded-lg border border-[#1E3A6B] shrink-0"
                        />
                      )}
                      <input
                        type="text"
                        inputMode="numeric"
                        required
                        value={captchaAnswer}
                        onChange={(e) => setCaptchaAnswer(e.target.value)}
                        placeholder="Answer"
                        className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm font-mono-tabular font-bold text-white text-center"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={signingIn}
                    className="w-full min-h-[46px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-bold flex items-center justify-center gap-2"
                  >
                    <KeyRound className="w-4 h-4" />
                    {signingIn ? 'Verifying...' : 'Sign In with Password'}
                  </button>
                </form>
              )}

              {authMode === 'invite' && (
                <div className="space-y-3">
                  {!inviteVerifiedInfo ? (
                    <form onSubmit={handleVerifyInvite} className="space-y-3">
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Enter the invited email address and 6-digit verification code sent by the Super Admin.
                      </p>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">Invited Email *</label>
                        <input
                          type="email"
                          required
                          value={inviteEmail}
                          onChange={(e) => setInviteEmail(e.target.value)}
                          placeholder="coadmin@itexleague.org"
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">6-Digit Code *</label>
                        <input
                          type="text"
                          inputMode="numeric"
                          pattern="\d{6}"
                          maxLength={6}
                          required
                          value={inviteCode}
                          onChange={(e) => setInviteCode(e.target.value)}
                          placeholder="123456"
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm font-mono-tabular font-bold tracking-widest text-white text-center"
                        />
                      </div>
                      <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#F5C518]" /> Security Check
                          </span>
                          <button
                            type="button"
                            onClick={() => void refreshCaptcha()}
                            className="text-[11px] text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Refresh
                          </button>
                        </div>
                        <div className="flex items-center gap-2.5">
                          {captchaImageUrl && (
                            <img
                              src={captchaImageUrl}
                              alt="Security arithmetic check"
                              className="h-[44px] w-[148px] rounded-lg border border-[#1E3A6B] shrink-0"
                            />
                          )}
                          <input
                            type="text"
                            inputMode="numeric"
                            required
                            value={captchaAnswer}
                            onChange={(e) => setCaptchaAnswer(e.target.value)}
                            placeholder="Answer"
                            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm font-mono-tabular font-bold text-white text-center"
                          />
                        </div>
                      </div>
                      <button
                        type="submit"
                        disabled={signingIn}
                        className="w-full min-h-[44px] rounded-xl bg-[#F5C518] hover:bg-[#eab308] text-[#071428] text-sm font-extrabold flex items-center justify-center gap-2"
                      >
                        <Mail className="w-4 h-4" />
                        {signingIn ? 'Checking Code...' : 'Verify Invitation Code'}
                      </button>
                    </form>
                  ) : (
                    <form onSubmit={handleAcceptInvite} className="space-y-3">
                      <div className="p-2.5 rounded-lg bg-emerald-950/60 border border-emerald-600 text-xs text-emerald-200">
                        Verified invite for <strong>{inviteVerifiedInfo.email}</strong> ({inviteVerifiedInfo.roleName}). Set your password below.
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">Display Name</label>
                        <input
                          value={inviteDisplayName}
                          onChange={(e) => setInviteDisplayName(e.target.value)}
                          placeholder="Your Name"
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">New Password (min 8 chars) *</label>
                        <input
                          type="password"
                          minLength={8}
                          required
                          value={invitePassword}
                          onChange={(e) => setInvitePassword(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </div>
                      <div>
                        <label className="block text-xs text-slate-300 mb-1">Confirm Password *</label>
                        <input
                          type="password"
                          minLength={8}
                          required
                          value={invitePasswordConfirm}
                          onChange={(e) => setInvitePasswordConfirm(e.target.value)}
                          className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </div>
                      <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 space-y-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-semibold text-slate-300 inline-flex items-center gap-1">
                            <ShieldCheck className="w-3.5 h-3.5 text-[#F5C518]" /> Final Security Check
                          </span>
                          <button
                            type="button"
                            onClick={() => void refreshCaptcha()}
                            className="text-[11px] text-[#60A5FA] hover:text-white inline-flex items-center gap-1"
                          >
                            <RefreshCw className="w-3 h-3" /> Refresh
                          </button>
                        </div>
                        <div className="flex items-center gap-2.5">
                          {captchaImageUrl && (
                            <img
                              src={captchaImageUrl}
                              alt="Security arithmetic check"
                              className="h-[44px] w-[148px] rounded-lg border border-[#1E3A6B] shrink-0"
                            />
                          )}
                          <input
                            type="text"
                            inputMode="numeric"
                            required
                            value={captchaAnswer}
                            onChange={(e) => setCaptchaAnswer(e.target.value)}
                            placeholder="Answer"
                            className="flex-1 min-w-0 min-h-[44px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm font-mono-tabular font-bold text-white text-center"
                          />
                        </div>
                      </div>
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setInviteVerifiedInfo(null)}
                          className="min-h-[42px] px-3 rounded-xl bg-[#091833] border border-[#1E3A6B] text-xs text-slate-300"
                        >
                          Back
                        </button>
                        <button
                          type="submit"
                          disabled={signingIn}
                          className="flex-1 min-h-[42px] rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
                        >
                          {signingIn ? 'Activating...' : 'Activate & Enter Admin'}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              )}
            </div>
          ) : canClaimSuperAdmin ? (
            <div className="space-y-4 bg-[#091833] border border-[#F5C518]/50 rounded-xl p-4">
              <div className="flex items-center gap-2 text-[#F5C518]">
                <Shield className="w-5 h-5" />
                <h2 className="font-bold text-sm">First-Run Super Admin Setup</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Signed in as <span className="text-white font-semibold">{profile?.email}</span>. No Super Admin has been configured for this ITEX League instance yet. Claim initial Super Admin ownership to unlock full tournament controls.
              </p>
              <button
                type="button"
                onClick={handleClaimSuperAdmin}
                className="w-full min-h-[44px] rounded-xl bg-[#F5C518] hover:bg-[#eab308] text-[#071428] text-sm font-extrabold"
              >
                Claim Super Admin Access
              </button>
            </div>
          ) : (
            <div className="space-y-4 bg-[#091833] border border-red-800 rounded-xl p-4">
              <div className="flex items-center gap-2 text-red-300">
                <ShieldAlert className="w-5 h-5" />
                <h2 className="font-bold text-sm">Administrator Role Required</h2>
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Signed in as <span className="text-white font-semibold">{profile?.email}</span> (Role:{' '}
                <span className="text-[#F5C518] font-semibold">{profile?.roleName}</span>). Contact a Super Admin to grant tournament management permissions.
              </p>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full min-h-[42px] rounded-xl bg-[#15315E] text-white text-xs font-semibold flex items-center justify-center gap-2"
              >
                <LogOut className="w-4 h-4" /> Sign Out
              </button>
            </div>
          )}

          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full min-h-[42px] rounded-xl bg-[#091833] border border-[#1B335C] hover:border-[#1D6FF2] text-slate-300 hover:text-white text-xs font-semibold flex items-center justify-center gap-2"
          >
            <ArrowLeft className="w-4 h-4" />
            Return to Public Website
          </button>
        </div>

        <footer className="w-full pt-4 text-left">
          <p className="text-[11px] text-slate-500">
            © 2026 NABZ TECHNOLOGIES. All rights reserved.
          </p>
        </footer>
      </div>
    );
  }

  const playersByTeam = new Map<number, PlayerItem[]>();
  adminTeams.forEach((t) => playersByTeam.set(t.id, t.players));

  const allNavItems: Array<{
    key: AdminTab;
    label: string;
    group: 'Matchday & League' | 'Website & Media' | 'System';
    icon: typeof LayoutDashboard;
    roles: string[];
  }> = [
    {
      key: 'overview',
      label: 'Dashboard',
      group: 'Matchday & League',
      icon: LayoutDashboard,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'],
    },
    {
      key: 'fixtures',
      label: 'Fixtures',
      group: 'Matchday & League',
      icon: Calendar,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
    {
      key: 'live',
      label: 'Live',
      group: 'Matchday & League',
      icon: Radio,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
    {
      key: 'results',
      label: 'Results',
      group: 'Matchday & League',
      icon: CheckSquare,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
    {
      key: 'teams',
      label: 'Teams',
      group: 'Matchday & League',
      icon: Users,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'],
    },
    {
      key: 'players',
      label: 'Players',
      group: 'Matchday & League',
      icon: UserCheck,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'],
    },
    {
      key: 'seasons',
      label: 'Seasons',
      group: 'Matchday & League',
      icon: ModernTrophyIcon as unknown as typeof LayoutDashboard,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
    {
      key: 'news',
      label: 'News',
      group: 'Website & Media',
      icon: Newspaper,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'],
    },
    {
      key: 'branding',
      label: 'Branding',
      group: 'Website & Media',
      icon: Palette,
      roles: ['SUPER_ADMIN'],
    },
    {
      key: 'hero',
      label: 'Hero Slideshow',
      group: 'Website & Media',
      icon: Sparkles,
      roles: ['SUPER_ADMIN'],
    },
    {
      key: 'content',
      label: 'Website Content',
      group: 'Website & Media',
      icon: FileText,
      roles: ['SUPER_ADMIN', 'EDITOR'],
    },
    {
      key: 'media',
      label: 'Media Library',
      group: 'Website & Media',
      icon: FolderOpen,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'],
    },
    {
      key: 'reviews',
      label: 'App Reviews',
      group: 'System',
      icon: Star,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
    {
      key: 'accounts',
      label: 'Accounts & Logs',
      group: 'System',
      icon: Activity,
      roles: ['SUPER_ADMIN', 'LEAGUE_ADMIN'],
    },
  ];
  const navItems = allNavItems.filter((item) => item.roles.includes(profile.roleName));
  const navGroups: Array<'Matchday & League' | 'Website & Media' | 'System'> = [
    'Matchday & League',
    'Website & Media',
    'System',
  ];

  const activeBranding = siteConfigs.branding?.published ?? branding ?? DEFAULT_BRANDING_CONFIG;
  const activeContent = siteConfigs.content?.published ?? DEFAULT_CONTENT_CONFIG;

  return (
    <div className="min-h-screen md:h-screen md:overflow-hidden bg-[#071428] text-white flex flex-col md:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex w-64 shrink-0 h-full overflow-hidden bg-[#050E1E] border-r border-[#162C50] flex-col justify-between p-4">
        <div className="space-y-5 overflow-y-auto overscroll-contain pr-1 flex-1 min-h-0">
          <div className="flex items-center gap-2.5 px-2">
            <ItexLogo size={34} branding={activeBranding} />
            <div>
              <p className="font-display text-lg font-extrabold text-[#F5C518] leading-none">
                ITEX ADMIN
              </p>
              <p className="text-[11px] text-slate-400 mt-0.5">{profile.roleName}</p>
            </div>
          </div>

          <nav className="space-y-4">
            {navGroups.map((group) => {
              const items = navItems.filter((i) => i.group === group);
              if (items.length === 0) return null;
              return (
                <div key={group} className="space-y-1">
                  <p className="px-3 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                    {group}
                  </p>
                  {items.map((item) => {
                    const Icon = item.icon;
                    const liveCount =
                      item.key === 'live'
                        ? Math.max(overview?.stats.liveMatches ?? 0, allLiveFixtures.length)
                        : 0;
                    const reviewCount = item.key === 'reviews' ? reviewSummary.totalReviews : 0;
                    return (
                      <button
                        key={item.key}
                        type="button"
                        onClick={() => setTab(item.key)}
                        className={`w-full min-h-[40px] px-3 rounded-xl flex items-center justify-between gap-2 text-sm font-semibold transition-colors ${
                          tab === item.key
                            ? 'bg-[#1D6FF2] text-white'
                            : 'text-slate-300 hover:bg-[#0E2242] hover:text-white'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              item.key === 'live' && liveCount > 0
                                ? 'text-emerald-400 animate-pulse'
                                : item.key === 'reviews'
                                  ? 'text-[#F5C518]'
                                  : ''
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {liveCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-emerald-500 text-[#071428] text-[10px] font-black font-mono-tabular">
                            {liveCount}
                          </span>
                        )}
                        {reviewCount > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#F5C518] text-[#071428] text-[10px] font-black font-mono-tabular">
                            {reviewCount}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              );
            })}
          </nav>
        </div>

        <div className="space-y-2 pt-4 border-t border-[#162C50]">
          <div className="px-2 text-xs">
            <p className="font-semibold text-white truncate">{profile.displayName}</p>
            <p className="text-slate-400 truncate">{profile.email}</p>
          </div>
          <button
            type="button"
            onClick={onExitAdmin}
            className="w-full min-h-[40px] px-3 rounded-xl bg-[#0E2242] hover:bg-[#15315E] text-xs font-semibold text-slate-200 flex items-center gap-2"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Public Website
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut()}
            className="w-full min-h-[40px] px-3 rounded-xl bg-red-950/50 hover:bg-red-950 text-xs font-semibold text-red-200 flex items-center gap-2"
          >
            <LogOut className="w-3.5 h-3.5" /> Sign Out
          </button>
          <p className="px-1 pt-1 text-[10px] text-slate-500 text-left">
            © 2026 NABZ TECHNOLOGIES. All rights reserved.
          </p>
        </div>
      </aside>

      {/* Main Workspace */}
      <div className="flex-1 flex flex-col min-w-0 md:min-h-0 md:h-full">
        {/* Top Bar (Mobile + Desktop context) */}
        <header className="sticky md:static top-0 shrink-0 z-30 bg-[#071428]/95 backdrop-blur-md border-b border-[#162C50] px-4 sm:px-6 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              type="button"
              onClick={onExitAdmin}
              className="md:hidden min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg bg-[#0E2242] text-white"
              aria-label="Back to Public Site"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <h1 className="font-display text-xl sm:text-2xl font-extrabold text-white tracking-wide truncate">
                {navItems.find((i) => i.key === tab)?.label || 'Administration'}
              </h1>
              <p className="text-[11px] text-slate-400 truncate">
                Active Season: {overview?.activeSeason?.name || 'Loading...'} · {profile.roleName}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void loadAdminWorkspace(false)}
              className="min-h-[38px] px-3 rounded-lg bg-[#0E2242] border border-[#1E3A6B] hover:border-[#1D6FF2] text-xs font-semibold text-white"
            >
              {loadingData ? 'Syncing...' : 'Refresh'}
            </button>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              className="md:hidden min-h-[38px] px-3 rounded-lg bg-red-950/60 text-red-200 text-xs font-semibold"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Mobile Tab Scroller */}
        <div className="md:hidden flex items-center gap-1.5 px-4 py-2.5 bg-[#050E1E] border-b border-[#162C50] overflow-x-auto">
          {navItems.map((item) => {
            const liveCount =
              item.key === 'live'
                ? Math.max(overview?.stats.liveMatches ?? 0, allLiveFixtures.length)
                : 0;
            const reviewCount = item.key === 'reviews' ? reviewSummary.totalReviews : 0;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 inline-flex items-center gap-1.5 ${
                  tab === item.key
                    ? 'bg-[#1D6FF2] text-white'
                    : 'bg-[#0E2242] text-slate-300'
                }`}
              >
                <span>{item.label}</span>
                {liveCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-emerald-500 text-[#071428] text-[10px] font-black font-mono-tabular">
                    {liveCount}
                  </span>
                )}
                {reviewCount > 0 && (
                  <span className="px-1.5 py-0.2 rounded-full bg-[#F5C518] text-[#071428] text-[10px] font-black font-mono-tabular">
                    {reviewCount}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <main
          className={`flex-1 min-h-0 p-4 sm:p-6 ${
            tab === 'fixtures'
              ? 'md:overflow-y-auto lg:overflow-hidden'
              : 'md:overflow-y-auto'
          }`}
        >
          <div
            className={`max-w-7xl w-full mx-auto ${
              tab === 'fixtures' ? 'lg:h-full lg:flex lg:flex-col lg:min-h-0' : ''
            }`}
          >
          {tab === 'overview' && overview && (
            <div className="space-y-6">
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
                {[
                  { label: 'Registered Teams', value: overview.stats.registeredTeams },
                  { label: 'Total Matches', value: overview.stats.totalMatches },
                  { label: 'Completed', value: overview.stats.completedMatches },
                  { label: 'Upcoming', value: overview.stats.upcomingMatches },
                  { label: 'Live Now', value: overview.stats.liveMatches },
                  { label: 'Pending Results', value: overview.stats.pendingResults },
                ].map((kpi) => (
                  <div
                    key={kpi.label}
                    className="bg-[#0E2242] border border-[#1B335C] rounded-xl p-4"
                  >
                    <p className="text-xs text-slate-400">{kpi.label}</p>
                    <p className="font-mono-tabular text-2xl font-extrabold text-[#F5C518] mt-1">
                      {kpi.value}
                    </p>
                  </div>
                ))}
              </div>

              {/* Live Matches Quick Spotlight (All Competitions) */}
              {(() => {
                const overviewLiveMatches =
                  allLiveFixtures.length > 0
                    ? allLiveFixtures
                    : adminFixtures.filter((fx) => fx.status === 'live');
                if (overviewLiveMatches.length === 0) return null;
                return (
                  <div className="bg-[#091833] border border-emerald-700/70 rounded-2xl p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                        <h2 className="font-display text-xl font-bold text-white">
                          Live Matches In Progress ({overviewLiveMatches.length} Across Competitions)
                        </h2>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('live')}
                        className="text-xs font-bold text-emerald-300 hover:text-white"
                      >
                        Open Live Center →
                      </button>
                    </div>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      {overviewLiveMatches.map((fx) => (
                        <div
                          key={fx.id}
                          className="bg-[#0E2242] border border-[#1E3A6B] rounded-xl p-3.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-[11px] font-bold text-emerald-400 uppercase tracking-wider truncate">
                              {fx.seasonName ? `${fx.seasonName} · ` : ''}
                              {formatStageLabel(fx.stage, fx.matchweek)} · {fx.livePeriod || 'In Play'} ({fx.liveMinute ?? 1}&apos;)
                            </p>
                            <p className="text-sm font-bold text-white truncate mt-0.5">
                              {fx.homeTeam?.name} {fx.homeScore ?? 0} - {fx.awayScore ?? 0}{' '}
                              {fx.awayTeam?.name}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => openLiveUpdater(fx.id, fx.seasonId)}
                            className="min-h-[38px] px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shrink-0"
                          >
                            Control Match
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              })()}

              {/* Guided Workflow Cards */}
              <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
                <div>
                  <h2 className="font-display text-xl font-bold text-white">
                    Tournament Control Workflows
                  </h2>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Jump straight to the task you want to perform.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  {navItems.some((i) => i.key === 'live') && (
                    <button
                      type="button"
                      onClick={() => setTab('live')}
                      className="text-left p-4 rounded-xl bg-[#091833] border border-emerald-700/60 hover:border-emerald-400 transition-colors space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-emerald-400 font-bold text-sm">
                        <Radio className="w-4 h-4" />
                        Live Match Desk
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Kick off, end 1st/2nd half, pause clock, and push goals, cards &amp; subs.
                      </p>
                    </button>
                  )}
                  {navItems.some((i) => i.key === 'fixtures') && (
                    <button
                      type="button"
                      onClick={() => setTab('fixtures')}
                      className="text-left p-4 rounded-xl bg-[#091833] border border-[#1B335C] hover:border-[#1D6FF2] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-[#60A5FA] font-bold text-sm">
                        <Calendar className="w-4 h-4" />
                        Fixtures &amp; Schedule
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Add fixtures, auto-generate matchweeks, or start live updates directly.
                      </p>
                    </button>
                  )}
                  {navItems.some((i) => i.key === 'results') && (
                    <button
                      type="button"
                      onClick={() => setTab('results')}
                      className="text-left p-4 rounded-xl bg-[#091833] border border-[#1B335C] hover:border-[#1D6FF2] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-[#F5C518] font-bold text-sm">
                        <CheckSquare className="w-4 h-4" />
                        Results &amp; Lineups
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Edit starting XIs, stats, match reports, and confirm final scores.
                      </p>
                    </button>
                  )}
                  {navItems.some((i) => i.key === 'branding') && (
                    <button
                      type="button"
                      onClick={() => setTab('branding')}
                      className="text-left p-4 rounded-xl bg-[#091833] border border-[#1B335C] hover:border-[#1D6FF2] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center gap-2 text-purple-300 font-bold text-sm">
                        <Palette className="w-4 h-4" />
                        Branding &amp; Fonts
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        Customize logos, fonts, colors, text scaling, and card shapes.
                      </p>
                    </button>
                  )}
                  {navItems.some((i) => i.key === 'reviews') && (
                    <button
                      type="button"
                      onClick={() => setTab('reviews')}
                      className="text-left p-4 rounded-xl bg-[#091833] border border-[#F5C518]/50 hover:border-[#F5C518] transition-colors space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2 text-[#F5C518] font-bold text-sm">
                          <Star className="w-4 h-4 fill-[#F5C518]" />
                          App Reviews &amp; Ratings
                        </span>
                        <span className="px-2 py-0.5 rounded-full bg-[#F5C518] text-[#071428] text-[10px] font-black font-mono-tabular">
                          {reviewSummary.totalReviews}
                        </span>
                      </div>
                      <p className="text-xs text-slate-300 leading-relaxed">
                        {reviewSummary.totalReviews > 0
                          ? `${reviewSummary.averageRating.toFixed(1)} / 5 average from ${reviewSummary.totalReviews} review${reviewSummary.totalReviews === 1 ? '' : 's'}. Tap to inspect feedback.`
                          : 'View user star ratings and improvement suggestions submitted in the app.'}
                      </p>
                    </button>
                  )}
                </div>
              </div>

              {/* Recent Admin Activities */}
              <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3">
                <h2 className="font-display text-xl font-bold text-white">
                  Recent Administrative Activities
                </h2>
                <div className="divide-y divide-[#172D52]">
                  {overview.recentLogs.slice(0, 8).map((log) => (
                    <div key={log.id} className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
                      <span className="text-white font-medium">{log.summary}</span>
                      <span className="text-slate-400 shrink-0">
                        {log.actorEmail} · {log.actorRole}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          {tab === 'teams' && (
            <AdminTeamsTab
              teams={adminTeams}
              venues={overview?.venues ?? []}
              seasons={adminSeasons}
              activeSeasonId={selectedSeasonId}
              roleName={profile.roleName}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'players' && (
            <AdminPlayersTab
              players={adminPlayers}
              teams={adminTeams}
              seasons={adminSeasons}
              activeSeasonId={selectedSeasonId}
              roleName={profile.roleName}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'fixtures' && (
            <AdminFixturesTab
              fixtures={adminFixtures}
              playersByTeam={playersByTeam}
              teams={adminTeams}
              venues={overview?.venues ?? []}
              seasons={adminSeasons}
              selectedSeasonId={selectedSeasonId}
              onSelectSeason={(id) => setSelectedSeasonId(id)}
              onOpenLiveMatch={(fxId) => openLiveUpdater(fxId)}
              onFixturePatched={handleFixturePatched}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'live' && (
            <AdminResultsTab
              mode="live"
              initialFixtureId={liveTargetFixtureId}
              fixtures={adminFixtures}
              allLiveFixtures={allLiveFixtures}
              teams={adminTeams}
              playersByTeam={playersByTeam}
              seasons={adminSeasons}
              selectedSeasonId={selectedSeasonId}
              onSelectSeason={(id) => setSelectedSeasonId(id)}
              onFixturePatched={handleFixturePatched}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'results' && (
            <AdminResultsTab
              mode="results"
              fixtures={adminFixtures}
              allLiveFixtures={allLiveFixtures}
              teams={adminTeams}
              playersByTeam={playersByTeam}
              seasons={adminSeasons}
              selectedSeasonId={selectedSeasonId}
              onSelectSeason={(id) => setSelectedSeasonId(id)}
              onFixturePatched={handleFixturePatched}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'seasons' && (
            <AdminSeasonsTab
              seasons={adminSeasons}
              teams={adminTeams}
              venues={overview?.venues ?? []}
              roleName={profile.roleName}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'news' && (
            <AdminNewsTab
              news={adminNews}
              seasons={adminSeasons}
              activeSeasonId={selectedSeasonId}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'branding' && (
            <AdminBrandingTab
              entry={siteConfigs.branding}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'hero' && (
            <AdminHeroTab
              entry={siteConfigs.hero}
              branding={activeBranding}
              content={activeContent}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'content' && (
            <AdminContentTab
              entry={siteConfigs.content}
              teams={overview?.teams ?? adminTeams}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'media' && (
            <AdminMediaTab
              assets={adminMedia.assets}
              totalBytes={adminMedia.totalBytes}
              quotaBytes={adminMedia.quotaBytes}
              roleName={profile.roleName}
              onRefresh={handleSilentRefresh}
            />
          )}

          {tab === 'reviews' && <AdminReviewsTab syncVersion={syncVersion} />}

          {tab === 'accounts' && (
            <AdminAccountsTab
              users={adminUsers}
              teams={adminTeams}
              logs={adminLogs}
              currentUserRole={profile.roleName}
              currentUserEmail={profile.email}
              onRefresh={handleSilentRefresh}
            />
          )}
          </div>
        </main>
        <footer className="md:hidden px-4 py-3 border-t border-[#162C50] text-left">
          <p className="text-[10px] text-slate-500">
            © 2026 NABZ TECHNOLOGIES. All rights reserved.
          </p>
        </footer>
      </div>
    </div>
  );
}

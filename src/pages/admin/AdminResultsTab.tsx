import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { CheckCircle2, Flag, Pause, Play, Plus, Radio, Save, Search, Send, Timer, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { TacticalLineupPitch } from '../../components/TacticalLineupPitch.tsx';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type {
  FixtureItem,
  MatchCommentaryItem,
  MatchEventItem,
  MatchLineupPlayer,
  MatchLineups,
  MatchStats,
  PlayerItem,
  Season,
  TeamDetail,
} from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, getDisplayLiveMinute, useLiveClockTick } from '../../utils/liveClock.ts';
import {
  BOOKING_EVENT_TYPES,
  COMMON_FORMATIONS,
  MATCH_EVENT_TYPES,
  ON_PITCH_RESTRICTED_EVENT_TYPES,
  PLAYER_POSITIONS,
  TEAM_MATCH_EVENT_TYPES,
  computeTeamRedCards,
  comparePlayersByPosition,
  deriveStatsFromEvents,
  formatEventMinuteCore,
  formatMatchMinuteDisplay,
  formatStageLabel,
  getContrastingTextColor,
  getFixturePlayerStates,
  getPositionShortCode,
  isKnockoutStage,
  isValidFormation,
  normalizePlayerPosition,
  resolveShortJerseyName,
  sortAdminFixtures,
  sortCommentaryNewestFirst,
} from '../../utils/matchHelpers.ts';

const SUB_OPTION_STYLE = {
  color: '#FB923C',
  backgroundColor: '#2B1404',
  fontWeight: 700,
} as const;

interface AdminFixtureWithDetails extends FixtureItem {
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

interface EventDraft {
  id?: number;
  teamId: number;
  playerId: string;
  playerName: string;
  assistPlayerName: string;
  eventType: string;
  minute: number;
  displayMinute?: string;
  dismissalReason?: string;
  subReason?: string;
  notes: string;
}

interface AdminResultsTabProps {
  mode?: 'live' | 'results';
  initialFixtureId?: number | null;
  fixtures: AdminFixtureWithDetails[];
  allLiveFixtures?: AdminFixtureWithDetails[];
  teams?: TeamDetail[];
  playersByTeam: Map<number, PlayerItem[]>;
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onFixturePatched?: (fixture: AdminFixtureWithDetails) => void;
  onRefresh: () => void;
}

const DEFAULT_STATS: MatchStats = {
  possessionHome: 50,
  possessionAway: 50,
  shotsHome: 0,
  shotsAway: 0,
  shotsOnTargetHome: 0,
  shotsOnTargetAway: 0,
  cornersHome: 0,
  cornersAway: 0,
  foulsHome: 0,
  foulsAway: 0,
  offsidesHome: 0,
  offsidesAway: 0,
  savesHome: 0,
  savesAway: 0,
  throwInsHome: 0,
  throwInsAway: 0,
  freeKicksHome: 0,
  freeKicksAway: 0,
  goalKicksHome: 0,
  goalKicksAway: 0,
  yellowCardsHome: 0,
  yellowCardsAway: 0,
  redCardsHome: 0,
  redCardsAway: 0,
};

const EVENT_TYPE_LABELS: Record<string, string> = {
  goal: 'Goal (+1)',
  penalty_goal: 'Penalty Goal (+1)',
  penalty_missed: 'Penalty Missed (✕)',
  own_goal: 'Own Goal (+1 Opp)',
  yellow_card: 'Yellow Card',
  second_yellow: 'Second Yellow (Red)',
  red_card: 'Red Card',
  substitution: 'Substitution',
  shot_on_target: 'Shot on Target',
  shot_off_target: 'Shot off Target',
  foul: 'Foul',
  offside: 'Offside',
  save: 'Goalkeeper Save',
  corner: 'Corner Kick (Team)',
  throw_in: 'Throw-in (Team)',
  free_kick: 'Free Kick (Team)',
  goal_kick: 'Goal Kick (Team)',
};

function safeParseJson<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

export function AdminResultsTab({
  mode = 'results',
  initialFixtureId = null,
  fixtures,
  allLiveFixtures = [],
  teams = [],
  playersByTeam,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onFixturePatched,
  onRefresh,
}: AdminResultsTabProps) {
  const orderedFixtures = useMemo(() => sortAdminFixtures(fixtures), [fixtures]);
  const globalLiveList = useMemo(() => {
    const source = allLiveFixtures.length > 0 ? allLiveFixtures : fixtures.filter((f) => f.status === 'live');
    return sortAdminFixtures(source.filter((f) => f.status === 'live'));
  }, [allLiveFixtures, fixtures]);

  const pendingFixtureIdRef = useRef<number | null>(null);
  const [selectedFixtureId, setSelectedFixtureId] = useState<number>(() => {
    if (initialFixtureId) return initialFixtureId;
    const liveFirst = orderedFixtures.find((f) => f.status === 'live');
    return liveFirst?.id ?? orderedFixtures[0]?.id ?? 0;
  });

  useEffect(() => {
    if (initialFixtureId) {
      if (orderedFixtures.some((f) => f.id === initialFixtureId)) {
        setSelectedFixtureId(initialFixtureId);
        pendingFixtureIdRef.current = null;
      } else {
        pendingFixtureIdRef.current = initialFixtureId;
      }
    }
  }, [initialFixtureId, orderedFixtures]);

  useEffect(() => {
    if (pendingFixtureIdRef.current && orderedFixtures.some((f) => f.id === pendingFixtureIdRef.current)) {
      setSelectedFixtureId(pendingFixtureIdRef.current);
      pendingFixtureIdRef.current = null;
      return;
    }
    if (mode === 'live' && !initialFixtureId && !pendingFixtureIdRef.current) {
      const hasLive = orderedFixtures.find((f) => f.status === 'live');
      if (
        hasLive &&
        !orderedFixtures.some((f) => f.id === selectedFixtureId && f.status === 'live') &&
        !globalLiveList.some((f) => f.id === selectedFixtureId)
      ) {
        setSelectedFixtureId(hasLive.id);
      }
    }
  }, [mode, initialFixtureId, orderedFixtures, globalLiveList, selectedFixtureId]);

  const selectedFixture =
    orderedFixtures.find((f) => f.id === selectedFixtureId) ??
    globalLiveList.find((f) => f.id === selectedFixtureId) ??
    orderedFixtures[0] ??
    null;
  const halfDur = Math.max(5, Math.min(60, selectedFixture?.halfDurationMinutes || 45));
  const fullDur = halfDur * 2;
  const shStartMin = halfDur + 1;

  const [homeGoals, setHomeGoals] = useState('0');
  const [awayGoals, setAwayGoals] = useState('0');
  const [halfTimeHome, setHalfTimeHome] = useState('');
  const [halfTimeAway, setHalfTimeAway] = useState('');
  const [liveMinute, setLiveMinute] = useState('1');
  const [liveMinuteEdited, setLiveMinuteEdited] = useState(false);
  const [livePeriod, setLivePeriod] = useState('1st Half');
  const [referee, setReferee] = useState('');
  const [attendance, setAttendance] = useState('');
  const [motmPlayerId, setMotmPlayerId] = useState('');
  const [matchReport, setMatchReport] = useState('');
  const [events, setEvents] = useState<EventDraft[]>([]);

  const [workspaceTab, setWorkspaceTab] = useState<'live' | 'events' | 'lineups' | 'stats' | 'report'>('live');
  const [stats, setStats] = useState<MatchStats>(DEFAULT_STATS);
  const [homeFormation, setHomeFormation] = useState('4-3-3');
  const [awayFormation, setAwayFormation] = useState('4-2-3-1');
  const [homeManager, setHomeManager] = useState('');
  const [awayManager, setAwayManager] = useState('');
  const [homeManagerCustom, setHomeManagerCustom] = useState(false);
  const [awayManagerCustom, setAwayManagerCustom] = useState(false);
  const [homeStarting, setHomeStarting] = useState<MatchLineupPlayer[]>([]);
  const [homeSubs, setHomeSubs] = useState<MatchLineupPlayer[]>([]);
  const [awayStarting, setAwayStarting] = useState<MatchLineupPlayer[]>([]);
  const [awaySubs, setAwaySubs] = useState<MatchLineupPlayer[]>([]);
  const [lineupsPublished, setLineupsPublished] = useState(false);
  const [lineupsPublishedAt, setLineupsPublishedAt] = useState('');
  const [homeKitColor, setHomeKitColor] = useState('#1D6FF2');
  const [homeNumberColor, setHomeNumberColor] = useState('#FFFFFF');
  const [homeGkKitColor, setHomeGkKitColor] = useState('#F59E0B');
  const [homeGkNumberColor, setHomeGkNumberColor] = useState('#071428');
  const [awayKitColor, setAwayKitColor] = useState('#DC2626');
  const [awayNumberColor, setAwayNumberColor] = useState('#FFFFFF');
  const [awayGkKitColor, setAwayGkKitColor] = useState('#0D9488');
  const [awayGkNumberColor, setAwayGkNumberColor] = useState('#FFFFFF');
  const [commentary, setCommentary] = useState<MatchCommentaryItem[]>([]);

  const [confirmDialog, setConfirmDialog] = useState(false);
  const [confirmEndMatch, setConfirmEndMatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Independent stoppage time controls
  const [added1st, setAdded1st] = useState('0');
  const [added2nd, setAdded2nd] = useState('0');

  // Quick live event entry state (usable while match is in play)
  const [quickTeamId, setQuickTeamId] = useState<string>('');
  const [quickEventType, setQuickEventType] = useState<string>('');
  const [quickPlayerFilter, setQuickPlayerFilter] = useState<string>('');
  const [quickPlayerId, setQuickPlayerId] = useState<string>('');
  const [quickPlayerName, setQuickPlayerName] = useState<string>('');
  const [quickAssistName, setQuickAssistName] = useState<string>('');
  const [quickDismissalReason, setQuickDismissalReason] = useState<string>('violent_conduct');
  const [quickSubReason, setQuickSubReason] = useState<'tactical' | 'injury'>('tactical');
  const [quickMinute, setQuickMinute] = useState<string>('');
  const [quickCommentary, setQuickCommentary] = useState<string>('');
  const [disallowReason, setDisallowReason] = useState<string>('Disallowed (Offside)');
  const [eventPlayerSearch, setEventPlayerSearch] = useState<string>('');
  const [editingEventId, setEditingEventId] = useState<number | null>(null);
  const [editingEventPlayerId, setEditingEventPlayerId] = useState<string>('');
  const [editingEventPlayerName, setEditingEventPlayerName] = useState<string>('');
  const [editingEventAssistName, setEditingEventAssistName] = useState<string>('');

  const [lineupsDirty, setLineupsDirty] = useState(false);
  const lineupsDirtyRef = useRef(false);
  const lastSyncedLineupsJsonRef = useRef<string>('');
  const markLineupsDirty = (dirty: boolean) => {
    lineupsDirtyRef.current = dirty;
    setLineupsDirty(dirty);
  };

  const prevSyncedFixtureIdRef = useRef<number | null>(null);

  useLiveClockTick(Boolean(selectedFixture?.status === 'live' && selectedFixture?.liveClockRunning));
  const computedLiveMin = selectedFixture ? getDisplayLiveMinute(selectedFixture) : 1;
  const liveClockDisplay = selectedFixture ? formatLiveClockBadge(selectedFixture) : '';

  useEffect(() => {
    if (!selectedFixture) return;
    if (selectedFixture.status === 'live' && !liveMinuteEdited) {
      setLiveMinute(String(computedLiveMin));
    }
  }, [selectedFixture?.id, selectedFixture?.status, computedLiveMin, liveMinuteEdited]);

  useEffect(() => {
    if (!selectedFixture) return;
    const fixtureChanged = prevSyncedFixtureIdRef.current !== selectedFixture.id;
    prevSyncedFixtureIdRef.current = selectedFixture.id;

    setSelectedFixtureId(selectedFixture.id);
    setHomeGoals(
      String(selectedFixture.resultDetail?.homeGoals ?? selectedFixture.homeScore ?? 0)
    );
    setAwayGoals(
      String(selectedFixture.resultDetail?.awayGoals ?? selectedFixture.awayScore ?? 0)
    );
    setHalfTimeHome(
      selectedFixture.resultDetail?.halfTimeHome !== null &&
        selectedFixture.resultDetail?.halfTimeHome !== undefined
        ? String(selectedFixture.resultDetail.halfTimeHome)
        : ''
    );
    setHalfTimeAway(
      selectedFixture.resultDetail?.halfTimeAway !== null &&
        selectedFixture.resultDetail?.halfTimeAway !== undefined
        ? String(selectedFixture.resultDetail.halfTimeAway)
        : ''
    );
    const fxHalfDur = Math.max(5, Math.min(60, selectedFixture.halfDurationMinutes || 45));
    setLiveMinute(
      selectedFixture.status === 'live'
        ? String(getDisplayLiveMinute(selectedFixture))
        : selectedFixture.liveMinute !== null && selectedFixture.liveMinute !== undefined
          ? String(selectedFixture.liveMinute)
          : selectedFixture.status === 'full_time'
            ? String(fxHalfDur * 2)
            : '1'
    );
    setLiveMinuteEdited(false);
    setLivePeriod(selectedFixture.livePeriod || '1st Half');
    setAdded1st(String(selectedFixture.addedTimeFirstHalf ?? 0));
    setAdded2nd(String(selectedFixture.addedTimeSecondHalf ?? 0));
    setReferee(selectedFixture.resultDetail?.referee ?? '');
    setAttendance(
      selectedFixture.resultDetail?.attendance ? String(selectedFixture.resultDetail.attendance) : ''
    );
    setMotmPlayerId(
      selectedFixture.resultDetail?.motmPlayerId
        ? String(selectedFixture.resultDetail.motmPlayerId)
        : ''
    );
    setMatchReport(selectedFixture.resultDetail?.matchReport ?? '');
    setEvents(
      (selectedFixture.events || []).map((ev) => ({
        id: ev.id,
        teamId: ev.teamId,
        playerId: ev.playerId ? String(ev.playerId) : '',
        playerName: ev.playerName,
        assistPlayerName: ev.assistPlayerName,
        eventType: ev.eventType,
        minute: ev.minute,
        displayMinute: ev.displayMinute || '',
        dismissalReason: ev.dismissalReason || '',
        subReason: ev.subReason || '',
        notes: ev.notes || '',
      }))
    );

    const parsedStats = safeParseJson<Partial<MatchStats>>(
      selectedFixture.resultDetail?.statsJson,
      {}
    );
    setStats({ ...DEFAULT_STATS, ...parsedStats });

    const rawLineupsStr = selectedFixture.resultDetail?.lineupsJson || '';
    const parsedLineups = safeParseJson<Partial<MatchLineups>>(rawLineupsStr, {});
    const draftKey = `itex_lineup_draft_${selectedFixture.id}`;
    let restoredLocalDraft: Partial<MatchLineups> | null = null;
    if (fixtureChanged && typeof window !== 'undefined') {
      try {
        const storedDraft = window.sessionStorage.getItem(draftKey);
        if (storedDraft) {
          const parsedDraft = JSON.parse(storedDraft) as Partial<MatchLineups>;
          if (parsedDraft && typeof parsedDraft === 'object') {
            restoredLocalDraft = parsedDraft;
          }
        }
      } catch {
        // ignore storage parse failure
      }
    }

    const shouldApplyServerLineups =
      fixtureChanged || (!lineupsDirtyRef.current && rawLineupsStr !== lastSyncedLineupsJsonRef.current);

    if (shouldApplyServerLineups) {
      const effectiveLineupSource = restoredLocalDraft ?? parsedLineups;
      lastSyncedLineupsJsonRef.current = rawLineupsStr;
      if (restoredLocalDraft) {
        lineupsDirtyRef.current = true;
        setLineupsDirty(true);
      } else {
        lineupsDirtyRef.current = false;
        setLineupsDirty(false);
      }

      setHomeFormation(effectiveLineupSource.homeFormation || '4-3-3');
      setAwayFormation(effectiveLineupSource.awayFormation || '4-2-3-1');
      const resolveCoachList = (
        teamId: number | null | undefined,
        summary?: { managerName?: string; assistantManagers?: string[] } | null
      ) => {
        const matchedTeam = teamId ? teams.find((t) => t.id === teamId) : undefined;
        const headCoach = (matchedTeam?.managerName || summary?.managerName || '').trim();
        const headKey = headCoach.toLowerCase();
        const rawAssistants = Array.isArray(matchedTeam?.assistantManagers)
          ? matchedTeam.assistantManagers
          : Array.isArray(summary?.assistantManagers)
            ? summary.assistantManagers
            : [];
        const seen = new Set<string>();
        const assistants: string[] = [];
        for (const item of rawAssistants) {
          const clean = (item || '').trim();
          if (!clean) continue;
          const key = clean.toLowerCase();
          if ((headKey && key === headKey) || seen.has(key)) continue;
          seen.add(key);
          assistants.push(clean);
        }
        return { headCoach, assistants };
      };
      const initHomeCoaches = resolveCoachList(selectedFixture.homeTeamId, selectedFixture.homeTeam);
      const initAwayCoaches = resolveCoachList(selectedFixture.awayTeamId, selectedFixture.awayTeam);
      const savedHomeMgr = (effectiveLineupSource.homeManager || '').trim();
      const savedAwayMgr = (effectiveLineupSource.awayManager || '').trim();
      if (!savedHomeMgr || (initHomeCoaches.headCoach && savedHomeMgr.toLowerCase() === initHomeCoaches.headCoach.toLowerCase())) {
        setHomeManager('');
        setHomeManagerCustom(false);
      } else {
        const matchedHomeAsst = initHomeCoaches.assistants.find(
          (a) => a.toLowerCase() === savedHomeMgr.toLowerCase()
        );
        setHomeManager(matchedHomeAsst ?? savedHomeMgr);
        setHomeManagerCustom(!matchedHomeAsst);
      }
      if (!savedAwayMgr || (initAwayCoaches.headCoach && savedAwayMgr.toLowerCase() === initAwayCoaches.headCoach.toLowerCase())) {
        setAwayManager('');
        setAwayManagerCustom(false);
      } else {
        const matchedAwayAsst = initAwayCoaches.assistants.find(
          (a) => a.toLowerCase() === savedAwayMgr.toLowerCase()
        );
        setAwayManager(matchedAwayAsst ?? savedAwayMgr);
        setAwayManagerCustom(!matchedAwayAsst);
      }
      setHomeStarting(
        Array.isArray(effectiveLineupSource.homeStarting) ? effectiveLineupSource.homeStarting : []
      );
      setHomeSubs(Array.isArray(effectiveLineupSource.homeSubs) ? effectiveLineupSource.homeSubs : []);
      setAwayStarting(
        Array.isArray(effectiveLineupSource.awayStarting) ? effectiveLineupSource.awayStarting : []
      );
      setAwaySubs(Array.isArray(effectiveLineupSource.awaySubs) ? effectiveLineupSource.awaySubs : []);
      setLineupsPublished(Boolean(parsedLineups.published));
      setLineupsPublishedAt(parsedLineups.publishedAt || '');
      const defaultHomeKit =
        effectiveLineupSource.homeKitColor || selectedFixture.homeTeam?.primaryColor || '#1D6FF2';
      const defaultHomeGkKit = effectiveLineupSource.homeGkKitColor || '#F59E0B';
      const defaultAwayKit =
        effectiveLineupSource.awayKitColor || selectedFixture.awayTeam?.primaryColor || '#DC2626';
      const defaultAwayGkKit = effectiveLineupSource.awayGkKitColor || '#0D9488';
      setHomeKitColor(defaultHomeKit);
      setHomeNumberColor(
        effectiveLineupSource.homeNumberColor || getContrastingTextColor(defaultHomeKit)
      );
      setHomeGkKitColor(defaultHomeGkKit);
      setHomeGkNumberColor(
        effectiveLineupSource.homeGkNumberColor || getContrastingTextColor(defaultHomeGkKit)
      );
      setAwayKitColor(defaultAwayKit);
      setAwayNumberColor(
        effectiveLineupSource.awayNumberColor || getContrastingTextColor(defaultAwayKit)
      );
      setAwayGkKitColor(defaultAwayGkKit);
      setAwayGkNumberColor(
        effectiveLineupSource.awayGkNumberColor || getContrastingTextColor(defaultAwayGkKit)
      );
    }

    const parsedCommentary = safeParseJson<MatchCommentaryItem[]>(
      selectedFixture.resultDetail?.commentaryJson,
      []
    );
    setCommentary(
      Array.isArray(parsedCommentary) ? sortCommentaryNewestFirst(parsedCommentary, fxHalfDur) : []
    );

    if (fixtureChanged) {
      setConfirmDialog(false);
      setConfirmEndMatch(false);
      setQuickTeamId(String(selectedFixture.homeTeamId));
      setQuickEventType('');
      setQuickPlayerFilter('');
      setQuickPlayerId('');
      setQuickPlayerName('');
      setQuickAssistName('');
      setQuickDismissalReason('violent_conduct');
      setQuickSubReason('tactical');
      setQuickMinute('');
      setQuickCommentary('');
      setEventPlayerSearch('');
      setEditingEventId(null);
      setEditingEventPlayerId('');
      setEditingEventPlayerName('');
      setEditingEventAssistName('');
    }
  }, [
    selectedFixture?.id,
    selectedFixture?.homeScore,
    selectedFixture?.awayScore,
    selectedFixture?.livePeriod,
    selectedFixture?.liveMinute,
    selectedFixture?.addedTimeFirstHalf,
    selectedFixture?.addedTimeSecondHalf,
    selectedFixture?.liveClockStartedAt,
    selectedFixture?.events?.length,
    selectedFixture?.events?.map((e) => `${e.id}:${e.playerName}:${e.assistPlayerName}:${e.minute}`).join('|'),
    selectedFixture?.resultDetail?.commentaryJson,
    selectedFixture?.resultDetail?.statsJson,
    selectedFixture?.resultDetail?.lineupsJson,
  ]);

  // Keep mobile/desktop lineup selections backed up safely in sessionStorage until saved/published
  useEffect(() => {
    if (!selectedFixture?.id || !lineupsDirtyRef.current || typeof window === 'undefined') return;
    try {
      const draft: Partial<MatchLineups> = {
        homeFormation,
        awayFormation,
        homeManager,
        awayManager,
        homeKitColor,
        homeNumberColor,
        homeGkKitColor,
        homeGkNumberColor,
        awayKitColor,
        awayNumberColor,
        awayGkKitColor,
        awayGkNumberColor,
        homeStarting,
        homeSubs,
        awayStarting,
        awaySubs,
      };
      window.sessionStorage.setItem(`itex_lineup_draft_${selectedFixture.id}`, JSON.stringify(draft));
    } catch {
      // ignore quota error
    }
  }, [
    selectedFixture?.id,
    lineupsDirty,
    homeFormation,
    awayFormation,
    homeManager,
    awayManager,
    homeKitColor,
    homeNumberColor,
    homeGkKitColor,
    homeGkNumberColor,
    awayKitColor,
    awayNumberColor,
    awayGkKitColor,
    awayGkNumberColor,
    homeStarting,
    homeSubs,
    awayStarting,
    awaySubs,
  ]);

  const homePlayers = selectedFixture?.homeTeamId
    ? [...(playersByTeam.get(selectedFixture.homeTeamId) ?? [])].sort(comparePlayersByPosition)
    : [];
  const awayPlayers = selectedFixture?.awayTeamId
    ? [...(playersByTeam.get(selectedFixture.awayTeamId) ?? [])].sort(comparePlayersByPosition)
    : [];
  const combinedPlayers = [...homePlayers, ...awayPlayers];
  const [penHomeInput, setPenHomeInput] = useState<string>('');
  const [penAwayInput, setPenAwayInput] = useState<string>('');

  useEffect(() => {
    setPenHomeInput(
      selectedFixture?.penaltiesHomeScore !== null && selectedFixture?.penaltiesHomeScore !== undefined
        ? String(selectedFixture.penaltiesHomeScore)
        : ''
    );
    setPenAwayInput(
      selectedFixture?.penaltiesAwayScore !== null && selectedFixture?.penaltiesAwayScore !== undefined
        ? String(selectedFixture.penaltiesAwayScore)
        : ''
    );
  }, [selectedFixture?.id, selectedFixture?.penaltiesHomeScore, selectedFixture?.penaltiesAwayScore]);

  const buildCoachOptions = (
    teamId: number | null | undefined,
    summary?: { managerName?: string; assistantManagers?: string[] } | null
  ) => {
    const matchedTeam = teamId ? teams.find((t) => t.id === teamId) : undefined;
    const headCoach = (matchedTeam?.managerName || summary?.managerName || '').trim();
    const headKey = headCoach.toLowerCase();
    const rawAssistants = Array.isArray(matchedTeam?.assistantManagers)
      ? matchedTeam.assistantManagers
      : Array.isArray(summary?.assistantManagers)
        ? summary.assistantManagers
        : [];
    const seen = new Set<string>();
    const assistants: string[] = [];
    for (const item of rawAssistants) {
      const clean = (item || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if ((headKey && key === headKey) || seen.has(key)) continue;
      seen.add(key);
      assistants.push(clean);
    }
    return { headCoach, assistants };
  };

  const homeCoaches = useMemo(
    () => buildCoachOptions(selectedFixture?.homeTeamId, selectedFixture?.homeTeam),
    [selectedFixture?.homeTeamId, selectedFixture?.homeTeam, teams]
  );
  const awayCoaches = useMemo(
    () => buildCoachOptions(selectedFixture?.awayTeamId, selectedFixture?.awayTeam),
    [selectedFixture?.awayTeamId, selectedFixture?.awayTeam, teams]
  );
  const effectiveHomeManager = homeManager.trim() || homeCoaches.headCoach;
  const effectiveAwayManager = awayManager.trim() || awayCoaches.headCoach;
  const homeTeamMeta = teams.find((t) => t.id === selectedFixture?.homeTeamId);
  const awayTeamMeta = teams.find((t) => t.id === selectedFixture?.awayTeamId);
  const resolveMgrPhoto = (
    chosenName: string,
    headCoachName: string,
    headPhotoUrl?: string | null,
    assistantProfiles?: Array<{ name: string; photoUrl?: string; bio?: string }>
  ) => {
    const chosen = chosenName.trim().toLowerCase();
    const head = headCoachName.trim().toLowerCase();
    if (!chosen || (head && chosen === head)) {
      return (headPhotoUrl || '').trim();
    }
    const asst = Array.isArray(assistantProfiles)
      ? assistantProfiles.find((a) => a.name.trim().toLowerCase() === chosen)
      : undefined;
    return (asst?.photoUrl || '').trim();
  };
  const effectiveHomeManagerPhotoUrl = resolveMgrPhoto(
    effectiveHomeManager,
    homeCoaches.headCoach,
    homeTeamMeta?.managerPhotoUrl || selectedFixture?.homeTeam?.managerPhotoUrl,
    homeTeamMeta?.assistantManagerProfiles || selectedFixture?.homeTeam?.assistantManagerProfiles
  );
  const effectiveAwayManagerPhotoUrl = resolveMgrPhoto(
    effectiveAwayManager,
    awayCoaches.headCoach,
    awayTeamMeta?.managerPhotoUrl || selectedFixture?.awayTeam?.managerPhotoUrl,
    awayTeamMeta?.assistantManagerProfiles || selectedFixture?.awayTeam?.assistantManagerProfiles
  );

  const redCardsCount = useMemo(() => {
    if (!selectedFixture) return { home: 0, away: 0 };
    return computeTeamRedCards(
      events.map((ev) => ({
        teamId: ev.teamId,
        playerId: ev.playerId ? Number(ev.playerId) : null,
        playerName: ev.playerName,
        eventType: ev.eventType,
      })),
      selectedFixture.homeTeamId ?? 0,
      selectedFixture.awayTeamId ?? 0
    );
  }, [events, selectedFixture]);

  const derivedStats = useMemo(() => {
    if (!selectedFixture) return stats;
    return deriveStatsFromEvents(
      events,
      selectedFixture.homeTeamId ?? 0,
      selectedFixture.awayTeamId ?? 0,
      stats
    );
  }, [events, selectedFixture, stats]);

  const addEventRow = () => {
    if (!selectedFixture) return;
    const min = Number(liveMinute) || 1;
    setEvents((prev) => [
      ...prev,
      {
        teamId: selectedFixture.homeTeamId ?? 0,
        playerId: '',
        playerName: '',
        assistPlayerName: '',
        eventType: 'goal',
        minute: min,
        displayMinute: formatMatchMinuteDisplay(
          min,
          livePeriod,
          Number(added1st) || 0,
          Number(added2nd) || 0,
          halfDur
        ),
        dismissalReason: '',
        subReason: '',
        notes: '',
      },
    ]);
  };

  const updateEventRow = (idx: number, patch: Partial<EventDraft>) => {
    setEvents((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const removeEventRow = (idx: number) => {
    setEvents((prev) => prev.filter((_, i) => i !== idx));
  };

  const addCommentaryRow = () => {
    const activeMin =
      selectedFixture?.status === 'live' && !liveMinuteEdited
        ? computedLiveMin
        : Number(liveMinute) || 1;
    setCommentary((prev) => [
      {
        id: `c-${Date.now()}`,
        minute: activeMin,
        displayMinute: formatMatchMinuteDisplay(
          activeMin,
          selectedFixture?.livePeriod || livePeriod,
          Number(added1st) || 0,
          Number(added2nd) || 0,
          halfDur
        ),
        type: 'info',
        text: '',
      },
      ...prev,
    ]);
  };

  const discardUnsavedLineupEdits = () => {
    if (!selectedFixture) return;
    if (typeof window !== 'undefined') {
      try {
        window.sessionStorage.removeItem(`itex_lineup_draft_${selectedFixture.id}`);
      } catch {
        // ignore
      }
    }
    const parsedLineups = safeParseJson<Partial<MatchLineups>>(
      selectedFixture.resultDetail?.lineupsJson,
      {}
    );
    lastSyncedLineupsJsonRef.current = selectedFixture.resultDetail?.lineupsJson || '';
    markLineupsDirty(false);
    setHomeFormation(parsedLineups.homeFormation || '4-3-3');
    setAwayFormation(parsedLineups.awayFormation || '4-2-3-1');
    setHomeStarting(Array.isArray(parsedLineups.homeStarting) ? parsedLineups.homeStarting : []);
    setHomeSubs(Array.isArray(parsedLineups.homeSubs) ? parsedLineups.homeSubs : []);
    setAwayStarting(Array.isArray(parsedLineups.awayStarting) ? parsedLineups.awayStarting : []);
    setAwaySubs(Array.isArray(parsedLineups.awaySubs) ? parsedLineups.awaySubs : []);
    setFeedback({ type: 'ok', text: 'Reverted unsaved lineup edits back to saved match lineups.' });
  };

  const populateLineupsFromRoster = () => {
    markLineupsDirty(true);
    setHomeStarting(
      homePlayers.slice(0, 11).map((p, idx) => ({
        playerId: p.id,
        name: p.fullName,
        jerseyName: p.jerseyName || '',
        shirtNumber: p.shirtNumber,
        position: normalizePlayerPosition(p.position),
        isCaptain: idx === 0,
      }))
    );
    setHomeSubs(
      homePlayers.slice(11).map((p) => ({
        playerId: p.id,
        name: p.fullName,
        jerseyName: p.jerseyName || '',
        shirtNumber: p.shirtNumber,
        position: normalizePlayerPosition(p.position),
      }))
    );
    setAwayStarting(
      awayPlayers.slice(0, 11).map((p, idx) => ({
        playerId: p.id,
        name: p.fullName,
        jerseyName: p.jerseyName || '',
        shirtNumber: p.shirtNumber,
        position: normalizePlayerPosition(p.position),
        isCaptain: idx === 0,
      }))
    );
    setAwaySubs(
      awayPlayers.slice(11).map((p) => ({
        playerId: p.id,
        name: p.fullName,
        jerseyName: p.jerseyName || '',
        shirtNumber: p.shirtNumber,
        position: normalizePlayerPosition(p.position),
      }))
    );
  };

  const submitResult = async (action: 'draft' | 'live' | 'confirm') => {
    if (!selectedFixture) return;
    if (!isValidFormation(homeFormation) || !isValidFormation(awayFormation)) {
      setFeedback({
        type: 'err',
        text: 'Invalid formation format. Use e.g. 4-3-3 or 4-2-3-1 totaling 2–10 outfield players.',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    setConfirmDialog(false);
    try {
      const lineupsPayload: MatchLineups = {
        published: lineupsPublished,
        publishedAt: lineupsPublishedAt || undefined,
        homeFormation: homeFormation.trim(),
        awayFormation: awayFormation.trim(),
        homeManager,
        awayManager,
        homeManagerPhotoUrl: effectiveHomeManagerPhotoUrl,
        awayManagerPhotoUrl: effectiveAwayManagerPhotoUrl,
        homeKitColor,
        homeNumberColor,
        homeGkKitColor,
        homeGkNumberColor,
        awayKitColor,
        awayNumberColor,
        awayGkKitColor,
        awayGkNumberColor,
        homeStarting,
        homeSubs,
        awayStarting,
        awaySubs,
      };
      const effectiveLiveMinuteToSend =
        action === 'live' && selectedFixture.status === 'live' && !liveMinuteEdited
          ? computedLiveMin
          : liveMinute === ''
            ? null
            : Number(liveMinute);
      const res = await authFetch('/api/admin/results', {
        method: 'POST',
        body: JSON.stringify({
          fixtureId: selectedFixture.id,
          homeGoals: Number(homeGoals),
          awayGoals: Number(awayGoals),
          halfTimeHome: halfTimeHome === '' ? null : Number(halfTimeHome),
          halfTimeAway: halfTimeAway === '' ? null : Number(halfTimeAway),
          liveMinute: effectiveLiveMinuteToSend,
          clockOverride: liveMinuteEdited,
          livePeriod,
          addedTimeFirstHalf: Math.max(0, Number(added1st) || 0),
          addedTimeSecondHalf: Math.max(0, Number(added2nd) || 0),
          attendance: attendance === '' ? null : Number(attendance),
          referee,
          motmPlayerId: motmPlayerId ? Number(motmPlayerId) : null,
          matchReport,
          stats: derivedStats,
          lineups: lineupsPayload,
          commentary: sortCommentaryNewestFirst(commentary.filter((c) => c.text.trim()), halfDur),
          events: events.map((ev) => {
            const teamRoster = playersByTeam.get(Number(ev.teamId)) ?? [];
            const matchedAssist = ev.assistPlayerName
              ? teamRoster.find(
                  (p) =>
                    p.fullName === ev.assistPlayerName ||
                    resolveShortJerseyName(p.fullName, p.jerseyName) === ev.assistPlayerName
                )
              : undefined;
            return {
              id: ev.id,
              teamId: Number(ev.teamId),
              playerId: ev.playerId ? Number(ev.playerId) : null,
              playerName: ev.playerName,
              assistPlayerId: matchedAssist ? matchedAssist.id : null,
              assistPlayerName: ev.assistPlayerName,
              eventType: ev.eventType,
              minute: Number(ev.minute),
              displayMinute: ev.displayMinute?.trim() || undefined,
              dismissalReason: ev.dismissalReason || undefined,
              subReason: ev.eventType === 'substitution' ? ev.subReason || 'tactical' : undefined,
              notes: ev.notes,
            };
          }),
          action,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save result.');
      markLineupsDirty(false);
      lastSyncedLineupsJsonRef.current = JSON.stringify(lineupsPayload);
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(`itex_lineup_draft_${selectedFixture.id}`);
        } catch {
          // ignore
        }
      }
      if (body.fixture) onFixturePatched?.(body.fixture);
      setLiveMinuteEdited(false);

      setFeedback({
        type: 'ok',
        text:
          action === 'confirm'
            ? 'Result confirmed & published! Standings, form, and player stats updated transactionally.'
            : action === 'live'
              ? `Live match state updated (${homeGoals}-${awayGoals}, ${effectiveLiveMinuteToSend ?? computedLiveMin}' ${livePeriod}) and pushed to supporters!`
              : 'Match result saved as draft (not yet counted in public standings).',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const publishLineups = async () => {
    if (!selectedFixture) return;
    if (!isValidFormation(homeFormation) || !isValidFormation(awayFormation)) {
      setFeedback({
        type: 'err',
        text: 'Invalid formation format. Use e.g. 4-3-3 or 4-2-3-1 totaling 2–10 outfield players.',
      });
      return;
    }
    if (homeStarting.length === 0 && awayStarting.length === 0) {
      setFeedback({
        type: 'err',
        text: 'Add Starting XI players before publishing lineups to supporters.',
      });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const lineupsPayload: MatchLineups = {
        published: true,
        publishedAt: new Date().toISOString(),
        homeFormation: homeFormation.trim(),
        awayFormation: awayFormation.trim(),
        homeManager,
        awayManager,
        homeManagerPhotoUrl: effectiveHomeManagerPhotoUrl,
        awayManagerPhotoUrl: effectiveAwayManagerPhotoUrl,
        homeKitColor,
        homeNumberColor,
        homeGkKitColor,
        homeGkNumberColor,
        awayKitColor,
        awayNumberColor,
        awayGkKitColor,
        awayGkNumberColor,
        homeStarting,
        homeSubs,
        awayStarting,
        awaySubs,
      };
      const res = await authFetch(`/api/admin/matches/${selectedFixture.id}/publish-lineups`, {
        method: 'POST',
        body: JSON.stringify({ lineups: lineupsPayload }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to publish lineups.');
      markLineupsDirty(false);
      lastSyncedLineupsJsonRef.current = JSON.stringify(lineupsPayload);
      if (typeof window !== 'undefined') {
        try {
          window.sessionStorage.removeItem(`itex_lineup_draft_${selectedFixture.id}`);
        } catch {
          // ignore
        }
      }
      if (body.fixture) onFixturePatched?.(body.fixture);
      setLineupsPublished(true);
      setLineupsPublishedAt(lineupsPayload.publishedAt || '');
      setFeedback({
        type: 'ok',
        text:
          selectedFixture.status === 'scheduled'
            ? 'Official lineups published publicly and supporter notification sent! Match remains Scheduled until you kick off.'
            : 'Official lineups published publicly and supporter notification sent!',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({
        type: 'err',
        text: err instanceof Error ? err.message : 'Failed to publish lineups.',
      });
    } finally {
      setBusy(false);
    }
  };

  const applyLiveAction = async (
    actionType:
      | 'kickoff'
      | 'halftime'
      | 'second_half'
      | 'extra_time_start'
      | 'extra_time_ht'
      | 'extra_time_second_half'
      | 'start_penalties'
      | 'set_penalties'
      | 'end_match'
      | 'pause'
      | 'resume'
      | 'set_added_time'
      | 'quick_event'
      | 'remove_event'
      | 'edit_event',
    overridePayload?: Record<string, unknown>
  ) => {
    if (!selectedFixture) return;
    setBusy(true);
    setFeedback(null);
    setConfirmEndMatch(false);
    try {
      const payload: Record<string, unknown> = { actionType, ...(overridePayload || {}) };
      const res = await authFetch(`/api/admin/matches/${selectedFixture.id}/live-action`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Live update failed.');
      if (body.fixture) onFixturePatched?.(body.fixture);
      setLiveMinuteEdited(false);

      if (actionType === 'quick_event') {
        setQuickEventType('');
        setQuickPlayerFilter('');
        setQuickPlayerId('');
        setQuickPlayerName('');
        setQuickAssistName('');
        setQuickDismissalReason('violent_conduct');
        setQuickMinute('');
        setQuickCommentary('');
      } else if (actionType === 'edit_event') {
        setEditingEventId(null);
        setEditingEventPlayerId('');
        setEditingEventPlayerName('');
        setEditingEventAssistName('');
      }
      setFeedback({
        type: 'ok',
        text:
          actionType === 'kickoff'
            ? "Match kicked off! Live minute clock started automatically from 1'."
            : actionType === 'halftime'
              ? "1st half ended! Half-time set and live clock paused."
              : actionType === 'second_half'
                ? `2nd half started! Live minute clock running from ${shStartMin}'.`
                : actionType === 'extra_time_start'
                  ? 'Extra Time 1st Half started!'
                  : actionType === 'extra_time_ht'
                    ? 'Extra Time Half Time paused.'
                    : actionType === 'extra_time_second_half'
                      ? 'Extra Time 2nd Half started!'
                      : actionType === 'start_penalties'
                        ? 'Penalty shootout started!'
                        : actionType === 'set_penalties'
                          ? `Penalty shootout score saved: ${body.penaltiesHomeScore ?? 0}-${body.penaltiesAwayScore ?? 0}.`
                : actionType === 'end_match'
                  ? (() => {
                      const fxSeason = seasons.find((s) => s.id === selectedFixture.seasonId);
                      const isFriendly =
                        selectedFixture.stage === 'friendly' || fxSeason?.competitionType === 'friendly';
                      const isKo =
                        !isFriendly &&
                        (isKnockoutStage(selectedFixture.stage) || fxSeason?.competitionType === 'knockout');
                      const isGroup =
                        !isFriendly &&
                        !isKo &&
                        (selectedFixture.stage === 'group_stage' ||
                          fxSeason?.competitionType === 'cup_groups_knockout');
                      return isFriendly
                        ? 'Full-time whistle! Friendly match ended and final result published.'
                        : isKo
                          ? 'Full-time whistle! Knockout tie ended and final result published.'
                          : isGroup
                            ? 'Full-time whistle! Match ended, group standings updated, and final result published.'
                            : 'Full-time whistle! Match ended, standings recalculated, and final result published.';
                    })()
                  : actionType === 'pause'
                    ? `Live clock paused at ${body.nextMinute}'.`
                    : actionType === 'resume'
                      ? `Live clock resumed from ${body.nextMinute}'.`
                      : actionType === 'set_added_time'
                        ? overridePayload?.targetHalf === 2
                          ? `2nd half added time updated: +${body.addedTimeSecondHalf ?? 0}' (after ${fullDur}').`
                          : `1st half added time updated: +${body.addedTimeFirstHalf ?? 0}' (after ${halfDur}').`
                        : actionType === 'remove_event'
                          ? `Event removed/disallowed. Match score automatically recounted to ${body.nextHomeGoals}-${body.nextAwayGoals}.`
                          : actionType === 'edit_event'
                            ? 'Goal scorer & assistor updated cleanly!'
                            : body.escalatedSecondYellow
                              ? `2nd Yellow Card automatically triggered a Red Card dismissal (${body.nextHomeGoals}-${body.nextAwayGoals}, ${body.nextMinute}')!`
                              : `Live update published (${body.nextHomeGoals}-${body.nextAwayGoals}, ${body.nextMinute}') and pushed to supporters!`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Live action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleSquadPlayerRole = (
    side: 'home' | 'away',
    player: PlayerItem,
    target: 'starting' | 'sub' | 'remove'
  ) => {
    const currentStarting = side === 'home' ? homeStarting : awayStarting;
    const alreadyInStarting = currentStarting.some(
      (p) => p.playerId === player.id || p.name === player.fullName
    );
    if (target === 'starting' && !alreadyInStarting && currentStarting.length >= 11) {
      setFeedback({
        type: 'err',
        text: 'Starting XI is limited to 11 players. Remove a starter first or assign this player as Sub.',
      });
      return;
    }

    markLineupsDirty(true);
    const entry: MatchLineupPlayer = {
      playerId: player.id,
      name: player.fullName,
      jerseyName: player.jerseyName || '',
      shirtNumber: player.shirtNumber,
      position: normalizePlayerPosition(player.position),
    };
    const setSt = side === 'home' ? setHomeStarting : setAwayStarting;
    const setSb = side === 'home' ? setHomeSubs : setAwaySubs;
    setSt((prev) => {
      const filtered = prev.filter((p) => p.playerId !== player.id && p.name !== player.fullName);
      if (target === 'starting') return [...filtered, entry];
      return filtered;
    });
    setSb((prev) => {
      const filtered = prev.filter((p) => p.playerId !== player.id && p.name !== player.fullName);
      if (target === 'sub') return [...filtered, entry];
      return filtered;
    });
  };

  const updateLineupPlayerPosition = (
    side: 'home' | 'away',
    player: PlayerItem,
    newPos: string
  ) => {
    markLineupsDirty(true);
    const updater = (prev: MatchLineupPlayer[]) =>
      prev.map((item) =>
        item.playerId === player.id || item.name === player.fullName
          ? { ...item, position: newPos }
          : item
      );
    if (side === 'home') {
      setHomeStarting(updater);
      setHomeSubs(updater);
    } else {
      setAwayStarting(updater);
      setAwaySubs(updater);
    }
  };

  const toggleCaptain = (side: 'home' | 'away', playerName: string) => {
    markLineupsDirty(true);
    const setter = side === 'home' ? setHomeStarting : setAwayStarting;
    setter((prev) =>
      prev.map((p) => ({
        ...p,
        isCaptain: p.name === playerName ? !p.isCaptain : false,
      }))
    );
  };

  return (
    <div className="space-y-5">
      {mode === 'live' && (
        <div className="bg-[#091833] border border-emerald-700/60 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
              <h2 className="font-display text-lg font-extrabold text-white tracking-wide">
                Live Match Center ({globalLiveList.length} Live Across All Competitions)
              </h2>
            </div>
            <span className="text-xs text-slate-300">
              All active live matches from every competition appear here—tap any match to manage it immediately without switching competitions manually.
            </span>
          </div>
          {globalLiveList.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {globalLiveList.map((lf) => (
                <button
                  key={lf.id}
                  type="button"
                  onClick={() => {
                    if (lf.seasonId && lf.seasonId !== selectedSeasonId) {
                      pendingFixtureIdRef.current = lf.id;
                      onSelectSeason(lf.seasonId);
                    }
                    setSelectedFixtureId(lf.id);
                  }}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 border transition-colors ${
                    selectedFixture?.id === lf.id
                      ? 'bg-emerald-600 border-emerald-400 text-white'
                      : 'bg-[#0E2242] border-[#1E3A6B] text-slate-200 hover:border-emerald-500'
                  }`}
                >
                  <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
                  <span>
                    {lf.homeTeam?.shortName} {lf.homeScore ?? 0}-{lf.awayScore ?? 0}{' '}
                    {lf.awayTeam?.shortName}
                  </span>
                  <span className="font-mono-tabular text-[#F5C518]">{formatLiveClockBadge(lf)}</span>
                  {lf.seasonName && (
                    <span className="px-1.5 py-0.5 rounded bg-[#071428]/75 text-[10px] text-sky-300 font-semibold max-w-[140px] truncate">
                      {lf.seasonName}
                    </span>
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <select
          aria-label="Season Selector"
          value={selectedSeasonId ?? ''}
          onChange={(e) => onSelectSeason(Number(e.target.value))}
          className="min-h-[42px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm font-semibold rounded-xl px-4"
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </select>

        <select
          aria-label="Select Match to Record or Correct Result"
          value={selectedFixture?.id ?? ''}
          onChange={(e) => setSelectedFixtureId(Number(e.target.value))}
          className="flex-1 min-w-[260px] min-h-[42px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm font-semibold rounded-xl px-4"
        >
          {orderedFixtures.map((fx) => (
            <option key={fx.id} value={fx.id}>
              {formatStageLabel(fx.stage, fx.matchweek)} · {fx.homeTeam?.name} vs {fx.awayTeam?.name} ({formatDateShort(fx.matchDate)} · {fx.status === 'live' ? `LIVE ${formatLiveClockBadge(fx)}` : statusLabel(fx.status)})
            </option>
          ))}
        </select>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-600 text-emerald-200'
              : 'bg-red-950/60 border-red-600 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {!selectedFixture ? (
        <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-8 text-center text-sm text-slate-300">
          No fixtures available in this season yet. Create a fixture first.
        </div>
      ) : (
        <form
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            setConfirmDialog(true);
          }}
          className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-5"
        >
          {/* Clean Matchday Scoreboard Banner */}
          <div className="bg-[#091833] border border-[#18315A] rounded-2xl p-4 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
              <span>
                {formatStageLabel(selectedFixture.stage, selectedFixture.matchweek)} · {formatDateShort(selectedFixture.matchDate)} {selectedFixture.kickoffTime}
                {selectedFixture.venueName ? ` · ${selectedFixture.venueName}` : ''}
              </span>
              <span className="text-[#F5C518] font-semibold inline-flex items-center gap-1.5">
                {selectedFixture.status === 'live' ? (
                  <>
                    <Timer className="w-3.5 h-3.5 text-emerald-400" />
                    LIVE {liveClockDisplay} · {selectedFixture.livePeriod || 'In Play'}
                    {selectedFixture.liveClockRunning ? ' (Running)' : ' (Paused)'}
                  </>
                ) : selectedFixture.resultDetail?.status === 'draft' ? (
                  'Draft Saved'
                ) : (
                  statusLabel(selectedFixture.status)
                )}
              </span>
            </div>

            <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 sm:gap-3">
              <div className="flex items-center justify-end gap-2 min-w-0">
                <div className="text-right min-w-0">
                  <span className="block font-display text-[clamp(0.85rem,3vw,1.25rem)] font-bold text-white truncate">
                    {selectedFixture.homeTeam?.name}
                  </span>
                </div>
                <TeamBadge
                  name={selectedFixture.homeTeam?.name ?? 'Home'}
                  shortName={selectedFixture.homeTeam?.shortName}
                  badgeUrl={selectedFixture.homeTeam?.badgeUrl}
                  primaryColor={selectedFixture.homeTeam?.primaryColor}
                  secondaryColor={selectedFixture.homeTeam?.secondaryColor}
                  redCardsCount={redCardsCount.home}
                  size={34}
                />
              </div>
              <div className="shrink-0 whitespace-nowrap px-3 sm:px-4 py-1.5 rounded-xl bg-[#071428] border border-[#1E3A6B] text-center">
                <span className="block font-mono-tabular text-[clamp(1.2rem,4vw,1.875rem)] font-extrabold text-[#F5C518] leading-none whitespace-nowrap">
                  {homeGoals} - {awayGoals}
                </span>
              </div>
              <div className="flex items-center justify-start gap-2 min-w-0">
                <TeamBadge
                  name={selectedFixture.awayTeam?.name ?? 'Away'}
                  shortName={selectedFixture.awayTeam?.shortName}
                  badgeUrl={selectedFixture.awayTeam?.badgeUrl}
                  primaryColor={selectedFixture.awayTeam?.primaryColor}
                  secondaryColor={selectedFixture.awayTeam?.secondaryColor}
                  redCardsCount={redCardsCount.away}
                  size={34}
                />
                <div className="min-w-0">
                  <span className="block font-display text-[clamp(0.85rem,3vw,1.25rem)] font-bold text-white truncate">
                    {selectedFixture.awayTeam?.name}
                  </span>
                </div>
              </div>
            </div>

            {/* Guided Match Phase Stepper + Independent Added Time Controls */}
            <div className="border-t border-[#18315A] pt-3 flex flex-wrap items-center justify-between gap-3">
              {(() => {
                const isLive = selectedFixture.status === 'live';
                const isFinished = selectedFixture.status === 'full_time';
                const canKickoff = !isLive && !isFinished;
                const canEnd1H = isLive && selectedFixture.livePeriod === '1st Half';
                const canStart2H = isLive && selectedFixture.livePeriod === 'Half Time';
                const isKnockout = isKnockoutStage(selectedFixture.stage);
                const canEnd2H =
                  isLive &&
                  ['2nd Half', 'Added Time', 'ET 1st Half', 'ET Half Time', 'ET 2nd Half', 'Penalties'].includes(
                    selectedFixture.livePeriod || ''
                  );
                const canStartEt1 =
                  isLive &&
                  isKnockout &&
                  (selectedFixture.livePeriod === '2nd Half' || selectedFixture.livePeriod === 'Added Time');
                const canEtHt = isLive && selectedFixture.livePeriod === 'ET 1st Half';
                const canStartEt2 = isLive && selectedFixture.livePeriod === 'ET Half Time';
                const canStartPens =
                  isLive &&
                  isKnockout &&
                  ['2nd Half', 'Added Time', 'ET 2nd Half'].includes(selectedFixture.livePeriod || '');
                const showPenInputs =
                  isKnockout &&
                  (selectedFixture.livePeriod === 'Penalties' ||
                    selectedFixture.penaltiesHomeScore !== null ||
                    selectedFixture.penaltiesAwayScore !== null ||
                    (isLive && homeGoals === awayGoals));
                const canPauseResume =
                  isLive &&
                  selectedFixture.livePeriod !== 'Half Time' &&
                  selectedFixture.livePeriod !== 'ET Half Time' &&
                  selectedFixture.livePeriod !== 'Penalties';

                return (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={busy || !canKickoff}
                      onClick={() => void applyLiveAction('kickoff')}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        canKickoff
                          ? 'bg-[#16A34A] hover:bg-[#15803D] text-white'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Kick Off 1st Half (1&apos;)
                    </button>

                    {isLive && (
                      selectedFixture.liveClockRunning ? (
                        <button
                          type="button"
                          disabled={busy || !canPauseResume}
                          onClick={() => void applyLiveAction('pause')}
                          className="min-h-[38px] px-3 rounded-xl bg-amber-900/75 hover:bg-amber-800 text-amber-100 text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Pause className="w-3.5 h-3.5" />
                          Pause Clock
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy || !canPauseResume}
                          onClick={() => void applyLiveAction('resume')}
                          className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Play className="w-3.5 h-3.5" />
                          Resume Clock
                        </button>
                      )
                    )}

                    <button
                      type="button"
                      disabled={busy || !canEnd1H}
                      onClick={() => void applyLiveAction('halftime')}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        canEnd1H
                          ? 'bg-amber-500 hover:bg-amber-400 text-[#071428] border-amber-300'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      End 1st Half (HT)
                    </button>

                    <button
                      type="button"
                      disabled={busy || !canStart2H}
                      onClick={() => void applyLiveAction('second_half')}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        canStart2H
                          ? 'bg-[#1D6FF2] hover:bg-[#155AD0] text-white border-blue-400'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start 2nd Half ({shStartMin}&apos;)
                    </button>

                    <button
                      type="button"
                      disabled={busy || !canEnd2H}
                      onClick={() => setConfirmEndMatch((v) => !v)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                        canEnd2H
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400'
                          : 'bg-slate-800 text-slate-400 border-slate-700'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      End Match (FT)
                    </button>

                    {isKnockout && (
                      <>
                        {canStartEt1 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void applyLiveAction('extra_time_start')}
                            className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400"
                          >
                            Start ET 1st Half
                          </button>
                        )}
                        {canEtHt && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void applyLiveAction('extra_time_ht')}
                            className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-amber-500 hover:bg-amber-400 text-[#071428] border border-amber-300"
                          >
                            ET Half Time
                          </button>
                        )}
                        {canStartEt2 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void applyLiveAction('extra_time_second_half')}
                            className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-indigo-600 hover:bg-indigo-500 text-white border border-indigo-400"
                          >
                            Start ET 2nd Half
                          </button>
                        )}
                        {canStartPens && selectedFixture.livePeriod !== 'Penalties' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void applyLiveAction('start_penalties')}
                            className="min-h-[38px] px-3 rounded-xl text-xs font-bold bg-purple-600 hover:bg-purple-500 text-white border border-purple-400"
                          >
                            Penalties
                          </button>
                        )}
                        {showPenInputs && (
                          <div className="flex items-center gap-1.5 bg-[#071428] border border-purple-500/60 rounded-xl px-2.5 py-1">
                            <span className="text-[11px] font-bold text-purple-300">Pens</span>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={penHomeInput}
                              onChange={(e) => setPenHomeInput(e.target.value)}
                              placeholder="H"
                              className="w-12 h-7 rounded bg-[#0E2242] border border-[#1E3A6B] text-white text-center font-mono-tabular text-xs font-bold"
                            />
                            <span className="text-slate-400 font-bold">-</span>
                            <input
                              type="number"
                              min={0}
                              max={50}
                              value={penAwayInput}
                              onChange={(e) => setPenAwayInput(e.target.value)}
                              placeholder="A"
                              className="w-12 h-7 rounded bg-[#0E2242] border border-[#1E3A6B] text-white text-center font-mono-tabular text-xs font-bold"
                            />
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void applyLiveAction('set_penalties', {
                                  penaltiesHomeScore: Number(penHomeInput) || 0,
                                  penaltiesAwayScore: Number(penAwayInput) || 0,
                                })
                              }
                              className="h-7 px-2.5 rounded bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold"
                            >
                              Save
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })()}

              {(() => {
                const effectivePeriod = selectedFixture.livePeriod || livePeriod;
                const effectiveMin =
                  selectedFixture.status === 'live' ? computedLiveMin : Number(liveMinute) || 1;
                const isSecondHalfActive =
                  effectivePeriod === '2nd Half' ||
                  effectivePeriod === 'Added Time' ||
                  (effectivePeriod !== '1st Half' &&
                    effectivePeriod !== 'Half Time' &&
                    effectiveMin > halfDur);
                return (
                  <div className="flex flex-wrap items-end gap-2">
                    {!isSecondHalfActive ? (
                      <div>
                        <label className="block text-[10px] text-amber-300 font-semibold">
                          1st Half +Min ({halfDur}+)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={added1st}
                          onChange={(e) => setAdded1st(e.target.value)}
                          title="1st Half Added Time (minutes)"
                          className="w-16 min-h-[36px] px-1.5 rounded-lg bg-[#071428] border border-amber-500/60 text-xs text-amber-300 font-mono-tabular text-center"
                        />
                      </div>
                    ) : (
                      <div>
                        <label className="block text-[10px] text-amber-300 font-semibold">
                          2nd Half +Min ({fullDur}+)
                        </label>
                        <input
                          type="number"
                          min={0}
                          max={30}
                          value={added2nd}
                          onChange={(e) => setAdded2nd(e.target.value)}
                          title="2nd Half Added Time (minutes)"
                          className="w-16 min-h-[36px] px-1.5 rounded-lg bg-[#071428] border border-amber-500/60 text-xs text-amber-300 font-mono-tabular text-center"
                        />
                      </div>
                    )}
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void applyLiveAction('set_added_time', {
                          targetHalf: isSecondHalfActive ? 2 : 1,
                          ...(isSecondHalfActive
                            ? { addedTimeSecondHalf: Math.max(0, Number(added2nd) || 0) }
                            : { addedTimeFirstHalf: Math.max(0, Number(added1st) || 0) }),
                        })
                      }
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#15315E] hover:bg-[#1D407A] border border-[#1E3A6B] text-[11px] font-bold text-amber-300"
                    >
                      {isSecondHalfActive ? 'Apply 2nd Half +Min' : 'Apply 1st Half +Min'}
                    </button>
                    <div>
                      <label className="block text-[10px] text-slate-400">Set Min ({halfDur}m/half)</label>
                      <input
                        type="number"
                        min={1}
                        max={130}
                        value={liveMinute}
                        onChange={(e) => {
                          setLiveMinuteEdited(true);
                          setLiveMinute(e.target.value);
                        }}
                        className="w-16 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] text-slate-400">Period</label>
                      <select
                        value={livePeriod}
                        onChange={(e) => setLivePeriod(e.target.value)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        <option value="1st Half">1st Half</option>
                        <option value="Half Time">Half Time</option>
                        <option value="2nd Half">2nd Half</option>
                        <option value="Added Time">Added Time</option>
                        <option value="Full Time">Full Time</option>
                      </select>
                    </div>
                  </div>
                );
              })()}
            </div>

            {confirmEndMatch && selectedFixture.status === 'live' && (
              <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-emerald-100">
                  <strong>End 2nd Half &amp; Finish Match?</strong> Final score{' '}
                  <span className="font-mono-tabular font-bold text-[#F5C518]">
                    {selectedFixture.homeTeam?.shortName} {homeGoals} - {awayGoals}{' '}
                    {selectedFixture.awayTeam?.shortName}
                  </span>{' '}
                  will be published
                  {(() => {
                    const fxSeason = seasons.find((s) => s.id === selectedFixture.seasonId);
                    const isFriendly =
                      selectedFixture.stage === 'friendly' || fxSeason?.competitionType === 'friendly';
                    const isKo =
                      !isFriendly &&
                      (isKnockoutStage(selectedFixture.stage) || fxSeason?.competitionType === 'knockout');
                    return isFriendly
                      ? ' as a friendly result.'
                      : isKo
                        ? ' as a knockout tie result.'
                        : ' and standings recalculated.';
                  })()}
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void applyLiveAction('end_match')}
                    className="min-h-[34px] px-3.5 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold"
                  >
                    Confirm Full Time
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmEndMatch(false)}
                    className="min-h-[34px] px-3 rounded-lg bg-[#071428] text-slate-200 text-xs font-semibold"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* User-Friendly Match Workspace Tabs */}
          <div className="flex flex-wrap gap-1.5 bg-[#091833] p-1.5 rounded-xl border border-[#18315A]">
            {(
              [
                { key: 'live', label: 'Live & Score' },
                { key: 'events', label: `Events & Scorers (${events.length})` },
                { key: 'lineups', label: 'Lineups & Pitch' },
                { key: 'stats', label: 'Match Stats' },
                { key: 'report', label: `Report & Commentary (${commentary.length})` },
              ] as const
            ).map((tabItem) => (
              <button
                key={tabItem.key}
                type="button"
                onClick={() => setWorkspaceTab(tabItem.key)}
                className={`min-h-[38px] px-3.5 rounded-lg text-xs font-bold transition-colors ${
                  workspaceTab === tabItem.key
                    ? 'bg-[#1D6FF2] text-white shadow-sm'
                    : 'text-slate-300 hover:text-white hover:bg-[#0E2242]'
                }`}
              >
                {tabItem.label}
              </button>
            ))}
          </div>

          {workspaceTab === 'live' && (
            <div className="space-y-4">
              {/* Instant Live Match Update Bar */}
              {selectedFixture.status !== 'full_time' && (() => {
                const selectedTeamIdNum = Number(quickTeamId || selectedFixture.homeTeamId);
                const roster = playersByTeam.get(selectedTeamIdNum) ?? [];
                const quickLineups: Partial<MatchLineups> = {
                  homeStarting,
                  homeSubs,
                  awayStarting,
                  awaySubs,
                };
                const quickPlayerStates = getFixturePlayerStates({
                  lineups: quickLineups,
                  events: events.map((ev) => ({
                    teamId: ev.teamId,
                    playerId: ev.playerId ? Number(ev.playerId) : null,
                    playerName: ev.playerName,
                    assistPlayerName: ev.assistPlayerName,
                    eventType: ev.eventType,
                    minute: ev.minute,
                  })),
                  squadPlayers: roster,
                  teamId: selectedTeamIdNum,
                  isHome: selectedTeamIdNum === selectedFixture.homeTeamId,
                });

                const filterTerm = quickPlayerFilter.trim().toLowerCase();
                const filterFn = (p: { fullName: string; jerseyName: string; shirtNumber: number | null; position: string }) => {
                  if (!filterTerm) return true;
                  return (
                    p.fullName.toLowerCase().includes(filterTerm) ||
                    p.jerseyName.toLowerCase().includes(filterTerm) ||
                    String(p.shirtNumber ?? '').includes(filterTerm) ||
                    p.position.toLowerCase().includes(filterTerm)
                  );
                };
                const sortFn = <T extends { position: string; shirtNumber: number | null; fullName?: string; name?: string }>(arr: T[]) =>
                  [...arr].sort(comparePlayersByPosition);

                const onPitchOpts = sortFn(quickPlayerStates.onPitch.filter(filterFn));
                const benchOpts = sortFn(quickPlayerStates.bench.filter(filterFn));
                const sentOffOpts = sortFn(quickPlayerStates.sentOff.filter(filterFn));
                const bookedYellowOpts = sortFn(quickPlayerStates.bookedOnYellow.filter(filterFn));

                const isNoEvent = !quickEventType;
                const isCommentary = quickEventType === 'commentary';
                const isTeamEvent = TEAM_MATCH_EVENT_TYPES.includes(quickEventType as never);
                const isSecondYellowEvent = quickEventType === 'second_yellow';
                const isRedEvent = quickEventType === 'red_card' || isSecondYellowEvent;
                const isOnPitchRestricted = ON_PITCH_RESTRICTED_EVENT_TYPES.includes(quickEventType as never);

                const hasPrimaryInput = Boolean(quickPlayerId) || Boolean(quickPlayerName.trim());
                const primarySentOff =
                  !isNoEvent &&
                  !isCommentary &&
                  !isTeamEvent &&
                  hasPrimaryInput &&
                  quickPlayerStates.isSentOff(quickPlayerId ? Number(quickPlayerId) : null, quickPlayerName);
                const primaryNotBookedForSecondYellow =
                  isSecondYellowEvent &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  !quickPlayerStates.hasActiveYellow(
                    quickPlayerId ? Number(quickPlayerId) : null,
                    quickPlayerName
                  );
                const primaryBenchBlocked =
                  isOnPitchRestricted &&
                  quickPlayerStates.hasConfirmedLineup &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  !quickPlayerStates.isOnPitch(quickPlayerId ? Number(quickPlayerId) : null, quickPlayerName);
                const primarySubOnBlocked =
                  quickEventType === 'substitution' &&
                  quickPlayerStates.hasConfirmedLineup &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  quickPlayerStates.isOnPitch(quickPlayerId ? Number(quickPlayerId) : null, quickPlayerName);

                const matchedAssistObj = quickAssistName.trim()
                  ? roster.find(
                      (p) =>
                        p.fullName === quickAssistName ||
                        resolveShortJerseyName(p.fullName, p.jerseyName) === quickAssistName
                    ) || null
                  : null;
                const hasAssistInput =
                  (quickEventType === 'goal' || quickEventType === 'substitution') &&
                  Boolean(quickAssistName.trim());
                const assistSentOff =
                  hasAssistInput &&
                  quickPlayerStates.isSentOff(matchedAssistObj?.id ?? null, quickAssistName);
                const assistBenchBlocked =
                  hasAssistInput &&
                  quickPlayerStates.hasConfirmedLineup &&
                  !assistSentOff &&
                  !quickPlayerStates.isOnPitch(matchedAssistObj?.id ?? null, quickAssistName);

                const quickValidationWarning = primarySentOff
                  ? 'Warning: Sent-off players are locked from contributing to match events. Mention them only in a Commentary Note.'
                  : primaryNotBookedForSecondYellow
                    ? 'Warning: Second Yellow Card requires a player who already has a Yellow Card in this match.'
                    : primarySubOnBlocked
                      ? 'Warning: Only bench substitutes can be selected as Player On.'
                      : primaryBenchBlocked
                        ? 'Warning: Selected player is on the Substitutes Bench. Only Confirmed XI / on-pitch players can record this event.'
                        : assistSentOff
                          ? 'Warning: A sent-off player cannot provide an assist or take part in a substitution.'
                          : assistBenchBlocked
                            ? 'Warning: Assist / Sub-Off player is currently on the bench, not on the pitch.'
                            : '';

                const duplicateYellowNotice =
                  quickEventType === 'yellow_card' &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  quickPlayerStates.hasActiveYellow(
                    quickPlayerId ? Number(quickPlayerId) : null,
                    quickPlayerName
                  );

                const isGoalScorerOptional =
                  quickEventType === 'goal' ||
                  quickEventType === 'penalty_goal' ||
                  quickEventType === 'own_goal';
                const missingPlayer =
                  !isNoEvent &&
                  !isCommentary &&
                  !isTeamEvent &&
                  quickEventType !== 'save' &&
                  !isGoalScorerOptional &&
                  !hasPrimaryInput;
                const missingCommentary = isCommentary && !quickCommentary.trim();
                const canPushLive =
                  !busy && !isNoEvent && !missingPlayer && !missingCommentary && !quickValidationWarning;

                const targetMinuteNum = quickMinute ? Number(quickMinute) : computedLiveMin;
                const previewDisplayMinute = formatMatchMinuteDisplay(
                  targetMinuteNum,
                  selectedFixture.livePeriod || livePeriod,
                  Number(added1st) || 0,
                  Number(added2nd) || 0,
                  halfDur
                );
                const selectedTeamShort =
                  selectedTeamIdNum === selectedFixture.homeTeamId
                    ? selectedFixture.homeTeam?.shortName
                    : selectedFixture.awayTeam?.shortName;

                const autoSelectQuickGk = (nextTeamId: number) => {
                  const tRoster = playersByTeam.get(nextTeamId) ?? [];
                  const st = getFixturePlayerStates({
                    lineups: quickLineups,
                    events: events.map((ev) => ({
                      teamId: ev.teamId,
                      playerId: ev.playerId ? Number(ev.playerId) : null,
                      playerName: ev.playerName,
                      assistPlayerName: ev.assistPlayerName,
                      eventType: ev.eventType,
                      minute: ev.minute,
                    })),
                    squadPlayers: tRoster,
                    teamId: nextTeamId,
                    isHome: nextTeamId === selectedFixture.homeTeamId,
                  });
                  if (st.activeGk) {
                    setQuickPlayerId(st.activeGk.playerId ? String(st.activeGk.playerId) : '');
                    setQuickPlayerName(resolveShortJerseyName(st.activeGk.fullName, st.activeGk.jerseyName));
                  } else {
                    setQuickPlayerId('');
                    setQuickPlayerName('');
                  }
                };

                return (
                  <div className="bg-[#091833] border border-emerald-700/60 rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                        <h3 className="text-xs sm:text-sm font-bold text-white">
                          Live Match Assistant (Auto Commentary &amp; Stats)
                        </h3>
                      </div>
                      <span className="text-[11px] text-emerald-300 font-mono-tabular">
                        Clock: {selectedFixture.status === 'live' ? liveClockDisplay : `${liveMinute || 1}'`} ({halfDur}m halves) · Stamp: {previewDisplayMinute}
                      </span>
                    </div>

                    {isNoEvent && (
                      <p className="text-[11px] text-amber-300/90 font-medium">
                        Select an event type first to activate the entry boxes and publish a live update.
                      </p>
                    )}

                    {quickValidationWarning && (
                      <div className="p-2.5 rounded-lg bg-red-950/80 border border-red-500 text-xs text-red-200 font-semibold">
                        {quickValidationWarning}
                      </div>
                    )}

                    {duplicateYellowNotice && !quickValidationWarning && (
                      <div className="p-2.5 rounded-lg bg-amber-950/80 border border-amber-500 text-xs text-amber-200 font-semibold">
                        Booking Alert: #{quickPlayerStates.bookedOnYellow.find((b) => String(b.playerId) === quickPlayerId || resolveShortJerseyName(b.fullName, b.jerseyName) === quickPlayerName)?.shirtNumber ?? '-'} {quickPlayerName} already has a Yellow Card! Pushing another Yellow Card will automatically trigger a Second Yellow / Red Card dismissal.
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <select
                        aria-label="Live update team"
                        disabled={isNoEvent}
                        value={quickTeamId || String(selectedFixture.homeTeamId)}
                        onChange={(e) => {
                          const nextTid = e.target.value;
                          setQuickTeamId(nextTid);
                          setQuickAssistName('');
                          setQuickPlayerFilter('');
                          if (quickEventType === 'save') {
                            autoSelectQuickGk(Number(nextTid));
                          } else {
                            setQuickPlayerId('');
                            setQuickPlayerName('');
                          }
                        }}
                        className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <option value={selectedFixture.homeTeamId ?? ''}>
                          {selectedFixture.homeTeam?.shortName}
                        </option>
                        <option value={selectedFixture.awayTeamId ?? ''}>
                          {selectedFixture.awayTeam?.shortName}
                        </option>
                      </select>

                      <select
                        aria-label="Live update event type"
                        value={quickEventType}
                        onChange={(e) => {
                          const nextEv = e.target.value;
                          const nextIsBooking = BOOKING_EVENT_TYPES.includes(nextEv as never);
                          const nextIsSub = nextEv === 'substitution';
                          const currentIsBench =
                            quickPlayerStates.hasConfirmedLineup &&
                            (Boolean(quickPlayerId) || Boolean(quickPlayerName.trim())) &&
                            !quickPlayerStates.isOnPitch(quickPlayerId ? Number(quickPlayerId) : null, quickPlayerName);
                          setQuickEventType(nextEv);
                          if (nextEv === 'second_yellow') {
                            setQuickDismissalReason('second_yellow');
                            setQuickPlayerId('');
                            setQuickPlayerName('');
                          } else if (nextEv === 'red_card') {
                            setQuickDismissalReason('violent_conduct');
                          } else if (nextEv === 'save') {
                            autoSelectQuickGk(selectedTeamIdNum);
                          } else if (currentIsBench && !nextIsBooking && !nextIsSub) {
                            setQuickPlayerId('');
                            setQuickPlayerName('');
                          }
                          if (nextEv !== 'goal' && nextEv !== 'substitution') {
                            setQuickAssistName('');
                          }
                        }}
                        className={`sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border text-xs font-semibold ${
                          isNoEvent ? 'border-[#F5C518]/75 text-[#F5C518]' : 'border-[#1E3A6B] text-white'
                        }`}
                      >
                        <option value="">-- Select Event --</option>
                        {MATCH_EVENT_TYPES.map((evType) => (
                          <option key={evType} value={evType}>
                            {EVENT_TYPE_LABELS[evType] ?? evType}
                          </option>
                        ))}
                        <option value="commentary">Commentary Note</option>
                      </select>

                      <input
                        type="number"
                        min={1}
                        max={130}
                        disabled={isNoEvent}
                        value={quickMinute}
                        onChange={(e) => setQuickMinute(e.target.value)}
                        placeholder={`${selectedFixture.status === 'live' ? computedLiveMin : 1}'`}
                        className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center disabled:opacity-45 disabled:cursor-not-allowed"
                      />

                      {!isCommentary && !isTeamEvent && (
                        <>
                          <div className="sm:col-span-2 relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              disabled={isNoEvent}
                              value={quickPlayerFilter}
                              onChange={(e) => setQuickPlayerFilter(e.target.value)}
                              placeholder="Search player..."
                              className="w-full min-h-[38px] pl-8 pr-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            />
                          </div>

                          <select
                            disabled={isNoEvent}
                            value={quickPlayerId}
                            onChange={(e) => {
                              const pid = e.target.value;
                              const found = roster.find((p) => String(p.id) === pid);
                              setQuickPlayerId(pid);
                              if (found) {
                                setQuickPlayerName(
                                  resolveShortJerseyName(found.fullName, found.jerseyName)
                                );
                              } else if (!pid) {
                                setQuickPlayerName('');
                              }
                            }}
                            className="sm:col-span-4 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <option value="">
                              {isNoEvent
                                ? 'Select event first...'
                                : isSecondYellowEvent
                                  ? bookedYellowOpts.length > 0
                                    ? 'Select Booked Player (Yellow Card)...'
                                    : 'No players currently on a yellow card'
                                  : quickEventType === 'substitution'
                                    ? 'Sub On (Select Bench Player)...'
                                    : quickEventType === 'save'
                                      ? quickPlayerStates.activeGk
                                        ? `Active GK: #${quickPlayerStates.activeGk.shirtNumber ?? '-'} ${resolveShortJerseyName(quickPlayerStates.activeGk.fullName, quickPlayerStates.activeGk.jerseyName)}`
                                        : 'Blank = Auto-Select Active GK'
                                      : isGoalScorerOptional
                                        ? 'Scorer Pending (Optional — identify later)'
                                        : `Select ${selectedTeamShort} Player...`}
                            </option>
                            {isSecondYellowEvent ? (
                              bookedYellowOpts.length > 0 && (
                                <optgroup label="Booked on Yellow Card (Eligible)">
                                  {bookedYellowOpts.map((p) => (
                                    <option key={`q-yl-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · YELLOW CARD
                                    </option>
                                  ))}
                                </optgroup>
                              )
                            ) : quickEventType === 'substitution' ? (
                              benchOpts.length > 0 ? (
                                <optgroup label="Substitutes Bench (Sub On Only)">
                                  {benchOpts.map((p) => (
                                    <option
                                      key={`q-subon-${p.playerId ?? p.fullName}`}
                                      value={p.playerId ?? ''}
                                      style={SUB_OPTION_STYLE}
                                    >
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                    </option>
                                  ))}
                                </optgroup>
                              ) : (
                                <option value="" disabled>
                                  No available substitutes on the bench
                                </option>
                              )
                            ) : (
                              <>
                                {onPitchOpts.length > 0 && (
                                  <optgroup label="On Pitch (XI)">
                                    {onPitchOpts.map((p) => {
                                      const isActGk =
                                        quickPlayerStates.activeGk &&
                                        ((p.playerId && quickPlayerStates.activeGk.playerId === p.playerId) ||
                                          p.fullName === quickPlayerStates.activeGk.fullName);
                                      const hasYl =
                                        quickEventType === 'yellow_card' &&
                                        quickPlayerStates.hasActiveYellow(p.playerId, p.fullName);
                                      return (
                                        <option
                                          key={`q-on-${p.playerId ?? p.fullName}`}
                                          value={p.playerId ?? ''}
                                          style={{ color: '#ECFDF5', backgroundColor: '#071428' }}
                                        >
                                          #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · {getPositionShortCode(p.position)}
                                          {isActGk ? ' (Active GK)' : ''}
                                          {hasYl ? ' [BOOKED · NEXT = RED]' : ''}
                                        </option>
                                      );
                                    })}
                                  </optgroup>
                                )}
                                {BOOKING_EVENT_TYPES.includes(quickEventType as never) && benchOpts.length > 0 && (
                                  <optgroup label="Substitutes (Bench — Bookings Only)">
                                    {benchOpts.map((p) => {
                                      const hasYl =
                                        quickEventType === 'yellow_card' &&
                                        quickPlayerStates.hasActiveYellow(p.playerId, p.fullName);
                                      return (
                                        <option
                                          key={`q-bn-${p.playerId ?? p.fullName}`}
                                          value={p.playerId ?? ''}
                                          style={SUB_OPTION_STYLE}
                                        >
                                          #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                          {hasYl ? ' [BOOKED · NEXT = RED]' : ''}
                                        </option>
                                      );
                                    })}
                                  </optgroup>
                                )}
                                {sentOffOpts.length > 0 && (
                                  <optgroup label="Sent Off (Locked)">
                                    {sentOffOpts.map((p) => (
                                      <option key={`q-off-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                        #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SENT OFF
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </>
                            )}
                          </select>

                          <input
                            disabled={isNoEvent || isSecondYellowEvent}
                            value={quickPlayerName}
                            onChange={(e) => setQuickPlayerName(e.target.value)}
                            placeholder={
                              isSecondYellowEvent
                                ? 'Booked player jersey name'
                                : quickEventType === 'substitution'
                                  ? 'Player On (Jersey)'
                                  : quickEventType === 'save'
                                    ? 'GK jersey name (or blank)'
                                    : isGoalScorerOptional
                                      ? 'Scorer jersey name (optional — can edit later)'
                                      : 'Jersey name'
                            }
                            className="sm:col-span-3 min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                          />

                          {quickEventType === 'substitution' ? (
                            <>
                              <select
                                disabled={isNoEvent}
                                value={quickAssistName}
                                onChange={(e) => setQuickAssistName(e.target.value)}
                                aria-label="Player Off (On Field Only)"
                                className="sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <option value="">Player Off (On Field Only)...</option>
                                {onPitchOpts
                                  .filter((p) => String(p.playerId) !== quickPlayerId)
                                  .map((p) => (
                                    <option
                                      key={`qa-suboff-${p.playerId ?? p.fullName}`}
                                      value={resolveShortJerseyName(p.fullName, p.jerseyName)}
                                    >
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · {getPositionShortCode(p.position)} (XI)
                                    </option>
                                  ))}
                              </select>
                              <select
                                disabled={isNoEvent}
                                value={quickSubReason}
                                onChange={(e) => setQuickSubReason(e.target.value as 'tactical' | 'injury')}
                                aria-label="Substitution Reason"
                                className="sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-sky-700/80 text-xs text-sky-200 disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <option value="tactical">Reason: Tactical Substitution</option>
                                <option value="injury">Reason: Injury-Forced Substitution</option>
                              </select>
                            </>
                          ) : quickEventType === 'goal' ? (
                            <select
                              disabled={isNoEvent}
                              value={quickAssistName}
                              onChange={(e) => setQuickAssistName(e.target.value)}
                              className="sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <option value="">Assist Player (Optional)...</option>
                              {onPitchOpts
                                .filter((p) => String(p.playerId) !== quickPlayerId)
                                .map((p) => (
                                  <option
                                    key={`qa-on-${p.playerId ?? p.fullName}`}
                                    value={resolveShortJerseyName(p.fullName, p.jerseyName)}
                                  >
                                    #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} (XI)
                                  </option>
                                ))}
                            </select>
                          ) : isRedEvent ? (
                            <select
                              disabled={isNoEvent}
                              value={quickDismissalReason}
                              onChange={(e) => setQuickDismissalReason(e.target.value)}
                              aria-label="Red card dismissal reason"
                              className="sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-red-800/80 text-xs text-red-200 disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <option value="violent_conduct">Reason: Violent Conduct</option>
                              <option value="second_yellow">Reason: Second Yellow Card</option>
                            </select>
                          ) : (
                            <input
                              disabled={isNoEvent}
                              value={quickAssistName}
                              onChange={(e) => setQuickAssistName(e.target.value)}
                              placeholder="Assist / note (optional)"
                              className="sm:col-span-3 min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            />
                          )}
                        </>
                      )}

                      {isTeamEvent && (
                        <div className="sm:col-span-6 min-h-[38px] px-3 rounded-lg bg-[#071428]/70 border border-[#1E3A6B] flex items-center text-xs text-slate-300">
                          Team event ({EVENT_TYPE_LABELS[quickEventType]}) for{' '}
                          <strong className="text-[#F5C518] mx-1">{selectedTeamShort}</strong> at{' '}
                          {previewDisplayMinute}.
                        </div>
                      )}

                      <input
                        disabled={isNoEvent}
                        value={quickCommentary}
                        onChange={(e) => setQuickCommentary(e.target.value)}
                        placeholder={
                          isCommentary
                            ? 'Enter commentary note...'
                            : 'Optional custom commentary override (blank = auto-generated commentary)'
                        }
                        className={`${
                          isCommentary
                            ? 'sm:col-span-3'
                            : isTeamEvent
                              ? 'sm:col-span-9'
                              : quickEventType === 'substitution'
                                ? 'sm:col-span-6'
                                : 'sm:col-span-3'
                        } min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed`}
                      />

                      <button
                        type="button"
                        disabled={!canPushLive}
                        onClick={() => {
                          const matchedAssist = roster.find(
                            (p) =>
                              p.fullName === quickAssistName ||
                              resolveShortJerseyName(p.fullName, p.jerseyName) === quickAssistName
                          );
                          void applyLiveAction('quick_event', {
                            teamId: selectedTeamIdNum,
                            eventType: quickEventType,
                            playerId: isTeamEvent ? null : quickPlayerId ? Number(quickPlayerId) : null,
                            playerName: isTeamEvent ? '' : quickPlayerName,
                            assistPlayerId: matchedAssist ? matchedAssist.id : null,
                            assistPlayerName: isTeamEvent ? '' : quickAssistName,
                            dismissalReason: isRedEvent ? quickDismissalReason : undefined,
                            subReason: quickEventType === 'substitution' ? quickSubReason : undefined,
                            minute: targetMinuteNum,
                            displayMinute: previewDisplayMinute,
                            commentaryText: quickCommentary,
                          });
                        }}
                        className="sm:col-span-3 min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Push Live Update
                      </button>
                    </div>
                  </div>
                );
              })()}

              {/* Recorded Live Events List (Disallow Goals / Remove Events with Instant Auto Score Recount) */}
              {selectedFixture.events.length > 0 && (
                <div className="bg-[#091833] border border-[#18315A] rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                      Recorded Match Events ({selectedFixture.events.length}) — Disallow Goal or Remove Event
                    </h3>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-slate-400">Reason:</span>
                      <select
                        value={disallowReason}
                        onChange={(e) => setDisallowReason(e.target.value)}
                        aria-label="Disallow reason"
                        className="min-h-[32px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        <option value="Disallowed (Offside)">Offside</option>
                        <option value="Disallowed (Foul in build-up)">Foul in build-up</option>
                        <option value="Disallowed (Handball)">Handball</option>
                        <option value="Removed (Referee / entry correction)">Referee / entry correction</option>
                      </select>
                    </div>
                  </div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-[#172D52] border border-[#172D52] rounded-lg">
                    {[...selectedFixture.events].reverse().map((ev) => {
                      const tShort =
                        ev.teamId === selectedFixture.homeTeamId
                          ? selectedFixture.homeTeam?.shortName
                          : selectedFixture.awayTeam?.shortName;
                      const isGoalEv =
                        ev.eventType === 'goal' ||
                        ev.eventType === 'penalty_goal' ||
                        ev.eventType === 'own_goal';
                      const canEditScorerOrAssist = isGoalEv;
                      const canEditAssist =
                        ev.eventType === 'goal' || ev.eventType === 'penalty_goal';
                      const evRoster = playersByTeam.get(ev.teamId) ?? [];
                      const isEditingThis = editingEventId === ev.id;
                      const hasScorer = Boolean((ev.playerName || '').trim());
                      return (
                        <div
                          key={ev.id}
                          className="px-3 py-2 space-y-2 text-xs bg-[#071428]/50"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="min-w-0 truncate">
                              <span className="font-mono-tabular font-bold text-[#F5C518] mr-2">
                                {formatEventMinuteCore(ev)}
                              </span>
                              <span className="text-slate-400 mr-1.5">[{tShort}]</span>
                              <span className={`font-bold ${isGoalEv ? 'text-emerald-300' : 'text-white'}`}>
                                {EVENT_TYPE_LABELS[ev.eventType] ?? ev.eventType}
                              </span>
                              {hasScorer ? (
                                <span className="text-slate-200 ml-1.5">— {ev.playerName}</span>
                              ) : isGoalEv ? (
                                <span className="text-amber-300 ml-1.5 italic">
                                  — Scorer pending (tap Edit)
                                </span>
                              ) : null}
                              {ev.assistPlayerName && (
                                <span className="text-sky-300 ml-1">
                                  (Assist: {ev.assistPlayerName})
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {canEditScorerOrAssist && (
                                <button
                                  type="button"
                                  disabled={busy}
                                  onClick={() => {
                                    if (isEditingThis) {
                                      setEditingEventId(null);
                                      setEditingEventPlayerId('');
                                      setEditingEventPlayerName('');
                                      setEditingEventAssistName('');
                                    } else {
                                      setEditingEventId(ev.id);
                                      setEditingEventPlayerId(ev.playerId ? String(ev.playerId) : '');
                                      setEditingEventPlayerName(ev.playerName || '');
                                      setEditingEventAssistName(ev.assistPlayerName || '');
                                    }
                                  }}
                                  className="min-h-[30px] px-2.5 rounded-lg bg-[#15315E] border border-[#2B579A] text-sky-100 hover:bg-[#1D407A] text-[11px] font-bold"
                                >
                                  {!hasScorer
                                    ? 'Assign Scorer'
                                    : canEditAssist
                                      ? 'Edit Scorer / Assist'
                                      : 'Edit Scorer'}
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() =>
                                  void applyLiveAction('remove_event', {
                                    eventId: ev.id,
                                    reason: disallowReason,
                                  })
                                }
                                className="min-h-[30px] px-2.5 rounded-lg bg-red-950/80 border border-red-700 text-red-200 hover:bg-red-900 text-[11px] font-bold"
                              >
                                {isGoalEv ? 'Disallow Goal & Recount' : 'Remove Event'}
                              </button>
                            </div>
                          </div>

                          {isEditingThis && (
                            <div className="flex flex-wrap items-center gap-2 pt-1.5 border-t border-[#172D52]">
                              <select
                                aria-label="Edit goal scorer"
                                value={editingEventPlayerId}
                                onChange={(e) => {
                                  const pid = e.target.value;
                                  const found = evRoster.find((p) => String(p.id) === pid);
                                  setEditingEventPlayerId(pid);
                                  setEditingEventPlayerName(
                                    found ? resolveShortJerseyName(found.fullName, found.jerseyName) : ''
                                  );
                                }}
                                className="flex-1 min-w-[170px] min-h-[32px] px-2 rounded-lg bg-[#091833] border border-amber-500/60 text-xs text-white"
                              >
                                <option value="">Scorer Pending (Unidentified)</option>
                                {evRoster.map((p) => {
                                  const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                  return (
                                    <option key={`sc-${p.id}`} value={p.id}>
                                      #{p.shirtNumber ?? '-'} {shortNm} ({p.fullName})
                                    </option>
                                  );
                                })}
                              </select>
                              {canEditAssist && (
                                <select
                                  aria-label="Edit goal assist"
                                  value={editingEventAssistName}
                                  onChange={(e) => setEditingEventAssistName(e.target.value)}
                                  className="flex-1 min-w-[170px] min-h-[32px] px-2 rounded-lg bg-[#091833] border border-[#1E3A6B] text-xs text-white"
                                >
                                  <option value="">No Assist (Clear Assist)</option>
                                  {evRoster
                                    .filter(
                                      (p) =>
                                        String(p.id) !== editingEventPlayerId &&
                                        p.fullName.trim().toLowerCase() !==
                                          editingEventPlayerName.trim().toLowerCase()
                                    )
                                    .map((p) => {
                                      const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                      return (
                                        <option key={`as-${p.id}`} value={shortNm}>
                                          Assist: #{p.shirtNumber ?? '-'} {shortNm} ({p.fullName})
                                        </option>
                                      );
                                    })}
                                </select>
                              )}
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => {
                                  const matchedScorer = editingEventPlayerId
                                    ? evRoster.find((p) => String(p.id) === editingEventPlayerId)
                                    : undefined;
                                  const matchedAssist = evRoster.find(
                                    (p) =>
                                      p.fullName === editingEventAssistName ||
                                      resolveShortJerseyName(p.fullName, p.jerseyName) === editingEventAssistName
                                  );
                                  void applyLiveAction('edit_event', {
                                    eventId: ev.id,
                                    playerId: matchedScorer ? matchedScorer.id : null,
                                    playerName: matchedScorer ? matchedScorer.fullName : editingEventPlayerName,
                                    ...(canEditAssist
                                      ? {
                                          assistPlayerId: matchedAssist ? matchedAssist.id : null,
                                          assistPlayerName: editingEventAssistName,
                                        }
                                      : {}),
                                  });
                                }}
                                className="min-h-[32px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold"
                              >
                                Save Changes
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingEventId(null);
                                  setEditingEventPlayerId('');
                                  setEditingEventPlayerName('');
                                  setEditingEventAssistName('');
                                }}
                                className="min-h-[32px] px-2.5 rounded-lg bg-[#091833] border border-[#1E3A6B] text-slate-300 text-[11px]"
                              >
                                Cancel
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Score Inputs */}
              <div className="bg-[#091833] border border-[#18315A] rounded-xl p-4 space-y-3">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300">
                  Match Scoreboard Override
                </h3>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                  <div>
                    <label className="block text-xs text-slate-300 mb-1 font-semibold">
                      {selectedFixture.homeTeam?.shortName} Goals *
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={homeGoals}
                      onChange={(e) => setHomeGoals(e.target.value)}
                      className="w-full min-h-[48px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] font-mono-tabular text-2xl font-bold text-[#F5C518] text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1 font-semibold">
                      {selectedFixture.awayTeam?.shortName} Goals *
                    </label>
                    <input
                      type="number"
                      min={0}
                      required
                      value={awayGoals}
                      onChange={(e) => setAwayGoals(e.target.value)}
                      className="w-full min-h-[48px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] font-mono-tabular text-2xl font-bold text-[#F5C518] text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Half-Time Home</label>
                    <input
                      type="number"
                      min={0}
                      value={halfTimeHome}
                      onChange={(e) => setHalfTimeHome(e.target.value)}
                      placeholder="-"
                      className="w-full min-h-[48px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] font-mono-tabular text-lg text-white text-center"
                    />
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Half-Time Away</label>
                    <input
                      type="number"
                      min={0}
                      value={halfTimeAway}
                      onChange={(e) => setHalfTimeAway(e.target.value)}
                      placeholder="-"
                      className="w-full min-h-[48px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] font-mono-tabular text-lg text-white text-center"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {workspaceTab === 'events' && (
            <div className="space-y-3 bg-[#091833] border border-[#18315A] rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-white">
                  Match Events (Goals, Cards, Shots, Saves, Set Pieces &amp; Subs)
                </h3>
                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={eventPlayerSearch}
                      onChange={(e) => setEventPlayerSearch(e.target.value)}
                      placeholder="Filter roster dropdown..."
                      className="min-h-[36px] pl-8 pr-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={addEventRow}
                    className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Event
                  </button>
                </div>
              </div>

              {events.length === 0 && (
                <p className="text-xs text-slate-400 py-3">
                  No match events recorded yet. Use Live Match Assistant or click &quot;Add Event&quot; above.
                </p>
              )}

              {events.map((ev, idx) => {
                const rawRoster = playersByTeam.get(Number(ev.teamId)) ?? [];
                const rowStates = getFixturePlayerStates({
                  lineups: { homeStarting, homeSubs, awayStarting, awaySubs },
                  events: events
                    .filter((_, rIdx) => rIdx < idx)
                    .map((rEv) => ({
                      teamId: rEv.teamId,
                      playerId: rEv.playerId ? Number(rEv.playerId) : null,
                      playerName: rEv.playerName,
                      assistPlayerName: rEv.assistPlayerName,
                      eventType: rEv.eventType,
                      minute: rEv.minute,
                    })),
                  squadPlayers: rawRoster,
                  teamId: Number(ev.teamId),
                  isHome: Number(ev.teamId) === selectedFixture.homeTeamId,
                });
                const q = eventPlayerSearch.trim().toLowerCase();
                const filterRow = (p: { playerId: number | null; fullName: string; jerseyName: string; shirtNumber: number | null }) =>
                  !q ||
                  p.fullName.toLowerCase().includes(q) ||
                  p.jerseyName.toLowerCase().includes(q) ||
                  String(p.shirtNumber ?? '').includes(q) ||
                  p.playerId === Number(ev.playerId);
                const rowOnPitch = rowStates.onPitch.filter(filterRow);
                const rowBench = rowStates.bench.filter(filterRow);
                const rowSentOff = rowStates.sentOff.filter(filterRow);
                const rowBookedYellow = rowStates.bookedOnYellow.filter(filterRow);
                const isSub = ev.eventType === 'substitution';
                const isTeamEv = TEAM_MATCH_EVENT_TYPES.includes(ev.eventType as never);
                const isSecondYellowRow = ev.eventType === 'second_yellow';
                const isRedEv = ev.eventType === 'red_card' || isSecondYellowRow;
                return (
                  <div
                    key={idx}
                    className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-[#0E2242] border border-[#18315A] rounded-xl p-2.5 items-center"
                  >
                    <select
                      value={ev.teamId}
                      onChange={(e) => updateEventRow(idx, { teamId: Number(e.target.value), playerId: '' })}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value={selectedFixture.homeTeamId ?? ''}>
                        {selectedFixture.homeTeam?.shortName}
                      </option>
                      <option value={selectedFixture.awayTeamId ?? ''}>
                        {selectedFixture.awayTeam?.shortName}
                      </option>
                    </select>

                      <select
                      value={ev.eventType}
                      onChange={(e) => {
                        const nextEvType = e.target.value;
                        if (nextEvType === 'second_yellow') {
                          updateEventRow(idx, {
                            eventType: nextEvType,
                            playerId: '',
                            playerName: '',
                            dismissalReason: 'second_yellow',
                          });
                        } else if (nextEvType === 'save' && rowStates.activeGk) {
                          updateEventRow(idx, {
                            eventType: nextEvType,
                            playerId: rowStates.activeGk.playerId ? String(rowStates.activeGk.playerId) : '',
                            playerName: resolveShortJerseyName(
                              rowStates.activeGk.fullName,
                              rowStates.activeGk.jerseyName
                            ),
                          });
                        } else {
                          const nextIsBooking = BOOKING_EVENT_TYPES.includes(nextEvType as never);
                          const nextIsSub = nextEvType === 'substitution';
                          const currentIsBench =
                            rowStates.hasConfirmedLineup &&
                            (Boolean(ev.playerId) || Boolean(ev.playerName.trim())) &&
                            !rowStates.isOnPitch(ev.playerId ? Number(ev.playerId) : null, ev.playerName);
                          const patch: Partial<EventDraft> = { eventType: nextEvType };
                          if (currentIsBench && !nextIsBooking && !nextIsSub) {
                            patch.playerId = '';
                            patch.playerName = '';
                          }
                          if (nextEvType !== 'goal' && nextEvType !== 'penalty_goal' && nextEvType !== 'substitution') {
                            patch.assistPlayerName = '';
                          }
                          updateEventRow(idx, patch);
                        }
                      }}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      {MATCH_EVENT_TYPES.map((evType) => (
                        <option key={evType} value={evType}>
                          {EVENT_TYPE_LABELS[evType] ?? evType}
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={130}
                      value={ev.minute}
                      onChange={(e) => updateEventRow(idx, { minute: Number(e.target.value) })}
                      placeholder="Min"
                      title="Numeric Minute"
                      className="sm:col-span-1 min-h-[38px] px-1.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center"
                    />

                    <input
                      value={ev.displayMinute ?? ''}
                      onChange={(e) => updateEventRow(idx, { displayMinute: e.target.value })}
                      placeholder={`e.g. ${halfDur}+2'`}
                      title="Display Minute (stoppage time)"
                      className="sm:col-span-1 min-h-[38px] px-1.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-amber-300 font-mono-tabular text-center"
                    />

                    {isTeamEv ? (
                      <div className="sm:col-span-5 min-h-[38px] px-2.5 rounded-lg bg-[#071428]/60 border border-[#1E3A6B] flex items-center text-xs text-slate-300">
                        Team event ({EVENT_TYPE_LABELS[ev.eventType] ?? ev.eventType})
                      </div>
                    ) : (
                      <>
                        <select
                          value={ev.playerId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const found = rawRoster.find((p) => String(p.id) === pid);
                            updateEventRow(idx, {
                              playerId: pid,
                              playerName: found
                                ? resolveShortJerseyName(found.fullName, found.jerseyName)
                                : pid === ''
                                  ? ''
                                  : ev.playerName,
                            });
                          }}
                          className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        >
                          <option value="">
                            {isSecondYellowRow
                              ? rowBookedYellow.length > 0
                                ? 'Booked Player (Yellow)...'
                                : 'No Booked Players'
                              : isSub
                                ? 'Player On...'
                                : 'Roster Player...'}
                          </option>
                          {isSecondYellowRow ? (
                            rowBookedYellow.length > 0 && (
                              <optgroup label="Booked on Yellow Card">
                                {rowBookedYellow.map((p) => (
                                  <option key={`ro-yl-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                    #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · YELLOW
                                  </option>
                                ))}
                              </optgroup>
                            )
                          ) : isSub ? (
                            rowBench.length > 0 ? (
                              <optgroup label="Substitutes Bench (Sub On Only)">
                                {rowBench.map((p) => (
                                  <option
                                    key={`ro-subon-${p.playerId ?? p.fullName}`}
                                    value={p.playerId ?? ''}
                                    style={SUB_OPTION_STYLE}
                                  >
                                    #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                  </option>
                                ))}
                              </optgroup>
                            ) : (
                              <option value="">No substitutes available</option>
                            )
                          ) : (
                            <>
                              {rowOnPitch.length > 0 && (
                                <optgroup label="On Pitch (XI)">
                                  {rowOnPitch.map((p) => {
                                    const hasYl =
                                      ev.eventType === 'yellow_card' &&
                                      rowStates.hasActiveYellow(p.playerId, p.fullName);
                                    return (
                                      <option
                                        key={`ro-on-${p.playerId ?? p.fullName}`}
                                        value={p.playerId ?? ''}
                                        style={{ color: '#ECFDF5', backgroundColor: '#071428' }}
                                      >
                                        #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)}
                                        {hasYl ? ' [BOOKED -> 2ND YELLOW]' : ''}
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              )}
                              {BOOKING_EVENT_TYPES.includes(ev.eventType as never) && rowBench.length > 0 && (
                                <optgroup label="Substitutes (Bench — Bookings Only)">
                                  {rowBench.map((p) => {
                                    const hasYl =
                                      ev.eventType === 'yellow_card' &&
                                      rowStates.hasActiveYellow(p.playerId, p.fullName);
                                    return (
                                      <option
                                        key={`ro-bn-${p.playerId ?? p.fullName}`}
                                        value={p.playerId ?? ''}
                                        style={SUB_OPTION_STYLE}
                                      >
                                        #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                        {hasYl ? ' [BOOKED -> 2ND YELLOW]' : ''}
                                      </option>
                                    );
                                  })}
                                </optgroup>
                              )}
                              {rowSentOff.length > 0 && (
                                <optgroup label="Sent Off (Locked)">
                                  {rowSentOff.map((p) => (
                                    <option key={`ro-off-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SENT OFF
                                    </option>
                                  ))}
                                </optgroup>
                              )}
                            </>
                          )}
                        </select>

                        <input
                          disabled={isSecondYellowRow}
                          value={ev.playerName}
                          onChange={(e) => updateEventRow(idx, { playerName: e.target.value })}
                          placeholder={isSub ? 'Player On (Jersey)' : 'Jersey name'}
                          className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45"
                        />

                        {isRedEv ? (
                          <select
                            value={ev.dismissalReason || 'violent_conduct'}
                            onChange={(e) =>
                              updateEventRow(idx, { dismissalReason: e.target.value })
                            }
                            className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-red-800/80 text-xs text-red-200"
                          >
                            <option value="violent_conduct">Violent Conduct</option>
                            <option value="second_yellow">Second Yellow Card</option>
                          </select>
                        ) : isSub ? (
                          <>
                            <select
                              value={ev.assistPlayerName}
                              onChange={(e) => updateEventRow(idx, { assistPlayerName: e.target.value })}
                              aria-label="Player Off (On Field Only)"
                              className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                            >
                              <option value="">Off (On Pitch)...</option>
                              {rowOnPitch
                                .filter((p) => String(p.playerId) !== ev.playerId)
                                .map((p) => {
                                  const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                  return (
                                    <option key={`ev-suboff-${p.playerId ?? p.fullName}`} value={shortNm}>
                                      #{p.shirtNumber ?? '-'} {shortNm} (XI)
                                    </option>
                                  );
                                })}
                            </select>
                            <select
                              value={ev.subReason || 'tactical'}
                              onChange={(e) => updateEventRow(idx, { subReason: e.target.value })}
                              aria-label="Substitution reason"
                              className="sm:col-span-1 min-h-[38px] px-1.5 rounded-lg bg-[#071428] border border-sky-700/80 text-xs text-sky-200"
                            >
                              <option value="tactical">Tactical</option>
                              <option value="injury">Injury</option>
                            </select>
                          </>
                        ) : ev.eventType === 'goal' || ev.eventType === 'penalty_goal' ? (
                          <select
                            value={ev.assistPlayerName}
                            onChange={(e) => updateEventRow(idx, { assistPlayerName: e.target.value })}
                            className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                          >
                            <option value="">Assist (Optional)...</option>
                            {rowOnPitch
                              .filter((p) => String(p.playerId) !== ev.playerId)
                              .map((p) => {
                                const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                return (
                                  <option key={`ev-as-${p.playerId ?? p.fullName}`} value={shortNm}>
                                    #{p.shirtNumber ?? '-'} {shortNm} (XI)
                                  </option>
                                );
                              })}
                          </select>
                        ) : (
                          <input
                            value={ev.assistPlayerName}
                            onChange={(e) => updateEventRow(idx, { assistPlayerName: e.target.value })}
                            placeholder="Assist"
                            className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                          />
                        )}
                      </>
                    )}

                    <button
                      type="button"
                      onClick={() => removeEventRow(idx)}
                      aria-label="Remove event"
                      className="sm:col-span-1 min-h-[38px] flex items-center justify-center rounded-lg bg-red-950/70 text-red-200 hover:bg-red-900"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {workspaceTab === 'report' && (
              <div className="space-y-4">
                <div className="bg-[#091833] border border-[#18315A] rounded-xl p-4 space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Referee</label>
                      <input
                        value={referee}
                        onChange={(e) => setReferee(e.target.value)}
                        placeholder="Match official"
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Attendance</label>
                      <input
                        type="number"
                        min={0}
                        value={attendance}
                        onChange={(e) => setAttendance(e.target.value)}
                        placeholder="Spectators"
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-xs text-slate-300 mb-1">Player of the Match</label>
                      <select
                        value={motmPlayerId}
                        onChange={(e) => setMotmPlayerId(e.target.value)}
                        className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                      >
                        <option value="">None Selected</option>
                        {combinedPlayers.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.fullName}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Official Match Report</label>
                    <textarea
                      rows={3}
                      value={matchReport}
                      onChange={(e) => setMatchReport(e.target.value)}
                      placeholder="Write tactical summary, key turning points, and disciplinary notes..."
                      className="w-full p-3 rounded-xl bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                    />
                  </div>
                </div>
              </div>
            )}

            {workspaceTab === 'stats' && (
              <div className="space-y-3 bg-[#091833] border border-[#18315A] rounded-xl p-4">
                <p className="text-xs text-slate-300">
                  Match statistics are calculated automatically from recorded match events (Shots, Shots on Target, Corners, Fouls — including Free Kicks &amp; Cards, Offsides, Saves, Throw-ins, Free Kicks, Goal Kicks, Yellow Cards, Red Cards). Possession (%) can be adjusted directly.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={derivedStats.possessionHome}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setStats((prev) => ({
                          ...prev,
                          possessionHome: val,
                          possessionAway: 100 - val,
                        }));
                      }}
                      aria-label={`${selectedFixture.homeTeam?.shortName} Possession (%)`}
                      className="min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-white text-center font-mono-tabular"
                    />
                    <span className="text-[#F5C518] font-semibold text-center min-w-[125px]">
                      Possession (%)
                    </span>
                    <input
                      type="number"
                      min={0}
                      max={100}
                      value={derivedStats.possessionAway}
                      onChange={(e) => {
                        const val = Math.max(0, Math.min(100, Number(e.target.value) || 0));
                        setStats((prev) => ({
                          ...prev,
                          possessionAway: val,
                          possessionHome: 100 - val,
                        }));
                      }}
                      aria-label={`${selectedFixture.awayTeam?.shortName} Possession (%)`}
                      className="min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-white text-center font-mono-tabular"
                    />
                  </div>

                  {(
                    [
                      { label: 'Total Shots', hk: 'shotsHome', ak: 'shotsAway' },
                      { label: 'Shots on Target', hk: 'shotsOnTargetHome', ak: 'shotsOnTargetAway' },
                      { label: 'Corners', hk: 'cornersHome', ak: 'cornersAway' },
                      { label: 'Fouls', hk: 'foulsHome', ak: 'foulsAway' },
                      { label: 'Offsides', hk: 'offsidesHome', ak: 'offsidesAway' },
                      { label: 'Goalkeeper Saves', hk: 'savesHome', ak: 'savesAway' },
                      { label: 'Throw-ins', hk: 'throwInsHome', ak: 'throwInsAway' },
                      { label: 'Free Kicks', hk: 'freeKicksHome', ak: 'freeKicksAway' },
                      { label: 'Goal Kicks', hk: 'goalKicksHome', ak: 'goalKicksAway' },
                      { label: 'Yellow Cards', hk: 'yellowCardsHome', ak: 'yellowCardsAway' },
                      { label: 'Red Cards', hk: 'redCardsHome', ak: 'redCardsAway' },
                    ] as Array<{ label: string; hk: keyof MatchStats; ak: keyof MatchStats }>
                  ).map((item) => (
                    <div key={item.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                      <div className="min-h-[36px] px-2 rounded-lg bg-[#071428]/70 border border-[#18315A] text-white flex items-center justify-center font-mono-tabular font-bold">
                        {derivedStats[item.hk] ?? 0}
                      </div>
                      <span className="text-slate-300 font-semibold text-center min-w-[125px]">
                        {item.label}
                      </span>
                      <div className="min-h-[36px] px-2 rounded-lg bg-[#071428]/70 border border-[#18315A] text-white flex items-center justify-center font-mono-tabular font-bold">
                        {derivedStats[item.ak] ?? 0}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {workspaceTab === 'lineups' && (
              <div className="space-y-4 bg-[#091833] border border-[#18315A] rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`px-2 py-0.5 rounded text-[11px] font-bold ${
                          lineupsPublished
                            ? 'bg-emerald-600/25 text-emerald-300 border border-emerald-500/40'
                            : 'bg-slate-800 text-slate-300 border border-slate-600/40'
                        }`}
                      >
                        {lineupsPublished ? 'Published Publicly' : 'Draft Lineups'}
                      </span>
                      {lineupsDirty && (
                        <span className="px-2 py-0.5 rounded text-[11px] font-bold bg-amber-500/20 text-amber-300 border border-amber-400/50">
                          Unsaved Picks Kept Safe
                        </span>
                      )}
                      <span className="text-xs text-slate-300">
                        System formation positions players cleanly. Drag or tap any teammate on the pitch to swap their slots (swapping with the GK automatically swaps kit colors).
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {lineupsDirty && (
                      <button
                        type="button"
                        onClick={discardUnsavedLineupEdits}
                        className="min-h-[34px] px-3 rounded-lg bg-[#071428] hover:bg-red-950/60 border border-amber-500/50 text-amber-300 text-xs font-semibold"
                      >
                        Discard Unsaved Picks
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={populateLineupsFromRoster}
                      className="min-h-[34px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                    >
                      Fill From Club Rosters
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void submitResult(
                          selectedFixture.status === 'full_time'
                            ? 'confirm'
                            : selectedFixture.status === 'live'
                              ? 'live'
                              : 'draft'
                        )
                      }
                      className="min-h-[34px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] border border-[#2A4E8C] text-white text-xs font-bold inline-flex items-center gap-1.5"
                    >
                      <Save className="w-3.5 h-3.5" /> Save Draft Lineups
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void publishLineups()}
                      className="min-h-[34px] px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {lineupsPublished ? 'Republish Lineups & Notify' : 'Publish Lineups & Notify Public'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Home Lineup Editor */}
                  <div className="bg-[#0E2242] border border-[#1B335C] rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#F5C518]">{selectedFixture.homeTeam?.name}</p>
                      <span
                        className={`text-[11px] font-mono-tabular font-bold ${
                          homeStarting.length === 11
                            ? 'text-emerald-300'
                            : homeStarting.length > 11
                              ? 'text-red-400'
                              : 'text-slate-300'
                        }`}
                      >
                        XI: {homeStarting.length}/11 · Bench: {homeSubs.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={(COMMON_FORMATIONS as readonly string[]).includes(homeFormation) ? homeFormation : 'custom'}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            markLineupsDirty(true);
                            setHomeFormation(e.target.value);
                          }
                        }}
                        aria-label="Home formation preset"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        {COMMON_FORMATIONS.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                        <option value="custom">Custom...</option>
                      </select>
                      <input
                        value={homeFormation}
                        onChange={(e) => {
                          markLineupsDirty(true);
                          setHomeFormation(e.target.value);
                        }}
                        placeholder="e.g. 4-2-3-1"
                        aria-label="Home custom formation"
                        className={`min-h-[36px] px-2.5 rounded-lg bg-[#071428] border text-xs text-white font-mono-tabular ${
                          isValidFormation(homeFormation) ? 'border-[#1E3A6B]' : 'border-red-500'
                        }`}
                      />
                      <select
                        value={
                          homeManagerCustom
                            ? '__custom__'
                            : homeManager &&
                                homeCoaches.assistants.some((a) => a === homeManager)
                              ? homeManager
                              : ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          markLineupsDirty(true);
                          if (val === '__custom__') {
                            setHomeManagerCustom(true);
                            if (!homeManager) setHomeManager(homeCoaches.headCoach || '');
                          } else {
                            setHomeManagerCustom(false);
                            setHomeManager(val);
                          }
                        }}
                        aria-label="Home team coach"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        <option value="">
                          {homeCoaches.headCoach
                            ? `${homeCoaches.headCoach} (Head Coach)`
                            : 'Head Coach (TBA)'}
                        </option>
                        {homeCoaches.assistants.map((assistant) => (
                          <option key={assistant} value={assistant}>
                            {assistant} (Assistant)
                          </option>
                        ))}
                        <option value="__custom__">Custom...</option>
                      </select>
                    </div>
                    {homeManagerCustom && (
                      <input
                        value={homeManager}
                        onChange={(e) => {
                          markLineupsDirty(true);
                          setHomeManager(e.target.value);
                        }}
                        placeholder="Enter custom coach name"
                        aria-label="Home custom coach name"
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#F5C518]/60 text-xs text-white"
                      />
                    )}
                    <p className="text-[11px] text-slate-400">
                      On pitch: <span className="text-slate-200 font-semibold">{effectiveHomeManager || 'TBA'}</span>
                      {!homeManagerCustom && !homeManager && homeCoaches.headCoach ? ' (default Head Coach)' : ''}
                    </p>
                    {/* Home Kit & Figure Colors */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#071428]/70 border border-[#172D52] rounded-lg p-2">
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>Kit</span>
                        <input
                          type="color"
                          value={homeKitColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            markLineupsDirty(true);
                            setHomeKitColor(c);
                            setHomeNumberColor(getContrastingTextColor(c));
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>No.</span>
                        <input
                          type="color"
                          value={homeNumberColor}
                          onChange={(e) => {
                            markLineupsDirty(true);
                            setHomeNumberColor(e.target.value);
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>GK Kit</span>
                        <input
                          type="color"
                          value={homeGkKitColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            markLineupsDirty(true);
                            setHomeGkKitColor(c);
                            setHomeGkNumberColor(getContrastingTextColor(c));
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>GK No.</span>
                        <input
                          type="color"
                          value={homeGkNumberColor}
                          onChange={(e) => {
                            markLineupsDirty(true);
                            setHomeGkNumberColor(e.target.value);
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    </div>
                    {!isValidFormation(homeFormation) && (
                      <p className="text-[11px] text-red-400">
                        Enter hyphen-separated lines totaling 2–10 outfield players (e.g. 4-3-3 or 3-4-2-1).
                      </p>
                    )}
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#172D52] border border-[#172D52] rounded-lg">
                      {homePlayers.map((pl) => {
                        const existingEntry =
                          homeStarting.find((s) => s.playerId === pl.id || s.name === pl.fullName) ??
                          homeSubs.find((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inXI = homeStarting.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inSub = homeSubs.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const isCap = Boolean(
                          homeStarting.find((s) => s.playerId === pl.id || s.name === pl.fullName)?.isCaptain
                        );
                        const xiFull = !inXI && homeStarting.length >= 11;
                        return (
                          <div
                            key={pl.id}
                            className={`px-2.5 py-2 flex flex-col gap-1.5 text-xs transition-colors ${
                              inSub
                                ? 'bg-orange-950/55 border-l-4 border-l-orange-400'
                                : inXI
                                  ? 'bg-emerald-950/20 border-l-4 border-l-emerald-500'
                                  : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={`truncate ${inSub ? 'font-bold text-orange-300' : 'font-semibold text-white'}`}>
                                <span className={`font-mono-tabular mr-1.5 ${inSub ? 'text-orange-200' : 'text-[#F5C518]'}`}>#{pl.shirtNumber ?? '-'}</span>
                                {pl.jerseyName ? `${pl.jerseyName} (${pl.fullName})` : pl.fullName}
                                {inSub && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-orange-500/25 border border-orange-400/60 text-[9px] font-extrabold text-orange-200 uppercase">
                                    SUB
                                  </span>
                                )}
                                {inXI && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-extrabold text-emerald-300 uppercase">
                                    XI
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {getPositionShortCode(existingEntry?.position || pl.position)}
                              </span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {(inXI || inSub) && (
                                <select
                                  value={normalizePlayerPosition(existingEntry?.position || pl.position)}
                                  onChange={(e) =>
                                    updateLineupPlayerPosition('home', pl, e.target.value)
                                  }
                                  aria-label={`Position for ${pl.fullName}`}
                                  className="px-1.5 py-1 rounded bg-[#071428] border border-[#1E3A6B] text-[10px] text-slate-200 max-w-[140px]"
                                >
                                  {PLAYER_POSITIONS.map((pos) => (
                                    <option key={pos} value={pos}>
                                      {pos}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {inXI && (
                                <button
                                  type="button"
                                  onClick={() => toggleCaptain('home', pl.fullName)}
                                  className={`px-2 py-1 rounded text-[10px] font-bold ${
                                    isCap ? 'bg-[#F5C518] text-[#071428]' : 'bg-[#071428] text-slate-400'
                                  }`}
                                >
                                  C
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={xiFull}
                                onClick={() => toggleSquadPlayerRole('home', pl, inXI ? 'remove' : 'starting')}
                                className={`px-2.5 py-1 rounded text-[10px] font-bold disabled:opacity-35 disabled:cursor-not-allowed ${
                                  inXI ? 'bg-emerald-600 text-white' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                XI
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('home', pl, inSub ? 'remove' : 'sub')}
                                className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                                  inSub ? 'bg-orange-500 text-[#071428]' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                Sub
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>

                  {/* Away Lineup Editor */}
                  <div className="bg-[#0E2242] border border-[#1B335C] rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#F5C518]">{selectedFixture.awayTeam?.name}</p>
                      <span
                        className={`text-[11px] font-mono-tabular font-bold ${
                          awayStarting.length === 11
                            ? 'text-emerald-300'
                            : awayStarting.length > 11
                              ? 'text-red-400'
                              : 'text-slate-300'
                        }`}
                      >
                        XI: {awayStarting.length}/11 · Bench: {awaySubs.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <select
                        value={(COMMON_FORMATIONS as readonly string[]).includes(awayFormation) ? awayFormation : 'custom'}
                        onChange={(e) => {
                          if (e.target.value !== 'custom') {
                            markLineupsDirty(true);
                            setAwayFormation(e.target.value);
                          }
                        }}
                        aria-label="Away formation preset"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        {COMMON_FORMATIONS.map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                        <option value="custom">Custom...</option>
                      </select>
                      <input
                        value={awayFormation}
                        onChange={(e) => {
                          markLineupsDirty(true);
                          setAwayFormation(e.target.value);
                        }}
                        placeholder="e.g. 4-2-3-1"
                        aria-label="Away custom formation"
                        className={`min-h-[36px] px-2.5 rounded-lg bg-[#071428] border text-xs text-white font-mono-tabular ${
                          isValidFormation(awayFormation) ? 'border-[#1E3A6B]' : 'border-red-500'
                        }`}
                      />
                      <select
                        value={
                          awayManagerCustom
                            ? '__custom__'
                            : awayManager &&
                                awayCoaches.assistants.some((a) => a === awayManager)
                              ? awayManager
                              : ''
                        }
                        onChange={(e) => {
                          const val = e.target.value;
                          markLineupsDirty(true);
                          if (val === '__custom__') {
                            setAwayManagerCustom(true);
                            if (!awayManager) setAwayManager(awayCoaches.headCoach || '');
                          } else {
                            setAwayManagerCustom(false);
                            setAwayManager(val);
                          }
                        }}
                        aria-label="Away team coach"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        <option value="">
                          {awayCoaches.headCoach
                            ? `${awayCoaches.headCoach} (Head Coach)`
                            : 'Head Coach (TBA)'}
                        </option>
                        {awayCoaches.assistants.map((assistant) => (
                          <option key={assistant} value={assistant}>
                            {assistant} (Assistant)
                          </option>
                        ))}
                        <option value="__custom__">Custom...</option>
                      </select>
                    </div>
                    {awayManagerCustom && (
                      <input
                        value={awayManager}
                        onChange={(e) => {
                          markLineupsDirty(true);
                          setAwayManager(e.target.value);
                        }}
                        placeholder="Enter custom coach name"
                        aria-label="Away custom coach name"
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#F5C518]/60 text-xs text-white"
                      />
                    )}
                    <p className="text-[11px] text-slate-400">
                      On pitch: <span className="text-slate-200 font-semibold">{effectiveAwayManager || 'TBA'}</span>
                      {!awayManagerCustom && !awayManager && awayCoaches.headCoach ? ' (default Head Coach)' : ''}
                    </p>
                    {/* Away Kit & Figure Colors */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 bg-[#071428]/70 border border-[#172D52] rounded-lg p-2">
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>Kit</span>
                        <input
                          type="color"
                          value={awayKitColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            markLineupsDirty(true);
                            setAwayKitColor(c);
                            setAwayNumberColor(getContrastingTextColor(c));
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>No.</span>
                        <input
                          type="color"
                          value={awayNumberColor}
                          onChange={(e) => {
                            markLineupsDirty(true);
                            setAwayNumberColor(e.target.value);
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>GK Kit</span>
                        <input
                          type="color"
                          value={awayGkKitColor}
                          onChange={(e) => {
                            const c = e.target.value;
                            markLineupsDirty(true);
                            setAwayGkKitColor(c);
                            setAwayGkNumberColor(getContrastingTextColor(c));
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-1.5 text-[10px] text-slate-300">
                        <span>GK No.</span>
                        <input
                          type="color"
                          value={awayGkNumberColor}
                          onChange={(e) => {
                            markLineupsDirty(true);
                            setAwayGkNumberColor(e.target.value);
                          }}
                          className="w-7 h-6 rounded cursor-pointer bg-transparent border-0"
                        />
                      </label>
                    </div>
                    {!isValidFormation(awayFormation) && (
                      <p className="text-[11px] text-red-400">
                        Enter hyphen-separated lines totaling 2–10 outfield players (e.g. 4-2-3-1).
                      </p>
                    )}
                    <div className="max-h-72 overflow-y-auto divide-y divide-[#172D52] border border-[#172D52] rounded-lg">
                      {awayPlayers.map((pl) => {
                        const existingEntry =
                          awayStarting.find((s) => s.playerId === pl.id || s.name === pl.fullName) ??
                          awaySubs.find((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inXI = awayStarting.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inSub = awaySubs.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const isCap = Boolean(
                          awayStarting.find((s) => s.playerId === pl.id || s.name === pl.fullName)?.isCaptain
                        );
                        const xiFull = !inXI && awayStarting.length >= 11;
                        return (
                          <div
                            key={pl.id}
                            className={`px-2.5 py-2 flex flex-col gap-1.5 text-xs transition-colors ${
                              inSub
                                ? 'bg-orange-950/55 border-l-4 border-l-orange-400'
                                : inXI
                                  ? 'bg-emerald-950/20 border-l-4 border-l-emerald-500'
                                  : ''
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className={`truncate ${inSub ? 'font-bold text-orange-300' : 'font-semibold text-white'}`}>
                                <span className={`font-mono-tabular mr-1.5 ${inSub ? 'text-orange-200' : 'text-[#F5C518]'}`}>#{pl.shirtNumber ?? '-'}</span>
                                {pl.jerseyName ? `${pl.jerseyName} (${pl.fullName})` : pl.fullName}
                                {inSub && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-orange-500/25 border border-orange-400/60 text-[9px] font-extrabold text-orange-200 uppercase">
                                    SUB
                                  </span>
                                )}
                                {inXI && (
                                  <span className="ml-1.5 px-1.5 py-0.5 rounded bg-emerald-500/20 border border-emerald-400/40 text-[9px] font-extrabold text-emerald-300 uppercase">
                                    XI
                                  </span>
                                )}
                              </span>
                              <span className="text-[10px] text-slate-400 shrink-0">
                                {getPositionShortCode(existingEntry?.position || pl.position)}
                              </span>
                            </div>
                            <div className="flex items-center justify-end gap-1.5 flex-wrap">
                              {(inXI || inSub) && (
                                <select
                                  value={normalizePlayerPosition(existingEntry?.position || pl.position)}
                                  onChange={(e) =>
                                    updateLineupPlayerPosition('away', pl, e.target.value)
                                  }
                                  aria-label={`Position for ${pl.fullName}`}
                                  className="px-1.5 py-1 rounded bg-[#071428] border border-[#1E3A6B] text-[10px] text-slate-200 max-w-[140px]"
                                >
                                  {PLAYER_POSITIONS.map((pos) => (
                                    <option key={pos} value={pos}>
                                      {pos}
                                    </option>
                                  ))}
                                </select>
                              )}
                              {inXI && (
                                <button
                                  type="button"
                                  onClick={() => toggleCaptain('away', pl.fullName)}
                                  className={`px-2 py-1 rounded text-[10px] font-bold ${
                                    isCap ? 'bg-[#F5C518] text-[#071428]' : 'bg-[#071428] text-slate-400'
                                  }`}
                                >
                                  C
                                </button>
                              )}
                              <button
                                type="button"
                                disabled={xiFull}
                                onClick={() => toggleSquadPlayerRole('away', pl, inXI ? 'remove' : 'starting')}
                                className={`px-2.5 py-1 rounded text-[10px] font-bold disabled:opacity-35 disabled:cursor-not-allowed ${
                                  inXI ? 'bg-emerald-600 text-white' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                XI
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('away', pl, inSub ? 'remove' : 'sub')}
                                className={`px-2.5 py-1 rounded text-[10px] font-bold ${
                                  inSub ? 'bg-orange-500 text-[#071428]' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                Sub
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                {/* Live Interactive Pitch & Substitutions Preview */}
                {(homeStarting.length > 0 || awayStarting.length > 0) && (
                  <TacticalLineupPitch
                    match={{
                      ...selectedFixture,
                      redCardsHome: redCardsCount.home,
                      redCardsAway: redCardsCount.away,
                    }}
                    lineups={{
                      published: lineupsPublished,
                      publishedAt: lineupsPublishedAt || undefined,
                      homeFormation,
                      awayFormation,
                      homeManager: effectiveHomeManager,
                      awayManager: effectiveAwayManager,
                      homeManagerPhotoUrl: effectiveHomeManagerPhotoUrl,
                      awayManagerPhotoUrl: effectiveAwayManagerPhotoUrl,
                      homeKitColor,
                      homeNumberColor,
                      homeGkKitColor,
                      homeGkNumberColor,
                      awayKitColor,
                      awayNumberColor,
                      awayGkKitColor,
                      awayGkNumberColor,
                      homeStarting,
                      homeSubs,
                      awayStarting,
                      awaySubs,
                    }}
                    events={events.map((ev, i) => ({
                      id: i + 1,
                      fixtureId: selectedFixture.id,
                      teamId: Number(ev.teamId),
                      playerId: ev.playerId ? Number(ev.playerId) : null,
                      playerName: ev.playerName,
                      assistPlayerId: null,
                      assistPlayerName: ev.assistPlayerName,
                      eventType: ev.eventType,
                      minute: Number(ev.minute) || 1,
                      displayMinute: ev.displayMinute || undefined,
                      dismissalReason: ev.dismissalReason || undefined,
                      notes: ev.notes || '',
                    }))}
                    editable
                    onSwapPlayers={(side, fromIndex, toIndex) => {
                      markLineupsDirty(true);
                      const setter = side === 'home' ? setHomeStarting : setAwayStarting;
                      setter((prev) => {
                        if (
                          fromIndex === toIndex ||
                          fromIndex < 0 ||
                          toIndex < 0 ||
                          fromIndex >= prev.length ||
                          toIndex >= prev.length
                        ) {
                          return prev;
                        }
                        const next = prev.map((item) => {
                          const { slotX: _sx, slotY: _sy, ...rest } = item;
                          return rest;
                        });
                        const a = next[fromIndex];
                        const b = next[toIndex];
                        const posA = a.position;
                        const posB = b.position;
                        next[fromIndex] = { ...b, position: posA };
                        next[toIndex] = { ...a, position: posB };
                        return next;
                      });
                    }}
                  />
                )}
              </div>
            )}

            {workspaceTab === 'report' && (
              <div className="space-y-2.5 bg-[#091833] border border-[#18315A] rounded-xl p-4">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-300">
                    Minute-by-Minute Commentary Entries
                  </span>
                  <button
                    type="button"
                    onClick={addCommentaryRow}
                    className="min-h-[34px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" /> Add Commentary
                  </button>
                </div>
                {commentary.map((c, idx) => (
                  <div key={c.id} className="grid grid-cols-1 sm:grid-cols-12 gap-2 items-center">
                    <input
                      type="number"
                      min={0}
                      max={130}
                      value={c.minute}
                      onChange={(e) =>
                        setCommentary((prev) =>
                          prev.map((row, i) =>
                            i === idx ? { ...row, minute: Number(e.target.value) || 0 } : row
                          )
                        )
                      }
                      className="sm:col-span-2 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular"
                    />
                    <select
                      value={c.type}
                      onChange={(e) =>
                        setCommentary((prev) =>
                          prev.map((row, i) =>
                            i === idx
                              ? { ...row, type: e.target.value as MatchCommentaryItem['type'] }
                              : row
                          )
                        )
                      }
                      className="sm:col-span-2 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value="kickoff">Kickoff</option>
                      <option value="goal">Goal</option>
                      <option value="assist">Assist</option>
                      <option value="chance">Chance</option>
                      <option value="save">Save</option>
                      <option value="card">Card</option>
                      <option value="sub">Sub</option>
                      <option value="halftime">Half Time</option>
                      <option value="fulltime">Full Time</option>
                      <option value="info">Info</option>
                    </select>
                    <input
                      value={c.text}
                      onChange={(e) =>
                        setCommentary((prev) =>
                          prev.map((row, i) => (i === idx ? { ...row, text: e.target.value } : row))
                        )
                      }
                      placeholder="Describe live match action..."
                      className="sm:col-span-7 min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />
                    <button
                      type="button"
                      onClick={() => setCommentary((prev) => prev.filter((_, i) => i !== idx))}
                      className="sm:col-span-1 min-h-[36px] flex items-center justify-center rounded-lg bg-red-950/70 text-red-200"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}

          {confirmDialog && (
            <div className="p-4 rounded-xl bg-amber-950/70 border border-[#F5C518] space-y-3">
              <p className="text-sm font-bold text-white">
                Confirm Result Publication: {selectedFixture.homeTeam?.name} {homeGoals} - {awayGoals}{' '}
                {selectedFixture.awayTeam?.name}
              </p>
              <p className="text-xs text-amber-100">
                Publishing this result will immediately update the public Results, recalculate League Standings, refresh Team &amp; Player Statistics, and notify subscribers.
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => submitResult('confirm')}
                  className="min-h-[42px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs sm:text-sm font-bold"
                >
                  Confirm &amp; Publish Result
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDialog(false)}
                  className="min-h-[42px] px-4 rounded-xl bg-[#091833] text-slate-200 text-xs sm:text-sm font-semibold"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => submitResult('live')}
              className="min-h-[44px] px-5 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <Radio className="w-4 h-4" />
              Save Live Update
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => submitResult('draft')}
              className="min-h-[44px] px-5 rounded-xl bg-[#15315E] hover:bg-[#1D407A] text-white text-sm font-semibold inline-flex items-center gap-2"
            >
              <Save className="w-4 h-4" />
              Save Draft
            </button>
            <button
              type="submit"
              disabled={busy}
              className="min-h-[44px] px-5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-sm font-bold inline-flex items-center gap-2"
            >
              <CheckCircle2 className="w-4 h-4" />
              {selectedFixture.status === 'full_time'
                ? 'Correct & Republish Result'
                : 'Confirm & Publish Result'}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

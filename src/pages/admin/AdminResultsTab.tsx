import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { CheckCircle2, Flag, Pause, Play, Plus, Radio, Save, Send, Timer, Trash2 } from 'lucide-react';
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
} from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, getDisplayLiveMinute, useLiveClockTick } from '../../utils/liveClock.ts';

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
  teamId: number;
  playerId: string;
  playerName: string;
  assistPlayerName: string;
  eventType: string;
  minute: number;
  notes: string;
}

interface AdminResultsTabProps {
  mode?: 'live' | 'results';
  initialFixtureId?: number | null;
  fixtures: AdminFixtureWithDetails[];
  playersByTeam: Map<number, PlayerItem[]>;
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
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
  passesHome: 0,
  passesAway: 0,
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
  playersByTeam,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onRefresh,
}: AdminResultsTabProps) {
  const orderedFixtures = useMemo(() => {
    if (mode !== 'live') return fixtures;
    const rank = (s: string) => (s === 'live' ? 0 : s === 'scheduled' ? 1 : 2);
    return [...fixtures].sort((a, b) => rank(a.status) - rank(b.status));
  }, [fixtures, mode]);

  const [selectedFixtureId, setSelectedFixtureId] = useState<number>(() => {
    if (initialFixtureId) return initialFixtureId;
    const liveFirst = orderedFixtures.find((f) => f.status === 'live');
    return liveFirst?.id ?? orderedFixtures[0]?.id ?? 0;
  });

  useEffect(() => {
    if (initialFixtureId && orderedFixtures.some((f) => f.id === initialFixtureId)) {
      setSelectedFixtureId(initialFixtureId);
    }
  }, [initialFixtureId, orderedFixtures]);

  useEffect(() => {
    if (mode === 'live' && !initialFixtureId) {
      const hasLive = orderedFixtures.find((f) => f.status === 'live');
      if (hasLive && !orderedFixtures.some((f) => f.id === selectedFixtureId && f.status === 'live')) {
        setSelectedFixtureId(hasLive.id);
      }
    }
  }, [mode, initialFixtureId, orderedFixtures, selectedFixtureId]);

  const selectedFixture =
    orderedFixtures.find((f) => f.id === selectedFixtureId) ?? orderedFixtures[0] ?? null;

  const [homeGoals, setHomeGoals] = useState('0');
  const [awayGoals, setAwayGoals] = useState('0');
  const [halfTimeHome, setHalfTimeHome] = useState('');
  const [halfTimeAway, setHalfTimeAway] = useState('');
  const [liveMinute, setLiveMinute] = useState('68');
  const [livePeriod, setLivePeriod] = useState('2nd Half');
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
  const [homeStarting, setHomeStarting] = useState<MatchLineupPlayer[]>([]);
  const [homeSubs, setHomeSubs] = useState<MatchLineupPlayer[]>([]);
  const [awayStarting, setAwayStarting] = useState<MatchLineupPlayer[]>([]);
  const [awaySubs, setAwaySubs] = useState<MatchLineupPlayer[]>([]);
  const [commentary, setCommentary] = useState<MatchCommentaryItem[]>([]);

  const [confirmDialog, setConfirmDialog] = useState(false);
  const [confirmEndMatch, setConfirmEndMatch] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Quick live event entry state (usable while match is in play)
  const [quickTeamId, setQuickTeamId] = useState<string>('');
  const [quickEventType, setQuickEventType] = useState<string>('goal');
  const [quickPlayerId, setQuickPlayerId] = useState<string>('');
  const [quickPlayerName, setQuickPlayerName] = useState<string>('');
  const [quickAssistName, setQuickAssistName] = useState<string>('');
  const [quickMinute, setQuickMinute] = useState<string>('');
  const [quickCommentary, setQuickCommentary] = useState<string>('');

  useLiveClockTick(Boolean(selectedFixture?.status === 'live' && selectedFixture?.liveClockRunning));
  const computedLiveMin = selectedFixture ? getDisplayLiveMinute(selectedFixture) : 1;
  const liveClockDisplay = selectedFixture ? formatLiveClockBadge(selectedFixture) : '';

  useEffect(() => {
    if (!selectedFixture) return;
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
    setLiveMinute(
      selectedFixture.liveMinute !== null && selectedFixture.liveMinute !== undefined
        ? String(selectedFixture.liveMinute)
        : '45'
    );
    setLivePeriod(selectedFixture.livePeriod || '1st Half');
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
        teamId: ev.teamId,
        playerId: ev.playerId ? String(ev.playerId) : '',
        playerName: ev.playerName,
        assistPlayerName: ev.assistPlayerName,
        eventType: ev.eventType,
        minute: ev.minute,
        notes: ev.notes || '',
      }))
    );

    const parsedStats = safeParseJson<Partial<MatchStats>>(
      selectedFixture.resultDetail?.statsJson,
      {}
    );
    setStats({ ...DEFAULT_STATS, ...parsedStats });

    const parsedLineups = safeParseJson<Partial<MatchLineups>>(
      selectedFixture.resultDetail?.lineupsJson,
      {}
    );
    setHomeFormation(parsedLineups.homeFormation || '4-3-3');
    setAwayFormation(parsedLineups.awayFormation || '4-2-3-1');
    setHomeManager(parsedLineups.homeManager || '');
    setAwayManager(parsedLineups.awayManager || '');
    setHomeStarting(Array.isArray(parsedLineups.homeStarting) ? parsedLineups.homeStarting : []);
    setHomeSubs(Array.isArray(parsedLineups.homeSubs) ? parsedLineups.homeSubs : []);
    setAwayStarting(Array.isArray(parsedLineups.awayStarting) ? parsedLineups.awayStarting : []);
    setAwaySubs(Array.isArray(parsedLineups.awaySubs) ? parsedLineups.awaySubs : []);

    const parsedCommentary = safeParseJson<MatchCommentaryItem[]>(
      selectedFixture.resultDetail?.commentaryJson,
      []
    );
    setCommentary(Array.isArray(parsedCommentary) ? parsedCommentary : []);

    setConfirmDialog(false);
    setConfirmEndMatch(false);
    setQuickTeamId(String(selectedFixture.homeTeamId));
    setQuickPlayerId('');
    setQuickPlayerName('');
    setQuickAssistName('');
    setQuickMinute('');
  }, [
    selectedFixture?.id,
    selectedFixture?.homeScore,
    selectedFixture?.awayScore,
    selectedFixture?.livePeriod,
    selectedFixture?.liveClockStartedAt,
    selectedFixture?.events?.length,
    selectedFixture?.resultDetail?.commentaryJson,
  ]);

  const homePlayers = selectedFixture ? playersByTeam.get(selectedFixture.homeTeamId) ?? [] : [];
  const awayPlayers = selectedFixture ? playersByTeam.get(selectedFixture.awayTeamId) ?? [] : [];
  const combinedPlayers = [...homePlayers, ...awayPlayers];

  const addEventRow = () => {
    if (!selectedFixture) return;
    setEvents((prev) => [
      ...prev,
      {
        teamId: selectedFixture.homeTeamId,
        playerId: '',
        playerName: '',
        assistPlayerName: '',
        eventType: 'goal',
        minute: Number(liveMinute) || 1,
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
    setCommentary((prev) => [
      {
        id: `c-${Date.now()}`,
        minute: Number(liveMinute) || 1,
        type: 'info',
        text: '',
      },
      ...prev,
    ]);
  };

  const populateLineupsFromRoster = () => {
    setHomeStarting(
      homePlayers.slice(0, 11).map((p, idx) => ({
        playerId: p.id,
        name: p.fullName,
        shirtNumber: p.shirtNumber,
        position: p.position,
        isCaptain: idx === 0,
      }))
    );
    setHomeSubs(
      homePlayers.slice(11).map((p) => ({
        playerId: p.id,
        name: p.fullName,
        shirtNumber: p.shirtNumber,
        position: p.position,
      }))
    );
    setAwayStarting(
      awayPlayers.slice(0, 11).map((p, idx) => ({
        playerId: p.id,
        name: p.fullName,
        shirtNumber: p.shirtNumber,
        position: p.position,
        isCaptain: idx === 0,
      }))
    );
    setAwaySubs(
      awayPlayers.slice(11).map((p) => ({
        playerId: p.id,
        name: p.fullName,
        shirtNumber: p.shirtNumber,
        position: p.position,
      }))
    );
  };

  const submitResult = async (action: 'draft' | 'live' | 'confirm') => {
    if (!selectedFixture) return;
    setBusy(true);
    setFeedback(null);
    setConfirmDialog(false);
    try {
      const lineupsPayload: MatchLineups = {
        homeFormation,
        awayFormation,
        homeManager,
        awayManager,
        homeStarting,
        homeSubs,
        awayStarting,
        awaySubs,
      };
      const res = await authFetch('/api/admin/results', {
        method: 'POST',
        body: JSON.stringify({
          fixtureId: selectedFixture.id,
          homeGoals: Number(homeGoals),
          awayGoals: Number(awayGoals),
          halfTimeHome: halfTimeHome === '' ? null : Number(halfTimeHome),
          halfTimeAway: halfTimeAway === '' ? null : Number(halfTimeAway),
          liveMinute: liveMinute === '' ? null : Number(liveMinute),
          livePeriod,
          attendance: attendance === '' ? null : Number(attendance),
          referee,
          motmPlayerId: motmPlayerId ? Number(motmPlayerId) : null,
          matchReport,
          stats,
          lineups: lineupsPayload,
          commentary: commentary.filter((c) => c.text.trim()),
          events: events.map((ev) => ({
            teamId: Number(ev.teamId),
            playerId: ev.playerId ? Number(ev.playerId) : null,
            playerName: ev.playerName,
            assistPlayerName: ev.assistPlayerName,
            eventType: ev.eventType,
            minute: Number(ev.minute),
            notes: ev.notes,
          })),
          action,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save result.');

      setFeedback({
        type: 'ok',
        text:
          action === 'confirm'
            ? 'Result confirmed & published! Standings, team records, and player stats updated transactionally.'
            : action === 'live'
              ? `Live match state updated (${homeGoals}-${awayGoals}, ${liveMinute}' ${livePeriod}) and pushed to supporters!`
              : 'Match result saved as draft (not yet counted in public standings).',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const applyLiveAction = async (
    actionType: 'kickoff' | 'halftime' | 'second_half' | 'end_match' | 'pause' | 'resume' | 'quick_event',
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

      if (actionType === 'quick_event') {
        setQuickPlayerId('');
        setQuickPlayerName('');
        setQuickAssistName('');
        setQuickMinute('');
        setQuickCommentary('');
      }
      setFeedback({
        type: 'ok',
        text:
          actionType === 'kickoff'
            ? 'Match kicked off! Live minute clock started automatically from 1\'.'
            : actionType === 'halftime'
              ? '1st half ended! Half-time set and live clock paused at 45\'.'
              : actionType === 'second_half'
                ? '2nd half started! Live minute clock running from 46\'.'
                : actionType === 'end_match'
                  ? 'Full-time whistle! Match ended, standings recalculated, and final result published.'
                  : actionType === 'pause'
                    ? `Live clock paused at ${body.nextMinute}'.`
                    : actionType === 'resume'
                      ? `Live clock resumed from ${body.nextMinute}'.`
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
    const entry: MatchLineupPlayer = {
      playerId: player.id,
      name: player.fullName,
      shirtNumber: player.shirtNumber,
      position: player.position,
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

  const toggleCaptain = (side: 'home' | 'away', playerName: string) => {
    const setter = side === 'home' ? setHomeStarting : setAwayStarting;
    setter((prev) =>
      prev.map((p) => ({
        ...p,
        isCaptain: p.name === playerName ? !p.isCaptain : false,
      }))
    );
  };

  const liveList = orderedFixtures.filter((f) => f.status === 'live');

  return (
    <div className="space-y-5">
      {mode === 'live' && (
        <div className="bg-[#091833] border border-emerald-700/60 rounded-2xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
              <h2 className="font-display text-lg font-extrabold text-white tracking-wide">
                Live Match Center ({liveList.length} Live Now)
              </h2>
            </div>
            <span className="text-xs text-slate-300">
              Select any live or upcoming fixture below to start the clock, enter goals/cards/subs, and update lineups.
            </span>
          </div>
          {liveList.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {liveList.map((lf) => (
                <button
                  key={lf.id}
                  type="button"
                  onClick={() => setSelectedFixtureId(lf.id)}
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
              MW {fx.matchweek} · {fx.homeTeam?.name} vs {fx.awayTeam?.name} ({formatDateShort(fx.matchDate)} · {fx.status === 'live' ? `LIVE ${formatLiveClockBadge(fx)}` : statusLabel(fx.status)})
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
                Matchweek {selectedFixture.matchweek} · {formatDateShort(selectedFixture.matchDate)} {selectedFixture.kickoffTime}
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

            <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
              <div className="flex items-center justify-end gap-2.5 min-w-0">
                <span className="font-display text-base sm:text-xl font-bold text-white truncate text-right">
                  {selectedFixture.homeTeam?.name}
                </span>
                <TeamBadge
                  name={selectedFixture.homeTeam?.name ?? 'Home'}
                  shortName={selectedFixture.homeTeam?.shortName}
                  badgeUrl={selectedFixture.homeTeam?.badgeUrl}
                  primaryColor={selectedFixture.homeTeam?.primaryColor}
                  secondaryColor={selectedFixture.homeTeam?.secondaryColor}
                  size={34}
                />
              </div>
              <div className="px-4 py-1.5 rounded-xl bg-[#071428] border border-[#1E3A6B] text-center">
                <span className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#F5C518]">
                  {homeGoals} - {awayGoals}
                </span>
              </div>
              <div className="flex items-center justify-start gap-2.5 min-w-0">
                <TeamBadge
                  name={selectedFixture.awayTeam?.name ?? 'Away'}
                  shortName={selectedFixture.awayTeam?.shortName}
                  badgeUrl={selectedFixture.awayTeam?.badgeUrl}
                  primaryColor={selectedFixture.awayTeam?.primaryColor}
                  secondaryColor={selectedFixture.awayTeam?.secondaryColor}
                  size={34}
                />
                <span className="font-display text-base sm:text-xl font-bold text-white truncate">
                  {selectedFixture.awayTeam?.name}
                </span>
              </div>
            </div>

            {/* Guided Match Phase Stepper */}
            <div className="border-t border-[#18315A] pt-3 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {selectedFixture.status !== 'live' && selectedFixture.status !== 'full_time' && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void applyLiveAction('kickoff')}
                    className="min-h-[38px] px-3.5 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5 shadow-sm"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Kick Off 1st Half (Start 1&apos;)
                  </button>
                )}

                {selectedFixture.status === 'live' && (
                  <>
                    {selectedFixture.liveClockRunning ? (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void applyLiveAction('pause')}
                        className="min-h-[38px] px-3 rounded-xl bg-amber-900/75 hover:bg-amber-800 text-amber-100 text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Pause className="w-3.5 h-3.5" />
                        Pause Clock
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void applyLiveAction('resume')}
                        className="min-h-[38px] px-3 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Play className="w-3.5 h-3.5" />
                        Resume Clock
                      </button>
                    )}

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void applyLiveAction('halftime')}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                        selectedFixture.livePeriod === '1st Half'
                          ? 'bg-amber-500 hover:bg-amber-400 text-[#071428] border-amber-300'
                          : 'bg-[#15315E] hover:bg-[#1D407A] text-white border-[#1E3A6B]'
                      }`}
                    >
                      End 1st Half (Half Time)
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void applyLiveAction('second_half')}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                        selectedFixture.livePeriod === 'Half Time'
                          ? 'bg-[#1D6FF2] hover:bg-[#155AD0] text-white border-blue-400'
                          : 'bg-[#15315E] hover:bg-[#1D407A] text-white border-[#1E3A6B]'
                      }`}
                    >
                      <Play className="w-3.5 h-3.5" />
                      Start 2nd Half (46&apos;)
                    </button>

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmEndMatch((v) => !v)}
                      className={`min-h-[38px] px-3.5 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition-colors ${
                        selectedFixture.livePeriod === '2nd Half' || selectedFixture.livePeriod === 'Added Time'
                          ? 'bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-400'
                          : 'bg-[#0E2242] hover:bg-emerald-800/70 text-emerald-200 border-emerald-700/70'
                      }`}
                    >
                      <Flag className="w-3.5 h-3.5" />
                      End 2nd Half (Full Time)
                    </button>
                  </>
                )}
              </div>

              <div className="flex items-end gap-2">
                <div>
                  <label className="block text-[10px] text-slate-400">Set Min</label>
                  <input
                    type="number"
                    min={0}
                    max={130}
                    value={liveMinute}
                    onChange={(e) => setLiveMinute(e.target.value)}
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
            </div>

            {confirmEndMatch && selectedFixture.status === 'live' && (
              <div className="p-3 rounded-xl bg-emerald-950/60 border border-emerald-500 flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs text-emerald-100">
                  <strong>End 2nd Half &amp; Finish Match?</strong> Final score{' '}
                  <span className="font-mono-tabular font-bold text-[#F5C518]">
                    {selectedFixture.homeTeam?.shortName} {homeGoals} - {awayGoals}{' '}
                    {selectedFixture.awayTeam?.shortName}
                  </span>{' '}
                  will be published and standings recalculated.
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
              {selectedFixture.status !== 'full_time' && (
                <div className="bg-[#091833] border border-emerald-700/60 rounded-xl p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                      <h3 className="text-xs sm:text-sm font-bold text-white">
                        Quick Live Event (Updates Score &amp; Pushes Instantly)
                      </h3>
                    </div>
                    <span className="text-[11px] text-emerald-300 font-mono-tabular">
                      Auto Minute: {selectedFixture.status === 'live' ? liveClockDisplay : `${liveMinute || 1}'`}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      aria-label="Live update team"
                      value={quickTeamId || String(selectedFixture.homeTeamId)}
                      onChange={(e) => {
                        setQuickTeamId(e.target.value);
                        setQuickPlayerId('');
                      }}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value={selectedFixture.homeTeamId}>
                        {selectedFixture.homeTeam?.shortName}
                      </option>
                      <option value={selectedFixture.awayTeamId}>
                        {selectedFixture.awayTeam?.shortName}
                      </option>
                    </select>

                    <select
                      aria-label="Live update event type"
                      value={quickEventType}
                      onChange={(e) => setQuickEventType(e.target.value)}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value="goal">Goal (+1)</option>
                      <option value="penalty_goal">Penalty Goal (+1)</option>
                      <option value="penalty_missed">Penalty Missed (✕)</option>
                      <option value="own_goal">Own Goal (+1 Opp)</option>
                      <option value="yellow_card">Yellow Card</option>
                      <option value="red_card">Red Card</option>
                      <option value="substitution">Substitution</option>
                      <option value="commentary">Commentary Note</option>
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={130}
                      value={quickMinute}
                      onChange={(e) => setQuickMinute(e.target.value)}
                      placeholder={`${selectedFixture.status === 'live' ? computedLiveMin : 1}'`}
                      className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center"
                    />

                    {quickEventType !== 'commentary' && (
                      <>
                        <select
                          value={quickPlayerId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const roster =
                              playersByTeam.get(Number(quickTeamId || selectedFixture.homeTeamId)) ?? [];
                            const found = roster.find((p) => String(p.id) === pid);
                            setQuickPlayerId(pid);
                            if (found) setQuickPlayerName(found.fullName);
                          }}
                          className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        >
                          <option value="">
                            {quickEventType === 'substitution' ? 'Sub On (Roster)...' : 'Player (Roster)...'}
                          </option>
                          {(playersByTeam.get(Number(quickTeamId || selectedFixture.homeTeamId)) ?? []).map(
                            (p) => (
                              <option key={p.id} value={p.id}>
                                #{p.shirtNumber ?? '-'} {p.fullName}
                              </option>
                            )
                          )}
                        </select>

                        <input
                          value={quickPlayerName}
                          onChange={(e) => setQuickPlayerName(e.target.value)}
                          placeholder={
                            quickEventType === 'substitution' ? 'Player On (In)' : 'Player name'
                          }
                          className="sm:col-span-2 min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />

                        <input
                          value={quickAssistName}
                          onChange={(e) => setQuickAssistName(e.target.value)}
                          placeholder={
                            quickEventType === 'substitution' ? 'Player Off (Out)' : 'Assist / note'
                          }
                          className="sm:col-span-3 min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </>
                    )}

                    <input
                      value={quickCommentary}
                      onChange={(e) => setQuickCommentary(e.target.value)}
                      placeholder="Optional live commentary note (e.g., Brilliant counter-attack finish!)"
                      className={`${
                        quickEventType === 'commentary' ? 'sm:col-span-5' : 'sm:col-span-9'
                      } min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white`}
                    />

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void applyLiveAction('quick_event', {
                          teamId: Number(quickTeamId || selectedFixture.homeTeamId),
                          eventType: quickEventType,
                          playerId: quickPlayerId ? Number(quickPlayerId) : null,
                          playerName: quickPlayerName,
                          assistPlayerName: quickAssistName,
                          minute: quickMinute ? Number(quickMinute) : computedLiveMin,
                          commentaryText: quickCommentary,
                        })
                      }
                      className="sm:col-span-3 min-h-[38px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1.5"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Push Live Update
                    </button>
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
            <div className="space-y-2.5 bg-[#091833] border border-[#18315A] rounded-xl p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-bold text-white">
                  Match Events (Goals, Cards, Penalties, Substitutions)
                </h3>
                <button
                  type="button"
                  onClick={addEventRow}
                  className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold inline-flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Event
                </button>
              </div>

              {events.length === 0 && (
                <p className="text-xs text-slate-400 py-3">
                  No match events recorded yet. Use Quick Live Event or click &quot;Add Event&quot; above.
                </p>
              )}

              {events.map((ev, idx) => {
                const teamRoster = playersByTeam.get(Number(ev.teamId)) ?? [];
                const isSub = ev.eventType === 'substitution';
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
                      <option value={selectedFixture.homeTeamId}>
                        {selectedFixture.homeTeam?.shortName}
                      </option>
                      <option value={selectedFixture.awayTeamId}>
                        {selectedFixture.awayTeam?.shortName}
                      </option>
                    </select>

                    <select
                      value={ev.eventType}
                      onChange={(e) => updateEventRow(idx, { eventType: e.target.value })}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value="goal">Goal</option>
                      <option value="penalty_goal">Penalty Goal</option>
                      <option value="penalty_missed">Penalty Missed</option>
                      <option value="own_goal">Own Goal</option>
                      <option value="yellow_card">Yellow Card</option>
                      <option value="red_card">Red Card</option>
                      <option value="substitution">Substitution</option>
                    </select>

                    <input
                      type="number"
                      min={1}
                      max={130}
                      value={ev.minute}
                      onChange={(e) => updateEventRow(idx, { minute: Number(e.target.value) })}
                      placeholder="Min"
                      title="Minute"
                      className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular"
                    />

                    <select
                      value={ev.playerId}
                      onChange={(e) => {
                        const pid = e.target.value;
                        const found = teamRoster.find((p) => String(p.id) === pid);
                        updateEventRow(idx, {
                          playerId: pid,
                          playerName: found ? found.fullName : ev.playerName,
                        });
                      }}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value="">{isSub ? 'Player On...' : 'Roster Player...'}</option>
                      {teamRoster.map((p) => (
                        <option key={p.id} value={p.id}>
                          #{p.shirtNumber ?? '-'} {p.fullName}
                        </option>
                      ))}
                    </select>

                    <input
                      value={ev.playerName}
                      onChange={(e) => updateEventRow(idx, { playerName: e.target.value })}
                      placeholder={isSub ? 'Player On (In)' : 'Player name'}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />

                    <input
                      value={ev.assistPlayerName}
                      onChange={(e) => updateEventRow(idx, { assistPlayerName: e.target.value })}
                      placeholder={isSub ? 'Player Off (Out)' : 'Assist'}
                      className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    />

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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-[#091833] border border-[#18315A] rounded-xl p-4">
                {(
                  [
                    { label: 'Possession (%)', hk: 'possessionHome', ak: 'possessionAway' },
                    { label: 'Total Shots', hk: 'shotsHome', ak: 'shotsAway' },
                    { label: 'Shots on Target', hk: 'shotsOnTargetHome', ak: 'shotsOnTargetAway' },
                    { label: 'Corners', hk: 'cornersHome', ak: 'cornersAway' },
                    { label: 'Fouls', hk: 'foulsHome', ak: 'foulsAway' },
                    { label: 'Offsides', hk: 'offsidesHome', ak: 'offsidesAway' },
                    { label: 'Saves', hk: 'savesHome', ak: 'savesAway' },
                    { label: 'Passes', hk: 'passesHome', ak: 'passesAway' },
                  ] as Array<{ label: string; hk: keyof MatchStats; ak: keyof MatchStats }>
                ).map((item) => (
                  <div key={item.label} className="grid grid-cols-[1fr_auto_1fr] items-center gap-2 text-xs">
                    <input
                      type="number"
                      min={0}
                      value={stats[item.hk]}
                      onChange={(e) =>
                        setStats((prev) => ({ ...prev, [item.hk]: Number(e.target.value) || 0 }))
                      }
                      aria-label={`${selectedFixture.homeTeam?.shortName} ${item.label}`}
                      className="min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-white text-center font-mono-tabular"
                    />
                    <span className="text-slate-300 font-semibold text-center min-w-[110px]">
                      {item.label}
                    </span>
                    <input
                      type="number"
                      min={0}
                      value={stats[item.ak]}
                      onChange={(e) =>
                        setStats((prev) => ({ ...prev, [item.ak]: Number(e.target.value) || 0 }))
                      }
                      aria-label={`${selectedFixture.awayTeam?.shortName} ${item.label}`}
                      className="min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-white text-center font-mono-tabular"
                    />
                  </div>
                ))}
              </div>
            )}

            {workspaceTab === 'lineups' && (
              <div className="space-y-4 bg-[#091833] border border-[#18315A] rounded-xl p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-slate-300">
                    Customize formations, coaches, Starting XI &amp; bench players. Goals, cards &amp; substitutions automatically show on the pitch.
                  </p>
                  <button
                    type="button"
                    onClick={populateLineupsFromRoster}
                    className="min-h-[34px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                  >
                    Fill From Club Rosters
                  </button>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  {/* Home Lineup Editor */}
                  <div className="bg-[#0E2242] border border-[#1B335C] rounded-xl p-3 space-y-2.5">
                    <div className="flex items-center justify-between">
                      <p className="text-xs font-bold text-[#F5C518]">{selectedFixture.homeTeam?.name}</p>
                      <span className="text-[11px] text-slate-300 font-mono-tabular">
                        XI: {homeStarting.length} · Bench: {homeSubs.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={homeFormation}
                        onChange={(e) => setHomeFormation(e.target.value)}
                        aria-label="Home formation"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        {['4-3-3', '4-2-3-1', '5-3-2', '4-4-2', '3-5-2', '3-4-3', '4-1-4-1'].map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                      <input
                        value={homeManager}
                        onChange={(e) => setHomeManager(e.target.value)}
                        placeholder="Coach name"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-[#172D52] border border-[#172D52] rounded-lg">
                      {homePlayers.map((pl) => {
                        const inXI = homeStarting.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inSub = homeSubs.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const isCap = homeStarting.some(
                          (s) => (s.playerId === pl.id || s.name === pl.fullName) && s.isCaptain
                        );
                        return (
                          <div key={pl.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="text-white truncate">
                              <span className="font-mono-tabular text-[#F5C518] mr-1.5">#{pl.shirtNumber ?? '-'}</span>
                              {pl.fullName}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {inXI && (
                                <button
                                  type="button"
                                  onClick={() => toggleCaptain('home', pl.fullName)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    isCap ? 'bg-[#F5C518] text-[#071428]' : 'bg-[#071428] text-slate-400'
                                  }`}
                                >
                                  C
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('home', pl, inXI ? 'remove' : 'starting')}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  inXI ? 'bg-emerald-600 text-white' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                XI
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('home', pl, inSub ? 'remove' : 'sub')}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  inSub ? 'bg-[#1D6FF2] text-white' : 'bg-[#071428] text-slate-300'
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
                      <span className="text-[11px] text-slate-300 font-mono-tabular">
                        XI: {awayStarting.length} · Bench: {awaySubs.length}
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        value={awayFormation}
                        onChange={(e) => setAwayFormation(e.target.value)}
                        aria-label="Away formation"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        {['4-2-3-1', '4-3-3', '5-3-2', '4-4-2', '3-5-2', '3-4-3', '4-1-4-1'].map((f) => (
                          <option key={f} value={f}>{f}</option>
                        ))}
                      </select>
                      <input
                        value={awayManager}
                        onChange={(e) => setAwayManager(e.target.value)}
                        placeholder="Coach name"
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      />
                    </div>
                    <div className="max-h-56 overflow-y-auto divide-y divide-[#172D52] border border-[#172D52] rounded-lg">
                      {awayPlayers.map((pl) => {
                        const inXI = awayStarting.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const inSub = awaySubs.some((s) => s.playerId === pl.id || s.name === pl.fullName);
                        const isCap = awayStarting.some(
                          (s) => (s.playerId === pl.id || s.name === pl.fullName) && s.isCaptain
                        );
                        return (
                          <div key={pl.id} className="px-2.5 py-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="text-white truncate">
                              <span className="font-mono-tabular text-[#F5C518] mr-1.5">#{pl.shirtNumber ?? '-'}</span>
                              {pl.fullName}
                            </span>
                            <div className="flex items-center gap-1 shrink-0">
                              {inXI && (
                                <button
                                  type="button"
                                  onClick={() => toggleCaptain('away', pl.fullName)}
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold ${
                                    isCap ? 'bg-[#F5C518] text-[#071428]' : 'bg-[#071428] text-slate-400'
                                  }`}
                                >
                                  C
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('away', pl, inXI ? 'remove' : 'starting')}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  inXI ? 'bg-emerald-600 text-white' : 'bg-[#071428] text-slate-300'
                                }`}
                              >
                                XI
                              </button>
                              <button
                                type="button"
                                onClick={() => toggleSquadPlayerRole('away', pl, inSub ? 'remove' : 'sub')}
                                className={`px-2 py-0.5 rounded text-[10px] font-bold ${
                                  inSub ? 'bg-[#1D6FF2] text-white' : 'bg-[#071428] text-slate-300'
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

                {/* Live Tactical Pitch & Substitutions Preview */}
                {(homeStarting.length > 0 || awayStarting.length > 0) && (
                  <TacticalLineupPitch
                    match={selectedFixture}
                    lineups={{
                      homeFormation,
                      awayFormation,
                      homeManager,
                      awayManager,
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
                      notes: ev.notes || '',
                    }))}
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

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CalendarPlus, Flag, Pause, Play, Radio, RefreshCw, Search, Send, Trash2, Wand2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, PlayerItem, Season, TeamDetail, Venue } from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, getDisplayLiveMinute, useLiveClockTick } from '../../utils/liveClock.ts';
import {
  BOOKING_EVENT_TYPES,
  FIXTURE_STAGES,
  MATCH_EVENT_TYPES,
  ON_PITCH_RESTRICTED_EVENT_TYPES,
  TEAM_MATCH_EVENT_TYPES,
  comparePlayersByPosition,
  formatEventMinuteCore,
  formatMatchMinuteDisplay,
  formatStageLabel,
  getFixturePlayerStates,
  getPositionShortCode,
  isKnockoutStage,
  normalizePlayerPosition,
  resolveShortJerseyName,
  sortAdminFixtures,
  stageUsesMatchdayNumber,
} from '../../utils/matchHelpers.ts';
import type { MatchLineups } from '../../types/league.ts';

const SUB_OPTION_STYLE = {
  color: '#FB923C',
  backgroundColor: '#2B1404',
  fontWeight: 700,
} as const;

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

interface FixtureWithInlineData extends FixtureItem {
  resultDetail?: { lineupsJson?: string } | null;
  events?: Array<{
    id?: number;
    teamId: number;
    playerId?: number | null;
    playerName?: string;
    assistPlayerId?: number | null;
    assistPlayerName?: string;
    eventType: string;
    minute?: number;
    displayMinute?: string;
  }>;
}

interface AdminFixturesTabProps {
  fixtures: FixtureWithInlineData[];
  playersByTeam: Map<number, PlayerItem[]>;
  teams: TeamDetail[];
  venues: Venue[];
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onOpenLiveMatch: (fixtureId: number) => void;
  onFixturePatched?: (fixture: any) => void;
  onRefresh: () => void;
}

export function AdminFixturesTab({
  fixtures,
  playersByTeam,
  teams,
  venues,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onOpenLiveMatch,
  onFixturePatched,
  onRefresh,
}: AdminFixturesTabProps) {
  const selectedSeason = seasons.find((s) => s.id === selectedSeasonId) || seasons[0] || null;
  const seasonDefaultHalf = Math.max(5, Math.min(60, selectedSeason?.defaultHalfMinutes || 45));
  const seasonGroups = selectedSeason?.groups || [];

  const [editingId, setEditingId] = useState<number | null>(null);
  const [matchweek, setMatchweek] = useState('6');
  const [stage, setStage] = useState('matchday');
  const [groupName, setGroupName] = useState('');
  const [halfDurationMinutes, setHalfDurationMinutes] = useState(() => String(seasonDefaultHalf));
  const [homeTeamId, setHomeTeamId] = useState('');
  const [awayTeamId, setAwayTeamId] = useState('');
  const [venueId, setVenueId] = useState('');
  const [matchDate, setMatchDate] = useState('2026-12-22');
  const [kickoffTime, setKickoffTime] = useState('16:00');
  const [status, setStatus] = useState('scheduled');
  const [conflictWarning, setConflictWarning] = useState('');
  const [genStartDate, setGenStartDate] = useState('2027-01-10');

  const [liveMinute, setLiveMinute] = useState('1');
  const [livePeriod, setLivePeriod] = useState('1st Half');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmEndFixtureId, setConfirmEndFixtureId] = useState<number | null>(null);

  // Inline live match updater state inside Fixtures
  const [inlineLiveId, setInlineLiveId] = useState<number | null>(null);
  const [liveTeamId, setLiveTeamId] = useState<string>('');
  const [liveEventType, setLiveEventType] = useState<string>('');
  const [livePlayerFilter, setLivePlayerFilter] = useState<string>('');
  const [livePlayerId, setLivePlayerId] = useState<string>('');
  const [livePlayerName, setLivePlayerName] = useState<string>('');
  const [liveAssistName, setLiveAssistName] = useState<string>('');
  const [liveDismissalReason, setLiveDismissalReason] = useState<string>('violent_conduct');
  const [liveSubReason, setLiveSubReason] = useState<'tactical' | 'injury'>('tactical');
  const [liveCustomMin, setLiveCustomMin] = useState<string>('');
  const [liveAdded1st, setLiveAdded1st] = useState<string>('0');
  const [liveAdded2nd, setLiveAdded2nd] = useState<string>('0');
  const [liveNote, setLiveNote] = useState<string>('');
  const [editingAssistEvId, setEditingAssistEvId] = useState<number | null>(null);
  const [editingEvPlayerId, setEditingEvPlayerId] = useState<string>('');
  const [editingEvPlayerName, setEditingEvPlayerName] = useState<string>('');
  const [editingAssistVal, setEditingAssistVal] = useState<string>('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement | null>(null);

  const activeTeams = teams.filter((t) => t.isActive);
  useLiveClockTick(fixtures.some((f) => f.status === 'live' && f.liveClockRunning));

  useEffect(() => {
    if (!editingId) {
      setHalfDurationMinutes(String(seasonDefaultHalf));
    }
  }, [selectedSeasonId, seasonDefaultHalf, editingId]);

  const resetForm = () => {
    setEditingId(null);
    const defaultStage =
      selectedSeason?.competitionType === 'friendly'
        ? 'friendly'
        : selectedSeason?.competitionType === 'cup_groups_knockout' && seasonGroups.length > 0
          ? 'group_stage'
          : 'matchday';
    setStage(defaultStage);
    setGroupName(defaultStage === 'group_stage' && seasonGroups[0] ? seasonGroups[0].name : '');
    setHalfDurationMinutes(String(seasonDefaultHalf));
    setMatchweek('6');
    setHomeTeamId('');
    setAwayTeamId('');
    setVenueId('');
    setStatus('scheduled');
    setLiveMinute('1');
    setLivePeriod('1st Half');
    setConflictWarning('');
  };

  const startEdit = (fx: FixtureItem) => {
    const fxStage = fx.stage || 'matchday';
    setEditingId(fx.id);
    if (fx.seasonId && fx.seasonId !== selectedSeasonId) {
      onSelectSeason(fx.seasonId);
    }
    setStage(fxStage);
    setGroupName(fx.groupName || '');
    setHalfDurationMinutes(String(fx.halfDurationMinutes || seasonDefaultHalf));
    setMatchweek(stageUsesMatchdayNumber(fxStage) ? String(fx.matchweek || 1) : '');
    setHomeTeamId(fx.homeTeamId ? String(fx.homeTeamId) : '');
    setAwayTeamId(fx.awayTeamId ? String(fx.awayTeamId) : '');
    setVenueId(fx.venueId ? String(fx.venueId) : '');
    setMatchDate(fx.matchDate);
    setKickoffTime(fx.kickoffTime);
    setStatus(fx.status);
    setLiveMinute(
      fx.status === 'live'
        ? String(getDisplayLiveMinute(fx))
        : fx.liveMinute !== null && fx.liveMinute !== undefined
          ? String(fx.liveMinute)
          : '1'
    );
    setLivePeriod(fx.livePeriod || '1st Half');
    setConflictWarning('');
    setFeedback(null);
    if (typeof window !== 'undefined' && window.innerWidth < 1024) {
      formRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  };

  const submitFixture = async (e: FormEvent, ignoreConflictWarning = false) => {
    e.preventDefault();
    if (homeTeamId === awayTeamId && homeTeamId !== '') {
      setFeedback({ type: 'err', text: 'A team cannot be scheduled against itself.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    setConflictWarning('');
    try {
      const halfDur = Math.max(5, Math.min(60, Math.round(Number(halfDurationMinutes) || 45)));
      const payload = {
        seasonId: selectedSeasonId,
        matchweek: stageUsesMatchdayNumber(stage) ? Math.max(1, Number(matchweek) || 1) : 0,
        stage,
        groupName: stage === 'group_stage' ? groupName.trim() : '',
        halfDurationMinutes: halfDur,
        homeTeamId: Number(homeTeamId),
        awayTeamId: Number(awayTeamId),
        venueId: venueId ? Number(venueId) : null,
        matchDate,
        kickoffTime,
        status,
        liveMinute: status === 'live' && liveMinute !== '' ? Number(liveMinute) : null,
        livePeriod: status === 'live' ? livePeriod : '',
        ignoreConflictWarning,
      };

      const res = editingId
        ? await authFetch(`/api/admin/fixtures/${editingId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await authFetch('/api/admin/fixtures', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      const body = await res.json();
      if (res.status === 409 && !editingId) {
        setConflictWarning(body.error);
        return;
      }
      if (!res.ok) throw new Error(body.error || 'Failed to save fixture.');

      setFeedback({
        type: 'ok',
        text: editingId
          ? 'Fixture updated and synchronized publicly.'
          : 'Fixture created and published to the public schedule.',
      });
      resetForm();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const quickStatusUpdate = async (fx: FixtureItem, nextStatus: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      if (nextStatus === 'live') {
        const res = await authFetch(`/api/admin/matches/${fx.id}/live-action`, {
          method: 'POST',
          body: JSON.stringify({ actionType: 'kickoff' }),
        });
        const body = await res.json();
        if (!res.ok) throw new Error(body.error || 'Failed to start live match.');
        setInlineLiveId(fx.id);
        setLiveTeamId(String(fx.homeTeamId));
        setFeedback({
          type: 'ok',
          text: `${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName} is now LIVE — automatic minute clock running from 1'.`,
        });
        onRefresh();
        return;
      }

      const payload: Record<string, unknown> = { status: nextStatus };
      const res = await authFetch(`/api/admin/fixtures/${fx.id}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Status update failed.');
      setFeedback({ type: 'ok', text: `Match marked as ${statusLabel(nextStatus)}.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleInlineLive = (fx: FixtureItem) => {
    if (inlineLiveId === fx.id) {
      setInlineLiveId(null);
      return;
    }
    setInlineLiveId(fx.id);
    setLiveTeamId(String(fx.homeTeamId));
    setLiveEventType('');
    setLivePlayerFilter('');
    setLivePlayerId('');
    setLivePlayerName('');
    setLiveAssistName('');
    setLiveDismissalReason('violent_conduct');
    setLiveCustomMin('');
    setLiveAdded1st(String(fx.addedTimeFirstHalf ?? 0));
    setLiveAdded2nd(String(fx.addedTimeSecondHalf ?? 0));
    setLiveNote('');
  };

  const submitFixtureLiveAction = async (
    fx: FixtureItem,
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
    extra?: Record<string, unknown>
  ) => {
    setBusy(true);
    setFeedback(null);
    setConfirmEndFixtureId(null);
    const halfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
    try {
      const res = await authFetch(`/api/admin/matches/${fx.id}/live-action`, {
        method: 'POST',
        body: JSON.stringify({ actionType, ...(extra || {}) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Live update failed.');

      if (body.fixture) {
        onFixturePatched?.(body.fixture);
      }

      if (actionType === 'quick_event') {
        setLiveEventType('');
        setLivePlayerFilter('');
        setLivePlayerId('');
        setLivePlayerName('');
        setLiveAssistName('');
        setLiveDismissalReason('violent_conduct');
        setLiveCustomMin('');
        setLiveNote('');
      } else if (actionType === 'edit_event') {
        setEditingAssistEvId(null);
        setEditingEvPlayerId('');
        setEditingEvPlayerName('');
        setEditingAssistVal('');
      }
      if (actionType === 'end_match') {
        setInlineLiveId(null);
      }
      setFeedback({
        type: 'ok',
        text:
          actionType === 'end_match'
            ? (() => {
                const fxSeason = seasons.find((s) => s.id === fx.seasonId);
                const isFriendly = fx.stage === 'friendly' || fxSeason?.competitionType === 'friendly';
                const isKo = !isFriendly && (isKnockoutStage(fx.stage) || fxSeason?.competitionType === 'knockout');
                const isGroup =
                  !isFriendly &&
                  !isKo &&
                  (fx.stage === 'group_stage' || fxSeason?.competitionType === 'cup_groups_knockout');
                const suffix = isFriendly
                  ? 'Friendly result recorded.'
                  : isKo
                    ? 'Knockout tie result confirmed.'
                    : isGroup
                      ? 'Result confirmed and group standings updated.'
                      : 'Result confirmed and standings updated.';
                return `Full-time whistle for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName}! ${suffix}`;
              })()
            : actionType === 'halftime'
              ? `1st half ended for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName} (Half Time).`
              : actionType === 'second_half'
                ? `2nd half started for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName} (${halfDur + 1}').`
                : actionType === 'set_added_time'
                  ? extra?.targetHalf === 2
                    ? `2nd half stoppage time updated (+${body.addedTimeSecondHalf ?? 0}' after ${halfDur * 2}').`
                    : `1st half stoppage time updated (+${body.addedTimeFirstHalf ?? 0}' after ${halfDur}').`
                  : actionType === 'remove_event'
                    ? `Event removed/disallowed. Score automatically recounted to ${body.nextHomeGoals}-${body.nextAwayGoals}.`
                    : actionType === 'edit_event'
                      ? 'Match event updated and commentary synchronized!'
                      : actionType === 'quick_event'
                        ? body.escalatedSecondYellow
                          ? `2nd Yellow Card escalated to Red Card dismissal (${body.nextHomeGoals}-${body.nextAwayGoals}, ${body.nextMinute}')!`
                          : `Live update published (${body.nextHomeGoals}-${body.nextAwayGoals}, ${body.nextMinute}')!`
                        : `Match live status updated (${body.nextPeriod}, ${body.nextMinute}').`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Live update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteFixture = async (fx: FixtureItem) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/fixtures/${fx.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete fixture.');
      setConfirmDeleteId(null);
      if (editingId === fx.id) resetForm();
      setFeedback({
        type: 'ok',
        text: `Deleted fixture ${fx.homeTeam?.shortName ?? ''} vs ${fx.awayTeam?.shortName ?? ''}.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAutoGenerate = async () => {
    if (!selectedSeasonId) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/fixtures/generate', {
        method: 'POST',
        body: JSON.stringify({ seasonId: selectedSeasonId, startDate: genStartDate }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Fixture generation failed.');
      const generatedCount = Number(body.generatedCount) || 0;
      setFeedback({
        type: 'ok',
        text: `Published ${generatedCount} ${generatedCount === 1 ? 'fixture' : 'fixtures'} automatically (${seasonDefaultHalf}m halves).`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Generator failed.' });
    } finally {
      setBusy(false);
    }
  };

  const isGroupGenMode =
    seasonGroups.length > 0 &&
    (selectedSeason?.competitionType === 'cup_groups_knockout' ||
      selectedSeason?.competitionFormat === 'group_knockout');

  return (
    <div className="space-y-5 lg:space-y-4 lg:h-full lg:flex lg:flex-col lg:min-h-0">
      <div className="flex flex-wrap items-center justify-between gap-3 shrink-0">
        <select
          aria-label="Admin Season Selector"
          value={selectedSeasonId ?? ''}
          onChange={(e) => onSelectSeason(Number(e.target.value))}
          className="min-h-[42px] bg-[#0E2242] border border-[#1E3A6B] text-white text-sm font-semibold rounded-xl px-4"
        >
          {seasons.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} ({s.status})
            </option>
          ))}
        </select>

        <div className="flex flex-wrap items-center gap-2 bg-[#0E2242] border border-[#1B335C] rounded-xl p-2">
          <input
            type="date"
            value={genStartDate}
            onChange={(e) => setGenStartDate(e.target.value)}
            className="min-h-[38px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
          />
          <button
            type="button"
            onClick={handleAutoGenerate}
            disabled={busy}
            className="min-h-[38px] px-3.5 rounded-lg bg-[#F5C518] hover:bg-[#eab308] text-[#071428] text-xs font-bold flex items-center gap-1.5"
          >
            <Wand2 className="w-3.5 h-3.5" />
            {isGroupGenMode ? 'Auto-Generate Group Fixtures' : 'Auto-Generate Round-Robin'}
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`shrink-0 p-3.5 rounded-xl border text-sm font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-600 text-emerald-200'
              : 'bg-red-950/60 border-red-600 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start lg:flex-1 lg:min-h-0 lg:items-stretch">
        <form
          ref={formRef}
          onSubmit={(e) => submitFixture(e, false)}
          className="lg:col-span-5 lg:max-h-full lg:overflow-y-auto lg:overscroll-contain lg:self-start bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F5C518]">
              {editingId ? `Edit Fixture #${editingId}` : 'Schedule New Fixture'}
            </h2>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-xs text-slate-300 underline">
                Cancel
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Competition / League Edition *
            </label>
            <select
              value={selectedSeasonId ?? ''}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                onSelectSeason(nextId);
                const comp = seasons.find((s) => s.id === nextId);
                if (comp && !editingId) {
                  const nextGroups = comp.groups || [];
                  const nextStage =
                    comp.competitionType === 'friendly'
                      ? 'friendly'
                      : comp.competitionType === 'cup_groups_knockout' && nextGroups.length > 0
                        ? 'group_stage'
                        : comp.competitionType === 'knockout'
                          ? 'quarter_final'
                          : 'matchday';
                  setStage(nextStage);
                  setGroupName(nextStage === 'group_stage' && nextGroups[0] ? nextGroups[0].name : '');
                  setHalfDurationMinutes(String(comp.defaultHalfMinutes || 45));
                }
              }}
              aria-label="Competition type for fixture"
              className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm font-semibold text-[#F5C518]"
            >
              {seasons.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} ({s.competitionType === 'cup_groups_knockout'
                    ? 'Champions / Cup'
                    : s.competitionType === 'knockout'
                      ? 'Knockout'
                      : s.competitionType === 'friendly'
                        ? 'Friendly'
                        : 'League'}) · {s.status.toUpperCase()}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Home Team *</label>
              <select
                required
                value={homeTeamId}
                onChange={(e) => setHomeTeamId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="">Select Home</option>
                {activeTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Away Team *</label>
              <select
                required
                value={awayTeamId}
                onChange={(e) => setAwayTeamId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="">Select Away</option>
                {activeTeams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Match Stage *</label>
              <select
                value={stage}
                onChange={(e) => {
                  const nextStage = e.target.value;
                  setStage(nextStage);
                  if (!stageUsesMatchdayNumber(nextStage)) {
                    setMatchweek('');
                  } else if (!matchweek || Number(matchweek) <= 0) {
                    setMatchweek('1');
                  }
                  if (nextStage === 'group_stage' && !groupName && seasonGroups[0]) {
                    setGroupName(seasonGroups[0].name);
                  }
                }}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-white"
              >
                {FIXTURE_STAGES.map((st) => (
                  <option key={st.value} value={st.value}>
                    {st.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Matchday No.
              </label>
              <input
                type="number"
                min={1}
                disabled={!stageUsesMatchdayNumber(stage)}
                required={stageUsesMatchdayNumber(stage)}
                value={stageUsesMatchdayNumber(stage) ? matchweek : ''}
                onChange={(e) => setMatchweek(e.target.value)}
                placeholder={stageUsesMatchdayNumber(stage) ? 'e.g. 6' : '—'}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white disabled:opacity-40 disabled:cursor-not-allowed"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Half Length (mins) *</label>
              <input
                type="number"
                min={5}
                max={60}
                required
                value={halfDurationMinutes}
                onChange={(e) => setHalfDurationMinutes(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-[#F5C518] font-mono-tabular font-bold"
              />
              <span className="block text-[10px] text-slate-400 mt-0.5">
                2H starts {(Number(halfDurationMinutes) || 45) + 1}&apos; · End {(Number(halfDurationMinutes) || 45) * 2}&apos;
              </span>
            </div>
          </div>

          {stage === 'group_stage' && (
            <div>
              <label className="block text-xs text-slate-300 mb-1">Competition Group</label>
              {seasonGroups.length > 0 ? (
                <select
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                >
                  <option value="">Select Group...</option>
                  {seasonGroups.map((g) => (
                    <option key={g.name} value={g.name}>
                      {g.name} (Top {g.qualifiersCount} advance)
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Group A"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              )}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Date *</label>
              <input
                type="date"
                required
                value={matchDate}
                onChange={(e) => setMatchDate(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Kickoff *</label>
              <input
                type="time"
                required
                value={kickoffTime}
                onChange={(e) => setKickoffTime(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Venue</label>
              <select
                value={venueId}
                onChange={(e) => setVenueId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="">Select Stadium</option>
                {venues.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {editingId && (
            <div>
              <label className="block text-xs text-slate-300 mb-1">Match Status</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="scheduled">Scheduled</option>
                <option value="live">Live</option>
                <option value="postponed">Postponed</option>
                <option value="cancelled">Cancelled</option>
                <option value="full_time">Full Time</option>
              </select>
            </div>
          )}

          {editingId && status === 'live' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Live Minute</label>
                <input
                  type="number"
                  min={1}
                  max={130}
                  value={liveMinute}
                  onChange={(e) => setLiveMinute(e.target.value)}
                  placeholder="1"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Period</label>
                <select
                  value={livePeriod}
                  onChange={(e) => setLivePeriod(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                >
                  <option value="1st Half">1st Half</option>
                  <option value="Half Time">Half Time</option>
                  <option value="2nd Half">2nd Half</option>
                  <option value="Added Time">Added Time</option>
                </select>
              </div>
            </div>
          )}

          {conflictWarning && (
            <div className="p-3 rounded-xl bg-amber-950/70 border border-amber-500 text-amber-100 text-xs space-y-2">
              <p className="font-semibold">{conflictWarning}</p>
              <button
                type="button"
                onClick={(e) => submitFixture(e as unknown as FormEvent, true)}
                className="px-3 py-1.5 rounded-lg bg-[#F5C518] text-[#071428] font-bold"
              >
                Schedule Anyway
              </button>
            </div>
          )}

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            {editingId ? <RefreshCw className="w-4 h-4" /> : <CalendarPlus className="w-4 h-4" />}
            {editingId ? 'Save Fixture Update' : 'Create & Publish Fixture'}
          </button>
        </form>

        <div className="lg:col-span-7 lg:h-full lg:overflow-y-auto lg:overscroll-contain lg:pr-2 space-y-3 pb-4">
          {sortAdminFixtures(fixtures).map((fx) => {
            const halfMins = fx.halfDurationMinutes || 45;
            const homeName = fx.homeTeam?.name ?? fx.homePlaceholder ?? 'TBD';
            const awayName = fx.awayTeam?.name ?? fx.awayPlaceholder ?? 'TBD';

            return (
              <div
                key={fx.id}
                className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 space-y-3.5"
              >
                {/* Header Row: Stage + Date/Venue on Left, Halves + Status on Right */}
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-display text-base sm:text-lg font-bold text-[#F5C518] leading-snug tracking-wide">
                        {formatStageLabel(fx.stage, fx.matchweek)}
                        {fx.groupName ? ` · ${fx.groupName}` : ''}
                      </h3>
                      {fx.bracketKey ? (
                        <span className="text-[10px] font-mono-tabular px-1.5 py-0.5 rounded bg-[#071428] text-sky-300 border border-[#1E3A6B]">
                          {fx.bracketKey}
                        </span>
                      ) : null}
                    </div>
                    <p className="text-xs text-slate-300/90 flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span>
                        {formatDateShort(fx.matchDate)} · {fx.kickoffTime}
                      </span>
                      {fx.venueName ? (
                        <>
                          <span>·</span>
                          <span>{fx.venueName}</span>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex flex-col items-end gap-1.5 shrink-0">
                    <span className="px-2.5 py-0.5 rounded-full bg-[#10294E] border border-[#1E3F72] text-[11px] font-bold text-[#6EB5FF] whitespace-nowrap">
                      {halfMins}m halves
                    </span>
                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[11px] font-semibold inline-flex items-center gap-1.5 whitespace-nowrap font-mono-tabular ${
                        fx.status === 'live'
                          ? 'bg-[#16A34A] text-white'
                          : fx.status === 'full_time'
                            ? 'bg-emerald-950/75 border border-emerald-700/60 text-emerald-200'
                            : fx.status === 'postponed'
                              ? 'bg-amber-950/75 border border-amber-700/60 text-amber-200'
                              : fx.status === 'cancelled'
                                ? 'bg-red-950/75 border border-red-800/60 text-red-200'
                                : 'bg-[#0F2744] border border-[#1E446E] text-[#93C5FD]'
                      }`}
                    >
                      <span
                        className={`w-1.5 h-1.5 rounded-full ${
                          fx.status === 'live'
                            ? 'bg-white animate-pulse'
                            : fx.status === 'full_time'
                              ? 'bg-emerald-400'
                              : fx.status === 'postponed'
                                ? 'bg-amber-400'
                                : fx.status === 'cancelled'
                                  ? 'bg-red-400'
                                  : 'bg-[#38BDF8]'
                        }`}
                      />
                      {fx.status === 'live' ? `LIVE ${formatLiveClockBadge(fx)}` : statusLabel(fx.status)}
                    </span>
                  </div>
                </div>

                {/* Inset Matchup Box */}
                <div className="rounded-xl bg-[#071428] border border-[#183058] px-3.5 sm:px-4 py-3 grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2.5 sm:gap-4">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div className="shrink-0">
                      <TeamBadge
                        name={homeName}
                        shortName={fx.homeTeam?.shortName ?? 'TBD'}
                        badgeUrl={fx.homeTeam?.badgeUrl}
                        primaryColor={fx.homeTeam?.primaryColor}
                        secondaryColor={fx.homeTeam?.secondaryColor}
                        redCardsCount={fx.redCardsHome}
                        size={34}
                      />
                    </div>
                    <span className="font-display text-sm sm:text-base font-bold text-white uppercase tracking-wide truncate">
                      {homeName}
                    </span>
                  </div>

                  <div className="flex justify-center shrink-0">
                    <span className="font-mono-tabular text-xs sm:text-sm px-3 py-1 rounded-full bg-[#1F1A0B] border border-[#F5C518]/65 text-[#F5C518] font-extrabold uppercase tracking-wider shadow-[0_0_12px_rgba(245,197,24,0.2)] whitespace-nowrap">
                      {fx.status === 'full_time' || fx.status === 'live'
                        ? `${fx.homeScore ?? 0} - ${fx.awayScore ?? 0}`
                        : 'VS'}
                    </span>
                  </div>

                  <div className="flex items-center justify-end gap-2.5 min-w-0 text-right">
                    <span className="font-display text-sm sm:text-base font-bold text-white uppercase tracking-wide truncate">
                      {awayName}
                    </span>
                    <div className="shrink-0">
                      <TeamBadge
                        name={awayName}
                        shortName={fx.awayTeam?.shortName ?? 'TBD'}
                        badgeUrl={fx.awayTeam?.badgeUrl}
                        primaryColor={fx.awayTeam?.primaryColor}
                        secondaryColor={fx.awayTeam?.secondaryColor}
                        redCardsCount={fx.redCardsAway}
                        size={34}
                      />
                    </div>
                  </div>
                </div>

                {/* Action Buttons Row */}
                <div className="border-t border-[#1A335C] pt-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => startEdit(fx)}
                    className="min-h-[34px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                  >
                    Edit
                  </button>
                  {fx.status === 'live' && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleInlineLive(fx)}
                        className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        {inlineLiveId === fx.id ? 'Hide Live' : 'Live Update'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLiveMatch(fx.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-semibold"
                      >
                        Full Live Center
                      </button>
                    </>
                  )}
                  {fx.status === 'scheduled' && (
                    <>
                      <button
                        type="button"
                        onClick={() => quickStatusUpdate(fx, 'live')}
                        className="min-h-[34px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold"
                      >
                        Go Live
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLiveMatch(fx.id)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-semibold"
                      >
                        Lineups / Live
                      </button>
                      <button
                        type="button"
                        onClick={() => quickStatusUpdate(fx, 'postponed')}
                        className="min-h-[34px] px-3 rounded-lg bg-amber-900/75 hover:bg-amber-800/80 text-amber-100 text-xs font-semibold"
                      >
                        Postpone
                      </button>
                      <button
                        type="button"
                        onClick={() => quickStatusUpdate(fx, 'cancelled')}
                        className="min-h-[34px] px-3 rounded-lg bg-red-950/80 hover:bg-red-900 text-red-200 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setConfirmDeleteId(confirmDeleteId === fx.id ? null : fx.id)
                    }
                    title="Delete fixture"
                    className="min-h-[34px] px-2.5 rounded-lg bg-red-950/80 border border-red-800/80 text-red-200 hover:bg-red-900 ml-auto"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>

              {/* Inline Live Match Update Panel inside Fixtures */}
              {inlineLiveId === fx.id && fx.status === 'live' && (() => {
                const halfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
                const fullDur = halfDur * 2;
                const shStartMin = halfDur + 1;

                const selectedTeamIdNum = Number(liveTeamId || fx.homeTeamId);
                const roster = playersByTeam.get(selectedTeamIdNum) ?? [];
                let parsedLineups: Partial<MatchLineups> | null = null;
                try {
                  if (fx.resultDetail?.lineupsJson) {
                    parsedLineups = JSON.parse(fx.resultDetail.lineupsJson) as Partial<MatchLineups>;
                  }
                } catch {
                  parsedLineups = null;
                }
                const playerStates = getFixturePlayerStates({
                  lineups: parsedLineups,
                  events: fx.events || [],
                  squadPlayers: roster,
                  teamId: selectedTeamIdNum,
                  isHome: selectedTeamIdNum === fx.homeTeamId,
                });
                const term = livePlayerFilter.trim().toLowerCase();
                const filterFn = (p: { fullName: string; jerseyName: string; shirtNumber: number | null; position: string }) => {
                  if (!term) return true;
                  return (
                    p.fullName.toLowerCase().includes(term) ||
                    p.jerseyName.toLowerCase().includes(term) ||
                    String(p.shirtNumber ?? '').includes(term) ||
                    p.position.toLowerCase().includes(term)
                  );
                };
                const sortFn = <T extends { position: string; shirtNumber: number | null; fullName?: string; name?: string }>(arr: T[]) =>
                  [...arr].sort(comparePlayersByPosition);

                const onPitchOpts = sortFn(playerStates.onPitch.filter(filterFn));
                const benchOpts = sortFn(playerStates.bench.filter(filterFn));
                const sentOffOpts = sortFn(playerStates.sentOff.filter(filterFn));
                const bookedYellowOpts = sortFn(playerStates.bookedOnYellow.filter(filterFn));

                const isNoEvent = !liveEventType;
                const isCommentary = liveEventType === 'commentary';
                const isSecondYellow = liveEventType === 'second_yellow';
                const isTeamEv = TEAM_MATCH_EVENT_TYPES.includes(liveEventType as never);
                const isRedEv = liveEventType === 'red_card' || isSecondYellow;
                const isOnPitchRestricted = ON_PITCH_RESTRICTED_EVENT_TYPES.includes(liveEventType as never);

                const hasPrimaryInput = Boolean(livePlayerId) || Boolean(livePlayerName.trim());
                const primarySentOff =
                  !isNoEvent &&
                  !isCommentary &&
                  !isTeamEv &&
                  hasPrimaryInput &&
                  playerStates.isSentOff(livePlayerId ? Number(livePlayerId) : null, livePlayerName);
                const primaryBenchBlocked =
                  isOnPitchRestricted &&
                  playerStates.hasConfirmedLineup &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  !playerStates.isOnPitch(livePlayerId ? Number(livePlayerId) : null, livePlayerName);
                const primarySubOnBlocked =
                  liveEventType === 'substitution' &&
                  playerStates.hasConfirmedLineup &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  playerStates.isOnPitch(livePlayerId ? Number(livePlayerId) : null, livePlayerName);
                const secondYellowNotBooked =
                  isSecondYellow &&
                  ((hasPrimaryInput &&
                    !primarySentOff &&
                    !playerStates.hasActiveYellow(livePlayerId ? Number(livePlayerId) : null, livePlayerName)) ||
                    (!hasPrimaryInput && playerStates.bookedOnYellow.length === 0));
                const duplicateYellowNotice =
                  liveEventType === 'yellow_card' &&
                  hasPrimaryInput &&
                  !primarySentOff &&
                  playerStates.hasActiveYellow(livePlayerId ? Number(livePlayerId) : null, livePlayerName);

                const matchedAssistObj = liveAssistName.trim()
                  ? roster.find(
                      (p) =>
                        p.fullName === liveAssistName ||
                        resolveShortJerseyName(p.fullName, p.jerseyName) === liveAssistName
                    ) || null
                  : null;
                const hasAssistInput =
                  (liveEventType === 'goal' || liveEventType === 'substitution') && Boolean(liveAssistName.trim());
                const assistSentOff =
                  hasAssistInput &&
                  playerStates.isSentOff(matchedAssistObj?.id ?? null, liveAssistName);
                const assistBenchBlocked =
                  hasAssistInput &&
                  playerStates.hasConfirmedLineup &&
                  !assistSentOff &&
                  !playerStates.isOnPitch(matchedAssistObj?.id ?? null, liveAssistName);

                const validationWarning = primarySentOff
                  ? 'Warning: Sent-off players cannot contribute to match events (you can only mention them in a Commentary Note).'
                  : primarySubOnBlocked
                    ? 'Warning: Only bench substitutes can be selected as Player On.'
                    : primaryBenchBlocked
                      ? 'Warning: This player is on the Substitutes Bench. Only On-Pitch (XI) players can record this event.'
                      : secondYellowNotBooked
                        ? 'Warning: Only players who already have a Yellow Card in this match can receive a Second Yellow Card.'
                        : assistSentOff
                          ? 'Warning: A sent-off player cannot be selected as an assist provider or substitute.'
                          : assistBenchBlocked
                            ? 'Warning: Assist / Sub-Off player is currently on the bench, not on the pitch.'
                            : '';

                const isGoalScorerOptional =
                  liveEventType === 'goal' ||
                  liveEventType === 'penalty_goal' ||
                  liveEventType === 'own_goal';
                const missingPlayer =
                  !isNoEvent &&
                  !isCommentary &&
                  !isTeamEv &&
                  liveEventType !== 'save' &&
                  !isGoalScorerOptional &&
                  !hasPrimaryInput;
                const missingCommentary = isCommentary && !liveNote.trim();
                const canPush = !busy && !isNoEvent && !missingPlayer && !missingCommentary && !validationWarning;

                const isSecondHalf =
                  fx.livePeriod === '2nd Half' ||
                  fx.livePeriod === 'Added Time' ||
                  (fx.livePeriod !== '1st Half' && fx.livePeriod !== 'Half Time' && getDisplayLiveMinute(fx) > halfDur);

                const targetMin = liveCustomMin ? Number(liveCustomMin) : getDisplayLiveMinute(fx);
                const previewDispMin = formatMatchMinuteDisplay(
                  targetMin,
                  fx.livePeriod,
                  Number(liveAdded1st) || 0,
                  Number(liveAdded2nd) || 0,
                  halfDur
                );
                const selectedShort =
                  selectedTeamIdNum === fx.homeTeamId ? fx.homeTeam?.shortName : fx.awayTeam?.shortName;

                const autoSelectActiveGkForTeam = (nextTeamId: number) => {
                  const tRoster = playersByTeam.get(nextTeamId) ?? [];
                  const st = getFixturePlayerStates({
                    lineups: parsedLineups,
                    events: fx.events || [],
                    squadPlayers: tRoster,
                    teamId: nextTeamId,
                    isHome: nextTeamId === fx.homeTeamId,
                  });
                  if (st.activeGk) {
                    setLivePlayerId(st.activeGk.playerId ? String(st.activeGk.playerId) : '');
                    setLivePlayerName(resolveShortJerseyName(st.activeGk.fullName, st.activeGk.jerseyName));
                  } else {
                    setLivePlayerId('');
                    setLivePlayerName('');
                  }
                };

                const isKnockout = isKnockoutStage(fx.stage);
                const canPauseOrResume =
                  fx.livePeriod !== 'Half Time' &&
                  fx.livePeriod !== 'ET Half Time' &&
                  fx.livePeriod !== 'Penalties';
                const canEnd1H = fx.livePeriod === '1st Half';
                const canStart2H = fx.livePeriod === 'Half Time';
                const canEnd2H = [
                  '2nd Half',
                  'Added Time',
                  'ET 1st Half',
                  'ET Half Time',
                  'ET 2nd Half',
                  'Penalties',
                ].includes(fx.livePeriod || '');
                const canStartEt1 =
                  isKnockout && (fx.livePeriod === '2nd Half' || fx.livePeriod === 'Added Time');
                const canEtHt = fx.livePeriod === 'ET 1st Half';
                const canStartEt2 = fx.livePeriod === 'ET Half Time';
                const canStartPens =
                  isKnockout &&
                  ['2nd Half', 'Added Time', 'ET 2nd Half'].includes(fx.livePeriod || '');

                const recordedEventsNewest = [...(fx.events || [])].reverse();

                return (
                  <div className="bg-[#091833] border border-emerald-700/70 rounded-xl p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                        <span className="text-xs font-bold text-white">
                          Live Control · {formatLiveClockBadge(fx)} ({fx.livePeriod || 'In Play'}) · {halfDur}m halves
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {fx.liveClockRunning ? (
                          <button
                            type="button"
                            disabled={busy || !canPauseOrResume}
                            onClick={() => void submitFixtureLiveAction(fx, 'pause')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-amber-900/70 text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Pause className="w-3 h-3" /> Pause
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy || !canPauseOrResume}
                            onClick={() => void submitFixtureLiveAction(fx, 'resume')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1 disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Play className="w-3 h-3" /> Resume
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busy || !canEnd1H}
                          onClick={() => void submitFixtureLiveAction(fx, 'halftime')}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            canEnd1H
                              ? 'bg-amber-500 hover:bg-amber-400 text-[#071428]'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          End 1st Half (HT)
                        </button>
                        <button
                          type="button"
                          disabled={busy || !canStart2H}
                          onClick={() => void submitFixtureLiveAction(fx, 'second_half')}
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            canStart2H
                              ? 'bg-[#1D6FF2] hover:bg-[#155AD0] text-white'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          Start 2nd Half ({shStartMin}&apos;)
                        </button>
                        <button
                          type="button"
                          disabled={busy || !canEnd2H}
                          onClick={() =>
                            setConfirmEndFixtureId(confirmEndFixtureId === fx.id ? null : fx.id)
                          }
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 transition-colors disabled:opacity-40 disabled:cursor-not-allowed ${
                            canEnd2H
                              ? 'bg-emerald-700 hover:bg-emerald-600 text-white'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          <Flag className="w-3 h-3" />
                          End Match (FT)
                        </button>
                        {canStartEt1 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitFixtureLiveAction(fx, 'extra_time_start')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold"
                          >
                            Start ET 1H
                          </button>
                        )}
                        {canEtHt && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitFixtureLiveAction(fx, 'extra_time_ht')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-[#071428] text-[11px] font-bold"
                          >
                            ET HT
                          </button>
                        )}
                        {canStartEt2 && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitFixtureLiveAction(fx, 'extra_time_second_half')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold"
                          >
                            Start ET 2H
                          </button>
                        )}
                        {canStartPens && fx.livePeriod !== 'Penalties' && (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitFixtureLiveAction(fx, 'start_penalties')}
                            className="min-h-[32px] px-2.5 rounded-lg bg-purple-600 hover:bg-purple-500 text-white text-[11px] font-bold"
                          >
                            Penalties
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Active-Half-Only Added Time Quick Control */}
                    <div className="flex flex-wrap items-center gap-2 text-[11px] bg-[#071428]/70 border border-[#18315A] rounded-lg px-3 py-2">
                      <span className="text-slate-300 font-semibold">
                        {isSecondHalf
                          ? `2nd Half Added Time (${fullDur}+):`
                          : `1st Half Added Time (${halfDur}+):`}
                      </span>
                      {!isSecondHalf ? (
                        <label className="inline-flex items-center gap-1 text-slate-300">
                          1H +
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={liveAdded1st}
                            onChange={(e) => setLiveAdded1st(e.target.value)}
                            className="w-12 h-7 px-1 rounded bg-[#0E2242] border border-[#1E3A6B] text-amber-300 font-mono-tabular text-center"
                          />
                        </label>
                      ) : (
                        <label className="inline-flex items-center gap-1 text-slate-300">
                          2H +
                          <input
                            type="number"
                            min={0}
                            max={30}
                            value={liveAdded2nd}
                            onChange={(e) => setLiveAdded2nd(e.target.value)}
                            className="w-12 h-7 px-1 rounded bg-[#0E2242] border border-[#1E3A6B] text-amber-300 font-mono-tabular text-center"
                          />
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          void submitFixtureLiveAction(
                            fx,
                            'set_added_time',
                            isSecondHalf
                              ? {
                                  targetHalf: 2,
                                  addedTimeSecondHalf: Math.max(0, Number(liveAdded2nd) || 0),
                                }
                              : {
                                  targetHalf: 1,
                                  addedTimeFirstHalf: Math.max(0, Number(liveAdded1st) || 0),
                                }
                          )
                        }
                        className="h-7 px-2.5 rounded bg-[#15315E] hover:bg-[#1D407A] text-amber-300 font-bold"
                      >
                        Apply {isSecondHalf ? '2H' : '1H'} +Time
                      </button>
                    </div>

                    {confirmEndFixtureId === fx.id && (
                      <div className="p-2.5 rounded-lg bg-emerald-950/70 border border-emerald-500 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="text-emerald-100">
                          Finish match <strong>{fx.homeTeam?.shortName} {fx.homeScore ?? 0}-{fx.awayScore ?? 0} {fx.awayTeam?.shortName}</strong> and update standings?
                        </span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void submitFixtureLiveAction(fx, 'end_match')}
                            className="min-h-[30px] px-3 rounded-md bg-[#16A34A] hover:bg-[#15803D] text-white font-bold"
                          >
                            Confirm Full Time
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmEndFixtureId(null)}
                            className="min-h-[30px] px-2.5 rounded-md bg-[#071428] text-slate-200"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}

                    {validationWarning && (
                      <div className="p-2.5 rounded-lg bg-red-950/80 border border-red-500 text-xs text-red-200 font-semibold">
                        {validationWarning}
                      </div>
                    )}

                    {duplicateYellowNotice && !validationWarning && (
                      <div className="p-2.5 rounded-lg bg-amber-950/80 border border-amber-500 text-xs text-amber-200 font-semibold">
                        Booking Alert: #{playerStates.bookedOnYellow.find((b) => String(b.playerId) === livePlayerId || b.fullName === livePlayerName)?.shirtNumber ?? '-'} {livePlayerName} already has a Yellow Card! Pushing another Yellow Card will automatically issue a Second Yellow / Red Card dismissal.
                      </div>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                      <select
                        value={liveTeamId || String(fx.homeTeamId)}
                        disabled={isNoEvent}
                        onChange={(e) => {
                          const nextTid = e.target.value;
                          setLiveTeamId(nextTid);
                          setLivePlayerFilter('');
                          setLiveAssistName('');
                          if (liveEventType === 'save') {
                            autoSelectActiveGkForTeam(Number(nextTid));
                          } else {
                            setLivePlayerId('');
                            setLivePlayerName('');
                          }
                        }}
                        className="sm:col-span-2 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                      >
                        <option value={fx.homeTeamId ?? ''}>{fx.homeTeam?.shortName}</option>
                        <option value={fx.awayTeamId ?? ''}>{fx.awayTeam?.shortName}</option>
                      </select>

                      <select
                        value={liveEventType}
                        onChange={(e) => {
                          const nextEv = e.target.value;
                          const nextIsBooking = BOOKING_EVENT_TYPES.includes(nextEv as never);
                          const nextIsSub = nextEv === 'substitution';
                          const currentIsBench =
                            playerStates.hasConfirmedLineup &&
                            (Boolean(livePlayerId) || Boolean(livePlayerName.trim())) &&
                            !playerStates.isOnPitch(livePlayerId ? Number(livePlayerId) : null, livePlayerName);
                          setLiveEventType(nextEv);
                          if (nextEv === 'second_yellow') {
                            setLiveDismissalReason('second_yellow');
                            setLivePlayerId('');
                            setLivePlayerName('');
                          } else if (nextEv === 'red_card') {
                            setLiveDismissalReason('violent_conduct');
                          } else if (nextEv === 'save') {
                            autoSelectActiveGkForTeam(selectedTeamIdNum);
                          } else if (currentIsBench && !nextIsBooking && !nextIsSub) {
                            setLivePlayerId('');
                            setLivePlayerName('');
                          }
                          if (nextEv !== 'goal' && nextEv !== 'substitution') {
                            setLiveAssistName('');
                          }
                        }}
                        className={`sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border text-xs font-semibold ${
                          isNoEvent ? 'border-[#F5C518]/70 text-[#F5C518]' : 'border-[#1E3A6B] text-white'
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
                        value={liveCustomMin}
                        onChange={(e) => setLiveCustomMin(e.target.value)}
                        placeholder={`${getDisplayLiveMinute(fx)}'`}
                        className="sm:col-span-1 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center disabled:opacity-45 disabled:cursor-not-allowed"
                      />

                      {!isCommentary && !isTeamEv && (
                        <>
                          <div className="sm:col-span-2 relative">
                            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2 top-1/2 -translate-y-1/2 pointer-events-none" />
                            <input
                              type="text"
                              disabled={isNoEvent}
                              value={livePlayerFilter}
                              onChange={(e) => setLivePlayerFilter(e.target.value)}
                              placeholder="Search player..."
                              className="w-full min-h-[36px] pl-7 pr-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            />
                          </div>

                          <select
                            disabled={isNoEvent}
                            value={livePlayerId}
                            onChange={(e) => {
                              const pid = e.target.value;
                              const found = roster.find((p) => String(p.id) === pid);
                              setLivePlayerId(pid);
                              if (found) {
                                setLivePlayerName(resolveShortJerseyName(found.fullName, found.jerseyName));
                              } else if (!pid) {
                                setLivePlayerName('');
                              }
                            }}
                            className="sm:col-span-4 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                          >
                            <option value="">
                              {isNoEvent
                                ? 'Select event first...'
                                : isSecondYellow
                                  ? bookedYellowOpts.length > 0
                                    ? 'Select Booked Player (1 Yellow)...'
                                    : 'No players have a Yellow Card yet'
                                  : liveEventType === 'substitution'
                                    ? 'Player On (Bench)...'
                                    : liveEventType === 'save'
                                      ? playerStates.activeGk
                                        ? `Active GK: #${playerStates.activeGk.shirtNumber ?? '-'} ${resolveShortJerseyName(playerStates.activeGk.fullName, playerStates.activeGk.jerseyName)}`
                                        : 'Auto-Select Active GK'
                                      : isGoalScorerOptional
                                        ? 'Scorer Pending (Optional — identify later)'
                                        : `Select ${selectedShort} Player...`}
                            </option>
                            {isSecondYellow ? (
                              bookedYellowOpts.length > 0 && (
                                <optgroup label="Booked Players (Eligible for 2nd Yellow)">
                                  {bookedYellowOpts.map((p) => (
                                    <option key={`by-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · 1 Yellow ({p.status === 'bench' ? 'BENCH' : getPositionShortCode(p.position)})
                                    </option>
                                  ))}
                                </optgroup>
                              )
                            ) : liveEventType === 'substitution' ? (
                              benchOpts.length > 0 ? (
                                <optgroup label="Substitutes Bench (Sub On Only)">
                                  {benchOpts.map((p) => (
                                    <option
                                      key={`subon-${p.playerId ?? p.fullName}`}
                                      value={p.playerId ?? ''}
                                      style={SUB_OPTION_STYLE}
                                    >
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                    </option>
                                  ))}
                                </optgroup>
                              ) : (
                                <option value="" disabled>
                                  No available substitutes on bench
                                </option>
                              )
                            ) : (
                              <>
                                {onPitchOpts.length > 0 && (
                                  <optgroup label="On Pitch (XI)">
                                    {onPitchOpts.map((p) => {
                                      const isActGk =
                                        playerStates.activeGk &&
                                        ((p.playerId && playerStates.activeGk.playerId === p.playerId) ||
                                          p.fullName === playerStates.activeGk.fullName);
                                      const hasYl =
                                        liveEventType === 'yellow_card' &&
                                        playerStates.hasActiveYellow(p.playerId, p.fullName);
                                      return (
                                        <option
                                          key={`on-${p.playerId ?? p.fullName}`}
                                          value={p.playerId ?? ''}
                                          style={{ color: '#ECFDF5', backgroundColor: '#071428' }}
                                        >
                                          #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · {getPositionShortCode(p.position)}
                                          {isActGk ? ' (Active GK)' : ''}
                                          {hasYl ? ' [BOOKED -> 2ND YELLOW = RED]' : ''}
                                        </option>
                                      );
                                    })}
                                  </optgroup>
                                )}
                                {BOOKING_EVENT_TYPES.includes(liveEventType as never) && benchOpts.length > 0 && (
                                  <optgroup label="Substitutes (Bench — Bookings Only)">
                                    {benchOpts.map((p) => {
                                      const hasYl =
                                        liveEventType === 'yellow_card' &&
                                        playerStates.hasActiveYellow(p.playerId, p.fullName);
                                      return (
                                        <option
                                          key={`bench-${p.playerId ?? p.fullName}`}
                                          value={p.playerId ?? ''}
                                          style={SUB_OPTION_STYLE}
                                        >
                                          #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SUB BENCH
                                          {hasYl ? ' [BOOKED -> 2ND YELLOW = RED]' : ''}
                                        </option>
                                      );
                                    })}
                                  </optgroup>
                                )}
                                {sentOffOpts.length > 0 && (
                                  <optgroup label="Sent Off (Locked)">
                                    {sentOffOpts.map((p) => (
                                      <option key={`off-${p.playerId ?? p.fullName}`} value={p.playerId ?? ''}>
                                        #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · SENT OFF
                                      </option>
                                    ))}
                                  </optgroup>
                                )}
                              </>
                            )}
                          </select>

                          <input
                            disabled={isNoEvent || isSecondYellow}
                            value={livePlayerName}
                            onChange={(e) => setLivePlayerName(e.target.value)}
                            placeholder={
                              liveEventType === 'substitution'
                                ? 'Player On (In)'
                                : isGoalScorerOptional
                                  ? 'Scorer name (optional — can edit later)'
                                  : 'Player name'
                            }
                            className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                          />

                          {liveEventType === 'substitution' ? (
                            <>
                              <select
                                disabled={isNoEvent}
                                value={liveAssistName}
                                onChange={(e) => setLiveAssistName(e.target.value)}
                                aria-label="Player Off (On Pitch Only)"
                                className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <option value="">Player Off (On Pitch Only)...</option>
                                {onPitchOpts
                                  .filter((p) => String(p.playerId) !== livePlayerId)
                                  .map((p) => (
                                    <option key={`a-suboff-${p.playerId ?? p.fullName}`} value={p.fullName}>
                                      #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} · {getPositionShortCode(p.position)} (XI)
                                    </option>
                                  ))}
                              </select>
                              <select
                                disabled={isNoEvent}
                                value={liveSubReason}
                                onChange={(e) => setLiveSubReason(e.target.value as 'tactical' | 'injury')}
                                aria-label="Substitution reason"
                                className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-sky-700/80 text-xs text-sky-200 disabled:opacity-45 disabled:cursor-not-allowed"
                              >
                                <option value="tactical">Reason: Tactical Substitution</option>
                                <option value="injury">Reason: Injury-Forced Substitution</option>
                              </select>
                            </>
                          ) : liveEventType === 'goal' ? (
                            <select
                              disabled={isNoEvent}
                              value={liveAssistName}
                              onChange={(e) => setLiveAssistName(e.target.value)}
                              className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <option value="">Assist Player (Optional)...</option>
                              {onPitchOpts
                                .filter((p) => String(p.playerId) !== livePlayerId)
                                .map((p) => (
                                  <option key={`a-on-${p.playerId ?? p.fullName}`} value={p.fullName}>
                                    #{p.shirtNumber ?? '-'} {resolveShortJerseyName(p.fullName, p.jerseyName)} (XI)
                                  </option>
                                ))}
                            </select>
                          ) : isRedEv ? (
                            <select
                              disabled={isNoEvent}
                              value={liveDismissalReason}
                              onChange={(e) => setLiveDismissalReason(e.target.value)}
                              className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-red-800/80 text-xs text-red-200 disabled:opacity-45 disabled:cursor-not-allowed"
                            >
                              <option value="violent_conduct">Violent Conduct</option>
                              <option value="second_yellow">Second Yellow Card</option>
                            </select>
                          ) : (
                            <input
                              disabled={isNoEvent}
                              value={liveAssistName}
                              onChange={(e) => setLiveAssistName(e.target.value)}
                              placeholder="Assist / note"
                              className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed"
                            />
                          )}
                        </>
                      )}

                      {isTeamEv && (
                        <div className="sm:col-span-6 min-h-[36px] px-2.5 rounded-lg bg-[#071428]/70 border border-[#1E3A6B] flex items-center text-xs text-slate-300">
                          Team event ({EVENT_TYPE_LABELS[liveEventType]}) for{' '}
                          <strong className="text-[#F5C518] mx-1">{selectedShort}</strong> ({previewDispMin})
                        </div>
                      )}

                      <input
                        disabled={isNoEvent}
                        value={liveNote}
                        onChange={(e) => setLiveNote(e.target.value)}
                        placeholder={
                          isCommentary
                            ? 'Enter commentary note...'
                            : 'Optional commentary override...'
                        }
                        className={`${
                          isCommentary
                            ? 'sm:col-span-3'
                            : isTeamEv
                              ? 'sm:col-span-9'
                              : liveEventType === 'substitution'
                                ? 'sm:col-span-6'
                                : 'sm:col-span-3'
                        } min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white disabled:opacity-45 disabled:cursor-not-allowed`}
                      />

                      <button
                        type="button"
                        disabled={!canPush}
                        onClick={() => {
                          const matchedAssist = roster.find(
                            (p) =>
                              p.fullName === liveAssistName ||
                              resolveShortJerseyName(p.fullName, p.jerseyName) === liveAssistName
                          );
                          void submitFixtureLiveAction(fx, 'quick_event', {
                            teamId: selectedTeamIdNum,
                            eventType: liveEventType,
                            playerId: isTeamEv ? null : livePlayerId ? Number(livePlayerId) : null,
                            playerName: isTeamEv ? '' : livePlayerName,
                            assistPlayerId: matchedAssist ? matchedAssist.id : null,
                            assistPlayerName: isTeamEv ? '' : liveAssistName,
                            dismissalReason: isRedEv ? liveDismissalReason : undefined,
                            subReason: liveEventType === 'substitution' ? liveSubReason : undefined,
                            minute: targetMin,
                            displayMinute: previewDispMin,
                            commentaryText: liveNote,
                          });
                        }}
                        className="sm:col-span-3 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-700 disabled:text-slate-400 disabled:cursor-not-allowed text-white text-xs font-bold inline-flex items-center justify-center gap-1 transition-colors"
                      >
                        <Send className="w-3.5 h-3.5" />
                        Push Update
                      </button>
                    </div>

                    {/* Recorded Live Events (Disallow / Remove with instant auto-recount) */}
                    {recordedEventsNewest.length > 0 && (
                      <div className="pt-2 border-t border-[#18315A] space-y-1.5">
                        <p className="text-[11px] font-bold text-slate-300 uppercase tracking-wider">
                          Recorded Events ({recordedEventsNewest.length}) — Remove / Disallow if ruled out
                        </p>
                        <div className="max-h-52 overflow-y-auto space-y-1 pr-1">
                          {recordedEventsNewest.map((ev, idx) => {
                            const tShort =
                              ev.teamId === fx.homeTeamId ? fx.homeTeam?.shortName : fx.awayTeam?.shortName;
                            const isGoalEv =
                              ev.eventType === 'goal' ||
                              ev.eventType === 'penalty_goal' ||
                              ev.eventType === 'own_goal';
                            const canEditGoalEvent = Boolean(ev.id) && isGoalEv;
                            const canEditAssist =
                              Boolean(ev.id) &&
                              (ev.eventType === 'goal' || ev.eventType === 'penalty_goal');
                            const evRoster = playersByTeam.get(ev.teamId) ?? [];
                            const isEditingThis = ev.id != null && editingAssistEvId === ev.id;
                            const hasScorerName = Boolean(ev.playerName && ev.playerName.trim());
                            return (
                              <div
                                key={ev.id ?? idx}
                                className="px-2.5 py-1.5 rounded-lg bg-[#071428] border border-[#18315A] text-[11px] space-y-1.5"
                              >
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-slate-200 truncate">
                                    <strong className="text-[#F5C518] font-mono-tabular mr-1.5">
                                      {formatEventMinuteCore({
                                        minute: ev.minute ?? 1,
                                        displayMinute: ev.displayMinute,
                                      })}
                                    </strong>
                                    <span className="text-slate-400 mr-1">[{tShort}]</span>
                                    <strong className={isGoalEv ? 'text-emerald-300' : 'text-white'}>
                                      {EVENT_TYPE_LABELS[ev.eventType] ?? ev.eventType}
                                    </strong>
                                    {hasScorerName ? (
                                      ` — ${ev.playerName}`
                                    ) : isGoalEv ? (
                                      <span className="text-amber-300 ml-1">(Scorer Pending)</span>
                                    ) : null}
                                    {ev.assistPlayerName ? (
                                      <span className="text-sky-300 ml-1">
                                        (Assist: {ev.assistPlayerName})
                                      </span>
                                    ) : null}
                                  </span>
                                  {ev.id && (
                                    <div className="flex items-center gap-1.5 shrink-0">
                                      {canEditGoalEvent && (
                                        <button
                                          type="button"
                                          disabled={busy}
                                          onClick={() => {
                                            if (isEditingThis) {
                                              setEditingAssistEvId(null);
                                              setEditingEvPlayerId('');
                                              setEditingEvPlayerName('');
                                              setEditingAssistVal('');
                                            } else {
                                              setEditingAssistEvId(ev.id ?? null);
                                              setEditingEvPlayerId(ev.playerId ? String(ev.playerId) : '');
                                              setEditingEvPlayerName(ev.playerName || '');
                                              setEditingAssistVal(ev.assistPlayerName || '');
                                            }
                                          }}
                                          className={`px-2 py-0.5 rounded border text-[10px] font-bold ${
                                            !hasScorerName
                                              ? 'bg-amber-600/80 border-amber-400 text-white hover:bg-amber-500'
                                              : 'bg-[#15315E] border-[#2B579A] text-sky-100 hover:bg-[#1D407A]'
                                          }`}
                                        >
                                          {!hasScorerName ? 'Assign Scorer' : 'Edit Scorer / Assist'}
                                        </button>
                                      )}
                                      <button
                                        type="button"
                                        disabled={busy}
                                        onClick={() =>
                                          void submitFixtureLiveAction(fx, 'remove_event', {
                                            eventId: ev.id,
                                            reason: isGoalEv
                                              ? 'Disallowed (Offside / Foul in build-up)'
                                              : 'Removed by official',
                                          })
                                        }
                                        className="px-2 py-0.5 rounded bg-red-950/80 border border-red-700 text-red-200 hover:bg-red-900 text-[10px] font-bold"
                                      >
                                        {isGoalEv ? 'Disallow Goal' : 'Remove'}
                                      </button>
                                    </div>
                                  )}
                                </div>
                                {isEditingThis && (
                                  <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#18315A]">
                                    <select
                                      aria-label="Edit goal scorer"
                                      value={editingEvPlayerId}
                                      onChange={(e) => {
                                        const pid = e.target.value;
                                        const found = evRoster.find((p) => String(p.id) === pid);
                                        setEditingEvPlayerId(pid);
                                        setEditingEvPlayerName(
                                          found ? resolveShortJerseyName(found.fullName, found.jerseyName) : ''
                                        );
                                      }}
                                      className="flex-1 min-w-[160px] h-7 px-2 rounded bg-[#091833] border border-amber-500/60 text-[11px] text-white"
                                    >
                                      <option value="">Scorer Pending (Unidentified)</option>
                                      {evRoster.map((p) => {
                                        const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                        return (
                                          <option key={`isc-${p.id}`} value={p.id}>
                                            #{p.shirtNumber ?? '-'} {shortNm} ({p.fullName})
                                          </option>
                                        );
                                      })}
                                    </select>
                                    {canEditAssist && (
                                      <select
                                        aria-label="Edit goal assist"
                                        value={editingAssistVal}
                                        onChange={(e) => setEditingAssistVal(e.target.value)}
                                        className="flex-1 min-w-[160px] h-7 px-2 rounded bg-[#091833] border border-[#1E3A6B] text-[11px] text-white"
                                      >
                                        <option value="">No Assist (Clear Assist)</option>
                                        {evRoster
                                          .filter(
                                            (p) =>
                                              String(p.id) !== editingEvPlayerId &&
                                              p.fullName.trim().toLowerCase() !==
                                                editingEvPlayerName.trim().toLowerCase()
                                          )
                                          .map((p) => {
                                            const shortNm = resolveShortJerseyName(p.fullName, p.jerseyName);
                                            return (
                                              <option key={`ias-${p.id}`} value={shortNm}>
                                                Assist: #{p.shirtNumber ?? '-'} {shortNm}
                                              </option>
                                            );
                                          })}
                                      </select>
                                    )}
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() => {
                                        const matchedScorer = editingEvPlayerId
                                          ? evRoster.find((p) => String(p.id) === editingEvPlayerId)
                                          : undefined;
                                        const matchedAssist = evRoster.find(
                                          (p) =>
                                            p.fullName === editingAssistVal ||
                                            resolveShortJerseyName(p.fullName, p.jerseyName) === editingAssistVal
                                        );
                                        void submitFixtureLiveAction(fx, 'edit_event', {
                                          eventId: ev.id,
                                          playerId: matchedScorer ? matchedScorer.id : null,
                                          playerName: matchedScorer
                                            ? matchedScorer.fullName
                                            : editingEvPlayerName,
                                          ...(canEditAssist
                                            ? {
                                                assistPlayerId: matchedAssist ? matchedAssist.id : null,
                                                assistPlayerName: editingAssistVal,
                                              }
                                            : {}),
                                        });
                                      }}
                                      className="h-7 px-2.5 rounded bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold"
                                    >
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setEditingAssistEvId(null);
                                        setEditingEvPlayerId('');
                                        setEditingEvPlayerName('');
                                        setEditingAssistVal('');
                                      }}
                                      className="h-7 px-2 rounded bg-[#091833] border border-[#1E3A6B] text-slate-300 text-[10px]"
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
                  </div>
                );
              })()}

              {confirmDeleteId === fx.id && (
                <div className="bg-red-950/60 border border-red-700 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-red-100">
                    Delete fixture <strong>{fx.homeTeam?.shortName} vs {fx.awayTeam?.shortName}</strong>?
                    {fx.status === 'full_time' && ' Season standings will recalculate automatically.'}
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void handleDeleteFixture(fx)}
                      className="min-h-[32px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[32px] px-3 rounded-lg bg-[#091833] text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

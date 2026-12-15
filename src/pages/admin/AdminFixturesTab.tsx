import { useState, type FormEvent } from 'react';
import { CalendarPlus, Flag, Pause, Play, Radio, RefreshCw, Send, Trash2, Wand2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, PlayerItem, Season, TeamDetail, Venue } from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';
import { formatLiveClockBadge, getDisplayLiveMinute, useLiveClockTick } from '../../utils/liveClock.ts';

interface AdminFixturesTabProps {
  fixtures: FixtureItem[];
  playersByTeam: Map<number, PlayerItem[]>;
  teams: TeamDetail[];
  venues: Venue[];
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onOpenLiveMatch: (fixtureId: number) => void;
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
  onRefresh,
}: AdminFixturesTabProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [matchweek, setMatchweek] = useState('6');
  const [homeTeamId, setHomeTeamId] = useState('');
  const [awayTeamId, setAwayTeamId] = useState('');
  const [venueId, setVenueId] = useState('');
  const [matchDate, setMatchDate] = useState('2026-12-22');
  const [kickoffTime, setKickoffTime] = useState('16:00');
  const [status, setStatus] = useState('scheduled');
  const [conflictWarning, setConflictWarning] = useState('');
  const [genStartDate, setGenStartDate] = useState('2027-01-10');

  const [liveMinute, setLiveMinute] = useState('');
  const [livePeriod, setLivePeriod] = useState('1st Half');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [confirmEndFixtureId, setConfirmEndFixtureId] = useState<number | null>(null);

  // Inline live match updater state inside Fixtures
  const [inlineLiveId, setInlineLiveId] = useState<number | null>(null);
  const [liveTeamId, setLiveTeamId] = useState<string>('');
  const [liveEventType, setLiveEventType] = useState<string>('goal');
  const [livePlayerId, setLivePlayerId] = useState<string>('');
  const [livePlayerName, setLivePlayerName] = useState<string>('');
  const [liveAssistName, setLiveAssistName] = useState<string>('');
  const [liveCustomMin, setLiveCustomMin] = useState<string>('');
  const [liveNote, setLiveNote] = useState<string>('');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeTeams = teams.filter((t) => t.isActive);
  useLiveClockTick(fixtures.some((f) => f.status === 'live' && f.liveClockRunning));

  const resetForm = () => {
    setEditingId(null);
    setHomeTeamId('');
    setAwayTeamId('');
    setVenueId('');
    setStatus('scheduled');
    setLiveMinute('');
    setLivePeriod('1st Half');
    setConflictWarning('');
  };

  const startEdit = (fx: FixtureItem) => {
    setEditingId(fx.id);
    setMatchweek(String(fx.matchweek));
    setHomeTeamId(String(fx.homeTeamId));
    setAwayTeamId(String(fx.awayTeamId));
    setVenueId(fx.venueId ? String(fx.venueId) : '');
    setMatchDate(fx.matchDate);
    setKickoffTime(fx.kickoffTime);
    setStatus(fx.status);
    setLiveMinute(fx.liveMinute !== null && fx.liveMinute !== undefined ? String(fx.liveMinute) : '');
    setLivePeriod(fx.livePeriod || '1st Half');
    setConflictWarning('');
    setFeedback(null);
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
      const payload = {
        seasonId: selectedSeasonId,
        matchweek: Number(matchweek),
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
    setLivePlayerId('');
    setLivePlayerName('');
    setLiveAssistName('');
    setLiveCustomMin('');
    setLiveNote('');
  };

  const submitFixtureLiveAction = async (
    fx: FixtureItem,
    actionType: 'kickoff' | 'halftime' | 'second_half' | 'end_match' | 'pause' | 'resume' | 'quick_event',
    extra?: Record<string, unknown>
  ) => {
    setBusy(true);
    setFeedback(null);
    setConfirmEndFixtureId(null);
    try {
      const res = await authFetch(`/api/admin/matches/${fx.id}/live-action`, {
        method: 'POST',
        body: JSON.stringify({ actionType, ...(extra || {}) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Live update failed.');

      if (actionType === 'quick_event') {
        setLivePlayerId('');
        setLivePlayerName('');
        setLiveAssistName('');
        setLiveCustomMin('');
        setLiveNote('');
      }
      if (actionType === 'end_match') {
        setInlineLiveId(null);
      }
      setFeedback({
        type: 'ok',
        text:
          actionType === 'end_match'
            ? `Full-time whistle for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName}! Result confirmed and standings updated.`
            : actionType === 'halftime'
              ? `1st half ended for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName} (Half Time · 45').`
              : actionType === 'second_half'
                ? `2nd half started for ${fx.homeTeam?.shortName} vs ${fx.awayTeam?.shortName} (46').`
                : actionType === 'quick_event'
                  ? `Live update published (${body.nextHomeGoals}-${body.nextAwayGoals}, ${body.nextMinute}')!`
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
      setFeedback({
        type: 'ok',
        text: `Generated ${body.generatedCount} round-robin fixtures automatically.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Generator failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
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
            Auto-Generate Round-Robin
          </button>
        </div>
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={(e) => submitFixture(e, false)}
          className="lg:col-span-5 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4 h-fit"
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

          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Matchweek</label>
              <input
                type="number"
                min={1}
                required
                value={matchweek}
                onChange={(e) => setMatchweek(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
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
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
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
          </div>

          {editingId && status === 'live' && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Live Minute</label>
                <input
                  type="number"
                  min={0}
                  max={130}
                  value={liveMinute}
                  onChange={(e) => setLiveMinute(e.target.value)}
                  placeholder="68"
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

        <div className="lg:col-span-7 space-y-2.5">
          {fixtures.map((fx) => (
            <div
              key={fx.id}
              className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1.5 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span className="text-[#F5C518] font-bold">MW {fx.matchweek}</span>
                    <span>·</span>
                    <span>
                      {formatDateShort(fx.matchDate)} {fx.kickoffTime}
                    </span>
                    <span>·</span>
                    <span>{fx.venueName}</span>
                  </div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <TeamBadge
                      name={fx.homeTeam?.name ?? 'Home'}
                      shortName={fx.homeTeam?.shortName}
                      badgeUrl={fx.homeTeam?.badgeUrl}
                      primaryColor={fx.homeTeam?.primaryColor}
                      secondaryColor={fx.homeTeam?.secondaryColor}
                      size={26}
                    />
                    <span className="font-bold text-white text-sm">{fx.homeTeam?.name}</span>
                    <span className="font-mono-tabular text-xs px-2 py-0.5 rounded bg-[#071428] text-[#F5C518] font-bold">
                      {fx.status === 'full_time' || fx.status === 'live'
                        ? `${fx.homeScore ?? 0} - ${fx.awayScore ?? 0}`
                        : 'vs'}
                    </span>
                    <span className="font-bold text-white text-sm">{fx.awayTeam?.name}</span>
                    <TeamBadge
                      name={fx.awayTeam?.name ?? 'Away'}
                      shortName={fx.awayTeam?.shortName}
                      badgeUrl={fx.awayTeam?.badgeUrl}
                      primaryColor={fx.awayTeam?.primaryColor}
                      secondaryColor={fx.awayTeam?.secondaryColor}
                      size={26}
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span
                    className={`text-xs font-semibold px-2 py-1 rounded font-mono-tabular ${
                      fx.status === 'live'
                        ? 'bg-[#16A34A] text-white'
                        : 'bg-[#091833] text-slate-200'
                    }`}
                  >
                    {fx.status === 'live' ? `LIVE ${formatLiveClockBadge(fx)}` : statusLabel(fx.status)}
                  </span>
                  <button
                    type="button"
                    onClick={() => startEdit(fx)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                  >
                    Edit
                  </button>
                  {fx.status === 'live' && (
                    <>
                      <button
                        type="button"
                        onClick={() => toggleInlineLive(fx)}
                        className="min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center gap-1"
                      >
                        <Radio className="w-3.5 h-3.5" />
                        {inlineLiveId === fx.id ? 'Hide Live' : 'Live Update'}
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLiveMatch(fx.id)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-semibold"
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
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#16A34A] text-white text-xs font-semibold"
                      >
                        Go Live
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenLiveMatch(fx.id)}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#1D6FF2] text-white text-xs font-semibold"
                      >
                        Lineups / Live
                      </button>
                      <button
                        type="button"
                        onClick={() => quickStatusUpdate(fx, 'postponed')}
                        className="min-h-[36px] px-2.5 rounded-lg bg-amber-900/70 text-amber-100 text-xs font-semibold"
                      >
                        Postpone
                      </button>
                      <button
                        type="button"
                        onClick={() => quickStatusUpdate(fx, 'cancelled')}
                        className="min-h-[36px] px-2.5 rounded-lg bg-red-950/70 text-red-200 text-xs font-semibold"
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
                    className="min-h-[36px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Inline Live Match Update Panel inside Fixtures */}
              {inlineLiveId === fx.id && fx.status === 'live' && (
                <div className="bg-[#091833] border border-emerald-700/70 rounded-xl p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Radio className="w-4 h-4 text-emerald-400 animate-pulse" />
                      <span className="text-xs font-bold text-white">
                        Live Control · {formatLiveClockBadge(fx)} ({fx.livePeriod || 'In Play'})
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {fx.liveClockRunning ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submitFixtureLiveAction(fx, 'pause')}
                          className="min-h-[32px] px-2.5 rounded-lg bg-amber-900/70 text-amber-100 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Pause className="w-3 h-3" /> Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void submitFixtureLiveAction(fx, 'resume')}
                          className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Play className="w-3 h-3" /> Resume
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void submitFixtureLiveAction(fx, 'halftime')}
                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold ${
                          fx.livePeriod === '1st Half'
                            ? 'bg-amber-500 text-[#071428]'
                            : 'bg-[#15315E] text-white'
                        }`}
                      >
                        End 1st Half (HT)
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void submitFixtureLiveAction(fx, 'second_half')}
                        className={`min-h-[32px] px-2.5 rounded-lg text-[11px] font-bold ${
                          fx.livePeriod === 'Half Time'
                            ? 'bg-[#1D6FF2] text-white'
                            : 'bg-[#15315E] text-white'
                        }`}
                      >
                        Start 2nd Half (46&apos;)
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setConfirmEndFixtureId(confirmEndFixtureId === fx.id ? null : fx.id)
                        }
                        className="min-h-[32px] px-2.5 rounded-lg bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-bold inline-flex items-center gap-1"
                      >
                        <Flag className="w-3 h-3" />
                        End 2nd Half (FT)
                      </button>
                    </div>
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

                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                    <select
                      value={liveTeamId || String(fx.homeTeamId)}
                      onChange={(e) => {
                        setLiveTeamId(e.target.value);
                        setLivePlayerId('');
                      }}
                      className="sm:col-span-2 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                    >
                      <option value={fx.homeTeamId}>{fx.homeTeam?.shortName}</option>
                      <option value={fx.awayTeamId}>{fx.awayTeam?.shortName}</option>
                    </select>

                    <select
                      value={liveEventType}
                      onChange={(e) => setLiveEventType(e.target.value)}
                      className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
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
                      value={liveCustomMin}
                      onChange={(e) => setLiveCustomMin(e.target.value)}
                      placeholder={`${getDisplayLiveMinute(fx)}'`}
                      className="sm:col-span-1 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-mono-tabular text-center"
                    />

                    {liveEventType !== 'commentary' && (
                      <>
                        <select
                          value={livePlayerId}
                          onChange={(e) => {
                            const pid = e.target.value;
                            const roster = playersByTeam.get(Number(liveTeamId || fx.homeTeamId)) ?? [];
                            const found = roster.find((p) => String(p.id) === pid);
                            setLivePlayerId(pid);
                            if (found) setLivePlayerName(found.fullName);
                          }}
                          className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        >
                          <option value="">
                            {liveEventType === 'substitution' ? 'Player On...' : 'Select Player...'}
                          </option>
                          {(playersByTeam.get(Number(liveTeamId || fx.homeTeamId)) ?? []).map((p) => (
                            <option key={p.id} value={p.id}>
                              #{p.shirtNumber ?? '-'} {p.fullName}
                            </option>
                          ))}
                        </select>

                        <input
                          value={livePlayerName}
                          onChange={(e) => setLivePlayerName(e.target.value)}
                          placeholder={liveEventType === 'substitution' ? 'Player On (In)' : 'Player name'}
                          className="sm:col-span-3 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />

                        <input
                          value={liveAssistName}
                          onChange={(e) => setLiveAssistName(e.target.value)}
                          placeholder={liveEventType === 'substitution' ? 'Player Off (Out)' : 'Assist / note'}
                          className="sm:col-span-5 min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        />
                      </>
                    )}

                    <input
                      value={liveNote}
                      onChange={(e) => setLiveNote(e.target.value)}
                      placeholder="Optional live commentary note..."
                      className={`${
                        liveEventType === 'commentary' ? 'sm:col-span-6' : 'sm:col-span-4'
                      } min-h-[36px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white`}
                    />

                    <button
                      type="button"
                      disabled={busy}
                      onClick={() =>
                        void submitFixtureLiveAction(fx, 'quick_event', {
                          teamId: Number(liveTeamId || fx.homeTeamId),
                          eventType: liveEventType,
                          playerId: livePlayerId ? Number(livePlayerId) : null,
                          playerName: livePlayerName,
                          assistPlayerName: liveAssistName,
                          minute: liveCustomMin ? Number(liveCustomMin) : getDisplayLiveMinute(fx),
                          commentaryText: liveNote,
                        })
                      }
                      className="sm:col-span-3 min-h-[36px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold inline-flex items-center justify-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" />
                      Push Update
                    </button>
                  </div>
                </div>
              )}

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
          ))}
        </div>
      </div>
    </div>
  );
}

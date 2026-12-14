import { useState, type FormEvent } from 'react';
import { CalendarPlus, RefreshCw, Wand2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, Season, TeamDetail, Venue } from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';

interface AdminFixturesTabProps {
  fixtures: FixtureItem[];
  teams: TeamDetail[];
  venues: Venue[];
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onRefresh: () => void;
}

export function AdminFixturesTab({
  fixtures,
  teams,
  venues,
  seasons,
  selectedSeasonId,
  onSelectSeason,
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

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeTeams = teams.filter((t) => t.isActive);

  const resetForm = () => {
    setEditingId(null);
    setHomeTeamId('');
    setAwayTeamId('');
    setVenueId('');
    setStatus('scheduled');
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
      const payload: Record<string, unknown> = { status: nextStatus };
      if (nextStatus === 'live' && fx.homeScore === null) {
        payload.homeScore = 0;
        payload.awayScore = 0;
      }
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
              className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
            >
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
                <span className="text-xs font-semibold px-2 py-1 rounded bg-[#091833] text-slate-200">
                  {statusLabel(fx.status)}
                </span>
                <button
                  type="button"
                  onClick={() => startEdit(fx)}
                  className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                >
                  Edit
                </button>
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
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

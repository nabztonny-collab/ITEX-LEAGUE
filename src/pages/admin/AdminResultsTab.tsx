import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Plus, Save, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { FixtureItem, MatchEventItem, PlayerItem, Season } from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';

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
}

interface AdminResultsTabProps {
  fixtures: AdminFixtureWithDetails[];
  playersByTeam: Map<number, PlayerItem[]>;
  seasons: Season[];
  selectedSeasonId: number | null;
  onSelectSeason: (id: number) => void;
  onRefresh: () => void;
}

export function AdminResultsTab({
  fixtures,
  playersByTeam,
  seasons,
  selectedSeasonId,
  onSelectSeason,
  onRefresh,
}: AdminResultsTabProps) {
  const [selectedFixtureId, setSelectedFixtureId] = useState<number>(fixtures[0]?.id ?? 0);
  const selectedFixture = fixtures.find((f) => f.id === selectedFixtureId) ?? fixtures[0] ?? null;

  const [homeGoals, setHomeGoals] = useState('0');
  const [awayGoals, setAwayGoals] = useState('0');
  const [halfTimeHome, setHalfTimeHome] = useState('');
  const [halfTimeAway, setHalfTimeAway] = useState('');
  const [referee, setReferee] = useState('');
  const [attendance, setAttendance] = useState('');
  const [motmPlayerId, setMotmPlayerId] = useState('');
  const [matchReport, setMatchReport] = useState('');
  const [events, setEvents] = useState<EventDraft[]>([]);

  const [confirmDialog, setConfirmDialog] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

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
      }))
    );
    setConfirmDialog(false);
    setFeedback(null);
  }, [selectedFixture?.id]);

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
        minute: 1,
      },
    ]);
  };

  const updateEventRow = (idx: number, patch: Partial<EventDraft>) => {
    setEvents((prev) => prev.map((row, i) => (i === idx ? { ...row, ...patch } : row)));
  };

  const removeEventRow = (idx: number) => {
    setEvents((prev) => prev.filter((_, i) => i !== idx));
  };

  const submitResult = async (action: 'draft' | 'confirm') => {
    if (!selectedFixture) return;
    setBusy(true);
    setFeedback(null);
    setConfirmDialog(false);
    try {
      const res = await authFetch('/api/admin/results', {
        method: 'POST',
        body: JSON.stringify({
          fixtureId: selectedFixture.id,
          homeGoals: Number(homeGoals),
          awayGoals: Number(awayGoals),
          halfTimeHome: halfTimeHome === '' ? null : Number(halfTimeHome),
          halfTimeAway: halfTimeAway === '' ? null : Number(halfTimeAway),
          attendance: attendance === '' ? null : Number(attendance),
          referee,
          motmPlayerId: motmPlayerId ? Number(motmPlayerId) : null,
          matchReport,
          events: events.map((ev) => ({
            teamId: Number(ev.teamId),
            playerId: ev.playerId ? Number(ev.playerId) : null,
            playerName: ev.playerName,
            assistPlayerName: ev.assistPlayerName,
            eventType: ev.eventType,
            minute: Number(ev.minute),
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
            : 'Match result saved as draft (not yet counted in public standings).',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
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
          {fixtures.map((fx) => (
            <option key={fx.id} value={fx.id}>
              MW {fx.matchweek} · {fx.homeTeam?.name} vs {fx.awayTeam?.name} ({formatDateShort(fx.matchDate)} · {statusLabel(fx.status)})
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
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#18315A] pb-3">
            <div>
              <h2 className="font-display text-2xl font-bold text-white">
                {selectedFixture.homeTeam?.name} vs {selectedFixture.awayTeam?.name}
              </h2>
              <p className="text-xs text-slate-400">
                Matchweek {selectedFixture.matchweek} · {formatDateShort(selectedFixture.matchDate)} · Current Status:{' '}
                <span className="text-[#F5C518] font-semibold">
                  {selectedFixture.resultDetail?.status === 'draft'
                    ? 'Draft Saved'
                    : statusLabel(selectedFixture.status)}
                </span>
              </p>
            </div>
          </div>

          {/* Score Inputs */}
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

          {/* Match Metadata */}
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

          {/* Match Events Builder */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">Match Events (Goals, Cards, Subs)</h3>
              <button
                type="button"
                onClick={addEventRow}
                className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold inline-flex items-center gap-1"
              >
                <Plus className="w-3.5 h-3.5" /> Add Event
              </button>
            </div>

            {events.map((ev, idx) => {
              const teamRoster = playersByTeam.get(Number(ev.teamId)) ?? [];
              return (
                <div
                  key={idx}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 bg-[#091833] border border-[#18315A] rounded-xl p-2.5 items-center"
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
                    <option value="own_goal">Own Goal</option>
                    <option value="yellow_card">Yellow Card</option>
                    <option value="red_card">Red Card</option>
                    <option value="substitution">Substitution</option>
                  </select>

                  <input
                    type="number"
                    min={1}
                    max={120}
                    value={ev.minute}
                    onChange={(e) => updateEventRow(idx, { minute: Number(e.target.value) })}
                    placeholder="Min"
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
                    className="sm:col-span-3 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  >
                    <option value="">Select Roster Player (or type)</option>
                    {teamRoster.map((p) => (
                      <option key={p.id} value={p.id}>
                        #{p.shirtNumber ?? '-'} {p.fullName}
                      </option>
                    ))}
                  </select>

                  <input
                    value={ev.playerName}
                    onChange={(e) => updateEventRow(idx, { playerName: e.target.value })}
                    placeholder="Player name"
                    className="sm:col-span-2 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />

                  <input
                    value={ev.assistPlayerName}
                    onChange={(e) => updateEventRow(idx, { assistPlayerName: e.target.value })}
                    placeholder="Assist"
                    className="sm:col-span-1 min-h-[38px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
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

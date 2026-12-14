import { useState, type FormEvent } from 'react';
import { Archive, Check, MapPin, Plus, Trophy } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { RoleName, Season, TeamDetail, Venue } from '../../types/league.ts';
import { formatDateShort, formatLabel } from '../../utils/format.ts';

interface AdminSeason extends Season {
  registeredTeamIds: number[];
}

interface AdminSeasonsTabProps {
  seasons: AdminSeason[];
  teams: TeamDetail[];
  venues: Venue[];
  roleName: RoleName;
  onRefresh: () => void;
}

export function AdminSeasonsTab({
  seasons,
  teams,
  venues,
  roleName,
  onRefresh,
}: AdminSeasonsTabProps) {
  const isSuperAdmin = roleName === 'SUPER_ADMIN';

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('2027-03-01');
  const [endDate, setEndDate] = useState('2027-07-30');
  const [status, setStatus] = useState<'upcoming' | 'active'>('upcoming');
  const [competitionFormat, setCompetitionFormat] = useState('round_robin_double');
  const [pointsWin, setPointsWin] = useState('3');
  const [pointsDraw, setPointsDraw] = useState('1');
  const [pointsLoss, setPointsLoss] = useState('0');
  const [tieBreakerOrder, setTieBreakerOrder] = useState('goal_diff,goals_for,head_to_head,wins');
  const [description, setDescription] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<number[]>(() =>
    teams.filter((t) => t.isActive).map((t) => t.id)
  );

  // Venue creator
  const [venueName, setVenueName] = useState('');
  const [venueLocation, setVenueLocation] = useState('');
  const [venueCapacity, setVenueCapacity] = useState('6000');

  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const toggleTeam = (id: number) => {
    setSelectedTeamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const handleCreateSeason = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/seasons', {
        method: 'POST',
        body: JSON.stringify({
          name,
          startDate,
          endDate,
          status,
          competitionFormat,
          pointsWin: Number(pointsWin),
          pointsDraw: Number(pointsDraw),
          pointsLoss: Number(pointsLoss),
          tieBreakerOrder,
          description,
          teamIds: selectedTeamIds,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to create season.');
      setFeedback({
        type: 'ok',
        text: `Created season "${name}" without overwriting historical seasons.`,
      });
      setName('');
      setDescription('');
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Creation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const updateSeasonLifecycle = async (
    seasonId: number,
    patch: Record<string, unknown>,
    successMsg: string
  ) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/seasons/${seasonId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to update season.');
      setFeedback({ type: 'ok', text: successMsg });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateVenue = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/venues', {
        method: 'POST',
        body: JSON.stringify({
          name: venueName,
          location: venueLocation,
          capacity: Number(venueCapacity),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to add venue.');
      setFeedback({ type: 'ok', text: `Added stadium venue ${venueName}.` });
      setVenueName('');
      setVenueLocation('');
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Venue error.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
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
        <div className="lg:col-span-5 space-y-5">
          {isSuperAdmin ? (
            <form
              onSubmit={handleCreateSeason}
              className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4"
            >
              <h2 className="font-display text-xl font-bold text-[#F5C518]">
                Create New Season
              </h2>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Season Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Season 2027"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Start Date *</label>
                  <input
                    type="date"
                    required
                    value={startDate}
                    onChange={(e) => setStartDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">End Date *</label>
                  <input
                    type="date"
                    required
                    value={endDate}
                    onChange={(e) => setEndDate(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Competition Format</label>
                  <select
                    value={competitionFormat}
                    onChange={(e) => setCompetitionFormat(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  >
                    <option value="round_robin_double">Double Round-Robin</option>
                    <option value="round_robin_single">Single Round-Robin</option>
                    <option value="group_knockout">Group Stage &amp; Knockout</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Initial Status</label>
                  <select
                    value={status}
                    onChange={(e) => setStatus(e.target.value as 'upcoming' | 'active')}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  >
                    <option value="upcoming">Upcoming</option>
                    <option value="active">Active Now</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Win Pts</label>
                  <input
                    type="number"
                    value={pointsWin}
                    onChange={(e) => setPointsWin(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Draw Pts</label>
                  <input
                    type="number"
                    value={pointsDraw}
                    onChange={(e) => setPointsDraw(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Loss Pts</label>
                  <input
                    type="number"
                    value={pointsLoss}
                    onChange={(e) => setPointsLoss(e.target.value)}
                    className="w-full min-h-[40px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Tie-Breaker Priority</label>
                <select
                  value={tieBreakerOrder}
                  onChange={(e) => setTieBreakerOrder(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                >
                  <option value="goal_diff,goals_for,head_to_head,wins">
                    Goal Difference → Goals For → Head-to-Head → Wins
                  </option>
                  <option value="head_to_head,goal_diff,goals_for,wins">
                    Head-to-Head → Goal Difference → Goals For → Wins
                  </option>
                  <option value="wins,goal_diff,goals_for">
                    Most Wins → Goal Difference → Goals For
                  </option>
                </select>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Participating Teams</label>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2 bg-[#071428] border border-[#1E3A6B] rounded-lg">
                  {teams
                    .filter((t) => t.isActive)
                    .map((t) => (
                      <label key={t.id} className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer py-0.5">
                        <input
                          type="checkbox"
                          checked={selectedTeamIds.includes(t.id)}
                          onChange={() => toggleTeam(t.id)}
                        />
                        <span className="truncate">{t.name}</span>
                      </label>
                    ))}
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Description</label>
                <textarea
                  rows={2}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Season overview..."
                  className="w-full p-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Create Season
              </button>
            </form>
          ) : (
            <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 text-sm text-slate-300">
              Only a Super Admin can create or close tournament seasons. You can register stadiums below.
            </div>
          )}

          {/* Venue Management */}
          <form
            onSubmit={handleCreateVenue}
            className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <MapPin className="w-4 h-4 text-[#F5C518]" />
              <h3 className="font-display text-lg font-bold text-white">Add Stadium Venue</h3>
            </div>
            <input
              required
              value={venueName}
              onChange={(e) => setVenueName(e.target.value)}
              placeholder="Stadium name"
              className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
            />
            <div className="grid grid-cols-2 gap-2.5">
              <input
                value={venueLocation}
                onChange={(e) => setVenueLocation(e.target.value)}
                placeholder="City / Area"
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
              <input
                type="number"
                value={venueCapacity}
                onChange={(e) => setVenueCapacity(e.target.value)}
                placeholder="Capacity"
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[40px] rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
            >
              Add Venue ({venues.length} Active)
            </button>
          </form>
        </div>

        {/* Seasons List */}
        <div className="lg:col-span-7 space-y-3">
          {seasons.map((s) => (
            <div
              key={s.id}
              className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span
                      className={`font-bold ${
                        s.status === 'active'
                          ? 'text-emerald-400'
                          : s.status === 'upcoming'
                            ? 'text-[#60A5FA]'
                            : 'text-[#F5C518]'
                      }`}
                    >
                      {s.status.toUpperCase()}
                    </span>
                    <span>·</span>
                    <span>{formatLabel(s.competitionFormat)}</span>
                    <span>·</span>
                    <span>
                      {formatDateShort(s.startDate)} – {formatDateShort(s.endDate)}
                    </span>
                  </div>
                  <h3 className="font-display text-2xl font-bold text-white mt-0.5">{s.name}</h3>
                  <p className="text-xs text-slate-300 mt-1">
                    Points: {s.pointsWin}/{s.pointsDraw}/{s.pointsLoss} · {s.registeredTeamIds.length} Registered Clubs
                  </p>
                </div>

                {isSuperAdmin && (
                  <div className="flex flex-wrap items-center gap-2">
                    {s.status !== 'active' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          updateSeasonLifecycle(s.id, { status: 'active' }, `${s.name} is now Active.`)
                        }
                        className="min-h-[38px] px-3 rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Check className="w-3.5 h-3.5" /> Activate
                      </button>
                    )}
                    {s.status !== 'archived' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          updateSeasonLifecycle(
                            s.id,
                            { status: 'archived' },
                            `${s.name} archived safely.`
                          )
                        }
                        className="min-h-[38px] px-3 rounded-lg bg-[#091833] border border-[#1E3A6B] hover:border-[#F5C518] text-slate-200 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Archive className="w-3.5 h-3.5" /> Archive
                      </button>
                    )}
                  </div>
                )}
              </div>

              {isSuperAdmin && (
                <div className="pt-3 border-t border-[#18315A] flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-300">
                    <Trophy className="w-4 h-4 text-[#F5C518]" />
                    <span>Declare Champion:</span>
                  </div>
                  <select
                    aria-label={`Champion for ${s.name}`}
                    value={s.championTeamId ?? ''}
                    onChange={(e) => {
                      const cid = e.target.value ? Number(e.target.value) : null;
                      updateSeasonLifecycle(
                        s.id,
                        { championTeamId: cid },
                        `Champion updated for ${s.name}.`
                      );
                    }}
                    className="min-h-[38px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  >
                    <option value="">No Champion Declared</option>
                    {teams.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

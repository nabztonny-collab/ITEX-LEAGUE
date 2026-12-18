import { useState, type FormEvent } from 'react';
import { Archive, Check, Layers, MapPin, Plus, Trash2, Trophy, Users } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { CompetitionGroup, RoleName, Season, TeamDetail, Venue } from '../../types/league.ts';
import { formatDateShort, formatLabel } from '../../utils/format.ts';

interface AdminSeason extends Season {
  registeredTeamIds: number[];
  groups?: CompetitionGroup[];
}

interface DraftGroup {
  name: string;
  qualifiersCount: number;
  teamIds: number[];
}

interface AdminSeasonsTabProps {
  seasons: AdminSeason[];
  teams: TeamDetail[];
  venues: Venue[];
  roleName: RoleName;
  onRefresh: () => void;
}

const COMPETITION_TYPE_OPTIONS = [
  { value: 'league', label: 'League Table (Matchdays)' },
  { value: 'cup_groups_knockout', label: 'Champions Cup (Group Stage + Knockout)' },
  { value: 'knockout', label: 'Pure Knockout Cup' },
  { value: 'friendly', label: 'Friendly Series' },
] as const;

function competitionTypeBadge(cType?: string): string {
  switch (cType) {
    case 'cup_groups_knockout':
      return 'Groups + Knockout';
    case 'knockout':
      return 'Knockout Cup';
    case 'friendly':
      return 'Friendly Series';
    default:
      return 'League';
  }
}

export function AdminSeasonsTab({
  seasons,
  teams,
  venues,
  roleName,
  onRefresh,
}: AdminSeasonsTabProps) {
  const isSuperAdmin = roleName === 'SUPER_ADMIN';
  const canManageGroups = roleName === 'SUPER_ADMIN' || roleName === 'LEAGUE_ADMIN';

  const [name, setName] = useState('');
  const [startDate, setStartDate] = useState('2027-03-01');
  const [endDate, setEndDate] = useState('2027-07-30');
  const [status, setStatus] = useState<'upcoming' | 'active'>('upcoming');
  const [competitionType, setCompetitionType] = useState<'league' | 'cup_groups_knockout' | 'knockout' | 'friendly'>('league');
  const [competitionFormat, setCompetitionFormat] = useState('round_robin_double');
  const [defaultHalfMinutes, setDefaultHalfMinutes] = useState('45');
  const [qualifiersPerGroup, setQualifiersPerGroup] = useState('2');
  const [knockoutRounds, setKnockoutRounds] = useState('Quarter-Final, Semi-Final, Final');
  const [pointsWin, setPointsWin] = useState('3');
  const [pointsDraw, setPointsDraw] = useState('1');
  const [pointsLoss, setPointsLoss] = useState('0');
  const [tieBreakerOrder, setTieBreakerOrder] = useState('goal_diff,goals_for,head_to_head,wins');
  const [description, setDescription] = useState('');
  const [selectedTeamIds, setSelectedTeamIds] = useState<number[]>(() =>
    teams.filter((t) => t.isActive).map((t) => t.id)
  );
  const [draftGroups, setDraftGroups] = useState<DraftGroup[]>([
    { name: 'Group A', qualifiersCount: 2, teamIds: [] },
    { name: 'Group B', qualifiersCount: 2, teamIds: [] },
  ]);

  // Existing competition group editor state
  const [editingGroupsSeasonId, setEditingGroupsSeasonId] = useState<number | null>(null);
  const [editGroupsList, setEditGroupsList] = useState<DraftGroup[]>([]);

  // Venue creator
  const [venueName, setVenueName] = useState('');
  const [venueLocation, setVenueLocation] = useState('');
  const [venueCapacity, setVenueCapacity] = useState('6000');

  const [confirmDeleteSeasonId, setConfirmDeleteSeasonId] = useState<number | null>(null);
  const [confirmDeleteVenueId, setConfirmDeleteVenueId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const activeTeams = teams.filter((t) => t.isActive);
  const usesGroups =
    competitionType === 'cup_groups_knockout' || competitionFormat === 'group_knockout';

  const handleCompetitionTypeChange = (
    nextType: 'league' | 'cup_groups_knockout' | 'knockout' | 'friendly'
  ) => {
    setCompetitionType(nextType);
    if (nextType === 'league') {
      setCompetitionFormat('round_robin_double');
    } else if (nextType === 'cup_groups_knockout') {
      setCompetitionFormat('group_knockout');
      if (!knockoutRounds.trim()) setKnockoutRounds('Quarter-Final, Semi-Final, Final');
    } else if (nextType === 'knockout') {
      setCompetitionFormat('knockout_bracket');
      if (!knockoutRounds.trim()) setKnockoutRounds('Round of 16, Quarter-Final, Semi-Final, Final');
    } else if (nextType === 'friendly') {
      setCompetitionFormat('friendly_series');
    }
  };

  const toggleTeam = (id: number) => {
    setSelectedTeamIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  const toggleDraftGroupTeam = (groupIdx: number, teamId: number) => {
    setDraftGroups((prev) =>
      prev.map((grp, i) => {
        if (i === groupIdx) {
          const exists = grp.teamIds.includes(teamId);
          return {
            ...grp,
            teamIds: exists ? grp.teamIds.filter((x) => x !== teamId) : [...grp.teamIds, teamId],
          };
        }
        // Keep team in at most one group
        return {
          ...grp,
          teamIds: grp.teamIds.filter((x) => x !== teamId),
        };
      })
    );
    setSelectedTeamIds((prev) => (prev.includes(teamId) ? prev : [...prev, teamId]));
  };

  const addDraftGroup = () => {
    const letter = String.fromCharCode(65 + (draftGroups.length % 26));
    setDraftGroups((prev) => [
      ...prev,
      {
        name: `Group ${letter}`,
        qualifiersCount: Math.max(1, Math.min(8, Number(qualifiersPerGroup) || 2)),
        teamIds: [],
      },
    ]);
  };

  const openGroupEditor = (s: AdminSeason) => {
    if (editingGroupsSeasonId === s.id) {
      setEditingGroupsSeasonId(null);
      return;
    }
    const existing = (s.groups || []).map((g) => ({
      name: g.name,
      qualifiersCount: g.qualifiersCount || s.qualifiersPerGroup || 2,
      teamIds: Array.isArray(g.teamIds) ? g.teamIds : [],
    }));
    setEditGroupsList(
      existing.length > 0
        ? existing
        : [
            { name: 'Group A', qualifiersCount: s.qualifiersPerGroup || 2, teamIds: [] },
            { name: 'Group B', qualifiersCount: s.qualifiersPerGroup || 2, teamIds: [] },
          ]
    );
    setEditingGroupsSeasonId(s.id);
  };

  const toggleEditGroupTeam = (groupIdx: number, teamId: number) => {
    setEditGroupsList((prev) =>
      prev.map((grp, i) => {
        if (i === groupIdx) {
          const exists = grp.teamIds.includes(teamId);
          return {
            ...grp,
            teamIds: exists ? grp.teamIds.filter((x) => x !== teamId) : [...grp.teamIds, teamId],
          };
        }
        return { ...grp, teamIds: grp.teamIds.filter((x) => x !== teamId) };
      })
    );
  };

  const handleSaveExistingGroups = async (s: AdminSeason) => {
    setBusy(true);
    setFeedback(null);
    try {
      const cleaned = editGroupsList
        .map((g) => ({
          name: g.name.trim(),
          qualifiersCount: Math.max(1, Math.min(8, Number(g.qualifiersCount) || 2)),
          teamIds: g.teamIds,
        }))
        .filter((g) => g.name.length > 0);
      const res = await authFetch(`/api/admin/seasons/${s.id}/groups`, {
        method: 'PUT',
        body: JSON.stringify({ groups: cleaned }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save groups.');
      setFeedback({
        type: 'ok',
        text: `Saved ${cleaned.length} group(s) and club assignments for "${s.name}".`,
      });
      setEditingGroupsSeasonId(null);
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Group save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleCreateSeason = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const halfMins = Math.max(5, Math.min(60, Math.round(Number(defaultHalfMinutes) || 45)));
      const qualCount = Math.max(1, Math.min(8, Math.round(Number(qualifiersPerGroup) || 2)));
      const cleanedGroups = usesGroups
        ? draftGroups
            .map((g) => ({
              name: g.name.trim(),
              qualifiersCount: Math.max(1, Math.min(8, Number(g.qualifiersCount) || qualCount)),
              teamIds: g.teamIds,
            }))
            .filter((g) => g.name.length > 0)
        : [];

      const res = await authFetch('/api/admin/seasons', {
        method: 'POST',
        body: JSON.stringify({
          name,
          startDate,
          endDate,
          status,
          competitionType,
          competitionFormat,
          defaultHalfMinutes: halfMins,
          qualifiersPerGroup: qualCount,
          knockoutRounds:
            competitionType === 'cup_groups_knockout' || competitionType === 'knockout'
              ? knockoutRounds.trim()
              : '',
          pointsWin: Number(pointsWin),
          pointsDraw: Number(pointsDraw),
          pointsLoss: Number(pointsLoss),
          tieBreakerOrder,
          description,
          teamIds: selectedTeamIds,
          groups: cleanedGroups,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to create competition.');
      setFeedback({
        type: 'ok',
        text: `Created competition "${name}" (${competitionTypeBadge(competitionType)}, ${halfMins}m halves)${
          cleanedGroups.length > 0 ? ` with ${cleanedGroups.length} groups` : ''
        }.`,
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
      if (!res.ok) throw new Error(body.error || 'Failed to update competition.');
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

  const handleDeleteSeason = async (s: AdminSeason) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/seasons/${s.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete competition.');
      setConfirmDeleteSeasonId(null);
      setFeedback({ type: 'ok', text: `Deleted competition ${s.name}.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteVenue = async (v: Venue) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/venues/${v.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete venue.');
      setConfirmDeleteVenueId(null);
      setFeedback({ type: 'ok', text: `Deleted venue ${v.name}.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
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
              <div>
                <h2 className="font-display text-xl font-bold text-[#F5C518]">
                  Create Competition / Season
                </h2>
                <p className="text-[11px] text-slate-400 mt-0.5">
                  Configure leagues, Champions Cup tournaments (group stage + knockout), pure cups, or friendly series.
                </p>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Competition / Season Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. ITEX Champions League 2027"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Competition Type *</label>
                  <select
                    value={competitionType}
                    onChange={(e) =>
                      handleCompetitionTypeChange(
                        e.target.value as 'league' | 'cup_groups_knockout' | 'knockout' | 'friendly'
                      )
                    }
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-white"
                  >
                    {COMPETITION_TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Schedule Format</label>
                  <select
                    value={competitionFormat}
                    onChange={(e) => setCompetitionFormat(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  >
                    <option value="round_robin_double">Double Round-Robin (Home &amp; Away)</option>
                    <option value="round_robin_single">Single Round-Robin</option>
                    <option value="group_knockout">Group Stage &amp; Knockout</option>
                    <option value="knockout_bracket">Knockout Bracket</option>
                    <option value="friendly_series">Friendly Series</option>
                  </select>
                </div>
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
                    className="w-full min-h-[42px] border border-[#1E3A6B] px-3 rounded-lg bg-[#071428] text-sm text-white"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Default Half (mins)</label>
                  <input
                    type="number"
                    min={5}
                    max={60}
                    required
                    value={defaultHalfMinutes}
                    onChange={(e) => setDefaultHalfMinutes(e.target.value)}
                    className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white font-mono-tabular"
                  />
                  <span className="block text-[10px] text-slate-400 mt-0.5">
                    {Number(defaultHalfMinutes) || 45}m + {Number(defaultHalfMinutes) || 45}m = {(Number(defaultHalfMinutes) || 45) * 2}m
                  </span>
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
                {usesGroups && (
                  <div>
                    <label className="block text-xs text-slate-300 mb-1">Qualify / Group</label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={qualifiersPerGroup}
                      onChange={(e) => setQualifiersPerGroup(e.target.value)}
                      className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white font-mono-tabular"
                    />
                  </div>
                )}
              </div>

              {(competitionType === 'cup_groups_knockout' || competitionType === 'knockout') && (
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Knockout Rounds Included</label>
                  <input
                    value={knockoutRounds}
                    onChange={(e) => setKnockoutRounds(e.target.value)}
                    placeholder="e.g. Round of 16, Quarter-Final, Semi-Final, Final"
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
              )}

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

              {usesGroups && (
                <div className="bg-[#091833] border border-[#1E3A6B] rounded-xl p-3 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-bold text-[#F5C518] inline-flex items-center gap-1.5">
                      <Layers className="w-3.5 h-3.5" /> Group Stage Setup ({draftGroups.length} Groups)
                    </span>
                    <button
                      type="button"
                      onClick={addDraftGroup}
                      className="px-2.5 py-1 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1"
                    >
                      <Plus className="w-3 h-3" /> Add Group
                    </button>
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {draftGroups.map((grp, gIdx) => (
                      <div key={gIdx} className="bg-[#071428] border border-[#18315A] rounded-lg p-2.5 space-y-2">
                        <div className="flex items-center gap-2">
                          <input
                            value={grp.name}
                            onChange={(e) =>
                              setDraftGroups((prev) =>
                                prev.map((g, idx) => (idx === gIdx ? { ...g, name: e.target.value } : g))
                              )
                            }
                            placeholder="Group Name"
                            className="flex-1 min-h-[32px] px-2 rounded bg-[#0E2242] border border-[#1E3A6B] text-xs font-bold text-white"
                          />
                          <label className="inline-flex items-center gap-1 text-[10px] text-slate-300 shrink-0">
                            Top
                            <input
                              type="number"
                              min={1}
                              max={8}
                              value={grp.qualifiersCount}
                              onChange={(e) =>
                                setDraftGroups((prev) =>
                                  prev.map((g, idx) =>
                                    idx === gIdx ? { ...g, qualifiersCount: Number(e.target.value) || 2 } : g
                                  )
                                )
                              }
                              className="w-11 h-7 px-1 rounded bg-[#0E2242] border border-[#1E3A6B] text-xs text-[#F5C518] text-center font-mono-tabular"
                            />
                            Advance
                          </label>
                          {draftGroups.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftGroups((prev) => prev.filter((_, idx) => idx !== gIdx))
                              }
                              className="p-1.5 rounded bg-red-950/70 text-red-200 hover:bg-red-900"
                              title="Remove group"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {activeTeams.map((t) => {
                            const inThis = grp.teamIds.includes(t.id);
                            return (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => toggleDraftGroupTeam(gIdx, t.id)}
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold border transition-colors ${
                                  inThis
                                    ? 'bg-[#1D6FF2] border-blue-400 text-white'
                                    : 'bg-[#091833] border-[#18315A] text-slate-300 hover:border-slate-500'
                                }`}
                              >
                                {t.shortName}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs text-slate-300 mb-1.5">Participating Teams ({selectedTeamIds.length})</label>
                <div className="grid grid-cols-2 gap-1.5 max-h-36 overflow-y-auto p-2 bg-[#071428] border border-[#1E3A6B] rounded-lg">
                  {activeTeams.map((t) => (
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
                  placeholder="Competition rules and format summary..."
                  className="w-full p-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>

              <button
                type="submit"
                disabled={busy}
                className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-semibold flex items-center justify-center gap-2"
              >
                <Plus className="w-4 h-4" />
                Create Competition
              </button>
            </form>
          ) : (
            <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 text-sm text-slate-300">
              Only a Super Admin can create or close competitions. You can manage competition groups and register stadiums.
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

            {venues.length > 0 && (
              <div className="pt-3 border-t border-[#18315A] space-y-2">
                {venues.map((v) => (
                  <div
                    key={v.id}
                    className="bg-[#091833] border border-[#18315A] rounded-xl px-3 py-2 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-semibold text-white truncate">{v.name}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {v.location || 'ITEX Venue'}
                          {v.capacity ? ` · Cap. ${v.capacity.toLocaleString()}` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setConfirmDeleteVenueId(confirmDeleteVenueId === v.id ? null : v.id)
                        }
                        title="Delete venue"
                        className="min-h-[32px] px-2 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {confirmDeleteVenueId === v.id && (
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-red-900/60">
                        <span className="text-red-200">Delete venue?</span>
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => void handleDeleteVenue(v)}
                            className="px-2.5 py-1 rounded bg-red-600 text-white font-bold"
                          >
                            Confirm
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteVenueId(null)}
                            className="px-2.5 py-1 rounded bg-[#071428] text-slate-300"
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </form>
        </div>

        {/* Competitions / Seasons List */}
        <div className="lg:col-span-7 space-y-3">
          {seasons.map((s) => {
            const halfMins = s.defaultHalfMinutes || 45;
            const grpCount = s.groups?.length || 0;
            const isEditingGroups = editingGroupsSeasonId === s.id;
            return (
              <div
                key={s.id}
                className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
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
                      <span className="px-2 py-0.5 rounded bg-[#071428] text-[#F5C518] font-bold">
                        {competitionTypeBadge(s.competitionType)}
                      </span>
                      <span>·</span>
                      <span>{formatLabel(s.competitionFormat)}</span>
                      <span>·</span>
                      <span>{halfMins}m halves</span>
                      <span>·</span>
                      <span>
                        {formatDateShort(s.startDate)} – {formatDateShort(s.endDate)}
                      </span>
                    </div>
                    <h3 className="font-display text-2xl font-bold text-white mt-1">{s.name}</h3>
                    <p className="text-xs text-slate-300 mt-1">
                      Points: {s.pointsWin}/{s.pointsDraw}/{s.pointsLoss} · {s.registeredTeamIds.length} Registered Clubs
                      {grpCount > 0 ? ` · ${grpCount} Independent Group${grpCount > 1 ? 's' : ''}` : ''}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {canManageGroups && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => openGroupEditor(s)}
                        className="min-h-[38px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] border border-[#2A4E8C] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Layers className="w-3.5 h-3.5 text-[#F5C518]" />
                        {isEditingGroups ? 'Close Groups' : grpCount > 0 ? `Groups (${grpCount})` : 'Manage Groups'}
                      </button>
                    )}
                    {isSuperAdmin && s.status !== 'active' && (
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
                    {isSuperAdmin && s.status !== 'archived' && (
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
                    {isSuperAdmin && seasons.length > 1 && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() =>
                          setConfirmDeleteSeasonId(confirmDeleteSeasonId === s.id ? null : s.id)
                        }
                        title="Delete competition permanently"
                        className="min-h-[38px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 text-xs font-semibold inline-flex items-center gap-1"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                </div>

                {/* Group summary chips */}
                {grpCount > 0 && !isEditingGroups && (
                  <div className="flex flex-wrap gap-2">
                    {(s.groups || []).map((g) => (
                      <div
                        key={g.name}
                        className="px-2.5 py-1 rounded-lg bg-[#091833] border border-[#18315A] text-[11px] text-slate-200"
                      >
                        <span className="font-bold text-[#F5C518]">{g.name}</span> · Top {g.qualifiersCount} advance · {(g.teamIds || []).length} clubs
                      </div>
                    ))}
                  </div>
                )}

                {/* Inline Group Stage Editor */}
                {isEditingGroups && canManageGroups && (
                  <div className="bg-[#091833] border border-[#1E3A6B] rounded-xl p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <h4 className="text-xs font-bold text-[#F5C518] uppercase tracking-wider inline-flex items-center gap-1.5">
                          <Users className="w-3.5 h-3.5" /> Group Stage Configuration — {s.name}
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          Each group gets its own independent standings table and qualification cutline.
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          const letter = String.fromCharCode(65 + (editGroupsList.length % 26));
                          setEditGroupsList((prev) => [
                            ...prev,
                            { name: `Group ${letter}`, qualifiersCount: s.qualifiersPerGroup || 2, teamIds: [] },
                          ]);
                        }}
                        className="px-2.5 py-1.5 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Plus className="w-3.5 h-3.5" /> Add Group
                      </button>
                    </div>

                    <div className="space-y-2.5">
                      {editGroupsList.map((grp, idx) => (
                        <div key={idx} className="bg-[#071428] border border-[#18315A] rounded-lg p-3 space-y-2">
                          <div className="flex flex-wrap items-center gap-2">
                            <input
                              value={grp.name}
                              onChange={(e) =>
                                setEditGroupsList((prev) =>
                                  prev.map((g, i) => (i === idx ? { ...g, name: e.target.value } : g))
                                )
                              }
                              placeholder="Group Name (e.g. Group A)"
                              className="flex-1 min-w-[140px] min-h-[34px] px-2.5 rounded bg-[#0E2242] border border-[#1E3A6B] text-xs font-bold text-white"
                            />
                            <label className="inline-flex items-center gap-1.5 text-xs text-slate-300">
                              <span>Qualifiers:</span>
                              <input
                                type="number"
                                min={1}
                                max={8}
                                value={grp.qualifiersCount}
                                onChange={(e) =>
                                  setEditGroupsList((prev) =>
                                    prev.map((g, i) =>
                                      i === idx ? { ...g, qualifiersCount: Number(e.target.value) || 2 } : g
                                    )
                                  )
                                }
                                className="w-14 h-8 px-1.5 rounded bg-[#0E2242] border border-[#1E3A6B] text-xs text-[#F5C518] font-mono-tabular text-center"
                              />
                            </label>
                            <button
                              type="button"
                              onClick={() =>
                                setEditGroupsList((prev) => prev.filter((_, i) => i !== idx))
                              }
                              className="min-h-[32px] px-2 rounded bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 text-xs"
                              title="Remove group"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>

                          <div className="flex flex-wrap gap-1.5">
                            {activeTeams.map((t) => {
                              const assigned = grp.teamIds.includes(t.id);
                              return (
                                <button
                                  key={t.id}
                                  type="button"
                                  onClick={() => toggleEditGroupTeam(idx, t.id)}
                                  className={`px-2.5 py-1 rounded-md text-xs font-semibold border transition-colors ${
                                    assigned
                                      ? 'bg-[#1D6FF2] border-blue-400 text-white'
                                      : 'bg-[#091833] border-[#18315A] text-slate-300 hover:border-slate-500'
                                  }`}
                                >
                                  {t.name}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="button"
                        onClick={() => setEditingGroupsSeasonId(null)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#071428] text-slate-300 text-xs font-semibold"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleSaveExistingGroups(s)}
                        className="min-h-[34px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold"
                      >
                        Save Groups &amp; Teams
                      </button>
                    </div>
                  </div>
                )}

                {confirmDeleteSeasonId === s.id && isSuperAdmin && (
                  <div className="bg-red-950/60 border border-red-700 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-red-100">
                      Permanently delete <strong>{s.name}</strong> and all its fixtures, standings, and results?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteSeason(s)}
                        className="min-h-[32px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteSeasonId(null)}
                        className="min-h-[32px] px-3 rounded-lg bg-[#091833] text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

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
            );
          })}
        </div>
      </div>
    </div>
  );
}

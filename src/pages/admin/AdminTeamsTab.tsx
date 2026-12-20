import { useState, type FormEvent } from 'react';
import { Archive, Check, Image as ImageIcon, Pencil, Plus, Power, RotateCcw, Trash2, Upload, UserPlus, X } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type { AssistantManagerProfile, PlayerItem, RoleName, Season, TeamDetail, Venue } from '../../types/league.ts';

interface AdminTeam extends TeamDetail {
  hasHistoricalMatches: boolean;
  players: PlayerItem[];
}

interface AdminTeamsTabProps {
  teams: AdminTeam[];
  venues: Venue[];
  seasons: Season[];
  activeSeasonId: number | null;
  roleName: RoleName;
  onRefresh: () => void;
}

export function AdminTeamsTab({
  teams,
  venues,
  activeSeasonId,
  roleName,
  onRefresh,
}: AdminTeamsTabProps) {
  const canCreateOrToggle = roleName === 'SUPER_ADMIN' || roleName === 'LEAGUE_ADMIN';

  const [editingTeam, setEditingTeam] = useState<AdminTeam | null>(null);
  const [name, setName] = useState('');
  const [shortName, setShortName] = useState('');
  const [motto, setMotto] = useState('');
  const [description, setDescription] = useState('');
  const [badgeUrl, setBadgeUrl] = useState('');
  const [teamPhotoUrl, setTeamPhotoUrl] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1D6FF2');
  const [secondaryColor, setSecondaryColor] = useState('#F5C518');
  const [managerName, setManagerName] = useState('');
  const [managerEmail, setManagerEmail] = useState('');
  const [managerPhotoUrl, setManagerPhotoUrl] = useState('');
  const [assistantProfiles, setAssistantProfiles] = useState<AssistantManagerProfile[]>([]);
  const [assistantDraft, setAssistantDraft] = useState('');
  const [assistantDraftPhoto, setAssistantDraftPhoto] = useState('');
  const [assistantDraftBio, setAssistantDraftBio] = useState('');
  const [editingAssistantIdx, setEditingAssistantIdx] = useState<number | null>(null);
  const [editingAssistantVal, setEditingAssistantVal] = useState('');
  const [editingAssistantPhoto, setEditingAssistantPhoto] = useState('');
  const [editingAssistantBio, setEditingAssistantBio] = useState('');
  const [homeVenueId, setHomeVenueId] = useState('');
  const [pickerTarget, setPickerTarget] = useState<'badge' | 'photo' | 'manager' | 'assistant_draft' | 'assistant_edit' | null>(null);
  const [showArchivedClubs, setShowArchivedClubs] = useState(false);

  // Player form
  const [playerTeamId, setPlayerTeamId] = useState<number>(teams[0]?.id ?? 0);
  const [playerName, setPlayerName] = useState('');
  const [shirtNumber, setShirtNumber] = useState('');
  const [position, setPosition] = useState('FWD');
  const [nationality, setNationality] = useState('Uganda');

  const [confirmDeleteTeamId, setConfirmDeleteTeamId] = useState<number | null>(null);
  const [confirmDeletePlayerId, setConfirmDeletePlayerId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const resetForm = () => {
    setEditingTeam(null);
    setName('');
    setShortName('');
    setMotto('');
    setDescription('');
    setBadgeUrl('');
    setTeamPhotoUrl('');
    setPrimaryColor('#1D6FF2');
    setSecondaryColor('#F5C518');
    setManagerName('');
    setManagerEmail('');
    setManagerPhotoUrl('');
    setAssistantProfiles([]);
    setAssistantDraft('');
    setAssistantDraftPhoto('');
    setAssistantDraftBio('');
    setEditingAssistantIdx(null);
    setEditingAssistantVal('');
    setEditingAssistantPhoto('');
    setEditingAssistantBio('');
    setHomeVenueId('');
  };

  const startEdit = (t: AdminTeam) => {
    setEditingTeam(t);
    setName(t.name);
    setShortName(t.shortName);
    setMotto(t.motto);
    setDescription(t.description);
    setBadgeUrl(t.badgeUrl);
    setTeamPhotoUrl(t.teamPhotoUrl || '');
    setPrimaryColor(t.primaryColor);
    setSecondaryColor(t.secondaryColor);
    setManagerName(t.managerName);
    setManagerEmail(t.managerEmail);
    setManagerPhotoUrl(t.managerPhotoUrl || '');
    const initProfiles: AssistantManagerProfile[] =
      Array.isArray(t.assistantManagerProfiles) && t.assistantManagerProfiles.length > 0
        ? t.assistantManagerProfiles.map((p) => ({
            name: p.name || '',
            photoUrl: p.photoUrl || '',
            bio: p.bio || '',
          }))
        : Array.isArray(t.assistantManagers)
          ? t.assistantManagers.map((n) => ({ name: n, photoUrl: '', bio: '' }))
          : [];
    setAssistantProfiles(initProfiles);
    setAssistantDraft('');
    setAssistantDraftPhoto('');
    setAssistantDraftBio('');
    setEditingAssistantIdx(null);
    setEditingAssistantVal('');
    setEditingAssistantPhoto('');
    setEditingAssistantBio('');
    setHomeVenueId(t.homeVenueId ? String(t.homeVenueId) : '');
    setFeedback(null);
  };

  const addAssistantManager = () => {
    const clean = assistantDraft.trim();
    if (!clean) return;
    if (managerName.trim() && clean.toLowerCase() === managerName.trim().toLowerCase()) {
      setFeedback({ type: 'err', text: `${clean} is already set as Head Coach.` });
      return;
    }
    if (assistantProfiles.some((a) => a.name.toLowerCase() === clean.toLowerCase())) {
      setAssistantDraft('');
      setAssistantDraftPhoto('');
      setAssistantDraftBio('');
      return;
    }
    setAssistantProfiles((prev) => [
      ...prev,
      {
        name: clean,
        photoUrl: assistantDraftPhoto.trim(),
        bio: assistantDraftBio.trim(),
      },
    ]);
    setAssistantDraft('');
    setAssistantDraftPhoto('');
    setAssistantDraftBio('');
  };

  const saveEditedAssistant = (idx: number) => {
    const clean = editingAssistantVal.trim();
    if (!clean) return;
    if (managerName.trim() && clean.toLowerCase() === managerName.trim().toLowerCase()) {
      setFeedback({ type: 'err', text: `${clean} is already set as Head Coach.` });
      return;
    }
    setAssistantProfiles((prev) => {
      const next = [...prev];
      const dupIdx = next.findIndex((a, i) => i !== idx && a.name.toLowerCase() === clean.toLowerCase());
      if (dupIdx !== -1) {
        next.splice(idx, 1);
      } else {
        next[idx] = {
          name: clean,
          photoUrl: editingAssistantPhoto.trim(),
          bio: editingAssistantBio.trim(),
        };
      }
      return next;
    });
    setEditingAssistantIdx(null);
    setEditingAssistantVal('');
    setEditingAssistantPhoto('');
    setEditingAssistantBio('');
  };

  const handleAssistantPhotoUpload = (
    file: File | undefined,
    target: 'draft' | 'edit'
  ) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Please upload a PNG, JPEG, or WEBP assistant coach photo.' });
      return;
    }
    if (file.size > 600_000) {
      setFeedback({ type: 'err', text: 'Assistant coach profile picture must be under 600KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        if (target === 'draft') setAssistantDraftPhoto(reader.result);
        else setEditingAssistantPhoto(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleBadgeUpload = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Please upload a PNG, JPEG, or WEBP badge image.' });
      return;
    }
    if (file.size > 600_000) {
      setFeedback({ type: 'err', text: 'Badge image must be under 600KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBadgeUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleManagerPhotoUpload = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Please upload a PNG, JPEG, or WEBP manager photo.' });
      return;
    }
    if (file.size > 600_000) {
      setFeedback({ type: 'err', text: 'Manager profile picture must be under 600KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setManagerPhotoUrl(reader.result);
      }
    };
    reader.readAsDataURL(file);
  };

  const handleTeamSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const finalProfiles = assistantProfiles.map((p) => ({ ...p }));
      if (editingAssistantIdx !== null && editingAssistantVal.trim()) {
        finalProfiles[editingAssistantIdx] = {
          name: editingAssistantVal.trim(),
          photoUrl: editingAssistantPhoto.trim(),
          bio: editingAssistantBio.trim(),
        };
      }
      const pendingDraft = assistantDraft.trim();
      if (
        pendingDraft &&
        pendingDraft.toLowerCase() !== managerName.trim().toLowerCase() &&
        !finalProfiles.some((a) => a.name.toLowerCase() === pendingDraft.toLowerCase())
      ) {
        finalProfiles.push({
          name: pendingDraft,
          photoUrl: assistantDraftPhoto.trim(),
          bio: assistantDraftBio.trim(),
        });
      }
      const payload = {
        name,
        shortName,
        motto,
        description,
        badgeUrl,
        teamPhotoUrl,
        primaryColor,
        secondaryColor,
        managerName,
        managerEmail,
        managerPhotoUrl,
        assistantManagers: finalProfiles.map((a) => a.name),
        assistantManagerProfiles: finalProfiles,
        homeVenueId: homeVenueId ? Number(homeVenueId) : null,
        seasonId: activeSeasonId,
      };

      const res = editingTeam
        ? await authFetch(`/api/admin/teams/${editingTeam.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await authFetch('/api/admin/teams', {
            method: 'POST',
            body: JSON.stringify(payload),
          });

      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Team operation failed.');

      setFeedback({
        type: 'ok',
        text: editingTeam
          ? `Updated ${name} successfully.`
          : `Registered ${name} and synchronized with the public Teams Directory.`,
      });
      resetForm();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to save team.' });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (team: AdminTeam) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/teams/${team.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !team.isActive }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to update status.');
      setFeedback({
        type: 'ok',
        text: `${team.name} is now ${!team.isActive ? 'active' : 'deactivated'}.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleArchiveTeam = async (team: AdminTeam) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/teams/${team.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isArchived: true }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to archive team.');
      setFeedback({
        type: 'ok',
        text: `Archived ${team.name}. Historical standings & match logs remain safely preserved.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Archive failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRestoreTeam = async (team: AdminTeam) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/teams/${team.id}/restore`, { method: 'POST' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to restore team.');
      setFeedback({ type: 'ok', text: `Restored ${team.name} back to active clubs.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Restore failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTeam = async (team: AdminTeam) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/teams/${team.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Cannot delete team.');
      setConfirmDeleteTeamId(null);
      if (editingTeam?.id === team.id) resetForm();
      setFeedback({ type: 'ok', text: `Permanently deleted ${team.name} and updated league standings.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddPlayer = async (e: FormEvent) => {
    e.preventDefault();
    const tid = playerTeamId || teams[0]?.id;
    if (!tid) return;
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/players', {
        method: 'POST',
        body: JSON.stringify({
          teamId: tid,
          fullName: playerName,
          shirtNumber: shirtNumber ? Number(shirtNumber) : null,
          position,
          nationality,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to register player.');
      setFeedback({ type: 'ok', text: `Registered ${playerName} to squad.` });
      setPlayerName('');
      setShirtNumber('');
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to add player.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlayer = async (playerId: number, playerFullName: string) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/players/${playerId}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete player.');
      setConfirmDeletePlayerId(null);
      setFeedback({ type: 'ok', text: `Permanently deleted ${playerFullName}.` });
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
        {/* Team Form */}
        {(canCreateOrToggle || editingTeam) && (
          <form
            onSubmit={handleTeamSubmit}
            className="lg:col-span-5 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4 h-fit"
          >
            <div className="flex items-center justify-between">
              <h2 className="font-display text-xl font-bold text-[#F5C518]">
                {editingTeam ? `Edit ${editingTeam.name}` : 'Register New Club'}
              </h2>
              {editingTeam && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="text-xs text-slate-300 hover:text-white underline"
                >
                  Cancel Edit
                </button>
              )}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2">
                <label className="block text-xs text-slate-300 mb-1">Club Name *</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Ankole Lions FC"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Code</label>
                <input
                  value={shortName}
                  onChange={(e) => setShortName(e.target.value.toUpperCase())}
                  maxLength={5}
                  placeholder="ALFC"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white uppercase"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Head Coach / Manager</label>
                <input
                  value={managerName}
                  onChange={(e) => setManagerName(e.target.value)}
                  placeholder="Head Coach name"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Home Venue</label>
                <select
                  value={homeVenueId}
                  onChange={(e) => setHomeVenueId(e.target.value)}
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

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Club Motto</label>
                <input
                  value={motto}
                  onChange={(e) => setMotto(e.target.value)}
                  placeholder="Stronger Together"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs text-slate-300">Manager Email</label>
                  {(managerName || managerEmail) && (
                    <button
                      type="button"
                      onClick={() => {
                        setManagerName('');
                        setManagerEmail('');
                        setManagerPhotoUrl('');
                      }}
                      className="text-[11px] text-amber-300 hover:text-amber-200 underline"
                    >
                      Clear Manager
                    </button>
                  )}
                </div>
                <input
                  type="email"
                  value={managerEmail}
                  onChange={(e) => setManagerEmail(e.target.value)}
                  placeholder="coach@club.org"
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">
                Manager / Head Coach Profile Picture
              </label>
              <div className="flex flex-wrap items-center gap-2">
                {managerPhotoUrl ? (
                  <img
                    src={managerPhotoUrl}
                    alt={managerName || 'Head Coach'}
                    className="w-11 h-11 rounded-full object-cover border-2 border-[#F5C518]/60 shrink-0"
                    referrerPolicy="no-referrer"
                  />
                ) : (
                  <div className="w-11 h-11 rounded-full bg-[#071428] border border-[#1E3A6B] flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                    HC
                  </div>
                )}
                <input
                  value={managerPhotoUrl.startsWith('data:') ? 'Uploaded Manager Photo' : managerPhotoUrl}
                  onChange={(e) => setManagerPhotoUrl(e.target.value)}
                  placeholder="https://... or choose asset"
                  className="flex-1 min-w-[120px] min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget('manager')}
                  className="min-h-[42px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <ImageIcon className="w-4 h-4" />
                  Library
                </button>
                <label className="min-h-[42px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-4 h-4" />
                  File
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleManagerPhotoUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>
                {managerPhotoUrl && (
                  <button
                    type="button"
                    onClick={() => setManagerPhotoUrl('')}
                    aria-label="Remove manager photo"
                    className="min-h-[42px] px-2.5 rounded-lg bg-red-950/60 hover:bg-red-900 border border-red-800/60 text-red-200 text-xs font-semibold shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                )}
              </div>
              <p className="text-[11px] text-slate-400 mt-1">
                Shown beside the coach name on the ground lineup and club profile.
              </p>
            </div>

            <div className="rounded-xl bg-[#071428]/70 border border-[#172D52] p-3 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-semibold text-slate-200">
                  Assistant Managers / Coaches
                </label>
                <span className="text-[11px] text-slate-400">
                  {assistantProfiles.length} added
                </span>
              </div>

              <div className="rounded-lg bg-[#0B1C38] border border-[#172D52] p-2.5 space-y-2">
                <div className="flex items-center gap-2">
                  {assistantDraftPhoto ? (
                    <img
                      src={assistantDraftPhoto}
                      alt={assistantDraft || 'Assistant coach'}
                      className="w-9 h-9 rounded-full object-cover border border-[#F5C518]/60 shrink-0"
                      referrerPolicy="no-referrer"
                    />
                  ) : (
                    <div className="w-9 h-9 rounded-full bg-[#071428] border border-[#1E3A6B] flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                      AC
                    </div>
                  )}
                  <input
                    value={assistantDraft}
                    onChange={(e) => setAssistantDraft(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        addAssistantManager();
                      }
                    }}
                    placeholder="Assistant coach name"
                    className="flex-1 min-w-0 min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={addAssistantManager}
                    className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    Add
                  </button>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <input
                    value={assistantDraftPhoto.startsWith('data:') ? 'Uploaded Assistant Photo' : assistantDraftPhoto}
                    onChange={(e) => setAssistantDraftPhoto(e.target.value)}
                    placeholder="Assistant photo URL (optional)"
                    className="flex-1 min-w-[120px] min-h-[32px] px-2.5 rounded bg-[#071428] border border-[#1E3A6B] text-[11px] text-white"
                  />
                  <button
                    type="button"
                    onClick={() => setPickerTarget('assistant_draft')}
                    className="min-h-[32px] px-2.5 rounded bg-[#15315E] hover:bg-[#1D6FF2] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Library
                  </button>
                  <label className="min-h-[32px] px-2.5 rounded bg-[#15315E] hover:bg-[#1D407A] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0">
                    <Upload className="w-3.5 h-3.5" />
                    File
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      onChange={(e) => handleAssistantPhotoUpload(e.target.files?.[0], 'draft')}
                      className="hidden"
                    />
                  </label>
                  {assistantDraftPhoto && (
                    <button
                      type="button"
                      onClick={() => setAssistantDraftPhoto('')}
                      aria-label="Remove draft assistant photo"
                      className="min-h-[32px] px-2 rounded bg-red-950/60 hover:bg-red-900 border border-red-800/60 text-red-200 text-[11px] shrink-0"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <textarea
                  rows={2}
                  maxLength={500}
                  value={assistantDraftBio}
                  onChange={(e) => setAssistantDraftBio(e.target.value)}
                  placeholder="Short bio (coaching role, experience, licenses...)"
                  className="w-full p-2 rounded bg-[#071428] border border-[#1E3A6B] text-[11px] text-white"
                />
              </div>

              {assistantProfiles.length === 0 ? (
                <p className="text-[11px] text-slate-400">
                  No assistants added yet. Head Coach appears by default on match lineups.
                </p>
              ) : (
                <ul className="space-y-2">
                  {assistantProfiles.map((assistant, idx) => (
                    <li
                      key={`${assistant.name}-${idx}`}
                      className="px-2.5 py-2 rounded-lg bg-[#0E2242] border border-[#1B335C]"
                    >
                      {editingAssistantIdx === idx ? (
                        <div className="space-y-2">
                          <div className="flex items-center gap-2">
                            {editingAssistantPhoto ? (
                              <img
                                src={editingAssistantPhoto}
                                alt={editingAssistantVal || 'Assistant coach'}
                                className="w-9 h-9 rounded-full object-cover border border-[#F5C518]/60 shrink-0"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#071428] border border-[#1E3A6B] flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                                AC
                              </div>
                            )}
                            <input
                              value={editingAssistantVal}
                              onChange={(e) => setEditingAssistantVal(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  saveEditedAssistant(idx);
                                } else if (e.key === 'Escape') {
                                  setEditingAssistantIdx(null);
                                  setEditingAssistantVal('');
                                  setEditingAssistantPhoto('');
                                  setEditingAssistantBio('');
                                }
                              }}
                              aria-label="Edit assistant coach name"
                              className="flex-1 min-w-0 min-h-[32px] px-2 rounded bg-[#071428] border border-[#F5C518] text-xs text-white"
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              value={editingAssistantPhoto.startsWith('data:') ? 'Uploaded Assistant Photo' : editingAssistantPhoto}
                              onChange={(e) => setEditingAssistantPhoto(e.target.value)}
                              placeholder="Assistant photo URL (optional)"
                              className="flex-1 min-w-[120px] min-h-[30px] px-2 rounded bg-[#071428] border border-[#1E3A6B] text-[11px] text-white"
                            />
                            <button
                              type="button"
                              onClick={() => setPickerTarget('assistant_edit')}
                              className="min-h-[30px] px-2 rounded bg-[#15315E] hover:bg-[#1D6FF2] text-white text-[11px] font-semibold inline-flex items-center gap-1 shrink-0"
                            >
                              <ImageIcon className="w-3 h-3" />
                              Library
                            </button>
                            <label className="min-h-[30px] px-2 rounded bg-[#15315E] hover:bg-[#1D407A] text-white text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0">
                              <Upload className="w-3 h-3" />
                              File
                              <input
                                type="file"
                                accept="image/png,image/jpeg,image/webp"
                                onChange={(e) => handleAssistantPhotoUpload(e.target.files?.[0], 'edit')}
                                className="hidden"
                              />
                            </label>
                            {editingAssistantPhoto && (
                              <button
                                type="button"
                                onClick={() => setEditingAssistantPhoto('')}
                                aria-label="Remove assistant photo"
                                className="min-h-[30px] px-1.5 rounded bg-red-950/60 hover:bg-red-900 border border-red-800/60 text-red-200 shrink-0"
                              >
                                <X className="w-3 h-3" />
                              </button>
                            )}
                          </div>
                          <textarea
                            rows={2}
                            maxLength={500}
                            value={editingAssistantBio}
                            onChange={(e) => setEditingAssistantBio(e.target.value)}
                            placeholder="Assistant coach bio..."
                            className="w-full p-2 rounded bg-[#071428] border border-[#1E3A6B] text-[11px] text-white"
                          />
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => saveEditedAssistant(idx)}
                              aria-label="Save assistant coach"
                              className="px-2.5 py-1 rounded bg-emerald-700 hover:bg-emerald-600 text-white text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <Check className="w-3.5 h-3.5" />
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAssistantIdx(null);
                                setEditingAssistantVal('');
                                setEditingAssistantPhoto('');
                                setEditingAssistantBio('');
                              }}
                              aria-label="Cancel edit assistant coach"
                              className="px-2.5 py-1 rounded bg-[#15315E] hover:bg-[#1D407A] text-slate-200 text-[11px] font-semibold inline-flex items-center gap-1"
                            >
                              <X className="w-3.5 h-3.5" />
                              Cancel
                            </button>
                          </div>
                        </div>
                      ) : (
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2.5 min-w-0">
                            {assistant.photoUrl ? (
                              <img
                                src={assistant.photoUrl}
                                alt={assistant.name}
                                className="w-9 h-9 rounded-full object-cover border border-[#F5C518]/50 shrink-0"
                                referrerPolicy="no-referrer"
                              />
                            ) : (
                              <div className="w-9 h-9 rounded-full bg-[#071428] border border-[#1E3A6B] flex items-center justify-center text-[10px] font-bold text-slate-400 shrink-0">
                                AC
                              </div>
                            )}
                            <div className="min-w-0">
                              <p className="text-xs font-semibold text-slate-100 truncate">
                                {assistant.name}
                              </p>
                              {assistant.bio ? (
                                <p className="text-[11px] text-slate-300/90 mt-0.5 line-clamp-2">
                                  {assistant.bio}
                                </p>
                              ) : (
                                <p className="text-[10px] text-slate-500 mt-0.5">No bio added</p>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingAssistantIdx(idx);
                                setEditingAssistantVal(assistant.name);
                                setEditingAssistantPhoto(assistant.photoUrl || '');
                                setEditingAssistantBio(assistant.bio || '');
                              }}
                              aria-label={`Edit ${assistant.name}`}
                              className="p-1.5 rounded bg-[#15315E] hover:bg-[#1D407A] text-slate-200"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setAssistantProfiles((prev) => prev.filter((_, i) => i !== idx));
                                if (editingAssistantIdx === idx) {
                                  setEditingAssistantIdx(null);
                                  setEditingAssistantVal('');
                                  setEditingAssistantPhoto('');
                                  setEditingAssistantBio('');
                                }
                              }}
                              aria-label={`Remove ${assistant.name}`}
                              className="p-1.5 rounded bg-red-950/60 hover:bg-red-900 border border-red-800/60 text-red-200"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Club Description</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Brief history and playing philosophy..."
                className="w-full p-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Primary Color</label>
                <input
                  type="color"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#071428] border border-[#1E3A6B] p-1 cursor-pointer"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Secondary Color</label>
                <input
                  type="color"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="w-full h-10 rounded-lg bg-[#071428] border border-[#1E3A6B] p-1 cursor-pointer"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Team Badge (Media Library, Upload, or URL)</label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  value={badgeUrl.startsWith('data:') ? 'Uploaded Badge Image' : badgeUrl}
                  onChange={(e) => setBadgeUrl(e.target.value)}
                  placeholder="https://... or choose asset"
                  className="flex-1 min-w-[140px] min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget('badge')}
                  className="min-h-[42px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <ImageIcon className="w-4 h-4" />
                  Library
                </button>
                <label className="min-h-[42px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0">
                  <Upload className="w-4 h-4" />
                  File
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => handleBadgeUpload(e.target.files?.[0])}
                    className="hidden"
                  />
                </label>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Team Squad Photograph (Optional)</label>
              <div className="flex items-center gap-2">
                <input
                  value={teamPhotoUrl}
                  onChange={(e) => setTeamPhotoUrl(e.target.value)}
                  placeholder="Select squad photo from Media Library..."
                  className="flex-1 min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setPickerTarget('photo')}
                  className="min-h-[42px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1.5 shrink-0"
                >
                  <ImageIcon className="w-4 h-4" />
                  Select Photo
                </button>
              </div>
              {teamPhotoUrl && (
                <img
                  src={teamPhotoUrl}
                  alt="Club photograph preview"
                  className="mt-2 h-24 w-full object-cover rounded-lg border border-[#1E3A6B]"
                />
              )}
            </div>

            <button
              type="submit"
              disabled={busy}
              className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-semibold flex items-center justify-center gap-2 disabled:opacity-60"
            >
              <Plus className="w-4 h-4" />
              {editingTeam ? 'Save Team Changes' : 'Register Club'}
            </button>
          </form>
        )}

        {/* Squad Registration + Teams List */}
        <div className={`${canCreateOrToggle || editingTeam ? 'lg:col-span-7' : 'lg:col-span-12'} space-y-5`}>
          {/* Quick Player Registration */}
          <form
            onSubmit={handleAddPlayer}
            className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 space-y-3"
          >
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#F5C518]" />
              <h3 className="font-display text-lg font-bold text-white">Register Squad Player</h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-5 gap-2.5">
              <select
                value={playerTeamId || teams[0]?.id || ''}
                onChange={(e) => setPlayerTeamId(Number(e.target.value))}
                className="sm:col-span-2 min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              <input
                required
                value={playerName}
                onChange={(e) => setPlayerName(e.target.value)}
                placeholder="Player full name"
                className="sm:col-span-2 min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
              <input
                type="number"
                min={1}
                max={99}
                value={shirtNumber}
                onChange={(e) => setShirtNumber(e.target.value)}
                placeholder="No."
                className="min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="GK">Goalkeeper (GK)</option>
                <option value="DEF">Defender (DEF)</option>
                <option value="MID">Midfielder (MID)</option>
                <option value="FWD">Forward (FWD)</option>
              </select>
              <input
                value={nationality}
                onChange={(e) => setNationality(e.target.value)}
                placeholder="Nationality"
                className="min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
              <button
                type="submit"
                disabled={busy || teams.length === 0}
                className="col-span-2 sm:col-span-1 min-h-[42px] rounded-lg bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-semibold"
              >
                Add Player
              </button>
            </div>
          </form>

          {/* Registered Clubs List */}
          <div className="flex items-center justify-between">
            <h3 className="font-display text-lg font-bold text-white">
              Registered Clubs ({teams.filter((t) => (showArchivedClubs ? true : !t.isArchived)).length})
            </h3>
            {canCreateOrToggle && (
              <label className="flex items-center gap-1.5 text-xs text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={showArchivedClubs}
                  onChange={(e) => setShowArchivedClubs(e.target.checked)}
                />
                <span>Show Archived Clubs ({teams.filter((t) => t.isArchived).length})</span>
              </label>
            )}
          </div>

          <div className="space-y-3">
            {teams
              .filter((t) => (showArchivedClubs ? true : !t.isArchived))
              .map((t) => (
              <div
                key={t.id}
                className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <TeamBadge
                      name={t.name}
                      shortName={t.shortName}
                      badgeUrl={t.badgeUrl}
                      primaryColor={t.primaryColor}
                      secondaryColor={t.secondaryColor}
                      size={44}
                    />
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="font-bold text-white truncate">{t.name}</h3>
                        <span
                          className={`text-[11px] font-semibold ${
                            t.isArchived
                              ? 'text-amber-400'
                              : t.isActive
                                ? 'text-emerald-400'
                                : 'text-red-400'
                          }`}
                        >
                          {t.isArchived ? 'Archived' : t.isActive ? 'Active' : 'Deactivated'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 text-xs text-slate-400 mt-0.5">
                        {t.managerPhotoUrl && (
                          <img
                            src={t.managerPhotoUrl}
                            alt={t.managerName || 'Head Coach'}
                            className="w-5 h-5 rounded-full object-cover border border-[#F5C518]/50 shrink-0"
                            referrerPolicy="no-referrer"
                          />
                        )}
                        <span className="truncate">
                          Head Coach: {t.managerName || 'TBA'} · {t.players.filter((p) => p.isActive).length} Squad Players
                        </span>
                      </div>
                      {t.assistantManagers && t.assistantManagers.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 mt-1">
                          {(t.assistantManagerProfiles && t.assistantManagerProfiles.length > 0
                            ? t.assistantManagerProfiles
                            : t.assistantManagers.map((n) => ({ name: n, photoUrl: '', bio: '' }))
                          ).map((asst, i) => (
                            <span
                              key={`${asst.name}-${i}`}
                              title={asst.bio || asst.name}
                              className="inline-flex items-center gap-1 text-[11px] text-slate-300 bg-[#071428] border border-[#1E3A6B] rounded-full px-1.5 py-0.5"
                            >
                              {asst.photoUrl && (
                                <img
                                  src={asst.photoUrl}
                                  alt={asst.name}
                                  className="w-4 h-4 rounded-full object-cover shrink-0"
                                  referrerPolicy="no-referrer"
                                />
                              )}
                              <span className="truncate max-w-[140px]">{asst.name}</span>
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(t)}
                      className="min-h-[38px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                    >
                      Edit
                    </button>
                    {canCreateOrToggle && (
                      <>
                        {t.isArchived ? (
                          <button
                            type="button"
                            onClick={() => handleRestoreTeam(t)}
                            className="min-h-[38px] px-3 rounded-lg bg-emerald-950/70 border border-emerald-600 text-emerald-200 hover:bg-emerald-900 text-xs font-semibold inline-flex items-center gap-1"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                            Restore
                          </button>
                        ) : (
                          <>
                            <button
                              type="button"
                              onClick={() => handleToggleActive(t)}
                              title={t.isActive ? 'Deactivate club' : 'Activate club'}
                              className="min-h-[38px] px-3 rounded-lg bg-[#091833] border border-[#1E3A6B] hover:border-[#F5C518] text-xs font-semibold text-slate-200 inline-flex items-center gap-1"
                            >
                              <Power className="w-3.5 h-3.5" />
                              {t.isActive ? 'Deactivate' : 'Activate'}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleArchiveTeam(t)}
                              title="Archive club"
                              className="min-h-[38px] px-3 rounded-lg bg-[#091833] border border-[#1E3A6B] hover:border-amber-400 text-xs font-semibold text-amber-300 inline-flex items-center gap-1"
                            >
                              <Archive className="w-3.5 h-3.5" />
                              Archive
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() =>
                            setConfirmDeleteTeamId(confirmDeleteTeamId === t.id ? null : t.id)
                          }
                          className="min-h-[38px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 inline-flex items-center gap-1 text-xs font-semibold"
                          title="Delete club permanently"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          Delete
                        </button>
                      </>
                    )}
                  </div>
                </div>

                {confirmDeleteTeamId === t.id && (
                  <div className="bg-red-950/60 border border-red-700 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <p className="text-red-100">
                      Permanently delete <strong>{t.name}</strong>?{' '}
                      {t.hasHistoricalMatches
                        ? 'This will remove its scheduled/played fixtures and recalculate season standings.'
                        : 'This removes the club and its squad permanently.'}
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeleteTeam(t)}
                        className="min-h-[34px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold"
                      >
                        Confirm Delete
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteTeamId(null)}
                        className="min-h-[34px] px-3 rounded-lg bg-[#091833] text-slate-200"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                )}

                {t.players.filter((p) => p.isActive).length > 0 && (
                  <div className="pt-2 border-t border-[#18315A] flex flex-wrap gap-2">
                    {t.players
                      .filter((p) => p.isActive)
                      .map((p) => (
                        <div
                          key={p.id}
                          className="bg-[#091833] border border-[#1B335C] rounded-lg px-2.5 py-1 text-xs flex items-center gap-2"
                        >
                          <span className="font-mono-tabular text-[#F5C518] font-bold">
                            #{p.shirtNumber ?? '-'}
                          </span>
                          <span className="text-white">{p.fullName}</span>
                          <span className="text-slate-400">{p.position}</span>
                          {confirmDeletePlayerId === p.id ? (
                            <span className="inline-flex items-center gap-1 ml-1">
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleDeletePlayer(p.id, p.fullName)}
                                className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-red-600 text-white"
                              >
                                Delete
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeletePlayerId(null)}
                                className="text-[10px] text-slate-300 hover:text-white"
                              >
                                No
                              </button>
                            </span>
                          ) : (
                            <button
                              type="button"
                              onClick={() => setConfirmDeletePlayerId(p.id)}
                              className="text-slate-400 hover:text-red-400 ml-1"
                              title="Delete player"
                            >
                              ×
                            </button>
                          )}
                        </div>
                      ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <MediaPickerModal
        open={Boolean(pickerTarget)}
        title={
          pickerTarget === 'badge'
            ? 'Select or Upload Team Badge'
            : pickerTarget === 'manager'
              ? 'Select or Upload Manager Profile Picture'
              : pickerTarget === 'assistant_draft' || pickerTarget === 'assistant_edit'
                ? 'Select or Upload Assistant Coach Picture'
                : 'Select or Upload Club Photograph'
        }
        defaultCategory={pickerTarget === 'badge' ? 'team_badges' : 'team_photos'}
        allowedMediaTypes={['image']}
        cropAspectRatio={pickerTarget === 'photo' ? 16 / 9 : 1}
        onClose={() => setPickerTarget(null)}
        onSelect={(asset) => {
          if (pickerTarget === 'badge') setBadgeUrl(asset.url);
          if (pickerTarget === 'photo') setTeamPhotoUrl(asset.url);
          if (pickerTarget === 'manager') setManagerPhotoUrl(asset.url);
          if (pickerTarget === 'assistant_draft') setAssistantDraftPhoto(asset.url);
          if (pickerTarget === 'assistant_edit') setEditingAssistantPhoto(asset.url);
        }}
      />
    </div>
  );
}

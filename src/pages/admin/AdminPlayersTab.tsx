import { useState, type FormEvent } from 'react';
import {
  Archive,
  ArrowRightLeft,
  Award,
  CheckCircle2,
  Crop,
  Edit3,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { uploadMediaWithProgress } from '../../lib/mediaUpload.ts';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import { CountryFlag } from '../../components/CountryFlag.tsx';
import { CountrySelect } from '../../components/CountrySelect.tsx';
import { ImageCropModal } from '../../components/ImageCropModal.tsx';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type {
  PlayerItem,
  PlayerTransferItem,
  RoleName,
  Season,
  TeamDetail,
} from '../../types/league.ts';
import { comparePlayersByPosition, normalizePlayerPosition, PLAYER_POSITIONS } from '../../utils/matchHelpers.ts';

export interface AdminPlayerRecord extends PlayerItem {
  transfers: PlayerTransferItem[];
}

interface AdminPlayersTabProps {
  players: AdminPlayerRecord[];
  teams: TeamDetail[];
  seasons: Season[];
  activeSeasonId: number | null;
  roleName: RoleName;
  onRefresh: () => void;
}

export function AdminPlayersTab({
  players,
  teams,
  seasons,
  activeSeasonId,
  roleName,
  onRefresh,
}: AdminPlayersTabProps) {
  const canTransfer = roleName === 'SUPER_ADMIN' || roleName === 'LEAGUE_ADMIN';
  const activeClubs = teams.filter((t) => !t.isArchived);

  const [editingPlayer, setEditingPlayer] = useState<AdminPlayerRecord | null>(null);
  const [teamId, setTeamId] = useState<number>(activeClubs[0]?.id ?? 0);
  const [fullName, setFullName] = useState('');
  const [jerseyName, setJerseyName] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [shirtNumber, setShirtNumber] = useState('');
  const [position, setPosition] = useState<string>('Centre Forward');
  const [nationality, setNationality] = useState('Uganda');
  const [biography, setBiography] = useState('');
  const [awardsSummary, setAwardsSummary] = useState('');
  const [appearances, setAppearances] = useState('0');

  const [search, setSearch] = useState('');
  const [teamFilter, setTeamFilter] = useState<string>('all');
  const [showArchived, setShowArchived] = useState(false);

  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);
  const [uploadPct, setUploadPct] = useState<number | null>(null);

  // Transfer Modal state
  const [transferPlayer, setTransferPlayer] = useState<AdminPlayerRecord | null>(null);
  const [toTeamId, setToTeamId] = useState<number>(0);
  const [transferSeasonId, setTransferSeasonId] = useState<string>(activeSeasonId ? String(activeSeasonId) : '');
  const [transferDate, setTransferDate] = useState(new Date().toISOString().slice(0, 10));
  const [transferType, setTransferType] = useState<'Permanent' | 'Free' | 'Loan'>('Permanent');
  const [loanEndDate, setLoanEndDate] = useState('');
  const [loanEndSeasonId, setLoanEndSeasonId] = useState('');
  const [newShirtNumber, setNewShirtNumber] = useState('');
  const [transferNotes, setTransferNotes] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const resetForm = () => {
    setEditingPlayer(null);
    setTeamId(activeClubs[0]?.id ?? 0);
    setFullName('');
    setJerseyName('');
    setPhotoUrl('');
    setShirtNumber('');
    setPosition('Centre Forward');
    setNationality('Uganda');
    setBiography('');
    setAwardsSummary('');
    setAppearances('0');
  };

  const startEdit = (p: AdminPlayerRecord) => {
    setEditingPlayer(p);
    setTeamId(p.teamId);
    setFullName(p.fullName);
    setJerseyName(p.jerseyName || '');
    setPhotoUrl(p.photoUrl || '');
    setShirtNumber(p.shirtNumber ? String(p.shirtNumber) : '');
    setPosition(normalizePlayerPosition(p.position));
    setNationality(p.nationality || 'Uganda');
    setBiography(p.biography || '');
    setAwardsSummary(p.awardsSummary || '');
    setAppearances(String(p.appearances ?? 0));
    setFeedback(null);
  };

  const uploadCroppedPortrait = async (blob: Blob, fileName: string) => {
    setUploadPct(10);
    setFeedback(null);
    try {
      const asset = await uploadMediaWithProgress(blob, {
        fileName,
        title: `${fullName || 'Player'} Portrait`,
        category: 'player_photos',
        onProgress: (pct) => setUploadPct(pct),
      });
      setPhotoUrl(asset.url);
      setUploadPct(null);
      setFeedback({ type: 'ok', text: 'Player portrait cropped and uploaded.' });
    } catch (err: unknown) {
      setUploadPct(null);
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Portrait upload failed.' });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const resolvedTeamId = teamId || activeClubs[0]?.id;
    if (!resolvedTeamId && !editingPlayer) {
      setFeedback({ type: 'err', text: 'Select a valid club first.' });
      return;
    }

    setBusy(true);
    setFeedback(null);
    try {
      const payload = {
        teamId: resolvedTeamId,
        fullName,
        jerseyName,
        photoUrl,
        shirtNumber: shirtNumber ? Number(shirtNumber) : null,
        position,
        nationality,
        biography,
        awardsSummary,
        appearances: appearances ? Number(appearances) : 0,
      };
      const res = editingPlayer
        ? await authFetch(`/api/admin/players/${editingPlayer.id}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await authFetch('/api/admin/players', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save player.');

      setFeedback({
        type: 'ok',
        text: editingPlayer
          ? `Updated profile for ${fullName}.`
          : `Registered ${fullName} and synchronized public player profile.`,
      });
      resetForm();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Player save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleTogglePlayerStatus = async (p: AdminPlayerRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/players/${p.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ isActive: !p.isActive }),
      });
      if (!res.ok) throw new Error('Failed to update player status.');
      setFeedback({
        type: 'ok',
        text: `${p.fullName} is now ${!p.isActive ? 'active in squad' : 'archived'}.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Status update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeletePlayer = async (p: AdminPlayerRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/players/${p.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete player.');
      setConfirmDeleteId(null);
      if (editingPlayer?.id === p.id) resetForm();
      setFeedback({ type: 'ok', text: `Permanently deleted ${p.fullName} from squad records.` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  const openTransfer = (p: AdminPlayerRecord) => {
    const dest = activeClubs.find((t) => t.id !== p.teamId)?.id ?? 0;
    setTransferPlayer(p);
    setToTeamId(dest);
    setTransferType('Permanent');
    setLoanEndDate('');
    setLoanEndSeasonId('');
    setNewShirtNumber(p.shirtNumber ? String(p.shirtNumber) : '');
    setTransferNotes('');
  };

  const handleTransferSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!transferPlayer || !toTeamId) return;
    if (transferType === 'Loan' && loanEndDate && loanEndDate < transferDate) {
      setFeedback({ type: 'err', text: 'Loan spell end date cannot be earlier than the transfer date.' });
      return;
    }
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/players/${transferPlayer.id}/transfer`, {
        method: 'POST',
        body: JSON.stringify({
          toTeamId,
          seasonId: transferSeasonId ? Number(transferSeasonId) : activeSeasonId,
          transferDate,
          transferType,
          loanEndDate: transferType === 'Loan' && loanEndDate ? loanEndDate : undefined,
          loanEndSeasonId:
            transferType === 'Loan' && loanEndSeasonId ? Number(loanEndSeasonId) : undefined,
          newShirtNumber: newShirtNumber ? Number(newShirtNumber) : undefined,
          notes: transferNotes,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Transfer failed.');
      const loanNote =
        transferType === 'Loan' && (loanEndDate || loanEndSeasonId)
          ? ' Auto-return scheduled for end of loan spell.'
          : '';
      setFeedback({
        type: 'ok',
        text: `Transferred ${transferPlayer.fullName} and published official transfer news with player photo & caption.${loanNote}`,
      });
      setTransferPlayer(null);
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Transfer failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleRecallLoan = async (player: AdminPlayerRecord) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/players/${player.id}/return-loan`, {
        method: 'POST',
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to recall player from loan.');
      setFeedback({
        type: 'ok',
        text: `${player.fullName} has returned to his parent club and Loan Return news was published.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to recall player.' });
    } finally {
      setBusy(false);
    }
  };

  const filtered = players.filter((p) => {
    if (!showArchived && !p.isActive) return false;
    if (teamFilter !== 'all' && p.teamId !== Number(teamFilter)) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (
        !p.fullName.toLowerCase().includes(q) &&
        !(p.jerseyName || '').toLowerCase().includes(q) &&
        !(p.teamName || '').toLowerCase().includes(q) &&
        !p.nationality.toLowerCase().includes(q)
      ) {
        return false;
      }
    }
    return true;
  }).sort(comparePlayersByPosition);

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
        {/* Player Registration & Profile Editor */}
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <Users className="w-5 h-5 text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-[#F5C518]">
                {editingPlayer ? `Edit ${editingPlayer.fullName}` : 'Register Squad Player'}
              </h2>
            </div>
            {editingPlayer && (
              <button
                type="button"
                onClick={resetForm}
                className="text-xs text-slate-300 hover:text-white underline"
              >
                Cancel Edit
              </button>
            )}
          </div>

          {/* Portrait Upload + Cropper */}
          <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3.5 flex items-center gap-4">
            <div className="w-16 h-16 rounded-xl bg-[#071428] border border-[#1E3A6B] overflow-hidden flex items-center justify-center shrink-0">
              {photoUrl ? (
                <img src={photoUrl} alt="Player portrait" className="w-full h-full object-cover" />
              ) : (
                <Users className="w-6 h-6 text-slate-500" />
              )}
            </div>
            <div className="flex-1 min-w-0 space-y-2">
              <p className="text-xs font-bold text-white">Player Photograph</p>
              <div className="flex flex-wrap items-center gap-2">
                <label className="min-h-[34px] px-3 rounded-lg bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer">
                  <Crop className="w-3.5 h-3.5" />
                  Upload & Crop
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) setPendingCropFile(f);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => setMediaPickerOpen(true)}
                  className="min-h-[34px] px-3 rounded-lg bg-[#15315E] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" /> Media Library
                </button>
                {photoUrl && (
                  <button
                    type="button"
                    onClick={() => setPhotoUrl('')}
                    className="min-h-[34px] px-2.5 rounded-lg bg-red-950/60 text-red-200 text-xs"
                  >
                    Remove
                  </button>
                )}
              </div>
              {uploadPct !== null && (
                <div className="h-1.5 rounded-full bg-[#071428] overflow-hidden">
                  <div className="h-full bg-[#16A34A]" style={{ width: `${uploadPct}%` }} />
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Full Name *</label>
              <input
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="e.g. Ivan Ssemakula"
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Jersey No.</label>
              <input
                type="number"
                min={1}
                max={99}
                value={shirtNumber}
                onChange={(e) => setShirtNumber(e.target.value)}
                placeholder="9"
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">
              Jersey Name / Display Nickname
            </label>
            <input
              value={jerseyName}
              onChange={(e) => setJerseyName(e.target.value)}
              placeholder="Optional kit back name (e.g. SSEMAKULA)"
              maxLength={40}
              className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="sm:col-span-2">
              <label className="block text-xs text-slate-300 mb-1">Club Affiliation *</label>
              <select
                disabled={Boolean(editingPlayer)}
                value={teamId || activeClubs[0]?.id || ''}
                onChange={(e) => setTeamId(Number(e.target.value))}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white disabled:opacity-60"
              >
                {activeClubs.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </select>
              {editingPlayer && (
                <p className="text-[10px] text-slate-400 mt-1">
                  Use the Transfer button on the player card to move clubs cleanly.
                </p>
              )}
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Position *</label>
              <select
                value={position}
                onChange={(e) => setPosition(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                {PLAYER_POSITIONS.map((pos) => (
                  <option key={pos} value={pos}>
                    {pos}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Nationality</label>
              <CountrySelect
                value={nationality}
                onChange={setNationality}
                placeholder="Select country..."
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Recorded Appearances</label>
              <input
                type="number"
                min={0}
                value={appearances}
                onChange={(e) => setAppearances(e.target.value)}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Biography & Playing Style</label>
            <textarea
              rows={3}
              value={biography}
              onChange={(e) => setBiography(e.target.value)}
              placeholder="Player career background, strengths, and club role..."
              className="w-full p-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Player Awards & Honours</label>
            <input
              value={awardsSummary}
              onChange={(e) => setAwardsSummary(e.target.value)}
              placeholder="e.g. Golden Boot 2025, Player of the Month Nov"
              className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60"
          >
            <Plus className="w-4 h-4" />
            {editingPlayer ? 'Save Player Profile' : 'Register Player'}
          </button>
        </form>

        {/* Players Directory & Transfers */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search player name, club, or nationality..."
                className="w-full min-h-[40px] pl-9 pr-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>
            <select
              value={teamFilter}
              onChange={(e) => setTeamFilter(e.target.value)}
              className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
            >
              <option value="all">All Clubs</option>
              {teams.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
            <label className="flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={showArchived}
                onChange={(e) => setShowArchived(e.target.checked)}
              />
              <span>Show Archived</span>
            </label>
          </div>

          <div className="space-y-3">
            {filtered.map((p) => (
              <div
                key={p.id}
                className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 space-y-3"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {p.photoUrl ? (
                      <img
                        src={p.photoUrl}
                        alt={p.fullName}
                        className="w-12 h-12 rounded-xl object-cover border border-[#1E3A6B] shrink-0"
                      />
                    ) : (
                      <TeamBadge
                        name={p.teamName || 'Club'}
                        shortName={p.teamShortName}
                        badgeUrl={p.teamBadgeUrl}
                        primaryColor={p.teamPrimaryColor}
                        secondaryColor={p.teamSecondaryColor}
                        size={44}
                      />
                    )}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="font-mono-tabular text-xs font-extrabold text-[#F5C518]">
                          #{p.shirtNumber ?? '-'}
                        </span>
                        <h3 className="font-bold text-white truncate">{p.fullName}</h3>
                        {p.jerseyName && (
                          <span className="px-1.5 py-0.5 rounded bg-[#071428] border border-[#1E3A6B] text-[10px] font-bold text-[#60A5FA]">
                            Kit: {p.jerseyName}
                          </span>
                        )}
                        {!p.isActive && (
                          <span className="text-[10px] font-bold text-red-400">ARCHIVED</span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300 flex items-center gap-1.5 flex-wrap">
                        <span>{p.teamName} · {normalizePlayerPosition(p.position)} ·</span>
                        <span className="inline-flex items-center gap-1">
                          <CountryFlag country={p.nationality} size="xs" />
                          <span>{p.nationality}</span>
                        </span>
                      </p>
                      {p.awardsSummary && (
                        <p className="text-[11px] text-[#F5C518] inline-flex items-center gap-1 mt-0.5">
                          <Award className="w-3 h-3 shrink-0" />
                          {p.awardsSummary}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => startEdit(p)}
                      className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1"
                    >
                      <Edit3 className="w-3.5 h-3.5" /> Edit
                    </button>
                    {canTransfer && (
                      <button
                        type="button"
                        onClick={() => openTransfer(p)}
                        className="min-h-[36px] px-3 rounded-lg bg-[#091833] border border-[#1E3A6B] hover:border-[#F5C518] text-xs font-semibold text-[#F5C518] inline-flex items-center gap-1"
                      >
                        <ArrowRightLeft className="w-3.5 h-3.5" /> Transfer
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleTogglePlayerStatus(p)}
                      title={p.isActive ? 'Archive player' : 'Restore player'}
                      className={`min-h-[36px] px-2.5 rounded-lg border text-xs inline-flex items-center gap-1 ${
                        p.isActive
                          ? 'bg-[#091833] border-[#1E3A6B] text-amber-300 hover:border-amber-400'
                          : 'bg-emerald-950/60 border-emerald-700 text-emerald-200'
                      }`}
                    >
                      {p.isActive ? <Archive className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setConfirmDeleteId(confirmDeleteId === p.id ? null : p.id)}
                      title="Delete player permanently"
                      className="min-h-[36px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 text-xs inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {confirmDeleteId === p.id && (
                  <div className="bg-red-950/60 border border-red-700 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="text-red-100">
                      Permanently delete <strong>{p.fullName}</strong>?
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleDeletePlayer(p)}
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

                {/* Stats Strip */}
                <div className="grid grid-cols-6 gap-2 bg-[#091833] border border-[#172D52] rounded-xl p-2 text-center">
                  {[
                    { label: 'Apps', val: p.appearances },
                    { label: 'Goals', val: p.goals },
                    { label: 'Assists', val: p.assists },
                    { label: 'YC', val: p.yellowCards },
                    { label: 'RC', val: p.redCards },
                    { label: 'MOTM', val: p.motmAwards },
                  ].map((s) => (
                    <div key={s.label}>
                      <p className="text-[10px] text-slate-400">{s.label}</p>
                      <p className="font-mono-tabular text-xs sm:text-sm font-bold text-white">
                        {s.val}
                      </p>
                    </div>
                  ))}
                </div>

                {/* Historical Transfers */}
                {p.transfers && p.transfers.length > 0 && (
                  <div className="text-[11px] text-slate-300 space-y-1.5 pt-1">
                    <p className="font-semibold text-[#60A5FA]">Transfer History:</p>
                    {p.transfers.map((tr) => {
                      const isActiveLoan =
                        tr.transferType === 'Loan' && tr.loanReturnStatus === 'active';
                      const spellEndsText = [
                        tr.loanEndDate ? `on ${tr.loanEndDate}` : '',
                        tr.loanEndSeasonName ? `after ${tr.loanEndSeasonName}` : '',
                      ]
                        .filter(Boolean)
                        .join(' or ');
                      return (
                        <div
                          key={tr.id}
                          className="flex flex-wrap items-center justify-between gap-2 text-slate-400"
                        >
                          <p>
                            {tr.transferDate}: {tr.fromTeamName} →{' '}
                            <span className="text-white font-semibold">{tr.toTeamName}</span> ({tr.transferType})
                            {tr.transferType === 'Loan' && spellEndsText && (
                              <span
                                className={`ml-1.5 ${
                                  isActiveLoan ? 'text-amber-300 font-semibold' : 'text-emerald-300'
                                }`}
                              >
                                · {isActiveLoan ? `Active loan (returns ${spellEndsText})` : `Returned`}
                              </span>
                            )}
                          </p>
                          {isActiveLoan && canTransfer && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void handleRecallLoan(p)}
                              className="px-2 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/30 border border-amber-400/50 text-amber-200 text-[10px] font-semibold inline-flex items-center gap-1 disabled:opacity-50"
                            >
                              <RotateCcw className="w-3 h-3" />
                              Return Now
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-8 text-center text-sm text-slate-300">
                No players match your filter.
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Transfer Player Modal */}
      {transferPlayer && (
        <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
          <form
            onSubmit={handleTransferSubmit}
            className="w-full max-w-md bg-[#0E2242] border border-[#1E3A6B] rounded-2xl overflow-hidden shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-[#1B335C] flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ArrowRightLeft className="w-4 h-4 text-[#F5C518]" />
                <h3 className="font-display text-lg font-bold text-white">
                  Transfer {transferPlayer.fullName}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTransferPlayer(null)}
                className="p-1.5 rounded-lg text-slate-300 hover:bg-[#15315E]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3.5">
              <p className="text-xs text-slate-300">
                Current club: <strong className="text-white">{transferPlayer.teamName}</strong>. All historical goals, cards, and match events remain preserved in the archive.
              </p>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Destination Club *</label>
                <select
                  required
                  value={toTeamId}
                  onChange={(e) => setToTeamId(Number(e.target.value))}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                >
                  {activeClubs
                    .filter((c) => c.id !== transferPlayer.teamId)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                </select>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Transfer Date</label>
                  <input
                    type="date"
                    value={transferDate}
                    onChange={(e) => setTransferDate(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Transfer Type</label>
                  <select
                    value={transferType}
                    onChange={(e) => setTransferType(e.target.value as typeof transferType)}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  >
                    <option value="Permanent">Permanent</option>
                    <option value="Free">Free Transfer</option>
                    <option value="Loan">Loan</option>
                  </select>
                </div>
              </div>

              {transferType === 'Loan' && (
                <div className="rounded-xl bg-[#071428]/80 border border-amber-500/40 p-3 space-y-2.5">
                  <div>
                    <p className="text-xs font-bold text-[#F5C518]">Loan Spell End (Auto-Return)</p>
                    <p className="text-[11px] text-slate-300 mt-0.5">
                      Set a return date, an end-of-season target, or both. The player will automatically transfer back to{' '}
                      <strong className="text-white">{transferPlayer.teamName}</strong> when the period ends.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">Return Date</label>
                      <input
                        type="date"
                        min={transferDate}
                        value={loanEndDate}
                        onChange={(e) => setLoanEndDate(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0E2242] border border-[#1E3A6B] text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-slate-300 mb-1">End After Season</label>
                      <select
                        value={loanEndSeasonId}
                        onChange={(e) => setLoanEndSeasonId(e.target.value)}
                        className="w-full min-h-[38px] px-2.5 rounded-lg bg-[#0E2242] border border-[#1E3A6B] text-xs text-white"
                      >
                        <option value="">None (date only)</option>
                        {seasons
                          .filter((s) => s.status !== 'closed' && s.status !== 'archived')
                          .map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name} ({s.status})
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>
                </div>
              )}

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Season</label>
                  <select
                    value={transferSeasonId}
                    onChange={(e) => setTransferSeasonId(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  >
                    {seasons.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">New Jersey No.</label>
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={newShirtNumber}
                    onChange={(e) => setNewShirtNumber(e.target.value)}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs text-slate-300 mb-1">Transfer Notes</label>
                <input
                  value={transferNotes}
                  onChange={(e) => setTransferNotes(e.target.value)}
                  placeholder="Optional window notes..."
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
              </div>

              <p className="text-[11px] text-slate-300 bg-[#091833] border border-[#1B335C] rounded-lg px-3 py-2">
                Publishing this move automatically posts official <strong className="text-[#F5C518]">Transfer News</strong> with{' '}
                {transferPlayer.photoUrl ? "the player's photo and a generated caption." : 'a generated headline and caption.'}
              </p>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setTransferPlayer(null)}
                  className="min-h-[40px] px-4 rounded-xl bg-[#071428] border border-[#1E3A6B] text-xs text-slate-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busy || !toTeamId}
                  className="min-h-[40px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-4 h-4" /> Confirm Transfer
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      <ImageCropModal
        file={pendingCropFile}
        aspectRatio={1}
        title="Crop Player Portrait"
        onCancel={() => setPendingCropFile(null)}
        onComplete={(blob, fileName) => {
          setPendingCropFile(null);
          void uploadCroppedPortrait(blob, fileName);
        }}
      />

      <MediaPickerModal
        open={mediaPickerOpen}
        title="Select or Upload Player Photo"
        defaultCategory="player_photos"
        allowedMediaTypes={['image']}
        cropAspectRatio={1}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={(asset) => setPhotoUrl(asset.url)}
      />
    </div>
  );
}

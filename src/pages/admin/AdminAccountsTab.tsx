import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Activity, MailPlus, ShieldCheck, Trash2, XCircle } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type {
  AdminInvitationItem,
  AuthUserProfile,
  RoleName,
  TeamDetail,
} from '../../types/league.ts';
import { formatTimestamp } from '../../utils/format.ts';

interface ActivityLogRow {
  id: number;
  actorEmail: string;
  actorRole: string;
  action: string;
  entityType: string;
  summary: string;
  createdAt: string;
}

interface AdminAccountsTabProps {
  users: AuthUserProfile[];
  teams: TeamDetail[];
  logs: ActivityLogRow[];
  currentUserRole: RoleName;
  currentUserEmail?: string;
  onRefresh: () => void;
}

export function AdminAccountsTab({
  users,
  teams,
  logs,
  currentUserRole,
  currentUserEmail,
  onRefresh,
}: AdminAccountsTabProps) {
  const isSuperAdmin = currentUserRole === 'SUPER_ADMIN';
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'warn' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const [invitations, setInvitations] = useState<AdminInvitationItem[]>([]);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteName, setInviteName] = useState('');
  const [inviteRole, setInviteRole] = useState<RoleName>('LEAGUE_ADMIN');
  const [inviteTeamId, setInviteTeamId] = useState<string>('');

  const loadInvitations = useCallback(async () => {
    if (!isSuperAdmin) return;
    try {
      const res = await authFetch('/api/admin/invitations');
      if (!res.ok) return;
      const body = await res.json();
      setInvitations(Array.isArray(body.invitations) ? body.invitations : []);
    } catch {
      // Ignore background fetch error
    }
  }, [isSuperAdmin]);

  useEffect(() => {
    void loadInvitations();
  }, [loadInvitations]);

  const activeSuperAdminCount = users.filter(
    (u) => u.roleName === 'SUPER_ADMIN' && u.isActive
  ).length;

  const handleSendInvite = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: inviteEmail.trim(),
          displayName: inviteName.trim(),
          roleName: inviteRole,
          managedTeamId: inviteRole === 'TEAM_MANAGER' && inviteTeamId ? Number(inviteTeamId) : null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to create co-admin invitation.');

      setInviteEmail('');
      setInviteName('');
      setInviteRole('LEAGUE_ADMIN');
      setInviteTeamId('');

      if (body.emailSent) {
        setFeedback({
          type: 'ok',
          text:
            body.message ||
            'Unique random 6-digit verification code sent from itexleague@gmail.com.',
        });
      } else {
        setFeedback({
          type: 'warn',
          text:
            body.message ||
            'Invitation saved, but email delivery failed. Configure GMAIL_APP_PASSWORD (for itexleague@gmail.com) or RESEND_API_KEY in server secrets.',
        });
      }
      await loadInvitations();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Invitation failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleResendCode = async (inv: AdminInvitationItem) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch('/api/admin/invitations', {
        method: 'POST',
        body: JSON.stringify({
          email: inv.email,
          displayName: inv.displayName || '',
          roleName: inv.roleName,
          managedTeamId: inv.managedTeamId ?? null,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to send a new code.');
      setFeedback({
        type: body.emailSent ? 'ok' : 'warn',
        text:
          body.message ||
          (body.emailSent
            ? `New random 6-digit code sent to ${inv.email} from itexleague@gmail.com.`
            : `Fresh random code generated for ${inv.email}, but email delivery needs GMAIL_APP_PASSWORD or RESEND_API_KEY.`),
      });
      await loadInvitations();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Failed to resend code.' });
    } finally {
      setBusy(false);
    }
  };

  const revokeInvitation = async (inv: AdminInvitationItem) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/invitations/${inv.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to revoke invitation.');
      setFeedback({ type: 'ok', text: `Revoked pending invitation for ${inv.email}.` });
      await loadInvitations();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Revoke failed.' });
    } finally {
      setBusy(false);
    }
  };

  const updateAccount = async (userId: number, patch: Record<string, unknown>) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/users/${userId}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to update account.');
      setFeedback({ type: 'ok', text: 'Account permissions updated.' });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const deleteAccount = async (u: AuthUserProfile) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/users/${u.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete account.');
      setConfirmDeleteId(null);
      setFeedback({ type: 'ok', text: `Deleted account ${u.email}.` });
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
              : feedback.type === 'warn'
                ? 'bg-amber-950/70 border-amber-500 text-amber-100'
                : 'bg-red-950/60 border-red-600 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {isSuperAdmin && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1B335C] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <MailPlus className="w-5 h-5 text-[#F5C518]" />
              <div>
                <h2 className="font-display text-xl font-bold text-white">
                  Invite Co-Administrator
                </h2>
                <p className="text-xs text-slate-400">
                  Sends a unique random 6-digit code per invite from <span className="text-[#F5C518] font-semibold">itexleague@gmail.com</span> so a co-admin can register.
                </p>
              </div>
            </div>
            <span className="text-xs text-slate-400">15-Min Expiry</span>
          </div>

          <form onSubmit={handleSendInvite} className="p-5 grid grid-cols-1 sm:grid-cols-12 gap-3 items-end">
            <div className="sm:col-span-4">
              <label className="block text-xs text-slate-300 mb-1">Co-Admin Email *</label>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="coadmin@itexleague.org"
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>

            <div className="sm:col-span-3">
              <label className="block text-xs text-slate-300 mb-1">Full Name</label>
              <input
                value={inviteName}
                onChange={(e) => setInviteName(e.target.value)}
                placeholder="e.g. Sarah Namukasa"
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>

            <div className={inviteRole === 'TEAM_MANAGER' ? 'sm:col-span-2' : 'sm:col-span-3'}>
              <label className="block text-xs text-slate-300 mb-1">Admin Role *</label>
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as RoleName)}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-semibold"
              >
                <option value="LEAGUE_ADMIN">LEAGUE_ADMIN</option>
                <option value="EDITOR">EDITOR</option>
                <option value="TEAM_MANAGER">TEAM_MANAGER</option>
                <option value="SUPER_ADMIN">SUPER_ADMIN</option>
              </select>
            </div>

            {inviteRole === 'TEAM_MANAGER' && (
              <div className="sm:col-span-3">
                <label className="block text-xs text-slate-300 mb-1">Assigned Club</label>
                <select
                  value={inviteTeamId}
                  onChange={(e) => setInviteTeamId(e.target.value)}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                >
                  <option value="">Select Club...</option>
                  {teams.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className={inviteRole === 'TEAM_MANAGER' ? 'sm:col-span-12 flex justify-end' : 'sm:col-span-2'}>
              <button
                type="submit"
                disabled={busy}
                className="w-full sm:w-auto min-h-[40px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-bold inline-flex items-center justify-center gap-1.5 disabled:opacity-60"
              >
                <MailPlus className="w-3.5 h-3.5" />
                {busy ? 'Sending...' : 'Send Code'}
              </button>
            </div>
          </form>

          {invitations.length > 0 && (
            <div className="border-t border-[#172D52] divide-y divide-[#172D52]">
              {invitations.map((inv) => {
                const isExpired =
                  (inv.status === 'pending' || inv.status === 'verified') &&
                  new Date(inv.expiresAt).getTime() < Date.now();
                const displayStatus = isExpired ? 'expired' : inv.status;
                return (
                  <div
                    key={inv.id}
                    className="px-5 py-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {inv.email}
                        {inv.displayName ? ` (${inv.displayName})` : ''}
                      </p>
                      <p className="text-slate-400">
                        Role: <span className="text-[#F5C518] font-semibold">{inv.roleName}</span> ·
                        Invited by {inv.invitedByEmail} · Expires {formatTimestamp(inv.expiresAt)}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span
                        className={`px-2 py-0.5 rounded font-bold uppercase text-[10px] ${
                          displayStatus === 'accepted'
                            ? 'bg-emerald-950/70 border border-emerald-700 text-emerald-200'
                            : displayStatus === 'revoked' || displayStatus === 'expired'
                              ? 'bg-red-950/70 border border-red-800 text-red-200'
                              : 'bg-amber-950/70 border border-amber-600 text-amber-200'
                        }`}
                      >
                        {displayStatus}
                      </span>
                      {inv.status !== 'accepted' && inv.status !== 'revoked' && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleResendCode(inv)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-[#15315E] border border-[#2B579A] text-sky-100 hover:bg-[#1D407A] inline-flex items-center gap-1 text-[11px] font-semibold"
                        >
                          <MailPlus className="w-3 h-3" /> Send New Code
                        </button>
                      )}
                      {(inv.status === 'pending' || inv.status === 'verified') && !isExpired && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void revokeInvitation(inv)}
                          className="min-h-[30px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 inline-flex items-center gap-1 text-[11px] font-semibold"
                        >
                          <XCircle className="w-3 h-3" /> Revoke
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      )}

      {isSuperAdmin && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#1B335C] flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-5 h-5 text-[#F5C518]" />
              <h2 className="font-display text-xl font-bold text-white">
                Administrator &amp; Manager Accounts
              </h2>
            </div>
            <span className="text-xs text-slate-400">Super Admin Control</span>
          </div>

          <div className="divide-y divide-[#172D52]">
            {users.map((u) => {
              const isSelf = Boolean(currentUserEmail && u.email === currentUserEmail);
              const isLastSuper = u.roleName === 'SUPER_ADMIN' && activeSuperAdminCount <= 1;
              const cannotDelete = isSelf || isLastSuper;
              return (
                <div key={u.id} className="p-4 space-y-2.5">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-bold text-white truncate">
                        {u.displayName || u.email}
                        {isSelf && (
                          <span className="ml-2 text-[11px] font-semibold text-[#F5C518]">(You)</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-400 truncate">{u.email}</p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <select
                        aria-label={`Role for ${u.email}`}
                        disabled={busy}
                        value={u.roleName}
                        onChange={(e) => updateAccount(u.id, { roleName: e.target.value })}
                        className="min-h-[38px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white font-semibold"
                      >
                        <option value="SUPER_ADMIN">SUPER_ADMIN</option>
                        <option value="LEAGUE_ADMIN">LEAGUE_ADMIN</option>
                        <option value="EDITOR">EDITOR</option>
                        <option value="TEAM_MANAGER">TEAM_MANAGER</option>
                        <option value="VIEWER">VIEWER (No Admin)</option>
                      </select>

                      {u.roleName === 'TEAM_MANAGER' && (
                        <select
                          aria-label={`Managed Club for ${u.email}`}
                          disabled={busy}
                          value={u.managedTeamId ?? ''}
                          onChange={(e) =>
                            updateAccount(u.id, {
                              managedTeamId: e.target.value ? Number(e.target.value) : null,
                            })
                          }
                          className="min-h-[38px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                        >
                          <option value="">Assign Club</option>
                          {teams.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.name}
                            </option>
                          ))}
                        </select>
                      )}

                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => updateAccount(u.id, { isActive: !u.isActive })}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold ${
                          u.isActive
                            ? 'bg-emerald-950/60 border border-emerald-700 text-emerald-200'
                            : 'bg-red-950/60 border border-red-700 text-red-200'
                        }`}
                      >
                        {u.isActive ? 'Enabled' : 'Disabled'}
                      </button>

                      <button
                        type="button"
                        disabled={busy || cannotDelete}
                        onClick={() =>
                          setConfirmDeleteId(confirmDeleteId === u.id ? null : u.id)
                        }
                        title={
                          isSelf
                            ? 'You cannot delete your own account'
                            : isLastSuper
                              ? 'Cannot delete the last Super Admin'
                              : 'Delete account'
                        }
                        className="min-h-[38px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 disabled:opacity-40 inline-flex items-center gap-1 text-xs font-semibold"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {confirmDeleteId === u.id && !cannotDelete && (
                    <div className="bg-red-950/60 border border-red-700 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="text-red-100">
                        Permanently remove <strong>{u.email}</strong> ({u.roleName})?
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void deleteAccount(u)}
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
        </section>
      )}

      {/* Administrative Activity Logs */}
      <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#1B335C] flex items-center gap-2">
          <Activity className="w-5 h-5 text-[#F5C518]" />
          <h2 className="font-display text-xl font-bold text-white">
            Administrative Audit Trail
          </h2>
        </div>
        <div className="divide-y divide-[#172D52] max-h-[520px] overflow-y-auto">
          {logs.map((log) => (
            <div key={log.id} className="px-5 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div>
                <p className="font-semibold text-white">{log.summary}</p>
                <p className="text-slate-400 mt-0.5">
                  {log.actorEmail} ({log.actorRole}) · {log.action}
                </p>
              </div>
              <span className="text-slate-400 font-mono-tabular shrink-0">
                {formatTimestamp(log.createdAt)}
              </span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

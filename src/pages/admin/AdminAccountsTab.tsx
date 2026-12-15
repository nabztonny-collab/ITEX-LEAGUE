import { useState } from 'react';
import { Activity, ShieldCheck, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import type { AuthUserProfile, RoleName, TeamDetail } from '../../types/league.ts';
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
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);

  const activeSuperAdminCount = users.filter(
    (u) => u.roleName === 'SUPER_ADMIN' && u.isActive
  ).length;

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

import { useEffect, useState } from 'react';
import { Bell, BellOff, Check, ExternalLink, Smartphone, X } from 'lucide-react';
import type { NotificationItem } from '../types/league.ts';
import { formatTimestamp } from '../utils/format.ts';
import {
  isPhoneNotificationsActive,
  subscribePhoneNotifications,
  unsubscribePhoneNotifications,
} from '../utils/pushNotifications.ts';

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  vapidPublicKey: string;
  onNavigate: (path: string) => void;
  onPushStatusChange?: (enabled: boolean) => void;
}

export function NotificationDrawer({
  open,
  onClose,
  notifications,
  vapidPublicKey,
  onNavigate,
  onPushStatusChange,
}: NotificationDrawerProps) {
  const [pushState, setPushState] = useState<'idle' | 'subscribing' | 'enabled' | 'error'>(() =>
    isPhoneNotificationsActive() ? 'enabled' : 'idle'
  );
  const [statusMessage, setStatusMessage] = useState('');

  useEffect(() => {
    if (open) {
      setPushState((prev) => {
        if (prev === 'subscribing') return prev;
        return isPhoneNotificationsActive() ? 'enabled' : 'idle';
      });
    }
  }, [open]);

  if (!open) return null;

  const enablePush = async () => {
    setPushState('subscribing');
    setStatusMessage('');
    try {
      const result = await subscribePhoneNotifications(vapidPublicKey);
      if (result.ok) {
        setPushState('enabled');
        setStatusMessage(result.message);
        onPushStatusChange?.(true);
      } else {
        setPushState('error');
        setStatusMessage(result.message);
      }
    } catch (err) {
      console.error('Push subscription error:', err);
      setPushState('error');
      setStatusMessage('Unable to register push subscription in this environment.');
    }
  };

  const disablePush = async () => {
    try {
      await unsubscribePhoneNotifications();
      setPushState('idle');
      setStatusMessage('Phone notification bar alerts paused on this device.');
      onPushStatusChange?.(false);
    } catch {
      setPushState('idle');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-white dark:bg-[#0A1A36] border-l border-slate-200 dark:border-[#1C355E] h-full flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-[#1C355E]">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#1D6FF2] dark:text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold tracking-wide text-slate-900 dark:text-white">
              League Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alerts"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13294E] hover:text-slate-900 dark:hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-slate-200 dark:border-[#1C355E] bg-slate-50 dark:bg-[#0E2242]">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-start gap-2.5">
              <Smartphone className="w-4 h-4 text-[#1D6FF2] dark:text-[#F5C518] mt-0.5 shrink-0" />
              <div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">
                  Phone Notification Bar Alerts
                </p>
                <p className="text-xs text-slate-600 dark:text-slate-300 mt-0.5">
                  Send live goals, kickoffs, full-time scores &amp; news directly to your phone notification bar.
                </p>
              </div>
            </div>
            {pushState === 'enabled' ? (
              <button
                type="button"
                onClick={disablePush}
                className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#16A34A] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#15803D] transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Allowed
              </button>
            ) : (
              <button
                type="button"
                onClick={enablePush}
                disabled={pushState === 'subscribing'}
                className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1D6FF2] text-white text-xs font-semibold hover:bg-[#155AD0] transition-colors disabled:opacity-60"
              >
                {pushState === 'subscribing' ? 'Allowing...' : 'Allow Alerts'}
              </button>
            )}
          </div>
          {statusMessage && (
            <p
              className={`text-xs mt-2 ${
                pushState === 'error' ? 'text-red-500 dark:text-red-400' : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {statusMessage}
            </p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-200 dark:divide-[#172D52]">
          {notifications.length === 0 ? (
            <div className="p-8 text-center">
              <BellOff className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm text-slate-500 dark:text-slate-300">No league alerts published yet.</p>
            </div>
          ) : (
            notifications.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => {
                  onNavigate(n.linkUrl || '/');
                  onClose();
                }}
                className="w-full text-left px-5 py-4 hover:bg-slate-50 dark:hover:bg-[#10264B] transition-colors flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="font-medium text-[#1D6FF2] dark:text-[#F5C518]">
                    {n.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                  </span>
                  <span>{formatTimestamp(n.createdAt)}</span>
                </div>
                <p className="text-sm font-semibold text-slate-900 dark:text-white">{n.title}</p>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{n.message}</p>
                <span className="text-xs text-[#1D6FF2] dark:text-[#60A5FA] inline-flex items-center gap-1 mt-1">
                  Open update <ExternalLink className="w-3 h-3" />
                </span>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

import { useState } from 'react';
import { Bell, BellOff, Check, ExternalLink, X } from 'lucide-react';
import type { NotificationItem } from '../types/league.ts';
import { formatTimestamp } from '../utils/format.ts';

function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

interface NotificationDrawerProps {
  open: boolean;
  onClose: () => void;
  notifications: NotificationItem[];
  vapidPublicKey: string;
  onNavigate: (path: string) => void;
}

export function NotificationDrawer({
  open,
  onClose,
  notifications,
  vapidPublicKey,
  onNavigate,
}: NotificationDrawerProps) {
  const [pushState, setPushState] = useState<'idle' | 'subscribing' | 'enabled' | 'error'>(() => {
    if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
      return 'enabled';
    }
    return 'idle';
  });
  const [statusMessage, setStatusMessage] = useState('');

  if (!open) return null;

  const enablePush = async () => {
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
      setPushState('error');
      setStatusMessage('Push notifications are not supported in this browser.');
      return;
    }

    setPushState('subscribing');
    setStatusMessage('');

    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setPushState('error');
        setStatusMessage('Browser permission was not granted.');
        return;
      }

      const registration = await navigator.serviceWorker.register('/sw.js');
      await navigator.serviceWorker.ready;

      let subscription = await registration.pushManager.getSubscription();
      if (!subscription && vapidPublicKey) {
        const keyBytes = urlBase64ToUint8Array(vapidPublicKey);
        subscription = await registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: keyBytes.buffer as ArrayBuffer,
        });
      }

      if (subscription) {
        const subJson = subscription.toJSON();
        const res = await fetch('/api/public/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: subJson.endpoint,
            keys: subJson.keys,
            topics: 'all',
          }),
        });
        if (!res.ok) {
          throw new Error('Server rejected push subscription');
        }
      }

      setPushState('enabled');
      setStatusMessage('Alerts enabled for fixtures, results, and announcements.');
    } catch (err) {
      console.error('Push subscription error:', err);
      setPushState('error');
      setStatusMessage('Unable to register push subscription in this environment.');
    }
  };

  const disablePush = async () => {
    try {
      const reg = await navigator.serviceWorker.getRegistration('/sw.js');
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch('/api/public/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
        await sub.unsubscribe();
      }
      setPushState('idle');
      setStatusMessage('Push alerts paused on this device.');
    } catch {
      setPushState('idle');
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/60 backdrop-blur-xs">
      <div className="w-full max-w-md bg-[#0A1A36] border-l border-[#1C355E] h-full flex flex-col">
        <div className="flex items-center justify-between px-5 py-4 border-b border-[#1C355E]">
          <div className="flex items-center gap-2.5">
            <Bell className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold tracking-wide text-white">
              League Alerts
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close alerts"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-[#13294E] hover:text-white transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-4 border-b border-[#1C355E] bg-[#0E2242]">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-white">Web Push Match Alerts</p>
              <p className="text-xs text-slate-300 mt-0.5">
                Receive fixture changes, full-time scores, and season news.
              </p>
            </div>
            {pushState === 'enabled' ? (
              <button
                type="button"
                onClick={disablePush}
                className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#16A34A] text-white text-xs font-semibold flex items-center gap-1.5 hover:bg-[#15803D] transition-colors"
              >
                <Check className="w-3.5 h-3.5" />
                Active
              </button>
            ) : (
              <button
                type="button"
                onClick={enablePush}
                disabled={pushState === 'subscribing'}
                className="shrink-0 min-h-[40px] px-3 py-1.5 rounded-lg bg-[#1D6FF2] text-white text-xs font-semibold hover:bg-[#155AD0] transition-colors disabled:opacity-60"
              >
                {pushState === 'subscribing' ? 'Enabling...' : 'Enable Push'}
              </button>
            )}
          </div>
          {statusMessage && (
            <p
              className={`text-xs mt-2 ${
                pushState === 'error' ? 'text-red-400' : 'text-emerald-400'
              }`}
            >
              {statusMessage}
            </p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-[#172D52]">
          {notifications.length === 0 ? (
            <div className="p-8 text-center">
              <BellOff className="w-8 h-8 text-slate-400 mx-auto mb-2" />
              <p className="text-sm text-slate-300">No league alerts published yet.</p>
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
                className="w-full text-left px-5 py-4 hover:bg-[#10264B] transition-colors flex flex-col gap-1"
              >
                <div className="flex items-center justify-between gap-2 text-xs text-slate-400">
                  <span className="font-medium text-[#F5C518]">
                    {n.type.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase())}
                  </span>
                  <span>{formatTimestamp(n.createdAt)}</span>
                </div>
                <p className="text-sm font-semibold text-white">{n.title}</p>
                <p className="text-xs text-slate-300 leading-relaxed">{n.message}</p>
                <span className="text-xs text-[#60A5FA] inline-flex items-center gap-1 mt-1">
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

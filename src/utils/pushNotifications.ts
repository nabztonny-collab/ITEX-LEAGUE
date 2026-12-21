declare global {
  interface Window {
    ItexAndroid?: {
      isNativeApp: () => boolean;
      isNotificationsAllowed: () => boolean;
      isNotificationsEnabledPref?: () => boolean;
      setNotificationsEnabled?: (enabled: boolean) => void;
      setSecureScreen?: (enabled: boolean) => void;
      seedLatestNotificationId?: (id: number) => void;
      requestNotificationPermission: () => void;
      showNotification: (title: string, body: string, linkPath: string, notifId: number) => void;
    };
    __onItexAndroidPermResult?: (granted: boolean) => void;
  }
}

const PUSH_ENABLED_KEY = 'itex_push_enabled';
const PUSH_PROMPT_DISMISSED_KEY = 'itex_push_prompt_dismissed';

function safeStorageGet(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // ignore storage errors
  }
}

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

async function postToServiceWorker(message: Record<string, unknown>): Promise<void> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.ready;
    const target = reg.active || navigator.serviceWorker.controller;
    target?.postMessage(message);
  } catch {
    // ignore SW messaging errors
  }
}

export async function registerAppServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register('/sw.js');
    // Register resilient background notification polling when browser supports it
    const periodicSync = (reg as ServiceWorkerRegistration & {
      periodicSync?: { register: (tag: string, opts: { minInterval: number }) => Promise<void> };
    }).periodicSync;
    if (periodicSync) {
      periodicSync.register('itex-notif-poll', { minInterval: 15 * 60 * 1000 }).catch(() => {});
    }
    const syncMgr = (reg as ServiceWorkerRegistration & {
      sync?: { register: (tag: string) => Promise<void> };
    }).sync;
    if (syncMgr) {
      syncMgr.register('itex-notif-sync').catch(() => {});
    }
    return reg;
  } catch {
    return null;
  }
}

export function seedSwNotifBaseline(maxId: number): void {
  void postToServiceWorker({ type: 'SEED_NOTIF_ID', id: maxId });
}

export function warmSwMediaCache(urls: Array<string | null | undefined>): void {
  const clean = Array.from(
    new Set(
      urls
        .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
        .map((u) => u.trim())
        .filter((u) => u.startsWith('/api/public/media/') || u.startsWith('/assets/aistudio/'))
    )
  );
  if (clean.length === 0) return;
  void postToServiceWorker({ type: 'WARM_MEDIA_CACHE', urls: clean });
}

async function sendSubscriptionToServer(subscription: PushSubscription): Promise<boolean> {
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
  return res.ok;
}

export function isPhoneNotificationsActive(): boolean {
  if (typeof window === 'undefined') return false;
  if (window.ItexAndroid?.isNativeApp?.()) {
    try {
      if (typeof window.ItexAndroid.isNotificationsEnabledPref === 'function') {
        return window.ItexAndroid.isNotificationsEnabledPref();
      }
      return (
        window.ItexAndroid.isNotificationsAllowed() &&
        safeStorageGet(PUSH_ENABLED_KEY) !== '0'
      );
    } catch {
      return false;
    }
  }
  if (!('Notification' in window)) return false;
  if (Notification.permission !== 'granted') return false;
  return safeStorageGet(PUSH_ENABLED_KEY) !== '0';
}

export function isPushPromptDismissed(): boolean {
  if (typeof window === 'undefined') return true;
  if (isPhoneNotificationsActive()) return true;
  const enabledPref = safeStorageGet(PUSH_ENABLED_KEY);
  if (enabledPref === '1' || enabledPref === '0') return true;
  return safeStorageGet(PUSH_PROMPT_DISMISSED_KEY) === '1';
}

export async function syncExistingPushSubscription(vapidPublicKey: string): Promise<void> {
  if (typeof window === 'undefined') return;
  if (window.ItexAndroid?.isNativeApp?.()) {
    if (isPhoneNotificationsActive()) {
      try {
        window.ItexAndroid.setNotificationsEnabled?.(true);
      } catch {
        // ignore bridge error
      }
    }
    return;
  }

  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  if (safeStorageGet(PUSH_ENABLED_KEY) === '0') return;
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;

  try {
    const registration = await registerAppServiceWorker();
    if (!registration) return;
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
      const ok = await sendSubscriptionToServer(subscription);
      if (ok) {
        safeStorageSet(PUSH_ENABLED_KEY, '1');
        safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');
      }
    }
  } catch {
    // Non-blocking background sync
  }
}

export async function subscribePhoneNotifications(
  vapidPublicKey: string
): Promise<{ ok: boolean; message: string }> {
  if (typeof window !== 'undefined' && window.ItexAndroid?.isNativeApp()) {
    if (window.ItexAndroid.isNotificationsAllowed()) {
      safeStorageSet(PUSH_ENABLED_KEY, '1');
      safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');
      try {
        window.ItexAndroid.setNotificationsEnabled?.(true);
      } catch {
        // ignore bridge error
      }
      return {
        ok: true,
        message: 'Phone alerts are active — even when the app is closed.',
      };
    }
    const granted = await new Promise<boolean>((resolve) => {
      const timer = window.setTimeout(() => resolve(false), 15000);
      window.__onItexAndroidPermResult = (ok: boolean) => {
        window.clearTimeout(timer);
        delete window.__onItexAndroidPermResult;
        resolve(ok);
      };
      window.ItexAndroid?.requestNotificationPermission();
    });
    if (granted) {
      safeStorageSet(PUSH_ENABLED_KEY, '1');
      safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');
      try {
        window.ItexAndroid.setNotificationsEnabled?.(true);
      } catch {
        // ignore bridge error
      }
      return {
        ok: true,
        message: 'Phone alerts enabled — you will receive updates even when the app is closed.',
      };
    }
    return { ok: false, message: 'Notification permission was not granted.' };
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, message: 'Notifications are not supported in this browser.' };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      safeStorageSet(PUSH_ENABLED_KEY, '1');
      safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');
      return { ok: true, message: 'Browser notification permission granted.' };
    }
    return { ok: false, message: 'Push notifications are not supported in this browser.' };
  }

  const permission =
    Notification.permission === 'granted'
      ? 'granted'
      : await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: 'Notification permission was not granted.' };
  }

  const registration = await registerAppServiceWorker();
  if (!registration) {
    throw new Error('Could not register service worker');
  }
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
    const ok = await sendSubscriptionToServer(subscription);
    if (!ok) {
      throw new Error('Server rejected push subscription');
    }
  }

  safeStorageSet(PUSH_ENABLED_KEY, '1');
  safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');
  return {
    ok: true,
    message: 'Phone alerts enabled — you will receive updates even when the app is closed.',
  };
}

export async function unsubscribePhoneNotifications(): Promise<void> {
  safeStorageSet(PUSH_ENABLED_KEY, '0');
  safeStorageSet(PUSH_PROMPT_DISMISSED_KEY, '1');

  if (typeof window !== 'undefined' && window.ItexAndroid?.isNativeApp?.()) {
    try {
      window.ItexAndroid.setNotificationsEnabled?.(false);
    } catch {
      // ignore bridge error
    }
    return;
  }

  if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const reg = await navigator.serviceWorker.getRegistration('/sw.js');
    const sub = await reg?.pushManager.getSubscription();
    if (sub) {
      try {
        await fetch('/api/public/push/unsubscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        });
      } catch {
        // Ignore network error during unsubscribe
      }
      await sub.unsubscribe();
    }
  } catch {
    // Ignore push unsubscribe errors
  }
}

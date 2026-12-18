declare global {
  interface Window {
    ItexAndroid?: {
      isNativeApp: () => boolean;
      isNotificationsAllowed: () => boolean;
      requestNotificationPermission: () => void;
      showNotification: (title: string, body: string, linkPath: string, notifId: number) => void;
    };
    __onItexAndroidPermResult?: (granted: boolean) => void;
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

export async function subscribePhoneNotifications(
  vapidPublicKey: string
): Promise<{ ok: boolean; message: string }> {
  if (typeof window !== 'undefined' && window.ItexAndroid?.isNativeApp()) {
    if (window.ItexAndroid.isNotificationsAllowed()) {
      return {
        ok: true,
        message: 'Native Android phone notification bar alerts are active.',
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
    return granted
      ? {
          ok: true,
          message: 'Phone notification bar alerts enabled for goals, kickoffs, results & news.',
        }
      : { ok: false, message: 'Notification permission was not granted.' };
  }

  if (typeof window === 'undefined' || !('Notification' in window)) {
    return { ok: false, message: 'Notifications are not supported in this browser.' };
  }
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
    const permission = await Notification.requestPermission();
    if (permission === 'granted') {
      return { ok: true, message: 'Browser notification permission granted.' };
    }
    return { ok: false, message: 'Push notifications are not supported in this browser.' };
  }

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    return { ok: false, message: 'Notification permission was not granted.' };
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

  return {
    ok: true,
    message: 'Phone notification bar alerts enabled for goals, kickoffs, results & news.',
  };
}

export async function unsubscribePhoneNotifications(): Promise<void> {
  if (!('serviceWorker' in navigator)) return;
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

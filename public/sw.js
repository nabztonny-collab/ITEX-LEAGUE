self.addEventListener('install', () => {
  self.skipWaiting();
});

self.addEventListener('activate', (event) => {
  event.waitUntil(self.clients.claim());
});

const APP_ICON = '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png';

function urlBase64ToUint8Array(base64String) {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
  const rawData = self.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

self.addEventListener('push', (event) => {
  let payload = {
    id: '',
    title: 'ITEX League Update',
    body: 'New tournament activity is available.',
    url: '/',
  };

  if (event.data) {
    try {
      const parsed = event.data.json();
      payload = {
        id: parsed.id ? String(parsed.id) : '',
        title: parsed.title || payload.title,
        body: parsed.body || parsed.message || payload.body,
        url: parsed.url || parsed.linkUrl || payload.url,
      };
    } catch {
      payload.body = event.data.text() || payload.body;
    }
  }

  event.waitUntil(
    self.registration.showNotification(payload.title, {
      body: payload.body,
      icon: APP_ICON,
      badge: APP_ICON,
      vibrate: [160, 80, 160],
      tag: payload.id ? `itex-notif-${payload.id}` : 'itex-league-notification',
      renotify: false,
      data: { url: payload.url || '/' },
    })
  );
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        let appServerKey = event.oldSubscription && event.oldSubscription.options
          ? event.oldSubscription.options.applicationServerKey
          : null;

        if (!appServerKey) {
          const bootRes = await fetch('/api/public/bootstrap', { cache: 'no-store' });
          if (bootRes.ok) {
            const bootData = await bootRes.json();
            if (bootData && bootData.vapidPublicKey) {
              appServerKey = urlBase64ToUint8Array(bootData.vapidPublicKey).buffer;
            }
          }
        }

        if (!appServerKey) return;

        const nextSub = await self.registration.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: appServerKey,
        });
        const subJson = nextSub.toJSON();
        await fetch('/api/public/push/subscribe', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            endpoint: subJson.endpoint,
            keys: subJson.keys,
            topics: 'all',
          }),
        });
      } catch {
        // Retry automatically on next app open via syncExistingPushSubscription
      }
    })()
  );
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const rawUrl = (event.notification.data && event.notification.data.url) || '/';
  const targetUrl = new URL(rawUrl, self.location.origin).href;

  event.waitUntil(
    self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((clients) => {
      for (const client of clients) {
        if ('focus' in client) {
          if ('navigate' in client) {
            client.navigate(targetUrl).catch(() => {});
          }
          return client.focus();
        }
      }
      if (self.clients.openWindow) {
        return self.clients.openWindow(targetUrl);
      }
      return undefined;
    })
  );
});

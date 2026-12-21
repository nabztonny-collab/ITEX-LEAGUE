const APP_ICON = '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png';
const MEDIA_CACHE = 'itex-media-v2';
const DB_NAME = 'itex-sw-state';
const STORE_NAME = 'kv';

const PRECACHE_ICONS = [
  APP_ICON,
  '/assets/hero/itex_stadium_hero_1797172074292.jpg',
  '/assets/hero/itex_match_backdrop_1797172072901.jpg',
  '/assets/hero/hero_players_action_1797176148895.jpg',
  '/assets/hero/hero_goal_celebration_1797176148023.jpg',
  '/assets/hero/hero_supporters_crowd_1797176148138.jpg',
  '/assets/hero/hero_goalkeeper_save_1797176148510.jpg',
  '/assets/hero/hero_football_pitch_1797176148618.jpg',
  '/assets/hero/itex_trophy_news_1797172074585.jpg',
  '/assets/aistudio/own_goal_1b29ab7f.png',
  '/assets/aistudio/balll_b9edd0b1.png',
  '/assets/aistudio/BALL_4eb6bca5.png',
  '/assets/aistudio/assistt_6a3b8c98.png',
  '/assets/aistudio/ASSIST_13cf73a0.png',
  '/assets/aistudio/pen_score_e37118f3.png',
  '/assets/aistudio/PENALTY_SCORED_8b75cea0.png',
  '/assets/aistudio/pen_miss_fa964f28.png',
  '/assets/aistudio/PENALTY_MISSED_cb004b69.png',
];

function openStateDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function getKv(key) {
  try {
    const db = await openStateDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(undefined);
    });
  } catch {
    return undefined;
  }
}

async function setKv(key, value) {
  try {
    const db = await openStateDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(value, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore storage errors
  }
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(MEDIA_CACHE);
        await Promise.allSettled(
          PRECACHE_ICONS.map((url) =>
            fetch(url, { cache: 'reload' }).then((res) => {
              if (res && res.ok) return cache.put(url, res);
              return undefined;
            })
          )
        );
      } catch {
        // non-blocking
      }
      self.skipWaiting();
    })()
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(
        keys
          .filter((key) => key.startsWith('itex-media-') && key !== MEDIA_CACHE)
          .map((key) => caches.delete(key))
      );
      await self.clients.claim();
    })()
  );
});

function isCacheableMediaRequest(request) {
  if (request.method !== 'GET') return false;
  try {
    const url = new URL(request.url);
    if (url.origin !== self.location.origin) return false;
    return (
      url.pathname.startsWith('/api/public/media/') ||
      url.pathname.startsWith('/assets/aistudio/') ||
      url.pathname.startsWith('/assets/hero/')
    );
  } catch {
    return false;
  }
}

self.addEventListener('fetch', (event) => {
  if (!isCacheableMediaRequest(event.request)) return;
  event.respondWith(
    (async () => {
      const cache = await caches.open(MEDIA_CACHE);
      const cached = await cache.match(event.request, { ignoreSearch: false });

      const networkFetch = fetch(event.request)
        .then((res) => {
          if (res && res.ok && res.status === 200) {
            cache.put(event.request, res.clone()).catch(() => {});
          }
          return res;
        })
        .catch(() => null);

      if (cached) {
        // Serve instantly from cache for fast launch & offline resilience, refresh in background
        event.waitUntil(networkFetch);
        return cached;
      }

      const fresh = await networkFetch;
      if (fresh) return fresh;
      return new Response('', { status: 504, statusText: 'Offline' });
    })()
  );
});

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

async function fetchWithRetry(url, attempts = 3) {
  let delay = 800;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (res.ok) return res;
    } catch {
      // retry with backoff on flaky/poor internet
    }
    if (i < attempts - 1) {
      await new Promise((r) => setTimeout(r, delay));
      delay *= 2;
    }
  }
  return null;
}

async function checkNotificationsInBackground() {
  try {
    const res = await fetchWithRetry('/api/public/notifications', 3);
    if (!res) return;
    const data = await res.json();
    const list = Array.isArray(data && data.notifications) ? data.notifications : [];
    if (list.length === 0) return;

    const maxId = list.reduce((m, n) => Math.max(m, Number(n && n.id) || 0), 0);
    const seeded = await getKv('baselineSeeded');
    const lastSeen = Number(await getKv('lastSeenNotifId')) || 0;

    // Fresh install baseline: never spam historical notifications from before install
    if (!seeded) {
      await setKv('lastSeenNotifId', maxId);
      await setKv('baselineSeeded', true);
      return;
    }

    const freshItems = list
      .filter((n) => (Number(n && n.id) || 0) > lastSeen)
      .sort((a, b) => (Number(a.id) || 0) - (Number(b.id) || 0));

    if (freshItems.length === 0) return;

    const toShow = freshItems.slice(-3);
    for (const item of toShow) {
      const nid = String(item.id || '');
      await self.registration.showNotification(item.title || 'ITEX League Update', {
        body: item.message || 'New tournament activity is available.',
        icon: APP_ICON,
        badge: APP_ICON,
        vibrate: [160, 80, 160],
        tag: nid ? `itex-notif-${nid}` : 'itex-league-notification',
        renotify: false,
        data: { url: item.linkUrl || '/' },
      });
    }
    await setKv('lastSeenNotifId', maxId);
  } catch {
    // non-fatal on offline network
  }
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
    (async () => {
      const numericId = Number(payload.id) || 0;
      if (numericId > 0) {
        const current = Number(await getKv('lastSeenNotifId')) || 0;
        if (numericId > current) {
          await setKv('lastSeenNotifId', numericId);
          await setKv('baselineSeeded', true);
        }
      }
      await self.registration.showNotification(payload.title, {
        body: payload.body,
        icon: APP_ICON,
        badge: APP_ICON,
        vibrate: [160, 80, 160],
        tag: payload.id ? `itex-notif-${payload.id}` : 'itex-league-notification',
        renotify: false,
        data: { url: payload.url || '/' },
      });
    })()
  );
});

self.addEventListener('periodicsync', (event) => {
  if (event.tag === 'itex-notif-poll') {
    event.waitUntil(checkNotificationsInBackground());
  }
});

self.addEventListener('sync', (event) => {
  if (event.tag === 'itex-notif-sync') {
    event.waitUntil(checkNotificationsInBackground());
  }
});

self.addEventListener('message', (event) => {
  const data = event.data || {};
  if (data.type === 'SEED_NOTIF_ID') {
    const id = Number(data.id) || 0;
    event.waitUntil(
      (async () => {
        const current = Number(await getKv('lastSeenNotifId')) || 0;
        if (id >= current) {
          await setKv('lastSeenNotifId', id);
        }
        await setKv('baselineSeeded', true);
      })()
    );
  } else if (data.type === 'CHECK_NOTIFICATIONS') {
    event.waitUntil(checkNotificationsInBackground());
  } else if (data.type === 'WARM_MEDIA_CACHE' && Array.isArray(data.urls)) {
    const urls = Array.from(
      new Set(
        data.urls
          .filter((u) => typeof u === 'string' && u.trim())
          .map((u) => u.trim())
          .filter(
            (u) =>
              u.startsWith('/api/public/media/') ||
              u.startsWith('/assets/aistudio/') ||
              u.startsWith('/assets/hero/')
          )
      )
    ).slice(0, 160);
    event.waitUntil(
      (async () => {
        try {
          const cache = await caches.open(MEDIA_CACHE);
          for (const url of urls) {
            const existing = await cache.match(url);
            if (!existing) {
              try {
                const res = await fetch(url);
                if (res && res.ok && res.status === 200) {
                  await cache.put(url, res);
                }
              } catch {
                // skip individual failed asset
              }
            }
          }
        } catch {
          // non-blocking
        }
      })()
    );
  }
});

self.addEventListener('pushsubscriptionchange', (event) => {
  event.waitUntil(
    (async () => {
      try {
        let appServerKey = event.oldSubscription && event.oldSubscription.options
          ? event.oldSubscription.options.applicationServerKey
          : null;

        if (!appServerKey) {
          const bootRes = await fetchWithRetry('/api/public/bootstrap', 2);
          if (bootRes) {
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

import { createRequire } from 'module';
import type { Response } from 'express';
import { eq } from 'drizzle-orm';

const require = createRequire(import.meta.url);
const webpush = require('web-push') as typeof import('web-push');
import { db } from '../db/index.ts';
import { notifications, pushSubscriptions, systemSettings } from '../db/schema.ts';

type DbLike = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

// Real-time SSE client registry
const sseClients = new Set<Response>();

export function registerSseClient(res: Response) {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  res.write(`event: connected\ndata: ${JSON.stringify({ ok: true, timestamp: new Date().toISOString() })}\n\n`);
  sseClients.add(res);

  const keepAlive = setInterval(() => {
    try {
      res.write(`: ping\n\n`);
    } catch {
      clearInterval(keepAlive);
      sseClients.delete(res);
    }
  }, 25000);

  res.on('close', () => {
    clearInterval(keepAlive);
    sseClients.delete(res);
  });
}

export function broadcastSyncEvent(eventType: string, payload: Record<string, unknown> = {}) {
  const data = JSON.stringify({ ...payload, timestamp: new Date().toISOString() });
  for (const client of sseClients) {
    try {
      client.write(`event: ${eventType}\ndata: ${data}\n\n`);
    } catch {
      sseClients.delete(client);
    }
  }
}

let vapidConfigured = false;
let cachedPublicVapidKey: string | null = null;

export async function ensureVapidConfig(): Promise<{ publicKey: string; privateKey: string; subject: string }> {
  if (vapidConfigured && cachedPublicVapidKey) {
    const envPriv = process.env['VAPID_PRIVATE_KEY'] || '';
    const subject = process.env['VAPID_SUBJECT'] || 'mailto:admin@itexleague.org';
    if (envPriv) {
      return { publicKey: cachedPublicVapidKey, privateKey: envPriv, subject };
    }
  }

  const subject =
    process.env['VAPID_SUBJECT'] && process.env['VAPID_SUBJECT'].startsWith('mailto:')
      ? process.env['VAPID_SUBJECT']
      : 'mailto:admin@itexleague.org';

  let publicKey = '';
  let privateKey = '';

  const envPub = (process.env['VAPID_PUBLIC_KEY'] || '').trim();
  const envPriv = (process.env['VAPID_PRIVATE_KEY'] || '').trim();
  if (envPub && envPriv && !envPub.startsWith('MY_') && !envPriv.startsWith('MY_')) {
    try {
      webpush.setVapidDetails(subject, envPub, envPriv);
      publicKey = envPub;
      privateKey = envPriv;
    } catch {
      publicKey = '';
      privateKey = '';
    }
  }

  if (!publicKey || !privateKey) {
    const existingPub = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'vapid_public_key'))
      .limit(1);
    const existingPriv = await db
      .select()
      .from(systemSettings)
      .where(eq(systemSettings.key, 'vapid_private_key'))
      .limit(1);

    if (existingPub.length > 0 && existingPriv.length > 0) {
      publicKey = existingPub[0].value;
      privateKey = existingPriv[0].value;
    } else {
      const generated = webpush.generateVAPIDKeys();
      publicKey = generated.publicKey;
      privateKey = generated.privateKey;
      await db
        .insert(systemSettings)
        .values({ key: 'vapid_public_key', value: publicKey })
        .onConflictDoUpdate({ target: systemSettings.key, set: { value: publicKey, updatedAt: new Date() } });
      await db
        .insert(systemSettings)
        .values({ key: 'vapid_private_key', value: privateKey })
        .onConflictDoUpdate({ target: systemSettings.key, set: { value: privateKey, updatedAt: new Date() } });
    }
    webpush.setVapidDetails(subject, publicKey, privateKey);
  }

  vapidConfigured = true;
  cachedPublicVapidKey = publicKey;
  return { publicKey, privateKey, subject };
}

export async function dispatchNotification(
  tx: DbLike,
  input: {
    type:
      | 'new_fixture'
      | 'fixture_change'
      | 'published_result'
      | 'announcement'
      | 'new_season'
      | 'lineups'
      | 'live_goal'
      | 'table_leader';
    title: string;
    message: string;
    linkUrl?: string;
    seasonId?: number | null;
    isImportant?: boolean;
  }
) {
  const [inserted] = await tx
    .insert(notifications)
    .values({
      type: input.type,
      title: input.title,
      message: input.message,
      linkUrl: input.linkUrl ?? '/',
      seasonId: input.seasonId ?? null,
      isImportant: input.isImportant ?? false,
    })
    .returning();

  return inserted;
}

export async function sendWebPushBroadcast(notification: {
  id: number;
  type: string;
  title: string;
  message: string;
  linkUrl: string;
}) {
  broadcastSyncEvent('notification', notification);

  try {
    await ensureVapidConfig();
    const subs = await db.select().from(pushSubscriptions);
    if (subs.length === 0) return;

    const payload = JSON.stringify({
      id: notification.id,
      title: notification.title,
      body: notification.message,
      url: notification.linkUrl,
      type: notification.type,
    });

    const pushOptions = {
      TTL: 86400,
      urgency: 'high' as const,
    };

    await Promise.all(
      subs.map(async (sub) => {
        const subscription = {
          endpoint: sub.endpoint,
          keys: { p256dh: sub.p256dh, auth: sub.auth },
        };
        for (let attempt = 0; attempt < 2; attempt++) {
          try {
            await webpush.sendNotification(subscription, payload, pushOptions);
            break;
          } catch (err: unknown) {
            const statusCode = (err as { statusCode?: number })?.statusCode;
            if (statusCode === 404 || statusCode === 410) {
              await db.delete(pushSubscriptions).where(eq(pushSubscriptions.id, sub.id));
              break;
            }
            if (attempt === 0) {
              await new Promise((resolve) => setTimeout(resolve, 1200));
            }
          }
        }
      })
    );
  } catch (err) {
    console.error('Web Push delivery warning:', err);
  }
}

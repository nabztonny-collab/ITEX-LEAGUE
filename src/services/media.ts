import { db } from '../db/index.ts';
import { newsAnnouncements, players, siteConfigs, teams } from '../db/schema.ts';
import type { MediaCategory } from '../types/league.ts';

export const ALLOWED_MEDIA_CATEGORIES: MediaCategory[] = [
  'league_logos',
  'team_badges',
  'player_photos',
  'team_photos',
  'stadium_backgrounds',
  'hero_videos',
  'news_images',
  'promo_banners',
  'award_images',
];

export const MAX_IMAGE_BYTES = 6 * 1024 * 1024; // 6 MB
export const MAX_VIDEO_BYTES = 22 * 1024 * 1024; // 22 MB
export const TOTAL_MEDIA_QUOTA_BYTES = 2 * 1024 * 1024 * 1024; // 2 GB

export function detectVerifiedMime(buffer: Buffer, declaredMime: string): {
  mimeType: string;
  mediaType: 'image' | 'video' | 'icon';
} | null {
  if (buffer.length < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { mimeType: 'image/png', mediaType: 'image' };
  }

  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', mediaType: 'image' };
  }

  // WEBP: RIFF....WEBP
  if (
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { mimeType: 'image/webp', mediaType: 'image' };
  }

  // ICO: 00 00 01 00
  if (buffer[0] === 0x00 && buffer[1] === 0x00 && buffer[2] === 0x01 && buffer[3] === 0x00) {
    return { mimeType: 'image/x-icon', mediaType: 'icon' };
  }

  // MP4: ....ftyp
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') {
    return { mimeType: 'video/mp4', mediaType: 'video' };
  }

  // WebM (EBML header): 1A 45 DF A3
  if (buffer[0] === 0x1a && buffer[1] === 0x45 && buffer[2] === 0xdf && buffer[3] === 0xa3) {
    if (declaredMime.includes('webm') || declaredMime.includes('video') || true) {
      return { mimeType: 'video/webm', mediaType: 'video' };
    }
  }

  return null;
}

export function extractMediaIdsFromString(text: string): number[] {
  const ids: number[] = [];
  const regex = /\/api\/public\/media\/(\d+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const id = Number(match[1]);
    if (Number.isInteger(id) && id > 0) ids.push(id);
  }
  return ids;
}

export async function computeMediaUsageMap(onlyPublishedConfigs = false): Promise<Map<number, string[]>> {
  const usage = new Map<number, string[]>();
  const addRef = (id: number, label: string) => {
    const existing = usage.get(id) ?? [];
    if (!existing.includes(label)) existing.push(label);
    usage.set(id, existing);
  };

  const [allTeams, allPlayers, allNews, allConfigs] = await Promise.all([
    db.select({ id: teams.id, name: teams.name, badgeUrl: teams.badgeUrl, teamPhotoUrl: teams.teamPhotoUrl, managerPhotoUrl: teams.managerPhotoUrl, assistantManagerProfiles: teams.assistantManagerProfiles }).from(teams),
    db.select({ id: players.id, fullName: players.fullName, photoUrl: players.photoUrl }).from(players),
    db.select({ id: newsAnnouncements.id, title: newsAnnouncements.title, status: newsAnnouncements.status, imageUrl: newsAnnouncements.imageUrl }).from(newsAnnouncements),
    db.select().from(siteConfigs),
  ]);

  for (const t of allTeams) {
    for (const id of extractMediaIdsFromString(t.badgeUrl)) {
      addRef(id, `Team Badge: ${t.name}`);
    }
    for (const id of extractMediaIdsFromString(t.teamPhotoUrl)) {
      addRef(id, `Team Photo: ${t.name}`);
    }
    for (const id of extractMediaIdsFromString(t.managerPhotoUrl)) {
      addRef(id, `Manager Photo: ${t.name}`);
    }
    if (t.assistantManagerProfiles) {
      try {
        const list = JSON.parse(t.assistantManagerProfiles);
        if (Array.isArray(list)) {
          for (const a of list) {
            if (a && typeof a.photoUrl === 'string') {
              for (const id of extractMediaIdsFromString(a.photoUrl)) {
                addRef(id, `Assistant Coach Photo: ${t.name} (${String(a.name || 'Assistant')})`);
              }
            }
          }
        }
      } catch {
        // ignore malformed JSON
      }
    }
  }

  for (const p of allPlayers) {
    for (const id of extractMediaIdsFromString(p.photoUrl)) {
      addRef(id, `Player Photo: ${p.fullName}`);
    }
  }

  for (const n of allNews) {
    if (onlyPublishedConfigs && n.status !== 'published') continue;
    for (const id of extractMediaIdsFromString(n.imageUrl)) {
      addRef(id, `News (${n.status}): ${n.title}`);
    }
  }

  for (const cfg of allConfigs) {
    for (const id of extractMediaIdsFromString(cfg.publishedJson)) {
      addRef(id, `Published ${cfg.key} configuration`);
    }
    if (!onlyPublishedConfigs) {
      for (const id of extractMediaIdsFromString(cfg.draftJson)) {
        addRef(id, `Draft ${cfg.key} configuration`);
      }
    }
  }

  return usage;
}

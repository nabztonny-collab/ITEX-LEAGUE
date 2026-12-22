import crypto from 'crypto';
import fs from 'fs';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { and, asc, desc, eq, gt, inArray, isNull, lte, or, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  adminActivityLogs,
  adminInvitations,
  adminSessions,
  appReviews,
  awards,
  chatParticipants,
  chatPasswordResets,
  chatSessions,
  competitionGroups,
  fixtures,
  matchChatMessages,
  matchEvents,
  matchResults,
  mediaAssets,
  newsAnnouncements,
  notifications,
  players,
  playerTransfers,
  pushSubscriptions,
  seasonStandings,
  seasons,
  siteConfigs,
  teamRegistrations,
  teams,
  userRoles,
  users,
  venues,
} from './src/db/schema.ts';
import {
  ADMIN_SESSION_COOKIE,
  clearAdminSessionCookie,
  createAdminSession,
  createCaptchaChallenge,
  ensureRolesExist,
  findDbUserBySessionToken,
  generateSixDigitCode,
  hasAnySuperAdmin,
  hashPassword,
  parseCookieToken,
  hashSecretToken,
  requireAuth,
  requireRoles,
  setAdminSessionCookie,
  verifyCaptchaChallenge,
  verifyPassword,
  type AuthRequest,
  type RoleName,
} from './src/middleware/auth.ts';
import {
  detectCompetitionStage,
  getCompetitionGroupTables,
  getEffectiveSeasonStandingsWithLive,
  recalculateSeasonStandingsAndPlayers,
} from './src/services/standings.ts';
import type { KnockoutTeamSource } from './src/types/league.ts';
import {
  broadcastSyncEvent,
  dispatchNotification,
  ensureVapidConfig,
  registerSseClient,
  sendWebPushBroadcast,
} from './src/services/notifications.ts';
import {
  sendAdminInviteEmail,
  sendAppReviewEmail,
  sendChatPasswordResetEmail,
} from './src/services/mailer.ts';
import { compressImageBuffer, resizeImageForDelivery } from './src/services/imageCompression.ts';
import { ensureInitialData } from './src/services/seed.ts';
import {
  ensureSiteConfigRow,
  getAdminSiteConfigs,
  getPublishedSiteConfigBundle,
  sanitizeAssetUrl,
  sanitizeBrandingConfig,
  sanitizeContentConfig,
  sanitizeHeroConfig,
} from './src/services/siteConfig.ts';
import {
  ALLOWED_MEDIA_CATEGORIES,
  computeMediaUsageMap,
  detectVerifiedMime,
  MAX_IMAGE_BYTES,
  MAX_VIDEO_BYTES,
  TOTAL_MEDIA_QUOTA_BYTES,
} from './src/services/media.ts';
import {
  buildAutoCommentaryItems,
  computeActivePlayersCount,
  computeTeamRedCards,
  deriveStatsFromEvents,
  FIXTURE_STAGES,
  formatMatchMinuteDisplay,
  formatStageLabel,
  getFixturePlayerStates,
  isFirstHalfEvent,
  isKnockoutStage,
  MATCH_EVENT_TYPES,
  normalizePlayerPosition,
  ON_PITCH_RESTRICTED_EVENT_TYPES,
  resolveShortJerseyName,
  sortAdminFixtures,
  sortCommentaryNewestFirst,
  stageUsesMatchdayNumber,
} from './src/utils/matchHelpers.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function sanitizeImageInput(val: unknown): string {
  return sanitizeAssetUrl(val, false);
}

function parseAssistantManagers(raw: unknown): string[] {
  let list: unknown[] = [];
  if (Array.isArray(raw)) {
    list = raw;
  } else if (typeof raw === 'string' && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) list = parsed;
    } catch {
      list = raw.split(',');
    }
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of list) {
    if (typeof item !== 'string') continue;
    const clean = item.trim().slice(0, 80);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(clean);
  }
  return result;
}

function serializeAssistantManagers(raw: unknown, headCoachName?: string): string {
  const headKey = (headCoachName || '').trim().toLowerCase();
  const list = parseAssistantManagers(raw).filter(
    (name) => !headKey || name.toLowerCase() !== headKey
  );
  return JSON.stringify(list);
}

interface AssistantManagerProfileRecord {
  name: string;
  photoUrl: string;
  bio: string;
}

function parseAssistantManagerProfiles(
  rawProfiles: unknown,
  fallbackNames?: unknown
): AssistantManagerProfileRecord[] {
  let rawList: unknown[] = [];
  if (Array.isArray(rawProfiles)) {
    rawList = rawProfiles;
  } else if (typeof rawProfiles === 'string' && rawProfiles.trim()) {
    try {
      const parsed = JSON.parse(rawProfiles);
      if (Array.isArray(parsed)) rawList = parsed;
    } catch {
      rawList = [];
    }
  }

  const seen = new Set<string>();
  const result: AssistantManagerProfileRecord[] = [];
  for (const item of rawList) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const cleanName = typeof obj.name === 'string' ? obj.name.trim().slice(0, 80) : '';
    if (!cleanName) continue;
    const key = cleanName.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({
      name: cleanName,
      photoUrl: sanitizeImageInput(obj.photoUrl),
      bio: typeof obj.bio === 'string' ? obj.bio.trim().slice(0, 500) : '',
    });
  }

  for (const name of parseAssistantManagers(fallbackNames)) {
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push({ name, photoUrl: '', bio: '' });
  }
  return result;
}

function serializeAssistantManagerProfiles(
  rawProfiles: unknown,
  fallbackNames?: unknown,
  headCoachName?: string
): { namesJson: string; profilesJson: string } {
  const headKey = (headCoachName || '').trim().toLowerCase();
  const profiles = parseAssistantManagerProfiles(rawProfiles, fallbackNames).filter(
    (p) => !headKey || p.name.toLowerCase() !== headKey
  );
  return {
    namesJson: JSON.stringify(profiles.map((p) => p.name)),
    profilesJson: JSON.stringify(profiles),
  };
}

function formatTeamRow<T extends { assistantManagers?: unknown; assistantManagerProfiles?: unknown }>(
  team: T
): Omit<T, 'assistantManagers' | 'assistantManagerProfiles'> & {
  assistantManagers: string[];
  assistantManagerProfiles: AssistantManagerProfileRecord[];
} {
  const profiles = parseAssistantManagerProfiles(
    team.assistantManagerProfiles,
    team.assistantManagers
  );
  return {
    ...team,
    assistantManagers: profiles.map((p) => p.name),
    assistantManagerProfiles: profiles,
  };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

interface LeaderSnapStandingRow {
  position: number;
  teamId: number;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalDifference: number;
  points: number;
  teamName: string;
  shortName: string;
  badgeUrl?: string | null;
  primaryColor: string;
  liveTag?: { score: string; minuteDisplay: string } | null;
}

async function resolveInlineBadgeDataUrl(
  tx: TxLike,
  rawBadgeUrl?: string | null
): Promise<string | null> {
  const url = (rawBadgeUrl || '').trim();
  if (!url) return null;
  if (url.startsWith('data:image/')) return url;

  try {
    const mediaMatch = url.match(/\/api\/public\/media\/(\d+)/);
    if (mediaMatch) {
      const mediaId = Number(mediaMatch[1]);
      if (Number.isInteger(mediaId) && mediaId > 0) {
        const [asset] = await tx
          .select({ mimeType: mediaAssets.mimeType, dataBase64: mediaAssets.dataBase64 })
          .from(mediaAssets)
          .where(eq(mediaAssets.id, mediaId))
          .limit(1);
        if (asset?.dataBase64) {
          const rawBuf = Buffer.from(asset.dataBase64, 'base64');
          if (asset.mimeType === 'image/svg+xml') {
            return `data:image/svg+xml;base64,${rawBuf.toString('base64')}`;
          }
          const resized = await resizeImageForDelivery(rawBuf, asset.mimeType, 96, true);
          return `data:${resized.mimeType};base64,${resized.buffer.toString('base64')}`;
        }
      }
      return null;
    }

    if (url.startsWith('/')) {
      const publicDir = path.resolve(__dirname, 'public');
      const cleanRel = url.split('?')[0].replace(/^\/+/, '');
      const fullPath = path.resolve(publicDir, cleanRel);
      if (!fullPath.startsWith(publicDir + path.sep) && fullPath !== publicDir) return null;
      if (!fs.existsSync(fullPath)) return null;
      const ext = path.extname(fullPath).toLowerCase();
      const rawBuf = fs.readFileSync(fullPath);
      if (ext === '.svg') {
        return `data:image/svg+xml;base64,${rawBuf.toString('base64')}`;
      }
      const mime =
        ext === '.png'
          ? 'image/png'
          : ext === '.webp'
            ? 'image/webp'
            : ext === '.jpg' || ext === '.jpeg'
              ? 'image/jpeg'
              : '';
      if (!mime) return null;
      const resized = await resizeImageForDelivery(rawBuf, mime, 96, true);
      return `data:${resized.mimeType};base64,${resized.buffer.toString('base64')}`;
    }
  } catch (err) {
    console.warn('Could not inline team badge in snapshot:', url, err);
  }
  return null;
}

async function buildTopTwoLeadersSnapDataUrl(
  tx: TxLike,
  topTwo: LeaderSnapStandingRow[],
  reasonText: string,
  seasonName: string,
  headingText = 'NEW TABLE LEADERS SNAPSHOT'
): Promise<string> {
  const sliced = topTwo.slice(0, 2);
  const badgeDataUrls = await Promise.all(
    sliced.map((row) => resolveInlineBadgeDataUrl(tx, row.badgeUrl))
  );

  const defsSvg = sliced
    .map((_, idx) => {
      const y = 72 + idx * 62;
      return `<clipPath id="snap-badge-clip-${idx}"><circle cx="82" cy="${y + 26}" r="13"/></clipPath>`;
    })
    .join('');

  const rowsSvg = sliced
    .map((row, idx) => {
      const y = 72 + idx * 62;
      const bg = idx === 0 ? '#112B54' : '#0B1E3E';
      const border = idx === 0 ? '#F5C518' : '#1E3A6B';
      const accent = /^#[0-9A-Fa-f]{6}$/.test(row.primaryColor) ? row.primaryColor : '#1D6FF2';
      const initials = (row.shortName || row.teamName || 'FC').slice(0, 3).toUpperCase();
      const gdText = `${row.goalDifference >= 0 ? '+' : ''}${row.goalDifference}`;
      const badgeHref = badgeDataUrls[idx];
      const badgeMarkup = badgeHref
        ? `<circle cx="82" cy="${y + 26}" r="14" fill="#FFFFFF" fill-opacity="0.12" stroke="#FFFFFF" stroke-opacity="0.5" stroke-width="1.2"/>
  <image href="${escapeXml(badgeHref)}" x="69" y="${y + 13}" width="26" height="26" preserveAspectRatio="xMidYMid meet" clip-path="url(#snap-badge-clip-${idx})"/>`
        : `<circle cx="82" cy="${y + 26}" r="13" fill="${accent}" stroke="#FFFFFF" stroke-opacity="0.45" stroke-width="1.5"/>
  <text x="82" y="${y + 30}" text-anchor="middle" fill="#FFFFFF" font-family="sans-serif" font-size="8" font-weight="bold">${escapeXml(initials)}</text>`;
      const liveBadge = row.liveTag
        ? `<rect x="328" y="${y + 15}" width="80" height="22" rx="6" fill="#065F46"/><text x="368" y="${y + 30}" text-anchor="middle" fill="#6EE7B7" font-family="sans-serif" font-size="11" font-weight="bold">LIVE ${escapeXml(row.liveTag.score)}</text>`
        : '';
      return `
  <rect x="20" y="${y}" width="680" height="52" rx="10" fill="${bg}" stroke="${border}" stroke-width="1.5"/>
  <rect x="32" y="${y + 14}" width="26" height="24" rx="6" fill="${idx === 0 ? '#F5C518' : '#1D6FF2'}"/>
  <text x="45" y="${y + 31}" text-anchor="middle" fill="${idx === 0 ? '#071428' : '#FFFFFF'}" font-family="monospace" font-size="13" font-weight="bold">${row.position}</text>
  ${badgeMarkup}
  <text x="104" y="${y + 31}" fill="#FFFFFF" font-family="sans-serif" font-size="15" font-weight="bold">${escapeXml(row.teamName.slice(0, 22))}</text>
  ${liveBadge}
  <text x="448" y="${y + 31}" text-anchor="middle" fill="#CBD5E1" font-family="monospace" font-size="13">${row.played}</text>
  <text x="492" y="${y + 31}" text-anchor="middle" fill="#CBD5E1" font-family="monospace" font-size="13">${row.won}</text>
  <text x="536" y="${y + 31}" text-anchor="middle" fill="#CBD5E1" font-family="monospace" font-size="13">${row.drawn}</text>
  <text x="580" y="${y + 31}" text-anchor="middle" fill="#CBD5E1" font-family="monospace" font-size="13">${row.lost}</text>
  <text x="628" y="${y + 31}" text-anchor="middle" fill="${row.goalDifference >= 0 ? '#6EE7B7' : '#FCA5A5'}" font-family="monospace" font-size="13" font-weight="bold">${escapeXml(gdText)}</text>
  <text x="674" y="${y + 31}" text-anchor="middle" fill="#F5C518" font-family="monospace" font-size="16" font-weight="bold">${row.points}</text>`;
    })
    .join('');

  const trimmedReason = reasonText.length > 96 ? `${reasonText.slice(0, 93)}...` : reasonText;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 720 246" width="720" height="246">
  <defs>${defsSvg}</defs>
  <rect width="720" height="246" rx="16" fill="#071428"/>
  <rect x="0" y="0" width="720" height="44" rx="16" fill="#0D2B6B"/>
  <text x="22" y="27" fill="#F5C518" font-family="sans-serif" font-size="14" font-weight="bold">${escapeXml(headingText)} · ${escapeXml(seasonName.toUpperCase())}</text>
  <text x="448" y="61" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="11" font-weight="bold">P</text>
  <text x="492" y="61" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="11" font-weight="bold">W</text>
  <text x="536" y="61" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="11" font-weight="bold">D</text>
  <text x="580" y="61" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="11" font-weight="bold">L</text>
  <text x="628" y="61" text-anchor="middle" fill="#94A3B8" font-family="sans-serif" font-size="11" font-weight="bold">GD</text>
  <text x="674" y="61" text-anchor="middle" fill="#F5C518" font-family="sans-serif" font-size="11" font-weight="bold">PTS</text>
  ${rowsSvg}
  <rect x="20" y="202" width="680" height="30" rx="8" fill="#0E2242" stroke="#1B335C" stroke-width="1"/>
  <text x="360" y="221" text-anchor="middle" fill="#E2E8F0" font-family="sans-serif" font-size="12" font-weight="600">${escapeXml(trimmedReason)}</text>
</svg>`;
  return `data:image/svg+xml;base64,${Buffer.from(svg, 'utf8').toString('base64')}`;
}

type TxLike = Parameters<Parameters<typeof db.transaction>[0]>[0];

const MAX_OPTIMIZED_MEDIA_CACHE = 40;
const optimizedMediaCache = new Map<string, { buffer: Buffer; mimeType: string }>();

function setOptimizedMediaCache(key: string, value: { buffer: Buffer; mimeType: string }) {
  if (optimizedMediaCache.has(key)) {
    optimizedMediaCache.delete(key);
  }
  optimizedMediaCache.set(key, value);
  while (optimizedMediaCache.size > MAX_OPTIMIZED_MEDIA_CACHE) {
    const oldestKey = optimizedMediaCache.keys().next().value;
    if (oldestKey === undefined) break;
    optimizedMediaCache.delete(oldestKey);
  }
}

function resolveHeroTargetWidth(rawWidth: unknown): number {
  const parsed = Number(rawWidth);
  if (Number.isFinite(parsed) && parsed > 0) {
    if (parsed <= 256) return 256;
    if (parsed <= 480) return 480;
    if (parsed <= 720) return 720;
  }
  return 960;
}

function replaceFileExtForMime(fileName: string, mimeType: string): string {
  const base = fileName.replace(/\.[^.]+$/, '') || 'upload';
  if (mimeType === 'image/jpeg') return `${base}.jpg`;
  if (mimeType === 'image/png') return `${base}.png`;
  if (mimeType === 'image/webp') return `${base}.webp`;
  return fileName;
}

function clearOptimizedMediaCacheForId(mediaId: number) {
  const prefix = `${mediaId}:`;
  for (const key of optimizedMediaCache.keys()) {
    if (key.startsWith(prefix)) {
      optimizedMediaCache.delete(key);
    }
  }
}

function getMatchCompetitionContext(
  fx: { stage?: string | null; matchweek?: number | null },
  season?: { name?: string | null; competitionType?: string | null } | null
) {
  const stage = (fx.stage || 'matchday').trim();
  const compType = (season?.competitionType || 'league').trim();
  const isFriendly = stage === 'friendly' || compType === 'friendly';
  const isKnockout = !isFriendly && (isKnockoutStage(stage) || compType === 'knockout');
  const isGroupStage = !isFriendly && !isKnockout && (stage === 'group_stage' || compType === 'cup_groups_knockout');
  const affectsLeagueTable = !isFriendly && !isKnockout && !isGroupStage && stage === 'matchday' && compType === 'league';

  const stageLabel = isFriendly
    ? 'Friendly'
    : isKnockout && stage === 'matchday'
      ? 'Knockout Match'
      : isGroupStage && stage === 'matchday'
        ? fx.matchweek && fx.matchweek > 0
          ? `Group Stage · MD ${fx.matchweek}`
          : 'Group Stage'
        : formatStageLabel(stage, fx.matchweek);

  const matchKindLabel = isFriendly
    ? 'Friendly'
    : isKnockout
      ? stageLabel
      : isGroupStage
        ? 'Group Stage'
        : 'League';

  const resultSuffix = isFriendly
    ? 'Friendly result recorded.'
    : isKnockout
      ? 'Knockout tie result confirmed.'
      : isGroupStage
        ? 'Group standings updated.'
        : 'League standings updated.';

  const resultShortSuffix = isFriendly
    ? 'Friendly result recorded.'
    : isKnockout
      ? 'Knockout tie completed.'
      : isGroupStage
        ? 'Group table updated.'
        : 'Table updated.';

  return {
    isFriendly,
    isKnockout,
    isGroupStage,
    affectsLeagueTable,
    stageLabel,
    matchKindLabel,
    resultSuffix,
    resultShortSuffix,
    goalPrefix: isFriendly ? 'Friendly Goal!' : 'GOAL!',
    kickoffPrefix: isFriendly ? 'Friendly Kick-off' : 'LIVE Kick-off',
    finalTitlePrefix: isFriendly ? 'Friendly Full Time' : 'Full Time',
    finalResultTitlePrefix: isFriendly ? 'Friendly Result' : isKnockout ? `${stageLabel} Result` : 'Result',
  };
}

function formatPenaltySuffix(penHome?: number | null, penAway?: number | null): string {
  if (penHome !== null && penHome !== undefined && penAway !== null && penAway !== undefined) {
    return ` (pens ${penHome}-${penAway})`;
  }
  return '';
}

async function checkAndNotifyTableLeaderChange(
  tx: TxLike,
  params: {
    seasonId: number;
    fx: typeof fixtures.$inferSelect;
    beforeStandings: LeaderSnapStandingRow[];
    afterStandings: LeaderSnapStandingRow[];
    homeTeamName: string;
    awayTeamName: string;
    hg: number;
    ag: number;
    userId: number;
    isLiveMatch: boolean;
  }
) {
  const { seasonId, fx, beforeStandings, afterStandings, homeTeamName, awayTeamName, hg, ag, userId, isLiveMatch } =
    params;
  if (beforeStandings.length === 0 || afterStandings.length === 0) return null;

  const [seasonRow] = await tx
    .select({ name: seasons.name, competitionType: seasons.competitionType })
    .from(seasons)
    .where(eq(seasons.id, seasonId))
    .limit(1);
  const matchCtx = getMatchCompetitionContext(fx, seasonRow);
  if (!matchCtx.affectsLeagueTable) return null;

  const beforeLeader = beforeStandings[0];
  const afterLeader = afterStandings[0];
  const leaderChanged = beforeLeader.teamId !== afterLeader.teamId;

  // Detect any standing position movements across the table
  const beforePosMap = new Map(beforeStandings.map((r) => [r.teamId, r.position]));
  const movers: Array<{ teamName: string; from: number; to: number; points: number; gd: number }> = [];
  for (const row of afterStandings) {
    const prevPos = beforePosMap.get(row.teamId);
    if (prevPos !== undefined && prevPos !== row.position) {
      movers.push({
        teamName: row.teamName,
        from: prevPos,
        to: row.position,
        points: row.points,
        gd: row.goalDifference,
      });
    }
  }

  // While a match is still live, only fire news on a #1 leader change (avoid mid-game spam).
  // After a match finishes (full time / confirmed), fire news on ANY table position change!
  if (isLiveMatch) {
    if (!leaderChanged) return null;
  } else {
    if (!leaderChanged && movers.length === 0) return null;
    // Prevent duplicate post-match table-change articles for the exact same fixture & score
    const ftSlugPrefix = `table-chg-ft-${fx.id}-${hg}-${ag}`;
    const existingFt = await tx
      .select({ id: newsAnnouncements.id })
      .from(newsAnnouncements)
      .where(eq(newsAnnouncements.slug, ftSlugPrefix))
      .limit(1);
    if (existingFt.length > 0) return null;
  }

  const seasonName = seasonRow?.name || 'ITEX League';

  const formatOrd = (n: number) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return `${n}${s[(v - 20) % 10] || s[v] || s[0]}`;
  };

  let headline = '';
  let reasonText = '';
  let headingSvg = 'TOP 2 TABLE LEADERS';

  if (leaderChanged) {
    headingSvg = 'NEW TABLE LEADERS SNAPSHOT';
    headline = `Table Leader Change: ${afterLeader.teamName} Go Top!`;
    if (afterLeader.teamId === fx.homeTeamId) {
      if (hg > ag) {
        reasonText = `${afterLeader.teamName} are now on top of the table after ${isLiveMatch ? 'taking a lead over' : 'beating'} ${awayTeamName} ${hg}-${ag}.`;
      } else if (hg === ag) {
        reasonText = `${afterLeader.teamName} are now on top of the table after a ${hg}-${ag} draw against ${awayTeamName}.`;
      } else {
        reasonText = `${afterLeader.teamName} are now on top of the table following ${homeTeamName} ${hg}-${ag} ${awayTeamName}.`;
      }
    } else if (afterLeader.teamId === fx.awayTeamId) {
      if (ag > hg) {
        reasonText = `${afterLeader.teamName} are now on top of the table after ${isLiveMatch ? 'leading' : 'beating'} ${homeTeamName} ${ag}-${hg}.`;
      } else if (ag === hg) {
        reasonText = `${afterLeader.teamName} are now on top of the table after a ${ag}-${hg} draw against ${homeTeamName}.`;
      } else {
        reasonText = `${afterLeader.teamName} are now on top of the table following ${homeTeamName} ${hg}-${ag} ${awayTeamName}.`;
      }
    } else if (beforeLeader.teamId === fx.homeTeamId || beforeLeader.teamId === fx.awayTeamId) {
      const beforeWasHome = beforeLeader.teamId === fx.homeTeamId;
      const oppName = beforeWasHome ? awayTeamName : homeTeamName;
      const beforeLost = beforeWasHome ? hg < ag : ag < hg;
      const scoreStr = beforeWasHome ? `${hg}-${ag}` : `${ag}-${hg}`;
      reasonText = `${afterLeader.teamName} are now on top of the table after ${beforeLeader.teamName} ${beforeLost ? 'lost' : 'dropped points'} against ${oppName} (${scoreStr}).`;
    } else {
      reasonText = `${afterLeader.teamName} are now on top of the table after ${homeTeamName} ${hg}-${ag} ${awayTeamName}.`;
    }
  } else {
    headingSvg = 'TOP 2 TABLE LEADERS SNAPSHOT';
    const biggestRiser = [...movers].sort((a, b) => a.to - b.to)[0];
    headline = biggestRiser
      ? `Table Update: ${biggestRiser.teamName} Move to ${formatOrd(biggestRiser.to)}`
      : `Table Changes After ${homeTeamName} ${hg}-${ag} ${awayTeamName}`;
    reasonText = `League standings shifted after ${homeTeamName} ${hg}-${ag} ${awayTeamName}. Check out the updated Top 2 leaders below.`;
  }

  const topTwo = afterStandings.slice(0, 2);
  const snapUrl = await buildTopTwoLeadersSnapDataUrl(tx, topTwo, reasonText, seasonName, headingSvg);
  const second = topTwo[1];

  const movementLines = movers
    .sort((a, b) => a.to - b.to)
    .map((m) => {
      const dir = m.to < m.from ? '▲' : '▼';
      return `${dir} ${m.teamName}: ${formatOrd(m.from)} → ${formatOrd(m.to)} (${m.points} pts, GD ${m.gd >= 0 ? '+' : ''}${m.gd})`;
    });

  const contentParts = [
    reasonText,
    ...(movementLines.length > 0 ? ['', 'Standings Movements:', ...movementLines] : []),
    '',
    `Top 2 Table Leaders Snapshot (${seasonName}):`,
    `1. ${afterLeader.teamName} — ${afterLeader.points} pts (P ${afterLeader.played}, GD ${afterLeader.goalDifference >= 0 ? '+' : ''}${afterLeader.goalDifference})`,
    ...(second
      ? [`2. ${second.teamName} — ${second.points} pts (P ${second.played}, GD ${second.goalDifference >= 0 ? '+' : ''}${second.goalDifference})`]
      : []),
  ];
  const contentText = contentParts.join('\n');

  const articleSlug = isLiveMatch
    ? `leader-chg-${seasonId}-${afterLeader.teamId}-${Date.now()}`
    : `table-chg-ft-${fx.id}-${hg}-${ag}`;

  const [createdArticle] = await tx
    .insert(newsAnnouncements)
    .values({
      title: headline,
      slug: articleSlug,
      category: 'tournament_news',
      summary: reasonText,
      content: contentText,
      imageUrl: snapUrl,
      seasonId,
      status: 'published',
      isImportant: true,
      authorId: userId,
      publishedAt: new Date(),
    })
    .returning();

  const notifTitle = leaderChanged ? `New Table Leader: ${afterLeader.teamName}` : headline;
  const notif = await dispatchNotification(tx, {
    type: 'table_leader',
    title: notifTitle,
    message: reasonText,
    linkUrl: `/news?article=${createdArticle.id}`,
    seasonId,
    isImportant: true,
  });

  return { article: createdArticle, notif };
}

async function publishMotmNewsIfNeeded(
  tx: TxLike,
  params: {
    fx: typeof fixtures.$inferSelect;
    motmPlayerId: number | null;
    previousMotmId: number | null;
    hg: number;
    ag: number;
    homeTeamName: string;
    awayTeamName: string;
    userId: number;
  }
) {
  const { fx, motmPlayerId, previousMotmId, hg, ag, homeTeamName, awayTeamName, userId } = params;
  if (!motmPlayerId || motmPlayerId <= 0 || motmPlayerId === previousMotmId) return null;

  const [motmPlayer] = await tx.select().from(players).where(eq(players.id, motmPlayerId)).limit(1);
  if (!motmPlayer) return null;

  const motmSlug = `motm-fx-${fx.id}-p-${motmPlayer.id}`;
  const existing = await tx
    .select({ id: newsAnnouncements.id })
    .from(newsAnnouncements)
    .where(eq(newsAnnouncements.slug, motmSlug))
    .limit(1);
  if (existing.length > 0) return null;

  const [motmTeam] = await tx.select().from(teams).where(eq(teams.id, motmPlayer.teamId)).limit(1);
  const fxEvents = await tx.select().from(matchEvents).where(eq(matchEvents.fixtureId, fx.id));
  const goalsInMatch = fxEvents.filter(
    (e) =>
      (e.eventType === 'goal' || e.eventType === 'penalty_goal') &&
      (e.playerId === motmPlayer.id || e.playerName.trim().toLowerCase() === motmPlayer.fullName.trim().toLowerCase())
  ).length;
  const assistsInMatch = fxEvents.filter(
    (e) =>
      e.assistPlayerId === motmPlayer.id ||
      (e.assistPlayerName && e.assistPlayerName.trim().toLowerCase() === motmPlayer.fullName.trim().toLowerCase())
  ).length;

  const [seasonRow] = await tx
    .select({ name: seasons.name, competitionType: seasons.competitionType })
    .from(seasons)
    .where(eq(seasons.id, fx.seasonId))
    .limit(1);
  const matchCtx = getMatchCompetitionContext(fx, seasonRow);

  const contribParts: string[] = [];
  if (goalsInMatch > 0) contribParts.push(`${goalsInMatch} goal${goalsInMatch > 1 ? 's' : ''}`);
  if (assistsInMatch > 0) contribParts.push(`${assistsInMatch} assist${assistsInMatch > 1 ? 's' : ''}`);
  const contribText = contribParts.length > 0 ? ` after contributing ${contribParts.join(' and ')}` : '';
  const clubName = motmTeam?.name ?? 'his club';
  const summary = `${motmPlayer.fullName} (${clubName}) has been announced as Man of the Match contender/winner in the ${matchCtx.isFriendly ? 'friendly ' : ''}${homeTeamName} ${hg} - ${ag} ${awayTeamName}${contribText}.`;
  const content = `${summary}\n\nPlayer Details:\n• Name: ${motmPlayer.fullName}${motmPlayer.shirtNumber ? ` (#${motmPlayer.shirtNumber})` : ''}\n• Club: ${clubName}\n• Position: ${motmPlayer.position}\n• Match: ${homeTeamName} ${hg} - ${ag} ${awayTeamName} (${matchCtx.stageLabel})`;

  const [createdArticle] = await tx
    .insert(newsAnnouncements)
    .values({
      title: `Man of the Match: ${motmPlayer.fullName} (${clubName})`,
      slug: motmSlug,
      category: 'awards',
      summary,
      content,
      imageUrl: motmPlayer.photoUrl || '',
      seasonId: fx.seasonId,
      status: 'published',
      isImportant: true,
      authorId: userId,
      publishedAt: new Date(),
    })
    .returning();

  const notif = await dispatchNotification(tx, {
    type: 'announcement',
    title: `Man of the Match: ${motmPlayer.fullName}`,
    message: summary,
    linkUrl: `/news?article=${createdArticle.id}`,
    seasonId: fx.seasonId,
    isImportant: true,
  });

  return { article: createdArticle, notif };
}

async function promoteScheduledNews() {
  const now = new Date();
  const due = await db
    .select()
    .from(newsAnnouncements)
    .where(and(eq(newsAnnouncements.status, 'scheduled'), lte(newsAnnouncements.scheduledFor, now)));

  for (const item of due) {
    const [promoted] = await db
      .update(newsAnnouncements)
      .set({
        status: 'published',
        publishedAt: item.scheduledFor ?? now,
        updatedAt: now,
      })
      .where(and(eq(newsAnnouncements.id, item.id), eq(newsAnnouncements.status, 'scheduled')))
      .returning();

    if (promoted) {
      const notif = await dispatchNotification(db, {
        type: 'announcement',
        title: promoted.title,
        message: promoted.summary || promoted.content.slice(0, 140),
        linkUrl: `/news?article=${promoted.id}`,
        seasonId: promoted.seasonId,
        isImportant: promoted.isImportant,
      });
      broadcastSyncEvent('sync', { scope: 'news', action: 'published', id: promoted.id });
      if (notif) void sendWebPushBroadcast(notif);
    }
  }

  await processExpiredLoanReturns();
}

let lastLoanCheckAt = 0;

function getTodayEatDate(): string {
  return new Date(Date.now() + 3 * 3600 * 1000).toISOString().slice(0, 10);
}

function formatReadableDate(dateStr: string | null | undefined): string {
  if (!dateStr) return '';
  const parts = dateStr.split('-').map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return dateStr;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

function buildTransferNewsPayload(params: {
  player: {
    id: number;
    fullName: string;
    position: string;
    shirtNumber: number | null;
    photoUrl: string;
    nationality: string;
  };
  fromTeamName: string;
  toTeamName: string;
  transferType: 'Permanent' | 'Free' | 'Loan' | 'Loan Return' | string;
  transferDate: string;
  seasonName?: string;
  loanEndDate?: string | null;
  loanEndSeasonName?: string;
  returnReason?: string;
  notes?: string;
  newShirtNumber?: number | null;
}) {
  const {
    player,
    fromTeamName,
    toTeamName,
    transferType,
    transferDate,
    seasonName,
    loanEndDate,
    loanEndSeasonName,
    returnReason,
    notes,
    newShirtNumber,
  } = params;
  const shirt = newShirtNumber ?? player.shirtNumber;
  const shirtLabel = shirt ? ` (#${shirt})` : '';
  const posLabel = player.position || 'Player';
  const dateLabel = formatReadableDate(transferDate) || transferDate;

  let spellPhrase = '';
  if (transferType === 'Loan') {
    if (loanEndDate && loanEndSeasonName) {
      spellPhrase = ` until ${formatReadableDate(loanEndDate)} (or the conclusion of ${loanEndSeasonName})`;
    } else if (loanEndDate) {
      spellPhrase = ` until ${formatReadableDate(loanEndDate)}`;
    } else if (loanEndSeasonName) {
      spellPhrase = ` until the end of ${loanEndSeasonName}`;
    }
  }

  let title = '';
  let summary = '';
  let caption = '';
  let bodyLead = '';

  if (transferType === 'Loan') {
    title = `LOAN DEAL: ${player.fullName} joins ${toTeamName} from ${fromTeamName}`;
    summary = `${toTeamName} have secured ${posLabel} ${player.fullName}${shirtLabel} on loan from ${fromTeamName}${spellPhrase}.`;
    caption = `${player.fullName} (${posLabel}) moves to ${toTeamName} on loan from ${fromTeamName}${spellPhrase}.`;
    bodyLead = `${player.fullName} has officially completed a loan move from ${fromTeamName} to ${toTeamName}${seasonName ? ` for ${seasonName}` : ''}${spellPhrase}. The ${posLabel} will wear ${shirt ? `shirt #${shirt}` : 'his new club colours'} at ${toTeamName} and is scheduled to automatically return to parent club ${fromTeamName} once the loan spell concludes.`;
  } else if (transferType === 'Loan Return') {
    const reasonText = returnReason ? ` following ${returnReason}` : ' following the end of his loan spell';
    title = `LOAN RETURN: ${player.fullName} returns to ${toTeamName} from ${fromTeamName}`;
    summary = `${player.fullName} has officially returned to parent club ${toTeamName} after his loan spell at ${fromTeamName}${reasonText}.`;
    caption = `${player.fullName} returns to ${toTeamName} after completing his loan spell with ${fromTeamName}.`;
    bodyLead = `${posLabel} ${player.fullName}${shirtLabel} is officially back with ${toTeamName} after his loan stint at ${fromTeamName}${reasonText}. He has been restored to the ${toTeamName} squad register${seasonName ? ` for ${seasonName}` : ''} while all match statistics recorded during his loan remain preserved in the league archive.`;
  } else if (transferType === 'Free') {
    title = `DONE DEAL: ${player.fullName} joins ${toTeamName} on a free transfer`;
    summary = `${player.fullName} has completed a free transfer move from ${fromTeamName} to ${toTeamName}.`;
    caption = `${player.fullName} (${posLabel}) unveils his move to ${toTeamName} on a free transfer.`;
    bodyLead = `${toTeamName} have officially confirmed the signing of ${posLabel} ${player.fullName}${shirtLabel} on a free transfer from ${fromTeamName}${seasonName ? ` ahead of ${seasonName} fixtures` : ''}. Historical goals, assists, cards, and appearances remain preserved in the league archive.`;
  } else {
    title = `OFFICIAL: ${player.fullName} completes permanent move to ${toTeamName}`;
    summary = `${player.fullName} has completed a permanent transfer from ${fromTeamName} to ${toTeamName}.`;
    caption = `${player.fullName} (${posLabel}) completes a permanent transfer from ${fromTeamName} to ${toTeamName}.`;
    bodyLead = `${toTeamName} have completed the permanent signing of ${posLabel} ${player.fullName}${shirtLabel} from ${fromTeamName}${seasonName ? ` for ${seasonName}` : ''}. All career statistics, match reports, and historical records remain safely preserved across the ITEX League archive.`;
  }

  const detailLines = [
    `• Player: ${player.fullName}${shirtLabel}`,
    `• Position: ${posLabel}`,
    `• Nationality: ${player.nationality || 'Uganda'}`,
    `• Move: ${fromTeamName} → ${toTeamName}`,
    `• Deal Type: ${transferType}`,
    `• Date: ${dateLabel}`,
  ];
  if (seasonName) detailLines.push(`• Season: ${seasonName}`);
  if (transferType === 'Loan' && loanEndDate) {
    detailLines.push(`• Loan Spell Ends: ${formatReadableDate(loanEndDate)}`);
  }
  if (transferType === 'Loan' && loanEndSeasonName) {
    detailLines.push(`• Return After Season: ${loanEndSeasonName}`);
  }
  if (notes && notes.trim()) {
    detailLines.push(`• Notes: ${notes.trim()}`);
  }

  const content = `Photo Caption: ${caption}\n\n${bodyLead}\n\nTransfer Details:\n${detailLines.join('\n')}`;

  return {
    title,
    summary,
    content,
    imageUrl: player.photoUrl || '',
    caption,
  };
}

async function executeLoanReturn(
  loanRow: typeof playerTransfers.$inferSelect,
  options: {
    returnReason: string;
    actorUserId?: number | null;
    actorEmail?: string;
    actorRole?: string;
    forceEvenIfMoved?: boolean;
  }
) {
  const now = new Date();
  const today = getTodayEatDate();

  return db.transaction(async (tx) => {
    const [claimedLoan] = await tx
      .update(playerTransfers)
      .set({
        loanReturnStatus: 'returned',
        loanReturnedAt: now,
      })
      .where(
        and(
          eq(playerTransfers.id, loanRow.id),
          eq(playerTransfers.loanReturnStatus, 'active')
        )
      )
      .returning();

    if (!claimedLoan) return null;

    const [player] = await tx
      .select()
      .from(players)
      .where(eq(players.id, claimedLoan.playerId))
      .limit(1);

    if (!player || !claimedLoan.fromTeamId) return null;
    if (!options.forceEvenIfMoved && player.teamId !== claimedLoan.toTeamId) {
      return null;
    }
    if (player.teamId === claimedLoan.fromTeamId) {
      return null;
    }

    const [parentTeam] = await tx
      .select()
      .from(teams)
      .where(eq(teams.id, claimedLoan.fromTeamId))
      .limit(1);
    const [loanTeam] = await tx
      .select()
      .from(teams)
      .where(eq(teams.id, claimedLoan.toTeamId))
      .limit(1);

    if (!parentTeam) return null;

    const targetSeasonId = claimedLoan.loanEndSeasonId ?? claimedLoan.seasonId ?? null;
    const [targetSeason] = targetSeasonId
      ? await tx.select().from(seasons).where(eq(seasons.id, targetSeasonId)).limit(1)
      : [];

    const restoredShirt = claimedLoan.originalShirtNumber ?? player.shirtNumber;

    const [returnTransfer] = await tx
      .insert(playerTransfers)
      .values({
        playerId: player.id,
        fromTeamId: claimedLoan.toTeamId,
        toTeamId: parentTeam.id,
        seasonId: targetSeasonId,
        transferDate: today,
        transferType: 'Loan Return',
        loanReturnStatus: 'none',
        notes: `Automatic return ${options.returnReason}.`.slice(0, 300),
        recordedByUserId: options.actorUserId ?? null,
      })
      .returning();

    const [updatedPlayer] = await tx
      .update(players)
      .set({
        teamId: parentTeam.id,
        shirtNumber: restoredShirt,
        isActive: true,
        updatedAt: now,
      })
      .where(eq(players.id, player.id))
      .returning();

    const newsPayload = buildTransferNewsPayload({
      player,
      fromTeamName: loanTeam?.name ?? 'Loan Club',
      toTeamName: parentTeam.name,
      transferType: 'Loan Return',
      transferDate: today,
      seasonName: targetSeason?.name,
      returnReason: options.returnReason,
      newShirtNumber: restoredShirt,
    });

    const slug = `loan-return-${claimedLoan.id}`;
    const [existingNews] = await tx
      .select()
      .from(newsAnnouncements)
      .where(eq(newsAnnouncements.slug, slug))
      .limit(1);

    const [newsArticle] = existingNews
      ? [existingNews]
      : await tx
          .insert(newsAnnouncements)
          .values({
            title: newsPayload.title,
            slug,
            category: 'transfers',
            summary: newsPayload.summary,
            content: newsPayload.content,
            imageUrl: newsPayload.imageUrl,
            seasonId: targetSeasonId,
            status: 'published',
            isImportant: true,
            authorId: options.actorUserId ?? null,
            publishedAt: now,
          })
          .returning();

    const notif = existingNews
      ? null
      : await dispatchNotification(tx, {
          type: 'announcement',
          title: newsPayload.title,
          message: newsPayload.summary,
          linkUrl: `/news?article=${newsArticle.id}`,
          seasonId: targetSeasonId,
          isImportant: true,
        });

    await tx.insert(adminActivityLogs).values({
      userId: options.actorUserId ?? null,
      actorEmail: options.actorEmail ?? 'system',
      actorRole: options.actorRole ?? 'SYSTEM',
      action: 'LOAN_RETURN_PLAYER',
      entityType: 'player',
      entityId: String(player.id),
      summary: `Returned ${player.fullName} from ${loanTeam?.name ?? claimedLoan.toTeamId} to parent club ${parentTeam.name} (${options.returnReason}).`,
    });

    return {
      transfer: returnTransfer,
      updatedPlayer,
      newsArticle,
      notif,
    };
  });
}

async function processExpiredLoanReturns(force = false) {
  const nowMs = Date.now();
  if (!force && nowMs - lastLoanCheckAt < 20_000) return;
  lastLoanCheckAt = nowMs;

  try {
    const activeLoans = await db
      .select()
      .from(playerTransfers)
      .where(
        and(
          eq(playerTransfers.transferType, 'Loan'),
          eq(playerTransfers.loanReturnStatus, 'active')
        )
      );
    if (activeLoans.length === 0) return;

    const seasonIds = Array.from(
      new Set(
        activeLoans
          .map((l) => l.loanEndSeasonId)
          .filter((id): id is number => typeof id === 'number' && id > 0)
      )
    );
    const seasonRows =
      seasonIds.length > 0
        ? await db.select().from(seasons).where(inArray(seasons.id, seasonIds))
        : [];
    const seasonMap = new Map(seasonRows.map((s) => [s.id, s]));
    const today = getTodayEatDate();

    let anyReturned = false;
    for (const loan of activeLoans) {
      let reason = '';
      if (
        loan.loanEndDate &&
        /^\d{4}-\d{2}-\d{2}$/.test(loan.loanEndDate) &&
        (loan.loanEndDate < today || (loan.loanEndDate === today && loan.transferDate < today))
      ) {
        reason = `after loan spell ended on ${formatReadableDate(loan.loanEndDate)}`;
      } else if (loan.loanEndSeasonId) {
        const endSeason = seasonMap.get(loan.loanEndSeasonId);
        if (
          endSeason &&
          (endSeason.status === 'closed' ||
            endSeason.status === 'archived' ||
            (endSeason.endDate &&
              /^\d{4}-\d{2}-\d{2}$/.test(endSeason.endDate) &&
              endSeason.endDate < today))
        ) {
          reason = `following the end of ${endSeason.name}`;
        }
      }

      if (!reason) continue;

      const outcome = await executeLoanReturn(loan, {
        returnReason: reason,
      });
      if (outcome) {
        anyReturned = true;
        if (outcome.notif) void sendWebPushBroadcast(outcome.notif);
      }
    }

    if (anyReturned) {
      broadcastSyncEvent('sync', { scope: 'players', action: 'loan_returned' });
      broadcastSyncEvent('sync', { scope: 'news', action: 'published' });
    }
  } catch (err) {
    console.error('Automatic loan return check error:', err);
  }
}

const SEASON_STATUS_PRIORITY: Record<string, number> = {
  active: 0,
  upcoming: 1,
  closed: 2,
  archived: 3,
};

function sortSeasonsByPriority<T extends { status: string; startDate: string; id: number }>(rows: T[]): T[] {
  return [...rows].sort((a, b) => {
    const pa = SEASON_STATUS_PRIORITY[a.status] ?? 4;
    const pb = SEASON_STATUS_PRIORITY[b.status] ?? 4;
    if (pa !== pb) return pa - pb;
    const cmpDate = (b.startDate || '').localeCompare(a.startDate || '');
    if (cmpDate !== 0) return cmpDate;
    return b.id - a.id;
  });
}

const KNOCKOUT_STAGE_ORDER = [
  'round_of_16',
  'quarter_final',
  'semi_final',
  'third_place',
  'final',
] as const;

function safeParseKnockoutSource(raw: string | null | undefined): KnockoutTeamSource | null {
  if (!raw) return null;
  try {
    const obj = JSON.parse(raw) as KnockoutTeamSource;
    if (obj && typeof obj === 'object' && obj.type) return obj;
    return null;
  } catch {
    return null;
  }
}

function formatSourcePlaceholder(src: KnockoutTeamSource): string {
  if (src.type === 'team' && src.label) return src.label;
  if (src.type === 'group_rank') {
    const posLabel =
      src.rank === 1 ? 'Winner' : src.rank === 2 ? '2nd' : src.rank === 3 ? '3rd' : `${src.rank}th`;
    return `${posLabel} ${src.group || 'Group'}`;
  }
  if (src.type === 'match_winner') {
    return `Winner ${src.bracketKey || ''}`;
  }
  return src.label || 'TBD';
}

const QUALIFICATION_ARTICLE_IMAGE = '/assets/aistudio/file_000000008d308207a77639f1199982f0_a8412341.png';

async function evaluateCompetitionProgression(
  tx: TxLike,
  seasonId: number,
  actorUserId: number
): Promise<{
  qualNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>>;
  bracketNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>>;
  newsCreated: boolean;
  seasonCompleted: boolean;
}> {
  const qualNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>> = [];
  const bracketNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>> = [];
  let newsCreated = false;
  let seasonCompleted = false;

  const [season] = await tx.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
  if (!season) return { qualNotifs, bracketNotifs, newsCreated, seasonCompleted };

  const groupTables = await getCompetitionGroupTables(tx, seasonId);
  const allTeams = await tx.select().from(teams);
  const teamMap = new Map(allTeams.map((t) => [t.id, t]));

  // 1. Auto-publish news & notifications when any club mathematically clinches group qualification
  for (const gt of groupTables) {
    for (const row of gt.standings) {
      if (!row.clinchedQualification) continue;
      const qualSlug = `qual-s${seasonId}-g${slugify(gt.groupName || 'grp') || 'grp'}-t${row.teamId}`;
      const existingNews = await tx
        .select({ id: newsAnnouncements.id })
        .from(newsAnnouncements)
        .where(eq(newsAnnouncements.slug, qualSlug))
        .limit(1);
      if (existingNews.length > 0) continue;

      const rem = row.remainingMatches ?? 0;
      const remPhrase =
        rem > 0
          ? ` with ${rem} group match${rem === 1 ? '' : 'es'} still remaining`
          : ' after completing the group stage';
      const summary = `${row.teamName} have mathematically qualified for the knockout stage from ${gt.groupName} (${row.points} pts${remPhrase}) in ${season.name}.`;
      const content = `${summary}\n\nGroup Standings Snapshot (${gt.groupName}):\n• Position: #${row.position}\n• Played: ${row.played} | Points: ${row.points} | GD: ${row.goalDifference >= 0 ? '+' : ''}${row.goalDifference}\n• Qualification Status: Confirmed for the Knockout Stage (Top ${gt.qualifiersCount} advance).`;

      const [createdArticle] = await tx
        .insert(newsAnnouncements)
        .values({
          title: `Qualified! ${row.teamName} Reach the Knockout Stage`,
          slug: qualSlug,
          category: 'tournament_news',
          summary,
          content,
          imageUrl: QUALIFICATION_ARTICLE_IMAGE,
          seasonId,
          status: 'published',
          isImportant: true,
          authorId: actorUserId,
          publishedAt: new Date(),
        })
        .returning();

      newsCreated = true;
      const notif = await dispatchNotification(tx, {
        type: 'announcement',
        title: `Qualified: ${row.teamName} (${gt.groupName})`,
        message: summary,
        linkUrl: `/news?article=${createdArticle.id}`,
        seasonId,
        isImportant: true,
      });
      qualNotifs.push(notif);
    }
  }

  // 2. Resolve knockout stage feeder rules (Winner Group A / 2nd Group B / Winner QF-1 ...)
  const seasonFixtures = await tx
    .select()
    .from(fixtures)
    .where(eq(fixtures.seasonId, seasonId))
    .orderBy(asc(fixtures.id));

  const byBracketKey = new Map<string, typeof fixtures.$inferSelect>();
  for (const fx of seasonFixtures) {
    if (fx.bracketKey) byBracketKey.set(fx.bracketKey, fx);
  }

  const resolveFixtureWinnerTeamId = (feeder: typeof fixtures.$inferSelect): number | null => {
    if (feeder.status !== 'full_time' || !feeder.homeTeamId || !feeder.awayTeamId) {
      return null;
    }
    const hg = feeder.homeScore ?? 0;
    const ag = feeder.awayScore ?? 0;
    if (hg > ag) return feeder.homeTeamId;
    if (ag > hg) return feeder.awayTeamId;
    if (
      feeder.penaltiesHomeScore !== null &&
      feeder.penaltiesHomeScore !== undefined &&
      feeder.penaltiesAwayScore !== null &&
      feeder.penaltiesAwayScore !== undefined
    ) {
      if (feeder.penaltiesHomeScore > feeder.penaltiesAwayScore) return feeder.homeTeamId;
      if (feeder.penaltiesAwayScore > feeder.penaltiesHomeScore) return feeder.awayTeamId;
    }
    const penMatch = (feeder.notes || '').match(/\[PEN_WINNER:(\d+)\]/);
    if (penMatch) {
      const penWinnerId = Number(penMatch[1]);
      if (penWinnerId === feeder.homeTeamId || penWinnerId === feeder.awayTeamId) {
        return penWinnerId;
      }
    }
    return null;
  };

  const resolveSlotTeamId = (rawRule: string): number | null => {
    const src = safeParseKnockoutSource(rawRule);
    if (!src) return null;
    if (src.type === 'team') {
      return Number(src.teamId) > 0 ? Number(src.teamId) : null;
    }
    if (src.type === 'group_rank') {
      const targetKey = (src.group || '').trim().toLowerCase();
      const gt = groupTables.find((g) => g.groupName.trim().toLowerCase() === targetKey);
      if (!gt) return null;
      const row = gt.standings.find((s) => s.position === src.rank);
      if (!row) return null;
      const allGroupMatchesFinished = gt.standings.every(
        (s) => (s.remainingMatches ?? 0) === 0 && !s.liveTag
      );
      if (row.clinchedPosition === src.rank || allGroupMatchesFinished) {
        return row.teamId;
      }
      return null;
    }
    if (src.type === 'match_winner') {
      const feeder = src.bracketKey ? byBracketKey.get(src.bracketKey) : undefined;
      return feeder ? resolveFixtureWinnerTeamId(feeder) : null;
    }
    return null;
  };

  for (const fx of seasonFixtures) {
    if (fx.status !== 'scheduled') continue;
    if (!fx.homeSourceRule && !fx.awaySourceRule) continue;

    const resolvedHome = fx.homeSourceRule ? resolveSlotTeamId(fx.homeSourceRule) : fx.homeTeamId;
    const resolvedAway = fx.awaySourceRule ? resolveSlotTeamId(fx.awaySourceRule) : fx.awayTeamId;

    const nextHome = resolvedHome ?? fx.homeTeamId;
    const nextAway = resolvedAway ?? fx.awayTeamId;

    if (nextHome !== fx.homeTeamId || nextAway !== fx.awayTeamId) {
      const [updatedFx] = await tx
        .update(fixtures)
        .set({
          homeTeamId: nextHome,
          awayTeamId: nextAway,
          updatedAt: new Date(),
        })
        .where(eq(fixtures.id, fx.id))
        .returning();

      if (updatedFx?.bracketKey) {
        byBracketKey.set(updatedFx.bracketKey, updatedFx);
      }

      if (nextHome && nextAway && (!fx.homeTeamId || !fx.awayTeamId)) {
        const hName = teamMap.get(nextHome)?.name ?? 'Home';
        const aName = teamMap.get(nextAway)?.name ?? 'Away';
        const notif = await dispatchNotification(tx, {
          type: 'new_fixture',
          title: `${formatStageLabel(fx.stage, 0)} Confirmed: ${hName} vs ${aName}`,
          message: `Knockout matchup locked in for ${season.name}: ${hName} vs ${aName} (${fx.matchDate} ${fx.kickoffTime}).`,
          linkUrl: `/match/${fx.id}`,
          seasonId,
          isImportant: true,
        });
        bracketNotifs.push(notif);
      }
    }
  }

  // Reload season fixtures cleanly to evaluate completed stages & overall competition completion
  const latestSeasonFx = await tx
    .select()
    .from(fixtures)
    .where(eq(fixtures.seasonId, seasonId))
    .orderBy(asc(fixtures.id));

  // Helper to get Top Scorer(s) & Top Assister(s) for this season (ignoring unidentified pending goals)
  const getSeasonScorerAndAssistLeaders = async () => {
    const seasonClubPlayers = await tx.select().from(players);
    const scorerEvRows = await tx
      .select({
        playerId: matchEvents.playerId,
        playerName: matchEvents.playerName,
        teamId: matchEvents.teamId,
        teamName: teams.name,
        goals: sql<number>`count(*)::int`,
      })
      .from(matchEvents)
      .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
      .innerJoin(teams, eq(matchEvents.teamId, teams.id))
      .where(
        and(
          eq(fixtures.seasonId, seasonId),
          inArray(fixtures.status, ['full_time', 'live']),
          inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
          sql`trim(${matchEvents.playerName}) <> ''`,
          sql`lower(trim(${matchEvents.playerName})) not in ('scorer pending', 'unidentified', 'player')`
        )
      )
      .groupBy(matchEvents.playerId, matchEvents.playerName, matchEvents.teamId, teams.name);

    const assistEvRows = await tx
      .select({
        playerId: matchEvents.assistPlayerId,
        playerName: matchEvents.assistPlayerName,
        teamId: matchEvents.teamId,
        teamName: teams.name,
        assists: sql<number>`count(*)::int`,
      })
      .from(matchEvents)
      .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
      .innerJoin(teams, eq(matchEvents.teamId, teams.id))
      .where(
        and(
          eq(fixtures.seasonId, seasonId),
          inArray(fixtures.status, ['full_time', 'live']),
          inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
          sql`trim(${matchEvents.assistPlayerName}) <> ''`
        )
      )
      .groupBy(
        matchEvents.assistPlayerId,
        matchEvents.assistPlayerName,
        matchEvents.teamId,
        teams.name
      );

    type StatAgg = {
      playerId: number | null;
      playerName: string;
      teamId: number;
      teamName: string;
      count: number;
    };

    const mergeLeaders = (
      rawRows: Array<{
        playerId: number | null;
        playerName: string;
        teamId: number;
        teamName: string;
        count: number;
      }>
    ): StatAgg[] => {
      const merged = new Map<string, StatAgg>();
      for (const r of rawRows) {
        const matched = seasonClubPlayers.find(
          (p) =>
            (r.playerId && p.id === r.playerId) ||
            (p.teamId === r.teamId &&
              (p.fullName.trim().toLowerCase() === r.playerName.trim().toLowerCase() ||
                (p.jerseyName || '').trim().toLowerCase() === r.playerName.trim().toLowerCase()))
        );
        const resolvedId = r.playerId ?? matched?.id ?? null;
        const resolvedName = (matched?.fullName || r.playerName || '').trim();
        if (!resolvedName) continue;
        const key = resolvedId
          ? `id:${resolvedId}:${r.teamId}`
          : `name:${r.teamId}:${resolvedName.toLowerCase()}`;
        const prev = merged.get(key);
        if (prev) {
          prev.count += r.count;
        } else {
          merged.set(key, {
            playerId: resolvedId,
            playerName: resolvedName,
            teamId: r.teamId,
            teamName: r.teamName,
            count: r.count,
          });
        }
      }
      return Array.from(merged.values()).sort(
        (a, b) => b.count - a.count || a.playerName.localeCompare(b.playerName)
      );
    };

    const scorersSorted = mergeLeaders(
      scorerEvRows.map((s) => ({
        playerId: s.playerId,
        playerName: s.playerName,
        teamId: s.teamId,
        teamName: s.teamName,
        count: s.goals,
      }))
    );
    const assistsSorted = mergeLeaders(
      assistEvRows.map((a) => ({
        playerId: a.playerId,
        playerName: a.playerName,
        teamId: a.teamId,
        teamName: a.teamName,
        count: a.assists,
      }))
    );

    const maxGoals = scorersSorted[0]?.count ?? 0;
    const maxAssists = assistsSorted[0]?.count ?? 0;
    return {
      topScorers: maxGoals > 0 ? scorersSorted.filter((s) => s.count === maxGoals) : [],
      topAssisters: maxAssists > 0 ? assistsSorted.filter((a) => a.count === maxAssists) : [],
    };
  };

  // 3. Auto-publish Group Stage Complete & Group Winner News
  for (const gt of groupTables) {
    const groupKey = (gt.groupName || '').trim().toLowerCase();
    const grpFx = latestSeasonFx.filter(
      (f) => (f.groupName || '').trim().toLowerCase() === groupKey && f.status !== 'cancelled'
    );
    if (grpFx.length === 0 || !grpFx.every((f) => f.status === 'full_time')) continue;
    const winner = gt.standings[0];
    if (!winner) continue;

    const grpDoneSlug = `stage-done-s${seasonId}-grp-${slugify(gt.groupName || 'grp') || 'grp'}`;
    const existingGrpNews = await tx
      .select({ id: newsAnnouncements.id })
      .from(newsAnnouncements)
      .where(eq(newsAnnouncements.slug, grpDoneSlug))
      .limit(1);
    if (existingGrpNews.length > 0) continue;

    const qualifiers = gt.standings.slice(0, Math.max(1, gt.qualifiersCount));
    const qualNames = qualifiers.map((q, i) => `#${i + 1} ${q.teamName} (${q.points} pts)`).join(', ');
    const summary = `${gt.groupName} matches are all complete in ${season.name}. ${winner.teamName} finish top of the group with ${winner.points} pts! Advancing: ${qualNames}.`;
    const standLines = gt.standings.map(
      (r) =>
        `${r.position}. ${r.teamName} — ${r.points} pts (P ${r.played}, W ${r.won}, D ${r.drawn}, L ${r.lost}, GD ${r.goalDifference >= 0 ? '+' : ''}${r.goalDifference})${r.qualifies ? ' [Qualified]' : ''}`
    );
    const content = `${summary}\n\nFinal ${gt.groupName} Standings:\n${standLines.join('\n')}`;
    const snapUrl = await buildTopTwoLeadersSnapDataUrl(
      tx,
      gt.standings.slice(0, 2),
      `${winner.teamName} win ${gt.groupName} (${winner.points} pts).`,
      season.name,
      `${gt.groupName.toUpperCase()} WINNERS & RUNNERS-UP`
    );

    const [createdArticle] = await tx
      .insert(newsAnnouncements)
      .values({
        title: `${gt.groupName} Complete: ${winner.teamName} Finish Top!`,
        slug: grpDoneSlug,
        category: 'tournament_news',
        summary,
        content,
        imageUrl: snapUrl,
        seasonId,
        status: 'published',
        isImportant: true,
        authorId: actorUserId,
        publishedAt: new Date(),
      })
      .returning();

    newsCreated = true;
    const notif = await dispatchNotification(tx, {
      type: 'announcement',
      title: `${gt.groupName} Winner: ${winner.teamName}`,
      message: summary,
      linkUrl: `/news?article=${createdArticle.id}`,
      seasonId,
      isImportant: true,
    });
    bracketNotifs.push(notif);
  }

  // 4. Auto-publish Knockout Round Completion News (R16, QF, SF, 3rd Place)
  const intermediateKnockoutStages = ['round_of_16', 'quarter_final', 'semi_final', 'third_place'] as const;
  for (const st of intermediateKnockoutStages) {
    const stFx = latestSeasonFx.filter((f) => f.stage === st && f.status !== 'cancelled');
    if (stFx.length === 0 || !stFx.every((f) => f.status === 'full_time')) continue;

    const stDoneSlug = `stage-done-s${seasonId}-${slugify(st)}`;
    const existingStNews = await tx
      .select({ id: newsAnnouncements.id })
      .from(newsAnnouncements)
      .where(eq(newsAnnouncements.slug, stDoneSlug))
      .limit(1);
    if (existingStNews.length > 0) continue;

    const stageName = formatStageLabel(st, 0);
    const matchSummaries: string[] = [];
    const winnerNames: string[] = [];
    for (const f of stFx) {
      const hName = teamMap.get(f.homeTeamId ?? 0)?.name ?? 'Home';
      const aName = teamMap.get(f.awayTeamId ?? 0)?.name ?? 'Away';
      const wId = resolveFixtureWinnerTeamId(f);
      const wName = wId ? teamMap.get(wId)?.name : null;
      if (wName) winnerNames.push(wName);
      const penSuffix = formatPenaltySuffix(f.penaltiesHomeScore, f.penaltiesAwayScore);
      matchSummaries.push(
        `• ${hName} ${f.homeScore ?? 0} - ${f.awayScore ?? 0} ${aName}${penSuffix}${wName ? ` — ${wName} advance` : ''}`
      );
    }

    const summary = `All ${stageName} matches in ${season.name} are complete${winnerNames.length > 0 ? `. Winners: ${winnerNames.join(', ')}.` : '.'}`;
    const content = `${summary}\n\n${stageName} Results:\n${matchSummaries.join('\n')}`;
    const [createdArticle] = await tx
      .insert(newsAnnouncements)
      .values({
        title: `${stageName} Complete — ${season.name}`,
        slug: stDoneSlug,
        category: 'tournament_news',
        summary,
        content,
        imageUrl: QUALIFICATION_ARTICLE_IMAGE,
        seasonId,
        status: 'published',
        isImportant: true,
        authorId: actorUserId,
        publishedAt: new Date(),
      })
      .returning();

    newsCreated = true;
    const notif = await dispatchNotification(tx, {
      type: 'announcement',
      title: `${stageName} Complete (${season.name})`,
      message: summary,
      linkUrl: `/news?article=${createdArticle.id}`,
      seasonId,
      isImportant: true,
    });
    bracketNotifs.push(notif);
  }

  // 5. Auto-declare Season Champions, Top Scorers & Top Assisters when ALL games in competition are over
  const activeCompFx = latestSeasonFx.filter((f) => f.status !== 'cancelled');
  const allActiveMatchesFinished =
    activeCompFx.length > 0 && activeCompFx.every((f) => f.status === 'full_time');

  if (allActiveMatchesFinished) {
    const compType = (season.competitionType || 'league').trim();
    const finalFx = latestSeasonFx.find((f) => f.stage === 'final' && f.status === 'full_time') ?? null;
    const hasPendingKnockout =
      (compType === 'cup_groups_knockout' || compType === 'knockout') && !finalFx;

    if (!hasPendingKnockout) {
      const champNewsSlug = `champ-declared-s${seasonId}`;
      const existingChampNews = await tx
        .select({ id: newsAnnouncements.id })
        .from(newsAnnouncements)
        .where(eq(newsAnnouncements.slug, champNewsSlug))
        .limit(1);

      const effStandings = await getEffectiveSeasonStandingsWithLive(tx, seasonId);
      let championId: number | null = null;
      let runnerUpId: number | null = null;

      if (finalFx) {
        championId = resolveFixtureWinnerTeamId(finalFx);
        if (championId && finalFx.homeTeamId && finalFx.awayTeamId) {
          runnerUpId = championId === finalFx.homeTeamId ? finalFx.awayTeamId : finalFx.homeTeamId;
        }
      } else if (effStandings.standings.length > 0) {
        championId = effStandings.standings[0].teamId;
        runnerUpId = effStandings.standings[1]?.teamId ?? null;
      }

      if (championId) {
        const champTeam = teamMap.get(championId);
        const runnerTeam = runnerUpId ? teamMap.get(runnerUpId) : undefined;
        const { topScorers, topAssisters } = await getSeasonScorerAndAssistLeaders();

        if (season.championTeamId !== championId) {
          await tx
            .update(seasons)
            .set({ championTeamId: championId, updatedAt: new Date() })
            .where(eq(seasons.id, seasonId));
        }

        // Persist official season awards (Champion, Top Scorer / Golden Boot, Top Assister / Playmaker)
        const existingAwards = await tx
          .select()
          .from(awards)
          .where(eq(awards.seasonId, seasonId));

        if (
          champTeam &&
          !existingAwards.some((a) => a.category === 'champion')
        ) {
          const champMetric = finalFx
            ? `Final ${finalFx.homeScore ?? 0}-${finalFx.awayScore ?? 0}${formatPenaltySuffix(finalFx.penaltiesHomeScore, finalFx.penaltiesAwayScore)}`
            : effStandings.standings[0]
              ? `${effStandings.standings[0].points} pts`
              : 'Champions';
          await tx.insert(awards).values({
            seasonId,
            title: `${season.name} Champions`,
            category: 'champion',
            teamId: champTeam.id,
            playerId: null,
            recipientName: champTeam.name,
            metricValue: champMetric,
            notes: `Auto-declared after completing all ${activeCompFx.length} fixtures in ${season.name}.`,
          });
        }

        if (
          topScorers.length > 0 &&
          !existingAwards.some((a) => a.category === 'golden_boot')
        ) {
          for (const sc of topScorers) {
            await tx.insert(awards).values({
              seasonId,
              title: `${season.name} Top Scorer (Golden Boot)`,
              category: 'golden_boot',
              teamId: sc.teamId,
              playerId: sc.playerId,
              recipientName: sc.playerName,
              metricValue: `${sc.count} goal${sc.count === 1 ? '' : 's'}`,
              notes: `Club: ${sc.teamName}`,
            });
          }
        }

        if (
          topAssisters.length > 0 &&
          !existingAwards.some((a) => a.category === 'playmaker')
        ) {
          for (const asst of topAssisters) {
            await tx.insert(awards).values({
              seasonId,
              title: `${season.name} Top Assister (Playmaker)`,
              category: 'playmaker',
              teamId: asst.teamId,
              playerId: asst.playerId,
              recipientName: asst.playerName,
              metricValue: `${asst.count} assist${asst.count === 1 ? '' : 's'}`,
              notes: `Club: ${asst.teamName}`,
            });
          }
        }

        if (existingChampNews.length === 0 && champTeam) {
          const scorerLine =
            topScorers.length > 0
              ? topScorers
                  .map((s) => `${s.playerName} (${s.teamName}) — ${s.count} goal${s.count === 1 ? '' : 's'}`)
                  .join(', ')
              : 'No individual goal scorers recorded';
          const assistLine =
            topAssisters.length > 0
              ? topAssisters
                  .map((a) => `${a.playerName} (${a.teamName}) — ${a.count} assist${a.count === 1 ? '' : 's'}`)
                  .join(', ')
              : 'No individual assists recorded';

          const finalDetailText = finalFx
            ? ` after winning the Final (${teamMap.get(finalFx.homeTeamId ?? 0)?.name ?? 'Home'} ${finalFx.homeScore ?? 0}-${finalFx.awayScore ?? 0} ${teamMap.get(finalFx.awayTeamId ?? 0)?.name ?? 'Away'}${formatPenaltySuffix(finalFx.penaltiesHomeScore, finalFx.penaltiesAwayScore)})`
            : effStandings.standings[0]
              ? ` finishing #1 with ${effStandings.standings[0].points} points (GD ${effStandings.standings[0].goalDifference >= 0 ? '+' : ''}${effStandings.standings[0].goalDifference})`
              : '';

          const summary = `All ${activeCompFx.length} fixtures in ${season.name} are complete! ${champTeam.name} are officially crowned Champions${finalDetailText}. Top Scorer: ${scorerLine}. Top Assister: ${assistLine}.`;
          const contentParts = [
            `${champTeam.name} have officially lifted the ${season.name} title${finalDetailText}!`,
            ...(runnerTeam ? [`Runners-Up: ${runnerTeam.name}`] : []),
            '',
            'Official Season Awards:',
            `• Champions: ${champTeam.name}`,
            `• Golden Boot (Top Scorer${topScorers.length > 1 ? 's' : ''}): ${scorerLine}`,
            `• Playmaker (Top Assister${topAssisters.length > 1 ? 's' : ''}): ${assistLine}`,
          ];
          if (effStandings.standings.length > 0 && !finalFx) {
            contentParts.push(
              '',
              'Final Top 3 Standings:',
              ...effStandings.standings
                .slice(0, 3)
                .map(
                  (r) =>
                    `${r.position}. ${r.teamName} — ${r.points} pts (P ${r.played}, W ${r.won}, D ${r.drawn}, L ${r.lost}, GD ${r.goalDifference >= 0 ? '+' : ''}${r.goalDifference})`
                )
            );
          }

          let snapRows: LeaderSnapStandingRow[] = effStandings.standings.slice(0, 2);
          if (snapRows.length === 0 || finalFx) {
            const list: LeaderSnapStandingRow[] = [];
            list.push({
              position: 1,
              teamId: champTeam.id,
              played: effStandings.standings.find((s) => s.teamId === champTeam.id)?.played ?? 1,
              won: effStandings.standings.find((s) => s.teamId === champTeam.id)?.won ?? 1,
              drawn: effStandings.standings.find((s) => s.teamId === champTeam.id)?.drawn ?? 0,
              lost: effStandings.standings.find((s) => s.teamId === champTeam.id)?.lost ?? 0,
              goalDifference:
                effStandings.standings.find((s) => s.teamId === champTeam.id)?.goalDifference ?? 0,
              points: effStandings.standings.find((s) => s.teamId === champTeam.id)?.points ?? 3,
              teamName: champTeam.name,
              shortName: champTeam.shortName,
              badgeUrl: champTeam.badgeUrl,
              primaryColor: champTeam.primaryColor,
            });
            if (runnerTeam) {
              list.push({
                position: 2,
                teamId: runnerTeam.id,
                played: effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.played ?? 1,
                won: effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.won ?? 0,
                drawn: effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.drawn ?? 0,
                lost: effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.lost ?? 1,
                goalDifference:
                  effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.goalDifference ?? 0,
                points: effStandings.standings.find((s) => s.teamId === runnerTeam.id)?.points ?? 0,
                teamName: runnerTeam.name,
                shortName: runnerTeam.shortName,
                badgeUrl: runnerTeam.badgeUrl,
                primaryColor: runnerTeam.primaryColor,
              });
            }
            snapRows = list;
          }

          const snapImg =
            snapRows.length > 0
              ? await buildTopTwoLeadersSnapDataUrl(
                  tx,
                  snapRows,
                  `${champTeam.name} crowned ${season.name} Champions! Golden Boot: ${topScorers[0]?.playerName ?? 'N/A'}`,
                  season.name,
                  'CHAMPIONS & RUNNERS-UP'
                )
              : QUALIFICATION_ARTICLE_IMAGE;

          const [createdChampArticle] = await tx
            .insert(newsAnnouncements)
            .values({
              title: `CHAMPIONS! ${champTeam.name} Win ${season.name}!`,
              slug: champNewsSlug,
              category: 'tournament_news',
              summary,
              content: contentParts.join('\n'),
              imageUrl: snapImg,
              seasonId,
              status: 'published',
              isImportant: true,
              authorId: actorUserId,
              publishedAt: new Date(),
            })
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: actorUserId,
            actorEmail: 'system',
            actorRole: 'SYSTEM',
            action: 'AUTO_DECLARE_CHAMPION',
            entityType: 'season',
            entityId: String(seasonId),
            summary: `Auto-declared ${champTeam.name} as ${season.name} Champions (Top Scorer: ${scorerLine}; Top Assister: ${assistLine}).`,
          });

          newsCreated = true;
          seasonCompleted = true;
          const notif = await dispatchNotification(tx, {
            type: 'announcement',
            title: `Champions Crowned: ${champTeam.name}!`,
            message: summary,
            linkUrl: `/news?article=${createdChampArticle.id}`,
            seasonId,
            isImportant: true,
          });
          bracketNotifs.push(notif);
        }
      }
    }
  }

  return { qualNotifs, bracketNotifs, newsCreated, seasonCompleted };
}

async function resolveSeasonId(requestedSeasonId?: unknown): Promise<number | null> {
  const parsed = Number(requestedSeasonId);
  if (Number.isInteger(parsed) && parsed > 0) {
    const found = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, parsed)).limit(1);
    if (found.length > 0) return found[0].id;
  }
  const allSeasons = await db.select().from(seasons);
  const prioritized = sortSeasonsByPriority(allSeasons);
  return prioritized[0]?.id ?? null;
}

function computeLiveMinute(fx: {
  status: string;
  liveMinute: number | null;
  liveBaseMinute: number | null;
  liveClockStartedAt: Date | null;
  livePeriod?: string;
  addedTimeFirstHalf?: number;
  addedTimeSecondHalf?: number;
  extraTimeEnabled?: boolean;
  addedTimeEtFirstHalf?: number;
  addedTimeEtSecondHalf?: number;
  halfDurationMinutes?: number | null;
}): number | null {
  if (fx.status !== 'live') return fx.liveMinute;
  const halfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
  const fullDur = halfDur * 2;
  const etHalfDur = Math.max(5, Math.round(halfDur / 3));
  const etEnd1 = fullDur + etHalfDur;
  const etEnd2 = fullDur + etHalfDur * 2;
  const base = fx.liveBaseMinute ?? fx.liveMinute ?? 1;
  if (!fx.liveClockStartedAt) return base;
  const elapsedMins = Math.max(
    0,
    Math.floor((Date.now() - new Date(fx.liveClockStartedAt).getTime()) / 60000)
  );
  const raw = base + elapsedMins;
  if (fx.livePeriod === '1st Half' && (fx.addedTimeFirstHalf ?? 0) > 0) {
    return Math.min(halfDur + (fx.addedTimeFirstHalf ?? 0), raw);
  }
  if ((fx.livePeriod === '2nd Half' || fx.livePeriod === 'Added Time') && (fx.addedTimeSecondHalf ?? 0) > 0) {
    return Math.min(fullDur + (fx.addedTimeSecondHalf ?? 0), raw);
  }
  if (fx.livePeriod === 'ET 1st Half') {
    return Math.min(etEnd1 + Math.max(0, fx.addedTimeEtFirstHalf ?? 0), raw);
  }
  if (fx.livePeriod === 'ET 2nd Half') {
    return Math.min(etEnd2 + Math.max(0, fx.addedTimeEtSecondHalf ?? 0), raw);
  }
  return Math.min(fullDur + 45, raw);
}

async function enrichFixtures(fixtureRows: Array<typeof fixtures.$inferSelect>) {
  if (fixtureRows.length === 0) return [];
  const allTeams = await db.select().from(teams);
  const allVenues = await db.select().from(venues);
  const allSeasons = await db.select().from(seasons);
  const fixtureIds = fixtureRows.map((f) => f.id);
  const seasonIds = Array.from(new Set(fixtureRows.map((f) => f.seasonId)));
  const results = await db
    .select()
    .from(matchResults)
    .where(inArray(matchResults.fixtureId, fixtureIds));
  const eventRows = await db
    .select()
    .from(matchEvents)
    .where(inArray(matchEvents.fixtureId, fixtureIds));
  const standingRows =
    seasonIds.length > 0
      ? await db
          .select()
          .from(seasonStandings)
          .where(inArray(seasonStandings.seasonId, seasonIds))
      : [];

  const teamMap = new Map(allTeams.map((t) => [t.id, t]));
  const venueMap = new Map(allVenues.map((v) => [v.id, v]));
  const seasonMap = new Map(allSeasons.map((s) => [s.id, s]));
  const resultMap = new Map(results.map((r) => [r.fixtureId, r]));
  const eventsByFixture = new Map<number, Array<typeof matchEvents.$inferSelect>>();
  for (const ev of eventRows) {
    const arr = eventsByFixture.get(ev.fixtureId) ?? [];
    arr.push(ev);
    eventsByFixture.set(ev.fixtureId, arr);
  }
  const standingMap = new Map(standingRows.map((s) => [`${s.seasonId}-${s.teamId}`, s]));

  const buildStanding = (seasonId: number, teamId: number) => {
    const st = standingMap.get(`${seasonId}-${teamId}`);
    if (!st) return null;
    return {
      position: st.position,
      played: st.played,
      won: st.won,
      drawn: st.drawn,
      lost: st.lost,
      goalsFor: st.goalsFor,
      goalsAgainst: st.goalsAgainst,
      goalDifference: st.goalDifference,
      points: st.points,
      form: st.form,
    };
  };

  return fixtureRows.map((f) => {
    const home = f.homeTeamId ? teamMap.get(f.homeTeamId) : undefined;
    const away = f.awayTeamId ? teamMap.get(f.awayTeamId) : undefined;
    const homeStanding = f.homeTeamId ? buildStanding(f.seasonId, f.homeTeamId) : null;
    const awayStanding = f.awayTeamId ? buildStanding(f.seasonId, f.awayTeamId) : null;
    const venue = f.venueId ? venueMap.get(f.venueId) : null;
    const season = seasonMap.get(f.seasonId);
    const res = resultMap.get(f.id);
    const computedMinute = computeLiveMinute(f);
    const fxEvents = eventsByFixture.get(f.id) ?? [];
    const activePlayers = computeActivePlayersCount(fxEvents, f.homeTeamId ?? 0, f.awayTeamId ?? 0);
    const redCards = computeTeamRedCards(fxEvents, f.homeTeamId ?? 0, f.awayTeamId ?? 0);
    return {
      ...f,
      stage: f.stage || 'matchday',
      groupName: f.groupName ?? '',
      homePlaceholder: f.homePlaceholder ?? '',
      awayPlaceholder: f.awayPlaceholder ?? '',
      bracketKey: f.bracketKey ?? '',
      homeSourceRule: f.homeSourceRule ?? '',
      awaySourceRule: f.awaySourceRule ?? '',
      halfDurationMinutes: f.halfDurationMinutes ?? 45,
      liveMinute: computedMinute,
      liveBaseMinute: f.liveBaseMinute ?? f.liveMinute ?? null,
      liveClockStartedAt: f.liveClockStartedAt ? f.liveClockStartedAt.toISOString() : null,
      liveClockRunning: f.status === 'live' && Boolean(f.liveClockStartedAt),
      addedTimeFirstHalf: f.addedTimeFirstHalf ?? 0,
      addedTimeSecondHalf: f.addedTimeSecondHalf ?? 0,
      extraTimeEnabled: Boolean(f.extraTimeEnabled),
      addedTimeEtFirstHalf: f.addedTimeEtFirstHalf ?? 0,
      addedTimeEtSecondHalf: f.addedTimeEtSecondHalf ?? 0,
      penaltiesHomeScore: f.penaltiesHomeScore ?? null,
      penaltiesAwayScore: f.penaltiesAwayScore ?? null,
      activePlayersHome: activePlayers.home,
      activePlayersAway: activePlayers.away,
      redCardsHome: redCards.home,
      redCardsAway: redCards.away,
      seasonName: season?.name ?? '',
      venueName: venue?.name ?? 'TBD',
      venueLocation: venue?.location ?? '',
      homeTeam: home
        ? {
            id: home.id,
            name: home.name,
            shortName: home.shortName,
            badgeUrl: home.badgeUrl,
            primaryColor: home.primaryColor,
            secondaryColor: home.secondaryColor,
            managerName: home.managerName || '',
            managerPhotoUrl: home.managerPhotoUrl || '',
            assistantManagers: parseAssistantManagerProfiles(
              home.assistantManagerProfiles,
              home.assistantManagers
            ).map((p) => p.name),
            assistantManagerProfiles: parseAssistantManagerProfiles(
              home.assistantManagerProfiles,
              home.assistantManagers
            ),
            form: homeStanding?.form ?? '',
            standing: homeStanding,
          }
        : null,
      awayTeam: away
        ? {
            id: away.id,
            name: away.name,
            shortName: away.shortName,
            badgeUrl: away.badgeUrl,
            primaryColor: away.primaryColor,
            secondaryColor: away.secondaryColor,
            managerName: away.managerName || '',
            managerPhotoUrl: away.managerPhotoUrl || '',
            assistantManagers: parseAssistantManagerProfiles(
              away.assistantManagerProfiles,
              away.assistantManagers
            ).map((p) => p.name),
            assistantManagerProfiles: parseAssistantManagerProfiles(
              away.assistantManagerProfiles,
              away.assistantManagers
            ),
            form: awayStanding?.form ?? '',
            standing: awayStanding,
          }
        : null,
      resultStatus: res?.status ?? null,
      hasReport: Boolean(res?.matchReport),
    };
  });
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));

  const LIVE_SOURCE_ORIGIN = 'https://itex-league.ai.studio';
  const LIVE_SOURCE_HOSTS = new Set(['itex-league.ai.studio', 'www.itex-league.ai.studio']);

  const getRequestHost = (req: express.Request): string => {
    const forwarded = req.headers['x-forwarded-host'];
    const raw =
      (Array.isArray(forwarded) ? forwarded[0] : forwarded) ||
      req.headers.host ||
      req.hostname ||
      '';
    return raw.split(',')[0].trim().split(':')[0].toLowerCase();
  };

  const shouldProxyPublicFromLiveSource = (req: express.Request): boolean => {
    if (process.env.DISABLE_LIVE_SOURCE_PROXY === '1') return false;
    if (req.headers['x-itex-live-proxy'] === '1') return false;
    if (req.path === '/download-apk' || req.path.startsWith('/download-apk/')) return false;
    if (req.path === '/chat' || req.path.startsWith('/chat/')) return false;
    if (/^\/matches\/\d+\/chat(\/|$)/.test(req.path)) return false;
    const isReadMethod = req.method === 'GET' || req.method === 'HEAD';
    const isPushMutation =
      req.method === 'POST' &&
      (req.path === '/push/subscribe' || req.path === '/push/unsubscribe');
    if (!isReadMethod && !isPushMutation) return false;
    const host = getRequestHost(req);
    if (!host || LIVE_SOURCE_HOSTS.has(host)) return false;
    return (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host.startsWith('ais-dev-') ||
      host.startsWith('ais-pre-')
    );
  };

  // In preview/dev environments, mirror live public data, media, and SSE updates
  // from https://itex-league.ai.studio so edits made in the live admin appear here.
  app.use('/api/public', async (req, res, next) => {
    if (!shouldProxyPublicFromLiveSource(req)) {
      next();
      return;
    }

    let targetUrl: URL;
    try {
      targetUrl = new URL(req.originalUrl, LIVE_SOURCE_ORIGIN);
    } catch {
      next();
      return;
    }
    if (
      targetUrl.origin !== LIVE_SOURCE_ORIGIN ||
      !targetUrl.pathname.startsWith('/api/public/')
    ) {
      next();
      return;
    }

    const isSse = req.path === '/events' || req.path.startsWith('/events/');
    const isMedia = req.path.startsWith('/media/');
    const controller = new AbortController();
    let timedOut = false;
    const timeoutId = isSse
      ? null
      : setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, isMedia ? 20000 : 10000);

    const handleClientClose = () => {
      if (!res.writableEnded && !controller.signal.aborted) {
        controller.abort();
      }
    };
    res.on('close', handleClientClose);

    try {
      const forwardHeaders: Record<string, string> = {
        'x-itex-live-proxy': '1',
      };
      if (typeof req.headers.accept === 'string') forwardHeaders.accept = req.headers.accept;
      if (typeof req.headers.range === 'string') forwardHeaders.range = req.headers.range;
      if (typeof req.headers['user-agent'] === 'string') {
        forwardHeaders['user-agent'] = req.headers['user-agent'];
      }
      if (typeof req.headers['if-none-match'] === 'string') {
        forwardHeaders['if-none-match'] = req.headers['if-none-match'];
      }
      if (typeof req.headers['last-event-id'] === 'string') {
        forwardHeaders['last-event-id'] = req.headers['last-event-id'];
      }

      const fetchInit: RequestInit = {
        method: req.method,
        headers: forwardHeaders,
        signal: controller.signal,
        redirect: 'manual',
      };
      if (req.method === 'POST') {
        forwardHeaders['content-type'] = 'application/json';
        fetchInit.body = JSON.stringify(req.body ?? {});
      }

      const upstream = await fetch(targetUrl.toString(), fetchInit);

      if (timeoutId) clearTimeout(timeoutId);

      if (upstream.status >= 500 || (upstream.status >= 300 && upstream.status < 400 && upstream.status !== 304)) {
        res.off('close', handleClientClose);
        next();
        return;
      }

      const upstreamContentType = (upstream.headers.get('content-type') || '').toLowerCase();
      const wantsOptimizedProxyImage = req.query.opt === 'hero' || Boolean(req.query.w);
      const shouldOptimizeProxiedHero =
        isMedia &&
        wantsOptimizedProxyImage &&
        !req.headers.range &&
        upstream.status === 200 &&
        upstreamContentType.startsWith('image/') &&
        upstreamContentType !== 'image/svg+xml' &&
        upstreamContentType !== 'image/gif' &&
        upstreamContentType !== 'image/x-icon' &&
        Boolean(upstream.body);

      if (shouldOptimizeProxiedHero) {
        const targetWidth = resolveHeroTargetWidth(req.query.w);
        const preserveAlpha = req.query.opt === 'badge' || targetWidth <= 256;
        const upstreamEtag = upstream.headers.get('etag') || req.originalUrl;
        const heroEtag = `${upstreamEtag.replace(/"$/g, '')}-opt-${targetWidth}${preserveAlpha ? 'a' : ''}"`;
        const cacheControl = req.query.v
          ? 'public, max-age=31536000, immutable'
          : 'public, max-age=86400, stale-while-revalidate=604800';
        const cacheKey = `proxy:${req.path}:${upstreamEtag}:${targetWidth}:${preserveAlpha ? 'a' : 'j'}`;

        res.setHeader('ETag', heroEtag);
        res.setHeader('Cache-Control', cacheControl);
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.setHeader('X-Itex-Source', 'live-optimized');

        if (req.headers['if-none-match'] === heroEtag) {
          res.status(304);
          res.off('close', handleClientClose);
          res.end();
          return;
        }

        let cached = optimizedMediaCache.get(cacheKey);
        if (!cached) {
          const rawBuf = Buffer.from(await upstream.arrayBuffer());
          cached = await resizeImageForDelivery(
            rawBuf,
            upstreamContentType || 'image/jpeg',
            targetWidth,
            preserveAlpha
          );
          setOptimizedMediaCache(cacheKey, cached);
        }

        res.status(200);
        res.setHeader('Content-Type', cached.mimeType);
        res.setHeader('Content-Length', cached.buffer.length);
        res.off('close', handleClientClose);
        res.end(cached.buffer);
        return;
      }

      res.status(upstream.status);
      if (isSse) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
      } else {
        const passThroughHeaders = [
          'content-type',
          'cache-control',
          'pragma',
          'expires',
          'etag',
          'accept-ranges',
          'content-range',
          'content-disposition',
        ];
        for (const h of passThroughHeaders) {
          const val = upstream.headers.get(h);
          if (val) res.setHeader(h, val);
        }
        if (!isMedia && !res.getHeader('Cache-Control')) {
          res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
          res.setHeader('Pragma', 'no-cache');
        }
      }
      res.setHeader('X-Itex-Source', 'live');

      if (req.method === 'HEAD' || upstream.status === 204 || upstream.status === 304 || !upstream.body) {
        res.off('close', handleClientClose);
        res.end();
        return;
      }

      res.flushHeaders();
      const reader = upstream.body.getReader();
      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done || res.writableEnded || res.destroyed) break;
          if (value && value.byteLength > 0) {
            res.write(Buffer.from(value));
          }
        }
      } finally {
        reader.releaseLock();
      }
      res.off('close', handleClientClose);
      if (!res.writableEnded) res.end();
    } catch {
      if (timeoutId) clearTimeout(timeoutId);
      res.off('close', handleClientClose);
      if (!res.headersSent && !res.destroyed && (!controller.signal.aborted || timedOut)) {
        next();
        return;
      }
      if (!res.writableEnded) {
        res.end();
      }
    }
  });

  // Lazy DB seed check on API requests (never probes DB on module load)
  app.use('/api', async (req, res, next) => {
    try {
      if (!req.path.startsWith('/public/media') && !req.path.startsWith('/public/events')) {
        res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, proxy-revalidate');
        res.setHeader('Pragma', 'no-cache');
      }
      await ensureInitialData();
      next();
    } catch (err) {
      console.error('Database initialization error:', err);
      next(err);
    }
  });

  // =========================================================================
  // PUBLIC MEDIA STREAMING & STATIC SERVING (Range supported for MP4/WebM)
  // =========================================================================
  app.get('/api/public/media/:id', async (req, res) => {
    try {
      const id = Number(req.params.id);
      if (!Number.isInteger(id) || id <= 0) {
        res.status(400).json({ error: 'Invalid media asset ID.' });
        return;
      }

      const [asset] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
      if (!asset) {
        res.status(404).json({ error: 'Media asset not found.' });
        return;
      }

      const buffer = Buffer.from(asset.dataBase64, 'base64');
      const hasVersion = Boolean(req.query.v);
      const cacheControl = hasVersion
        ? 'public, max-age=31536000, immutable'
        : 'public, max-age=86400, stale-while-revalidate=604800';
      const rangeHeader = req.headers.range;
      const wantsOptimizedImage = req.query.opt === 'hero' || Boolean(req.query.w);
      const isOptimizableImage =
        wantsOptimizedImage &&
        !rangeHeader &&
        asset.mimeType.startsWith('image/') &&
        asset.mimeType !== 'image/svg+xml' &&
        asset.mimeType !== 'image/gif' &&
        asset.mimeType !== 'image/x-icon';

      if (isOptimizableImage) {
        const targetWidth = resolveHeroTargetWidth(req.query.w);
        const preserveAlpha =
          req.query.opt === 'badge' ||
          targetWidth <= 256 ||
          ['league_logos', 'team_badges', 'award_images'].includes(asset.category);
        const etag = `"media-${asset.id}-${asset.updatedAt.getTime()}-opt-${targetWidth}${preserveAlpha ? 'a' : ''}"`;
        res.setHeader('ETag', etag);
        res.setHeader('Cache-Control', cacheControl);
        res.setHeader('X-Content-Type-Options', 'nosniff');

        if (req.headers['if-none-match'] === etag) {
          res.status(304).end();
          return;
        }

        const cacheKey = `${asset.id}:${asset.updatedAt.getTime()}:${targetWidth}:${preserveAlpha ? 'a' : 'j'}`;
        let cached = optimizedMediaCache.get(cacheKey);
        if (!cached) {
          cached = await resizeImageForDelivery(buffer, asset.mimeType, targetWidth, preserveAlpha);
          setOptimizedMediaCache(cacheKey, cached);
        }

        res.setHeader('Content-Type', cached.mimeType);
        res.setHeader('Content-Length', cached.buffer.length);
        res.end(cached.buffer);
        return;
      }

      const total = buffer.length;
      const etag = `"media-${asset.id}-${asset.updatedAt.getTime()}"`;

      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', cacheControl);
      res.setHeader('X-Content-Type-Options', 'nosniff');

      if (!rangeHeader && req.headers['if-none-match'] === etag) {
        res.status(304).end();
        return;
      }

      if (rangeHeader && /^bytes=\d*-\d*$/.test(rangeHeader)) {
        const [startStr, endStr] = rangeHeader.replace('bytes=', '').split('-');
        const start = startStr ? parseInt(startStr, 10) : 0;
        const end = endStr ? Math.min(parseInt(endStr, 10), total - 1) : total - 1;

        if (Number.isNaN(start) || Number.isNaN(end) || start > end || start >= total) {
          res.status(416).setHeader('Content-Range', `bytes */${total}`).end();
          return;
        }

        const chunk = buffer.subarray(start, end + 1);
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${total}`);
        res.setHeader('Content-Length', chunk.length);
        res.end(chunk);
        return;
      }

      res.setHeader('Content-Length', total);
      res.end(buffer);
    } catch (err) {
      console.error('Public media error:', err);
      res.status(500).json({ error: 'Failed to serve media asset.' });
    }
  });

  // =========================================================================
  // REAL-TIME SSE STREAM
  // =========================================================================
  app.get('/api/public/events', (req, res) => {
    void req;
    registerSseClient(res);
  });

  // =========================================================================
  // NATIVE ANDROID APK DOWNLOAD
  // =========================================================================
  const serveAndroidApk = (req: express.Request, res: express.Response) => {
    const candidates = [
      path.resolve(__dirname, 'public', 'downloads', 'itex-league.apk'),
      path.resolve(__dirname, 'dist', 'downloads', 'itex-league.apk'),
    ];
    const apkPath = candidates.find((p) => fs.existsSync(p));
    if (!apkPath) {
      res.status(404).json({ error: 'Android APK package is not available right now.' });
      return;
    }
    const stat = fs.statSync(apkPath);
    const totalSize = stat.size;
    const etag = `"itex-apk-${totalSize}-${Math.floor(stat.mtimeMs)}"`;

    res.setHeader('Content-Type', 'application/vnd.android.package-archive');
    res.setHeader('Content-Disposition', 'attachment; filename="itex-league.apk"');
    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('ETag', etag);
    res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const rangeHeader = req.headers.range;
    if (rangeHeader && typeof rangeHeader === 'string' && rangeHeader.startsWith('bytes=')) {
      const match = /^bytes=(\d*)-(\d*)$/.exec(rangeHeader.trim());
      if (match) {
        const start = match[1] ? parseInt(match[1], 10) : 0;
        const end = match[2] ? Math.min(parseInt(match[2], 10), totalSize - 1) : totalSize - 1;
        if (Number.isNaN(start) || Number.isNaN(end) || start < 0 || start > end || start >= totalSize) {
          res.setHeader('Content-Range', `bytes */${totalSize}`);
          res.status(416).end();
          return;
        }
        const chunkLength = end - start + 1;
        res.status(206);
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
        res.setHeader('Content-Length', String(chunkLength));
        if (req.method === 'HEAD') {
          res.end();
          return;
        }
        const stream = fs.createReadStream(apkPath, { start, end });
        stream.on('error', () => {
          if (!res.headersSent) res.status(500).end();
          else res.destroy();
        });
        req.on('close', () => stream.destroy());
        stream.pipe(res);
        return;
      }
    }

    res.setHeader('Content-Length', String(totalSize));
    if (req.method === 'HEAD') {
      res.status(200).end();
      return;
    }
    const stream = fs.createReadStream(apkPath);
    stream.on('error', () => {
      if (!res.headersSent) res.status(500).end();
      else res.destroy();
    });
    req.on('close', () => stream.destroy());
    stream.pipe(res);
  };

  app.get('/downloads/itex-league.apk', serveAndroidApk);
  app.head('/downloads/itex-league.apk', serveAndroidApk);
  app.get('/api/public/download-apk', serveAndroidApk);
  app.head('/api/public/download-apk', serveAndroidApk);

  // =========================================================================
  // PUBLIC API ROUTES (No authentication required)
  // =========================================================================
  app.get('/api/public/bootstrap', async (_req, res) => {
    try {
      await promoteScheduledNews();
      const rawSeasons = await db.select().from(seasons);
      const allSeasons = sortSeasonsByPriority(rawSeasons);
      const allVenues = await db.select().from(venues).orderBy(asc(venues.name));
      const recentNotifications = await db
        .select()
        .from(notifications)
        .orderBy(desc(notifications.createdAt))
        .limit(25);
      const activeSeason = allSeasons.find((s) => s.status === 'active') ?? allSeasons[0] ?? null;
      let vapidPublicKey = '';
      try {
        const vapid = await ensureVapidConfig();
        vapidPublicKey = vapid.publicKey;
      } catch (err) {
        console.warn('VAPID configuration warning:', err);
      }
      const siteConfig = await getPublishedSiteConfigBundle();
      const liveRows = await db
        .select({ id: fixtures.id })
        .from(fixtures)
        .where(eq(fixtures.status, 'live'));

      res.json({
        seasons: allSeasons,
        activeSeasonId: activeSeason?.id ?? null,
        venues: allVenues,
        notifications: recentNotifications,
        vapidPublicKey,
        siteConfig,
        liveMatchCount: liveRows.length,
      });
    } catch (err) {
      console.error('Bootstrap error:', err);
      res.status(500).json({ error: 'Failed to load tournament configuration.' });
    }
  });

  app.get('/api/public/home', async (req, res) => {
    try {
      await promoteScheduledNews();
      const seasonId = await resolveSeasonId(req.query.seasonId);
      const siteConfig = await getPublishedSiteConfigBundle();
      if (!seasonId) {
        res.json({
          season: null,
          currentStage: 'matchday',
          currentStageLabel: 'League Matchdays',
          liveMatches: [],
          latestResults: [],
          upcomingFixtures: [],
          bracketFixtures: [],
          topStandings: [],
          groupTables: [],
          topScorers: [],
          featuredTeams: [],
          recentNews: [],
          summaryStats: { totalTeams: 0, matchesPlayed: 0, totalGoals: 0, upcomingCount: 0 },
          siteConfig,
        });
        return;
      }

      const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
      const allSeasonsList = await db.select().from(seasons);
      const seasonYear = Number((season?.startDate || '').slice(0, 4)) || new Date().getFullYear();
      // Prioritize running/current competitions and friendlies in the active year — never old closed past seasons
      const currentFeedSeasonIds = Array.from(
        new Set([
          seasonId,
          ...allSeasonsList
            .filter(
              (s) =>
                s.status === 'active' ||
                (s.status === 'upcoming' && Number((s.startDate || '').slice(0, 4)) >= seasonYear) ||
                (s.competitionType === 'friendly' && s.status !== 'archived' && Number((s.startDate || '').slice(0, 4)) >= seasonYear)
            )
            .map((s) => s.id),
        ])
      );
      const isDefaultActiveFeed = season?.status === 'active';

      // Always show all active LIVE matches across every competition (selected edition prioritized first)
      const liveRowsRaw = await db
        .select()
        .from(fixtures)
        .where(eq(fixtures.status, 'live'))
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id));
      const liveRows = [...liveRowsRaw].sort(
        (a, b) => (b.seasonId === seasonId ? 1 : 0) - (a.seasonId === seasonId ? 1 : 0)
      );

      // Latest results: newest finished on top, prioritizing selected active edition + current friendlies
      const resultRowsRaw = await db
        .select()
        .from(fixtures)
        .where(
          isDefaultActiveFeed
            ? and(inArray(fixtures.seasonId, currentFeedSeasonIds), eq(fixtures.status, 'full_time'))
            : and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'full_time'))
        )
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id))
        .limit(12);
      const resultRows = [...resultRowsRaw]
        .sort((a, b) => {
          const aPri = a.seasonId === seasonId ? 1 : 0;
          const bPri = b.seasonId === seasonId ? 1 : 0;
          if (bPri !== aPri) return bPri - aPri;
          const dc = (b.matchDate || '').localeCompare(a.matchDate || '');
          if (dc !== 0) return dc;
          return b.id - a.id;
        })
        .slice(0, 3);

      // Upcoming unplayed fixtures: latest on top
      const upcomingRows = await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'scheduled')))
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id))
        .limit(3);

      const {
        standings: effectiveStandings,
        hasLiveAdjustments: hasLiveTableAdjustments,
        showMainLeagueTable,
      } = await getEffectiveSeasonStandingsWithLive(db, seasonId);
      const groupTables = await getCompetitionGroupTables(db, seasonId);
      const standingsRows = effectiveStandings.slice(0, 3);

      // Compute top scorers for this season from confirmed match events
      const seasonScorersRawRows = await db
        .select({
          playerId: matchEvents.playerId,
          playerName: matchEvents.playerName,
          teamId: matchEvents.teamId,
          teamName: teams.name,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          goals: sql<number>`count(*)::int`,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .innerJoin(teams, eq(matchEvents.teamId, teams.id))
        .where(
          and(
            eq(fixtures.seasonId, seasonId),
            inArray(fixtures.status, ['full_time', 'live']),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
            sql`trim(${matchEvents.playerName}) <> ''`,
            sql`lower(trim(${matchEvents.playerName})) not in ('scorer pending', 'unidentified', 'player')`
          )
        )
        .groupBy(
          matchEvents.playerId,
          matchEvents.playerName,
          matchEvents.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`), asc(matchEvents.playerName))
        .limit(3);

      const homeScorerTeamIds = Array.from(new Set(seasonScorersRawRows.map((s) => s.teamId)));
      const scorerClubPlayers =
        homeScorerTeamIds.length > 0
          ? await db.select().from(players).where(inArray(players.teamId, homeScorerTeamIds))
          : [];
      const seasonScorersRaw = seasonScorersRawRows.map((sc) => {
        const matched = scorerClubPlayers.find(
          (p) =>
            (sc.playerId && p.id === sc.playerId) ||
            (p.teamId === sc.teamId &&
              (p.fullName.trim().toLowerCase() === sc.playerName.trim().toLowerCase() ||
                (p.jerseyName || '').trim().toLowerCase() === sc.playerName.trim().toLowerCase()))
        );
        return {
          ...sc,
          playerId: sc.playerId ?? matched?.id ?? null,
          playerName: matched?.fullName ?? sc.playerName,
          playerPhotoUrl: matched?.photoUrl || '',
        };
      });

      const regTeams = await db
        .select({
          id: teams.id,
          name: teams.name,
          shortName: teams.shortName,
          motto: teams.motto,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          managerName: teams.managerName,
        })
        .from(teamRegistrations)
        .innerJoin(teams, eq(teamRegistrations.teamId, teams.id))
        .where(
          and(
            eq(teamRegistrations.seasonId, seasonId),
            eq(teams.isActive, true),
            eq(teams.isArchived, false)
          )
        )
        .orderBy(asc(teams.name));

      const configuredFeaturedIds = siteConfig.content.featuredTeamIds;
      const featuredTeams =
        configuredFeaturedIds.length > 0
          ? regTeams.filter((t) => configuredFeaturedIds.includes(t.id))
          : regTeams;

      const recentNews = await db
        .select()
        .from(newsAnnouncements)
        .where(eq(newsAnnouncements.status, 'published'))
        .orderBy(desc(newsAnnouncements.publishedAt), desc(newsAnnouncements.id))
        .limit(1);

      const allSeasonFixtures = await db
        .select()
        .from(fixtures)
        .where(eq(fixtures.seasonId, seasonId))
        .orderBy(asc(fixtures.matchDate), asc(fixtures.id));

      const stageInfo = detectCompetitionStage(season ?? null, allSeasonFixtures, groupTables);
      const bracketRowsRaw = allSeasonFixtures.filter((f) =>
        (KNOCKOUT_STAGE_ORDER as readonly string[]).includes(f.stage)
      );
      const completedAll = allSeasonFixtures.filter((f) => f.status === 'full_time');
      const liveGoals = allSeasonFixtures
        .filter((f) => f.status === 'live')
        .reduce((acc, f) => acc + (f.homeScore ?? 0) + (f.awayScore ?? 0), 0);
      const totalGoals =
        completedAll.reduce((acc, f) => acc + (f.homeScore ?? 0) + (f.awayScore ?? 0), 0) + liveGoals;
      const upcomingCount = allSeasonFixtures.filter((f) => f.status === 'scheduled').length;

      res.json({
        season: season ? { ...season, ...stageInfo } : null,
        currentStage: stageInfo.currentStage,
        currentStageLabel: stageInfo.currentStageLabel,
        liveMatches: await enrichFixtures(liveRows),
        latestResults: await enrichFixtures(resultRows),
        upcomingFixtures: await enrichFixtures(upcomingRows),
        bracketFixtures: await enrichFixtures(bracketRowsRaw),
        topStandings: standingsRows,
        groupTables,
        hasLiveTableAdjustments,
        showMainLeagueTable,
        topScorers: seasonScorersRaw,
        featuredTeams: featuredTeams.length > 0 ? featuredTeams : regTeams,
        recentNews,
        summaryStats: {
          totalTeams: regTeams.length,
          matchesPlayed: completedAll.length,
          totalGoals,
          upcomingCount,
        },
        siteConfig,
      });
    } catch (err) {
      console.error('Home API error:', err);
      res.status(500).json({ error: 'Failed to load homepage data.' });
    }
  });

  app.get('/api/public/fixtures', async (req, res) => {
    try {
      const statusParam = req.query.status ? String(req.query.status) : '';
      const isGlobalLiveQuery = statusParam === 'live' && req.query.seasonOnly !== '1';
      const seasonId = isGlobalLiveQuery ? null : await resolveSeasonId(req.query.seasonId);
      if (!isGlobalLiveQuery && !seasonId) {
        res.json({ fixtures: [] });
        return;
      }

      const conditions = [];
      if (seasonId) {
        conditions.push(eq(fixtures.seasonId, seasonId));
      }
      if (statusParam && statusParam !== 'all') {
        conditions.push(eq(fixtures.status, statusParam));
      }
      if (req.query.matchweek && Number(req.query.matchweek) > 0) {
        conditions.push(eq(fixtures.matchweek, Number(req.query.matchweek)));
      }
      if (req.query.date) {
        conditions.push(eq(fixtures.matchDate, String(req.query.date)));
      }
      if (req.query.teamId && Number(req.query.teamId) > 0) {
        const tid = Number(req.query.teamId);
        conditions.push(or(eq(fixtures.homeTeamId, tid), eq(fixtures.awayTeamId, tid))!);
      }

      const rows = await db
        .select()
        .from(fixtures)
        .where(conditions.length > 0 ? and(...conditions) : undefined)
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id));

      res.json({ fixtures: await enrichFixtures(rows) });
    } catch (err) {
      console.error('Fixtures API error:', err);
      res.status(500).json({ error: 'Failed to load fixtures.' });
    }
  });

  app.get('/api/public/results', async (req, res) => {
    try {
      const requestedAll = String(req.query.seasonId || '').toLowerCase() === 'all';
      const seasonId = requestedAll ? null : await resolveSeasonId(req.query.seasonId);
      if (!requestedAll && !seasonId) {
        res.json({ results: [] });
        return;
      }

      const conditions = [eq(fixtures.status, 'full_time')];
      if (seasonId) {
        conditions.push(eq(fixtures.seasonId, seasonId));
      }
      if (req.query.matchweek && Number(req.query.matchweek) > 0) {
        conditions.push(eq(fixtures.matchweek, Number(req.query.matchweek)));
      }
      if (req.query.teamId && Number(req.query.teamId) > 0) {
        const tid = Number(req.query.teamId);
        conditions.push(or(eq(fixtures.homeTeamId, tid), eq(fixtures.awayTeamId, tid))!);
      }

      const rows = await db
        .select()
        .from(fixtures)
        .where(and(...conditions))
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id));

      res.json({ results: await enrichFixtures(rows) });
    } catch (err) {
      console.error('Results API error:', err);
      res.status(500).json({ error: 'Failed to load results.' });
    }
  });

  app.get('/api/public/matches/:id', async (req, res) => {
    try {
      const fixtureId = Number(req.params.id);
      if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }

      const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId)).limit(1);
      if (!fx) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }

      const [enriched] = await enrichFixtures([fx]);
      const [resultRow] = await db
        .select()
        .from(matchResults)
        .where(eq(matchResults.fixtureId, fixtureId))
        .limit(1);

      const eventsRowsRaw = await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, fixtureId))
        .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

      const matchTeamIds = [fx.homeTeamId, fx.awayTeamId].filter(
        (id): id is number => Boolean(id && id > 0)
      );
      const matchPlayersList =
        matchTeamIds.length > 0
          ? await db
              .select({
                id: players.id,
                teamId: players.teamId,
                fullName: players.fullName,
                jerseyName: players.jerseyName,
              })
              .from(players)
              .where(inArray(players.teamId, matchTeamIds))
          : [];

      const jerseyById = new Map<number, string>();
      const jerseyByName = new Map<string, string>();
      for (const mp of matchPlayersList) {
        if (mp.jerseyName?.trim()) {
          jerseyById.set(mp.id, mp.jerseyName.trim());
          jerseyByName.set(`${mp.teamId}:${mp.fullName.trim().toLowerCase()}`, mp.jerseyName.trim());
        }
      }
      const eventsRows = eventsRowsRaw.map((ev) => ({
        ...ev,
        playerJerseyName:
          (ev.playerId ? jerseyById.get(ev.playerId) : undefined) ||
          jerseyByName.get(`${ev.teamId}:${ev.playerName.trim().toLowerCase()}`) ||
          '',
        assistJerseyName:
          (ev.assistPlayerId ? jerseyById.get(ev.assistPlayerId) : undefined) ||
          jerseyByName.get(`${ev.teamId}:${ev.assistPlayerName.trim().toLowerCase()}`) ||
          '',
      }));

      let motmPlayer: (typeof players.$inferSelect & { teamName?: string }) | null = null;
      if (resultRow?.motmPlayerId) {
        const [p] = await db
          .select()
          .from(players)
          .where(eq(players.id, resultRow.motmPlayerId))
          .limit(1);
        if (p) {
          const motmTeamName =
            p.teamId === fx.homeTeamId
              ? enriched.homeTeam?.name
              : p.teamId === fx.awayTeamId
                ? enriched.awayTeam?.name
                : (await db.select({ name: teams.name }).from(teams).where(eq(teams.id, p.teamId)).limit(1))[0]?.name;
          motmPlayer = { ...p, teamName: motmTeamName || '' };
        }
      }

      // Previous head-to-head completed matches between these two teams
      const h2hRows =
        fx.homeTeamId && fx.awayTeamId
          ? await db
              .select()
              .from(fixtures)
              .where(
                and(
                  eq(fixtures.status, 'full_time'),
                  or(
                    and(eq(fixtures.homeTeamId, fx.homeTeamId), eq(fixtures.awayTeamId, fx.awayTeamId)),
                    and(eq(fixtures.homeTeamId, fx.awayTeamId), eq(fixtures.awayTeamId, fx.homeTeamId))
                  )
                )
              )
              .orderBy(desc(fixtures.matchDate))
          : [];

      const filteredH2h = h2hRows.filter((h) => h.id !== fx.id);

      const showLiveOrFinal =
        fx.status === 'live' ||
        fx.status === 'full_time' ||
        (resultRow && resultRow.status === 'confirmed');

      const safeJsonParse = <T>(raw: string | null | undefined, fallback: T): T => {
        if (!raw) return fallback;
        try {
          return JSON.parse(raw) as T;
        } catch {
          return fallback;
        }
      };

      const { standings: standingsRows, hasLiveAdjustments: hasLiveTableAdjustments } =
        await getEffectiveSeasonStandingsWithLive(db, fx.seasonId);

      const storedStats = resultRow ? safeJsonParse<Record<string, number> | null>(resultRow.statsJson, null) : null;
      const computedStats = showLiveOrFinal
        ? deriveStatsFromEvents(eventsRows, fx.homeTeamId ?? 0, fx.awayTeamId ?? 0, storedStats)
        : null;

      type LineupPlayerShape = {
        playerId?: number | null;
        name: string;
        jerseyName?: string;
        shirtNumber: number | null;
        position: string;
        isCaptain?: boolean;
      };
      type LineupsShape = {
        published?: boolean;
        publishedAt?: string;
        homeStarting?: LineupPlayerShape[];
        homeSubs?: LineupPlayerShape[];
        awayStarting?: LineupPlayerShape[];
        awaySubs?: LineupPlayerShape[];
        [k: string]: unknown;
      };

      const parsedLineups = resultRow ? safeJsonParse<LineupsShape | null>(resultRow.lineupsJson, null) : null;
      const enrichLineupList = (list: LineupPlayerShape[] | undefined, teamId: number) =>
        Array.isArray(list)
          ? list.map((lp) => ({
              ...lp,
              jerseyName:
                (lp.jerseyName || '').trim() ||
                (lp.playerId ? jerseyById.get(lp.playerId) : undefined) ||
                jerseyByName.get(`${teamId}:${(lp.name || '').trim().toLowerCase()}`) ||
                '',
            }))
          : [];

      const homeMgrResolved =
        (parsedLineups && typeof parsedLineups.homeManager === 'string'
          ? parsedLineups.homeManager.trim()
          : '') ||
        enriched.homeTeam?.managerName ||
        '';
      const awayMgrResolved =
        (parsedLineups && typeof parsedLineups.awayManager === 'string'
          ? parsedLineups.awayManager.trim()
          : '') ||
        enriched.awayTeam?.managerName ||
        '';
      const resolveCoachPhoto = (
        savedPhoto: unknown,
        selectedMgr: string,
        teamHeadCoach?: string | null,
        teamPhoto?: string | null,
        assistantProfiles?: AssistantManagerProfileRecord[]
      ) => {
        const cleanSaved = typeof savedPhoto === 'string' ? savedPhoto.trim() : '';
        const head = (teamHeadCoach || '').trim().toLowerCase();
        const sel = (selectedMgr || '').trim().toLowerCase();
        if (!sel || (head && sel === head)) {
          return teamPhoto || cleanSaved;
        }
        const matchedAsst = Array.isArray(assistantProfiles)
          ? assistantProfiles.find((a) => a.name.trim().toLowerCase() === sel)
          : undefined;
        if (matchedAsst?.photoUrl) {
          return matchedAsst.photoUrl;
        }
        return cleanSaved;
      };

      const enrichedLineups =
        parsedLineups &&
        ((parsedLineups.homeStarting?.length ?? 0) > 0 || (parsedLineups.awayStarting?.length ?? 0) > 0)
          ? {
              ...parsedLineups,
              homeManager: homeMgrResolved,
              awayManager: awayMgrResolved,
              homeManagerPhotoUrl: resolveCoachPhoto(
                parsedLineups.homeManagerPhotoUrl,
                homeMgrResolved,
                enriched.homeTeam?.managerName,
                enriched.homeTeam?.managerPhotoUrl,
                enriched.homeTeam?.assistantManagerProfiles
              ),
              awayManagerPhotoUrl: resolveCoachPhoto(
                parsedLineups.awayManagerPhotoUrl,
                awayMgrResolved,
                enriched.awayTeam?.managerName,
                enriched.awayTeam?.managerPhotoUrl,
                enriched.awayTeam?.assistantManagerProfiles
              ),
              homeStarting: enrichLineupList(parsedLineups.homeStarting, fx.homeTeamId ?? 0),
              homeSubs: enrichLineupList(parsedLineups.homeSubs, fx.homeTeamId ?? 0),
              awayStarting: enrichLineupList(parsedLineups.awayStarting, fx.awayTeamId ?? 0),
              awaySubs: enrichLineupList(parsedLineups.awaySubs, fx.awayTeamId ?? 0),
            }
          : null;

      const showPublishedLineups = Boolean(enrichedLineups && (showLiveOrFinal || enrichedLineups.published === true));

      const [chatCountRow] = await db
        .select({ count: sql<number>`count(*)::int` })
        .from(matchChatMessages)
        .where(eq(matchChatMessages.fixtureId, fx.id));

      res.json({
        match: enriched,
        result: showLiveOrFinal && resultRow
          ? {
              homeGoals: resultRow.homeGoals,
              awayGoals: resultRow.awayGoals,
              halfTimeHome: resultRow.halfTimeHome,
              halfTimeAway: resultRow.halfTimeAway,
              attendance: resultRow.attendance,
              referee: resultRow.referee,
              matchReport: resultRow.matchReport,
              status: resultRow.status,
            }
          : null,
        stats: computedStats,
        lineups: showPublishedLineups ? enrichedLineups : null,
        commentary:
          showLiveOrFinal && resultRow
            ? sortCommentaryNewestFirst(
                safeJsonParse<
                  Array<{
                    id: string;
                    minute: number;
                    displayMinute?: string;
                    type: string;
                    text: string;
                  }>
                >(resultRow.commentaryJson, []),
                fx.halfDurationMinutes || 45
              )
            : [],
        motmPlayer: showLiveOrFinal ? motmPlayer : null,
        events: showLiveOrFinal ? eventsRows : [],
        standings: standingsRows,
        hasLiveTableAdjustments,
        headToHead: await enrichFixtures(filteredH2h),
        chatCount: Number(chatCountRow?.count ?? 0),
      });
    } catch (err) {
      console.error('Match detail API error:', err);
      res.status(500).json({ error: 'Failed to load match details.' });
    }
  });

  // =========================================================================
  // LIVE MATCH CHAT (EMAIL-GATED SUPPORTER DISCUSSION)
  // =========================================================================
  const CHAT_SESSION_COOKIE = 'itex_chat_session';
  const CHAT_AVATAR_COLORS = [
    '#1D6FF2',
    '#E11D48',
    '#059669',
    '#D97706',
    '#7C3AED',
    '#0891B2',
    '#DB2777',
    '#4F46E5',
  ];
  const chatAuthAttempts = new Map<string, { count: number; resetAt: number }>();
  const chatResetAttempts = new Map<string, { count: number; resetAt: number }>();
  const chatPostTimestamps = new Map<number, number[]>();

  const isHttpsRequest = (req: express.Request) =>
    req.secure || req.headers['x-forwarded-proto'] === 'https';

  const CHAT_SESSION_MAX_AGE_MS = 10 * 365 * 24 * 60 * 60 * 1000;
  const CHAT_COOKIE_MAX_AGE_SEC = 400 * 24 * 60 * 60;

  const setChatSessionCookie = (
    req: express.Request,
    res: express.Response,
    rawToken: string
  ) => {
    const isSecure = isHttpsRequest(req);
    const parts = [
      `${CHAT_SESSION_COOKIE}=${encodeURIComponent(rawToken)}`,
      'Path=/',
      'HttpOnly',
      `Max-Age=${CHAT_COOKIE_MAX_AGE_SEC}`,
      isSecure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (isSecure) {
      parts.push('Secure', 'Partitioned');
    }
    res.append('Set-Cookie', parts.join('; '));
  };

  const clearChatSessionCookie = (req: express.Request, res: express.Response) => {
    const isSecure = isHttpsRequest(req);
    const parts = [
      `${CHAT_SESSION_COOKIE}=`,
      'Path=/',
      'HttpOnly',
      'Max-Age=0',
      isSecure ? 'SameSite=None' : 'SameSite=Lax',
    ];
    if (isSecure) {
      parts.push('Secure', 'Partitioned');
    }
    res.append('Set-Cookie', parts.join('; '));
  };

  const extractChatToken = (req: express.Request): { token: string; fromCookie: boolean } => {
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const token = authHeader.slice(7).trim();
      if (token) return { token, fromCookie: false };
    }
    const cookieToken = parseCookieToken(req, CHAT_SESSION_COOKIE);
    if (cookieToken) return { token: cookieToken, fromCookie: true };
    return { token: '', fromCookie: false };
  };

  const extractDeviceIdHash = (req: express.Request): string => {
    const rawHeader = req.headers['x-itex-device-id'];
    const raw = typeof rawHeader === 'string' ? rawHeader.trim() : '';
    if (raw.length < 24 || raw.length > 128) return '';
    return hashSecretToken(`itex-device:${raw}`);
  };

  const isValidChatMutationOrigin = (req: express.Request): boolean => {
    if (req.headers['x-requested-with'] === 'XMLHttpRequest') return true;
    const origin = req.headers.origin;
    if (!origin || typeof origin !== 'string') return false;
    try {
      const originHost = new URL(origin).host.toLowerCase();
      const fwdHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim().toLowerCase();
      const host = String(req.headers.host || '').trim().toLowerCase();
      return Boolean(originHost && (originHost === fwdHost || originHost === host));
    } catch {
      return false;
    }
  };

  const CHAT_ALLOWED_AVATAR_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp']);
  const CHAT_MAX_AVATAR_BYTES = 900 * 1024;

  const buildChatAvatarUrl = (
    participantId: number,
    avatarMime: string | null | undefined,
    avatarUpdatedAt: Date | null | undefined
  ): string => {
    if (!avatarMime || !CHAT_ALLOWED_AVATAR_MIMES.has(avatarMime)) return '';
    const version = avatarUpdatedAt instanceof Date ? avatarUpdatedAt.getTime() : 1;
    return `/api/public/chat/avatars/${participantId}?v=${version}`;
  };

  const parseAndValidateChatAvatar = (
    raw: unknown
  ): { ok: true; dataBase64: string; mimeType: string } | { ok: false; error: string } => {
    if (raw === undefined || raw === null || raw === '') {
      return { ok: true, dataBase64: '', mimeType: '' };
    }
    if (typeof raw !== 'string') {
      return { ok: false, error: 'Invalid profile picture format.' };
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      return { ok: true, dataBase64: '', mimeType: '' };
    }
    const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(trimmed);
    if (!match) {
      return { ok: false, error: 'Profile picture must be a JPG, PNG, or WebP image.' };
    }
    const mimeType = match[1].toLowerCase();
    const cleanedB64 = match[2].replace(/\s+/g, '');
    if (!CHAT_ALLOWED_AVATAR_MIMES.has(mimeType) || !cleanedB64) {
      return { ok: false, error: 'Unsupported profile picture format.' };
    }
    const buf = Buffer.from(cleanedB64, 'base64');
    if (buf.length === 0 || buf.length > CHAT_MAX_AVATAR_BYTES) {
      return { ok: false, error: 'Profile picture must be smaller than 900 KB.' };
    }
    const isJpeg =
      mimeType === 'image/jpeg' && buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    const isPng =
      mimeType === 'image/png' &&
      buf.length >= 8 &&
      buf[0] === 0x89 &&
      buf[1] === 0x50 &&
      buf[2] === 0x4e &&
      buf[3] === 0x47 &&
      buf[4] === 0x0d &&
      buf[5] === 0x0a &&
      buf[6] === 0x1a &&
      buf[7] === 0x0a;
    const isWebp =
      mimeType === 'image/webp' &&
      buf.length >= 12 &&
      buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
      buf.subarray(8, 12).toString('ascii') === 'WEBP';
    if (!isJpeg && !isPng && !isWebp) {
      return { ok: false, error: 'Uploaded file does not match a valid JPG, PNG, or WebP image.' };
    }
    return { ok: true, dataBase64: buf.toString('base64'), mimeType };
  };

  const resolveChatParticipant = async (
    req: express.Request,
    options?: { allowDeviceFallback?: boolean }
  ) => {
    const { token, fromCookie } = extractChatToken(req);
    const deviceIdHash = extractDeviceIdHash(req);
    const selectFields = {
      sessionId: chatSessions.id,
      tokenHash: chatSessions.tokenHash,
      sessionDeviceIdHash: chatSessions.deviceIdHash,
      id: chatParticipants.id,
      email: chatParticipants.email,
      displayName: chatParticipants.displayName,
      avatarColor: chatParticipants.avatarColor,
      avatarMime: chatParticipants.avatarMime,
      avatarUpdatedAt: chatParticipants.avatarUpdatedAt,
      expiresAt: chatSessions.expiresAt,
    };

    let row:
      | {
          sessionId: number;
          tokenHash: string;
          sessionDeviceIdHash: string;
          id: number;
          email: string;
          displayName: string;
          avatarColor: string;
          avatarMime: string;
          avatarUpdatedAt: Date | null;
          expiresAt: Date;
        }
      | undefined;
    let matchedByDevice = false;

    if (token) {
      const tokenHash = hashSecretToken(token);
      [row] = await db
        .select(selectFields)
        .from(chatSessions)
        .innerJoin(chatParticipants, eq(chatSessions.participantId, chatParticipants.id))
        .where(eq(chatSessions.tokenHash, tokenHash))
        .limit(1);
    }

    if (!row && options?.allowDeviceFallback !== false && deviceIdHash) {
      [row] = await db
        .select(selectFields)
        .from(chatSessions)
        .innerJoin(chatParticipants, eq(chatSessions.participantId, chatParticipants.id))
        .where(eq(chatSessions.deviceIdHash, deviceIdHash))
        .orderBy(desc(chatSessions.id))
        .limit(1);
      if (row) {
        matchedByDevice = true;
      }
    }

    if (!row) return null;
    if (row.expiresAt.getTime() < Date.now()) return null;

    // Bind legacy sessions created before deviceIdHash existed on first visit from this device
    if (!matchedByDevice && deviceIdHash && !row.sessionDeviceIdHash) {
      await db
        .update(chatSessions)
        .set({ deviceIdHash })
        .where(eq(chatSessions.id, row.sessionId));
    }

    return {
      sessionId: row.sessionId,
      participant: {
        id: row.id,
        email: row.email,
        displayName: row.displayName,
        avatarColor: row.avatarColor,
        avatarUrl: buildChatAvatarUrl(row.id, row.avatarMime, row.avatarUpdatedAt),
      },
      fromCookie: fromCookie || matchedByDevice,
      tokenHash: row.tokenHash,
      deviceIdHash,
      matchedByDevice,
      expiresAt: row.expiresAt,
    };
  };

  const createChatSession = async (participantId: number, deviceIdHash = '') => {
    const rawToken = crypto.randomBytes(32).toString('hex');
    const tokenHash = hashSecretToken(rawToken);
    const expiresAt = new Date(Date.now() + CHAT_SESSION_MAX_AGE_MS);
    if (deviceIdHash) {
      await db.delete(chatSessions).where(eq(chatSessions.deviceIdHash, deviceIdHash));
    }
    await db.insert(chatSessions).values({
      tokenHash,
      deviceIdHash,
      participantId,
      expiresAt,
    });
    return { rawToken, expiresAt };
  };

  const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

  app.get('/api/public/chat/events', (req, res) => {
    void req;
    registerSseClient(res);
  });

  app.get('/api/public/chat/me', async (req, res) => {
    try {
      const session = await resolveChatParticipant(req, { allowDeviceFallback: true });
      if (!session) {
        res.json({ participant: null });
        return;
      }

      // Slide session expiry forward so active devices stay signed in until explicit Sign Out
      const targetExpiry = new Date(Date.now() + CHAT_SESSION_MAX_AGE_MS);
      const shouldExtend = targetExpiry.getTime() - session.expiresAt.getTime() > 180 * 24 * 60 * 60 * 1000;

      if (session.matchedByDevice) {
        const refreshedToken = crypto.randomBytes(32).toString('hex');
        const refreshedHash = hashSecretToken(refreshedToken);
        await db
          .update(chatSessions)
          .set({ tokenHash: refreshedHash, expiresAt: targetExpiry })
          .where(eq(chatSessions.id, session.sessionId));
        setChatSessionCookie(req, res, refreshedToken);
        res.json({ participant: session.participant, sessionToken: refreshedToken });
        return;
      }

      if (shouldExtend) {
        await db
          .update(chatSessions)
          .set({ expiresAt: targetExpiry })
          .where(eq(chatSessions.id, session.sessionId));
      }

      const rawExistingToken = extractChatToken(req).token;
      if (rawExistingToken) {
        setChatSessionCookie(req, res, rawExistingToken);
      }
      res.json({ participant: session.participant });
    } catch (err) {
      console.error('Chat session lookup error:', err);
      res.status(500).json({ error: 'Failed to check chat access.' });
    }
  });

  app.get('/api/public/chat/avatars/:participantId', async (req, res) => {
    try {
      const participantId = Number(req.params.participantId);
      if (!Number.isInteger(participantId) || participantId <= 0) {
        res.status(400).end();
        return;
      }
      const chatSession = await resolveChatParticipant(req);
      const adminToken = !chatSession ? parseCookieToken(req, ADMIN_SESSION_COOKIE) : null;
      const adminUser = adminToken ? await findDbUserBySessionToken(adminToken) : null;
      const isAdminMod = Boolean(
        adminUser && ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'].includes(adminUser.roleName)
      );
      if (!chatSession && !isAdminMod) {
        res.status(401).json({ error: 'Sign in to view profile photos.' });
        return;
      }
      const [row] = await db
        .select({
          avatarData: chatParticipants.avatarData,
          avatarMime: chatParticipants.avatarMime,
        })
        .from(chatParticipants)
        .where(eq(chatParticipants.id, participantId))
        .limit(1);
      if (!row || !row.avatarData || !CHAT_ALLOWED_AVATAR_MIMES.has(row.avatarMime)) {
        res.status(404).end();
        return;
      }
      const buf = Buffer.from(row.avatarData, 'base64');
      res.setHeader('Content-Type', row.avatarMime);
      res.setHeader('Content-Disposition', 'inline');
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Content-Length', String(buf.length));
      res.send(buf);
    } catch (err) {
      console.error('Chat avatar fetch error:', err);
      res.status(500).end();
    }
  });

  app.patch('/api/public/chat/me/avatar', async (req, res) => {
    try {
      const session = await resolveChatParticipant(req);
      if (!session) {
        res.status(401).json({ error: 'Please sign in with your email to update your photo.' });
        return;
      }
      if (session.fromCookie && !isValidChatMutationOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }
      const parsed = parseAndValidateChatAvatar(req.body?.avatarDataUrl);
      if (!parsed.ok) {
        res.status(400).json({ error: parsed.error });
        return;
      }
      let finalAvatarData = parsed.dataBase64;
      let finalAvatarMime = parsed.mimeType;
      if (parsed.dataBase64 && parsed.mimeType) {
        const opt = await compressImageBuffer(
          Buffer.from(parsed.dataBase64, 'base64'),
          parsed.mimeType,
          'chat_avatar'
        );
        finalAvatarData = opt.buffer.toString('base64');
        finalAvatarMime = opt.mimeType;
      }
      const updatedAt = finalAvatarMime ? new Date() : null;
      await db
        .update(chatParticipants)
        .set({
          avatarData: finalAvatarData,
          avatarMime: finalAvatarMime,
          avatarUpdatedAt: updatedAt,
        })
        .where(eq(chatParticipants.id, session.participant.id));

      const avatarUrl = buildChatAvatarUrl(session.participant.id, finalAvatarMime, updatedAt);
      broadcastSyncEvent('chat_avatar', {
        participantId: session.participant.id,
        avatarUrl,
      });
      res.json({
        participant: {
          ...session.participant,
          avatarUrl,
        },
      });
    } catch (err) {
      console.error('Chat avatar update error:', err);
      res.status(500).json({ error: 'Failed to update profile picture.' });
    }
  });

  app.post('/api/public/chat/access', async (req, res) => {
    try {
      const { mode, email, displayName, avatarDataUrl } = req.body ?? {};
      const authMode = mode === 'signup' ? 'signup' : 'login';
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const rawDisplayName = typeof displayName === 'string' ? displayName.trim() : '';

      if (!normalizedEmail || normalizedEmail.length > 160 || !EMAIL_REGEX.test(normalizedEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const ipKey = `${req.ip}:${normalizedEmail}`;
      const now = Date.now();
      const attempt = chatAuthAttempts.get(ipKey);
      if (attempt && attempt.resetAt > now && attempt.count >= 15) {
        res.status(429).json({ error: 'Too many attempts. Please wait 15 minutes and try again.' });
        return;
      }

      const [existing] = await db
        .select({
          id: chatParticipants.id,
          email: chatParticipants.email,
          displayName: chatParticipants.displayName,
          avatarColor: chatParticipants.avatarColor,
          avatarMime: chatParticipants.avatarMime,
          avatarUpdatedAt: chatParticipants.avatarUpdatedAt,
        })
        .from(chatParticipants)
        .where(eq(chatParticipants.email, normalizedEmail))
        .limit(1);

      if (authMode === 'login') {
        if (!existing) {
          const nextCount = attempt && attempt.resetAt > now ? attempt.count + 1 : 1;
          chatAuthAttempts.set(ipKey, { count: nextCount, resetAt: now + 15 * 60 * 1000 });
          res.status(404).json({ error: 'No account found for this email. Please use Sign Up to create one.' });
          return;
        }

        chatAuthAttempts.delete(ipKey);
        const deviceIdHash = extractDeviceIdHash(req);
        const { rawToken } = await createChatSession(existing.id, deviceIdHash);
        setChatSessionCookie(req, res, rawToken);
        res.json({
          participant: {
            id: existing.id,
            email: existing.email,
            displayName: existing.displayName,
            avatarColor: existing.avatarColor,
            avatarUrl: buildChatAvatarUrl(existing.id, existing.avatarMime, existing.avatarUpdatedAt),
          },
          sessionToken: rawToken,
        });
        return;
      }

      // Sign up mode: create a brand-new chat account
      if (existing) {
        res.status(409).json({ error: 'An account with this email already exists. Please use Log In instead.' });
        return;
      }
      const safeName = (rawDisplayName || normalizedEmail.split('@')[0] || 'Fan').slice(0, 40).trim();
      if (safeName.length < 2) {
        res.status(400).json({ error: 'Chat name must be at least 2 characters.' });
        return;
      }
      const parsedAvatar = parseAndValidateChatAvatar(avatarDataUrl);
      if (!parsedAvatar.ok) {
        res.status(400).json({ error: parsedAvatar.error });
        return;
      }
      let signupAvatarData = parsedAvatar.dataBase64;
      let signupAvatarMime = parsedAvatar.mimeType;
      if (parsedAvatar.dataBase64 && parsedAvatar.mimeType) {
        const opt = await compressImageBuffer(
          Buffer.from(parsedAvatar.dataBase64, 'base64'),
          parsedAvatar.mimeType,
          'chat_avatar'
        );
        signupAvatarData = opt.buffer.toString('base64');
        signupAvatarMime = opt.mimeType;
      }
      const colorIdx = crypto.createHash('sha256').update(normalizedEmail).digest()[0] % CHAT_AVATAR_COLORS.length;
      const avatarColor = CHAT_AVATAR_COLORS[colorIdx];
      const avatarUpdatedAt = signupAvatarMime ? new Date() : null;
      const [created] = await db
        .insert(chatParticipants)
        .values({
          email: normalizedEmail,
          displayName: safeName,
          passwordHash: '',
          passwordSalt: '',
          avatarColor,
          avatarData: signupAvatarData,
          avatarMime: signupAvatarMime,
          avatarUpdatedAt,
        })
        .returning({
          id: chatParticipants.id,
          email: chatParticipants.email,
          displayName: chatParticipants.displayName,
          avatarColor: chatParticipants.avatarColor,
          avatarMime: chatParticipants.avatarMime,
          avatarUpdatedAt: chatParticipants.avatarUpdatedAt,
        });
      chatAuthAttempts.delete(ipKey);
      const deviceIdHash = extractDeviceIdHash(req);
      const { rawToken } = await createChatSession(created.id, deviceIdHash);
      setChatSessionCookie(req, res, rawToken);
      res.status(201).json({
        participant: {
          id: created.id,
          email: created.email,
          displayName: created.displayName,
          avatarColor: created.avatarColor,
          avatarUrl: buildChatAvatarUrl(created.id, created.avatarMime, created.avatarUpdatedAt),
        },
        sessionToken: rawToken,
      });
    } catch (err) {
      console.error('Chat access error:', err);
      res.status(500).json({ error: 'Failed to access match chat. Please try again.' });
    }
  });

  app.post('/api/public/chat/logout', async (req, res) => {
    try {
      const session = await resolveChatParticipant(req, { allowDeviceFallback: true });
      const deviceIdHash = extractDeviceIdHash(req);
      if (session) {
        await db.delete(chatSessions).where(eq(chatSessions.tokenHash, session.tokenHash));
      }
      if (deviceIdHash) {
        await db.delete(chatSessions).where(eq(chatSessions.deviceIdHash, deviceIdHash));
      }
      clearChatSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      console.error('Chat logout error:', err);
      res.status(500).json({ error: 'Failed to sign out of chat.' });
    }
  });

  app.post('/api/public/chat/forgot-password', async (req, res) => {
    try {
      const normalizedEmail =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      if (!normalizedEmail || normalizedEmail.length > 160 || !EMAIL_REGEX.test(normalizedEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }

      const now = Date.now();
      const emailKey = `req:${req.ip}:${normalizedEmail}`;
      const ipOnlyKey = `req-ip:${req.ip}`;
      const emailAttempt = chatResetAttempts.get(emailKey);
      const ipAttempt = chatResetAttempts.get(ipOnlyKey);

      if (
        (emailAttempt && emailAttempt.resetAt > now && emailAttempt.count >= 5) ||
        (ipAttempt && ipAttempt.resetAt > now && ipAttempt.count >= 15)
      ) {
        res
          .status(429)
          .json({ error: 'Too many recovery requests. Please wait 15 minutes and try again.' });
        return;
      }

      chatResetAttempts.set(emailKey, {
        count: emailAttempt && emailAttempt.resetAt > now ? emailAttempt.count + 1 : 1,
        resetAt: emailAttempt && emailAttempt.resetAt > now ? emailAttempt.resetAt : now + 15 * 60 * 1000,
      });
      chatResetAttempts.set(ipOnlyKey, {
        count: ipAttempt && ipAttempt.resetAt > now ? ipAttempt.count + 1 : 1,
        resetAt: ipAttempt && ipAttempt.resetAt > now ? ipAttempt.resetAt : now + 15 * 60 * 1000,
      });

      const [existing] = await db
        .select({
          id: chatParticipants.id,
          email: chatParticipants.email,
          displayName: chatParticipants.displayName,
        })
        .from(chatParticipants)
        .where(eq(chatParticipants.email, normalizedEmail))
        .limit(1);

      if (!existing) {
        res.status(404).json({
          ok: false,
          emailRegistered: false,
          error: 'This email is not registered for any account.',
        });
        return;
      }

      const genericMessage = 'A 6-digit recovery code has been sent to your email.';

      // Invalidate any prior unused recovery codes for this account.
      await db
        .update(chatPasswordResets)
        .set({ usedAt: new Date() })
        .where(and(eq(chatPasswordResets.participantId, existing.id), isNull(chatPasswordResets.usedAt)));

      const code = generateSixDigitCode();
      const codeHash = hashSecretToken(code);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000);

      await db.insert(chatPasswordResets).values({
        participantId: existing.id,
        codeHash,
        attempts: 0,
        expiresAt,
      });

      const host = req.get('host') || '';
      const proto = isHttpsRequest(req) ? 'https' : 'http';
      const appUrl = (process.env['APP_URL'] || (host ? `${proto}://${host}` : '')).trim();

      const emailResult = await sendChatPasswordResetEmail({
        toEmail: existing.email,
        recipientName: existing.displayName,
        verificationCode: code,
        appUrl,
      });

      if (emailResult.requiresEmailProvider) {
        res.status(503).json({
          ok: false,
          emailSent: false,
          requiresEmailProvider: true,
          error:
            'Email delivery is not yet configured on this server. Add RESEND_API_KEY and EMAIL_FROM in server secrets to send 6-digit recovery codes.',
        });
        return;
      }

      if (!emailResult.emailSent) {
        res.status(502).json({
          ok: false,
          emailSent: false,
          requiresEmailProvider: false,
          error: emailResult.message || 'Could not send recovery email right now. Please try again.',
        });
        return;
      }

      res.json({ ok: true, emailSent: true, message: genericMessage });
    } catch (err) {
      console.error('Chat forgot-password error:', err);
      res.status(500).json({ error: 'Failed to process password recovery request.' });
    }
  });

  app.post('/api/public/chat/reset-password', async (req, res) => {
    try {
      const normalizedEmail =
        typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
      const cleanCode = typeof req.body?.code === 'string' ? req.body.code.trim() : '';
      const rawNewPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';
      const rawConfirmPassword =
        typeof req.body?.confirmPassword === 'string' ? req.body.confirmPassword : '';

      if (!normalizedEmail || normalizedEmail.length > 160 || !EMAIL_REGEX.test(normalizedEmail)) {
        res.status(400).json({ error: 'Please enter a valid email address.' });
        return;
      }
      if (!/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Please enter the 6-digit numeric code sent to your email.' });
        return;
      }
      if (rawNewPassword.length < 4 || rawNewPassword.length > 128) {
        res.status(400).json({ error: 'New password must be at least 4 characters.' });
        return;
      }
      if (rawNewPassword !== rawConfirmPassword) {
        res.status(400).json({ error: 'Passwords do not match. Please confirm your new password.' });
        return;
      }

      const now = Date.now();
      const verifyKey = `verify:${req.ip}:${normalizedEmail}`;
      const attempt = chatResetAttempts.get(verifyKey);
      if (attempt && attempt.resetAt > now && attempt.count >= 10) {
        res.status(429).json({ error: 'Too many invalid attempts. Please wait 15 minutes.' });
        return;
      }

      const [participant] = await db
        .select({
          id: chatParticipants.id,
          email: chatParticipants.email,
          displayName: chatParticipants.displayName,
          avatarColor: chatParticipants.avatarColor,
          avatarMime: chatParticipants.avatarMime,
          avatarUpdatedAt: chatParticipants.avatarUpdatedAt,
        })
        .from(chatParticipants)
        .where(eq(chatParticipants.email, normalizedEmail))
        .limit(1);

      if (!participant) {
        chatResetAttempts.set(verifyKey, {
          count: attempt && attempt.resetAt > now ? attempt.count + 1 : 1,
          resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + 15 * 60 * 1000,
        });
        res.status(400).json({ error: 'Invalid or expired 6-digit recovery code.' });
        return;
      }

      const [resetRow] = await db
        .select()
        .from(chatPasswordResets)
        .where(
          and(
            eq(chatPasswordResets.participantId, participant.id),
            isNull(chatPasswordResets.usedAt),
            gt(chatPasswordResets.expiresAt, new Date())
          )
        )
        .orderBy(desc(chatPasswordResets.createdAt))
        .limit(1);

      if (!resetRow) {
        res
          .status(400)
          .json({ error: 'This recovery code has expired or is invalid. Request a new code.' });
        return;
      }

      if (resetRow.attempts >= 5) {
        res.status(429).json({
          error: 'Too many incorrect attempts for this code. Please request a new 6-digit code.',
        });
        return;
      }

      const expectedBuf = Buffer.from(resetRow.codeHash, 'utf8');
      const actualBuf = Buffer.from(hashSecretToken(cleanCode), 'utf8');
      const codeMatches =
        expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);

      if (!codeMatches) {
        await db
          .update(chatPasswordResets)
          .set({ attempts: resetRow.attempts + 1 })
          .where(eq(chatPasswordResets.id, resetRow.id));
        chatResetAttempts.set(verifyKey, {
          count: attempt && attempt.resetAt > now ? attempt.count + 1 : 1,
          resetAt: attempt && attempt.resetAt > now ? attempt.resetAt : now + 15 * 60 * 1000,
        });
        res
          .status(400)
          .json({ error: 'Incorrect 6-digit recovery code. Please check your email and try again.' });
        return;
      }

      const { hash, salt } = hashPassword(rawNewPassword);
      const usedAt = new Date();

      await db
        .update(chatParticipants)
        .set({ passwordHash: hash, passwordSalt: salt })
        .where(eq(chatParticipants.id, participant.id));

      await db
        .update(chatPasswordResets)
        .set({ usedAt })
        .where(and(eq(chatPasswordResets.participantId, participant.id), isNull(chatPasswordResets.usedAt)));

      // Revoke old sessions for security after password recovery, then sign this device in.
      await db.delete(chatSessions).where(eq(chatSessions.participantId, participant.id));
      chatResetAttempts.delete(verifyKey);
      chatAuthAttempts.delete(`${req.ip}:${normalizedEmail}`);

      const deviceIdHash = extractDeviceIdHash(req);
      const { rawToken } = await createChatSession(participant.id, deviceIdHash);
      setChatSessionCookie(req, res, rawToken);

      res.json({
        ok: true,
        participant: {
          id: participant.id,
          email: participant.email,
          displayName: participant.displayName,
          avatarColor: participant.avatarColor,
          avatarUrl: buildChatAvatarUrl(
            participant.id,
            participant.avatarMime,
            participant.avatarUpdatedAt
          ),
        },
        sessionToken: rawToken,
      });
    } catch (err) {
      console.error('Chat reset-password error:', err);
      res.status(500).json({ error: 'Failed to reset password. Please try again.' });
    }
  });

  app.get('/api/public/matches/:id/chat', async (req, res) => {
    try {
      const fixtureId = Number(req.params.id);
      if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }
      const [fx] = await db
        .select({ id: fixtures.id, status: fixtures.status })
        .from(fixtures)
        .where(eq(fixtures.id, fixtureId))
        .limit(1);
      if (!fx) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      const session = await resolveChatParticipant(req);
      if (!session) {
        const [cntRow] = await db
          .select({ count: sql<number>`count(*)::int` })
          .from(matchChatMessages)
          .where(eq(matchChatMessages.fixtureId, fixtureId));
        res.status(401).json({
          error: 'Enter your email to access the match Chat.',
          count: Number(cntRow?.count ?? 0),
          canPost: fx.status === 'live',
        });
        return;
      }

      const rows = await db
        .select({
          id: matchChatMessages.id,
          fixtureId: matchChatMessages.fixtureId,
          participantId: matchChatMessages.participantId,
          displayName: matchChatMessages.displayName,
          avatarColor: matchChatMessages.avatarColor,
          avatarMime: chatParticipants.avatarMime,
          avatarUpdatedAt: chatParticipants.avatarUpdatedAt,
          replyToMessageId: matchChatMessages.replyToMessageId,
          message: matchChatMessages.message,
          createdAt: matchChatMessages.createdAt,
        })
        .from(matchChatMessages)
        .leftJoin(chatParticipants, eq(matchChatMessages.participantId, chatParticipants.id))
        .where(eq(matchChatMessages.fixtureId, fixtureId))
        .orderBy(desc(matchChatMessages.id))
        .limit(150);

      rows.reverse();

      const byId = new Map<
        number,
        { id: number; participantId: number; displayName: string; avatarColor: string; message: string }
      >();
      for (const r of rows) {
        byId.set(r.id, {
          id: r.id,
          participantId: r.participantId,
          displayName: r.displayName,
          avatarColor: r.avatarColor,
          message: r.message,
        });
      }

      const missingReplyIds = Array.from(
        new Set(
          rows
            .map((r) => r.replyToMessageId)
            .filter((rid): rid is number => typeof rid === 'number' && rid > 0 && !byId.has(rid))
        )
      );
      if (missingReplyIds.length > 0) {
        const olderReplies = await db
          .select({
            id: matchChatMessages.id,
            participantId: matchChatMessages.participantId,
            displayName: matchChatMessages.displayName,
            avatarColor: matchChatMessages.avatarColor,
            message: matchChatMessages.message,
          })
          .from(matchChatMessages)
          .where(and(eq(matchChatMessages.fixtureId, fixtureId), inArray(matchChatMessages.id, missingReplyIds)));
        for (const oldMsg of olderReplies) {
          byId.set(oldMsg.id, oldMsg);
        }
      }

      res.json({
        messages: rows.map((r) => {
          const replyRef =
            typeof r.replyToMessageId === 'number' && r.replyToMessageId > 0
              ? byId.get(r.replyToMessageId)
              : null;
          const replyTo =
            typeof r.replyToMessageId === 'number' && r.replyToMessageId > 0
              ? replyRef
                ? {
                    id: replyRef.id,
                    participantId: replyRef.participantId,
                    displayName: replyRef.displayName,
                    avatarColor: replyRef.avatarColor,
                    message: replyRef.message.slice(0, 160),
                  }
                : {
                    id: r.replyToMessageId,
                    participantId: 0,
                    displayName: '',
                    avatarColor: '#64748B',
                    message: '',
                    deleted: true,
                  }
              : null;

          return {
            id: r.id,
            fixtureId: r.fixtureId,
            participantId: r.participantId,
            displayName: r.displayName,
            avatarColor: r.avatarColor,
            avatarUrl: buildChatAvatarUrl(r.participantId, r.avatarMime, r.avatarUpdatedAt),
            replyToMessageId: r.replyToMessageId ?? null,
            replyTo,
            message: r.message,
            createdAt: r.createdAt.toISOString(),
          };
        }),
        count: rows.length,
        canPost: fx.status === 'live',
      });
    } catch (err) {
      console.error('Match chat fetch error:', err);
      res.status(500).json({ error: 'Failed to load chat messages.' });
    }
  });

  app.post('/api/public/matches/:id/chat', async (req, res) => {
    try {
      const fixtureId = Number(req.params.id);
      if (!Number.isInteger(fixtureId) || fixtureId <= 0) {
        res.status(400).json({ error: 'Invalid match ID.' });
        return;
      }
      const session = await resolveChatParticipant(req);
      if (!session) {
        res.status(401).json({ error: 'Please sign in with your email to post in Chat.' });
        return;
      }
      if (session.fromCookie && !isValidChatMutationOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const [fx] = await db
        .select({ id: fixtures.id, status: fixtures.status })
        .from(fixtures)
        .where(eq(fixtures.id, fixtureId))
        .limit(1);
      if (!fx) {
        res.status(404).json({ error: 'Match not found.' });
        return;
      }
      if (fx.status !== 'live') {
        res.status(400).json({ error: 'Chat posting is only open while the match is live.' });
        return;
      }

      const rawMessage = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
      if (!rawMessage) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }
      if (rawMessage.length > 400) {
        res.status(400).json({ error: 'Message must be 400 characters or fewer.' });
        return;
      }

      let validReplyId: number | null = null;
      let replyPreview: {
        id: number;
        participantId: number;
        displayName: string;
        avatarColor: string;
        message: string;
      } | null = null;

      if (req.body?.replyToMessageId !== undefined && req.body?.replyToMessageId !== null) {
        const parsedReplyId = Number(req.body.replyToMessageId);
        if (!Number.isInteger(parsedReplyId) || parsedReplyId <= 0) {
          res.status(400).json({ error: 'Invalid reply target message.' });
          return;
        }
        const [parentMsg] = await db
          .select({
            id: matchChatMessages.id,
            participantId: matchChatMessages.participantId,
            displayName: matchChatMessages.displayName,
            avatarColor: matchChatMessages.avatarColor,
            message: matchChatMessages.message,
          })
          .from(matchChatMessages)
          .where(and(eq(matchChatMessages.id, parsedReplyId), eq(matchChatMessages.fixtureId, fixtureId)))
          .limit(1);
        if (!parentMsg) {
          res.status(400).json({ error: 'The message you are replying to no longer exists.' });
          return;
        }
        validReplyId = parentMsg.id;
        replyPreview = {
          id: parentMsg.id,
          participantId: parentMsg.participantId,
          displayName: parentMsg.displayName,
          avatarColor: parentMsg.avatarColor,
          message: parentMsg.message.slice(0, 160),
        };
      }

      const now = Date.now();
      const recent = (chatPostTimestamps.get(session.participant.id) || []).filter((t) => now - t < 60_000);
      if (recent.length > 0 && now - recent[recent.length - 1] < 1200) {
        res.status(429).json({ error: 'Please wait a moment before sending another message.' });
        return;
      }
      if (recent.length >= 20) {
        res.status(429).json({ error: 'Rate limit reached. Please wait a minute before posting again.' });
        return;
      }
      recent.push(now);
      chatPostTimestamps.set(session.participant.id, recent);

      const [created] = await db
        .insert(matchChatMessages)
        .values({
          fixtureId,
          participantId: session.participant.id,
          displayName: session.participant.displayName,
          avatarColor: session.participant.avatarColor,
          replyToMessageId: validReplyId,
          message: rawMessage,
        })
        .returning({
          id: matchChatMessages.id,
          fixtureId: matchChatMessages.fixtureId,
          participantId: matchChatMessages.participantId,
          displayName: matchChatMessages.displayName,
          avatarColor: matchChatMessages.avatarColor,
          replyToMessageId: matchChatMessages.replyToMessageId,
          message: matchChatMessages.message,
          createdAt: matchChatMessages.createdAt,
        });

      const payload = {
        ...created,
        avatarUrl: session.participant.avatarUrl || '',
        replyTo: replyPreview,
        createdAt: created.createdAt.toISOString(),
      };
      broadcastSyncEvent('chat', { fixtureId, message: payload });
      res.status(201).json({ message: payload });
    } catch (err) {
      console.error('Match chat post error:', err);
      res.status(500).json({ error: 'Failed to send message.' });
    }
  });

  app.delete('/api/public/matches/:id/chat/:messageId', async (req, res) => {
    try {
      const fixtureId = Number(req.params.id);
      const messageId = Number(req.params.messageId);
      if (!Number.isInteger(fixtureId) || fixtureId <= 0 || !Number.isInteger(messageId) || messageId <= 0) {
        res.status(400).json({ error: 'Invalid match or message ID.' });
        return;
      }
      const chatSession = await resolveChatParticipant(req);
      const adminToken = parseCookieToken(req, ADMIN_SESSION_COOKIE);
      const adminUser = adminToken ? await findDbUserBySessionToken(adminToken) : null;
      const isAdminMod = Boolean(
        adminUser && ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'].includes(adminUser.roleName)
      );

      if (!chatSession && !isAdminMod) {
        res.status(401).json({ error: 'Sign in with your email to delete your message.' });
        return;
      }
      if ((chatSession?.fromCookie || (!chatSession && isAdminMod)) && !isValidChatMutationOrigin(req)) {
        res.status(403).json({ error: 'Invalid request origin.' });
        return;
      }

      const [existing] = await db
        .select({ id: matchChatMessages.id, participantId: matchChatMessages.participantId })
        .from(matchChatMessages)
        .where(and(eq(matchChatMessages.id, messageId), eq(matchChatMessages.fixtureId, fixtureId)))
        .limit(1);

      if (!existing) {
        res.status(404).json({ error: 'Message not found.' });
        return;
      }
      if (!isAdminMod && existing.participantId !== chatSession?.participant.id) {
        res.status(403).json({ error: 'You can only delete your own messages.' });
        return;
      }

      await db.delete(matchChatMessages).where(eq(matchChatMessages.id, messageId));
      broadcastSyncEvent('chat_delete', { fixtureId, messageId });
      res.json({ ok: true, deletedId: messageId });
    } catch (err) {
      console.error('Match chat delete error:', err);
      res.status(500).json({ error: 'Failed to delete message.' });
    }
  });

  app.get('/api/public/standings', async (req, res) => {
    try {
      const seasonId = await resolveSeasonId(req.query.seasonId);
      if (!seasonId) {
        res.json({
          season: null,
          standings: [],
          groupTables: [],
          hasLiveAdjustments: false,
          showMainLeagueTable: true,
          topScorers: [],
        });
        return;
      }

      const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
      const { standings: standingsRows, hasLiveAdjustments, showMainLeagueTable } =
        await getEffectiveSeasonStandingsWithLive(db, seasonId);
      const groupTables = await getCompetitionGroupTables(db, seasonId);

      const topScorersRaw = await db
        .select({
          playerId: matchEvents.playerId,
          playerName: matchEvents.playerName,
          teamId: matchEvents.teamId,
          teamName: teams.name,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          goals: sql<number>`count(*)::int`,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .innerJoin(teams, eq(matchEvents.teamId, teams.id))
        .where(
          and(
            eq(fixtures.seasonId, seasonId),
            inArray(fixtures.status, ['full_time', 'live']),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
            sql`trim(${matchEvents.playerName}) <> ''`,
            sql`lower(trim(${matchEvents.playerName})) not in ('scorer pending', 'unidentified', 'player')`
          )
        )
        .groupBy(
          matchEvents.playerId,
          matchEvents.playerName,
          matchEvents.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`), asc(matchEvents.playerName))
        .limit(10);

      const stScorerTeamIds = Array.from(new Set(topScorersRaw.map((s) => s.teamId)));
      const stClubPlayers =
        stScorerTeamIds.length > 0
          ? await db.select().from(players).where(inArray(players.teamId, stScorerTeamIds))
          : [];
      const topScorers = topScorersRaw.map((sc) => {
        const matched = stClubPlayers.find(
          (p) =>
            (sc.playerId && p.id === sc.playerId) ||
            (p.teamId === sc.teamId &&
              (p.fullName.trim().toLowerCase() === sc.playerName.trim().toLowerCase() ||
                (p.jerseyName || '').trim().toLowerCase() === sc.playerName.trim().toLowerCase()))
        );
        return {
          ...sc,
          playerId: sc.playerId ?? matched?.id ?? null,
          playerName: matched?.fullName ?? sc.playerName,
          playerPhotoUrl: matched?.photoUrl || '',
        };
      });

      const seasonFxAll = await db
        .select()
        .from(fixtures)
        .where(eq(fixtures.seasonId, seasonId))
        .orderBy(asc(fixtures.matchDate), asc(fixtures.id));
      const stageInfo = detectCompetitionStage(season ?? null, seasonFxAll, groupTables);
      const bracketRowsRaw = seasonFxAll.filter((f) =>
        (KNOCKOUT_STAGE_ORDER as readonly string[]).includes(f.stage)
      );
      const bracketFixtures = await enrichFixtures(bracketRowsRaw);

      res.json({
        season: season ? { ...season, ...stageInfo } : null,
        currentStage: stageInfo.currentStage,
        currentStageLabel: stageInfo.currentStageLabel,
        standings: standingsRows,
        groupTables,
        bracketFixtures,
        hasLiveAdjustments,
        showMainLeagueTable,
        topScorers,
      });
    } catch (err) {
      console.error('Standings API error:', err);
      res.status(500).json({ error: 'Failed to load league standings.' });
    }
  });

  app.get('/api/public/teams', async (req, res) => {
    try {
      await processExpiredLoanReturns();
      const seasonId = await resolveSeasonId(req.query.seasonId);
      const allTeams = await db
        .select()
        .from(teams)
        .where(and(eq(teams.isActive, true), eq(teams.isArchived, false)))
        .orderBy(asc(teams.name));

      const allVenues = await db.select().from(venues);
      const venueMap = new Map(allVenues.map((v) => [v.id, v.name]));

      let standingsMap = new Map<number, Awaited<ReturnType<typeof getEffectiveSeasonStandingsWithLive>>['standings'][number]>();
      if (seasonId) {
        const effective = await getEffectiveSeasonStandingsWithLive(db, seasonId);
        standingsMap = new Map(effective.standings.map((s) => [s.teamId, s]));
      }

      const rosterCounts = await db
        .select({ teamId: players.teamId, count: sql<number>`count(*)::int` })
        .from(players)
        .where(eq(players.isActive, true))
        .groupBy(players.teamId);
      const rosterMap = new Map(rosterCounts.map((r) => [r.teamId, r.count]));

      res.json({
        teams: allTeams.map((t) => ({
          ...formatTeamRow(t),
          homeVenueName: t.homeVenueId ? venueMap.get(t.homeVenueId) ?? '' : '',
          squadCount: rosterMap.get(t.id) ?? 0,
          standing: standingsMap.get(t.id) ?? null,
        })),
      });
    } catch (err) {
      console.error('Teams API error:', err);
      res.status(500).json({ error: 'Failed to load teams directory.' });
    }
  });

  app.get('/api/public/teams/:id', async (req, res) => {
    try {
      await processExpiredLoanReturns();
      const teamId = Number(req.params.id);
      if (!Number.isInteger(teamId) || teamId <= 0) {
        res.status(400).json({ error: 'Invalid team ID.' });
        return;
      }

      const [team] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
      if (!team) {
        res.status(404).json({ error: 'Team not found.' });
        return;
      }

      const seasonId = await resolveSeasonId(req.query.seasonId);
      let homeVenue = null;
      if (team.homeVenueId) {
        const [v] = await db.select().from(venues).where(eq(venues.id, team.homeVenueId)).limit(1);
        homeVenue = v ?? null;
      }

      const squadRaw = await db
        .select()
        .from(players)
        .where(and(eq(players.teamId, teamId), eq(players.isActive, true)))
        .orderBy(asc(players.shirtNumber), asc(players.fullName));

      const squadEvents =
        squadRaw.length > 0
          ? await db
              .select({
                playerId: matchEvents.playerId,
                playerName: matchEvents.playerName,
                assistPlayerId: matchEvents.assistPlayerId,
                assistPlayerName: matchEvents.assistPlayerName,
                teamId: matchEvents.teamId,
                eventType: matchEvents.eventType,
              })
              .from(matchEvents)
              .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
              .where(
                and(
                  inArray(fixtures.status, ['full_time', 'live']),
                  eq(matchEvents.teamId, teamId)
                )
              )
          : [];

      const squadAgg = new Map<
        number,
        { goals: number; assists: number; yellowCards: number; redCards: number }
      >();
      const findSquadPlayerId = (pid: number | null, name: string | null) => {
        if (pid && squadRaw.some((p) => p.id === pid)) return pid;
        const norm = (name || '').trim().toLowerCase();
        if (!norm) return null;
        const found = squadRaw.find(
          (p) =>
            p.fullName.trim().toLowerCase() === norm ||
            (p.jerseyName || '').trim().toLowerCase() === norm
        );
        return found?.id ?? null;
      };
      for (const p of squadRaw) {
        squadAgg.set(p.id, { goals: 0, assists: 0, yellowCards: 0, redCards: 0 });
      }
      for (const ev of squadEvents) {
        const scorerId = findSquadPlayerId(ev.playerId, ev.playerName);
        if (scorerId && squadAgg.has(scorerId)) {
          const agg = squadAgg.get(scorerId)!;
          if (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') agg.goals += 1;
          else if (ev.eventType === 'yellow_card') agg.yellowCards += 1;
          else if (ev.eventType === 'second_yellow') {
            agg.yellowCards += 1;
            agg.redCards += 1;
          } else if (ev.eventType === 'red_card') agg.redCards += 1;
        }
        if (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') {
          const assisterId = findSquadPlayerId(ev.assistPlayerId, ev.assistPlayerName);
          if (assisterId && squadAgg.has(assisterId)) {
            squadAgg.get(assisterId)!.assists += 1;
          }
        }
      }
      const squad = squadRaw.map((p) => {
        const agg = squadAgg.get(p.id);
        return agg
          ? {
              ...p,
              goals: agg.goals,
              assists: agg.assists,
              yellowCards: agg.yellowCards,
              redCards: agg.redCards,
            }
          : p;
      });

      let currentStanding = null;
      let recentResults: Awaited<ReturnType<typeof enrichFixtures>> = [];
      let upcomingFixtures: Awaited<ReturnType<typeof enrichFixtures>> = [];

      if (seasonId) {
        const effective = await getEffectiveSeasonStandingsWithLive(db, seasonId);
        currentStanding = effective.standings.find((s) => s.teamId === teamId) ?? null;

        const resRows = await db
          .select()
          .from(fixtures)
          .where(
            and(
              eq(fixtures.seasonId, seasonId),
              eq(fixtures.status, 'full_time'),
              or(eq(fixtures.homeTeamId, teamId), eq(fixtures.awayTeamId, teamId))
            )
          )
          .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime))
          .limit(6);
        recentResults = await enrichFixtures(resRows);

        const upRows = await db
          .select()
          .from(fixtures)
          .where(
            and(
              eq(fixtures.seasonId, seasonId),
              eq(fixtures.status, 'scheduled'),
              or(eq(fixtures.homeTeamId, teamId), eq(fixtures.awayTeamId, teamId))
            )
          )
          .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime))
          .limit(6);
        upcomingFixtures = await enrichFixtures(upRows);
      }

      // Previous season history
      const historicalStandings = await db
        .select({
          seasonId: seasons.id,
          seasonName: seasons.name,
          seasonStatus: seasons.status,
          position: seasonStandings.position,
          played: seasonStandings.played,
          won: seasonStandings.won,
          drawn: seasonStandings.drawn,
          lost: seasonStandings.lost,
          goalsFor: seasonStandings.goalsFor,
          goalsAgainst: seasonStandings.goalsAgainst,
          goalDifference: seasonStandings.goalDifference,
          points: seasonStandings.points,
        })
        .from(seasonStandings)
        .innerJoin(seasons, eq(seasonStandings.seasonId, seasons.id))
        .where(eq(seasonStandings.teamId, teamId))
        .orderBy(desc(seasons.startDate));

      res.json({
        team: { ...formatTeamRow(team), homeVenue },
        squad,
        currentStanding,
        recentResults,
        upcomingFixtures,
        historicalStandings,
      });
    } catch (err) {
      console.error('Team detail API error:', err);
      res.status(500).json({ error: 'Failed to load team profile.' });
    }
  });

  app.get('/api/public/players/:id', async (req, res) => {
    try {
      const playerId = Number(req.params.id);
      if (!Number.isInteger(playerId) || playerId <= 0) {
        res.status(400).json({ error: 'Invalid player ID.' });
        return;
      }

      const [player] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
      if (!player) {
        res.status(404).json({ error: 'Player profile not found.' });
        return;
      }

      const allTeams = await db.select().from(teams);
      const allSeasons = await db.select().from(seasons);
      const teamMap = new Map(allTeams.map((t) => [t.id, t]));
      const seasonMap = new Map(allSeasons.map((s) => [s.id, s]));

      const currentTeam = teamMap.get(player.teamId) ?? null;

      const transferRows = await db
        .select()
        .from(playerTransfers)
        .where(eq(playerTransfers.playerId, playerId))
        .orderBy(desc(playerTransfers.transferDate), desc(playerTransfers.id));

      const transfers = transferRows.map((tr) => ({
        ...tr,
        fromTeamName: tr.fromTeamId ? teamMap.get(tr.fromTeamId)?.name ?? 'Previous Club' : 'Academy / Free Agent',
        toTeamName: teamMap.get(tr.toTeamId)?.name ?? 'Club',
        seasonName: tr.seasonId ? seasonMap.get(tr.seasonId)?.name ?? '' : '',
        loanEndSeasonName: tr.loanEndSeasonId ? seasonMap.get(tr.loanEndSeasonId)?.name ?? '' : '',
      }));

      const playerEventsAll = await db
        .select({
          id: matchEvents.id,
          fixtureId: matchEvents.fixtureId,
          teamId: matchEvents.teamId,
          playerId: matchEvents.playerId,
          playerName: matchEvents.playerName,
          assistPlayerId: matchEvents.assistPlayerId,
          assistPlayerName: matchEvents.assistPlayerName,
          eventType: matchEvents.eventType,
          minute: matchEvents.minute,
          matchDate: fixtures.matchDate,
          matchweek: fixtures.matchweek,
          seasonName: seasons.name,
          homeTeamId: fixtures.homeTeamId,
          awayTeamId: fixtures.awayTeamId,
          homeScore: fixtures.homeScore,
          awayScore: fixtures.awayScore,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .innerJoin(seasons, eq(fixtures.seasonId, seasons.id))
        .where(
          and(
            inArray(fixtures.status, ['full_time', 'live']),
            or(
              eq(matchEvents.playerId, playerId),
              eq(matchEvents.assistPlayerId, playerId),
              eq(matchEvents.teamId, player.teamId)
            )
          )
        )
        .orderBy(desc(fixtures.matchDate), desc(matchEvents.id));

      const pFullNorm = player.fullName.trim().toLowerCase();
      const pJerseyNorm = (player.jerseyName || '').trim().toLowerCase();
      const matchesPlayer = (pid: number | null, name: string | null) => {
        if (pid === playerId) return true;
        if (pid !== null) return false;
        const norm = (name || '').trim().toLowerCase();
        return Boolean(norm) && (norm === pFullNorm || (Boolean(pJerseyNorm) && norm === pJerseyNorm));
      };

      let liveGoals = 0;
      let liveAssists = 0;
      let liveYellows = 0;
      let liveReds = 0;
      const recentEventsRaw: Array<{
        id: number;
        fixtureId: number;
        teamId: number;
        eventType: string;
        minute: number;
        matchDate: string;
        matchweek: number;
        seasonName: string;
        homeTeamId: number | null;
        awayTeamId: number | null;
        homeScore: number | null;
        awayScore: number | null;
      }> = [];

      for (const ev of playerEventsAll) {
        const isPrimary = matchesPlayer(ev.playerId, ev.playerName);
        const isGoalEvent = ev.eventType === 'goal' || ev.eventType === 'penalty_goal';
        const isAssist = isGoalEvent && matchesPlayer(ev.assistPlayerId, ev.assistPlayerName);

        if (isPrimary) {
          if (isGoalEvent) liveGoals += 1;
          else if (ev.eventType === 'yellow_card') liveYellows += 1;
          else if (ev.eventType === 'second_yellow') {
            liveYellows += 1;
            liveReds += 1;
          } else if (ev.eventType === 'red_card') liveReds += 1;

          if (recentEventsRaw.length < 25) {
            recentEventsRaw.push({
              id: ev.id,
              fixtureId: ev.fixtureId,
              teamId: ev.teamId,
              eventType: ev.eventType,
              minute: ev.minute,
              matchDate: ev.matchDate,
              matchweek: ev.matchweek,
              seasonName: ev.seasonName,
              homeTeamId: ev.homeTeamId,
              awayTeamId: ev.awayTeamId,
              homeScore: ev.homeScore,
              awayScore: ev.awayScore,
            });
          }
        }
        if (isAssist) {
          liveAssists += 1;
          if (!isPrimary && recentEventsRaw.length < 25) {
            recentEventsRaw.push({
              id: ev.id,
              fixtureId: ev.fixtureId,
              teamId: ev.teamId,
              eventType: 'assist',
              minute: ev.minute,
              matchDate: ev.matchDate,
              matchweek: ev.matchweek,
              seasonName: ev.seasonName,
              homeTeamId: ev.homeTeamId,
              awayTeamId: ev.awayTeamId,
              homeScore: ev.homeScore,
              awayScore: ev.awayScore,
            });
          }
        }
      }

      const playerAwards = await db
        .select()
        .from(awards)
        .where(eq(awards.playerId, playerId))
        .orderBy(desc(awards.createdAt));

      res.json({
        player: {
          ...player,
          goals: liveGoals,
          assists: liveAssists,
          yellowCards: liveYellows,
          redCards: liveReds,
        },
        team: currentTeam,
        transfers,
        recentEvents: recentEventsRaw.map((ev) => ({
          ...ev,
          teamName: teamMap.get(ev.teamId)?.name ?? '',
          homeTeamName: ev.homeTeamId ? teamMap.get(ev.homeTeamId)?.name ?? '' : 'TBD',
          awayTeamName: ev.awayTeamId ? teamMap.get(ev.awayTeamId)?.name ?? '' : 'TBD',
        })),
        awards: playerAwards.map((a) => ({
          ...a,
          seasonName: seasonMap.get(a.seasonId)?.name ?? '',
        })),
      });
    } catch (err) {
      console.error('Player profile API error:', err);
      res.status(500).json({ error: 'Failed to load player profile.' });
    }
  });

  app.get('/api/public/stats', async (req, res) => {
    try {
      const seasonId = await resolveSeasonId(req.query.seasonId);
      if (!seasonId) {
        res.json({ teamStats: [], playerStats: null });
        return;
      }

      const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
      const { standings: standingsRows } = await getEffectiveSeasonStandingsWithLive(db, seasonId);

      // Player rankings computed for teams registered in this season
      const regTeams = await db
        .select({ teamId: teamRegistrations.teamId })
        .from(teamRegistrations)
        .where(eq(teamRegistrations.seasonId, seasonId));
      const regTeamIds = regTeams.map((r) => r.teamId);

      // Season-specific scorers from matchEvents
      const scorersRaw = await db
        .select({
          playerId: matchEvents.playerId,
          playerName: matchEvents.playerName,
          teamId: matchEvents.teamId,
          teamName: teams.name,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          value: sql<number>`count(*)::int`,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .innerJoin(teams, eq(matchEvents.teamId, teams.id))
        .where(
          and(
            eq(fixtures.seasonId, seasonId),
            inArray(fixtures.status, ['full_time', 'live']),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
            sql`trim(${matchEvents.playerName}) <> ''`,
            sql`lower(trim(${matchEvents.playerName})) not in ('scorer pending', 'unidentified', 'player')`
          )
        )
        .groupBy(
          matchEvents.playerId,
          matchEvents.playerName,
          matchEvents.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`), asc(matchEvents.playerName))
        .limit(12);

      // Assists from matchEvents
      const assistsRaw = await db
        .select({
          playerId: matchEvents.assistPlayerId,
          playerName: matchEvents.assistPlayerName,
          teamId: matchEvents.teamId,
          teamName: teams.name,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          value: sql<number>`count(*)::int`,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .innerJoin(teams, eq(matchEvents.teamId, teams.id))
        .where(
          and(
            eq(fixtures.seasonId, seasonId),
            inArray(fixtures.status, ['full_time', 'live']),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal']),
            sql`${matchEvents.assistPlayerName} <> ''`
          )
        )
        .groupBy(
          matchEvents.assistPlayerId,
          matchEvents.assistPlayerName,
          matchEvents.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`))
        .limit(12);

      const appearancesList =
        regTeamIds.length > 0
          ? await db
              .select({
                playerId: players.id,
                playerName: players.fullName,
                playerPhotoUrl: players.photoUrl,
                teamId: players.teamId,
                teamName: teams.name,
                badgeUrl: teams.badgeUrl,
                primaryColor: teams.primaryColor,
                secondaryColor: teams.secondaryColor,
                value: players.appearances,
              })
              .from(players)
              .innerJoin(teams, eq(players.teamId, teams.id))
              .where(and(inArray(players.teamId, regTeamIds), eq(players.isActive, true)))
              .orderBy(desc(players.appearances), asc(players.fullName))
              .limit(10)
          : [];

      const motmList = await db
        .select({
          playerId: players.id,
          playerName: players.fullName,
          playerPhotoUrl: players.photoUrl,
          teamId: players.teamId,
          teamName: teams.name,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          value: sql<number>`count(*)::int`,
        })
        .from(matchResults)
        .innerJoin(fixtures, eq(matchResults.fixtureId, fixtures.id))
        .innerJoin(players, eq(matchResults.motmPlayerId, players.id))
        .innerJoin(teams, eq(players.teamId, teams.id))
        .where(
          and(
            eq(fixtures.seasonId, seasonId),
            eq(matchResults.status, 'confirmed'),
            sql`${matchResults.motmPlayerId} is not null`
          )
        )
        .groupBy(
          players.id,
          players.fullName,
          players.photoUrl,
          players.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`))
        .limit(10);

      const statTeamIds = Array.from(
        new Set([...regTeamIds, ...scorersRaw.map((s) => s.teamId), ...assistsRaw.map((a) => a.teamId)])
      );
      const statClubPlayers =
        statTeamIds.length > 0
          ? await db.select().from(players).where(inArray(players.teamId, statTeamIds))
          : [];
      const resolveStatPlayerMeta = <
        T extends { playerId: number | null; playerName: string; teamId: number }
      >(
        row: T
      ) => {
        const matched = statClubPlayers.find(
          (p) =>
            (row.playerId && p.id === row.playerId) ||
            (p.teamId === row.teamId &&
              (p.fullName.trim().toLowerCase() === row.playerName.trim().toLowerCase() ||
                (p.jerseyName || '').trim().toLowerCase() === row.playerName.trim().toLowerCase()))
        );
        return {
          ...row,
          playerId: row.playerId ?? matched?.id ?? null,
          playerName: matched?.fullName ?? row.playerName,
          playerPhotoUrl: matched?.photoUrl || '',
        };
      };

      const mergeStatRows = <
        T extends { playerId: number | null; playerName: string; teamId: number; value: number }
      >(
        rows: T[]
      ): T[] => {
        const merged = new Map<string, T>();
        for (const r of rows) {
          const key =
            r.playerId != null
              ? `id:${r.playerId}:${r.teamId}`
              : `name:${r.teamId}:${r.playerName.trim().toLowerCase()}`;
          const prev = merged.get(key);
          if (prev) {
            merged.set(key, { ...prev, value: prev.value + r.value });
          } else {
            merged.set(key, r);
          }
        }
        return Array.from(merged.values())
          .sort((a, b) => b.value - a.value || a.playerName.localeCompare(b.playerName))
          .slice(0, 12);
      };

      const scorers = mergeStatRows(scorersRaw.map(resolveStatPlayerMeta));
      const assists = mergeStatRows(assistsRaw.map(resolveStatPlayerMeta));

      res.json({
        season,
        teamStats: {
          standings: standingsRows,
          mostWins: [...standingsRows].sort((a, b) => b.won - a.won || b.points - a.points),
          mostGoals: [...standingsRows].sort((a, b) => b.goalsFor - a.goalsFor || b.goalDifference - a.goalDifference),
          bestDefence: [...standingsRows].filter((t) => t.played > 0).sort((a, b) => a.goalsAgainst - b.goalsAgainst || (b.cleanSheets ?? 0) - (a.cleanSheets ?? 0)),
          highestGD: [...standingsRows].sort((a, b) => b.goalDifference - a.goalDifference),
          mostPoints: [...standingsRows].sort((a, b) => b.points - a.points),
          winningStreaks: [...standingsRows].sort((a, b) => (b.bestWinStreak ?? 0) - (a.bestWinStreak ?? 0) || (b.winStreak ?? 0) - (a.winStreak ?? 0)),
        },
        playerStats: {
          topScorers: scorers,
          topAssists: assists,
          mostAppearances: appearancesList,
          motmLeaders: motmList,
        },
      });
    } catch (err) {
      console.error('Stats API error:', err);
      res.status(500).json({ error: 'Failed to load tournament statistics.' });
    }
  });

  app.get('/api/public/news', async (req, res) => {
    try {
      await promoteScheduledNews();
      const conditions = [eq(newsAnnouncements.status, 'published')];
      if (req.query.category && req.query.category !== 'all') {
        conditions.push(eq(newsAnnouncements.category, String(req.query.category)));
      }
      const items = await db
        .select()
        .from(newsAnnouncements)
        .where(and(...conditions))
        .orderBy(desc(newsAnnouncements.publishedAt), desc(newsAnnouncements.id));

      res.json({ news: items });
    } catch (err) {
      console.error('News API error:', err);
      res.status(500).json({ error: 'Failed to load news and announcements.' });
    }
  });

  app.get('/api/public/seasons', async (_req, res) => {
    try {
      const rawSeasons = await db.select().from(seasons);
      const allSeasons = sortSeasonsByPriority(rawSeasons);
      const allTeams = await db.select().from(teams);
      const teamMap = new Map(allTeams.map((t) => [t.id, t]));
      const allAwards = await db.select().from(awards);
      const allRegs = await db.select().from(teamRegistrations);
      const allFixtures = await db.select().from(fixtures);
      const allStandings = await db
        .select()
        .from(seasonStandings)
        .orderBy(asc(seasonStandings.position));

      const enrichedSeasons = await Promise.all(
        allSeasons.map(async (s) => {
          const sRegs = allRegs.filter((r) => r.seasonId === s.id);
          const sFixtures = allFixtures.filter((f) => f.seasonId === s.id);
          const groupTables = await getCompetitionGroupTables(db, s.id);
          const stageInfo = detectCompetitionStage(s, sFixtures, groupTables);
          const sStandings = allStandings
            .filter((st) => st.seasonId === s.id)
            .slice(0, 4)
            .map((st) => ({
              ...st,
              teamName: teamMap.get(st.teamId)?.name ?? '',
              shortName: teamMap.get(st.teamId)?.shortName ?? '',
              primaryColor: teamMap.get(st.teamId)?.primaryColor ?? '#1D6FF2',
              secondaryColor: teamMap.get(st.teamId)?.secondaryColor ?? '#F5C518',
              badgeUrl: teamMap.get(st.teamId)?.badgeUrl ?? '',
            }));
          const sAwards = allAwards.filter((a) => a.seasonId === s.id);
          const champ = s.championTeamId ? teamMap.get(s.championTeamId) : null;
          return {
            ...s,
            ...stageInfo,
            championTeam: champ
              ? {
                  id: champ.id,
                  name: champ.name,
                  shortName: champ.shortName,
                  badgeUrl: champ.badgeUrl,
                  primaryColor: champ.primaryColor,
                  secondaryColor: champ.secondaryColor,
                }
              : null,
            teamCount: sRegs.length,
            totalMatches: sFixtures.length,
            completedMatches: sFixtures.filter((f) => f.status === 'full_time').length,
            topStandings: sStandings,
            awards: sAwards,
          };
        })
      );

      res.json({ seasons: enrichedSeasons });
    } catch (err) {
      console.error('Seasons archive API error:', err);
      res.status(500).json({ error: 'Failed to load seasons archive.' });
    }
  });

  app.get('/api/public/notifications', async (_req, res) => {
    try {
      const items = await db
        .select()
        .from(notifications)
        .orderBy(desc(notifications.createdAt))
        .limit(30);
      res.json({ notifications: items });
    } catch (err) {
      console.error('Notifications API error:', err);
      res.status(500).json({ error: 'Failed to load notifications.' });
    }
  });

  app.post('/api/public/push/subscribe', async (req, res) => {
    try {
      const { endpoint, keys, topics } = req.body ?? {};
      if (!endpoint || typeof endpoint !== 'string' || !keys?.p256dh || !keys?.auth) {
        res.status(400).json({ error: 'Invalid push subscription payload.' });
        return;
      }

      await db
        .insert(pushSubscriptions)
        .values({
          endpoint,
          p256dh: String(keys.p256dh),
          auth: String(keys.auth),
          userAgent: String(req.headers['user-agent'] || '').slice(0, 250),
          topics: typeof topics === 'string' ? topics : 'all',
        })
        .onConflictDoUpdate({
          target: pushSubscriptions.endpoint,
          set: {
            p256dh: String(keys.p256dh),
            auth: String(keys.auth),
            topics: typeof topics === 'string' ? topics : 'all',
          },
        });

      res.json({ subscribed: true });
    } catch (err) {
      console.error('Push subscribe error:', err);
      res.status(500).json({ error: 'Failed to register push subscription.' });
    }
  });

  app.post('/api/public/push/unsubscribe', async (req, res) => {
    try {
      const { endpoint } = req.body ?? {};
      if (typeof endpoint === 'string' && endpoint) {
        await db.delete(pushSubscriptions).where(eq(pushSubscriptions.endpoint, endpoint));
      }
      res.json({ unsubscribed: true });
    } catch (err) {
      console.error('Push unsubscribe error:', err);
      res.status(500).json({ error: 'Failed to remove push subscription.' });
    }
  });

  // =========================================================================
  // PUBLIC APP REVIEW & RATING SUBMISSION
  // =========================================================================
  const ALLOWED_REVIEW_AREAS = new Set([
    'Speed & Loading',
    'Live Scores & Updates',
    'Chat & Community',
    'Fixtures & Table',
    'Design & Navigation',
    'Notifications',
  ]);
  const ALLOWED_REVIEW_PLATFORMS = new Set(['web', 'pwa', 'android']);

  app.post('/api/public/app-reviews', async (req, res) => {
    try {
      const body = req.body ?? {};
      const rating = Number(body.rating);
      if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
        res.status(400).json({ error: 'Please select a star rating from 1 to 5.' });
        return;
      }

      const feedback = typeof body.feedback === 'string' ? body.feedback.trim().slice(0, 1500) : '';
      const reviewerName = typeof body.reviewerName === 'string' ? body.reviewerName.trim().slice(0, 60) : '';
      const rawAreas: unknown[] = Array.isArray(body.performanceAreas) ? body.performanceAreas : [];
      const performanceAreas = Array.from(
        new Set(
          rawAreas
            .filter((item: unknown): item is string => typeof item === 'string' && ALLOWED_REVIEW_AREAS.has(item.trim()))
            .map((item: string) => item.trim())
        )
      ).slice(0, 6);

      const rawHours = Number(body.activeUsageHours);
      const activeUsageHours =
        Number.isFinite(rawHours) && rawHours > 0 ? Math.min(100000, Math.round(rawHours)) : 0;

      const rawPlatform = typeof body.appPlatform === 'string' ? body.appPlatform.trim().toLowerCase() : 'web';
      const appPlatform = ALLOWED_REVIEW_PLATFORMS.has(rawPlatform) ? rawPlatform : 'web';

      const rawDeviceId = typeof body.deviceId === 'string' ? body.deviceId.trim().slice(0, 128) : '';
      const deviceIdHash =
        rawDeviceId.length >= 16
          ? crypto.createHash('sha256').update(rawDeviceId).digest('hex')
          : '';

      if (deviceIdHash) {
        const recent = await db
          .select({ id: appReviews.id, createdAt: appReviews.createdAt })
          .from(appReviews)
          .where(eq(appReviews.deviceIdHash, deviceIdHash))
          .orderBy(desc(appReviews.createdAt))
          .limit(1);
        if (recent[0] && Date.now() - new Date(recent[0].createdAt).getTime() < 10 * 60 * 1000) {
          res.status(429).json({ error: 'You already submitted a review recently. Thank you for your feedback!' });
          return;
        }
      }

      const [created] = await db
        .insert(appReviews)
        .values({
          deviceIdHash,
          rating,
          performanceAreas: JSON.stringify(performanceAreas),
          feedback,
          reviewerName,
          activeUsageHours,
          appPlatform,
        })
        .returning({
          id: appReviews.id,
          rating: appReviews.rating,
          createdAt: appReviews.createdAt,
        });

      broadcastSyncEvent('sync', { scope: 'app_reviews', action: 'created' });

      // Notify all active SUPER_ADMIN emails (+ optional SUPER_ADMIN_EMAILS env list)
      let emailStatus = { emailSent: false, requiresEmailProvider: false };
      try {
        const superAdminRows = await db
          .select({ email: users.email })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .where(and(eq(userRoles.name, 'SUPER_ADMIN'), eq(users.isActive, true)));

        const envEmails = (process.env['SUPER_ADMIN_EMAILS'] || '')
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean);

        const toEmails = Array.from(
          new Set([...superAdminRows.map((r) => r.email), ...envEmails])
        );

        const mailResult = await sendAppReviewEmail({
          toEmails,
          rating,
          reviewerName,
          performanceAreas,
          feedback,
          appPlatform,
          activeUsageHours,
          submittedAt: created.createdAt,
        });
        emailStatus = {
          emailSent: mailResult.emailSent,
          requiresEmailProvider: mailResult.requiresEmailProvider,
        };
      } catch (mailErr) {
        console.error('App review email dispatch error:', mailErr);
      }

      res.status(201).json({ review: created, emailNotification: emailStatus });
    } catch (err) {
      console.error('Submit app review error:', err);
      res.status(500).json({ error: 'Failed to submit your review. Please try again.' });
    }
  });

  // =========================================================================
  // AUTHENTICATION, CAPTCHA, CO-ADMIN INVITE FLOW & BOOTSTRAP
  // =========================================================================
  const loginAttempts = new Map<string, { count: number; resetAt: number }>();

  app.get('/api/auth/captcha', (_req, res) => {
    try {
      res.setHeader('Cache-Control', 'no-store');
      res.json(createCaptchaChallenge());
    } catch (err) {
      console.error('Captcha generation error:', err);
      res.status(500).json({ error: 'Failed to generate security challenge.' });
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
      const { email, password, captchaToken, captchaAnswer } = req.body ?? {};
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const rawPassword = typeof password === 'string' ? password : '';

      const ipKey = `${req.ip}:${normalizedEmail}`;
      const now = Date.now();
      const rateRec = loginAttempts.get(ipKey);
      if (rateRec && rateRec.resetAt > now && rateRec.count >= 10) {
        res.status(429).json({ error: 'Too many login attempts. Please wait 15 minutes and try again.' });
        return;
      }

      const captcha = verifyCaptchaChallenge(captchaToken, captchaAnswer);
      if (!captcha.ok) {
        res.status(400).json({ error: captcha.error });
        return;
      }

      if (!normalizedEmail || !rawPassword) {
        res.status(400).json({ error: 'Email address and password are required.' });
        return;
      }

      const [account] = await db
        .select({
          id: users.id,
          uid: users.uid,
          email: users.email,
          displayName: users.displayName,
          photoUrl: users.photoUrl,
          roleName: userRoles.name,
          managedTeamId: users.managedTeamId,
          isActive: users.isActive,
          passwordHash: users.passwordHash,
          passwordSalt: users.passwordSalt,
        })
        .from(users)
        .innerJoin(userRoles, eq(users.roleId, userRoles.id))
        .where(sql`lower(${users.email}) = ${normalizedEmail}`)
        .limit(1);

      const validPass = account && verifyPassword(rawPassword, account.passwordHash, account.passwordSalt);
      if (!account || !validPass) {
        const nextCount = rateRec && rateRec.resetAt > now ? rateRec.count + 1 : 1;
        loginAttempts.set(ipKey, { count: nextCount, resetAt: now + 15 * 60 * 1000 });
        res.status(401).json({ error: 'Invalid administrator email or password.' });
        return;
      }

      if (!account.isActive) {
        res.status(403).json({ error: 'Account has been deactivated by a Super Admin.' });
        return;
      }

      if (account.roleName === 'VIEWER') {
        res.status(403).json({ error: 'This account does not have administrator privileges.' });
        return;
      }

      loginAttempts.delete(ipKey);
      const { rawToken, expiresAt } = await createAdminSession(account.id);
      setAdminSessionCookie(req, res, rawToken, expiresAt);

      res.json({
        sessionToken: rawToken,
        user: {
          id: account.id,
          uid: account.uid,
          email: account.email,
          displayName: account.displayName,
          photoUrl: account.photoUrl,
          roleName: account.roleName as RoleName,
          managedTeamId: account.managedTeamId,
          isActive: account.isActive,
        },
      });
    } catch (err) {
      console.error('Admin password login error:', err);
      res.status(500).json({ error: 'Authentication failed. Please try again.' });
    }
  });

  app.post('/api/auth/verify-invite', async (req, res) => {
    try {
      const { email, code, captchaToken, captchaAnswer } = req.body ?? {};
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanCode = typeof code === 'string' ? code.trim() : '';

      const captcha = verifyCaptchaChallenge(captchaToken, captchaAnswer);
      if (!captcha.ok) {
        res.status(400).json({ error: captcha.error });
        return;
      }

      if (!normalizedEmail || !/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Valid invited email and 6-digit verification code are required.' });
        return;
      }

      const [invite] = await db
        .select()
        .from(adminInvitations)
        .where(
          and(
            sql`lower(${adminInvitations.email}) = ${normalizedEmail}`,
            inArray(adminInvitations.status, ['pending', 'verified'])
          )
        )
        .orderBy(desc(adminInvitations.id))
        .limit(1);

      if (!invite) {
        res.status(404).json({ error: 'No active invitation was found for this email address.' });
        return;
      }

      if (invite.expiresAt < new Date()) {
        await db.update(adminInvitations).set({ status: 'revoked' }).where(eq(adminInvitations.id, invite.id));
        res.status(410).json({ error: 'Verification code has expired. Request a new invitation from the Super Admin.' });
        return;
      }

      if (invite.attempts >= 5) {
        await db.update(adminInvitations).set({ status: 'revoked' }).where(eq(adminInvitations.id, invite.id));
        res.status(429).json({ error: 'Maximum verification attempts exceeded. Request a fresh invitation.' });
        return;
      }

      const codeValid = verifyPassword(cleanCode, invite.codeHash, invite.codeSalt);
      if (!codeValid) {
        const nextAttempts = invite.attempts + 1;
        await db
          .update(adminInvitations)
          .set({
            attempts: nextAttempts,
            status: nextAttempts >= 5 ? 'revoked' : invite.status,
          })
          .where(eq(adminInvitations.id, invite.id));
        res.status(401).json({
          error:
            nextAttempts >= 5
              ? 'Too many incorrect code attempts. Invitation locked.'
              : `Incorrect 6-digit verification code (${5 - nextAttempts} attempts left).`,
        });
        return;
      }

      await db.update(adminInvitations).set({ status: 'verified' }).where(eq(adminInvitations.id, invite.id));

      res.json({
        verified: true,
        email: invite.email,
        displayName: invite.displayName,
        roleName: invite.roleName,
      });
    } catch (err) {
      console.error('Verify invite error:', err);
      res.status(500).json({ error: 'Failed to verify invitation code.' });
    }
  });

  app.post('/api/auth/accept-invite', async (req, res) => {
    try {
      const { email, code, password, displayName, captchaToken, captchaAnswer } = req.body ?? {};
      const normalizedEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
      const cleanCode = typeof code === 'string' ? code.trim() : '';
      const rawPassword = typeof password === 'string' ? password : '';

      const captcha = verifyCaptchaChallenge(captchaToken, captchaAnswer);
      if (!captcha.ok) {
        res.status(400).json({ error: captcha.error });
        return;
      }

      if (!normalizedEmail || !/^\d{6}$/.test(cleanCode)) {
        res.status(400).json({ error: 'Invited email and 6-digit verification code are required.' });
        return;
      }
      if (rawPassword.length < 8) {
        res.status(400).json({ error: 'Password must be at least 8 characters long.' });
        return;
      }

      const [invite] = await db
        .select()
        .from(adminInvitations)
        .where(
          and(
            sql`lower(${adminInvitations.email}) = ${normalizedEmail}`,
            inArray(adminInvitations.status, ['pending', 'verified'])
          )
        )
        .orderBy(desc(adminInvitations.id))
        .limit(1);

      if (!invite) {
        res.status(404).json({ error: 'No active invitation was found for this email address.' });
        return;
      }
      if (invite.expiresAt < new Date()) {
        await db.update(adminInvitations).set({ status: 'revoked' }).where(eq(adminInvitations.id, invite.id));
        res.status(410).json({ error: 'Invitation has expired. Request a new invitation from the Super Admin.' });
        return;
      }
      if (invite.attempts >= 5) {
        await db.update(adminInvitations).set({ status: 'revoked' }).where(eq(adminInvitations.id, invite.id));
        res.status(429).json({ error: 'Maximum verification attempts exceeded. Request a new invitation.' });
        return;
      }

      const codeValid = verifyPassword(cleanCode, invite.codeHash, invite.codeSalt);
      if (!codeValid) {
        const nextAttempts = invite.attempts + 1;
        await db
          .update(adminInvitations)
          .set({
            attempts: nextAttempts,
            status: nextAttempts >= 5 ? 'revoked' : invite.status,
          })
          .where(eq(adminInvitations.id, invite.id));
        res.status(401).json({ error: 'Invalid 6-digit verification code.' });
        return;
      }

      await ensureRolesExist();
      const [roleRow] = await db
        .select()
        .from(userRoles)
        .where(eq(userRoles.name, invite.roleName))
        .limit(1);
      if (!roleRow) {
        res.status(400).json({ error: 'Invited role does not exist.' });
        return;
      }

      const { hash, salt } = hashPassword(rawPassword);
      const finalName =
        typeof displayName === 'string' && displayName.trim().length >= 2
          ? displayName.trim().slice(0, 80)
          : invite.displayName || normalizedEmail.split('@')[0];

      const acceptedUser = await db.transaction(async (tx) => {
        const [existingUser] = await tx
          .select()
          .from(users)
          .where(sql`lower(${users.email}) = ${normalizedEmail}`)
          .limit(1);

        let userRow: typeof users.$inferSelect;
        if (existingUser) {
          const [updated] = await tx
            .update(users)
            .set({
              displayName: finalName,
              roleId: roleRow.id,
              managedTeamId: invite.managedTeamId ?? existingUser.managedTeamId,
              passwordHash: hash,
              passwordSalt: salt,
              isActive: true,
              updatedAt: new Date(),
            })
            .where(eq(users.id, existingUser.id))
            .returning();
          userRow = updated;
        } else {
          const [inserted] = await tx
            .insert(users)
            .values({
              uid: `local-admin:${crypto.randomUUID()}`,
              email: normalizedEmail,
              displayName: finalName,
              roleId: roleRow.id,
              managedTeamId: invite.managedTeamId ?? null,
              passwordHash: hash,
              passwordSalt: salt,
              isActive: true,
            })
            .returning();
          userRow = inserted;
        }

        await tx
          .update(adminInvitations)
          .set({ status: 'accepted', acceptedAt: new Date() })
          .where(eq(adminInvitations.id, invite.id));

        await tx.insert(adminActivityLogs).values({
          userId: userRow.id,
          actorEmail: normalizedEmail,
          actorRole: invite.roleName,
          action: 'ACCEPT_ADMIN_INVITE',
          entityType: 'user',
          entityId: String(userRow.id),
          summary: `${normalizedEmail} verified co-admin invite code and activated ${invite.roleName} credentials.`,
        });

        return userRow;
      });

      const { rawToken, expiresAt } = await createAdminSession(acceptedUser.id);
      setAdminSessionCookie(req, res, rawToken, expiresAt);

      res.json({
        sessionToken: rawToken,
        user: {
          id: acceptedUser.id,
          uid: acceptedUser.uid,
          email: acceptedUser.email,
          displayName: acceptedUser.displayName,
          photoUrl: acceptedUser.photoUrl,
          roleName: invite.roleName as RoleName,
          managedTeamId: acceptedUser.managedTeamId,
          isActive: acceptedUser.isActive,
        },
      });
    } catch (err) {
      console.error('Accept invite error:', err);
      res.status(500).json({ error: 'Failed to activate co-admin account.' });
    }
  });

  app.post('/api/auth/logout', async (req, res) => {
    try {
      const authHeader = req.headers.authorization;
      const bearerToken =
        authHeader && authHeader.startsWith('Bearer ') ? authHeader.slice('Bearer '.length).trim() : '';
      const cookieToken = parseCookieToken(req, ADMIN_SESSION_COOKIE);
      for (const tok of [bearerToken, cookieToken].filter(Boolean)) {
        await db.delete(adminSessions).where(eq(adminSessions.tokenHash, hashSecretToken(tok)));
      }
      clearAdminSessionCookie(req, res);
      res.json({ ok: true });
    } catch (err) {
      console.error('Logout error:', err);
      clearAdminSessionCookie(req, res);
      res.json({ ok: true });
    }
  });

  app.get('/api/auth/me', requireAuth, async (req: AuthRequest, res) => {
    try {
      const anySuperAdmin = await hasAnySuperAdmin();
      res.json({
        user: req.dbUser,
        canClaimSuperAdmin: !anySuperAdmin,
      });
    } catch (err) {
      console.error('Auth me error:', err);
      res.status(500).json({ error: 'Failed to load account profile.' });
    }
  });

  app.post('/api/auth/claim-super-admin', requireAuth, async (req: AuthRequest, res) => {
    try {
      const user = req.dbUser!;
      const updated = await db.transaction(async (tx) => {
        const superCount = await tx
          .select({ count: sql<number>`count(*)::int` })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .where(eq(userRoles.name, 'SUPER_ADMIN'));

        if ((superCount[0]?.count ?? 0) > 0) {
          return null;
        }

        const [superRole] = await tx
          .select()
          .from(userRoles)
          .where(eq(userRoles.name, 'SUPER_ADMIN'))
          .limit(1);

        const [row] = await tx
          .update(users)
          .set({ roleId: superRole.id, updatedAt: new Date() })
          .where(eq(users.id, user.id))
          .returning();

        await tx.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: 'SUPER_ADMIN',
          action: 'CLAIM_SUPER_ADMIN',
          entityType: 'user',
          entityId: String(user.id),
          summary: `${user.email} completed first-run Super Admin setup claim.`,
        });

        return row;
      });

      if (!updated) {
        res.status(409).json({
          error: 'Super Admin access has already been claimed. Ask an existing Super Admin to grant your role.',
        });
        return;
      }

      res.json({
        user: { ...user, roleName: 'SUPER_ADMIN' as RoleName },
      });
    } catch (err) {
      console.error('Claim super admin error:', err);
      res.status(500).json({ error: 'Failed to complete Super Admin setup.' });
    }
  });

  // =========================================================================
  // ADMINISTRATION API ROUTES (Protected & Role-Enforced)
  // =========================================================================
  app.get(
    '/api/admin/overview',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const seasonId = await resolveSeasonId(req.query.seasonId);
        const [activeSeason] = seasonId
          ? await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1)
          : [];

        const allSeasons = sortSeasonsByPriority(await db.select().from(seasons));
        const allTeams = await db.select().from(teams).orderBy(asc(teams.name));
        const allVenues = await db.select().from(venues).orderBy(asc(venues.name));

        const seasonFixtures = seasonId
          ? await db.select().from(fixtures).where(eq(fixtures.seasonId, seasonId))
          : [];

        const draftResults = await db
          .select({ fixtureId: matchResults.fixtureId })
          .from(matchResults)
          .where(eq(matchResults.status, 'draft'));

        const recentLogs = await db
          .select()
          .from(adminActivityLogs)
          .orderBy(desc(adminActivityLogs.createdAt))
          .limit(20);

        const regCount = seasonId
          ? (
              await db
                .select({ count: sql<number>`count(*)::int` })
                .from(teamRegistrations)
                .where(eq(teamRegistrations.seasonId, seasonId))
            )[0]?.count ?? 0
          : 0;

        const allLiveCountRow = (
          await db
            .select({ count: sql<number>`count(*)::int` })
            .from(fixtures)
            .where(eq(fixtures.status, 'live'))
        )[0];

        res.json({
          activeSeason: activeSeason ?? null,
          seasons: allSeasons,
          venues: allVenues,
          teams: allTeams.map(formatTeamRow),
          stats: {
            registeredTeams: regCount,
            totalActiveTeams: allTeams.filter((t) => t.isActive).length,
            totalMatches: seasonFixtures.length,
            completedMatches: seasonFixtures.filter((f) => f.status === 'full_time').length,
            upcomingMatches: seasonFixtures.filter((f) => f.status === 'scheduled').length,
            liveMatches: allLiveCountRow?.count ?? seasonFixtures.filter((f) => f.status === 'live').length,
            seasonLiveMatches: seasonFixtures.filter((f) => f.status === 'live').length,
            pendingResults:
              seasonFixtures.filter((f) => f.status === 'scheduled' || f.status === 'live').length +
              draftResults.length,
          },
          recentLogs,
        });
      } catch (err) {
        console.error('Admin overview error:', err);
        res.status(500).json({ error: 'Failed to load admin overview.' });
      }
    }
  );

  // --- ADMIN TEAMS & PLAYERS ---
  app.get(
    '/api/admin/teams',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const allTeams = await db.select().from(teams).orderBy(asc(teams.name));
        const allPlayers = await db.select().from(players).orderBy(asc(players.shirtNumber), asc(players.fullName));
        const allFixtures = await db.select().from(fixtures);

        const visibleTeams =
          user.roleName === 'TEAM_MANAGER' && user.managedTeamId
            ? allTeams.filter((t) => t.id === user.managedTeamId)
            : allTeams;

        res.json({
          teams: visibleTeams.map((t) => ({
            ...formatTeamRow(t),
            hasHistoricalMatches: allFixtures.some(
              (f) => f.homeTeamId === t.id || f.awayTeamId === t.id
            ),
            players: allPlayers.filter((p) => p.teamId === t.id),
          })),
        });
      } catch (err) {
        console.error('Admin teams list error:', err);
        res.status(500).json({ error: 'Failed to load teams.' });
      }
    }
  );

  app.post(
    '/api/admin/teams',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const {
          name,
          shortName,
          motto,
          description,
          badgeUrl,
          primaryColor,
          secondaryColor,
          managerName,
          managerEmail,
          assistantManagers,
          assistantManagerProfiles,
          homeVenueId,
          seasonId,
        } = req.body ?? {};

        if (!name || typeof name !== 'string' || name.trim().length < 2) {
          res.status(400).json({ error: 'Team name must be at least 2 characters.' });
          return;
        }

        const cleanBadge = sanitizeImageInput(badgeUrl);
        const cleanTeamPhoto = sanitizeImageInput((req.body ?? {}).teamPhotoUrl);
        const cleanManagerPhoto = sanitizeImageInput((req.body ?? {}).managerPhotoUrl);
        const cleanName = name.trim();
        const cleanShort =
          typeof shortName === 'string' && shortName.trim()
            ? shortName.trim().toUpperCase().slice(0, 6)
            : cleanName
                .replace(/[^A-Za-z]/g, '')
                .toUpperCase()
                .slice(0, 4) || 'ITEX';

        const uniqueSlug = `${slugify(cleanName)}-${Date.now().toString(36).slice(-4)}`;
        const serializedAssistants = serializeAssistantManagerProfiles(
          assistantManagerProfiles,
          assistantManagers,
          typeof managerName === 'string' ? managerName.trim() : ''
        );

        const created = await db.transaction(async (tx) => {
          const [team] = await tx
            .insert(teams)
            .values({
              name: cleanName,
              shortName: cleanShort,
              slug: uniqueSlug,
              motto: typeof motto === 'string' ? motto.trim() : '',
              description: typeof description === 'string' ? description.trim() : '',
              badgeUrl: cleanBadge,
              teamPhotoUrl: cleanTeamPhoto,
              primaryColor: typeof primaryColor === 'string' && primaryColor ? primaryColor : '#1D6FF2',
              secondaryColor: typeof secondaryColor === 'string' && secondaryColor ? secondaryColor : '#F5C518',
              managerName: typeof managerName === 'string' ? managerName.trim() : '',
              managerEmail: typeof managerEmail === 'string' ? managerEmail.trim() : '',
              managerPhotoUrl: cleanManagerPhoto,
              assistantManagers: serializedAssistants.namesJson,
              assistantManagerProfiles: serializedAssistants.profilesJson,
              homeVenueId: Number(homeVenueId) > 0 ? Number(homeVenueId) : null,
              isActive: true,
              isArchived: false,
              isDemo: false,
            })
            .returning();

          const targetSeasonId = await resolveSeasonId(seasonId);
          if (targetSeasonId) {
            await tx
              .insert(teamRegistrations)
              .values({ seasonId: targetSeasonId, teamId: team.id, status: 'approved' })
              .onConflictDoNothing();
            await recalculateSeasonStandingsAndPlayers(tx, targetSeasonId);
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'CREATE_TEAM',
            entityType: 'team',
            entityId: String(team.id),
            summary: `Registered team ${team.name} (${team.shortName}).`,
          });

          return team;
        });

        broadcastSyncEvent('sync', { scope: 'teams', action: 'created', teamId: created.id });
        res.status(201).json({ team: formatTeamRow(created) });
      } catch (err: unknown) {
        console.error('Create team error:', err);
        const message = err instanceof Error ? err.message : 'Failed to register team.';
        res.status(400).json({ error: message });
      }
    }
  );

  app.patch(
    '/api/admin/teams/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const teamId = Number(req.params.id);
        if (!Number.isInteger(teamId) || teamId <= 0) {
          res.status(400).json({ error: 'Invalid team ID.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && user.managedTeamId !== teamId) {
          res.status(403).json({ error: 'Team Managers can only update their assigned club.' });
          return;
        }

        const [existing] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Team not found.' });
          return;
        }

        const body = req.body ?? {};
        const cleanBadge =
          body.badgeUrl !== undefined ? sanitizeImageInput(body.badgeUrl) : existing.badgeUrl;
        const cleanTeamPhoto =
          body.teamPhotoUrl !== undefined ? sanitizeImageInput(body.teamPhotoUrl) : existing.teamPhotoUrl;
        const cleanManagerPhoto =
          body.managerPhotoUrl !== undefined ? sanitizeImageInput(body.managerPhotoUrl) : existing.managerPhotoUrl;

        const nextArchived =
          typeof body.isArchived === 'boolean' && user.roleName !== 'TEAM_MANAGER'
            ? body.isArchived
            : existing.isArchived;

        const nextActive =
          nextArchived
            ? false
            : typeof body.isActive === 'boolean' && user.roleName !== 'TEAM_MANAGER'
              ? body.isActive
              : existing.isActive;

        const nextManagerNameForAssistants =
          typeof body.managerName === 'string' ? body.managerName.trim() : existing.managerName;
        const serializedAssistants =
          body.assistantManagerProfiles !== undefined
            ? serializeAssistantManagerProfiles(
                body.assistantManagerProfiles,
                undefined,
                nextManagerNameForAssistants
              )
            : body.assistantManagers !== undefined
              ? serializeAssistantManagerProfiles(
                  existing.assistantManagerProfiles,
                  body.assistantManagers,
                  nextManagerNameForAssistants
                )
              : serializeAssistantManagerProfiles(
                  existing.assistantManagerProfiles,
                  existing.assistantManagers,
                  nextManagerNameForAssistants
                );

        const updated = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(teams)
            .set({
              name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
              shortName:
                typeof body.shortName === 'string' && body.shortName.trim()
                  ? body.shortName.trim().toUpperCase().slice(0, 6)
                  : existing.shortName,
              motto: typeof body.motto === 'string' ? body.motto.trim() : existing.motto,
              description: typeof body.description === 'string' ? body.description.trim() : existing.description,
              badgeUrl: cleanBadge,
              teamPhotoUrl: cleanTeamPhoto,
              primaryColor: typeof body.primaryColor === 'string' && body.primaryColor ? body.primaryColor : existing.primaryColor,
              secondaryColor:
                typeof body.secondaryColor === 'string' && body.secondaryColor
                  ? body.secondaryColor
                  : existing.secondaryColor,
              managerName: nextManagerNameForAssistants,
              managerEmail: typeof body.managerEmail === 'string' ? body.managerEmail.trim() : existing.managerEmail,
              managerPhotoUrl: cleanManagerPhoto,
              assistantManagers: serializedAssistants.namesJson,
              assistantManagerProfiles: serializedAssistants.profilesJson,
              homeVenueId:
                body.homeVenueId !== undefined
                  ? Number(body.homeVenueId) > 0
                    ? Number(body.homeVenueId)
                    : null
                  : existing.homeVenueId,
              isActive: nextActive,
              isArchived: nextArchived,
              updatedAt: new Date(),
            })
            .where(eq(teams.id, teamId))
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: nextArchived && !existing.isArchived ? 'ARCHIVE_TEAM' : 'UPDATE_TEAM',
            entityType: 'team',
            entityId: String(teamId),
            summary: `${nextArchived ? 'Archived' : 'Updated'} club profile for ${row.name} (Active: ${row.isActive}).`,
          });

          return row;
        });

        broadcastSyncEvent('sync', { scope: 'teams', action: 'updated', teamId });
        res.json({ team: formatTeamRow(updated) });
      } catch (err: unknown) {
        console.error('Update team error:', err);
        const message = err instanceof Error ? err.message : 'Failed to update team.';
        res.status(400).json({ error: message });
      }
    }
  );

  app.post(
    '/api/admin/teams/:id/restore',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const teamId = Number(req.params.id);
        const [existing] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Team not found.' });
          return;
        }

        const [restored] = await db
          .update(teams)
          .set({ isArchived: false, isActive: true, updatedAt: new Date() })
          .where(eq(teams.id, teamId))
          .returning();

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'RESTORE_TEAM',
          entityType: 'team',
          entityId: String(teamId),
          summary: `Restored archived team ${restored.name} to active directory.`,
        });

        broadcastSyncEvent('sync', { scope: 'teams', action: 'restored', teamId });
        res.json({ team: restored });
      } catch (err) {
        console.error('Restore team error:', err);
        res.status(500).json({ error: 'Failed to restore archived team.' });
      }
    }
  );

  app.delete(
    '/api/admin/teams/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const teamId = Number(req.params.id);
        if (!Number.isInteger(teamId) || teamId <= 0) {
          res.status(400).json({ error: 'Invalid team ID.' });
          return;
        }

        const [existing] = await db.select().from(teams).where(eq(teams.id, teamId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Team not found.' });
          return;
        }

        await db.transaction(async (tx) => {
          const teamFixtures = await tx
            .select({ id: fixtures.id, seasonId: fixtures.seasonId })
            .from(fixtures)
            .where(or(eq(fixtures.homeTeamId, teamId), eq(fixtures.awayTeamId, teamId)));

          const affectedSeasonIds = Array.from(new Set(teamFixtures.map((f) => f.seasonId)));
          const fixtureIds = teamFixtures.map((f) => f.id);

          if (fixtureIds.length > 0) {
            await tx.delete(fixtures).where(inArray(fixtures.id, fixtureIds));
          }

          await tx
            .update(seasons)
            .set({ championTeamId: null, updatedAt: new Date() })
            .where(eq(seasons.championTeamId, teamId));

          await tx
            .update(users)
            .set({ managedTeamId: null, updatedAt: new Date() })
            .where(eq(users.managedTeamId, teamId));

          await tx.delete(teams).where(eq(teams.id, teamId));

          for (const sId of affectedSeasonIds) {
            await recalculateSeasonStandingsAndPlayers(tx, sId);
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_TEAM',
            entityType: 'team',
            entityId: String(teamId),
            summary: `Permanently deleted team ${existing.name}${fixtureIds.length > 0 ? ` and ${fixtureIds.length} associated match record(s)` : ''}.`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'teams', action: 'deleted', teamId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete team error:', err);
        res.status(500).json({ error: 'Failed to delete team.' });
      }
    }
  );

  // --- ADMIN PLAYERS & TRANSFERS ---
  app.get(
    '/api/admin/players',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        await processExpiredLoanReturns();
        const user = req.dbUser!;
        const allTeams = await db.select().from(teams).orderBy(asc(teams.name));
        const teamMap = new Map(allTeams.map((t) => [t.id, t]));
        const allSeasons = await db.select().from(seasons);
        const seasonMap = new Map(allSeasons.map((s) => [s.id, s]));

        const allPlayers = await db
          .select()
          .from(players)
          .orderBy(asc(players.fullName));

        const visiblePlayers =
          user.roleName === 'TEAM_MANAGER' && user.managedTeamId
            ? allPlayers.filter((p) => p.teamId === user.managedTeamId)
            : allPlayers;

        const allTransfers = await db
          .select()
          .from(playerTransfers)
          .orderBy(desc(playerTransfers.transferDate), desc(playerTransfers.id));

        const transfersByPlayer = new Map<number, Array<Record<string, unknown>>>();
        for (const tr of allTransfers) {
          const arr = transfersByPlayer.get(tr.playerId) ?? [];
          arr.push({
            ...tr,
            fromTeamName: tr.fromTeamId ? teamMap.get(tr.fromTeamId)?.name ?? 'Previous Club' : 'Academy / Free Agent',
            toTeamName: teamMap.get(tr.toTeamId)?.name ?? 'Club',
            seasonName: tr.seasonId ? seasonMap.get(tr.seasonId)?.name ?? '' : '',
            loanEndSeasonName: tr.loanEndSeasonId ? seasonMap.get(tr.loanEndSeasonId)?.name ?? '' : '',
          });
          transfersByPlayer.set(tr.playerId, arr);
        }

        res.json({
          players: visiblePlayers.map((p) => {
            const tm = teamMap.get(p.teamId);
            return {
              ...p,
              teamName: tm?.name ?? '',
              teamShortName: tm?.shortName ?? '',
              teamBadgeUrl: tm?.badgeUrl ?? '',
              teamPrimaryColor: tm?.primaryColor ?? '#1D6FF2',
              teamSecondaryColor: tm?.secondaryColor ?? '#F5C518',
              transfers: transfersByPlayer.get(p.id) ?? [],
            };
          }),
        });
      } catch (err) {
        console.error('Admin players error:', err);
        res.status(500).json({ error: 'Failed to load players.' });
      }
    }
  );

  app.post(
    '/api/admin/players',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const {
          teamId,
          fullName,
          jerseyName,
          photoUrl,
          shirtNumber,
          position,
          nationality,
          biography,
          awardsSummary,
          appearances,
        } = req.body ?? {};
        const tid = Number(teamId);
        if (!Number.isInteger(tid) || tid <= 0) {
          res.status(400).json({ error: 'Valid team is required.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && user.managedTeamId !== tid) {
          res.status(403).json({ error: 'Team Managers can only register players for their assigned club.' });
          return;
        }
        if (!fullName || typeof fullName !== 'string' || fullName.trim().length < 2) {
          res.status(400).json({ error: 'Player full name is required.' });
          return;
        }

        const cleanPhoto = sanitizeImageInput(photoUrl);
        const normalizedPos = normalizePlayerPosition(typeof position === 'string' ? position : 'Central Midfielder');

        const [player] = await db
          .insert(players)
          .values({
            teamId: tid,
            fullName: fullName.trim(),
            jerseyName: typeof jerseyName === 'string' ? jerseyName.trim().slice(0, 40) : '',
            photoUrl: cleanPhoto,
            shirtNumber: Number(shirtNumber) > 0 ? Number(shirtNumber) : null,
            position: normalizedPos,
            nationality: typeof nationality === 'string' && nationality.trim() ? nationality.trim() : 'Uganda',
            biography: typeof biography === 'string' ? biography.trim().slice(0, 1500) : '',
            awardsSummary: typeof awardsSummary === 'string' ? awardsSummary.trim().slice(0, 500) : '',
            appearances: Number(appearances) >= 0 ? Number(appearances) : 0,
            isActive: true,
          })
          .returning();

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'REGISTER_PLAYER',
          entityType: 'player',
          entityId: String(player.id),
          summary: `Registered player ${player.fullName} (#${player.shirtNumber ?? '-'}, ${normalizedPos}) to team #${tid}.`,
        });

        broadcastSyncEvent('sync', { scope: 'players', action: 'player_added', teamId: tid, playerId: player.id });
        res.status(201).json({ player });
      } catch (err: unknown) {
        console.error('Create player error:', err);
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to register player.' });
      }
    }
  );

  app.patch(
    '/api/admin/players/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const playerId = Number(req.params.id);
        const [existing] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Player not found.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && user.managedTeamId !== existing.teamId) {
          res.status(403).json({ error: 'Team Managers can only edit players on their assigned club.' });
          return;
        }

        const body = req.body ?? {};
        const cleanPhoto = body.photoUrl !== undefined ? sanitizeImageInput(body.photoUrl) : existing.photoUrl;

        const [updated] = await db
          .update(players)
          .set({
            fullName:
              typeof body.fullName === 'string' && body.fullName.trim().length >= 2
                ? body.fullName.trim()
                : existing.fullName,
            jerseyName:
              typeof body.jerseyName === 'string'
                ? body.jerseyName.trim().slice(0, 40)
                : existing.jerseyName,
            photoUrl: cleanPhoto,
            shirtNumber:
              body.shirtNumber !== undefined
                ? Number(body.shirtNumber) > 0
                  ? Number(body.shirtNumber)
                  : null
                : existing.shirtNumber,
            position:
              typeof body.position === 'string' && body.position.trim()
                ? normalizePlayerPosition(body.position)
                : existing.position,
            nationality:
              typeof body.nationality === 'string' && body.nationality.trim()
                ? body.nationality.trim()
                : existing.nationality,
            biography: typeof body.biography === 'string' ? body.biography.trim().slice(0, 1500) : existing.biography,
            awardsSummary:
              typeof body.awardsSummary === 'string' ? body.awardsSummary.trim().slice(0, 500) : existing.awardsSummary,
            appearances:
              body.appearances !== undefined && Number(body.appearances) >= 0
                ? Number(body.appearances)
                : existing.appearances,
            isActive: typeof body.isActive === 'boolean' ? body.isActive : existing.isActive,
            updatedAt: new Date(),
          })
          .where(eq(players.id, playerId))
          .returning();

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'UPDATE_PLAYER',
          entityType: 'player',
          entityId: String(playerId),
          summary: `Updated player profile for ${updated.fullName} (${updated.position}).`,
        });

        broadcastSyncEvent('sync', { scope: 'players', action: 'player_updated', playerId });
        res.json({ player: updated });
      } catch (err: unknown) {
        console.error('Update player error:', err);
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to update player.' });
      }
    }
  );

  app.post(
    '/api/admin/players/:id/transfer',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const playerId = Number(req.params.id);
        const {
          toTeamId,
          seasonId,
          transferDate,
          transferType,
          notes,
          newShirtNumber,
          loanEndDate,
          loanEndSeasonId,
        } = req.body ?? {};
        const nextTeamId = Number(toTeamId);

        if (!Number.isInteger(playerId) || playerId <= 0 || !Number.isInteger(nextTeamId) || nextTeamId <= 0) {
          res.status(400).json({ error: 'Valid player and destination club are required.' });
          return;
        }

        const [existing] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Player not found.' });
          return;
        }
        if (existing.teamId === nextTeamId) {
          res.status(400).json({ error: 'Destination club must be different from the current club.' });
          return;
        }

        const [destTeam] = await db.select().from(teams).where(eq(teams.id, nextTeamId)).limit(1);
        const [fromTeam] = await db.select().from(teams).where(eq(teams.id, existing.teamId)).limit(1);
        if (!destTeam) {
          res.status(404).json({ error: 'Destination club not found.' });
          return;
        }

        const resolvedSeasonId = await resolveSeasonId(seasonId);
        const [transferSeason] = resolvedSeasonId
          ? await db.select().from(seasons).where(eq(seasons.id, resolvedSeasonId)).limit(1)
          : [];
        const cleanDate =
          typeof transferDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(transferDate)
            ? transferDate
            : getTodayEatDate();
        const cleanType = ['Permanent', 'Free', 'Loan'].includes(String(transferType))
          ? String(transferType)
          : 'Permanent';

        let cleanLoanEndDate: string | null = null;
        let cleanLoanEndSeasonId: number | null = null;
        let loanEndSeasonName = '';

        if (cleanType === 'Loan') {
          if (typeof loanEndDate === 'string' && loanEndDate.trim()) {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(loanEndDate.trim())) {
              res.status(400).json({ error: 'Loan end date must be a valid YYYY-MM-DD date.' });
              return;
            }
            if (loanEndDate.trim() < cleanDate) {
              res.status(400).json({ error: 'Loan end date cannot be earlier than the transfer date.' });
              return;
            }
            cleanLoanEndDate = loanEndDate.trim();
          }
          if (loanEndSeasonId !== undefined && loanEndSeasonId !== null && loanEndSeasonId !== '') {
            const parsedEndSeasonId = Number(loanEndSeasonId);
            if (!Number.isInteger(parsedEndSeasonId) || parsedEndSeasonId <= 0) {
              res.status(400).json({ error: 'Select a valid season for the loan spell end.' });
              return;
            }
            const [endSeason] = await db
              .select()
              .from(seasons)
              .where(eq(seasons.id, parsedEndSeasonId))
              .limit(1);
            if (!endSeason) {
              res.status(404).json({ error: 'Selected loan end season was not found.' });
              return;
            }
            if (endSeason.status === 'closed' || endSeason.status === 'archived') {
              res.status(400).json({ error: 'Choose an active or upcoming season for the loan spell end.' });
              return;
            }
            cleanLoanEndSeasonId = endSeason.id;
            loanEndSeasonName = endSeason.name;
          }
        }

        const nextShirtNumber =
          newShirtNumber !== undefined && Number(newShirtNumber) > 0
            ? Number(newShirtNumber)
            : existing.shirtNumber;
        const cleanNotes = typeof notes === 'string' ? notes.trim().slice(0, 300) : '';
        const hasAutoReturn = cleanType === 'Loan' && Boolean(cleanLoanEndDate || cleanLoanEndSeasonId);

        const result = await db.transaction(async (tx) => {
          const now = new Date();
          // Close any prior active loan for this player so it won't auto-revert this new move
          await tx
            .update(playerTransfers)
            .set({
              loanReturnStatus: 'returned',
              loanReturnedAt: now,
            })
            .where(
              and(
                eq(playerTransfers.playerId, playerId),
                eq(playerTransfers.loanReturnStatus, 'active')
              )
            );

          const [transfer] = await tx
            .insert(playerTransfers)
            .values({
              playerId,
              fromTeamId: existing.teamId,
              toTeamId: nextTeamId,
              seasonId: resolvedSeasonId,
              transferDate: cleanDate,
              transferType: cleanType,
              loanEndDate: cleanLoanEndDate,
              loanEndSeasonId: cleanLoanEndSeasonId,
              loanReturnStatus: hasAutoReturn ? 'active' : 'none',
              originalShirtNumber: cleanType === 'Loan' ? existing.shirtNumber : null,
              notes: cleanNotes,
              recordedByUserId: user.id,
            })
            .returning();

          const [updatedPlayer] = await tx
            .update(players)
            .set({
              teamId: nextTeamId,
              shirtNumber: nextShirtNumber,
              isActive: true,
              updatedAt: now,
            })
            .where(eq(players.id, playerId))
            .returning();

          const newsPayload = buildTransferNewsPayload({
            player: existing,
            fromTeamName: fromTeam?.name ?? 'Previous Club',
            toTeamName: destTeam.name,
            transferType: cleanType,
            transferDate: cleanDate,
            seasonName: transferSeason?.name,
            loanEndDate: cleanLoanEndDate,
            loanEndSeasonName,
            notes: cleanNotes,
            newShirtNumber: nextShirtNumber,
          });

          const slug = `transfer-${transfer.id}-${slugify(existing.fullName).slice(0, 32)}`;
          const [newsArticle] = await tx
            .insert(newsAnnouncements)
            .values({
              title: newsPayload.title,
              slug,
              category: 'transfers',
              summary: newsPayload.summary,
              content: newsPayload.content,
              imageUrl: newsPayload.imageUrl,
              seasonId: resolvedSeasonId,
              status: 'published',
              isImportant: true,
              authorId: user.id,
              publishedAt: now,
            })
            .returning();

          const notif = await dispatchNotification(tx, {
            type: 'announcement',
            title: newsPayload.title,
            message: newsPayload.summary,
            linkUrl: `/news?article=${newsArticle.id}`,
            seasonId: resolvedSeasonId,
            isImportant: true,
          });

          const loanSummary = hasAutoReturn
            ? ` [auto-return: ${[cleanLoanEndDate ? `on ${cleanLoanEndDate}` : '', loanEndSeasonName ? `after ${loanEndSeasonName}` : ''].filter(Boolean).join(' or ')}]`
            : '';

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'TRANSFER_PLAYER',
            entityType: 'player',
            entityId: String(playerId),
            summary: `Transferred ${existing.fullName} from ${fromTeam?.name ?? existing.teamId} to ${destTeam.name} (${cleanType}, ${cleanDate})${loanSummary}. Transfer news published.`,
          });

          return {
            transfer: {
              ...transfer,
              fromTeamName: fromTeam?.name ?? 'Previous Club',
              toTeamName: destTeam.name,
              seasonName: transferSeason?.name ?? '',
              loanEndSeasonName,
            },
            updatedPlayer,
            newsArticle,
            notif,
          };
        });

        broadcastSyncEvent('sync', { scope: 'players', action: 'transferred', playerId });
        broadcastSyncEvent('sync', { scope: 'news', action: 'published', id: result.newsArticle.id });
        if (result.notif) void sendWebPushBroadcast(result.notif);
        res.json({
          transfer: result.transfer,
          updatedPlayer: result.updatedPlayer,
          newsArticle: result.newsArticle,
        });
      } catch (err) {
        console.error('Player transfer error:', err);
        res.status(500).json({ error: 'Failed to record player transfer.' });
      }
    }
  );

  app.post(
    '/api/admin/players/:id/return-loan',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const playerId = Number(req.params.id);
        if (!Number.isInteger(playerId) || playerId <= 0) {
          res.status(400).json({ error: 'Valid player ID is required.' });
          return;
        }
        const [activeLoan] = await db
          .select()
          .from(playerTransfers)
          .where(
            and(
              eq(playerTransfers.playerId, playerId),
              eq(playerTransfers.transferType, 'Loan'),
              eq(playerTransfers.loanReturnStatus, 'active')
            )
          )
          .orderBy(desc(playerTransfers.id))
          .limit(1);

        if (!activeLoan) {
          res.status(404).json({ error: 'No active loan spell found for this player.' });
          return;
        }

        const outcome = await executeLoanReturn(activeLoan, {
          returnReason: 'recall by parent club',
          actorUserId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
        });

        if (!outcome) {
          res.status(400).json({ error: 'Unable to return player — player may have already moved clubs.' });
          return;
        }

        broadcastSyncEvent('sync', { scope: 'players', action: 'loan_returned', playerId });
        broadcastSyncEvent('sync', { scope: 'news', action: 'published', id: outcome.newsArticle.id });
        if (outcome.notif) void sendWebPushBroadcast(outcome.notif);
        res.json({
          returned: true,
          transfer: outcome.transfer,
          updatedPlayer: outcome.updatedPlayer,
          newsArticle: outcome.newsArticle,
        });
      } catch (err) {
        console.error('Manual loan return error:', err);
        res.status(500).json({ error: 'Failed to return player from loan.' });
      }
    }
  );

  app.delete(
    '/api/admin/players/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const playerId = Number(req.params.id);
        const [existing] = await db.select().from(players).where(eq(players.id, playerId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Player not found.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && user.managedTeamId !== existing.teamId) {
          res.status(403).json({ error: 'Cannot modify another club squad.' });
          return;
        }

        if (req.query.archive === 'true') {
          await db.update(players).set({ isActive: false, updatedAt: new Date() }).where(eq(players.id, playerId));
          broadcastSyncEvent('sync', { scope: 'players', action: 'player_archived', teamId: existing.teamId });
          res.json({ archived: true });
          return;
        }

        await db.transaction(async (tx) => {
          await tx.delete(players).where(eq(players.id, playerId));
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_PLAYER',
            entityType: 'player',
            entityId: String(playerId),
            summary: `Permanently deleted player ${existing.fullName} from squad.`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'players', action: 'player_deleted', teamId: existing.teamId, playerId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete player error:', err);
        res.status(500).json({ error: 'Failed to delete player.' });
      }
    }
  );

  // =========================================================================
  // CENTRAL MEDIA LIBRARY (PERSISTENT CLOUD SQL STORAGE + USAGE PROTECTION)
  // =========================================================================
  app.get(
    '/api/admin/media',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    async (_req, res) => {
      try {
        const rows = await db
          .select({
            id: mediaAssets.id,
            title: mediaAssets.title,
            fileName: mediaAssets.fileName,
            category: mediaAssets.category,
            mediaType: mediaAssets.mediaType,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
            uploadedByEmail: mediaAssets.uploadedByEmail,
            createdAt: mediaAssets.createdAt,
            updatedAt: mediaAssets.updatedAt,
          })
          .from(mediaAssets)
          .orderBy(desc(mediaAssets.createdAt));

        const usageMap = await computeMediaUsageMap(false);
        const totalBytes = rows.reduce((sum, r) => sum + (r.sizeBytes || 0), 0);

        res.json({
          assets: rows.map((r) => {
            const usedBy = usageMap.get(r.id) ?? [];
            return {
              ...r,
              url: `/api/public/media/${r.id}?v=${r.updatedAt.getTime()}`,
              usageCount: usedBy.length,
              usedBy,
            };
          }),
          totalBytes,
          quotaBytes: TOTAL_MEDIA_QUOTA_BYTES,
        });
      } catch (err) {
        console.error('Media list error:', err);
        res.status(500).json({ error: 'Failed to load media library.' });
      }
    }
  );

  app.post(
    '/api/admin/media/upload',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    express.raw({ type: '*/*', limit: '24mb' }),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        if (buffer.length === 0) {
          res.status(400).json({ error: 'Uploaded file payload is empty.' });
          return;
        }

        const declaredMime = String(req.headers['x-file-mime'] || req.headers['content-type'] || '');
        const verified = detectVerifiedMime(buffer, declaredMime);
        if (!verified) {
          res.status(400).json({
            error: 'Unsupported or invalid file format. Allowed: PNG, JPEG, WEBP, ICO, MP4, WebM.',
          });
          return;
        }

        const maxBytes = verified.mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (buffer.length > maxBytes) {
          res.status(413).json({
            error: `File exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit for ${verified.mediaType}s.`,
          });
          return;
        }

        const [usageAgg] = await db
          .select({ total: sql<number>`coalesce(sum(${mediaAssets.sizeBytes}), 0)::int` })
          .from(mediaAssets);
        if ((usageAgg?.total ?? 0) + buffer.length > TOTAL_MEDIA_QUOTA_BYTES) {
          res.status(507).json({
            error: 'Media library storage quota reached. Delete unused assets before uploading more.',
          });
          return;
        }

        const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || 'upload')).slice(0, 120);
        const rawTitle = decodeURIComponent(String(req.headers['x-media-title'] || rawFileName)).slice(0, 120);
        const rawCategory = String(req.headers['x-media-category'] || 'general');
        const category = (ALLOWED_MEDIA_CATEGORIES as string[]).includes(rawCategory)
          ? rawCategory
          : 'news_images';

        let storedBuffer = buffer;
        let storedMime = verified.mimeType;
        let storedFileName = rawFileName;
        if (verified.mediaType === 'image') {
          const opt = await compressImageBuffer(buffer, verified.mimeType, category);
          storedBuffer = opt.buffer;
          storedMime = opt.mimeType;
          if (opt.compressed) {
            storedFileName = replaceFileExtForMime(rawFileName, opt.mimeType);
          }
        }

        const [created] = await db
          .insert(mediaAssets)
          .values({
            title: rawTitle || storedFileName,
            fileName: storedFileName,
            category,
            mediaType: verified.mediaType,
            mimeType: storedMime,
            sizeBytes: storedBuffer.length,
            dataBase64: storedBuffer.toString('base64'),
            uploadedByUserId: user.id,
            uploadedByEmail: user.email,
          })
          .returning({
            id: mediaAssets.id,
            title: mediaAssets.title,
            fileName: mediaAssets.fileName,
            category: mediaAssets.category,
            mediaType: mediaAssets.mediaType,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
            uploadedByEmail: mediaAssets.uploadedByEmail,
            createdAt: mediaAssets.createdAt,
            updatedAt: mediaAssets.updatedAt,
          });

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'UPLOAD_MEDIA',
          entityType: 'media',
          entityId: String(created.id),
          summary: `Uploaded ${verified.mediaType} "${created.title}" (${Math.round(storedBuffer.length / 1024)}KB) into ${category}.`,
        });

        res.status(201).json({
          asset: {
            ...created,
            url: `/api/public/media/${created.id}?v=${created.updatedAt.getTime()}`,
            usageCount: 0,
            usedBy: [],
          },
        });
      } catch (err) {
        console.error('Upload media error:', err);
        res.status(500).json({ error: 'Failed to store uploaded media asset.' });
      }
    }
  );

  app.put(
    '/api/admin/media/:id/replace',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    express.raw({ type: '*/*', limit: '24mb' }),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const id = Number(req.params.id);
        const [existing] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Media asset not found.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && existing.uploadedByUserId !== user.id) {
          res.status(403).json({ error: 'Team Managers can only replace assets they uploaded.' });
          return;
        }

        const buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
        const declaredMime = String(req.headers['x-file-mime'] || req.headers['content-type'] || '');
        const verified = detectVerifiedMime(buffer, declaredMime);
        if (!verified) {
          res.status(400).json({ error: 'Unsupported file format for replacement.' });
          return;
        }
        const maxBytes = verified.mediaType === 'video' ? MAX_VIDEO_BYTES : MAX_IMAGE_BYTES;
        if (buffer.length > maxBytes) {
          res.status(413).json({ error: `Replacement exceeds ${Math.round(maxBytes / (1024 * 1024))}MB limit.` });
          return;
        }

        const rawFileName = decodeURIComponent(String(req.headers['x-file-name'] || existing.fileName)).slice(0, 120);
        let storedBuffer = buffer;
        let storedMime = verified.mimeType;
        let storedFileName = rawFileName;
        if (verified.mediaType === 'image') {
          const opt = await compressImageBuffer(buffer, verified.mimeType, existing.category);
          storedBuffer = opt.buffer;
          storedMime = opt.mimeType;
          if (opt.compressed) {
            storedFileName = replaceFileExtForMime(rawFileName, opt.mimeType);
          }
        }

        const [updated] = await db
          .update(mediaAssets)
          .set({
            fileName: storedFileName,
            mediaType: verified.mediaType,
            mimeType: storedMime,
            sizeBytes: storedBuffer.length,
            dataBase64: storedBuffer.toString('base64'),
            updatedAt: new Date(),
          })
          .where(eq(mediaAssets.id, id))
          .returning({
            id: mediaAssets.id,
            title: mediaAssets.title,
            fileName: mediaAssets.fileName,
            category: mediaAssets.category,
            mediaType: mediaAssets.mediaType,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
            uploadedByEmail: mediaAssets.uploadedByEmail,
            createdAt: mediaAssets.createdAt,
            updatedAt: mediaAssets.updatedAt,
          });
        clearOptimizedMediaCacheForId(id);

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'REPLACE_MEDIA',
          entityType: 'media',
          entityId: String(id),
          summary: `Replaced binary asset for "${updated.title}".`,
        });

        broadcastSyncEvent('sync', { scope: 'media', action: 'replaced', mediaId: id });
        res.json({
          asset: {
            ...updated,
            url: `/api/public/media/${updated.id}?v=${updated.updatedAt.getTime()}`,
          },
        });
      } catch (err) {
        console.error('Replace media error:', err);
        res.status(500).json({ error: 'Failed to replace media file.' });
      }
    }
  );

  app.patch(
    '/api/admin/media/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const id = Number(req.params.id);
        const [existing] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Media asset not found.' });
          return;
        }
        if (user.roleName === 'TEAM_MANAGER' && existing.uploadedByUserId !== user.id) {
          res.status(403).json({ error: 'Cannot edit media uploaded by another administrator.' });
          return;
        }

        const { title, category } = req.body ?? {};
        const nextCategory =
          typeof category === 'string' && (ALLOWED_MEDIA_CATEGORIES as string[]).includes(category)
            ? category
            : existing.category;

        const [updated] = await db
          .update(mediaAssets)
          .set({
            title: typeof title === 'string' && title.trim() ? title.trim().slice(0, 120) : existing.title,
            category: nextCategory,
            updatedAt: new Date(),
          })
          .where(eq(mediaAssets.id, id))
          .returning({
            id: mediaAssets.id,
            title: mediaAssets.title,
            fileName: mediaAssets.fileName,
            category: mediaAssets.category,
            mediaType: mediaAssets.mediaType,
            mimeType: mediaAssets.mimeType,
            sizeBytes: mediaAssets.sizeBytes,
            uploadedByEmail: mediaAssets.uploadedByEmail,
            createdAt: mediaAssets.createdAt,
            updatedAt: mediaAssets.updatedAt,
          });

        res.json({
          asset: {
            ...updated,
            url: `/api/public/media/${updated.id}?v=${updated.updatedAt.getTime()}`,
          },
        });
      } catch (err) {
        console.error('Update media metadata error:', err);
        res.status(500).json({ error: 'Failed to update media metadata.' });
      }
    }
  );

  app.delete(
    '/api/admin/media/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const id = Number(req.params.id);
        const [existing] = await db.select().from(mediaAssets).where(eq(mediaAssets.id, id)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Media asset not found.' });
          return;
        }

        // Enforce usage check against published content, clubs, players, and published news
        const usageMap = await computeMediaUsageMap(true);
        const refs = usageMap.get(id) ?? [];
        if (refs.length > 0) {
          res.status(409).json({
            error: `Cannot delete "${existing.title}" because it is actively referenced by: ${refs.join(', ')}. Replace or unassign it before deleting.`,
            usedBy: refs,
          });
          return;
        }

        await db.delete(mediaAssets).where(eq(mediaAssets.id, id));
        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'DELETE_MEDIA',
          entityType: 'media',
          entityId: String(id),
          summary: `Deleted unused media asset "${existing.title}".`,
        });

        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete media error:', err);
        res.status(500).json({ error: 'Failed to delete media asset.' });
      }
    }
  );

  // =========================================================================
  // BRANDING, HERO BACKGROUND & CMS CONTENT (DRAFT / PREVIEW / PUBLISH / RESTORE)
  // =========================================================================
  app.get(
    '/api/admin/site-config',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (_req, res) => {
      try {
        const configs = await getAdminSiteConfigs();
        res.json({ configs });
      } catch (err) {
        console.error('Site config fetch error:', err);
        res.status(500).json({ error: 'Failed to load site configuration.' });
      }
    }
  );

  function assertSiteConfigRole(key: string, role: RoleName): boolean {
    if (key === 'branding' || key === 'hero') return role === 'SUPER_ADMIN';
    if (key === 'content') return role === 'SUPER_ADMIN' || role === 'EDITOR';
    return false;
  }

  app.put(
    '/api/admin/site-config/:key/draft',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const key = String(req.params.key);
        if (!['branding', 'hero', 'content'].includes(key)) {
          res.status(400).json({ error: 'Invalid site configuration key.' });
          return;
        }
        if (!assertSiteConfigRole(key, user.roleName)) {
          res.status(403).json({
            error: `Only Super Admin can modify ${key} settings.`,
          });
          return;
        }

        await ensureSiteConfigRow(key as 'branding' | 'hero' | 'content');

        const sanitized =
          key === 'branding'
            ? sanitizeBrandingConfig(req.body)
            : key === 'hero'
              ? sanitizeHeroConfig(req.body)
              : sanitizeContentConfig(req.body);

        await db
          .update(siteConfigs)
          .set({
            draftJson: JSON.stringify(sanitized),
            updatedByEmail: user.email,
            draftUpdatedAt: new Date(),
          })
          .where(eq(siteConfigs.key, key));

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'SAVE_SITE_DRAFT',
          entityType: 'site_config',
          entityId: key,
          summary: `Saved draft changes for ${key} configuration.`,
        });

        const configs = await getAdminSiteConfigs();
        res.json({ entry: configs[key as 'branding' | 'hero' | 'content'] });
      } catch (err: unknown) {
        console.error('Save site draft error:', err);
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to save draft.' });
      }
    }
  );

  app.post(
    '/api/admin/site-config/:key/publish',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const key = String(req.params.key);
        if (!['branding', 'hero', 'content'].includes(key)) {
          res.status(400).json({ error: 'Invalid site configuration key.' });
          return;
        }
        if (!assertSiteConfigRole(key, user.roleName)) {
          res.status(403).json({ error: `Only Super Admin can publish ${key} settings.` });
          return;
        }

        const existing = await ensureSiteConfigRow(key as 'branding' | 'hero' | 'content');

        // Allow atomic save-and-publish if body is passed directly
        let nextJson = existing.draftJson;
        if (req.body && Object.keys(req.body).length > 0) {
          const sanitized =
            key === 'branding'
              ? sanitizeBrandingConfig(req.body)
              : key === 'hero'
                ? sanitizeHeroConfig(req.body)
                : sanitizeContentConfig(req.body);
          nextJson = JSON.stringify(sanitized);
        }

        await db.transaction(async (tx) => {
          await tx
            .update(siteConfigs)
            .set({
              previousPublishedJson: existing.publishedJson,
              draftJson: nextJson,
              publishedJson: nextJson,
              updatedByEmail: user.email,
              draftUpdatedAt: new Date(),
              publishedAt: new Date(),
            })
            .where(eq(siteConfigs.key, key));

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'PUBLISH_SITE_CONFIG',
            entityType: 'site_config',
            entityId: key,
            summary: `Published ${key} updates live to the public website.`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'site_config', key, action: 'published' });
        const configs = await getAdminSiteConfigs();
        res.json({ entry: configs[key as 'branding' | 'hero' | 'content'] });
      } catch (err: unknown) {
        console.error('Publish site config error:', err);
        res.status(400).json({ error: err instanceof Error ? err.message : 'Failed to publish.' });
      }
    }
  );

  app.post(
    '/api/admin/site-config/:key/cancel',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const key = String(req.params.key);
        if (!['branding', 'hero', 'content'].includes(key)) {
          res.status(400).json({ error: 'Invalid site configuration key.' });
          return;
        }
        if (!assertSiteConfigRole(key, user.roleName)) {
          res.status(403).json({ error: `Permission denied for ${key}.` });
          return;
        }

        const existing = await ensureSiteConfigRow(key as 'branding' | 'hero' | 'content');
        await db
          .update(siteConfigs)
          .set({
            draftJson: existing.publishedJson,
            updatedByEmail: user.email,
            draftUpdatedAt: new Date(),
          })
          .where(eq(siteConfigs.key, key));

        const configs = await getAdminSiteConfigs();
        res.json({ entry: configs[key as 'branding' | 'hero' | 'content'] });
      } catch (err) {
        console.error('Cancel draft error:', err);
        res.status(500).json({ error: 'Failed to revert draft changes.' });
      }
    }
  );

  app.post(
    '/api/admin/site-config/:key/restore',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const key = String(req.params.key);
        if (!['branding', 'hero', 'content'].includes(key)) {
          res.status(400).json({ error: 'Invalid site configuration key.' });
          return;
        }
        if (!assertSiteConfigRole(key, user.roleName)) {
          res.status(403).json({ error: `Only Super Admin can restore ${key} configuration.` });
          return;
        }

        const existing = await ensureSiteConfigRow(key as 'branding' | 'hero' | 'content');
        if (!existing.previousPublishedJson) {
          res.status(409).json({ error: 'No previous published version is stored for restoration yet.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx
            .update(siteConfigs)
            .set({
              publishedJson: existing.previousPublishedJson,
              draftJson: existing.previousPublishedJson,
              previousPublishedJson: existing.publishedJson,
              updatedByEmail: user.email,
              draftUpdatedAt: new Date(),
              publishedAt: new Date(),
            })
            .where(eq(siteConfigs.key, key));

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'RESTORE_SITE_CONFIG',
            entityType: 'site_config',
            entityId: key,
            summary: `Restored previous published ${key} configuration live to the public website.`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'site_config', key, action: 'restored' });
        const configs = await getAdminSiteConfigs();
        res.json({ entry: configs[key as 'branding' | 'hero' | 'content'] });
      } catch (err) {
        console.error('Restore site config error:', err);
        res.status(500).json({ error: 'Failed to restore previous published version.' });
      }
    }
  );

  // --- ADMIN FIXTURES ---
  app.get(
    '/api/admin/fixtures',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    async (req: AuthRequest, res) => {
      try {
        const seasonId = await resolveSeasonId(req.query.seasonId);
        if (!seasonId) {
          res.json({ fixtures: [] });
          return;
        }
        const rows = await db
          .select()
          .from(fixtures)
          .where(eq(fixtures.seasonId, seasonId))
          .orderBy(asc(fixtures.matchweek), asc(fixtures.matchDate), asc(fixtures.kickoffTime));

        const enriched = sortAdminFixtures(await enrichFixtures(rows));
        const liveRowsAllSeasons = await db
          .select()
          .from(fixtures)
          .where(eq(fixtures.status, 'live'))
          .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id));
        const enrichedAllLive = sortAdminFixtures(await enrichFixtures(liveRowsAllSeasons));

        const resultRows = await db.select().from(matchResults);
        const resultMap = new Map(resultRows.map((r) => [r.fixtureId, r]));
        const eventRowsRaw = await db.select().from(matchEvents).orderBy(asc(matchEvents.minute), asc(matchEvents.id));
        const allPlayerRows = await db
          .select({
            id: players.id,
            teamId: players.teamId,
            fullName: players.fullName,
            jerseyName: players.jerseyName,
          })
          .from(players);
        const jById = new Map<number, string>();
        const jByName = new Map<string, string>();
        for (const p of allPlayerRows) {
          if (p.jerseyName?.trim()) {
            jById.set(p.id, p.jerseyName.trim());
            jByName.set(`${p.teamId}:${p.fullName.trim().toLowerCase()}`, p.jerseyName.trim());
          }
        }
        const eventRows = eventRowsRaw.map((ev) => ({
          ...ev,
          playerJerseyName:
            (ev.playerId ? jById.get(ev.playerId) : undefined) ||
            jByName.get(`${ev.teamId}:${ev.playerName.trim().toLowerCase()}`) ||
            '',
          assistJerseyName:
            (ev.assistPlayerId ? jById.get(ev.assistPlayerId) : undefined) ||
            jByName.get(`${ev.teamId}:${ev.assistPlayerName.trim().toLowerCase()}`) ||
            '',
        }));

        const attachDetails = (fxList: typeof enriched) =>
          fxList.map((fx) => ({
            ...fx,
            resultDetail: resultMap.get(fx.id) ?? null,
            events: eventRows.filter((e) => e.fixtureId === fx.id),
          }));

        res.json({
          fixtures: attachDetails(enriched),
          allLiveFixtures: attachDetails(enrichedAllLive),
        });
      } catch (err) {
        console.error('Admin fixtures list error:', err);
        res.status(500).json({ error: 'Failed to load fixtures.' });
      }
    }
  );

  app.post(
    '/api/admin/fixtures',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const {
          seasonId,
          matchweek,
          stage,
          groupName,
          halfDurationMinutes,
          homeTeamId,
          awayTeamId,
          venueId,
          matchDate,
          kickoffTime,
          timezone,
          notes,
          ignoreConflictWarning,
        } = req.body ?? {};

        const sId = await resolveSeasonId(seasonId);
        const hId = Number(homeTeamId);
        const aId = Number(awayTeamId);
        const allowedStages = FIXTURE_STAGES.map((s) => s.value as string);
        const fxStage =
          typeof stage === 'string' && allowedStages.includes(stage.trim())
            ? stage.trim()
            : 'matchday';
        const mw = stageUsesMatchdayNumber(fxStage) ? Math.max(1, Number(matchweek) || 1) : 0;
        const cleanGroupName = fxStage === 'group_stage' && typeof groupName === 'string' ? groupName.trim().slice(0, 60) : '';

        if (!sId || !hId || !aId || !matchDate || !kickoffTime) {
          res.status(400).json({ error: 'Season, home team, away team, date, and kickoff time are required.' });
          return;
        }
        const [seasonRow] = await db.select().from(seasons).where(eq(seasons.id, sId)).limit(1);
        const parsedHalfDur =
          halfDurationMinutes !== undefined && halfDurationMinutes !== '' && halfDurationMinutes !== null
            ? Math.max(5, Math.min(60, Math.round(Number(halfDurationMinutes) || 45)))
            : Math.max(5, Math.min(60, seasonRow?.defaultHalfMinutes || 45));
        if (hId === aId) {
          res.status(400).json({ error: 'A team cannot be scheduled against itself.' });
          return;
        }

        // Duplicate fixture check within same season & stage/matchweek
        const samePairSameRound = await db
          .select()
          .from(fixtures)
          .where(
            and(
              eq(fixtures.seasonId, sId),
              mw > 0 ? eq(fixtures.matchweek, mw) : eq(fixtures.stage, fxStage),
              ...(mw === 0 ? [eq(fixtures.matchDate, String(matchDate))] : []),
              or(
                and(eq(fixtures.homeTeamId, hId), eq(fixtures.awayTeamId, aId)),
                and(eq(fixtures.homeTeamId, aId), eq(fixtures.awayTeamId, hId))
              )
            )
          );

        if (samePairSameRound.length > 0 && !ignoreConflictWarning) {
          res.status(409).json({
            code: 'DUPLICATE_FIXTURE',
            error: `Duplicate warning: These teams already have a fixture in ${formatStageLabel(fxStage, mw)}.`,
          });
          return;
        }

        // Same-day / time scheduling conflict check
        const dayConflicts = await db
          .select()
          .from(fixtures)
          .where(
            and(
              eq(fixtures.seasonId, sId),
              eq(fixtures.matchDate, String(matchDate)),
              sql`${fixtures.status} <> 'cancelled'`
            )
          );

        const teamConflict = dayConflicts.find(
          (f) =>
            f.homeTeamId === hId ||
            f.awayTeamId === hId ||
            f.homeTeamId === aId ||
            f.awayTeamId === aId
        );
        if (teamConflict && !ignoreConflictWarning) {
          res.status(409).json({
            code: 'SCHEDULE_CONFLICT',
            error: `Scheduling conflict: One of the selected clubs already has a match scheduled on ${matchDate}. Confirm to override.`,
          });
          return;
        }

        const vId = Number(venueId) > 0 ? Number(venueId) : null;
        if (vId && !ignoreConflictWarning) {
          const venueConflict = dayConflicts.find(
            (f) => f.venueId === vId && f.kickoffTime === String(kickoffTime)
          );
          if (venueConflict) {
            res.status(409).json({
              code: 'VENUE_CONFLICT',
              error: `Venue conflict: Another match is already scheduled at this stadium at ${kickoffTime} on ${matchDate}.`,
            });
            return;
          }
        }

        const allTeams = await db.select().from(teams).where(inArray(teams.id, [hId, aId]));
        const homeTeam = allTeams.find((t) => t.id === hId);
        const awayTeam = allTeams.find((t) => t.id === aId);

        const { created, notif } = await db.transaction(async (tx) => {
          const [fx] = await tx
            .insert(fixtures)
            .values({
              seasonId: sId,
              matchweek: mw,
              stage: fxStage,
              groupName: cleanGroupName,
              halfDurationMinutes: parsedHalfDur,
              homeTeamId: hId,
              awayTeamId: aId,
              venueId: vId,
              matchDate: String(matchDate),
              kickoffTime: String(kickoffTime),
              timezone: typeof timezone === 'string' && timezone ? timezone : 'EAT',
              status: 'scheduled',
              notes: typeof notes === 'string' ? notes.trim() : '',
            })
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'CREATE_FIXTURE',
            entityType: 'fixture',
            entityId: String(fx.id),
            summary: `Scheduled ${homeTeam?.name ?? hId} vs ${awayTeam?.name ?? aId} (${formatStageLabel(fxStage, mw)}, ${matchDate} ${kickoffTime}).`,
          });

          const n = await dispatchNotification(tx, {
            type: 'new_fixture',
            title: `New Fixture: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
            message: `${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} scheduled for ${matchDate} at ${kickoffTime}.`,
            linkUrl: '/fixtures',
            seasonId: sId,
          });

          return { created: fx, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'fixtures', action: 'created', fixtureId: created.id });
        void sendWebPushBroadcast(notif);

        res.status(201).json({ fixture: created });
      } catch (err) {
        console.error('Create fixture error:', err);
        res.status(500).json({ error: 'Failed to create fixture.' });
      }
    }
  );

  app.patch(
    '/api/admin/fixtures/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const fixtureId = Number(req.params.id);
        const [existing] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Fixture not found.' });
          return;
        }

        const body = req.body ?? {};
        const nextHome = body.homeTeamId ? Number(body.homeTeamId) : existing.homeTeamId;
        const nextAway = body.awayTeamId ? Number(body.awayTeamId) : existing.awayTeamId;
        if (nextHome === nextAway) {
          res.status(400).json({ error: 'A team cannot play against itself.' });
          return;
        }

        const allowedStatuses = ['scheduled', 'live', 'full_time', 'postponed', 'cancelled'];
        const nextStatus =
          typeof body.status === 'string' && allowedStatuses.includes(body.status)
            ? body.status
            : existing.status;

        const allTeams = await db.select().from(teams).where(inArray(teams.id, [nextHome ?? 0, nextAway ?? 0]));
        const homeTeam = allTeams.find((t) => t.id === nextHome);
        const awayTeam = allTeams.find((t) => t.id === nextAway);

        const nextLivePeriod =
          typeof body.livePeriod === 'string' && body.livePeriod
            ? body.livePeriod.slice(0, 40)
            : nextStatus === 'live'
              ? existing.livePeriod || '1st Half'
              : nextStatus === 'full_time'
                ? 'Finished'
                : existing.livePeriod;

        const explicitMinute =
          body.liveMinute !== undefined && body.liveMinute !== null && body.liveMinute !== ''
            ? Math.max(0, Math.min(130, Number(body.liveMinute) || 0))
            : null;

        const allowedStages = FIXTURE_STAGES.map((s) => s.value as string);
        const nextStage =
          typeof body.stage === 'string' && allowedStages.includes(body.stage.trim())
            ? body.stage.trim()
            : existing.stage || 'matchday';

        const currentComputedMinute = computeLiveMinute(existing);
        const shouldRunClock =
          nextStatus === 'live' &&
          nextLivePeriod !== 'Half Time' &&
          nextLivePeriod !== 'Full Time' &&
          body.clockRunning !== false;

        let nextLiveMinuteVal: number | null;
        let nextBaseMinute: number | null;
        let nextClockStartedAt: Date | null;

        if (nextStatus !== 'live') {
          nextLiveMinuteVal = explicitMinute ?? existing.liveMinute;
          nextBaseMinute = nextLiveMinuteVal;
          nextClockStartedAt = null;
        } else if (explicitMinute !== null) {
          nextLiveMinuteVal = explicitMinute;
          nextBaseMinute = explicitMinute;
          nextClockStartedAt = shouldRunClock ? new Date() : null;
        } else if (shouldRunClock) {
          if (existing.status === 'live' && existing.liveClockStartedAt && body.clockRunning !== true) {
            nextLiveMinuteVal = currentComputedMinute ?? existing.liveMinute ?? 1;
            nextBaseMinute = existing.liveBaseMinute ?? existing.liveMinute ?? 1;
            nextClockStartedAt = existing.liveClockStartedAt;
          } else {
            nextLiveMinuteVal = currentComputedMinute ?? 1;
            nextBaseMinute = nextLiveMinuteVal;
            nextClockStartedAt = new Date();
          }
        } else {
          nextLiveMinuteVal = currentComputedMinute ?? existing.liveMinute ?? 1;
          nextBaseMinute = nextLiveMinuteVal;
          nextClockStartedAt = null;
        }

        const nextMatchweek = stageUsesMatchdayNumber(nextStage)
          ? Number(body.matchweek) > 0
            ? Number(body.matchweek)
            : Math.max(1, existing.matchweek || 1)
          : 0;

        const nextGroupName =
          nextStage !== 'group_stage'
            ? ''
            : typeof body.groupName === 'string'
              ? body.groupName.trim().slice(0, 60)
              : existing.groupName;

        const nextHalfDur =
          body.halfDurationMinutes !== undefined && body.halfDurationMinutes !== '' && body.halfDurationMinutes !== null
            ? Math.max(5, Math.min(60, Math.round(Number(body.halfDurationMinutes) || 45)))
            : existing.halfDurationMinutes ?? 45;

        const { updated, notif } = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(fixtures)
            .set({
              matchweek: nextMatchweek,
              stage: nextStage,
              groupName: nextGroupName,
              halfDurationMinutes: nextHalfDur,
              homeTeamId: nextHome,
              awayTeamId: nextAway,
              venueId:
                body.venueId !== undefined
                  ? Number(body.venueId) > 0
                    ? Number(body.venueId)
                    : null
                  : existing.venueId,
              matchDate: typeof body.matchDate === 'string' && body.matchDate ? body.matchDate : existing.matchDate,
              kickoffTime:
                typeof body.kickoffTime === 'string' && body.kickoffTime ? body.kickoffTime : existing.kickoffTime,
              status: nextStatus,
              liveMinute: nextLiveMinuteVal,
              liveBaseMinute: nextBaseMinute,
              liveClockStartedAt: nextClockStartedAt,
              livePeriod: nextLivePeriod,
              addedTimeFirstHalf:
                body.addedTimeFirstHalf !== undefined
                  ? Math.max(0, Math.min(30, Number(body.addedTimeFirstHalf) || 0))
                  : existing.addedTimeFirstHalf,
              addedTimeSecondHalf:
                body.addedTimeSecondHalf !== undefined
                  ? Math.max(0, Math.min(30, Number(body.addedTimeSecondHalf) || 0))
                  : existing.addedTimeSecondHalf,
              homeScore:
                body.homeScore !== undefined
                  ? body.homeScore === null
                    ? null
                    : Number(body.homeScore)
                  : nextStatus === 'live' && existing.homeScore === null
                    ? 0
                    : existing.homeScore,
              awayScore:
                body.awayScore !== undefined
                  ? body.awayScore === null
                    ? null
                    : Number(body.awayScore)
                  : nextStatus === 'live' && existing.awayScore === null
                    ? 0
                    : existing.awayScore,
              notes: typeof body.notes === 'string' ? body.notes : existing.notes,
              updatedAt: new Date(),
            })
            .where(eq(fixtures.id, fixtureId))
            .returning();

          if (existing.status === 'full_time' && nextStatus !== 'full_time') {
            await recalculateSeasonStandingsAndPlayers(tx, existing.seasonId);
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'UPDATE_FIXTURE',
            entityType: 'fixture',
            entityId: String(fixtureId),
            summary: `Updated ${homeTeam?.name ?? nextHome} vs ${awayTeam?.name ?? nextAway} (${row.status}, ${row.matchDate} ${row.kickoffTime}).`,
          });

          const changeLabel =
            nextStatus === 'postponed'
              ? 'Postponed'
              : nextStatus === 'cancelled'
                ? 'Cancelled'
                : nextStatus === 'live'
                  ? 'Live Kick-off'
                  : 'Updated';

          const n = await dispatchNotification(tx, {
            type: 'fixture_change',
            title: `Fixture ${changeLabel}: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
            message: `${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} — ${changeLabel} (${row.matchDate} ${row.kickoffTime}).`,
            linkUrl: `/match/${fixtureId}`,
            seasonId: existing.seasonId,
          });

          return { updated: row, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'fixtures', action: 'updated', fixtureId });
        void sendWebPushBroadcast(notif);

        res.json({ fixture: updated });
      } catch (err) {
        console.error('Update fixture error:', err);
        res.status(500).json({ error: 'Failed to update fixture.' });
      }
    }
  );

  app.delete(
    '/api/admin/fixtures/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const fixtureId = Number(req.params.id);
        const [existing] = await db.select().from(fixtures).where(eq(fixtures.id, fixtureId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Fixture not found.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx.delete(fixtures).where(eq(fixtures.id, fixtureId));
          if (existing.status === 'full_time') {
            await recalculateSeasonStandingsAndPlayers(tx, existing.seasonId);
          }
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_FIXTURE',
            entityType: 'fixture',
            entityId: String(fixtureId),
            summary: `Deleted fixture #${fixtureId} (MW ${existing.matchweek}, ${existing.matchDate}).`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'fixtures', action: 'deleted', fixtureId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete fixture error:', err);
        res.status(500).json({ error: 'Failed to delete fixture.' });
      }
    }
  );

  app.post(
    '/api/admin/fixtures/generate',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const { seasonId, startDate } = req.body ?? {};
        const sId = await resolveSeasonId(seasonId);
        if (!sId) {
          res.status(400).json({ error: 'Valid season required.' });
          return;
        }

        const [season] = await db.select().from(seasons).where(eq(seasons.id, sId)).limit(1);
        const regs = await db
          .select({
            teamId: teamRegistrations.teamId,
            groupName: teamRegistrations.groupName,
            homeVenueId: teams.homeVenueId,
          })
          .from(teamRegistrations)
          .innerJoin(teams, eq(teamRegistrations.teamId, teams.id))
          .where(and(eq(teamRegistrations.seasonId, sId), eq(teams.isActive, true)));

        if (regs.length < 2) {
          res.status(400).json({ error: 'At least 2 registered teams are required to generate fixtures.' });
          return;
        }

        const existingFixtures = await db.select().from(fixtures).where(eq(fixtures.seasonId, sId));
        const existingPairKeys = new Set(
          existingFixtures.map((f) => `${f.stage}:${f.groupName || ''}:${f.homeTeamId}-${f.awayTeamId}`)
        );
        const baseDate = new Date((typeof startDate === 'string' && startDate) || season.startDate || new Date().toISOString().slice(0, 10));
        const maxExistingMw = existingFixtures.reduce((m, f) => Math.max(m, f.matchweek), 0);
        const defaultHalf = Math.max(5, Math.min(60, season.defaultHalfMinutes || 45));
        const toInsert: Array<typeof fixtures.$inferInsert> = [];

        const buildRoundRobinForPool = (
          pool: Array<{ teamId: number; homeVenueId: number | null }>,
          stageVal: string,
          groupLabel: string
        ) => {
          if (pool.length < 2) return;
          const teamList: Array<{ teamId: number; homeVenueId: number | null } | null> = [...pool];
          if (teamList.length % 2 !== 0) teamList.push(null);
          const n = teamList.length;
          const numRounds = n - 1;
          const firstLegRounds: Array<Array<{ home: number; away: number; venueId: number | null }>> = [];
          const rotating = teamList.slice(1);
          const fixed = teamList[0];

          for (let r = 0; r < numRounds; r++) {
            const roundPairs: Array<{ home: number; away: number; venueId: number | null }> = [];
            const current = [fixed, ...rotating];
            for (let i = 0; i < n / 2; i++) {
              const t1 = current[i];
              const t2 = current[n - 1 - i];
              if (t1 && t2) {
                if (r % 2 === 0) {
                  roundPairs.push({ home: t1.teamId, away: t2.teamId, venueId: t1.homeVenueId });
                } else {
                  roundPairs.push({ home: t2.teamId, away: t1.teamId, venueId: t2.homeVenueId });
                }
              }
            }
            firstLegRounds.push(roundPairs);
            rotating.unshift(rotating.pop()!);
          }

          const allRounds = [...firstLegRounds];
          if (season.competitionFormat === 'round_robin_double') {
            for (const round of firstLegRounds) {
              allRounds.push(
                round.map((p) => {
                  const awayReg = pool.find((r) => r.teamId === p.away);
                  return { home: p.away, away: p.home, venueId: awayReg?.homeVenueId ?? null };
                })
              );
            }
          }

          allRounds.forEach((round, roundIdx) => {
            const mw = maxExistingMw + roundIdx + 1;
            round.forEach((pair, matchIdx) => {
              const key = `${stageVal}:${groupLabel}:${pair.home}-${pair.away}`;
              if (!existingPairKeys.has(key)) {
                existingPairKeys.add(key);
                const d = new Date(baseDate);
                d.setDate(d.getDate() + roundIdx * 7 + (matchIdx % 2));
                toInsert.push({
                  seasonId: sId,
                  matchweek: mw,
                  stage: stageVal,
                  groupName: groupLabel,
                  halfDurationMinutes: defaultHalf,
                  homeTeamId: pair.home,
                  awayTeamId: pair.away,
                  venueId: pair.venueId,
                  matchDate: d.toISOString().slice(0, 10),
                  kickoffTime: matchIdx % 2 === 0 ? '16:00' : '18:00',
                  timezone: 'EAT',
                  status: 'scheduled',
                });
              }
            });
          });
        };

        const seasonGroups = await db
          .select()
          .from(competitionGroups)
          .where(eq(competitionGroups.seasonId, sId))
          .orderBy(asc(competitionGroups.sortOrder));

        if (
          (season.competitionType === 'cup_groups_knockout' ||
            season.competitionFormat === 'group_knockout' ||
            req.body?.mode === 'groups') &&
          seasonGroups.length > 0
        ) {
          for (const grp of seasonGroups) {
            const grpRegs = regs.filter(
              (r) => (r.groupName || '').trim().toLowerCase() === grp.name.trim().toLowerCase()
            );
            buildRoundRobinForPool(grpRegs, 'group_stage', grp.name);
          }
        } else {
          const defaultStage = season.competitionType === 'friendly' ? 'friendly' : 'matchday';
          buildRoundRobinForPool(regs, defaultStage, '');
        }

        if (toInsert.length === 0) {
          res.status(409).json({ error: 'All round-robin pairings already exist for this competition/groups.' });
          return;
        }

        const { insertedCount, notif } = await db.transaction(async (tx) => {
          const inserted = await tx.insert(fixtures).values(toInsert).returning();
          const fixtureNoun = inserted.length === 1 ? 'fixture' : 'fixtures';
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'GENERATE_FIXTURES',
            entityType: 'season',
            entityId: String(sId),
            summary: `Published ${inserted.length} ${season.competitionFormat.replace(/_/g, ' ')} ${fixtureNoun} for ${season.name}.`,
          });
          const n = await dispatchNotification(tx, {
            type: 'new_fixture',
            title: `${season.name} Schedule Released`,
            message: `${inserted.length} new ${fixtureNoun} published for ${season.name}.`,
            linkUrl: '/fixtures',
            seasonId: sId,
          });
          return { insertedCount: inserted.length, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'fixtures', action: 'generated', seasonId: sId });
        void sendWebPushBroadcast(notif);

        res.status(201).json({ generatedCount: insertedCount });
      } catch (err) {
        console.error('Fixture generator error:', err);
        res.status(500).json({ error: 'Failed to generate fixtures.' });
      }
    }
  );

  // --- ADMIN RESULTS MANAGEMENT (TRANSACTIONAL) ---
  app.post(
    '/api/admin/results',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const {
          fixtureId,
          homeGoals,
          awayGoals,
          halfTimeHome,
          halfTimeAway,
          attendance,
          referee,
          matchReport,
          motmPlayerId,
          events,
          stats,
          lineups,
          commentary,
          liveMinute,
          livePeriod,
          addedTimeFirstHalf,
          addedTimeSecondHalf,
          extraTimeEnabled,
          addedTimeEtFirstHalf,
          addedTimeEtSecondHalf,
          penaltiesHomeScore,
          penaltiesAwayScore,
          action, // 'draft' | 'live' | 'confirm'
        } = req.body ?? {};

        const fId = Number(fixtureId);
        const hg = Number(homeGoals);
        const ag = Number(awayGoals);

        if (!Number.isInteger(fId) || fId <= 0) {
          res.status(400).json({ error: 'Valid fixture ID is required.' });
          return;
        }
        if (!Number.isInteger(hg) || hg < 0 || !Number.isInteger(ag) || ag < 0) {
          res.status(400).json({ error: 'Goals must be non-negative whole numbers.' });
          return;
        }

        const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        if (!fx) {
          res.status(404).json({ error: 'Fixture not found.' });
          return;
        }
        const [fxSeason] = await db
          .select({ name: seasons.name, competitionType: seasons.competitionType })
          .from(seasons)
          .where(eq(seasons.id, fx.seasonId))
          .limit(1);
        const matchCtx = getMatchCompetitionContext(fx, fxSeason);

        const fxHalfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
        const fxFullDur = fxHalfDur * 2;
        const isConfirm = action === 'confirm';
        const isLiveUpdate = action === 'live';
        const matchTeams = await db
          .select()
          .from(teams)
          .where(inArray(teams.id, [fx.homeTeamId ?? 0, fx.awayTeamId ?? 0]));
        const homeTeam = matchTeams.find((t) => t.id === (fx.homeTeamId ?? 0));
        const awayTeam = matchTeams.find((t) => t.id === (fx.awayTeamId ?? 0));

        const nextAdded1st =
          addedTimeFirstHalf !== undefined && addedTimeFirstHalf !== '' && addedTimeFirstHalf !== null
            ? Math.max(0, Math.min(30, Number(addedTimeFirstHalf) || 0))
            : fx.addedTimeFirstHalf ?? 0;
        const nextAdded2nd =
          addedTimeSecondHalf !== undefined && addedTimeSecondHalf !== '' && addedTimeSecondHalf !== null
            ? Math.max(0, Math.min(30, Number(addedTimeSecondHalf) || 0))
            : fx.addedTimeSecondHalf ?? 0;
        const nextExtraTimeEnabled =
          typeof extraTimeEnabled === 'boolean' ? extraTimeEnabled : Boolean(fx.extraTimeEnabled);
        const nextAddedEt1st =
          addedTimeEtFirstHalf !== undefined && addedTimeEtFirstHalf !== '' && addedTimeEtFirstHalf !== null
            ? Math.max(0, Math.min(15, Number(addedTimeEtFirstHalf) || 0))
            : fx.addedTimeEtFirstHalf ?? 0;
        const nextAddedEt2nd =
          addedTimeEtSecondHalf !== undefined && addedTimeEtSecondHalf !== '' && addedTimeEtSecondHalf !== null
            ? Math.max(0, Math.min(15, Number(addedTimeEtSecondHalf) || 0))
            : fx.addedTimeEtSecondHalf ?? 0;
        const nextPenHome =
          penaltiesHomeScore !== undefined
            ? penaltiesHomeScore === null || penaltiesHomeScore === ''
              ? null
              : Math.max(0, Math.min(50, Math.floor(Number(penaltiesHomeScore) || 0)))
            : fx.penaltiesHomeScore ?? null;
        const nextPenAway =
          penaltiesAwayScore !== undefined
            ? penaltiesAwayScore === null || penaltiesAwayScore === ''
              ? null
              : Math.max(0, Math.min(50, Math.floor(Number(penaltiesAwayScore) || 0)))
            : fx.penaltiesAwayScore ?? null;

        const validEventTypes = [...MATCH_EVENT_TYPES] as string[];
        const yellowTracker = new Set<string>();
        const redTracker = new Set<string>();

        const cleanEvents = Array.isArray(events)
          ? events
              .filter((e) => e && validEventTypes.includes(String(e.eventType)) && Number(e.teamId) > 0)
              .map((e) => {
                const teamId = Number(e.teamId);
                const playerId = Number(e.playerId) > 0 ? Number(e.playerId) : null;
                const playerName = typeof e.playerName === 'string' ? e.playerName.trim() : '';
                const minute = Math.min(150, Math.max(1, Number(e.minute) || 1));
                let eventType = String(e.eventType);
                let dismissalReason = typeof e.dismissalReason === 'string' ? e.dismissalReason.trim() : '';

                const pKey = playerId
                  ? `${teamId}:id:${playerId}`
                  : playerName
                    ? `${teamId}:nm:${playerName.toLowerCase()}`
                    : '';

                if (pKey) {
                  if (eventType === 'yellow_card') {
                    if (yellowTracker.has(pKey) && !redTracker.has(pKey)) {
                      eventType = 'second_yellow';
                      dismissalReason = 'second_yellow';
                      redTracker.add(pKey);
                    } else {
                      yellowTracker.add(pKey);
                    }
                  } else if (eventType === 'second_yellow') {
                    if (pKey && !yellowTracker.has(pKey)) {
                      throw new Error(
                        `${playerName || 'Selected player'} does not have a prior yellow card in this match to receive a Second Yellow Card.`
                      );
                    }
                    dismissalReason = 'second_yellow';
                    redTracker.add(pKey);
                  } else if (eventType === 'red_card') {
                    if (!dismissalReason) dismissalReason = 'violent_conduct';
                    redTracker.add(pKey);
                  }
                }

                const rawDisplayMinute =
                  typeof e.displayMinute === 'string' && e.displayMinute.trim()
                    ? e.displayMinute.trim().slice(0, 16)
                    : formatMatchMinuteDisplay(
                        minute,
                        minute <= fxHalfDur + nextAdded1st && minute > fxHalfDur
                          ? '1st Half'
                          : minute > fxFullDur
                            ? '2nd Half'
                            : '',
                        nextAdded1st,
                        nextAdded2nd,
                        fxHalfDur
                      );

                return {
                  fixtureId: fId,
                  teamId,
                  playerId,
                  playerName,
                  assistPlayerId: Number(e.assistPlayerId) > 0 ? Number(e.assistPlayerId) : null,
                  assistPlayerName: typeof e.assistPlayerName === 'string' ? e.assistPlayerName.trim() : '',
                  eventType,
                  minute,
                  displayMinute: rawDisplayMinute,
                  dismissalReason,
                  recordedByUserId: user.id,
                  recordedByEmail: user.email,
                  notes: typeof e.notes === 'string' ? e.notes.trim().slice(0, 120) : '',
                };
              })
          : [];

        // Validate that no player contributes events AFTER being sent off
        // and that un-subbed bench players only participate in bookings (or substitution-on)
        const [existingResForValidation] = await db
          .select({ lineupsJson: matchResults.lineupsJson })
          .from(matchResults)
          .where(eq(matchResults.fixtureId, fId))
          .limit(1);
        const matchSquadRows = await db
          .select()
          .from(players)
          .where(inArray(players.teamId, [fx.homeTeamId ?? 0, fx.awayTeamId ?? 0]));
        let effectiveLineups: Record<string, unknown> | null = null;
        if (lineups && typeof lineups === 'object') {
          effectiveLineups = lineups as Record<string, unknown>;
        } else if (existingResForValidation?.lineupsJson) {
          try {
            effectiveLineups = JSON.parse(existingResForValidation.lineupsJson) as Record<string, unknown>;
          } catch {
            effectiveLineups = null;
          }
        }

        const dismissedAtMinute = new Map<string, number>();
        const chronological = [...cleanEvents].sort((a, b) => a.minute - b.minute);
        const processedPrior: typeof chronological = [];
        for (const ev of chronological) {
          const pKey = ev.playerId
            ? `${ev.teamId}:id:${ev.playerId}`
            : ev.playerName
              ? `${ev.teamId}:nm:${ev.playerName.toLowerCase()}`
              : '';
          const aKey = ev.assistPlayerId
            ? `${ev.teamId}:id:${ev.assistPlayerId}`
            : ev.assistPlayerName
              ? `${ev.teamId}:nm:${ev.assistPlayerName.toLowerCase()}`
              : '';

          if (pKey && dismissedAtMinute.has(pKey) && ev.minute > (dismissedAtMinute.get(pKey) ?? 0)) {
            res.status(400).json({
              error: `${ev.playerName || 'Player'} was sent off at ${dismissedAtMinute.get(pKey)}' and cannot be assigned subsequent events (${ev.minute}').`,
            });
            return;
          }
          if (aKey && dismissedAtMinute.has(aKey) && ev.minute > (dismissedAtMinute.get(aKey) ?? 0)) {
            res.status(400).json({
              error: `${ev.assistPlayerName || 'Player'} was sent off at ${dismissedAtMinute.get(aKey)}' and cannot record subsequent assists or substitutions (${ev.minute}').`,
            });
            return;
          }

          if (effectiveLineups) {
            const teamSquad = matchSquadRows.filter((p) => p.teamId === ev.teamId);
            const evStates = getFixturePlayerStates({
              lineups: effectiveLineups as unknown as Parameters<typeof getFixturePlayerStates>[0]['lineups'],
              events: processedPrior,
              squadPlayers: teamSquad,
              teamId: ev.teamId,
              isHome: ev.teamId === fx.homeTeamId,
            });
            if (evStates.hasConfirmedLineup) {
              if (
                (ON_PITCH_RESTRICTED_EVENT_TYPES as string[]).includes(ev.eventType) &&
                (ev.playerId || ev.playerName) &&
                !evStates.isOnPitch(ev.playerId, ev.playerName)
              ) {
                res.status(400).json({
                  error: `${ev.playerName || 'Selected player'} is on the substitute bench and cannot record an on-pitch ${ev.eventType.replace(/_/g, ' ')} event (${ev.minute}').`,
                });
                return;
              }
              if (
                (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') &&
                (ev.assistPlayerId || ev.assistPlayerName) &&
                !evStates.isOnPitch(ev.assistPlayerId, ev.assistPlayerName)
              ) {
                res.status(400).json({
                  error: `${ev.assistPlayerName || 'Assisting player'} is on the substitute bench and cannot record an assist (${ev.minute}').`,
                });
                return;
              }
              if (ev.eventType === 'substitution') {
                if ((ev.playerId || ev.playerName) && evStates.isOnPitch(ev.playerId, ev.playerName)) {
                  res.status(400).json({
                    error: `${ev.playerName || 'Player'} is already on the pitch (${ev.minute}').`,
                  });
                  return;
                }
                if ((ev.assistPlayerId || ev.assistPlayerName) && !evStates.isOnPitch(ev.assistPlayerId, ev.assistPlayerName)) {
                  res.status(400).json({
                    error: `${ev.assistPlayerName || 'Player'} is not currently on the pitch to be substituted off (${ev.minute}').`,
                  });
                  return;
                }
              }
            }
          }

          if (pKey && (ev.eventType === 'red_card' || ev.eventType === 'second_yellow')) {
            dismissedAtMinute.set(pKey, ev.minute);
          }
          processedPrior.push(ev);
        }

        const derivedStats = deriveStatsFromEvents(
          cleanEvents,
          fx.homeTeamId ?? 0,
          fx.awayTeamId ?? 0,
          stats && typeof stats === 'object' ? stats : null
        );
        const statsJsonStr = JSON.stringify(derivedStats);
        const lineupsJsonStr = lineups && typeof lineups === 'object' ? JSON.stringify(lineups) : undefined;
        const commentaryJsonStr = Array.isArray(commentary)
          ? JSON.stringify(
              commentary
                .filter((c) => c && typeof c.text === 'string' && c.text.trim())
                .slice(0, 160)
                .map((c, idx) => ({
                  id: typeof c.id === 'string' && c.id ? c.id : `c-${idx + 1}`,
                  minute: Math.min(130, Math.max(0, Number(c.minute) || 1)),
                  displayMinute: typeof c.displayMinute === 'string' ? c.displayMinute : undefined,
                  teamId: Number(c.teamId) > 0 ? Number(c.teamId) : undefined,
                  playerId: Number(c.playerId) > 0 ? Number(c.playerId) : undefined,
                  eventType: typeof c.eventType === 'string' ? c.eventType : undefined,
                  type: typeof c.type === 'string' ? c.type : 'info',
                  text: String(c.text).trim().slice(0, 400),
                }))
            )
          : undefined;

        const txOutcome = await db.transaction(async (tx) => {
          const [existingRes] = await tx
            .select()
            .from(matchResults)
            .where(eq(matchResults.fixtureId, fId))
            .limit(1);

          // Table leader change news & push alerts fire ONLY when a league matchday game is finished.
          const shouldCheckLeader = matchCtx.affectsLeagueTable && isConfirm;
          const beforeStandingsState = shouldCheckLeader
            ? isConfirm && fx.status !== 'full_time'
              ? {
                  standings: await tx
                    .select({
                      position: seasonStandings.position,
                      teamId: seasonStandings.teamId,
                      played: seasonStandings.played,
                      won: seasonStandings.won,
                      drawn: seasonStandings.drawn,
                      lost: seasonStandings.lost,
                      goalsFor: seasonStandings.goalsFor,
                      goalsAgainst: seasonStandings.goalsAgainst,
                      goalDifference: seasonStandings.goalDifference,
                      points: seasonStandings.points,
                      cleanSheets: seasonStandings.cleanSheets,
                      winStreak: seasonStandings.winStreak,
                      bestWinStreak: seasonStandings.bestWinStreak,
                      form: seasonStandings.form,
                      teamName: teams.name,
                      shortName: teams.shortName,
                      badgeUrl: teams.badgeUrl,
                      primaryColor: teams.primaryColor,
                      secondaryColor: teams.secondaryColor,
                    })
                    .from(seasonStandings)
                    .innerJoin(teams, eq(seasonStandings.teamId, teams.id))
                    .where(eq(seasonStandings.seasonId, fx.seasonId))
                    .orderBy(asc(seasonStandings.position)),
                }
              : await getEffectiveSeasonStandingsWithLive(tx, fx.seasonId)
            : null;

          const wasAlreadyConfirmed = existingRes?.status === 'confirmed';
          const previousMotmId = existingRes?.motmPlayerId ?? null;
          const nextMotmId = Number(motmPlayerId) > 0 ? Number(motmPlayerId) : null;
          let wasLineupsPublished = false;
          try {
            const prevL = JSON.parse(existingRes?.lineupsJson || '{}') as { published?: boolean };
            wasLineupsPublished = Boolean(prevL?.published);
          } catch {
            wasLineupsPublished = false;
          }
          const isLineupsNowPublished = Boolean(
            lineups && typeof lineups === 'object' && (lineups as { published?: boolean }).published === true
          );

          await tx.delete(matchEvents).where(eq(matchEvents.fixtureId, fId));
          const insertedEventsList =
            cleanEvents.length > 0 ? await tx.insert(matchEvents).values(cleanEvents).returning() : [];

          // Keep assist commentary synced immediately after goal commentary if goal events were edited in Events tab
          let finalCommentaryJson = commentaryJsonStr;
          if (commentaryJsonStr !== undefined) {
            try {
              const commList = JSON.parse(commentaryJsonStr) as Array<Record<string, unknown>>;
              const clubPlayers = await tx
                .select()
                .from(players)
                .where(inArray(players.teamId, [fx.homeTeamId ?? 0, fx.awayTeamId ?? 0]));

              const incomingEventsRaw = Array.isArray(events) ? events : [];
              for (let i = 0; i < insertedEventsList.length; i++) {
                const insEv = insertedEventsList[i];
                if (insEv.eventType !== 'goal' && insEv.eventType !== 'penalty_goal') continue;
                const origEvId = Number((incomingEventsRaw[i] as { id?: number } | undefined)?.id) || insEv.id;
                const prevGoalIdx = commList.findIndex(
                  (c) =>
                    c.id === `ev-${origEvId}` ||
                    c.id === `ev-${insEv.id}` ||
                    (Number(c.minute) === insEv.minute &&
                      Number(c.teamId) === insEv.teamId &&
                      (c.type === 'goal' || c.type === 'penalty_goal'))
                );
                if (prevGoalIdx >= 0) {
                  const goalId = `ev-${insEv.id}`;
                  commList[prevGoalIdx].id = goalId;
                  const oldAssistId1 = `ev-${origEvId}-assist`;
                  const oldAssistId2 = `${goalId}-assist`;
                  for (let k = commList.length - 1; k >= 0; k--) {
                    if (commList[k].id === oldAssistId1 || commList[k].id === oldAssistId2) {
                      commList.splice(k, 1);
                    }
                  }
                  if (insEv.assistPlayerName) {
                    const matchedAssist = clubPlayers.find(
                      (p) =>
                        p.teamId === insEv.teamId &&
                        ((insEv.assistPlayerId && p.id === insEv.assistPlayerId) ||
                          p.fullName.trim().toLowerCase() === insEv.assistPlayerName.trim().toLowerCase() ||
                          (p.jerseyName || '').trim().toLowerCase() === insEv.assistPlayerName.trim().toLowerCase())
                    );
                    const assistDisplay = resolveShortJerseyName(insEv.assistPlayerName, matchedAssist?.jerseyName);
                    const generated = buildAutoCommentaryItems({
                      id: goalId,
                      eventType: insEv.eventType,
                      minute: insEv.minute,
                      displayMinute: insEv.displayMinute,
                      teamId: insEv.teamId,
                      teamName: (insEv.teamId === fx.homeTeamId ? homeTeam?.name : awayTeam?.name) ?? 'Team',
                      playerId: insEv.playerId,
                      playerName: insEv.playerName,
                      assistPlayerName: assistDisplay,
                      assistShirtNumber: matchedAssist?.shirtNumber ?? null,
                    });
                    if (generated[1]) {
                      const updatedGoalIdx = commList.findIndex((c) => c.id === goalId);
                      commList.splice(updatedGoalIdx, 0, generated[1] as unknown as Record<string, unknown>);
                    }
                  }
                }
              }
              finalCommentaryJson = JSON.stringify(
                sortCommentaryNewestFirst(
                  commList as Array<{
                    id?: string;
                    minute: number;
                    displayMinute?: string | null;
                    type?: string | null;
                    eventType?: string | null;
                    text?: string | null;
                  }>,
                  fxHalfDur
                )
              );
            } catch {
              finalCommentaryJson = commentaryJsonStr;
            }
          }

          await tx
            .insert(matchResults)
            .values({
              fixtureId: fId,
              homeGoals: hg,
              awayGoals: ag,
              halfTimeHome: halfTimeHome !== undefined && halfTimeHome !== '' && halfTimeHome !== null ? Number(halfTimeHome) : null,
              halfTimeAway: halfTimeAway !== undefined && halfTimeAway !== '' && halfTimeAway !== null ? Number(halfTimeAway) : null,
              attendance: attendance !== undefined && attendance !== '' && attendance !== null ? Number(attendance) : null,
              referee: typeof referee === 'string' ? referee.trim() : '',
              matchReport: typeof matchReport === 'string' ? matchReport.trim() : '',
              statsJson: statsJsonStr,
              lineupsJson: lineupsJsonStr ?? '{}',
              commentaryJson: finalCommentaryJson ?? '[]',
              motmPlayerId: nextMotmId,
              status: isConfirm ? 'confirmed' : 'draft',
              confirmedByUserId: isConfirm ? user.id : null,
              confirmedAt: isConfirm ? new Date() : null,
            })
            .onConflictDoUpdate({
              target: matchResults.fixtureId,
              set: {
                homeGoals: hg,
                awayGoals: ag,
                halfTimeHome: halfTimeHome !== undefined && halfTimeHome !== '' && halfTimeHome !== null ? Number(halfTimeHome) : null,
                halfTimeAway: halfTimeAway !== undefined && halfTimeAway !== '' && halfTimeAway !== null ? Number(halfTimeAway) : null,
                attendance: attendance !== undefined && attendance !== '' && attendance !== null ? Number(attendance) : null,
                referee: typeof referee === 'string' ? referee.trim() : '',
                matchReport: typeof matchReport === 'string' ? matchReport.trim() : '',
                statsJson: statsJsonStr,
                ...(lineupsJsonStr !== undefined ? { lineupsJson: lineupsJsonStr } : {}),
                ...(finalCommentaryJson !== undefined ? { commentaryJson: finalCommentaryJson } : {}),
                motmPlayerId: nextMotmId,
                status: isConfirm ? 'confirmed' : 'draft',
                confirmedByUserId: isConfirm ? user.id : existingRes?.confirmedByUserId ?? null,
                confirmedAt: isConfirm ? new Date() : existingRes?.confirmedAt ?? null,
                updatedAt: new Date(),
              },
            });

          const extraNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>> = [];
          let newsPublished = false;
          let notif = null;
          if (isLiveUpdate) {
            const prevHome = fx.homeScore ?? 0;
            const prevAway = fx.awayScore ?? 0;
            const nextPeriod =
              typeof livePeriod === 'string' && livePeriod
                ? livePeriod.slice(0, 40)
                : fx.livePeriod || '1st Half';
            const computedCurrent = computeLiveMinute(fx) ?? 1;
            const parsedInputMin =
              liveMinute !== undefined && liveMinute !== '' && liveMinute !== null
                ? Math.max(0, Math.min(130, Number(liveMinute) || 1))
                : null;
            const clockShouldRun =
              nextPeriod !== 'Half Time' &&
              nextPeriod !== 'Full Time' &&
              req.body?.clockRunning !== false;

            const isKeepingExistingRunningClock =
              fx.status === 'live' &&
              clockShouldRun &&
              Boolean(fx.liveClockStartedAt) &&
              req.body?.clockRunning !== true &&
              req.body?.clockOverride !== true &&
              (parsedInputMin === null || Math.abs(parsedInputMin - computedCurrent) <= 1);

            const targetLiveMin = isKeepingExistingRunningClock
              ? computedCurrent
              : parsedInputMin ?? computedCurrent;
            const targetBaseMin = isKeepingExistingRunningClock
              ? fx.liveBaseMinute ?? computedCurrent
              : targetLiveMin;
            const targetClockStartedAt = clockShouldRun
              ? isKeepingExistingRunningClock
                ? fx.liveClockStartedAt
                : new Date()
              : null;

            await tx
              .update(fixtures)
              .set({
                status: 'live',
                homeScore: hg,
                awayScore: ag,
                liveMinute: targetLiveMin,
                liveBaseMinute: targetBaseMin,
                liveClockStartedAt: targetClockStartedAt,
                livePeriod: nextPeriod,
                addedTimeFirstHalf: nextAdded1st,
                addedTimeSecondHalf: nextAdded2nd,
                extraTimeEnabled: nextExtraTimeEnabled,
                addedTimeEtFirstHalf: nextAddedEt1st,
                addedTimeEtSecondHalf: nextAddedEt2nd,
                penaltiesHomeScore: nextPenHome,
                penaltiesAwayScore: nextPenAway,
                updatedAt: new Date(),
              })
              .where(eq(fixtures.id, fId));

            await tx.insert(adminActivityLogs).values({
              userId: user.id,
              actorEmail: user.email,
              actorRole: user.roleName,
              action: 'UPDATE_LIVE_MATCH',
              entityType: 'fixture',
              entityId: String(fId),
              summary: `Updated live match ${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'} (${targetLiveMin}').`,
            });

            if (hg > prevHome || ag > prevAway) {
              const scoringTeam = hg > prevHome ? homeTeam : awayTeam;
              const goalNotif = await dispatchNotification(tx, {
                type: 'live_goal',
                title: `${matchCtx.goalPrefix} ${scoringTeam?.shortName ?? 'GOAL'} (${targetLiveMin}') · ${homeTeam?.shortName ?? 'HOME'} ${hg}-${ag} ${awayTeam?.shortName ?? 'AWAY'}`,
                message: `${scoringTeam?.name ?? 'Team'} score! Score is now ${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'} (${matchCtx.stageLabel}).`,
                linkUrl: `/match/${fId}`,
                seasonId: fx.seasonId,
                isImportant: true,
              });
              extraNotifs.push(goalNotif);
            }
          } else if (isConfirm) {
            await tx
              .update(fixtures)
              .set({
                status: 'full_time',
                homeScore: hg,
                awayScore: ag,
                liveMinute: fx.liveMinute ?? fxFullDur,
                liveBaseMinute: fx.liveBaseMinute ?? fxFullDur,
                liveClockStartedAt: null,
                livePeriod: 'Finished',
                addedTimeFirstHalf: nextAdded1st,
                addedTimeSecondHalf: nextAdded2nd,
                extraTimeEnabled: nextExtraTimeEnabled,
                addedTimeEtFirstHalf: nextAddedEt1st,
                addedTimeEtSecondHalf: nextAddedEt2nd,
                penaltiesHomeScore: nextPenHome,
                penaltiesAwayScore: nextPenAway,
                updatedAt: new Date(),
              })
              .where(eq(fixtures.id, fId));

            await recalculateSeasonStandingsAndPlayers(tx, fx.seasonId);

            const penSuffix = formatPenaltySuffix(nextPenHome, nextPenAway);
            await tx.insert(adminActivityLogs).values({
              userId: user.id,
              actorEmail: user.email,
              actorRole: user.roleName,
              action: wasAlreadyConfirmed ? 'CORRECT_RESULT' : 'CONFIRM_RESULT',
              entityType: 'fixture',
              entityId: String(fId),
              summary: `${wasAlreadyConfirmed ? 'Corrected' : 'Confirmed & published'} ${matchCtx.isFriendly ? 'friendly ' : ''}result: ${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'}${penSuffix}. ${matchCtx.resultSuffix}`,
            });

            notif = await dispatchNotification(tx, {
              type: 'published_result',
              title: `${matchCtx.finalResultTitlePrefix} ${wasAlreadyConfirmed ? 'Updated' : 'Final'}: ${homeTeam?.shortName ?? 'HOME'} ${hg} - ${ag} ${awayTeam?.shortName ?? 'AWAY'}${penSuffix}`,
              message: `${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'}${penSuffix} (${matchCtx.stageLabel}). ${matchCtx.resultSuffix}`,
              linkUrl: `/match/${fId}`,
              seasonId: fx.seasonId,
              isImportant: true,
            });
          } else {
            await tx
              .update(fixtures)
              .set({
                addedTimeFirstHalf: nextAdded1st,
                addedTimeSecondHalf: nextAdded2nd,
                extraTimeEnabled: nextExtraTimeEnabled,
                addedTimeEtFirstHalf: nextAddedEt1st,
                addedTimeEtSecondHalf: nextAddedEt2nd,
                penaltiesHomeScore: nextPenHome,
                penaltiesAwayScore: nextPenAway,
                updatedAt: new Date(),
              })
              .where(eq(fixtures.id, fId));

            await tx.insert(adminActivityLogs).values({
              userId: user.id,
              actorEmail: user.email,
              actorRole: user.roleName,
              action: 'SAVE_RESULT_DRAFT',
              entityType: 'fixture',
              entityId: String(fId),
              summary: `Saved draft result (${hg}-${ag}) for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'}.`,
            });

            if (isLineupsNowPublished && !wasLineupsPublished) {
              notif = await dispatchNotification(tx, {
                type: 'lineups',
                title: `Lineups Out: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
                message: `Official starting lineups published for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} (${matchCtx.stageLabel}).`,
                linkUrl: `/match/${fId}`,
                seasonId: fx.seasonId,
                isImportant: true,
              });
            }
          }

          if (!notif && isLiveUpdate && isLineupsNowPublished && !wasLineupsPublished) {
            notif = await dispatchNotification(tx, {
              type: 'lineups',
              title: `Lineups Out: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
              message: `Official starting lineups published for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} (${matchCtx.stageLabel}).`,
              linkUrl: `/match/${fId}`,
              seasonId: fx.seasonId,
              isImportant: true,
            });
          }

          if (nextMotmId && nextMotmId !== previousMotmId) {
            const motmRes = await publishMotmNewsIfNeeded(tx, {
              fx,
              motmPlayerId: nextMotmId,
              previousMotmId,
              hg,
              ag,
              homeTeamName: homeTeam?.name ?? 'Home',
              awayTeamName: awayTeam?.name ?? 'Away',
              userId: user.id,
            });
            if (motmRes) {
              newsPublished = true;
              extraNotifs.push(motmRes.notif);
            }
          }

          if (beforeStandingsState && isConfirm) {
            const afterStandingsState = await getEffectiveSeasonStandingsWithLive(tx, fx.seasonId);
            const leaderRes = await checkAndNotifyTableLeaderChange(tx, {
              seasonId: fx.seasonId,
              fx,
              beforeStandings: beforeStandingsState.standings,
              afterStandings: afterStandingsState.standings,
              homeTeamName: homeTeam?.name ?? 'Home',
              awayTeamName: awayTeam?.name ?? 'Away',
              hg,
              ag,
              userId: user.id,
              isLiveMatch: false,
            });
            if (leaderRes) {
              newsPublished = true;
              extraNotifs.push(leaderRes.notif);
            }
          }

          let seasonCompleted = false;
          if (isConfirm) {
            const prog = await evaluateCompetitionProgression(tx, fx.seasonId, user.id);
            if (prog.newsCreated) newsPublished = true;
            if (prog.seasonCompleted) seasonCompleted = true;
            for (const qn of prog.qualNotifs) extraNotifs.push(qn);
            for (const bn of prog.bracketNotifs) extraNotifs.push(bn);
          }

          return { notif, extraNotifs, newsPublished, seasonCompleted };
        });

        broadcastSyncEvent('sync', {
          scope: isConfirm ? 'results_standings' : isLiveUpdate ? 'live_match' : 'results_draft',
          fixtureId: fId,
          seasonId: fx.seasonId,
        });
        if (txOutcome.newsPublished) {
          broadcastSyncEvent('sync', { scope: 'news', action: 'created', seasonId: fx.seasonId });
        }
        if (txOutcome.seasonCompleted) {
          broadcastSyncEvent('sync', { scope: 'seasons', action: 'champion_declared', seasonId: fx.seasonId });
        }

        if (txOutcome.notif) {
          void sendWebPushBroadcast(txOutcome.notif);
        }
        for (const extraN of txOutcome.extraNotifs) {
          if (extraN) void sendWebPushBroadcast(extraN);
        }

        const [updatedFxRow] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        const [enrichedFx] = updatedFxRow ? await enrichFixtures([updatedFxRow]) : [null];
        const [updatedResRow] = await db.select().from(matchResults).where(eq(matchResults.fixtureId, fId)).limit(1);
        const updatedEvents = await db
          .select()
          .from(matchEvents)
          .where(eq(matchEvents.fixtureId, fId))
          .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

        res.json({
          saved: true,
          confirmed: isConfirm,
          live: isLiveUpdate,
          stats: derivedStats,
          fixture: enrichedFx
            ? { ...enrichedFx, resultDetail: updatedResRow ?? null, events: updatedEvents }
            : null,
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('yellow card')) {
          res.status(400).json({ error: msg });
          return;
        }
        console.error('Save result error:', err);
        res.status(500).json({ error: 'Failed to save match result.' });
      }
    }
  );

  // --- PUBLISH LINEUPS INDEPENDENTLY (DOES NOT START MATCH) + AUTO-NOTIFY PUBLIC ---
  app.post(
    '/api/admin/matches/:id/publish-lineups',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const fId = Number(req.params.id);
        if (!Number.isInteger(fId) || fId <= 0) {
          res.status(400).json({ error: 'Valid fixture ID is required.' });
          return;
        }

        const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        if (!fx) {
          res.status(404).json({ error: 'Fixture not found.' });
          return;
        }

        const rawLineups = req.body?.lineups;
        if (!rawLineups || typeof rawLineups !== 'object') {
          res.status(400).json({ error: 'Lineups payload is required.' });
          return;
        }

        const lineupsPayload = {
          ...rawLineups,
          published: true,
          publishedAt: new Date().toISOString(),
        };
        const lineupsJsonStr = JSON.stringify(lineupsPayload);

        const matchTeams = await db
          .select()
          .from(teams)
          .where(inArray(teams.id, [fx.homeTeamId ?? 0, fx.awayTeamId ?? 0]));
        const homeTeam = matchTeams.find((t) => t.id === (fx.homeTeamId ?? 0));
        const awayTeam = matchTeams.find((t) => t.id === (fx.awayTeamId ?? 0));

        const notif = await db.transaction(async (tx) => {
          await tx
            .insert(matchResults)
            .values({
              fixtureId: fId,
              homeGoals: fx.homeScore ?? 0,
              awayGoals: fx.awayScore ?? 0,
              statsJson: '{}',
              lineupsJson: lineupsJsonStr,
              commentaryJson: '[]',
              status: fx.status === 'full_time' ? 'confirmed' : 'draft',
            })
            .onConflictDoUpdate({
              target: matchResults.fixtureId,
              set: {
                lineupsJson: lineupsJsonStr,
                updatedAt: new Date(),
              },
            });

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'PUBLISH_LINEUPS',
            entityType: 'fixture',
            entityId: String(fId),
            summary: `Published lineups for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} (${formatStageLabel(fx.stage, fx.matchweek)}).`,
          });

          return dispatchNotification(tx, {
            type: 'lineups',
            title: `Lineups Out: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
            message: `Official starting lineups & substitutes released for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} (${formatStageLabel(fx.stage, fx.matchweek)}).`,
            linkUrl: `/match/${fId}`,
            seasonId: fx.seasonId,
            isImportant: true,
          });
        });

        broadcastSyncEvent('sync', {
          scope: 'lineups',
          fixtureId: fId,
          seasonId: fx.seasonId,
        });
        if (notif) {
          void sendWebPushBroadcast(notif);
        }

        const [updatedFxRow] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        const [enrichedFx] = updatedFxRow ? await enrichFixtures([updatedFxRow]) : [null];
        const [updatedResRow] = await db.select().from(matchResults).where(eq(matchResults.fixtureId, fId)).limit(1);
        const updatedEvents = await db
          .select()
          .from(matchEvents)
          .where(eq(matchEvents.fixtureId, fId))
          .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

        res.json({
          ok: true,
          published: true,
          publishedAt: lineupsPayload.publishedAt,
          fixture: enrichedFx
            ? { ...enrichedFx, resultDetail: updatedResRow ?? null, events: updatedEvents }
            : null,
        });
      } catch (err) {
        console.error('Publish lineups error:', err);
        res.status(500).json({ error: 'Failed to publish lineups.' });
      }
    }
  );

  // --- ADMIN QUICK LIVE MATCH CLOCK, ADDED TIME & LIVE EVENT UPDATES ---
  app.post(
    '/api/admin/matches/:id/live-action',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const fId = Number(req.params.id);
        if (!Number.isInteger(fId) || fId <= 0) {
          res.status(400).json({ error: 'Valid fixture ID is required.' });
          return;
        }

        const [fx] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        if (!fx) {
          res.status(404).json({ error: 'Fixture not found.' });
          return;
        }
        const [fxSeason] = await db
          .select({ name: seasons.name, competitionType: seasons.competitionType })
          .from(seasons)
          .where(eq(seasons.id, fx.seasonId))
          .limit(1);
        const matchCtx = getMatchCompetitionContext(fx, fxSeason);

        const homeTId = fx.homeTeamId ?? 0;
        const awayTId = fx.awayTeamId ?? 0;

        const body = req.body ?? {};
        const actionType = String(body.actionType || '').trim();
        const allowedActions = [
          'kickoff',
          'halftime',
          'second_half',
          'extra_time_start',
          'extra_time_ht',
          'extra_time_second_half',
          'start_penalties',
          'set_penalties',
          'end_match',
          'pause',
          'resume',
          'set_added_time',
          'quick_event',
          'remove_event',
          'edit_event',
        ];
        if (!allowedActions.includes(actionType)) {
          res.status(400).json({ error: 'Unsupported live match action.' });
          return;
        }

        // Strict sequential phase guards (prevent jumping steps out of order)
        if (actionType === 'kickoff' && (fx.status === 'live' || fx.status === 'full_time')) {
          res.status(400).json({ error: 'Match has already kicked off or finished.' });
          return;
        }
        if (actionType === 'halftime' && (fx.status !== 'live' || fx.livePeriod !== '1st Half')) {
          res.status(400).json({ error: 'Cannot end 1st Half unless 1st Half is currently in play.' });
          return;
        }
        if (actionType === 'second_half' && (fx.status !== 'live' || fx.livePeriod !== 'Half Time')) {
          res.status(400).json({ error: 'Cannot start 2nd Half until 1st Half has ended at Half Time.' });
          return;
        }
        if (
          actionType === 'extra_time_start' &&
          (fx.status !== 'live' || (fx.livePeriod !== '2nd Half' && fx.livePeriod !== 'Added Time'))
        ) {
          res.status(400).json({ error: 'Extra time can only start at the end of the 2nd Half.' });
          return;
        }
        if (actionType === 'extra_time_ht' && (fx.status !== 'live' || fx.livePeriod !== 'ET 1st Half')) {
          res.status(400).json({ error: 'Cannot pause for ET Half Time unless ET 1st Half is in play.' });
          return;
        }
        if (actionType === 'extra_time_second_half' && (fx.status !== 'live' || fx.livePeriod !== 'ET Half Time')) {
          res.status(400).json({ error: 'Cannot start ET 2nd Half until ET Half Time.' });
          return;
        }
        if (
          actionType === 'start_penalties' &&
          (fx.status !== 'live' ||
            (fx.livePeriod !== 'ET 2nd Half' && fx.livePeriod !== '2nd Half' && fx.livePeriod !== 'Added Time'))
        ) {
          res.status(400).json({ error: 'Penalties can only start after regulation or extra time.' });
          return;
        }
        if (
          actionType === 'end_match' &&
          (fx.status !== 'live' ||
            !['2nd Half', 'Added Time', 'ET 1st Half', 'ET Half Time', 'ET 2nd Half', 'Penalties'].includes(
              fx.livePeriod || ''
            ))
        ) {
          res.status(400).json({ error: 'Cannot end match before 2nd Half has kicked off.' });
          return;
        }
        if (actionType === 'pause' && (fx.status !== 'live' || !fx.liveClockStartedAt)) {
          res.status(400).json({ error: 'Match clock is not currently running.' });
          return;
        }
        if (
          actionType === 'resume' &&
          (fx.status !== 'live' ||
            Boolean(fx.liveClockStartedAt) ||
            fx.livePeriod === 'Half Time' ||
            fx.livePeriod === 'ET Half Time' ||
            fx.livePeriod === 'Penalties')
        ) {
          res.status(400).json({ error: 'Clock cannot be resumed in the current match phase.' });
          return;
        }

        const halfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
        const fullDur = halfDur * 2;

        const matchTeams = await db
          .select()
          .from(teams)
          .where(inArray(teams.id, [homeTId, awayTId]));
        const homeTeam = matchTeams.find((t) => t.id === homeTId);
        const awayTeam = matchTeams.find((t) => t.id === awayTId);

        const currentMinute = computeLiveMinute(fx) ?? 1;
        const currHome = fx.homeScore ?? 0;
        const currAway = fx.awayScore ?? 0;

        const nextAdded1st =
          body.addedTimeFirstHalf !== undefined && body.addedTimeFirstHalf !== ''
            ? Math.max(0, Math.min(30, Number(body.addedTimeFirstHalf) || 0))
            : fx.addedTimeFirstHalf ?? 0;
        const nextAdded2nd =
          body.addedTimeSecondHalf !== undefined && body.addedTimeSecondHalf !== ''
            ? Math.max(0, Math.min(30, Number(body.addedTimeSecondHalf) || 0))
            : fx.addedTimeSecondHalf ?? 0;

        const squadRows = await db
          .select()
          .from(players)
          .where(inArray(players.teamId, [homeTId, awayTId]));

        let validationError: string | null = null;

        const outcome = await db.transaction(async (tx) => {
          const [existingRes] = await tx
            .select()
            .from(matchResults)
            .where(eq(matchResults.fixtureId, fId))
            .limit(1);

          let existingComm: Array<Record<string, unknown>> = [];
          try {
            const parsed = JSON.parse(existingRes?.commentaryJson || '[]');
            if (Array.isArray(parsed)) existingComm = parsed;
          } catch {
            existingComm = [];
          }

          let existingStats: Record<string, number> = {};
          try {
            const parsedStats = JSON.parse(existingRes?.statsJson || '{}');
            if (parsedStats && typeof parsedStats === 'object') existingStats = parsedStats;
          } catch {
            existingStats = {};
          }

          let parsedLineups: Record<string, unknown> | null = null;
          try {
            if (existingRes?.lineupsJson) parsedLineups = JSON.parse(existingRes.lineupsJson);
          } catch {
            parsedLineups = null;
          }

          let nextHomeGoals = currHome;
          let nextAwayGoals = currAway;
          let nextMinute = currentMinute;
          let nextBaseMinute = fx.liveBaseMinute ?? fx.liveMinute ?? currentMinute;
          let nextPeriod = fx.livePeriod || '1st Half';
          let nextClockStartedAt: Date | null = fx.liveClockStartedAt;
          let halfTimeHome = existingRes?.halfTimeHome ?? null;
          let halfTimeAway = existingRes?.halfTimeAway ?? null;
          let summary = '';
          let escalatedSecondYellow = false;
          let liveGoalNotifData: { title: string; message: string } | null = null;
          let appliedAdded1st = actionType === 'set_added_time' ? (fx.addedTimeFirstHalf ?? 0) : nextAdded1st;
          let appliedAdded2nd = actionType === 'set_added_time' ? (fx.addedTimeSecondHalf ?? 0) : nextAdded2nd;
          let nextExtraTimeEnabled = Boolean(fx.extraTimeEnabled);
          let nextPenHome: number | null = fx.penaltiesHomeScore ?? null;
          let nextPenAway: number | null = fx.penaltiesAwayScore ?? null;

          // Table leader change news & push alerts fire ONLY when a league matchday game is finished.
          const mayImpactTable = matchCtx.affectsLeagueTable && actionType === 'end_match';
          const beforeStandingsState = mayImpactTable
            ? actionType === 'end_match' && fx.status !== 'full_time'
              ? {
                  standings: await tx
                    .select({
                      position: seasonStandings.position,
                      teamId: seasonStandings.teamId,
                      played: seasonStandings.played,
                      won: seasonStandings.won,
                      drawn: seasonStandings.drawn,
                      lost: seasonStandings.lost,
                      goalsFor: seasonStandings.goalsFor,
                      goalsAgainst: seasonStandings.goalsAgainst,
                      goalDifference: seasonStandings.goalDifference,
                      points: seasonStandings.points,
                      cleanSheets: seasonStandings.cleanSheets,
                      winStreak: seasonStandings.winStreak,
                      bestWinStreak: seasonStandings.bestWinStreak,
                      form: seasonStandings.form,
                      teamName: teams.name,
                      shortName: teams.shortName,
                      badgeUrl: teams.badgeUrl,
                      primaryColor: teams.primaryColor,
                      secondaryColor: teams.secondaryColor,
                    })
                    .from(seasonStandings)
                    .innerJoin(teams, eq(seasonStandings.teamId, teams.id))
                    .where(eq(seasonStandings.seasonId, fx.seasonId))
                    .orderBy(asc(seasonStandings.position)),
                }
              : await getEffectiveSeasonStandingsWithLive(tx, fx.seasonId)
            : null;

          if (actionType === 'kickoff') {
            nextHomeGoals = fx.homeScore ?? 0;
            nextAwayGoals = fx.awayScore ?? 0;
            nextMinute = 1;
            nextBaseMinute = 1;
            nextPeriod = '1st Half';
            nextClockStartedAt = new Date();
            existingComm = [
              {
                id: `ko-${Date.now()}`,
                minute: 1,
                displayMinute: "1'",
                type: 'kickoff',
                text: `Kick-off! ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} is underway.`,
              },
              ...existingComm,
            ];
            summary = `Started live match ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'}.`;
          } else if (actionType === 'halftime') {
            nextMinute = Math.max(halfDur, currentMinute);
            nextBaseMinute = nextMinute;
            nextPeriod = 'Half Time';
            nextClockStartedAt = null;
            halfTimeHome = currHome;
            halfTimeAway = currAway;
            existingComm = [
              {
                id: `ht-${Date.now()}`,
                minute: nextMinute,
                displayMinute: nextMinute > halfDur ? `${halfDur}+${nextMinute - halfDur}'` : `${halfDur}'`,
                type: 'halftime',
                text: `Half-time whistle: ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Half-time paused at ${currHome}-${currAway}.`;
          } else if (actionType === 'second_half') {
            nextMinute = halfDur + 1;
            nextBaseMinute = halfDur + 1;
            nextPeriod = '2nd Half';
            nextClockStartedAt = new Date();
            if (halfTimeHome === null) halfTimeHome = currHome;
            if (halfTimeAway === null) halfTimeAway = currAway;
            existingComm = [
              {
                id: `sh-${Date.now()}`,
                minute: halfDur + 1,
                displayMinute: `${halfDur + 1}'`,
                type: 'kickoff',
                text: `Second half underway! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Started 2nd half (${halfDur + 1}').`;
          } else if (actionType === 'extra_time_start') {
            const etStart = fullDur + 1;
            nextExtraTimeEnabled = true;
            nextMinute = etStart;
            nextBaseMinute = etStart;
            nextPeriod = 'ET 1st Half';
            nextClockStartedAt = new Date();
            existingComm = [
              {
                id: `et1-${Date.now()}`,
                minute: etStart,
                displayMinute: `${etStart}'`,
                type: 'kickoff',
                text: `Extra time underway! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Started Extra Time 1st Half (${etStart}').`;
          } else if (actionType === 'extra_time_ht') {
            const etHalfDur = Math.max(5, Math.round(halfDur / 3));
            const etEnd1 = fullDur + etHalfDur;
            nextExtraTimeEnabled = true;
            nextMinute = Math.max(etEnd1, currentMinute);
            nextBaseMinute = nextMinute;
            nextPeriod = 'ET Half Time';
            nextClockStartedAt = null;
            existingComm = [
              {
                id: `etht-${Date.now()}`,
                minute: nextMinute,
                displayMinute: `${etEnd1}'`,
                type: 'halftime',
                text: `Extra time half-time: ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Extra time half-time paused at ${currHome}-${currAway}.`;
          } else if (actionType === 'extra_time_second_half') {
            const etHalfDur = Math.max(5, Math.round(halfDur / 3));
            const etStart2 = fullDur + etHalfDur + 1;
            nextExtraTimeEnabled = true;
            nextMinute = etStart2;
            nextBaseMinute = etStart2;
            nextPeriod = 'ET 2nd Half';
            nextClockStartedAt = new Date();
            existingComm = [
              {
                id: `et2-${Date.now()}`,
                minute: etStart2,
                displayMinute: `${etStart2}'`,
                type: 'kickoff',
                text: `Extra time 2nd half underway! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Started Extra Time 2nd Half (${etStart2}').`;
          } else if (actionType === 'start_penalties') {
            nextExtraTimeEnabled = true;
            nextPeriod = 'Penalties';
            nextClockStartedAt = null;
            if (nextPenHome === null) nextPenHome = 0;
            if (nextPenAway === null) nextPenAway = 0;
            existingComm = [
              {
                id: `pens-start-${Date.now()}`,
                minute: Math.max(fullDur, currentMinute),
                displayMinute: 'PEN',
                type: 'info',
                text: `Still level at ${currHome}-${currAway}! We are heading to a penalty shootout.`,
              },
              ...existingComm,
            ];
            summary = `Entered penalty shootout at ${currHome}-${currAway}.`;
          } else if (actionType === 'set_penalties') {
            const pHome = Math.max(0, Math.min(50, Math.floor(Number(body.penaltiesHomeScore) || 0)));
            const pAway = Math.max(0, Math.min(50, Math.floor(Number(body.penaltiesAwayScore) || 0)));
            nextPenHome = pHome;
            nextPenAway = pAway;
            nextExtraTimeEnabled = true;
            if (fx.status === 'live') {
              nextPeriod = 'Penalties';
              nextClockStartedAt = null;
            }
            existingComm = [
              {
                id: `pens-upd-${Date.now()}`,
                minute: Math.max(fullDur, currentMinute),
                displayMinute: 'PEN',
                type: 'info',
                text: `Penalty shootout score: ${homeTeam?.shortName ?? 'HOME'} ${pHome} - ${pAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ].slice(0, 160);
            summary = `Updated penalties score: ${homeTeam?.shortName ?? 'HOME'} ${pHome} - ${pAway} ${awayTeam?.shortName ?? 'AWAY'}.`;
          } else if (actionType === 'end_match') {
            if (
              body.penaltiesHomeScore !== undefined &&
              body.penaltiesHomeScore !== null &&
              body.penaltiesHomeScore !== ''
            ) {
              nextPenHome = Math.max(0, Math.min(50, Math.floor(Number(body.penaltiesHomeScore) || 0)));
            }
            if (
              body.penaltiesAwayScore !== undefined &&
              body.penaltiesAwayScore !== null &&
              body.penaltiesAwayScore !== ''
            ) {
              nextPenAway = Math.max(0, Math.min(50, Math.floor(Number(body.penaltiesAwayScore) || 0)));
            }
            const etLabel = nextExtraTimeEnabled ? ' (AET)' : '';
            const penLabel =
              nextPenHome !== null && nextPenAway !== null
                ? ` · Pens: ${nextPenHome}-${nextPenAway}`
                : '';
            nextMinute = Math.max(fullDur, currentMinute);
            nextBaseMinute = nextMinute;
            nextPeriod = 'Finished';
            nextClockStartedAt = null;
            if (halfTimeHome === null) halfTimeHome = currHome;
            if (halfTimeAway === null) halfTimeAway = currAway;
            existingComm = [
              {
                id: `ft-${Date.now()}`,
                minute: nextMinute,
                displayMinute: nextExtraTimeEnabled ? 'AET' : nextMinute > fullDur ? `${fullDur}+${nextMinute - fullDur}'` : `${fullDur}'`,
                type: 'fulltime',
                text: `Full-time whistle${etLabel}! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}${penLabel}.`,
              },
              ...existingComm,
            ];
            summary = `Confirmed Full Time${etLabel}: ${homeTeam?.name ?? 'Home'} ${currHome} - ${currAway} ${awayTeam?.name ?? 'Away'}${penLabel}.`;
          } else if (actionType === 'pause') {
            nextMinute = currentMinute;
            nextBaseMinute = currentMinute;
            nextClockStartedAt = null;
            summary = `Paused live clock at ${nextMinute}'.`;
          } else if (actionType === 'resume') {
            nextMinute = currentMinute;
            nextBaseMinute = currentMinute;
            if (nextPeriod === 'Half Time') nextPeriod = nextMinute >= halfDur + 1 ? '2nd Half' : '1st Half';
            nextClockStartedAt = new Date();
            summary = `Resumed live clock from ${nextMinute}'.`;
          } else if (actionType === 'set_added_time') {
            nextMinute = currentMinute;
            nextBaseMinute =
              fx.status === 'live' && fx.liveClockStartedAt
                ? fx.liveBaseMinute ?? currentMinute
                : currentMinute;

            const activeHalf: 1 | 2 =
              body.targetHalf === 2
                ? 2
                : body.targetHalf === 1
                  ? 1
                  : nextPeriod === '2nd Half' ||
                      nextPeriod === 'Added Time' ||
                      (nextPeriod !== '1st Half' && nextPeriod !== 'Half Time' && currentMinute > halfDur)
                    ? 2
                    : 1;

            if (activeHalf === 1) {
              appliedAdded1st = nextAdded1st;
              if (fx.status === 'live') {
                existingComm = [
                  {
                    id: `add-${Date.now()}`,
                    minute: currentMinute,
                    displayMinute: formatMatchMinuteDisplay(currentMinute, nextPeriod, appliedAdded1st, appliedAdded2nd, halfDur),
                    type: 'info',
                    text: `Fourth official indicates +${appliedAdded1st} min(s) added in 1st half (${halfDur}+).`,
                  },
                  ...existingComm,
                ].slice(0, 160);
              }
              summary = `Updated 1st half stoppage time (+${appliedAdded1st}' after ${halfDur}').`;
            } else {
              appliedAdded2nd = nextAdded2nd;
              if (fx.status === 'live') {
                existingComm = [
                  {
                    id: `add-${Date.now()}`,
                    minute: currentMinute,
                    displayMinute: formatMatchMinuteDisplay(currentMinute, nextPeriod, appliedAdded1st, appliedAdded2nd, halfDur),
                    type: 'info',
                    text: `Fourth official indicates +${appliedAdded2nd} min(s) added in 2nd half (${fullDur}+).`,
                  },
                  ...existingComm,
                ].slice(0, 160);
              }
              summary = `Updated 2nd half stoppage time (+${appliedAdded2nd}' after ${fullDur}').`;
            }
          } else if (actionType === 'edit_event') {
            const eventId = Number(body.eventId);
            if (!Number.isInteger(eventId) || eventId <= 0) {
              validationError = 'Valid eventId is required to edit a match event.';
              return null;
            }
            const [targetEv] = await tx
              .select()
              .from(matchEvents)
              .where(and(eq(matchEvents.id, eventId), eq(matchEvents.fixtureId, fId)))
              .limit(1);
            if (!targetEv) {
              validationError = 'Match event not found.';
              return null;
            }

            const teamSquad = squadRows.filter((p) => p.teamId === targetEv.teamId);
            const eventsBeforeGoal = await tx
              .select()
              .from(matchEvents)
              .where(eq(matchEvents.fixtureId, fId));
            const priorAtMinute = eventsBeforeGoal.filter(
              (e) => e.id !== eventId && (e.minute < targetEv.minute || (e.minute === targetEv.minute && e.id < eventId))
            );
            const statesAtGoal = getFixturePlayerStates({
              lineups: parsedLineups as unknown as Parameters<typeof getFixturePlayerStates>[0]['lineups'],
              events: priorAtMinute,
              squadPlayers: teamSquad,
              teamId: targetEv.teamId,
              isHome: targetEv.teamId === fx.homeTeamId,
            });

            // 1. Optional scorer edit (allows assigning a previously unidentified goal scorer)
            const hasScorerPatch = body.playerName !== undefined || body.playerId !== undefined;
            let nextScorerId = targetEv.playerId;
            let nextScorerName = targetEv.playerName;
            let matchedSquadScorer = teamSquad.find(
              (p) =>
                (targetEv.playerId && p.id === targetEv.playerId) ||
                (targetEv.playerName &&
                  (p.fullName.trim().toLowerCase() === targetEv.playerName.trim().toLowerCase() ||
                    (p.jerseyName || '').trim().toLowerCase() === targetEv.playerName.trim().toLowerCase()))
            );

            if (hasScorerPatch) {
              const rawScorerName =
                typeof body.playerName === 'string' ? body.playerName.trim().slice(0, 120) : '';
              let candScorerId = Number(body.playerId) > 0 ? Number(body.playerId) : null;
              matchedSquadScorer =
                rawScorerName || candScorerId
                  ? teamSquad.find(
                      (p) =>
                        (candScorerId && p.id === candScorerId) ||
                        (rawScorerName &&
                          (p.fullName.trim().toLowerCase() === rawScorerName.toLowerCase() ||
                            (p.jerseyName || '').trim().toLowerCase() === rawScorerName.toLowerCase()))
                    )
                  : undefined;
              if (matchedSquadScorer) candScorerId = matchedSquadScorer.id;
              const resolvedScorerName = matchedSquadScorer?.fullName || rawScorerName;

              if (resolvedScorerName) {
                if (statesAtGoal.isSentOff(candScorerId, resolvedScorerName)) {
                  validationError = `${resolvedScorerName} had already been sent off before this event.`;
                  return null;
                }
                if (
                  (ON_PITCH_RESTRICTED_EVENT_TYPES as string[]).includes(targetEv.eventType) &&
                  statesAtGoal.hasConfirmedLineup &&
                  !statesAtGoal.isOnPitch(candScorerId, resolvedScorerName)
                ) {
                  validationError = `${resolvedScorerName} is on the substitute bench and cannot record this on-pitch event.`;
                  return null;
                }
                nextScorerId = candScorerId;
                nextScorerName = resolvedScorerName;
              } else {
                nextScorerId = null;
                nextScorerName = '';
              }
            }

            // 2. Assister edit (default keep existing if assistPlayerName wasn't sent, or update if sent)
            const hasAssistPatch =
              body.assistPlayerName !== undefined || body.assistPlayerId !== undefined;
            const rawAssistName = hasAssistPatch
              ? typeof body.assistPlayerName === 'string'
                ? body.assistPlayerName.trim().slice(0, 120)
                : ''
              : (targetEv.assistPlayerName || '').trim();
            let nextAssistId = hasAssistPatch
              ? Number(body.assistPlayerId) > 0
                ? Number(body.assistPlayerId)
                : null
              : targetEv.assistPlayerId;

            const matchedSquadAssist = rawAssistName || nextAssistId
              ? teamSquad.find(
                  (p) =>
                    (nextAssistId && p.id === nextAssistId) ||
                    (rawAssistName &&
                      (p.fullName.trim().toLowerCase() === rawAssistName.toLowerCase() ||
                        (p.jerseyName || '').trim().toLowerCase() === rawAssistName.toLowerCase()))
                )
              : undefined;
            if (matchedSquadAssist) nextAssistId = matchedSquadAssist.id;

            const finalAssistDisplay = rawAssistName
              ? resolveShortJerseyName(matchedSquadAssist?.fullName || rawAssistName, matchedSquadAssist?.jerseyName)
              : matchedSquadAssist
                ? resolveShortJerseyName(matchedSquadAssist.fullName, matchedSquadAssist.jerseyName)
                : '';

            if (finalAssistDisplay) {
              if (
                (nextAssistId && nextScorerId && nextAssistId === nextScorerId) ||
                (nextScorerName &&
                  finalAssistDisplay.toLowerCase() ===
                    resolveShortJerseyName(nextScorerName, matchedSquadScorer?.jerseyName).toLowerCase())
              ) {
                validationError = 'A player cannot assist their own goal.';
                return null;
              }
              if (hasAssistPatch) {
                if (statesAtGoal.isSentOff(nextAssistId, matchedSquadAssist?.fullName || finalAssistDisplay)) {
                  validationError = `${finalAssistDisplay} had already been sent off before this goal.`;
                  return null;
                }
                if (
                  statesAtGoal.hasConfirmedLineup &&
                  !statesAtGoal.isOnPitch(nextAssistId, matchedSquadAssist?.fullName || finalAssistDisplay)
                ) {
                  validationError = `${finalAssistDisplay} is on the substitute bench and cannot record an assist.`;
                  return null;
                }
              }
            }

            await tx
              .update(matchEvents)
              .set({
                playerId: nextScorerId,
                playerName: nextScorerName,
                assistPlayerId: finalAssistDisplay ? nextAssistId : null,
                assistPlayerName: finalAssistDisplay,
              })
              .where(and(eq(matchEvents.id, eventId), eq(matchEvents.fixtureId, fId)));

            const goalCommId = `ev-${eventId}`;
            const assistCommId = `${goalCommId}-assist`;
            existingComm = existingComm.filter((c) => c.id !== assistCommId);

            const teamObj = targetEv.teamId === fx.homeTeamId ? homeTeam : awayTeam;
            const oppObj = targetEv.teamId === fx.homeTeamId ? awayTeam : homeTeam;
            const scorerJerseyDisplay = nextScorerName
              ? resolveShortJerseyName(nextScorerName, matchedSquadScorer?.jerseyName)
              : '';
            const builtPair = buildAutoCommentaryItems({
              id: goalCommId,
              eventType: targetEv.eventType,
              minute: targetEv.minute,
              displayMinute: targetEv.displayMinute || undefined,
              teamId: targetEv.teamId,
              teamName: teamObj?.name ?? 'Team',
              opponentTeamName: oppObj?.name ?? 'Opponent',
              playerId: nextScorerId,
              playerName: scorerJerseyDisplay,
              shirtNumber: matchedSquadScorer?.shirtNumber ?? null,
              assistPlayerName: finalAssistDisplay,
              assistShirtNumber: matchedSquadAssist?.shirtNumber ?? null,
              subReason:
                targetEv.eventType === 'substitution'
                  ? targetEv.subReason === 'injury'
                    ? 'injury'
                    : 'tactical'
                  : undefined,
            });

            let goalIdx = existingComm.findIndex((c) => c.id === goalCommId);
            if (goalIdx < 0) {
              goalIdx = existingComm.findIndex(
                (c) =>
                  Number(c.minute) === targetEv.minute &&
                  Number(c.teamId) === targetEv.teamId &&
                  (c.type === 'goal' || c.type === 'penalty_goal' || c.type === 'own_goal')
              );
              if (goalIdx >= 0) {
                existingComm[goalIdx] = { ...existingComm[goalIdx], id: goalCommId };
              }
            }

            if (goalIdx >= 0) {
              if (builtPair[0]) {
                existingComm[goalIdx] = builtPair[0] as unknown as Record<string, unknown>;
              }
              if (builtPair[1]) {
                existingComm.splice(goalIdx, 0, builtPair[1] as unknown as Record<string, unknown>);
              }
            } else if (builtPair.length > 0) {
              existingComm = [
                ...([...builtPair].reverse() as unknown as Array<Record<string, unknown>>),
                ...existingComm,
              ].slice(0, 160);
            }

            nextMinute = fx.status === 'live' ? currentMinute : (fx.liveMinute ?? nextMinute);
            nextPeriod = fx.livePeriod || nextPeriod;
            const labelScorer = nextScorerName || 'Scorer Pending';
            summary = finalAssistDisplay
              ? `Updated event details: ${labelScorer} (Assist: ${finalAssistDisplay}) at ${targetEv.displayMinute || targetEv.minute + "'"}.`
              : `Updated event details: ${labelScorer} at ${targetEv.displayMinute || targetEv.minute + "'"}.`;
          } else if (actionType === 'remove_event') {
            const eventIdToRemove = Number(body.eventId);
            if (!Number.isInteger(eventIdToRemove) || eventIdToRemove <= 0) {
              validationError = 'Valid eventId is required to remove/disallow a live event.';
              return null;
            }
            const [targetEv] = await tx
              .select()
              .from(matchEvents)
              .where(and(eq(matchEvents.id, eventIdToRemove), eq(matchEvents.fixtureId, fId)))
              .limit(1);
            if (!targetEv) {
              validationError = 'Match event not found.';
              return null;
            }

            const disallowReason =
              typeof body.reason === 'string' && body.reason.trim()
                ? body.reason.trim().slice(0, 80)
                : 'Disallowed (Offside / Foul in build-up)';

            await tx
              .delete(matchEvents)
              .where(and(eq(matchEvents.id, eventIdToRemove), eq(matchEvents.fixtureId, fId)));

            const remainingEvents = await tx
              .select()
              .from(matchEvents)
              .where(eq(matchEvents.fixtureId, fId))
              .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

            // Recompute total score & half-time score automatically from remaining goal events
            let recHome = 0;
            let recAway = 0;
            let recHtHome = 0;
            let recHtAway = 0;

            for (const ev of remainingEvents) {
              const is1H = isFirstHalfEvent(ev, halfDur);
              if (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') {
                if (ev.teamId === fx.homeTeamId) {
                  recHome += 1;
                  if (is1H) recHtHome += 1;
                } else if (ev.teamId === fx.awayTeamId) {
                  recAway += 1;
                  if (is1H) recHtAway += 1;
                }
              } else if (ev.eventType === 'own_goal') {
                if (ev.teamId === fx.homeTeamId) {
                  recAway += 1;
                  if (is1H) recHtAway += 1;
                } else if (ev.teamId === fx.awayTeamId) {
                  recHome += 1;
                  if (is1H) recHtHome += 1;
                }
              }
            }

            nextHomeGoals = recHome;
            nextAwayGoals = recAway;
            if (
              halfTimeHome !== null ||
              fx.livePeriod === 'Half Time' ||
              fx.livePeriod === '2nd Half' ||
              fx.livePeriod === 'Added Time'
            ) {
              halfTimeHome = recHtHome;
              halfTimeAway = recHtAway;
            }

            // Cleanly remove old commentary entries tied to this event ID and record disallowance notice for goals
            existingComm = existingComm.filter(
              (c) => c.id !== `ev-${eventIdToRemove}` && c.id !== `ev-${eventIdToRemove}-assist`
            );
            const wasGoal =
              targetEv.eventType === 'goal' ||
              targetEv.eventType === 'penalty_goal' ||
              targetEv.eventType === 'own_goal';
            if (wasGoal) {
              const dispMin = formatMatchMinuteDisplay(currentMinute, nextPeriod, appliedAdded1st, appliedAdded2nd, halfDur);
              existingComm = [
                {
                  id: `disallowed-${eventIdToRemove}-${Date.now()}`,
                  minute: currentMinute,
                  displayMinute: dispMin,
                  teamId: targetEv.teamId,
                  type: 'info',
                  text: `GOAL DISALLOWED (${disallowReason}): ${targetEv.playerName || 'Effort'} chalked off. Score stands at ${homeTeam?.shortName ?? 'HOME'} ${recHome} - ${recAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
                },
                ...existingComm,
              ].slice(0, 160);
            }

            existingStats = deriveStatsFromEvents(
              remainingEvents,
              homeTId,
              awayTId,
              existingStats
            ) as unknown as Record<string, number>;

            summary = `Removed/disallowed ${targetEv.eventType} (${targetEv.playerName || targetEv.minute + "'"}) — ${disallowReason}. Score recounted to ${recHome}-${recAway}.`;
          } else if (actionType === 'quick_event') {
            const evMinute =
              body.minute !== undefined && body.minute !== '' && body.minute !== null
                ? Math.max(1, Math.min(fullDur + 40, Number(body.minute) || currentMinute))
                : Math.max(1, currentMinute);
            let evType = String(body.eventType || 'commentary');
            const evTeamId = Number(body.teamId) || (fx.homeTeamId ?? 0);
            let playerId = Number(body.playerId) > 0 ? Number(body.playerId) : null;
            let playerName = typeof body.playerName === 'string' ? body.playerName.trim().slice(0, 120) : '';
            const assistPlayerId = Number(body.assistPlayerId) > 0 ? Number(body.assistPlayerId) : null;
            const assistPlayerName =
              typeof body.assistPlayerName === 'string' ? body.assistPlayerName.trim().slice(0, 120) : '';
            let dismissalReason =
              typeof body.dismissalReason === 'string' ? body.dismissalReason.trim().slice(0, 60) : '';
            const subReason =
              evType === 'substitution'
                ? body.subReason === 'injury'
                  ? 'injury'
                  : 'tactical'
                : '';
            const commentText =
              typeof body.commentaryText === 'string' ? body.commentaryText.trim().slice(0, 400) : '';

            const displayMinStr =
              typeof body.displayMinute === 'string' && body.displayMinute.trim()
                ? body.displayMinute.trim().slice(0, 16)
                : formatMatchMinuteDisplay(evMinute, nextPeriod, nextAdded1st, nextAdded2nd, halfDur);

            const currentMatchEvents = await tx
              .select()
              .from(matchEvents)
              .where(eq(matchEvents.fixtureId, fId));

            const teamSquad = squadRows.filter((p) => p.teamId === evTeamId);
            const playerStates = getFixturePlayerStates({
              lineups: parsedLineups as unknown as Parameters<typeof getFixturePlayerStates>[0]['lineups'],
              events: currentMatchEvents,
              squadPlayers: teamSquad,
              teamId: evTeamId,
              isHome: evTeamId === homeTId,
            });

            // Auto-resolve active Goalkeeper when recording a GK Save without explicit selection
            if (evType === 'save' && !playerId && !playerName && playerStates.activeGk) {
              playerId = playerStates.activeGk.playerId;
              playerName = playerStates.activeGk.fullName;
            }

            if (evType !== 'commentary') {
              if ((playerId || playerName) && playerStates.isSentOff(playerId, playerName)) {
                validationError = `${playerName || 'Selected player'} has already been sent off and cannot contribute to further match events.`;
                return null;
              }
              if ((assistPlayerId || assistPlayerName) && playerStates.isSentOff(assistPlayerId, assistPlayerName)) {
                validationError = `${assistPlayerName || 'Selected player'} has already been sent off and cannot be used for assists or substitutions.`;
                return null;
              }

              if (playerStates.hasConfirmedLineup) {
                if (
                  (ON_PITCH_RESTRICTED_EVENT_TYPES as string[]).includes(evType) &&
                  (playerId || playerName) &&
                  !playerStates.isOnPitch(playerId, playerName)
                ) {
                  validationError = `${playerName || 'Selected player'} is on the substitute bench and cannot record an on-pitch ${evType.replace(/_/g, ' ')} event.`;
                  return null;
                }
                if (
                  (evType === 'goal' || evType === 'penalty_goal') &&
                  (assistPlayerId || assistPlayerName) &&
                  !playerStates.isOnPitch(assistPlayerId, assistPlayerName)
                ) {
                  validationError = `${assistPlayerName || 'Assisting player'} is on the substitute bench and cannot record an assist.`;
                  return null;
                }
                if (evType === 'substitution') {
                  if ((playerId || playerName) && playerStates.isOnPitch(playerId, playerName)) {
                    validationError = `${playerName || 'Player'} is already on the pitch.`;
                    return null;
                  }
                  if ((assistPlayerId || assistPlayerName) && !playerStates.isOnPitch(assistPlayerId, assistPlayerName)) {
                    validationError = `${assistPlayerName || 'Player'} is not currently on the pitch to be substituted off.`;
                    return null;
                  }
                }
              }
            }

            // Automatic 2nd yellow -> Red Card escalation
            if (evType === 'yellow_card' && (playerId || playerName)) {
              const priorYellow = currentMatchEvents.some((prev) => {
                if (prev.teamId !== evTeamId || prev.eventType !== 'yellow_card') return false;
                if (playerId && prev.playerId) return prev.playerId === playerId;
                return (
                  playerName &&
                  prev.playerName.trim().toLowerCase() === playerName.toLowerCase()
                );
              });
              const alreadyDismissed = currentMatchEvents.some((prev) => {
                if (prev.teamId !== evTeamId) return false;
                if (prev.eventType !== 'red_card' && prev.eventType !== 'second_yellow') return false;
                if (playerId && prev.playerId) return prev.playerId === playerId;
                return (
                  playerName &&
                  prev.playerName.trim().toLowerCase() === playerName.toLowerCase()
                );
              });
              if (priorYellow && !alreadyDismissed) {
                evType = 'second_yellow';
                dismissalReason = 'second_yellow';
                escalatedSecondYellow = true;
              }
            } else if (evType === 'second_yellow') {
              if (!playerStates.hasActiveYellow(playerId, playerName)) {
                validationError = `${playerName || 'Selected player'} has not received a yellow card yet. Only players already booked with a yellow card can receive a Second Yellow Card.`;
                return null;
              }
              dismissalReason = 'second_yellow';
            } else if (evType === 'red_card' && !dismissalReason) {
              dismissalReason = 'violent_conduct';
            }

            let createdEventId: number | null = null;
            if ((MATCH_EVENT_TYPES as readonly string[]).includes(evType)) {
              const [insertedEv] = await tx
                .insert(matchEvents)
                .values({
                  fixtureId: fId,
                  teamId: evTeamId,
                  playerId,
                  playerName,
                  assistPlayerId,
                  assistPlayerName,
                  eventType: evType,
                  minute: evMinute,
                  displayMinute: displayMinStr,
                  dismissalReason,
                  subReason,
                  recordedByUserId: user.id,
                  recordedByEmail: user.email,
                  notes: nextPeriod === '1st Half' ? '[1H]' : nextPeriod === '2nd Half' ? '[2H]' : nextPeriod === 'ET 1st Half' ? '[ET1]' : nextPeriod === 'ET 2nd Half' ? '[ET2]' : '',
                })
                .returning();

              createdEventId = insertedEv.id;
              currentMatchEvents.push(insertedEv);

              if (evType === 'goal' || evType === 'penalty_goal') {
                if (evTeamId === homeTId) nextHomeGoals += 1;
                else if (evTeamId === awayTId) nextAwayGoals += 1;
              } else if (evType === 'own_goal') {
                if (evTeamId === homeTId) nextAwayGoals += 1;
                else if (evTeamId === awayTId) nextHomeGoals += 1;
              }
            }

            const activeCounts = computeActivePlayersCount(currentMatchEvents, homeTId, awayTId);
            const teamObj = evTeamId === homeTId ? homeTeam : awayTeam;
            const oppObj = evTeamId === homeTId ? awayTeam : homeTeam;
            const activeAfter = evTeamId === homeTId ? activeCounts.home : activeCounts.away;

            const matchedSquadPlayer = teamSquad.find(
              (p) =>
                (playerId && p.id === playerId) ||
                (playerName && p.fullName.trim().toLowerCase() === playerName.toLowerCase())
            );
            const matchedSquadAssist = teamSquad.find(
              (p) =>
                (assistPlayerId && p.id === assistPlayerId) ||
                (assistPlayerName && p.fullName.trim().toLowerCase() === assistPlayerName.toLowerCase())
            );
            const allCombinedPlayers = [...playerStates.onPitch, ...playerStates.bench, ...playerStates.sentOff];
            const matchedStatePlayer = allCombinedPlayers.find(
              (p) =>
                (playerId && p.playerId === playerId) ||
                (playerName && p.fullName.trim().toLowerCase() === playerName.toLowerCase())
            );
            const matchedStateAssist = allCombinedPlayers.find(
              (p) =>
                (assistPlayerId && p.playerId === assistPlayerId) ||
                (assistPlayerName && p.fullName.trim().toLowerCase() === assistPlayerName.toLowerCase())
            );

            const playerJerseyDisplay = playerName
              ? resolveShortJerseyName(playerName, matchedSquadPlayer?.jerseyName || matchedStatePlayer?.jerseyName)
              : '';
            const assistJerseyDisplay = assistPlayerName
              ? resolveShortJerseyName(assistPlayerName, matchedSquadAssist?.jerseyName || matchedStateAssist?.jerseyName)
              : '';
            const playerShirtNum = matchedSquadPlayer?.shirtNumber ?? matchedStatePlayer?.shirtNumber ?? null;
            const assistShirtNum = matchedSquadAssist?.shirtNumber ?? matchedStateAssist?.shirtNumber ?? null;

            const commentaryBaseId = createdEventId ? `ev-${createdEventId}` : `live-${Date.now()}`;
            const generatedItems = buildAutoCommentaryItems({
              id: commentaryBaseId,
              eventType: evType,
              minute: evMinute,
              displayMinute: displayMinStr,
              teamId: evTeamId,
              teamName: teamObj?.name ?? 'Team',
              opponentTeamName: oppObj?.name ?? 'Opponent',
              playerId,
              playerName: playerJerseyDisplay,
              shirtNumber: playerShirtNum,
              assistPlayerName: assistJerseyDisplay,
              assistShirtNumber: assistShirtNum,
              dismissalReason,
              subReason: evType === 'substitution' ? (subReason === 'injury' ? 'injury' : 'tactical') : undefined,
              activePlayersAfter: activeAfter,
            });

            if (commentText) {
              existingComm = [
                ...(generatedItems.length > 1
                  ? (generatedItems.slice(1) as unknown as Array<Record<string, unknown>>)
                  : []),
                {
                  id: commentaryBaseId,
                  minute: evMinute,
                  displayMinute: displayMinStr,
                  teamId: evTeamId,
                  playerId,
                  eventType: evType,
                  type: generatedItems[0]?.type ?? 'info',
                  text: commentText,
                },
                ...existingComm,
              ].slice(0, 160);
            } else if (generatedItems.length > 0) {
              existingComm = [
                ...([...generatedItems].reverse() as unknown as Array<Record<string, unknown>>),
                ...existingComm,
              ].slice(0, 160);
            }

            if (evType === 'goal' || evType === 'penalty_goal' || evType === 'own_goal') {
              const beneficiaryTeam =
                evType === 'own_goal'
                  ? (evTeamId === homeTId ? awayTeam : homeTeam)
                  : teamObj;
              const goalLine = commentText || generatedItems[0]?.text || `Goal for ${beneficiaryTeam?.name ?? 'Club'}!`;
              liveGoalNotifData = {
                title: `${matchCtx.goalPrefix} ${beneficiaryTeam?.shortName ?? 'GOAL'} (${displayMinStr}) · ${homeTeam?.shortName ?? 'HOME'} ${nextHomeGoals}-${nextAwayGoals} ${awayTeam?.shortName ?? 'AWAY'}`,
                message: `${goalLine} (${homeTeam?.name ?? 'Home'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.name ?? 'Away'} · ${matchCtx.stageLabel})`,
              };
            }

            existingStats = deriveStatsFromEvents(
              currentMatchEvents,
              homeTId,
              awayTId,
              existingStats
            ) as unknown as Record<string, number>;

            if (fx.status !== 'live') {
              nextPeriod = evMinute > halfDur ? '2nd Half' : '1st Half';
              nextClockStartedAt = new Date();
              nextMinute = evMinute;
              nextBaseMinute = evMinute;
            } else {
              nextMinute = currentMinute;
              nextBaseMinute = fx.liveClockStartedAt
                ? fx.liveBaseMinute ?? currentMinute
                : currentMinute;
            }
            summary = `Live update (${displayMinStr}): ${commentText || generatedItems[0]?.text || evType}`;
          }

          const isEndMatch = actionType === 'end_match';
          const isEditOnFullTime = actionType === 'edit_event' && fx.status === 'full_time';
          const shouldBecomeLive =
            actionType !== 'set_added_time' &&
            actionType !== 'remove_event' &&
            actionType !== 'edit_event' &&
            actionType !== 'set_penalties' &&
            !isEndMatch;

          await tx
            .update(fixtures)
            .set({
              status: isEndMatch ? 'full_time' : shouldBecomeLive ? 'live' : fx.status,
              homeScore: nextHomeGoals,
              awayScore: nextAwayGoals,
              liveMinute: nextMinute,
              liveBaseMinute: nextBaseMinute,
              liveClockStartedAt: isEndMatch ? null : nextClockStartedAt,
              livePeriod: nextPeriod,
              addedTimeFirstHalf: appliedAdded1st,
              addedTimeSecondHalf: appliedAdded2nd,
              extraTimeEnabled: nextExtraTimeEnabled,
              penaltiesHomeScore: nextPenHome,
              penaltiesAwayScore: nextPenAway,
              updatedAt: new Date(),
            })
            .where(eq(fixtures.id, fId));

          const sortedCommentaryJson = JSON.stringify(
            sortCommentaryNewestFirst(
              existingComm as Array<{
                id?: string;
                minute: number;
                displayMinute?: string | null;
                type?: string | null;
                eventType?: string | null;
                text?: string | null;
              }>,
              halfDur
            )
          );

          await tx
            .insert(matchResults)
            .values({
              fixtureId: fId,
              homeGoals: nextHomeGoals,
              awayGoals: nextAwayGoals,
              halfTimeHome,
              halfTimeAway,
              statsJson: JSON.stringify(existingStats),
              commentaryJson: sortedCommentaryJson,
              status: isEndMatch || isEditOnFullTime ? 'confirmed' : 'draft',
              confirmedByUserId: isEndMatch ? user.id : null,
              confirmedAt: isEndMatch ? new Date() : null,
            })
            .onConflictDoUpdate({
              target: matchResults.fixtureId,
              set: {
                homeGoals: nextHomeGoals,
                awayGoals: nextAwayGoals,
                ...(halfTimeHome !== null ? { halfTimeHome } : {}),
                ...(halfTimeAway !== null ? { halfTimeAway } : {}),
                statsJson: JSON.stringify(existingStats),
                commentaryJson: sortedCommentaryJson,
                status: isEndMatch || isEditOnFullTime ? 'confirmed' : existingRes?.status === 'confirmed' ? 'confirmed' : 'draft',
                ...(isEndMatch ? { confirmedByUserId: user.id, confirmedAt: new Date() } : {}),
                updatedAt: new Date(),
              },
            });

          if (isEndMatch || isEditOnFullTime) {
            await recalculateSeasonStandingsAndPlayers(tx, fx.seasonId);
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: isEndMatch ? 'CONFIRM_RESULT' : 'LIVE_MATCH_ACTION',
            entityType: 'fixture',
            entityId: String(fId),
            summary,
          });

          const extraNotifs: Array<Awaited<ReturnType<typeof dispatchNotification>>> = [];
          const penSuffix = formatPenaltySuffix(nextPenHome, nextPenAway);
          const notif =
            actionType === 'kickoff'
              ? await dispatchNotification(tx, {
                  type: 'fixture_change',
                  title: `${matchCtx.kickoffPrefix}: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
                  message: `${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} (${matchCtx.stageLabel}) has kicked off! Follow live scores and updates.`,
                  linkUrl: `/match/${fId}`,
                  seasonId: fx.seasonId,
                })
              : isEndMatch
                ? await dispatchNotification(tx, {
                    type: 'published_result',
                    title: `${matchCtx.finalTitlePrefix}: ${homeTeam?.shortName ?? 'HOME'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.shortName ?? 'AWAY'}${penSuffix}`,
                    message: `${homeTeam?.name ?? 'Home'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.name ?? 'Away'}${penSuffix} (${matchCtx.stageLabel}). ${matchCtx.resultShortSuffix}`,
                    linkUrl: `/match/${fId}`,
                    seasonId: fx.seasonId,
                    isImportant: true,
                  })
                : liveGoalNotifData
                  ? await dispatchNotification(tx, {
                      type: 'live_goal',
                      title: liveGoalNotifData.title,
                      message: liveGoalNotifData.message,
                      linkUrl: `/match/${fId}`,
                      seasonId: fx.seasonId,
                      isImportant: true,
                    })
                  : null;

          let leaderNewsCreated = false;
          let seasonCompleted = false;
          if (beforeStandingsState && isEndMatch) {
            const afterStandingsState = await getEffectiveSeasonStandingsWithLive(tx, fx.seasonId);
            const leaderRes = await checkAndNotifyTableLeaderChange(tx, {
              seasonId: fx.seasonId,
              fx,
              beforeStandings: beforeStandingsState.standings,
              afterStandings: afterStandingsState.standings,
              homeTeamName: homeTeam?.name ?? 'Home',
              awayTeamName: awayTeam?.name ?? 'Away',
              hg: nextHomeGoals,
              ag: nextAwayGoals,
              userId: user.id,
              isLiveMatch: false,
            });
            if (leaderRes) {
              leaderNewsCreated = true;
              extraNotifs.push(leaderRes.notif);
            }
          }

          if (isEndMatch || isEditOnFullTime) {
            const prog = await evaluateCompetitionProgression(tx, fx.seasonId, user.id);
            if (prog.newsCreated) leaderNewsCreated = true;
            if (prog.seasonCompleted) seasonCompleted = true;
            for (const qn of prog.qualNotifs) extraNotifs.push(qn);
            for (const bn of prog.bracketNotifs) extraNotifs.push(bn);
          }

          return {
            notif,
            extraNotifs,
            leaderNewsCreated,
            seasonCompleted,
            isEditOnFullTime,
            nextMinute,
            nextPeriod,
            nextHomeGoals,
            nextAwayGoals,
            addedTimeFirstHalf: appliedAdded1st,
            addedTimeSecondHalf: appliedAdded2nd,
            extraTimeEnabled: nextExtraTimeEnabled,
            penaltiesHomeScore: nextPenHome,
            penaltiesAwayScore: nextPenAway,
            escalatedSecondYellow,
            isEndMatch,
          };
        });

        if (validationError || !outcome) {
          res.status(400).json({ error: validationError || 'Validation failed.' });
          return;
        }

        broadcastSyncEvent('sync', {
          scope: outcome.isEndMatch || outcome.isEditOnFullTime ? 'results_standings' : 'live_match',
          fixtureId: fId,
          seasonId: fx.seasonId,
        });
        if (outcome.leaderNewsCreated) {
          broadcastSyncEvent('sync', { scope: 'news', action: 'created', seasonId: fx.seasonId });
        }
        if (outcome.seasonCompleted) {
          broadcastSyncEvent('sync', { scope: 'seasons', action: 'champion_declared', seasonId: fx.seasonId });
        }
        if (outcome.notif) {
          void sendWebPushBroadcast(outcome.notif);
        }
        for (const extraN of outcome.extraNotifs) {
          if (extraN) void sendWebPushBroadcast(extraN);
        }

        const [updatedFxRow] = await db.select().from(fixtures).where(eq(fixtures.id, fId)).limit(1);
        const [enrichedFx] = updatedFxRow ? await enrichFixtures([updatedFxRow]) : [null];
        const [updatedResRow] = await db.select().from(matchResults).where(eq(matchResults.fixtureId, fId)).limit(1);
        const updatedEventsRaw = await db
          .select()
          .from(matchEvents)
          .where(eq(matchEvents.fixtureId, fId))
          .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

        const jById = new Map<number, string>();
        const jByName = new Map<string, string>();
        for (const p of squadRows) {
          if (p.jerseyName?.trim()) {
            jById.set(p.id, p.jerseyName.trim());
            jByName.set(`${p.teamId}:${p.fullName.trim().toLowerCase()}`, p.jerseyName.trim());
          }
        }
        const updatedEvents = updatedEventsRaw.map((ev) => ({
          ...ev,
          playerJerseyName:
            (ev.playerId ? jById.get(ev.playerId) : undefined) ||
            jByName.get(`${ev.teamId}:${ev.playerName.trim().toLowerCase()}`) ||
            '',
          assistJerseyName:
            (ev.assistPlayerId ? jById.get(ev.assistPlayerId) : undefined) ||
            jByName.get(`${ev.teamId}:${ev.assistPlayerName.trim().toLowerCase()}`) ||
            '',
        }));

        res.json({
          ok: true,
          ...outcome,
          fixture: enrichedFx
            ? { ...enrichedFx, resultDetail: updatedResRow ?? null, events: updatedEvents }
            : null,
        });
      } catch (err) {
        console.error('Live match action error:', err);
        res.status(500).json({ error: 'Failed to apply live match action.' });
      }
    }
  );

  // --- ADMIN SEASONS & VENUES ---
  app.get(
    '/api/admin/seasons',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'),
    async (_req, res) => {
      try {
        const allSeasons = await db
          .select()
          .from(seasons)
          .orderBy(desc(seasons.startDate), desc(seasons.id));
        const allRegs = await db.select().from(teamRegistrations);
        const allGroups = await db.select().from(competitionGroups).orderBy(asc(competitionGroups.sortOrder), asc(competitionGroups.id));

        res.json({
          seasons: allSeasons.map((s) => {
            const sRegs = allRegs.filter((r) => r.seasonId === s.id);
            const sGroups = allGroups.filter((g) => g.seasonId === s.id);
            const groupAssignments: Record<string, number[]> = {};
            for (const g of sGroups) {
              groupAssignments[g.name] = sRegs
                .filter((r) => (r.groupName || '').trim().toLowerCase() === g.name.trim().toLowerCase())
                .map((r) => r.teamId);
            }
            return {
              ...s,
              registeredTeamIds: sRegs.map((r) => r.teamId),
              groups: sGroups.map((g) => ({
                ...g,
                teamIds: groupAssignments[g.name] || [],
              })),
              groupAssignments,
            };
          }),
        });
      } catch (err) {
        console.error('Admin seasons error:', err);
        res.status(500).json({ error: 'Failed to load seasons.' });
      }
    }
  );

  app.post(
    '/api/admin/seasons',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const {
          name,
          startDate,
          endDate,
          status,
          competitionFormat,
          competitionType,
          defaultHalfMinutes,
          qualifiersPerGroup,
          knockoutRounds,
          pointsWin,
          pointsDraw,
          pointsLoss,
          tieBreakerOrder,
          description,
          teamIds,
          groups,
        } = req.body ?? {};

        if (!name || typeof name !== 'string' || !startDate || !endDate) {
          res.status(400).json({ error: 'Competition name, start date, and end date are required.' });
          return;
        }

        const slug = `${slugify(name)}-${Date.now().toString(36).slice(-4)}`;
        const allowedFormats = ['round_robin_single', 'round_robin_double', 'group_knockout', 'knockout_bracket', 'friendly_series'];
        const allowedTypes = ['league', 'cup_groups_knockout', 'knockout', 'friendly'];
        const cType = allowedTypes.includes(String(competitionType)) ? String(competitionType) : 'league';
        const format = allowedFormats.includes(String(competitionFormat))
          ? String(competitionFormat)
          : cType === 'cup_groups_knockout'
            ? 'group_knockout'
            : cType === 'knockout'
              ? 'knockout_bracket'
              : cType === 'friendly'
                ? 'friendly_series'
                : 'round_robin_double';
        const nextStatus = ['upcoming', 'active'].includes(String(status)) ? String(status) : 'upcoming';
        const halfMins = Math.max(5, Math.min(60, Math.round(Number(defaultHalfMinutes) || 45)));
        const qualCount = Math.max(1, Math.min(8, Math.round(Number(qualifiersPerGroup) || 2)));

        const { created, notif } = await db.transaction(async (tx) => {
          if (nextStatus === 'active') {
            await tx
              .update(seasons)
              .set({ status: 'closed', updatedAt: new Date() })
              .where(eq(seasons.status, 'active'));
          }

          const [season] = await tx
            .insert(seasons)
            .values({
              name: name.trim(),
              slug,
              startDate: String(startDate),
              endDate: String(endDate),
              status: nextStatus,
              competitionFormat: format,
              competitionType: cType,
              defaultHalfMinutes: halfMins,
              qualifiersPerGroup: qualCount,
              knockoutRounds: typeof knockoutRounds === 'string' ? knockoutRounds.trim().slice(0, 200) : '',
              pointsWin: Number.isInteger(Number(pointsWin)) ? Number(pointsWin) : 3,
              pointsDraw: Number.isInteger(Number(pointsDraw)) ? Number(pointsDraw) : 1,
              pointsLoss: Number.isInteger(Number(pointsLoss)) ? Number(pointsLoss) : 0,
              tieBreakerOrder:
                typeof tieBreakerOrder === 'string' && tieBreakerOrder.trim()
                  ? tieBreakerOrder.trim()
                  : 'goal_diff,goals_for,head_to_head,wins',
              description: typeof description === 'string' ? description.trim() : '',
              isDemo: false,
            })
            .returning();

          const teamGroupById = new Map<number, string>();
          if (Array.isArray(groups) && groups.length > 0) {
            for (let idx = 0; idx < groups.length; idx++) {
              const g = groups[idx];
              const gName = typeof g?.name === 'string' ? g.name.trim().slice(0, 60) : '';
              if (!gName) continue;
              const gQual = Math.max(1, Math.min(8, Number(g?.qualifiersCount) || qualCount));
              await tx.insert(competitionGroups).values({
                seasonId: season.id,
                name: gName,
                qualifiersCount: gQual,
                sortOrder: idx + 1,
              });
              if (Array.isArray(g?.teamIds)) {
                for (const tid of g.teamIds) {
                  const nTid = Number(tid);
                  if (Number.isInteger(nTid) && nTid > 0) teamGroupById.set(nTid, gName);
                }
              }
            }
          }

          const allTeamIdSet = new Set<number>();
          if (Array.isArray(teamIds)) {
            for (const tid of teamIds) {
              const nTid = Number(tid);
              if (Number.isInteger(nTid) && nTid > 0) allTeamIdSet.add(nTid);
            }
          }
          for (const tid of teamGroupById.keys()) allTeamIdSet.add(tid);

          if (allTeamIdSet.size > 0) {
            await tx.insert(teamRegistrations).values(
              Array.from(allTeamIdSet).map((tid) => ({
                seasonId: season.id,
                teamId: tid,
                groupName: teamGroupById.get(tid) || '',
                status: 'approved',
              }))
            );
            await recalculateSeasonStandingsAndPlayers(tx, season.id);
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'CREATE_SEASON',
            entityType: 'season',
            entityId: String(season.id),
            summary: `Created competition "${season.name}" (${cType} / ${format}, ${halfMins}m halves, status: ${season.status}).`,
          });

          const n = await dispatchNotification(tx, {
            type: 'new_season',
            title: `New Competition Announced: ${season.name}`,
            message: `${season.name} is now ${season.status}.`,
            linkUrl: '/seasons',
            seasonId: season.id,
            isImportant: true,
          });

          return { created: season, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'created', seasonId: created.id });
        void sendWebPushBroadcast(notif);

        res.status(201).json({ season: created });
      } catch (err) {
        console.error('Create season error:', err);
        res.status(500).json({ error: 'Failed to create competition/season.' });
      }
    }
  );

  app.patch(
    '/api/admin/seasons/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const seasonId = Number(req.params.id);
        const [existing] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Season not found.' });
          return;
        }

        const body = req.body ?? {};
        const nextStatus =
          typeof body.status === 'string' && ['upcoming', 'active', 'closed', 'archived'].includes(body.status)
            ? body.status
            : existing.status;

        const updated = await db.transaction(async (tx) => {
          if (nextStatus === 'active' && existing.status !== 'active') {
            await tx
              .update(seasons)
              .set({ status: 'closed', updatedAt: new Date() })
              .where(eq(seasons.status, 'active'));
          }

          const champId =
            body.championTeamId !== undefined
              ? Number(body.championTeamId) > 0
                ? Number(body.championTeamId)
                : null
              : existing.championTeamId;

          const [row] = await tx
            .update(seasons)
            .set({
              name: typeof body.name === 'string' && body.name.trim() ? body.name.trim() : existing.name,
              startDate: typeof body.startDate === 'string' && body.startDate ? body.startDate : existing.startDate,
              endDate: typeof body.endDate === 'string' && body.endDate ? body.endDate : existing.endDate,
              status: nextStatus,
              competitionFormat:
                typeof body.competitionFormat === 'string' ? body.competitionFormat : existing.competitionFormat,
              competitionType:
                typeof body.competitionType === 'string' && ['league', 'cup_groups_knockout', 'knockout', 'friendly'].includes(body.competitionType)
                  ? body.competitionType
                  : existing.competitionType,
              defaultHalfMinutes:
                body.defaultHalfMinutes !== undefined
                  ? Math.max(5, Math.min(60, Math.round(Number(body.defaultHalfMinutes) || 45)))
                  : existing.defaultHalfMinutes,
              qualifiersPerGroup:
                body.qualifiersPerGroup !== undefined
                  ? Math.max(1, Math.min(8, Math.round(Number(body.qualifiersPerGroup) || 2)))
                  : existing.qualifiersPerGroup,
              knockoutRounds:
                typeof body.knockoutRounds === 'string' ? body.knockoutRounds.trim().slice(0, 200) : existing.knockoutRounds,
              pointsWin: body.pointsWin !== undefined ? Number(body.pointsWin) : existing.pointsWin,
              pointsDraw: body.pointsDraw !== undefined ? Number(body.pointsDraw) : existing.pointsDraw,
              pointsLoss: body.pointsLoss !== undefined ? Number(body.pointsLoss) : existing.pointsLoss,
              tieBreakerOrder:
                typeof body.tieBreakerOrder === 'string' && body.tieBreakerOrder
                  ? body.tieBreakerOrder
                  : existing.tieBreakerOrder,
              championTeamId: champId,
              description: typeof body.description === 'string' ? body.description : existing.description,
              updatedAt: new Date(),
            })
            .where(eq(seasons.id, seasonId))
            .returning();

          if (Array.isArray(body.teamIds)) {
            const nextTeamIds = new Set(
              body.teamIds.map(Number).filter((id: number) => Number.isInteger(id) && id > 0)
            );
            const currentRegs = await tx
              .select()
              .from(teamRegistrations)
              .where(eq(teamRegistrations.seasonId, seasonId));
            for (const reg of currentRegs) {
              if (!nextTeamIds.has(reg.teamId)) {
                await tx.delete(teamRegistrations).where(eq(teamRegistrations.id, reg.id));
              }
            }
            for (const tid of nextTeamIds) {
              await tx
                .insert(teamRegistrations)
                .values({ seasonId, teamId: tid as number, status: 'approved' })
                .onConflictDoNothing();
            }
          }

          if (Array.isArray(body.groups)) {
            await tx.delete(competitionGroups).where(eq(competitionGroups.seasonId, seasonId));
            const teamGroupMap = new Map<number, string>();
            for (let idx = 0; idx < body.groups.length; idx++) {
              const g = body.groups[idx];
              const gName = typeof g?.name === 'string' ? g.name.trim().slice(0, 60) : '';
              if (!gName) continue;
              const gQual = Math.max(1, Math.min(8, Number(g?.qualifiersCount) || row.qualifiersPerGroup || 2));
              await tx.insert(competitionGroups).values({
                seasonId,
                name: gName,
                qualifiersCount: gQual,
                sortOrder: idx + 1,
              });
              if (Array.isArray(g?.teamIds)) {
                for (const tid of g.teamIds) {
                  const nTid = Number(tid);
                  if (Number.isInteger(nTid) && nTid > 0) teamGroupMap.set(nTid, gName);
                }
              }
            }
            const currRegs = await tx
              .select()
              .from(teamRegistrations)
              .where(eq(teamRegistrations.seasonId, seasonId));
            const regSet = new Set(currRegs.map((r) => r.teamId));
            for (const reg of currRegs) {
              await tx
                .update(teamRegistrations)
                .set({ groupName: teamGroupMap.get(reg.teamId) || '' })
                .where(eq(teamRegistrations.id, reg.id));
            }
            for (const [tid, gName] of teamGroupMap.entries()) {
              if (!regSet.has(tid)) {
                await tx
                  .insert(teamRegistrations)
                  .values({ seasonId, teamId: tid, groupName: gName, status: 'approved' })
                  .onConflictDoNothing();
              }
            }
          }

          if (champId && champId !== existing.championTeamId) {
            const [champTeam] = await tx.select().from(teams).where(eq(teams.id, champId)).limit(1);
            if (champTeam) {
              await tx
                .delete(awards)
                .where(and(eq(awards.seasonId, seasonId), eq(awards.category, 'champion')));
              await tx.insert(awards).values({
                seasonId,
                title: `${row.name} Champions`,
                category: 'champion',
                teamId: champTeam.id,
                recipientName: champTeam.name,
                notes: `Officially declared ${row.name} champion.`,
              });
            }
          }

          await recalculateSeasonStandingsAndPlayers(tx, seasonId);

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'UPDATE_SEASON',
            entityType: 'season',
            entityId: String(seasonId),
            summary: `Updated competition ${row.name} (${row.competitionType}, status: ${row.status}, points: ${row.pointsWin}/${row.pointsDraw}/${row.pointsLoss}).`,
          });

          return row;
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'updated', seasonId });
        if (updated.status === 'closed' || updated.status === 'archived') {
          await processExpiredLoanReturns(true);
        }
        res.json({ season: updated });
      } catch (err) {
        console.error('Update season error:', err);
        res.status(500).json({ error: 'Failed to update competition/season.' });
      }
    }
  );

  app.put(
    '/api/admin/seasons/:id/groups',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const seasonId = Number(req.params.id);
        const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
        if (!season) {
          res.status(404).json({ error: 'Competition/Season not found.' });
          return;
        }
        const rawGroups = Array.isArray(req.body?.groups) ? req.body.groups : [];

        await db.transaction(async (tx) => {
          await tx.delete(competitionGroups).where(eq(competitionGroups.seasonId, seasonId));
          const teamGroupMap = new Map<number, string>();
          for (let idx = 0; idx < rawGroups.length; idx++) {
            const g = rawGroups[idx];
            const gName = typeof g?.name === 'string' ? g.name.trim().slice(0, 60) : '';
            if (!gName) continue;
            const gQual = Math.max(1, Math.min(8, Number(g?.qualifiersCount) || season.qualifiersPerGroup || 2));
            await tx.insert(competitionGroups).values({
              seasonId,
              name: gName,
              qualifiersCount: gQual,
              sortOrder: idx + 1,
            });
            if (Array.isArray(g?.teamIds)) {
              for (const tid of g.teamIds) {
                const nTid = Number(tid);
                if (Number.isInteger(nTid) && nTid > 0) teamGroupMap.set(nTid, gName);
              }
            }
          }

          const currRegs = await tx
            .select()
            .from(teamRegistrations)
            .where(eq(teamRegistrations.seasonId, seasonId));
          const regSet = new Set(currRegs.map((r) => r.teamId));
          for (const reg of currRegs) {
            await tx
              .update(teamRegistrations)
              .set({ groupName: teamGroupMap.get(reg.teamId) || '' })
              .where(eq(teamRegistrations.id, reg.id));
          }
          for (const [tid, gName] of teamGroupMap.entries()) {
            if (!regSet.has(tid)) {
              await tx
                .insert(teamRegistrations)
                .values({ seasonId, teamId: tid, groupName: gName, status: 'approved' })
                .onConflictDoNothing();
            }
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'UPDATE_COMPETITION_GROUPS',
            entityType: 'season',
            entityId: String(seasonId),
            summary: `Updated ${rawGroups.length} group(s) and team assignments for ${season.name}.`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'groups_updated', seasonId });
        res.json({ ok: true });
      } catch (err) {
        console.error('Update competition groups error:', err);
        res.status(500).json({ error: 'Failed to save competition groups.' });
      }
    }
  );

  app.post(
    '/api/admin/venues',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const { name, location, capacity, surfaceType } = req.body ?? {};
        if (!name || typeof name !== 'string') {
          res.status(400).json({ error: 'Venue name is required.' });
          return;
        }
        const [venue] = await db
          .insert(venues)
          .values({
            name: name.trim(),
            location: typeof location === 'string' ? location.trim() : '',
            capacity: Number(capacity) > 0 ? Number(capacity) : 5000,
            surfaceType: typeof surfaceType === 'string' && surfaceType ? surfaceType : 'Natural Grass',
          })
          .returning();

        await db.insert(adminActivityLogs).values({
          userId: user.id,
          actorEmail: user.email,
          actorRole: user.roleName,
          action: 'CREATE_VENUE',
          entityType: 'venue',
          entityId: String(venue.id),
          summary: `Added stadium venue ${venue.name}.`,
        });

        res.status(201).json({ venue });
      } catch (err) {
        console.error('Create venue error:', err);
        res.status(500).json({ error: 'Failed to create venue.' });
      }
    }
  );

  app.delete(
    '/api/admin/seasons/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const seasonId = Number(req.params.id);
        const [existing] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Season not found.' });
          return;
        }
        const total = await db.select({ count: sql<number>`count(*)::int` }).from(seasons);
        if ((total[0]?.count ?? 0) <= 1) {
          res.status(400).json({ error: 'Cannot delete the only remaining tournament season.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx.delete(seasons).where(eq(seasons.id, seasonId));
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_SEASON',
            entityType: 'season',
            entityId: String(seasonId),
            summary: `Permanently deleted season "${existing.name}".`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'deleted', seasonId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete season error:', err);
        res.status(500).json({ error: 'Failed to delete season.' });
      }
    }
  );

  app.delete(
    '/api/admin/venues/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const venueId = Number(req.params.id);
        const [existing] = await db.select().from(venues).where(eq(venues.id, venueId)).limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Venue not found.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx.delete(venues).where(eq(venues.id, venueId));
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_VENUE',
            entityType: 'venue',
            entityId: String(venueId),
            summary: `Deleted stadium venue "${existing.name}".`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'venue_deleted', venueId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete venue error:', err);
        res.status(500).json({ error: 'Failed to delete venue.' });
      }
    }
  );

  // --- ADMIN NEWS MANAGEMENT ---
  app.get(
    '/api/admin/news',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (_req, res) => {
      try {
        await promoteScheduledNews();
        const items = await db
          .select()
          .from(newsAnnouncements)
          .orderBy(desc(newsAnnouncements.createdAt));
        res.json({ news: items });
      } catch (err) {
        console.error('Admin news list error:', err);
        res.status(500).json({ error: 'Failed to load news items.' });
      }
    }
  );

  app.post(
    '/api/admin/news',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const { title, category, summary, content, imageUrl, seasonId, status, scheduledFor, isImportant } =
          req.body ?? {};

        if (!title || typeof title !== 'string' || !content || typeof content !== 'string') {
          res.status(400).json({ error: 'Announcement title and content are required.' });
          return;
        }

        const cleanImg = sanitizeImageInput(imageUrl);
        const nextStatus = ['draft', 'scheduled', 'published', 'archived'].includes(String(status))
          ? String(status)
          : 'published';

        if (nextStatus === 'scheduled' && !scheduledFor) {
          res.status(400).json({ error: 'Scheduled publication requires a date and time.' });
          return;
        }

        const slug = `${slugify(title)}-${Date.now().toString(36).slice(-4)}`;

        const { created, notif } = await db.transaction(async (tx) => {
          const [item] = await tx
            .insert(newsAnnouncements)
            .values({
              title: title.trim(),
              slug,
              category: typeof category === 'string' && category ? category : 'tournament_news',
              summary: typeof summary === 'string' ? summary.trim() : '',
              content: content.trim(),
              imageUrl: cleanImg,
              seasonId: Number(seasonId) > 0 ? Number(seasonId) : null,
              status: nextStatus,
              isImportant: Boolean(isImportant),
              publishedAt: nextStatus === 'published' ? new Date() : null,
              scheduledFor: nextStatus === 'scheduled' ? new Date(scheduledFor) : null,
              authorId: user.id,
            })
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'CREATE_ANNOUNCEMENT',
            entityType: 'news',
            entityId: String(item.id),
            summary: `Created announcement "${item.title}" (${item.status}).`,
          });

          let n = null;
          if (nextStatus === 'published') {
            n = await dispatchNotification(tx, {
              type: 'announcement',
              title: item.title,
              message: item.summary || item.content.slice(0, 140),
              linkUrl: `/news?article=${item.id}`,
              seasonId: item.seasonId,
              isImportant: item.isImportant,
            });
          }
          return { created: item, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'news', action: 'created', id: created.id });
        if (notif) void sendWebPushBroadcast(notif);

        res.status(201).json({ article: created });
      } catch (err: unknown) {
        console.error('Create news error:', err);
        const message = err instanceof Error ? err.message : 'Failed to save announcement.';
        res.status(400).json({ error: message });
      }
    }
  );

  app.patch(
    '/api/admin/news/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const id = Number(req.params.id);
        const [existing] = await db
          .select()
          .from(newsAnnouncements)
          .where(eq(newsAnnouncements.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Announcement not found.' });
          return;
        }

        const body = req.body ?? {};
        const cleanImg =
          body.imageUrl !== undefined
            ? body.imageUrl === existing.imageUrl && existing.imageUrl.startsWith('data:image/svg+xml;base64,')
              ? existing.imageUrl
              : sanitizeImageInput(body.imageUrl)
            : existing.imageUrl;
        const nextStatus =
          typeof body.status === 'string' && ['draft', 'scheduled', 'published', 'archived'].includes(body.status)
            ? body.status
            : existing.status;

        const becomingPublished = existing.status !== 'published' && nextStatus === 'published';

        const { updated, notif } = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(newsAnnouncements)
            .set({
              title: typeof body.title === 'string' && body.title.trim() ? body.title.trim() : existing.title,
              category: typeof body.category === 'string' ? body.category : existing.category,
              summary: typeof body.summary === 'string' ? body.summary.trim() : existing.summary,
              content: typeof body.content === 'string' && body.content.trim() ? body.content.trim() : existing.content,
              imageUrl: cleanImg,
              status: nextStatus,
              isImportant: typeof body.isImportant === 'boolean' ? body.isImportant : existing.isImportant,
              publishedAt: becomingPublished ? new Date() : existing.publishedAt,
              scheduledFor:
                nextStatus === 'scheduled' && body.scheduledFor
                  ? new Date(body.scheduledFor)
                  : existing.scheduledFor,
              updatedAt: new Date(),
            })
            .where(eq(newsAnnouncements.id, id))
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'UPDATE_ANNOUNCEMENT',
            entityType: 'news',
            entityId: String(id),
            summary: `Updated announcement "${row.title}" (status: ${row.status}).`,
          });

          let n = null;
          if (becomingPublished) {
            n = await dispatchNotification(tx, {
              type: 'announcement',
              title: row.title,
              message: row.summary || row.content.slice(0, 140),
              linkUrl: `/news?article=${row.id}`,
              seasonId: row.seasonId,
              isImportant: row.isImportant,
            });
          }

          return { updated: row, notif: n };
        });

        broadcastSyncEvent('sync', { scope: 'news', action: 'updated', id });
        if (notif) void sendWebPushBroadcast(notif);

        res.json({ article: updated });
      } catch (err: unknown) {
        console.error('Update news error:', err);
        const message = err instanceof Error ? err.message : 'Failed to update announcement.';
        res.status(400).json({ error: message });
      }
    }
  );

  app.delete(
    '/api/admin/news/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR'),
    async (req: AuthRequest, res) => {
      try {
        const user = req.dbUser!;
        const id = Number(req.params.id);
        const [existing] = await db
          .select()
          .from(newsAnnouncements)
          .where(eq(newsAnnouncements.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Announcement not found.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx.delete(newsAnnouncements).where(eq(newsAnnouncements.id, id));
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'DELETE_ANNOUNCEMENT',
            entityType: 'news',
            entityId: String(id),
            summary: `Permanently deleted announcement "${existing.title}".`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'news', action: 'deleted', id });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete news error:', err);
        res.status(500).json({ error: 'Failed to delete announcement.' });
      }
    }
  );

  // --- ADMIN USERS & ROLES (SUPER_ADMIN ONLY) ---
  app.get(
    '/api/admin/users',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (_req, res) => {
      try {
        const rows = await db
          .select({
            id: users.id,
            uid: users.uid,
            email: users.email,
            displayName: users.displayName,
            photoUrl: users.photoUrl,
            roleName: userRoles.name,
            managedTeamId: users.managedTeamId,
            isActive: users.isActive,
            createdAt: users.createdAt,
          })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .orderBy(asc(users.id));

        const roles = await db.select().from(userRoles).orderBy(asc(userRoles.id));
        res.json({ users: rows, roles });
      } catch (err) {
        console.error('Admin users error:', err);
        res.status(500).json({ error: 'Failed to load user accounts.' });
      }
    }
  );

  app.patch(
    '/api/admin/users/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const targetId = Number(req.params.id);
        const { roleName, managedTeamId, isActive } = req.body ?? {};

        const [target] = await db
          .select({
            id: users.id,
            email: users.email,
            roleName: userRoles.name,
            isActive: users.isActive,
            managedTeamId: users.managedTeamId,
          })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .where(eq(users.id, targetId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'User account not found.' });
          return;
        }

        if (target.id === actor.id && roleName && roleName !== 'SUPER_ADMIN') {
          const superCount = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .innerJoin(userRoles, eq(users.roleId, userRoles.id))
            .where(eq(userRoles.name, 'SUPER_ADMIN'));
          if ((superCount[0]?.count ?? 0) <= 1) {
            res.status(400).json({ error: 'Cannot demote the last remaining Super Admin account.' });
            return;
          }
        }

        let nextRoleId: number | undefined;
        if (typeof roleName === 'string') {
          const [roleRow] = await db
            .select()
            .from(userRoles)
            .where(eq(userRoles.name, roleName))
            .limit(1);
          if (!roleRow) {
            res.status(400).json({ error: 'Invalid role name.' });
            return;
          }
          nextRoleId = roleRow.id;
        }

        await db.transaction(async (tx) => {
          const updates: Record<string, unknown> = { updatedAt: new Date() };
          if (nextRoleId) updates.roleId = nextRoleId;
          if (managedTeamId !== undefined) {
            updates.managedTeamId = Number(managedTeamId) > 0 ? Number(managedTeamId) : null;
          }
          if (typeof isActive === 'boolean') {
            updates.isActive = isActive;
          }

          await tx.update(users).set(updates).where(eq(users.id, targetId));

          await tx.insert(adminActivityLogs).values({
            userId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleName,
            action: 'UPDATE_USER_ROLE',
            entityType: 'user',
            entityId: String(targetId),
            summary: `Updated account ${target.email}: role=${roleName ?? target.roleName}, active=${isActive ?? target.isActive}.`,
          });
        });

        res.json({ updated: true });
      } catch (err) {
        console.error('Update user role error:', err);
        res.status(500).json({ error: 'Failed to update user role.' });
      }
    }
  );

  app.delete(
    '/api/admin/users/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const targetId = Number(req.params.id);
        if (!Number.isInteger(targetId) || targetId <= 0) {
          res.status(400).json({ error: 'Invalid account ID.' });
          return;
        }
        if (targetId === actor.id) {
          res.status(400).json({ error: 'You cannot delete your own active Super Admin account.' });
          return;
        }

        const [target] = await db
          .select({
            id: users.id,
            email: users.email,
            roleName: userRoles.name,
            managedTeamId: users.managedTeamId,
          })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .where(eq(users.id, targetId))
          .limit(1);

        if (!target) {
          res.status(404).json({ error: 'User or manager account not found.' });
          return;
        }

        if (target.roleName === 'SUPER_ADMIN') {
          const superCount = await db
            .select({ count: sql<number>`count(*)::int` })
            .from(users)
            .innerJoin(userRoles, eq(users.roleId, userRoles.id))
            .where(eq(userRoles.name, 'SUPER_ADMIN'));
          if ((superCount[0]?.count ?? 0) <= 1) {
            res.status(400).json({ error: 'Cannot delete the last remaining Super Admin account.' });
            return;
          }
        }

        await db.transaction(async (tx) => {
          if (target.managedTeamId) {
            await tx
              .update(teams)
              .set({ managerEmail: '', updatedAt: new Date() })
              .where(and(eq(teams.id, target.managedTeamId), eq(teams.managerEmail, target.email)));
          }

          await tx.delete(users).where(eq(users.id, targetId));

          await tx.insert(adminActivityLogs).values({
            userId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleName,
            action: 'DELETE_USER',
            entityType: 'user',
            entityId: String(targetId),
            summary: `Deleted ${target.roleName} account (${target.email}).`,
          });
        });

        broadcastSyncEvent('sync', { scope: 'accounts', action: 'deleted', userId: targetId });
        res.json({ deleted: true });
      } catch (err) {
        console.error('Delete user account error:', err);
        res.status(500).json({ error: 'Failed to delete user account.' });
      }
    }
  );

  // --- CO-ADMIN INVITATIONS (SUPER_ADMIN ONLY) ---
  app.get(
    '/api/admin/invitations',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (_req, res) => {
      try {
        const rows = await db
          .select({
            id: adminInvitations.id,
            email: adminInvitations.email,
            displayName: adminInvitations.displayName,
            roleName: adminInvitations.roleName,
            managedTeamId: adminInvitations.managedTeamId,
            status: adminInvitations.status,
            attempts: adminInvitations.attempts,
            invitedByEmail: adminInvitations.invitedByEmail,
            expiresAt: adminInvitations.expiresAt,
            acceptedAt: adminInvitations.acceptedAt,
            createdAt: adminInvitations.createdAt,
          })
          .from(adminInvitations)
          .orderBy(desc(adminInvitations.id))
          .limit(50);
        res.json({ invitations: rows });
      } catch (err) {
        console.error('List admin invitations error:', err);
        res.status(500).json({ error: 'Failed to load co-admin invitations.' });
      }
    }
  );

  app.post(
    '/api/admin/invitations',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const { email, displayName, roleName, managedTeamId } = req.body ?? {};
        const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          res.status(400).json({ error: 'Please enter a valid email address.' });
          return;
        }

        const allowedInviteRoles: RoleName[] = ['SUPER_ADMIN', 'LEAGUE_ADMIN', 'EDITOR', 'TEAM_MANAGER'];
        const targetRole = String(roleName || 'LEAGUE_ADMIN') as RoleName;
        if (!allowedInviteRoles.includes(targetRole)) {
          res.status(400).json({ error: 'Select a valid administrative role.' });
          return;
        }

        if (cleanEmail === actor.email.toLowerCase()) {
          res.status(400).json({ error: 'You cannot invite your own currently signed-in email address.' });
          return;
        }

        const [existingAdmin] = await db
          .select({
            id: users.id,
            roleName: userRoles.name,
            passwordHash: users.passwordHash,
            isActive: users.isActive,
          })
          .from(users)
          .innerJoin(userRoles, eq(users.roleId, userRoles.id))
          .where(sql`lower(${users.email}) = ${cleanEmail}`)
          .limit(1);

        if (existingAdmin && existingAdmin.roleName !== 'VIEWER' && existingAdmin.passwordHash) {
          res.status(409).json({
            error: `An active ${existingAdmin.roleName.replace(/_/g, ' ')} account already exists for ${cleanEmail}.`,
          });
          return;
        }

        const verificationCode = generateSixDigitCode();
        const { hash: codeHash, salt: codeSalt } = hashPassword(verificationCode);
        const expiresAt = new Date(Date.now() + 15 * 60 * 1000);
        const teamIdNum = targetRole === 'TEAM_MANAGER' && Number(managedTeamId) > 0 ? Number(managedTeamId) : null;

        const created = await db.transaction(async (tx) => {
          await tx
            .update(adminInvitations)
            .set({ status: 'revoked' })
            .where(
              and(
                sql`lower(${adminInvitations.email}) = ${cleanEmail}`,
                inArray(adminInvitations.status, ['pending', 'verified'])
              )
            );

          const [inv] = await tx
            .insert(adminInvitations)
            .values({
              email: cleanEmail,
              displayName: typeof displayName === 'string' ? displayName.trim().slice(0, 80) : '',
              roleName: targetRole,
              managedTeamId: teamIdNum,
              codeHash,
              codeSalt,
              attempts: 0,
              status: 'pending',
              invitedByUserId: actor.id,
              invitedByEmail: actor.email,
              expiresAt,
            })
            .returning({
              id: adminInvitations.id,
              email: adminInvitations.email,
              displayName: adminInvitations.displayName,
              roleName: adminInvitations.roleName,
              managedTeamId: adminInvitations.managedTeamId,
              status: adminInvitations.status,
              attempts: adminInvitations.attempts,
              invitedByEmail: adminInvitations.invitedByEmail,
              expiresAt: adminInvitations.expiresAt,
              acceptedAt: adminInvitations.acceptedAt,
              createdAt: adminInvitations.createdAt,
            });

          await tx.insert(adminActivityLogs).values({
            userId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleName,
            action: 'INVITE_CO_ADMIN',
            entityType: 'invitation',
            entityId: String(inv.id),
            summary: `Created ${targetRole} co-admin invitation for ${cleanEmail} (expires in 15 min).`,
          });

          return inv;
        });

        const origin = `${req.protocol}://${req.get('host') || ''}`;
        const emailResult = await sendAdminInviteEmail({
          toEmail: cleanEmail,
          recipientName: created.displayName || undefined,
          roleName: targetRole,
          verificationCode,
          invitedByEmail: actor.email,
          adminUrl: origin,
        });

        res.status(201).json({
          invitation: created,
          emailSent: emailResult.emailSent,
          requiresEmailProvider: emailResult.requiresEmailProvider,
          provider: emailResult.provider,
          senderEmail: emailResult.senderEmail,
          message: emailResult.message,
        });
      } catch (err) {
        console.error('Create co-admin invitation error:', err);
        res.status(500).json({ error: 'Failed to create co-admin invitation.' });
      }
    }
  );

  app.delete(
    '/api/admin/invitations/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN'),
    async (req: AuthRequest, res) => {
      try {
        const actor = req.dbUser!;
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid invitation ID.' });
          return;
        }
        const [existing] = await db
          .select()
          .from(adminInvitations)
          .where(eq(adminInvitations.id, id))
          .limit(1);
        if (!existing) {
          res.status(404).json({ error: 'Invitation not found.' });
          return;
        }

        await db.transaction(async (tx) => {
          await tx
            .update(adminInvitations)
            .set({ status: 'revoked' })
            .where(eq(adminInvitations.id, id));
          await tx.insert(adminActivityLogs).values({
            userId: actor.id,
            actorEmail: actor.email,
            actorRole: actor.roleName,
            action: 'REVOKE_ADMIN_INVITE',
            entityType: 'invitation',
            entityId: String(id),
            summary: `Revoked co-admin invitation for ${existing.email}.`,
          });
        });

        res.json({ revoked: true });
      } catch (err) {
        console.error('Revoke invitation error:', err);
        res.status(500).json({ error: 'Failed to revoke invitation.' });
      }
    }
  );

  app.get(
    '/api/admin/logs',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (_req, res) => {
      try {
        const logs = await db
          .select()
          .from(adminActivityLogs)
          .orderBy(desc(adminActivityLogs.createdAt))
          .limit(60);
        res.json({ logs });
      } catch (err) {
        console.error('Admin logs error:', err);
        res.status(500).json({ error: 'Failed to load activity logs.' });
      }
    }
  );

  app.get(
    '/api/admin/app-reviews',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (_req, res) => {
      try {
        const rows = await db
          .select({
            id: appReviews.id,
            rating: appReviews.rating,
            performanceAreas: appReviews.performanceAreas,
            feedback: appReviews.feedback,
            reviewerName: appReviews.reviewerName,
            activeUsageHours: appReviews.activeUsageHours,
            appPlatform: appReviews.appPlatform,
            createdAt: appReviews.createdAt,
          })
          .from(appReviews)
          .orderBy(desc(appReviews.createdAt))
          .limit(200);

        const ratingBreakdown: Record<number, number> = { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 };
        const areaCounts = new Map<string, number>();
        let ratingSum = 0;

        const reviews = rows.map((row) => {
          const r = Math.min(5, Math.max(1, Number(row.rating) || 0));
          ratingBreakdown[r] = (ratingBreakdown[r] || 0) + 1;
          ratingSum += r;
          let parsedAreas: string[] = [];
          try {
            const p = JSON.parse(row.performanceAreas || '[]');
            if (Array.isArray(p)) {
              parsedAreas = p.filter((x): x is string => typeof x === 'string');
            }
          } catch {
            parsedAreas = [];
          }
          for (const area of parsedAreas) {
            areaCounts.set(area, (areaCounts.get(area) || 0) + 1);
          }
          return {
            id: row.id,
            rating: r,
            performanceAreas: parsedAreas,
            feedback: row.feedback || '',
            reviewerName: row.reviewerName || '',
            activeUsageHours: row.activeUsageHours || 0,
            appPlatform: row.appPlatform || 'web',
            createdAt: row.createdAt,
          };
        });

        const totalReviews = reviews.length;
        const averageRating = totalReviews > 0 ? Math.round((ratingSum / totalReviews) * 10) / 10 : 0;
        const topAreas = Array.from(areaCounts.entries())
          .map(([area, count]) => ({ area, count }))
          .sort((a, b) => b.count - a.count);

        res.json({
          summary: {
            totalReviews,
            averageRating,
            ratingBreakdown,
            topAreas,
          },
          reviews,
        });
      } catch (err) {
        console.error('Admin app reviews error:', err);
        res.status(500).json({ error: 'Failed to load app reviews.' });
      }
    }
  );

  app.delete(
    '/api/admin/app-reviews/:id',
    requireAuth,
    requireRoles('SUPER_ADMIN', 'LEAGUE_ADMIN'),
    async (req, res) => {
      try {
        const id = Number(req.params.id);
        if (!Number.isInteger(id) || id <= 0) {
          res.status(400).json({ error: 'Invalid review ID.' });
          return;
        }
        const deleted = await db
          .delete(appReviews)
          .where(eq(appReviews.id, id))
          .returning({ id: appReviews.id });
        if (deleted.length === 0) {
          res.status(404).json({ error: 'Review not found.' });
          return;
        }
        res.json({ deleted: true, id });
      } catch (err) {
        console.error('Delete app review error:', err);
        res.status(500).json({ error: 'Failed to delete review.' });
      }
    }
  );

  // =========================================================================
  // VITE / STATIC SPA SERVING
  // =========================================================================
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const port = Number(process.env.PORT) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(`ITEX League platform listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start ITEX League server:', err);
  process.exit(1);
});

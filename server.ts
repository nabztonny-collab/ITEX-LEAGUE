import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { and, asc, desc, eq, inArray, lte, or, sql } from 'drizzle-orm';
import { createServer as createViteServer } from 'vite';

import { db } from './src/db/index.ts';
import {
  adminActivityLogs,
  awards,
  fixtures,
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
  hasAnySuperAdmin,
  requireAuth,
  requireRoles,
  type AuthRequest,
  type RoleName,
} from './src/middleware/auth.ts';
import { recalculateSeasonStandingsAndPlayers } from './src/services/standings.ts';
import {
  broadcastSyncEvent,
  dispatchNotification,
  ensureVapidConfig,
  registerSseClient,
  sendWebPushBroadcast,
} from './src/services/notifications.ts';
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

async function promoteScheduledNews() {
  const now = new Date();
  const due = await db
    .select()
    .from(newsAnnouncements)
    .where(and(eq(newsAnnouncements.status, 'scheduled'), lte(newsAnnouncements.scheduledFor, now)));

  for (const item of due) {
    await db
      .update(newsAnnouncements)
      .set({
        status: 'published',
        publishedAt: item.scheduledFor ?? now,
        updatedAt: now,
      })
      .where(eq(newsAnnouncements.id, item.id));
  }
}

async function resolveSeasonId(requestedSeasonId?: unknown): Promise<number | null> {
  const parsed = Number(requestedSeasonId);
  if (Number.isInteger(parsed) && parsed > 0) {
    const found = await db.select({ id: seasons.id }).from(seasons).where(eq(seasons.id, parsed)).limit(1);
    if (found.length > 0) return found[0].id;
  }
  const active = await db
    .select({ id: seasons.id })
    .from(seasons)
    .where(eq(seasons.status, 'active'))
    .orderBy(desc(seasons.id))
    .limit(1);
  if (active.length > 0) return active[0].id;

  const latest = await db.select({ id: seasons.id }).from(seasons).orderBy(desc(seasons.id)).limit(1);
  return latest[0]?.id ?? null;
}

function computeLiveMinute(fx: {
  status: string;
  liveMinute: number | null;
  liveBaseMinute: number | null;
  liveClockStartedAt: Date | null;
}): number | null {
  if (fx.status !== 'live') return fx.liveMinute;
  const base = fx.liveBaseMinute ?? fx.liveMinute ?? 1;
  if (!fx.liveClockStartedAt) return base;
  const elapsedMins = Math.max(
    0,
    Math.floor((Date.now() - new Date(fx.liveClockStartedAt).getTime()) / 60000)
  );
  return Math.min(130, base + elapsedMins);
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
    const home = teamMap.get(f.homeTeamId);
    const away = teamMap.get(f.awayTeamId);
    const homeStanding = buildStanding(f.seasonId, f.homeTeamId);
    const awayStanding = buildStanding(f.seasonId, f.awayTeamId);
    const venue = f.venueId ? venueMap.get(f.venueId) : null;
    const season = seasonMap.get(f.seasonId);
    const res = resultMap.get(f.id);
    const computedMinute = computeLiveMinute(f);
    return {
      ...f,
      liveMinute: computedMinute,
      liveBaseMinute: f.liveBaseMinute ?? f.liveMinute ?? null,
      liveClockStartedAt: f.liveClockStartedAt ? f.liveClockStartedAt.toISOString() : null,
      liveClockRunning: f.status === 'live' && Boolean(f.liveClockStartedAt),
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

  // Lazy DB seed check on API requests (never probes DB on module load)
  app.use('/api', async (_req, _res, next) => {
    try {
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
      const total = buffer.length;
      const etag = `"media-${asset.id}-${asset.updatedAt.getTime()}"`;

      res.setHeader('Content-Type', asset.mimeType);
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('ETag', etag);
      res.setHeader('Cache-Control', 'public, max-age=300, must-revalidate');
      res.setHeader('X-Content-Type-Options', 'nosniff');

      const rangeHeader = req.headers.range;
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
  // PUBLIC API ROUTES (No authentication required)
  // =========================================================================
  app.get('/api/public/bootstrap', async (_req, res) => {
    try {
      await promoteScheduledNews();
      const allSeasons = await db.select().from(seasons).orderBy(desc(seasons.startDate), desc(seasons.id));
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
          latestResults: [],
          upcomingFixtures: [],
          liveMatches: [],
          topStandings: [],
          topScorers: [],
          featuredTeams: [],
          recentNews: [],
          summaryStats: { totalTeams: 0, matchesPlayed: 0, totalGoals: 0, upcomingCount: 0 },
          siteConfig,
        });
        return;
      }

      const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);

      const liveRows = await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'live')))
        .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime));

      const resultRows = await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'full_time')))
        .orderBy(desc(fixtures.matchDate), desc(fixtures.kickoffTime), desc(fixtures.id))
        .limit(4);

      const upcomingRows = await db
        .select()
        .from(fixtures)
        .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'scheduled')))
        .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime))
        .limit(4);

      const standingsRows = await db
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
          form: seasonStandings.form,
          teamName: teams.name,
          shortName: teams.shortName,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
        })
        .from(seasonStandings)
        .innerJoin(teams, eq(seasonStandings.teamId, teams.id))
        .where(eq(seasonStandings.seasonId, seasonId))
        .orderBy(asc(seasonStandings.position))
        .limit(5);

      // Compute top scorers for this season from confirmed match events
      const seasonScorersRaw = await db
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
            eq(fixtures.status, 'full_time'),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal'])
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
        .limit(5);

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
        .limit(4);

      const allSeasonFixtures = await db
        .select()
        .from(fixtures)
        .where(eq(fixtures.seasonId, seasonId));

      const completedAll = allSeasonFixtures.filter((f) => f.status === 'full_time');
      const totalGoals = completedAll.reduce((acc, f) => acc + (f.homeScore ?? 0) + (f.awayScore ?? 0), 0);
      const upcomingCount = allSeasonFixtures.filter((f) => f.status === 'scheduled').length;

      res.json({
        season,
        liveMatches: await enrichFixtures(liveRows),
        latestResults: await enrichFixtures(resultRows),
        upcomingFixtures: await enrichFixtures(upcomingRows),
        topStandings: standingsRows,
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
      const seasonId = await resolveSeasonId(req.query.seasonId);
      if (!seasonId) {
        res.json({ fixtures: [] });
        return;
      }

      const conditions = [eq(fixtures.seasonId, seasonId)];
      if (req.query.status && req.query.status !== 'all') {
        conditions.push(eq(fixtures.status, String(req.query.status)));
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
        .where(and(...conditions))
        .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime), asc(fixtures.id));

      res.json({ fixtures: await enrichFixtures(rows) });
    } catch (err) {
      console.error('Fixtures API error:', err);
      res.status(500).json({ error: 'Failed to load fixtures.' });
    }
  });

  app.get('/api/public/results', async (req, res) => {
    try {
      const seasonId = await resolveSeasonId(req.query.seasonId);
      if (!seasonId) {
        res.json({ results: [] });
        return;
      }

      const conditions = [eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'full_time')];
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

      const eventsRows = await db
        .select()
        .from(matchEvents)
        .where(eq(matchEvents.fixtureId, fixtureId))
        .orderBy(asc(matchEvents.minute), asc(matchEvents.id));

      let motmPlayer = null;
      if (resultRow?.motmPlayerId) {
        const [p] = await db
          .select()
          .from(players)
          .where(eq(players.id, resultRow.motmPlayerId))
          .limit(1);
        motmPlayer = p ?? null;
      }

      // Previous head-to-head completed matches between these two teams
      const h2hRows = await db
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
        .orderBy(desc(fixtures.matchDate));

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

      const standingsRows = await db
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
        .orderBy(asc(seasonStandings.position));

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
        stats: showLiveOrFinal && resultRow ? safeJsonParse(resultRow.statsJson, null) : null,
        lineups: showLiveOrFinal && resultRow ? safeJsonParse(resultRow.lineupsJson, null) : null,
        commentary: showLiveOrFinal && resultRow ? safeJsonParse(resultRow.commentaryJson, []) : [],
        motmPlayer: showLiveOrFinal ? motmPlayer : null,
        events: showLiveOrFinal ? eventsRows : [],
        standings: standingsRows,
        headToHead: await enrichFixtures(filteredH2h),
      });
    } catch (err) {
      console.error('Match detail API error:', err);
      res.status(500).json({ error: 'Failed to load match details.' });
    }
  });

  app.get('/api/public/standings', async (req, res) => {
    try {
      const seasonId = await resolveSeasonId(req.query.seasonId);
      if (!seasonId) {
        res.json({ season: null, standings: [], topScorers: [] });
        return;
      }

      const [season] = await db.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
      const standingsRows = await db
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
        .where(eq(seasonStandings.seasonId, seasonId))
        .orderBy(asc(seasonStandings.position));

      const topScorers = await db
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
            eq(fixtures.status, 'full_time'),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal'])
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

      res.json({ season, standings: standingsRows, topScorers });
    } catch (err) {
      console.error('Standings API error:', err);
      res.status(500).json({ error: 'Failed to load league standings.' });
    }
  });

  app.get('/api/public/teams', async (req, res) => {
    try {
      const seasonId = await resolveSeasonId(req.query.seasonId);
      const allTeams = await db
        .select()
        .from(teams)
        .where(and(eq(teams.isActive, true), eq(teams.isArchived, false)))
        .orderBy(asc(teams.name));

      const allVenues = await db.select().from(venues);
      const venueMap = new Map(allVenues.map((v) => [v.id, v.name]));

      let standingsMap = new Map<number, typeof seasonStandings.$inferSelect>();
      if (seasonId) {
        const sRows = await db
          .select()
          .from(seasonStandings)
          .where(eq(seasonStandings.seasonId, seasonId));
        standingsMap = new Map(sRows.map((s) => [s.teamId, s]));
      }

      const rosterCounts = await db
        .select({ teamId: players.teamId, count: sql<number>`count(*)::int` })
        .from(players)
        .where(eq(players.isActive, true))
        .groupBy(players.teamId);
      const rosterMap = new Map(rosterCounts.map((r) => [r.teamId, r.count]));

      res.json({
        teams: allTeams.map((t) => ({
          ...t,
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

      const squad = await db
        .select()
        .from(players)
        .where(and(eq(players.teamId, teamId), eq(players.isActive, true)))
        .orderBy(asc(players.shirtNumber), asc(players.fullName));

      let currentStanding = null;
      let recentResults: Awaited<ReturnType<typeof enrichFixtures>> = [];
      let upcomingFixtures: Awaited<ReturnType<typeof enrichFixtures>> = [];

      if (seasonId) {
        const [st] = await db
          .select()
          .from(seasonStandings)
          .where(and(eq(seasonStandings.seasonId, seasonId), eq(seasonStandings.teamId, teamId)))
          .limit(1);
        currentStanding = st ?? null;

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
        team: { ...team, homeVenue },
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
      }));

      const playerEvents = await db
        .select({
          id: matchEvents.id,
          fixtureId: matchEvents.fixtureId,
          teamId: matchEvents.teamId,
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
        .where(and(eq(matchEvents.playerId, playerId), eq(fixtures.status, 'full_time')))
        .orderBy(desc(fixtures.matchDate), desc(matchEvents.id))
        .limit(25);

      const playerAwards = await db
        .select()
        .from(awards)
        .where(eq(awards.playerId, playerId))
        .orderBy(desc(awards.createdAt));

      res.json({
        player,
        team: currentTeam,
        transfers,
        recentEvents: playerEvents.map((ev) => ({
          ...ev,
          teamName: teamMap.get(ev.teamId)?.name ?? '',
          homeTeamName: teamMap.get(ev.homeTeamId)?.name ?? '',
          awayTeamName: teamMap.get(ev.awayTeamId)?.name ?? '',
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
      const standingsRows = await db
        .select({
          teamId: seasonStandings.teamId,
          teamName: teams.name,
          shortName: teams.shortName,
          badgeUrl: teams.badgeUrl,
          primaryColor: teams.primaryColor,
          secondaryColor: teams.secondaryColor,
          position: seasonStandings.position,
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
        })
        .from(seasonStandings)
        .innerJoin(teams, eq(seasonStandings.teamId, teams.id))
        .where(eq(seasonStandings.seasonId, seasonId))
        .orderBy(asc(seasonStandings.position));

      // Player rankings computed for teams registered in this season
      const regTeams = await db
        .select({ teamId: teamRegistrations.teamId })
        .from(teamRegistrations)
        .where(eq(teamRegistrations.seasonId, seasonId));
      const regTeamIds = regTeams.map((r) => r.teamId);

      // Season-specific scorers from matchEvents
      const scorers = await db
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
            eq(fixtures.status, 'full_time'),
            inArray(matchEvents.eventType, ['goal', 'penalty_goal'])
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
      const assists = await db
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
            eq(fixtures.status, 'full_time'),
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
          players.teamId,
          teams.name,
          teams.badgeUrl,
          teams.primaryColor,
          teams.secondaryColor
        )
        .orderBy(desc(sql`count(*)`))
        .limit(10);

      res.json({
        season,
        teamStats: {
          standings: standingsRows,
          mostWins: [...standingsRows].sort((a, b) => b.won - a.won || b.points - a.points),
          mostGoals: [...standingsRows].sort((a, b) => b.goalsFor - a.goalsFor || b.goalDifference - a.goalDifference),
          bestDefence: [...standingsRows].filter((t) => t.played > 0).sort((a, b) => a.goalsAgainst - b.goalsAgainst || b.cleanSheets - a.cleanSheets),
          highestGD: [...standingsRows].sort((a, b) => b.goalDifference - a.goalDifference),
          mostPoints: [...standingsRows].sort((a, b) => b.points - a.points),
          winningStreaks: [...standingsRows].sort((a, b) => b.bestWinStreak - a.bestWinStreak || b.winStreak - a.winStreak),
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
      const allSeasons = await db
        .select()
        .from(seasons)
        .orderBy(desc(seasons.startDate), desc(seasons.id));
      const allTeams = await db.select().from(teams);
      const teamMap = new Map(allTeams.map((t) => [t.id, t]));
      const allAwards = await db.select().from(awards);
      const allRegs = await db.select().from(teamRegistrations);
      const allFixtures = await db.select().from(fixtures);
      const allStandings = await db
        .select()
        .from(seasonStandings)
        .orderBy(asc(seasonStandings.position));

      const enrichedSeasons = allSeasons.map((s) => {
        const sRegs = allRegs.filter((r) => r.seasonId === s.id);
        const sFixtures = allFixtures.filter((f) => f.seasonId === s.id);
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
      });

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
  // AUTHENTICATION & BOOTSTRAP
  // =========================================================================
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

        const allSeasons = await db.select().from(seasons).orderBy(desc(seasons.startDate));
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

        res.json({
          activeSeason: activeSeason ?? null,
          seasons: allSeasons,
          venues: allVenues,
          teams: allTeams,
          stats: {
            registeredTeams: regCount,
            totalActiveTeams: allTeams.filter((t) => t.isActive).length,
            totalMatches: seasonFixtures.length,
            completedMatches: seasonFixtures.filter((f) => f.status === 'full_time').length,
            upcomingMatches: seasonFixtures.filter((f) => f.status === 'scheduled').length,
            liveMatches: seasonFixtures.filter((f) => f.status === 'live').length,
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
            ...t,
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
          homeVenueId,
          seasonId,
        } = req.body ?? {};

        if (!name || typeof name !== 'string' || name.trim().length < 2) {
          res.status(400).json({ error: 'Team name must be at least 2 characters.' });
          return;
        }

        const cleanBadge = sanitizeImageInput(badgeUrl);
        const cleanTeamPhoto = sanitizeImageInput((req.body ?? {}).teamPhotoUrl);
        const cleanName = name.trim();
        const cleanShort =
          typeof shortName === 'string' && shortName.trim()
            ? shortName.trim().toUpperCase().slice(0, 6)
            : cleanName
                .replace(/[^A-Za-z]/g, '')
                .toUpperCase()
                .slice(0, 4) || 'ITEX';

        const uniqueSlug = `${slugify(cleanName)}-${Date.now().toString(36).slice(-4)}`;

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
        res.status(201).json({ team: created });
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
              managerName: typeof body.managerName === 'string' ? body.managerName.trim() : existing.managerName,
              managerEmail: typeof body.managerEmail === 'string' ? body.managerEmail.trim() : existing.managerEmail,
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
        res.json({ team: updated });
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

        const [player] = await db
          .insert(players)
          .values({
            teamId: tid,
            fullName: fullName.trim(),
            photoUrl: cleanPhoto,
            shirtNumber: Number(shirtNumber) > 0 ? Number(shirtNumber) : null,
            position: ['GK', 'DEF', 'MID', 'FWD'].includes(String(position)) ? String(position) : 'MID',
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
          summary: `Registered player ${player.fullName} (#${player.shirtNumber ?? '-'}) to team #${tid}.`,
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
            photoUrl: cleanPhoto,
            shirtNumber:
              body.shirtNumber !== undefined
                ? Number(body.shirtNumber) > 0
                  ? Number(body.shirtNumber)
                  : null
                : existing.shirtNumber,
            position:
              typeof body.position === 'string' && ['GK', 'DEF', 'MID', 'FWD'].includes(body.position)
                ? body.position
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
          summary: `Updated player profile for ${updated.fullName}.`,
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
        const { toTeamId, seasonId, transferDate, transferType, notes, newShirtNumber } = req.body ?? {};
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
        const cleanDate =
          typeof transferDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(transferDate)
            ? transferDate
            : new Date().toISOString().slice(0, 10);
        const cleanType = ['Permanent', 'Free', 'Loan'].includes(String(transferType))
          ? String(transferType)
          : 'Permanent';

        const result = await db.transaction(async (tx) => {
          const [transfer] = await tx
            .insert(playerTransfers)
            .values({
              playerId,
              fromTeamId: existing.teamId,
              toTeamId: nextTeamId,
              seasonId: resolvedSeasonId,
              transferDate: cleanDate,
              transferType: cleanType,
              notes: typeof notes === 'string' ? notes.trim().slice(0, 300) : '',
              recordedByUserId: user.id,
            })
            .returning();

          const [updatedPlayer] = await tx
            .update(players)
            .set({
              teamId: nextTeamId,
              shirtNumber:
                newShirtNumber !== undefined && Number(newShirtNumber) > 0
                  ? Number(newShirtNumber)
                  : existing.shirtNumber,
              isActive: true,
              updatedAt: new Date(),
            })
            .where(eq(players.id, playerId))
            .returning();

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'TRANSFER_PLAYER',
            entityType: 'player',
            entityId: String(playerId),
            summary: `Transferred ${existing.fullName} from ${fromTeam?.name ?? existing.teamId} to ${destTeam.name} (${cleanType}, ${cleanDate}). Historical match statistics preserved.`,
          });

          return { transfer, updatedPlayer };
        });

        broadcastSyncEvent('sync', { scope: 'players', action: 'transferred', playerId });
        res.json(result);
      } catch (err) {
        console.error('Player transfer error:', err);
        res.status(500).json({ error: 'Failed to record player transfer.' });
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

        const [created] = await db
          .insert(mediaAssets)
          .values({
            title: rawTitle || rawFileName,
            fileName: rawFileName,
            category,
            mediaType: verified.mediaType,
            mimeType: verified.mimeType,
            sizeBytes: buffer.length,
            dataBase64: buffer.toString('base64'),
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
          summary: `Uploaded ${verified.mediaType} "${created.title}" (${Math.round(buffer.length / 1024)}KB) into ${category}.`,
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
        const [updated] = await db
          .update(mediaAssets)
          .set({
            fileName: rawFileName,
            mediaType: verified.mediaType,
            mimeType: verified.mimeType,
            sizeBytes: buffer.length,
            dataBase64: buffer.toString('base64'),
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

        const enriched = await enrichFixtures(rows);
        const resultRows = await db.select().from(matchResults);
        const resultMap = new Map(resultRows.map((r) => [r.fixtureId, r]));
        const eventRows = await db.select().from(matchEvents).orderBy(asc(matchEvents.minute));

        res.json({
          fixtures: enriched.map((fx) => ({
            ...fx,
            resultDetail: resultMap.get(fx.id) ?? null,
            events: eventRows.filter((e) => e.fixtureId === fx.id),
          })),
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
        const mw = Number(matchweek) || 1;

        if (!sId || !hId || !aId || !matchDate || !kickoffTime) {
          res.status(400).json({ error: 'Season, home team, away team, date, and kickoff time are required.' });
          return;
        }
        if (hId === aId) {
          res.status(400).json({ error: 'A team cannot be scheduled against itself.' });
          return;
        }

        // Duplicate fixture check within same season & matchweek
        const samePairSameMw = await db
          .select()
          .from(fixtures)
          .where(
            and(
              eq(fixtures.seasonId, sId),
              eq(fixtures.matchweek, mw),
              or(
                and(eq(fixtures.homeTeamId, hId), eq(fixtures.awayTeamId, aId)),
                and(eq(fixtures.homeTeamId, aId), eq(fixtures.awayTeamId, hId))
              )
            )
          );

        if (samePairSameMw.length > 0 && !ignoreConflictWarning) {
          res.status(409).json({
            code: 'DUPLICATE_FIXTURE',
            error: `Duplicate warning: These teams already have a fixture in Matchweek ${mw}.`,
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
            summary: `Scheduled ${homeTeam?.name ?? hId} vs ${awayTeam?.name ?? aId} (MW ${mw}, ${matchDate} ${kickoffTime}).`,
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

        const allTeams = await db.select().from(teams).where(inArray(teams.id, [nextHome, nextAway]));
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

        const currentComputedMinute = computeLiveMinute(existing);
        const nextBaseMinute =
          nextStatus === 'live'
            ? explicitMinute ?? currentComputedMinute ?? 1
            : explicitMinute ?? existing.liveMinute;

        const shouldRunClock =
          nextStatus === 'live' &&
          nextLivePeriod !== 'Half Time' &&
          nextLivePeriod !== 'Full Time' &&
          body.clockRunning !== false;

        const nextClockStartedAt =
          nextStatus !== 'live'
            ? null
            : shouldRunClock
              ? existing.status !== 'live' ||
                explicitMinute !== null ||
                body.clockRunning === true ||
                !existing.liveClockStartedAt
                ? new Date()
                : existing.liveClockStartedAt
              : null;

        const { updated, notif } = await db.transaction(async (tx) => {
          const [row] = await tx
            .update(fixtures)
            .set({
              matchweek: body.matchweek ? Number(body.matchweek) : existing.matchweek,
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
              liveMinute: nextBaseMinute,
              liveBaseMinute: nextBaseMinute,
              liveClockStartedAt: nextClockStartedAt,
              livePeriod: nextLivePeriod,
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
          existingFixtures.map((f) => `${f.homeTeamId}-${f.awayTeamId}`)
        );

        // Circle Method round-robin generator
        const teamList: Array<{ teamId: number; homeVenueId: number | null } | null> = [...regs];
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
                const awayReg = regs.find((r) => r.teamId === p.away);
                return { home: p.away, away: p.home, venueId: awayReg?.homeVenueId ?? null };
              })
            );
          }
        }

        const baseDate = new Date((typeof startDate === 'string' && startDate) || season.startDate || new Date().toISOString().slice(0, 10));
        const maxExistingMw = existingFixtures.reduce((m, f) => Math.max(m, f.matchweek), 0);

        const toInsert: Array<typeof fixtures.$inferInsert> = [];
        allRounds.forEach((round, roundIdx) => {
          const mw = maxExistingMw + roundIdx + 1;
          round.forEach((pair, matchIdx) => {
            const key = `${pair.home}-${pair.away}`;
            if (!existingPairKeys.has(key)) {
              const d = new Date(baseDate);
              d.setDate(d.getDate() + roundIdx * 7 + (matchIdx % 2));
              toInsert.push({
                seasonId: sId,
                matchweek: mw,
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

        if (toInsert.length === 0) {
          res.status(409).json({ error: 'All round-robin pairings already exist for this season.' });
          return;
        }

        const { insertedCount, notif } = await db.transaction(async (tx) => {
          const inserted = await tx.insert(fixtures).values(toInsert).returning();
          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'GENERATE_FIXTURES',
            entityType: 'season',
            entityId: String(sId),
            summary: `Generated ${inserted.length} ${season.competitionFormat.replace(/_/g, ' ')} fixtures for ${season.name}.`,
          });
          const n = await dispatchNotification(tx, {
            type: 'new_fixture',
            title: `${season.name} Schedule Released`,
            message: `${inserted.length} new fixtures generated for ${season.name}.`,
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

        const isConfirm = action === 'confirm';
        const isLiveUpdate = action === 'live';
        const matchTeams = await db
          .select()
          .from(teams)
          .where(inArray(teams.id, [fx.homeTeamId, fx.awayTeamId]));
        const homeTeam = matchTeams.find((t) => t.id === fx.homeTeamId);
        const awayTeam = matchTeams.find((t) => t.id === fx.awayTeamId);

        const validEventTypes = ['goal', 'own_goal', 'penalty_goal', 'penalty_missed', 'yellow_card', 'red_card', 'substitution'];
        const cleanEvents = Array.isArray(events)
          ? events
              .filter((e) => e && validEventTypes.includes(String(e.eventType)) && Number(e.teamId) > 0)
              .map((e) => ({
                fixtureId: fId,
                teamId: Number(e.teamId),
                playerId: Number(e.playerId) > 0 ? Number(e.playerId) : null,
                playerName: typeof e.playerName === 'string' ? e.playerName.trim() : '',
                assistPlayerId: Number(e.assistPlayerId) > 0 ? Number(e.assistPlayerId) : null,
                assistPlayerName: typeof e.assistPlayerName === 'string' ? e.assistPlayerName.trim() : '',
                eventType: String(e.eventType),
                minute: Math.min(130, Math.max(1, Number(e.minute) || 1)),
                notes: typeof e.notes === 'string' ? e.notes.trim().slice(0, 120) : '',
              }))
          : [];

        const statsJsonStr = stats && typeof stats === 'object' ? JSON.stringify(stats) : undefined;
        const lineupsJsonStr = lineups && typeof lineups === 'object' ? JSON.stringify(lineups) : undefined;
        const commentaryJsonStr = Array.isArray(commentary)
          ? JSON.stringify(
              commentary
                .filter((c) => c && typeof c.text === 'string' && c.text.trim())
                .slice(0, 120)
                .map((c, idx) => ({
                  id: typeof c.id === 'string' && c.id ? c.id : `c-${idx + 1}`,
                  minute: Math.min(130, Math.max(0, Number(c.minute) || 1)),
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

          const wasAlreadyConfirmed = existingRes?.status === 'confirmed';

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
              statsJson: statsJsonStr ?? '{}',
              lineupsJson: lineupsJsonStr ?? '{}',
              commentaryJson: commentaryJsonStr ?? '[]',
              motmPlayerId: Number(motmPlayerId) > 0 ? Number(motmPlayerId) : null,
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
                ...(statsJsonStr !== undefined ? { statsJson: statsJsonStr } : {}),
                ...(lineupsJsonStr !== undefined ? { lineupsJson: lineupsJsonStr } : {}),
                ...(commentaryJsonStr !== undefined ? { commentaryJson: commentaryJsonStr } : {}),
                motmPlayerId: Number(motmPlayerId) > 0 ? Number(motmPlayerId) : null,
                status: isConfirm ? 'confirmed' : 'draft',
                confirmedByUserId: isConfirm ? user.id : existingRes?.confirmedByUserId ?? null,
                confirmedAt: isConfirm ? new Date() : existingRes?.confirmedAt ?? null,
                updatedAt: new Date(),
              },
            });

          await tx.delete(matchEvents).where(eq(matchEvents.fixtureId, fId));
          if (cleanEvents.length > 0) {
            await tx.insert(matchEvents).values(cleanEvents);
          }

          let notif = null;
          if (isLiveUpdate) {
            const nextPeriod =
              typeof livePeriod === 'string' && livePeriod
                ? livePeriod.slice(0, 40)
                : fx.livePeriod || '1st Half';
            const computedCurrent = computeLiveMinute(fx) ?? 1;
            const targetBaseMin =
              liveMinute !== undefined && liveMinute !== '' && liveMinute !== null
                ? Math.max(0, Math.min(130, Number(liveMinute) || 1))
                : computedCurrent;
            const clockShouldRun =
              nextPeriod !== 'Half Time' &&
              nextPeriod !== 'Full Time' &&
              req.body?.clockRunning !== false;

            await tx
              .update(fixtures)
              .set({
                status: 'live',
                homeScore: hg,
                awayScore: ag,
                liveMinute: targetBaseMin,
                liveBaseMinute: targetBaseMin,
                liveClockStartedAt: clockShouldRun ? new Date() : null,
                livePeriod: nextPeriod,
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
              summary: `Updated live match ${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'} (${targetBaseMin}').`,
            });
          } else if (isConfirm) {
            await tx
              .update(fixtures)
              .set({
                status: 'full_time',
                homeScore: hg,
                awayScore: ag,
                liveMinute: 90,
                liveBaseMinute: 90,
                liveClockStartedAt: null,
                livePeriod: 'Finished',
                updatedAt: new Date(),
              })
              .where(eq(fixtures.id, fId));

            await recalculateSeasonStandingsAndPlayers(tx, fx.seasonId);

            await tx.insert(adminActivityLogs).values({
              userId: user.id,
              actorEmail: user.email,
              actorRole: user.roleName,
              action: wasAlreadyConfirmed ? 'CORRECT_RESULT' : 'CONFIRM_RESULT',
              entityType: 'fixture',
              entityId: String(fId),
              summary: `${wasAlreadyConfirmed ? 'Corrected' : 'Confirmed & published'} result: ${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'}. Standings recalculated.`,
            });

            notif = await dispatchNotification(tx, {
              type: 'published_result',
              title: `Result ${wasAlreadyConfirmed ? 'Updated' : 'Final'}: ${homeTeam?.shortName ?? 'HOME'} ${hg} - ${ag} ${awayTeam?.shortName ?? 'AWAY'}`,
              message: `${homeTeam?.name ?? 'Home'} ${hg} - ${ag} ${awayTeam?.name ?? 'Away'} (Matchday ${fx.matchweek}). League standings updated.`,
              linkUrl: `/match/${fId}`,
              seasonId: fx.seasonId,
              isImportant: true,
            });
          } else {
            await tx.insert(adminActivityLogs).values({
              userId: user.id,
              actorEmail: user.email,
              actorRole: user.roleName,
              action: 'SAVE_RESULT_DRAFT',
              entityType: 'fixture',
              entityId: String(fId),
              summary: `Saved draft result (${hg}-${ag}) for ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'}.`,
            });
          }

          return { notif };
        });

        broadcastSyncEvent('sync', {
          scope: isConfirm ? 'results_standings' : isLiveUpdate ? 'live_match' : 'results_draft',
          fixtureId: fId,
          seasonId: fx.seasonId,
        });

        if (txOutcome.notif) {
          void sendWebPushBroadcast(txOutcome.notif);
        }

        res.json({ saved: true, confirmed: isConfirm, live: isLiveUpdate });
      } catch (err) {
        console.error('Save result error:', err);
        res.status(500).json({ error: 'Failed to save match result.' });
      }
    }
  );

  // --- ADMIN QUICK LIVE MATCH CLOCK & LIVE EVENT UPDATES ---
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

        const body = req.body ?? {};
        const actionType = String(body.actionType || '').trim();
        const allowedActions = [
          'kickoff',
          'halftime',
          'second_half',
          'end_match',
          'pause',
          'resume',
          'quick_event',
        ];
        if (!allowedActions.includes(actionType)) {
          res.status(400).json({ error: 'Unsupported live match action.' });
          return;
        }

        const matchTeams = await db
          .select()
          .from(teams)
          .where(inArray(teams.id, [fx.homeTeamId, fx.awayTeamId]));
        const homeTeam = matchTeams.find((t) => t.id === fx.homeTeamId);
        const awayTeam = matchTeams.find((t) => t.id === fx.awayTeamId);

        const currentMinute = computeLiveMinute(fx) ?? 1;
        const currHome = fx.homeScore ?? 0;
        const currAway = fx.awayScore ?? 0;

        const outcome = await db.transaction(async (tx) => {
          const [existingRes] = await tx
            .select()
            .from(matchResults)
            .where(eq(matchResults.fixtureId, fId))
            .limit(1);

          let existingComm: Array<{ id: string; minute: number; type: string; text: string }> = [];
          try {
            const parsed = JSON.parse(existingRes?.commentaryJson || '[]');
            if (Array.isArray(parsed)) existingComm = parsed;
          } catch {
            existingComm = [];
          }

          let nextHomeGoals = currHome;
          let nextAwayGoals = currAway;
          let nextMinute = currentMinute;
          let nextPeriod = fx.livePeriod || '1st Half';
          let nextClockStartedAt: Date | null = fx.liveClockStartedAt;
          let halfTimeHome = existingRes?.halfTimeHome ?? null;
          let halfTimeAway = existingRes?.halfTimeAway ?? null;
          let summary = '';

          if (actionType === 'kickoff') {
            nextHomeGoals = fx.homeScore ?? 0;
            nextAwayGoals = fx.awayScore ?? 0;
            nextMinute = 1;
            nextPeriod = '1st Half';
            nextClockStartedAt = new Date();
            existingComm = [
              {
                id: `ko-${Date.now()}`,
                minute: 1,
                type: 'kickoff',
                text: `Kick-off! ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} is underway.`,
              },
              ...existingComm,
            ];
            summary = `Started live match ${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'}.`;
          } else if (actionType === 'halftime') {
            nextMinute = Math.max(45, currentMinute);
            nextPeriod = 'Half Time';
            nextClockStartedAt = null;
            halfTimeHome = currHome;
            halfTimeAway = currAway;
            existingComm = [
              {
                id: `ht-${Date.now()}`,
                minute: 45,
                type: 'halftime',
                text: `Half-time whistle: ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Half-time paused at ${currHome}-${currAway}.`;
          } else if (actionType === 'second_half') {
            nextMinute = 46;
            nextPeriod = '2nd Half';
            nextClockStartedAt = new Date();
            if (halfTimeHome === null) halfTimeHome = currHome;
            if (halfTimeAway === null) halfTimeAway = currAway;
            existingComm = [
              {
                id: `sh-${Date.now()}`,
                minute: 46,
                type: 'kickoff',
                text: `Second half underway! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Started 2nd half (46').`;
          } else if (actionType === 'end_match') {
            nextMinute = Math.max(90, currentMinute);
            nextPeriod = 'Finished';
            nextClockStartedAt = null;
            if (halfTimeHome === null) halfTimeHome = currHome;
            if (halfTimeAway === null) halfTimeAway = currAway;
            existingComm = [
              {
                id: `ft-${Date.now()}`,
                minute: Math.max(90, currentMinute),
                type: 'fulltime',
                text: `Full-time whistle! ${homeTeam?.shortName ?? 'HOME'} ${currHome} - ${currAway} ${awayTeam?.shortName ?? 'AWAY'}.`,
              },
              ...existingComm,
            ];
            summary = `Ended 2nd half & confirmed Full Time: ${homeTeam?.name ?? 'Home'} ${currHome} - ${currAway} ${awayTeam?.name ?? 'Away'}. Standings recalculated.`;
          } else if (actionType === 'pause') {
            nextMinute = currentMinute;
            nextClockStartedAt = null;
            summary = `Paused live clock at ${nextMinute}'.`;
          } else if (actionType === 'resume') {
            nextMinute = currentMinute;
            if (nextPeriod === 'Half Time') nextPeriod = nextMinute >= 46 ? '2nd Half' : '1st Half';
            nextClockStartedAt = new Date();
            summary = `Resumed live clock from ${nextMinute}'.`;
          } else if (actionType === 'quick_event') {
            const evMinute =
              body.minute !== undefined && body.minute !== '' && body.minute !== null
                ? Math.max(1, Math.min(130, Number(body.minute) || currentMinute))
                : Math.max(1, currentMinute);
            const evType = String(body.eventType || 'commentary');
            const evTeamId = Number(body.teamId) || fx.homeTeamId;
            const playerId = Number(body.playerId) > 0 ? Number(body.playerId) : null;
            const playerName = typeof body.playerName === 'string' ? body.playerName.trim().slice(0, 120) : '';
            const assistPlayerName =
              typeof body.assistPlayerName === 'string' ? body.assistPlayerName.trim().slice(0, 120) : '';
            const commentText =
              typeof body.commentaryText === 'string' ? body.commentaryText.trim().slice(0, 400) : '';

            const validEventTypes = [
              'goal',
              'own_goal',
              'penalty_goal',
              'penalty_missed',
              'yellow_card',
              'red_card',
              'substitution',
            ];
            if (validEventTypes.includes(evType)) {
              await tx.insert(matchEvents).values({
                fixtureId: fId,
                teamId: evTeamId,
                playerId,
                playerName,
                assistPlayerName,
                eventType: evType,
                minute: evMinute,
                notes: '',
              });

              if (evType === 'goal' || evType === 'penalty_goal') {
                if (evTeamId === fx.homeTeamId) nextHomeGoals += 1;
                else if (evTeamId === fx.awayTeamId) nextAwayGoals += 1;
              } else if (evType === 'own_goal') {
                if (evTeamId === fx.homeTeamId) nextAwayGoals += 1;
                else if (evTeamId === fx.awayTeamId) nextHomeGoals += 1;
              }
            }

            const teamLabel =
              evTeamId === fx.homeTeamId ? homeTeam?.shortName ?? 'HOME' : awayTeam?.shortName ?? 'AWAY';
            const autoText =
              commentText ||
              (evType === 'goal' || evType === 'penalty_goal' || evType === 'own_goal'
                ? `GOAL! ${playerName || teamLabel} (${evMinute}') — ${homeTeam?.shortName ?? 'HOME'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.shortName ?? 'AWAY'}.`
                : evType === 'penalty_missed'
                  ? `PENALTY MISSED! ${playerName || teamLabel} (${teamLabel}) fails to convert from the spot (${evMinute}').`
                  : evType === 'yellow_card' || evType === 'red_card'
                    ? `${evType === 'red_card' ? 'Red' : 'Yellow'} card shown to ${playerName || teamLabel} (${teamLabel}).`
                    : evType === 'substitution'
                      ? `Substitution [${teamLabel}]: ${playerName || 'Sub On'} replaces ${assistPlayerName || 'Starter'}.`
                      : '');

            if (autoText) {
              const commType =
                evType === 'goal' || evType === 'penalty_goal' || evType === 'own_goal'
                  ? 'goal'
                  : evType === 'penalty_missed'
                    ? 'chance'
                    : evType === 'yellow_card' || evType === 'red_card'
                      ? 'card'
                      : evType === 'substitution'
                        ? 'sub'
                        : 'info';
              existingComm = [
                {
                  id: `live-${Date.now()}`,
                  minute: evMinute,
                  type: commType,
                  text: autoText,
                },
                ...existingComm,
              ].slice(0, 120);
            }

            if (fx.status !== 'live') {
              nextPeriod = evMinute > 45 ? '2nd Half' : '1st Half';
              nextClockStartedAt = new Date();
              nextMinute = evMinute;
            }
            summary = `Live update (${evMinute}'): ${autoText || evType}`;
          }

          const isEndMatch = actionType === 'end_match';

          await tx
            .update(fixtures)
            .set({
              status: isEndMatch ? 'full_time' : 'live',
              homeScore: nextHomeGoals,
              awayScore: nextAwayGoals,
              liveMinute: nextMinute,
              liveBaseMinute: nextMinute,
              liveClockStartedAt: isEndMatch ? null : nextClockStartedAt,
              livePeriod: nextPeriod,
              updatedAt: new Date(),
            })
            .where(eq(fixtures.id, fId));

          await tx
            .insert(matchResults)
            .values({
              fixtureId: fId,
              homeGoals: nextHomeGoals,
              awayGoals: nextAwayGoals,
              halfTimeHome,
              halfTimeAway,
              commentaryJson: JSON.stringify(existingComm),
              status: isEndMatch ? 'confirmed' : 'draft',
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
                commentaryJson: JSON.stringify(existingComm),
                status: isEndMatch ? 'confirmed' : 'draft',
                ...(isEndMatch ? { confirmedByUserId: user.id, confirmedAt: new Date() } : {}),
                updatedAt: new Date(),
              },
            });

          if (isEndMatch) {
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

          const notif =
            actionType === 'kickoff'
              ? await dispatchNotification(tx, {
                  type: 'fixture_change',
                  title: `LIVE Kick-off: ${homeTeam?.shortName ?? 'HOME'} vs ${awayTeam?.shortName ?? 'AWAY'}`,
                  message: `${homeTeam?.name ?? 'Home'} vs ${awayTeam?.name ?? 'Away'} has kicked off! Follow live scores and updates.`,
                  linkUrl: `/match/${fId}`,
                  seasonId: fx.seasonId,
                })
              : isEndMatch
                ? await dispatchNotification(tx, {
                    type: 'published_result',
                    title: `Full Time: ${homeTeam?.shortName ?? 'HOME'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.shortName ?? 'AWAY'}`,
                    message: `${homeTeam?.name ?? 'Home'} ${nextHomeGoals} - ${nextAwayGoals} ${awayTeam?.name ?? 'Away'} (Matchday ${fx.matchweek}). Standings updated.`,
                    linkUrl: `/match/${fId}`,
                    seasonId: fx.seasonId,
                    isImportant: true,
                  })
                : null;

          return { notif, nextMinute, nextPeriod, nextHomeGoals, nextAwayGoals, isEndMatch };
        });

        broadcastSyncEvent('sync', {
          scope: outcome.isEndMatch ? 'results_standings' : 'live_match',
          fixtureId: fId,
          seasonId: fx.seasonId,
        });
        if (outcome.notif) {
          void sendWebPushBroadcast(outcome.notif);
        }

        res.json({ ok: true, ...outcome });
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
        res.json({
          seasons: allSeasons.map((s) => ({
            ...s,
            registeredTeamIds: allRegs.filter((r) => r.seasonId === s.id).map((r) => r.teamId),
          })),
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
          pointsWin,
          pointsDraw,
          pointsLoss,
          tieBreakerOrder,
          description,
          teamIds,
        } = req.body ?? {};

        if (!name || typeof name !== 'string' || !startDate || !endDate) {
          res.status(400).json({ error: 'Season name, start date, and end date are required.' });
          return;
        }

        const slug = `${slugify(name)}-${Date.now().toString(36).slice(-4)}`;
        const allowedFormats = ['round_robin_single', 'round_robin_double', 'group_knockout'];
        const format = allowedFormats.includes(String(competitionFormat))
          ? String(competitionFormat)
          : 'round_robin_double';
        const nextStatus = ['upcoming', 'active'].includes(String(status)) ? String(status) : 'upcoming';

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

          if (Array.isArray(teamIds) && teamIds.length > 0) {
            const validIds = teamIds.map(Number).filter((id) => Number.isInteger(id) && id > 0);
            if (validIds.length > 0) {
              await tx.insert(teamRegistrations).values(
                validIds.map((tid) => ({ seasonId: season.id, teamId: tid, status: 'approved' }))
              );
              await recalculateSeasonStandingsAndPlayers(tx, season.id);
            }
          }

          await tx.insert(adminActivityLogs).values({
            userId: user.id,
            actorEmail: user.email,
            actorRole: user.roleName,
            action: 'CREATE_SEASON',
            entityType: 'season',
            entityId: String(season.id),
            summary: `Created new season "${season.name}" (${season.competitionFormat}, status: ${season.status}).`,
          });

          const n = await dispatchNotification(tx, {
            type: 'new_season',
            title: `New Season Announced: ${season.name}`,
            message: `${season.name} is now ${season.status}. Previous season archives remain preserved.`,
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
        res.status(500).json({ error: 'Failed to create season.' });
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
            summary: `Updated season ${row.name} (status: ${row.status}, points: ${row.pointsWin}/${row.pointsDraw}/${row.pointsLoss}).`,
          });

          return row;
        });

        broadcastSyncEvent('sync', { scope: 'seasons', action: 'updated', seasonId });
        res.json({ season: updated });
      } catch (err) {
        console.error('Update season error:', err);
        res.status(500).json({ error: 'Failed to update season.' });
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
              linkUrl: '/news',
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
        const cleanImg = body.imageUrl !== undefined ? sanitizeImageInput(body.imageUrl) : existing.imageUrl;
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
              linkUrl: '/news',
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

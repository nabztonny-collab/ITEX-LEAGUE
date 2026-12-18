import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
  competitionGroups,
  fixtures,
  matchEvents,
  matchResults,
  players,
  seasonStandings,
  seasons,
  teamRegistrations,
  teams,
} from '../db/schema.ts';
import type { db as dbInstance } from '../db/index.ts';
import type { GroupTablePayload, LiveTeamMatchTag, StandingRow } from '../types/league.ts';
import { formatMatchMinuteDisplay } from '../utils/matchHelpers.ts';

type DbLike = typeof dbInstance | Parameters<Parameters<typeof dbInstance.transaction>[0]>[0];

interface TeamStandingCalc {
  teamId: number;
  teamName: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  goalsFor: number;
  goalsAgainst: number;
  goalDifference: number;
  points: number;
  cleanSheets: number;
  winStreak: number;
  bestWinStreak: number;
  formList: Array<'W' | 'D' | 'L'>;
}

interface H2HRecord {
  homeTeamId: number;
  awayTeamId: number;
  homeGoals: number;
  awayGoals: number;
}

function computeServerLiveDisplay(fx: {
  status: string;
  liveMinute: number | null;
  liveBaseMinute: number | null;
  liveClockStartedAt: Date | null;
  livePeriod: string;
  addedTimeFirstHalf: number;
  addedTimeSecondHalf: number;
  halfDurationMinutes: number;
}): string {
  if (fx.status !== 'live') return '';
  if (fx.livePeriod === 'Half Time') return 'HT';
  const halfDur = Math.max(5, Math.min(60, fx.halfDurationMinutes || 45));
  const fullDur = halfDur * 2;
  const base = fx.liveBaseMinute ?? fx.liveMinute ?? 1;
  let min = base;
  if (fx.liveClockStartedAt) {
    const elapsed = Math.max(0, Math.floor((Date.now() - new Date(fx.liveClockStartedAt).getTime()) / 60000));
    const raw = base + elapsed;
    if (fx.livePeriod === '1st Half') {
      const cap = halfDur + Math.max(0, fx.addedTimeFirstHalf || 0);
      min = fx.addedTimeFirstHalf ? Math.min(cap, raw) : Math.min(halfDur + 15, raw);
    } else if (fx.livePeriod === '2nd Half' || fx.livePeriod === 'Added Time') {
      const cap = fullDur + Math.max(0, fx.addedTimeSecondHalf || 0);
      min = fx.addedTimeSecondHalf ? Math.min(cap, raw) : Math.min(fullDur + 40, raw);
    } else {
      min = Math.min(fullDur + 40, raw);
    }
  }
  return formatMatchMinuteDisplay(
    min,
    fx.livePeriod,
    fx.addedTimeFirstHalf || 0,
    fx.addedTimeSecondHalf || 0,
    halfDur
  );
}

function sortStandingsEntries<
  T extends {
    teamId: number;
    teamName: string;
    points: number;
    goalDifference: number;
    goalsFor: number;
    won: number;
  }
>(
  entries: T[],
  season: { pointsWin: number; pointsDraw: number; tieBreakerOrder: string },
  h2hRecords: H2HRecord[]
): T[] {
  const tieBreakers = (season.tieBreakerOrder || 'goal_diff,goals_for,head_to_head,wins')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  function compareH2H(aId: number, bId: number): number {
    let aPts = 0;
    let bPts = 0;
    let aGd = 0;
    let bGd = 0;
    for (const r of h2hRecords) {
      if (r.homeTeamId === aId && r.awayTeamId === bId) {
        aGd += r.homeGoals - r.awayGoals;
        bGd += r.awayGoals - r.homeGoals;
        if (r.homeGoals > r.awayGoals) aPts += season.pointsWin;
        else if (r.homeGoals < r.awayGoals) bPts += season.pointsWin;
        else {
          aPts += season.pointsDraw;
          bPts += season.pointsDraw;
        }
      } else if (r.homeTeamId === bId && r.awayTeamId === aId) {
        bGd += r.homeGoals - r.awayGoals;
        aGd += r.awayGoals - r.homeGoals;
        if (r.homeGoals > r.awayGoals) bPts += season.pointsWin;
        else if (r.homeGoals < r.awayGoals) aPts += season.pointsWin;
        else {
          aPts += season.pointsDraw;
          bPts += season.pointsDraw;
        }
      }
    }
    if (bPts !== aPts) return bPts - aPts;
    return bGd - aGd;
  }

  return [...entries].sort((a, b) => {
    if (b.points !== a.points) return b.points - a.points;

    for (const tb of tieBreakers) {
      if (tb === 'goal_diff' && b.goalDifference !== a.goalDifference) {
        return b.goalDifference - a.goalDifference;
      }
      if (tb === 'goals_for' && b.goalsFor !== a.goalsFor) {
        return b.goalsFor - a.goalsFor;
      }
      if (tb === 'head_to_head') {
        const h2hDiff = compareH2H(a.teamId, b.teamId);
        if (h2hDiff !== 0) return h2hDiff;
      }
      if (tb === 'wins' && b.won !== a.won) {
        return b.won - a.won;
      }
    }

    if (b.goalDifference !== a.goalDifference) return b.goalDifference - a.goalDifference;
    if (b.goalsFor !== a.goalsFor) return b.goalsFor - a.goalsFor;
    return a.teamName.localeCompare(b.teamName);
  });
}

export async function recalculateSeasonStandingsAndPlayers(tx: DbLike, seasonId: number) {
  const [season] = await tx.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
  if (!season) {
    throw new Error(`Season ${seasonId} not found`);
  }

  const registrations = await tx
    .select({
      teamId: teamRegistrations.teamId,
      teamName: teams.name,
      status: teamRegistrations.status,
    })
    .from(teamRegistrations)
    .innerJoin(teams, eq(teamRegistrations.teamId, teams.id))
    .where(eq(teamRegistrations.seasonId, seasonId));

  const activeRegs = registrations.filter((r) => r.status !== 'withdrawn');

  const statsMap = new Map<number, TeamStandingCalc>();
  for (const r of activeRegs) {
    statsMap.set(r.teamId, {
      teamId: r.teamId,
      teamName: r.teamName,
      played: 0,
      won: 0,
      drawn: 0,
      lost: 0,
      goalsFor: 0,
      goalsAgainst: 0,
      goalDifference: 0,
      points: 0,
      cleanSheets: 0,
      winStreak: 0,
      bestWinStreak: 0,
      formList: [],
    });
  }

  const isLeagueStandingsEnabled =
    season.competitionType !== 'knockout' && season.competitionType !== 'friendly';

  // Fetch all full_time fixtures for the season ordered chronologically
  const completedFixtures = await tx
    .select({
      id: fixtures.id,
      stage: fixtures.stage,
      homeTeamId: fixtures.homeTeamId,
      awayTeamId: fixtures.awayTeamId,
      homeScore: fixtures.homeScore,
      awayScore: fixtures.awayScore,
      matchDate: fixtures.matchDate,
      kickoffTime: fixtures.kickoffTime,
      resultStatus: matchResults.status,
      resultHomeGoals: matchResults.homeGoals,
      resultAwayGoals: matchResults.awayGoals,
    })
    .from(fixtures)
    .leftJoin(matchResults, eq(matchResults.fixtureId, fixtures.id))
    .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'full_time')))
    .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime), asc(fixtures.id));

  // STRICT RULE: Main league table ONLY counts confirmed 'matchday' fixtures (never knockouts, friendlies, or group_stage)
  const confirmedMatches = isLeagueStandingsEnabled
    ? completedFixtures.filter((m) => {
        if (!m.homeTeamId || !m.awayTeamId) return false;
        const fxStage = (m.stage || 'matchday').trim();
        if (fxStage !== 'matchday') return false;
        if (m.resultStatus === 'draft') return false;
        return m.resultHomeGoals !== null || (m.homeScore !== null && m.awayScore !== null);
      })
    : [];

  const h2hRecords: H2HRecord[] = [];

  for (const m of confirmedMatches) {
    if (!m.homeTeamId || !m.awayTeamId) continue;
    const hg = m.resultHomeGoals ?? m.homeScore ?? 0;
    const ag = m.resultAwayGoals ?? m.awayScore ?? 0;

    h2hRecords.push({ homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, homeGoals: hg, awayGoals: ag });

    const home = statsMap.get(m.homeTeamId);
    const away = statsMap.get(m.awayTeamId);

    if (home) {
      home.played += 1;
      home.goalsFor += hg;
      home.goalsAgainst += ag;
      if (ag === 0) home.cleanSheets += 1;
      if (hg > ag) {
        home.won += 1;
        home.points += season.pointsWin;
        home.winStreak += 1;
        if (home.winStreak > home.bestWinStreak) home.bestWinStreak = home.winStreak;
        home.formList.push('W');
      } else if (hg === ag) {
        home.drawn += 1;
        home.points += season.pointsDraw;
        home.winStreak = 0;
        home.formList.push('D');
      } else {
        home.lost += 1;
        home.points += season.pointsLoss;
        home.winStreak = 0;
        home.formList.push('L');
      }
      home.goalDifference = home.goalsFor - home.goalsAgainst;
    }

    if (away) {
      away.played += 1;
      away.goalsFor += ag;
      away.goalsAgainst += hg;
      if (hg === 0) away.cleanSheets += 1;
      if (ag > hg) {
        away.won += 1;
        away.points += season.pointsWin;
        away.winStreak += 1;
        if (away.winStreak > away.bestWinStreak) away.bestWinStreak = away.winStreak;
        away.formList.push('W');
      } else if (ag === hg) {
        away.drawn += 1;
        away.points += season.pointsDraw;
        away.winStreak = 0;
        away.formList.push('D');
      } else {
        away.lost += 1;
        away.points += season.pointsLoss;
        away.winStreak = 0;
        away.formList.push('L');
      }
      away.goalDifference = away.goalsFor - away.goalsAgainst;
    }
  }

  const sorted = sortStandingsEntries(Array.from(statsMap.values()), season, h2hRecords);

  // Replace standings rows for this season atomically
  await tx.delete(seasonStandings).where(eq(seasonStandings.seasonId, seasonId));

  if (sorted.length > 0) {
    await tx.insert(seasonStandings).values(
      sorted.map((item, idx) => ({
        seasonId,
        teamId: item.teamId,
        position: idx + 1,
        played: item.played,
        won: item.won,
        drawn: item.drawn,
        lost: item.lost,
        goalsFor: item.goalsFor,
        goalsAgainst: item.goalsAgainst,
        goalDifference: item.goalDifference,
        points: item.points,
        cleanSheets: item.cleanSheets,
        winStreak: item.winStreak,
        bestWinStreak: item.bestWinStreak,
        form: item.formList.slice(-5).join(','),
        updatedAt: new Date(),
      }))
    );
  }

  // Synchronize player aggregates for teams in the season
  const teamIds = activeRegs.map((r) => r.teamId);
  if (teamIds.length > 0) {
    const teamPlayers = await tx
      .select({ id: players.id, teamId: players.teamId })
      .from(players)
      .where(inArray(players.teamId, teamIds));

    if (teamPlayers.length > 0) {
      const playerIds = teamPlayers.map((p) => p.id);
      const events = await tx
        .select({
          playerId: matchEvents.playerId,
          assistPlayerId: matchEvents.assistPlayerId,
          eventType: matchEvents.eventType,
        })
        .from(matchEvents)
        .innerJoin(fixtures, eq(matchEvents.fixtureId, fixtures.id))
        .where(inArray(fixtures.status, ['full_time', 'live']));

      const motmRows = await tx
        .select({ motmPlayerId: matchResults.motmPlayerId })
        .from(matchResults)
        .where(eq(matchResults.status, 'confirmed'));

      const playerAgg = new Map<
        number,
        { goals: number; assists: number; yellowCards: number; redCards: number; motmAwards: number }
      >();

      for (const pid of playerIds) {
        playerAgg.set(pid, { goals: 0, assists: 0, yellowCards: 0, redCards: 0, motmAwards: 0 });
      }

      for (const ev of events) {
        if (ev.playerId && playerAgg.has(ev.playerId)) {
          const agg = playerAgg.get(ev.playerId)!;
          if (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') agg.goals += 1;
          else if (ev.eventType === 'yellow_card') agg.yellowCards += 1;
          else if (ev.eventType === 'second_yellow') {
            agg.yellowCards += 1;
            agg.redCards += 1;
          } else if (ev.eventType === 'red_card') agg.redCards += 1;
        }
        if (ev.assistPlayerId && playerAgg.has(ev.assistPlayerId)) {
          const agg = playerAgg.get(ev.assistPlayerId)!;
          if (ev.eventType === 'goal' || ev.eventType === 'penalty_goal') agg.assists += 1;
        }
      }

      for (const mr of motmRows) {
        if (mr.motmPlayerId && playerAgg.has(mr.motmPlayerId)) {
          playerAgg.get(mr.motmPlayerId)!.motmAwards += 1;
        }
      }

      for (const [pid, agg] of playerAgg.entries()) {
        await tx
          .update(players)
          .set({
            goals: agg.goals,
            assists: agg.assists,
            yellowCards: agg.yellowCards,
            redCards: agg.redCards,
            motmAwards: agg.motmAwards,
            updatedAt: new Date(),
          })
          .where(eq(players.id, pid));
      }
    }
  }

  void sql;
  return sorted;
}

/**
 * Returns season league standings with live matchday fixtures integrated concurrently,
 * plus green/red/grey live score + minute tags on currently playing teams.
 */
export async function getEffectiveSeasonStandingsWithLive(
  dbLike: DbLike,
  seasonId: number
): Promise<{
  standings: StandingRow[];
  hasLiveAdjustments: boolean;
  showMainLeagueTable: boolean;
}> {
  const [season] = await dbLike.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
  if (!season) {
    return { standings: [], hasLiveAdjustments: false, showMainLeagueTable: true };
  }

  const showMainLeagueTable =
    season.competitionType !== 'knockout' &&
    season.competitionType !== 'friendly' &&
    season.competitionType !== 'cup_groups_knockout' &&
    season.competitionFormat !== 'knockout_bracket' &&
    season.competitionFormat !== 'friendly_series' &&
    season.competitionFormat !== 'group_knockout';

  const baseRows = await dbLike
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

  const liveFixtures = await dbLike
    .select()
    .from(fixtures)
    .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'live')));

  const liveLeagueMatches = showMainLeagueTable
    ? liveFixtures.filter((f) => (f.stage || 'matchday') === 'matchday' && f.homeTeamId && f.awayTeamId)
    : [];

  if (liveLeagueMatches.length === 0) {
    return {
      standings: baseRows.map((r) => ({ ...r, liveTag: null })),
      hasLiveAdjustments: false,
      showMainLeagueTable,
    };
  }

  const teamShortMap = new Map(baseRows.map((r) => [r.teamId, r.shortName]));
  const rowMap = new Map<number, StandingRow>(
    baseRows.map((r) => [r.teamId, { ...r, liveTag: null }])
  );

  // Also load confirmed matchday H2H records if tie-breaking involves H2H
  const h2hRecords: H2HRecord[] = [];
  if ((season.tieBreakerOrder || '').includes('head_to_head')) {
    const completed = await dbLike
      .select({
        stage: fixtures.stage,
        homeTeamId: fixtures.homeTeamId,
        awayTeamId: fixtures.awayTeamId,
        homeScore: fixtures.homeScore,
        awayScore: fixtures.awayScore,
        resultStatus: matchResults.status,
        resultHomeGoals: matchResults.homeGoals,
        resultAwayGoals: matchResults.awayGoals,
      })
      .from(fixtures)
      .leftJoin(matchResults, eq(matchResults.fixtureId, fixtures.id))
      .where(and(eq(fixtures.seasonId, seasonId), eq(fixtures.status, 'full_time')));

    for (const m of completed) {
      if (!m.homeTeamId || !m.awayTeamId) continue;
      if ((m.stage || 'matchday') !== 'matchday' || m.resultStatus === 'draft') continue;
      h2hRecords.push({
        homeTeamId: m.homeTeamId,
        awayTeamId: m.awayTeamId,
        homeGoals: m.resultHomeGoals ?? m.homeScore ?? 0,
        awayGoals: m.resultAwayGoals ?? m.awayScore ?? 0,
      });
    }
  }

  for (const fx of liveLeagueMatches) {
    if (!fx.homeTeamId || !fx.awayTeamId) continue;
    const hg = fx.homeScore ?? 0;
    const ag = fx.awayScore ?? 0;
    const minuteDisplay = computeServerLiveDisplay(fx);

    h2hRecords.push({
      homeTeamId: fx.homeTeamId,
      awayTeamId: fx.awayTeamId,
      homeGoals: hg,
      awayGoals: ag,
    });

    const homeRow = rowMap.get(fx.homeTeamId);
    const awayRow = rowMap.get(fx.awayTeamId);
    const homeOutcome: LiveTeamMatchTag['outcome'] =
      hg > ag ? 'winning' : hg < ag ? 'losing' : 'drawing';
    const awayOutcome: LiveTeamMatchTag['outcome'] =
      ag > hg ? 'winning' : ag < hg ? 'losing' : 'drawing';

    if (homeRow) {
      homeRow.played += 1;
      homeRow.goalsFor += hg;
      homeRow.goalsAgainst += ag;
      homeRow.goalDifference = homeRow.goalsFor - homeRow.goalsAgainst;
      if (ag === 0) {
        homeRow.cleanSheets = (homeRow.cleanSheets ?? 0) + 1;
      }
      if (hg > ag) {
        homeRow.won += 1;
        homeRow.points += season.pointsWin;
        homeRow.winStreak = (homeRow.winStreak ?? 0) + 1;
        homeRow.bestWinStreak = Math.max(homeRow.bestWinStreak ?? 0, homeRow.winStreak);
      } else if (hg === ag) {
        homeRow.drawn += 1;
        homeRow.points += season.pointsDraw;
        homeRow.winStreak = 0;
      } else {
        homeRow.lost += 1;
        homeRow.points += season.pointsLoss;
        homeRow.winStreak = 0;
      }
      const existingForm = homeRow.form ? homeRow.form.split(',').filter(Boolean) : [];
      existingForm.push(hg > ag ? 'W' : hg === ag ? 'D' : 'L');
      homeRow.form = existingForm.slice(-5).join(',');
      homeRow.liveTag = {
        fixtureId: fx.id,
        score: `${hg}-${ag}`,
        minuteDisplay,
        outcome: homeOutcome,
        opponentShortName: teamShortMap.get(fx.awayTeamId) || 'OPP',
        isHome: true,
      };
    }

    if (awayRow) {
      awayRow.played += 1;
      awayRow.goalsFor += ag;
      awayRow.goalsAgainst += hg;
      awayRow.goalDifference = awayRow.goalsFor - awayRow.goalsAgainst;
      if (hg === 0) {
        awayRow.cleanSheets = (awayRow.cleanSheets ?? 0) + 1;
      }
      if (ag > hg) {
        awayRow.won += 1;
        awayRow.points += season.pointsWin;
        awayRow.winStreak = (awayRow.winStreak ?? 0) + 1;
        awayRow.bestWinStreak = Math.max(awayRow.bestWinStreak ?? 0, awayRow.winStreak);
      } else if (ag === hg) {
        awayRow.drawn += 1;
        awayRow.points += season.pointsDraw;
        awayRow.winStreak = 0;
      } else {
        awayRow.lost += 1;
        awayRow.points += season.pointsLoss;
        awayRow.winStreak = 0;
      }
      const existingForm = awayRow.form ? awayRow.form.split(',').filter(Boolean) : [];
      existingForm.push(ag > hg ? 'W' : ag === hg ? 'D' : 'L');
      awayRow.form = existingForm.slice(-5).join(',');
      awayRow.liveTag = {
        fixtureId: fx.id,
        score: `${ag}-${hg}`,
        minuteDisplay,
        outcome: awayOutcome,
        opponentShortName: teamShortMap.get(fx.homeTeamId) || 'OPP',
        isHome: false,
      };
    }
  }

  const ranked = sortStandingsEntries(Array.from(rowMap.values()), season, h2hRecords).map(
    (row, idx) => ({
      ...row,
      position: idx + 1,
    })
  );

  return {
    standings: ranked,
    hasLiveAdjustments: true,
    showMainLeagueTable,
  };
}

/**
 * Computes independent Group Stage tables for a competition/season,
 * including mathematical qualification clinch status even when matches remain.
 */
export async function getCompetitionGroupTables(
  dbLike: DbLike,
  seasonId: number
): Promise<GroupTablePayload[]> {
  const [season] = await dbLike.select().from(seasons).where(eq(seasons.id, seasonId)).limit(1);
  if (!season) return [];

  const definedGroups = await dbLike
    .select()
    .from(competitionGroups)
    .where(eq(competitionGroups.seasonId, seasonId))
    .orderBy(asc(competitionGroups.sortOrder), asc(competitionGroups.id));

  const regs = await dbLike
    .select({
      teamId: teamRegistrations.teamId,
      groupName: teamRegistrations.groupName,
      status: teamRegistrations.status,
      teamName: teams.name,
      shortName: teams.shortName,
      badgeUrl: teams.badgeUrl,
      primaryColor: teams.primaryColor,
      secondaryColor: teams.secondaryColor,
    })
    .from(teamRegistrations)
    .innerJoin(teams, eq(teamRegistrations.teamId, teams.id))
    .where(eq(teamRegistrations.seasonId, seasonId));

  const allTeams = await dbLike.select().from(teams);
  const teamMetaMap = new Map(allTeams.map((t) => [t.id, t]));

  const groupFixturesAll = await dbLike
    .select({
      id: fixtures.id,
      groupName: fixtures.groupName,
      homeTeamId: fixtures.homeTeamId,
      awayTeamId: fixtures.awayTeamId,
      homeScore: fixtures.homeScore,
      awayScore: fixtures.awayScore,
      status: fixtures.status,
      liveMinute: fixtures.liveMinute,
      liveBaseMinute: fixtures.liveBaseMinute,
      liveClockStartedAt: fixtures.liveClockStartedAt,
      livePeriod: fixtures.livePeriod,
      addedTimeFirstHalf: fixtures.addedTimeFirstHalf,
      addedTimeSecondHalf: fixtures.addedTimeSecondHalf,
      halfDurationMinutes: fixtures.halfDurationMinutes,
      matchDate: fixtures.matchDate,
      kickoffTime: fixtures.kickoffTime,
      resultStatus: matchResults.status,
      resultHomeGoals: matchResults.homeGoals,
      resultAwayGoals: matchResults.awayGoals,
    })
    .from(fixtures)
    .leftJoin(matchResults, eq(matchResults.fixtureId, fixtures.id))
    .where(
      and(
        eq(fixtures.seasonId, seasonId),
        eq(fixtures.stage, 'group_stage'),
        inArray(fixtures.status, ['scheduled', 'full_time', 'live'])
      )
    )
    .orderBy(asc(fixtures.matchDate), asc(fixtures.kickoffTime), asc(fixtures.id));

  // Build canonical list of groups
  const groupList: Array<{ id: number | null; name: string; qualifiersCount: number }> = definedGroups.map(
    (g) => ({
      id: g.id,
      name: g.name,
      qualifiersCount: g.qualifiersCount || season.qualifiersPerGroup || 2,
    })
  );
  const seenNames = new Set(groupList.map((g) => g.name.trim().toLowerCase()));

  for (const r of regs) {
    const gn = (r.groupName || '').trim();
    if (gn && !seenNames.has(gn.toLowerCase())) {
      seenNames.add(gn.toLowerCase());
      groupList.push({ id: null, name: gn, qualifiersCount: season.qualifiersPerGroup || 2 });
    }
  }
  for (const fx of groupFixturesAll) {
    const gn = (fx.groupName || '').trim();
    if (gn && !seenNames.has(gn.toLowerCase())) {
      seenNames.add(gn.toLowerCase());
      groupList.push({ id: null, name: gn, qualifiersCount: season.qualifiersPerGroup || 2 });
    }
  }

  if (groupList.length === 0) return [];

  const result: GroupTablePayload[] = [];
  const winPts = Math.max(1, season.pointsWin || 3);

  for (const grp of groupList) {
    const grpKey = grp.name.trim().toLowerCase();
    const memberIds = new Set<number>();

    for (const r of regs) {
      if (r.status !== 'withdrawn' && (r.groupName || '').trim().toLowerCase() === grpKey) {
        memberIds.add(r.teamId);
      }
    }

    const matchesInGroupAll = groupFixturesAll.filter((fx) => {
      if (!fx.homeTeamId || !fx.awayTeamId) return false;
      const fxGrp = (fx.groupName || '').trim().toLowerCase();
      if (fxGrp) return fxGrp === grpKey;
      return memberIds.has(fx.homeTeamId) && memberIds.has(fx.awayTeamId);
    });

    for (const m of matchesInGroupAll) {
      if ((m.groupName || '').trim().toLowerCase() === grpKey) {
        if (m.homeTeamId) memberIds.add(m.homeTeamId);
        if (m.awayTeamId) memberIds.add(m.awayTeamId);
      }
    }

    const relevantMatches = matchesInGroupAll.filter((fx) => {
      if (fx.status !== 'full_time' && fx.status !== 'live') return false;
      if (fx.status === 'full_time' && fx.resultStatus === 'draft') return false;
      if (fx.status === 'full_time' && fx.resultHomeGoals === null && fx.homeScore === null) return false;
      return true;
    });

    const scheduledMatches = matchesInGroupAll.filter((fx) => fx.status === 'scheduled');

    const remainingMap = new Map<number, number>();
    for (const tid of memberIds) remainingMap.set(tid, 0);
    for (const sm of scheduledMatches) {
      if (sm.homeTeamId) remainingMap.set(sm.homeTeamId, (remainingMap.get(sm.homeTeamId) ?? 0) + 1);
      if (sm.awayTeamId) remainingMap.set(sm.awayTeamId, (remainingMap.get(sm.awayTeamId) ?? 0) + 1);
    }

    const rowMap = new Map<
      number,
      StandingRow & { formList: Array<'W' | 'D' | 'L'> }
    >();

    for (const tid of memberIds) {
      const tm = teamMetaMap.get(tid);
      if (!tm) continue;
      rowMap.set(tid, {
        position: 1,
        teamId: tid,
        played: 0,
        won: 0,
        drawn: 0,
        lost: 0,
        goalsFor: 0,
        goalsAgainst: 0,
        goalDifference: 0,
        points: 0,
        cleanSheets: 0,
        winStreak: 0,
        bestWinStreak: 0,
        form: '',
        formList: [],
        teamName: tm.name,
        shortName: tm.shortName,
        badgeUrl: tm.badgeUrl,
        primaryColor: tm.primaryColor,
        secondaryColor: tm.secondaryColor,
        liveTag: null,
        remainingMatches: remainingMap.get(tid) ?? 0,
        maxPossiblePoints: 0,
        clinchedQualification: false,
        clinchedPosition: null,
        eliminated: false,
      });
    }

    const h2h: H2HRecord[] = [];

    for (const m of relevantMatches) {
      if (!m.homeTeamId || !m.awayTeamId) continue;
      const isLive = m.status === 'live';
      const hg = isLive ? m.homeScore ?? 0 : m.resultHomeGoals ?? m.homeScore ?? 0;
      const ag = isLive ? m.awayScore ?? 0 : m.resultAwayGoals ?? m.awayScore ?? 0;
      h2h.push({ homeTeamId: m.homeTeamId, awayTeamId: m.awayTeamId, homeGoals: hg, awayGoals: ag });

      const homeRow = rowMap.get(m.homeTeamId);
      const awayRow = rowMap.get(m.awayTeamId);
      const minuteDisplay = isLive ? computeServerLiveDisplay(m) : '';

      if (homeRow) {
        homeRow.played += 1;
        homeRow.goalsFor += hg;
        homeRow.goalsAgainst += ag;
        homeRow.goalDifference = homeRow.goalsFor - homeRow.goalsAgainst;
        if (ag === 0) homeRow.cleanSheets = (homeRow.cleanSheets ?? 0) + 1;
        if (hg > ag) {
          homeRow.won += 1;
          homeRow.points += season.pointsWin;
          homeRow.formList.push('W');
        } else if (hg === ag) {
          homeRow.drawn += 1;
          homeRow.points += season.pointsDraw;
          homeRow.formList.push('D');
        } else {
          homeRow.lost += 1;
          homeRow.points += season.pointsLoss;
          homeRow.formList.push('L');
        }
        if (isLive) {
          homeRow.liveTag = {
            fixtureId: m.id,
            score: `${hg}-${ag}`,
            minuteDisplay,
            outcome: hg > ag ? 'winning' : hg < ag ? 'losing' : 'drawing',
            opponentShortName: teamMetaMap.get(m.awayTeamId)?.shortName || 'OPP',
            isHome: true,
          };
        }
      }

      if (awayRow) {
        awayRow.played += 1;
        awayRow.goalsFor += ag;
        awayRow.goalsAgainst += hg;
        awayRow.goalDifference = awayRow.goalsFor - awayRow.goalsAgainst;
        if (hg === 0) awayRow.cleanSheets = (awayRow.cleanSheets ?? 0) + 1;
        if (ag > hg) {
          awayRow.won += 1;
          awayRow.points += season.pointsWin;
          awayRow.formList.push('W');
        } else if (ag === hg) {
          awayRow.drawn += 1;
          awayRow.points += season.pointsDraw;
          awayRow.formList.push('D');
        } else {
          awayRow.lost += 1;
          awayRow.points += season.pointsLoss;
          awayRow.formList.push('L');
        }
        if (isLive) {
          awayRow.liveTag = {
            fixtureId: m.id,
            score: `${ag}-${hg}`,
            minuteDisplay,
            outcome: ag > hg ? 'winning' : ag < hg ? 'losing' : 'drawing',
            opponentShortName: teamMetaMap.get(m.homeTeamId)?.shortName || 'OPP',
            isHome: false,
          };
        }
      }
    }

    const sortedBase = sortStandingsEntries(Array.from(rowMap.values()), season, h2h).map(
      ({ formList, ...rest }, idx) => {
        const rem = rest.remainingMatches ?? 0;
        return {
          ...rest,
          position: idx + 1,
          form: formList.slice(-5).join(','),
          qualifies: idx < grp.qualifiersCount,
          maxPossiblePoints: rest.points + rem * winPts,
        };
      }
    );

    const anyCompletedGroupMatch = relevantMatches.some((m) => m.status === 'full_time');
    const anyLiveGroupMatch = relevantMatches.some((m) => m.status === 'live');
    const totalGroupScheduled = scheduledMatches.length;

    const enrichedGroupRows: StandingRow[] = sortedBase.map((row) => {
      const others = sortedBase.filter((o) => o.teamId !== row.teamId);
      const maxPts = row.maxPossiblePoints ?? row.points;

      // Mathematical clinch requires at least 1 finished group match (live matches alone can still change)
      // and strictly fewer than qualifiersCount rivals able to tie/surpass current points,
      // OR all rivals have 0 remaining matches and this team cannot be displaced from top Q.
      const rivalsCanReachOrPass = others.filter((o) => (o.maxPossiblePoints ?? o.points) >= row.points).length;
      const rivalsStrictlyAhead = others.filter((o) => o.points > maxPts).length;

      let clinchedQualification = false;
      let clinchedPosition: number | null = null;

      if (anyCompletedGroupMatch && !anyLiveGroupMatch && sortedBase.length > grp.qualifiersCount) {
        const cannotFallBelowQ = rivalsCanReachOrPass < grp.qualifiersCount;
        const allFinishedCleanly =
          totalGroupScheduled === 0 &&
          row.position <= grp.qualifiersCount &&
          row.played > 0;

        if (cannotFallBelowQ || allFinishedCleanly) {
          clinchedQualification = true;
        }

        // Check whether exact rank is mathematically locked (e.g., #1 Winner Group A)
        if (
          row.position <= grp.qualifiersCount &&
          (totalGroupScheduled === 0 ||
            (others.every((o) => o.position < row.position ? o.points > maxPts : (o.maxPossiblePoints ?? o.points) < row.points)))
        ) {
          clinchedPosition = row.position;
        }
      } else if (anyCompletedGroupMatch && !anyLiveGroupMatch && sortedBase.length > 1 && sortedBase.length <= grp.qualifiersCount && totalGroupScheduled === 0) {
        clinchedQualification = true;
        clinchedPosition = row.position;
      }

      const eliminated =
        anyCompletedGroupMatch &&
        !anyLiveGroupMatch &&
        sortedBase.length > grp.qualifiersCount &&
        rivalsStrictlyAhead >= grp.qualifiersCount;

      return {
        ...row,
        clinchedQualification,
        clinchedPosition,
        eliminated,
      };
    });

    result.push({
      groupId: grp.id,
      groupName: grp.name,
      qualifiersCount: grp.qualifiersCount,
      standings: enrichedGroupRows,
    });
  }

  return result;
}

const KNOCKOUT_STAGE_SEQUENCE = [
  'round_of_16',
  'quarter_final',
  'semi_final',
  'third_place',
  'final',
] as const;

const STAGE_LABEL_BY_KEY: Record<string, string> = {
  matchday: 'League Matchdays',
  group_stage: 'Group Stage',
  round_of_16: 'Round of 16',
  quarter_final: 'Quarter-Final',
  semi_final: 'Semi-Final',
  third_place: '3rd Place Playoff',
  final: 'Final',
  friendly: 'Friendly Series',
  knockout: 'Knockout Stage',
  completed: 'Completed',
};

export function detectCompetitionStage(
  season: {
    status: string;
    competitionType: string;
    competitionFormat: string;
  } | null,
  seasonFixtures: Array<{ stage: string; status: string; matchweek: number }>,
  groupTables: GroupTablePayload[]
): { currentStage: string; currentStageLabel: string } {
  if (!season) {
    return { currentStage: 'matchday', currentStageLabel: 'League Matchdays' };
  }

  const activeFixtures = seasonFixtures.filter((f) => f.status !== 'cancelled');
  const liveFixture = activeFixtures.find((f) => f.status === 'live');
  if (liveFixture) {
    const st = liveFixture.stage || 'matchday';
    return {
      currentStage: st,
      currentStageLabel:
        st === 'matchday' && liveFixture.matchweek > 0
          ? `Matchday ${liveFixture.matchweek} (Live)`
          : `${STAGE_LABEL_BY_KEY[st] || 'Live Match'} (Live)`,
    };
  }

  const hasGroupFixtures = activeFixtures.some((f) => f.stage === 'group_stage');
  const hasScheduledGroup = activeFixtures.some(
    (f) => f.stage === 'group_stage' && f.status === 'scheduled'
  );
  const hasPlayedOrLiveKnockout = activeFixtures.some(
    (f) =>
      (KNOCKOUT_STAGE_SEQUENCE as readonly string[]).includes(f.stage) &&
      (f.status === 'full_time' || f.status === 'live')
  );

  // If group stage still has scheduled fixtures (or no knockout match has been played yet while groups exist)
  if (hasScheduledGroup || (groupTables.length > 0 && !hasPlayedOrLiveKnockout && !activeFixtures.some((f) => (KNOCKOUT_STAGE_SEQUENCE as readonly string[]).includes(f.stage) && f.status === 'scheduled'))) {
    return { currentStage: 'group_stage', currentStageLabel: 'Group Stage' };
  }

  // Check scheduled knockout rounds in progression order
  for (const koStage of KNOCKOUT_STAGE_SEQUENCE) {
    const stageFx = activeFixtures.filter((f) => f.stage === koStage);
    if (stageFx.some((f) => f.status === 'scheduled')) {
      return {
        currentStage: koStage,
        currentStageLabel: STAGE_LABEL_BY_KEY[koStage] || 'Knockout Stage',
      };
    }
  }

  // All fixtures completed
  if (activeFixtures.length > 0 && activeFixtures.every((f) => f.status === 'full_time')) {
    const finalDone = activeFixtures.some((f) => f.stage === 'final' && f.status === 'full_time');
    if (finalDone || season.status === 'closed' || season.status === 'archived') {
      return { currentStage: 'completed', currentStageLabel: 'Tournament Completed' };
    }
    if (hasGroupFixtures && groupTables.length > 0) {
      return { currentStage: 'group_stage', currentStageLabel: 'Group Stage Complete' };
    }
  }

  if (season.competitionType === 'cup_groups_knockout' || season.competitionFormat === 'group_knockout') {
    return { currentStage: 'group_stage', currentStageLabel: 'Group Stage' };
  }
  if (season.competitionType === 'knockout' || season.competitionFormat === 'knockout_bracket') {
    return { currentStage: 'knockout', currentStageLabel: 'Knockout Stage' };
  }
  if (season.competitionType === 'friendly' || season.competitionFormat === 'friendly_series') {
    return { currentStage: 'friendly', currentStageLabel: 'Friendly Series' };
  }

  const maxMw = activeFixtures
    .filter((f) => (f.stage || 'matchday') === 'matchday')
    .reduce((acc, f) => Math.max(acc, f.matchweek || 0), 0);

  return {
    currentStage: 'matchday',
    currentStageLabel: maxMw > 0 ? `Matchday ${maxMw}` : 'League Matchdays',
  };
}


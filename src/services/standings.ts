import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import {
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

  // Fetch all full_time fixtures for the season ordered chronologically
  const completedFixtures = await tx
    .select({
      id: fixtures.id,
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

  // Only include matches with confirmed results (or direct full_time scores if no draft exists)
  const confirmedMatches = completedFixtures.filter((m) => {
    if (m.resultStatus === 'draft') return false;
    return m.resultHomeGoals !== null || (m.homeScore !== null && m.awayScore !== null);
  });

  // Track head-to-head results for tie-breaking
  const h2hRecords: Array<{ homeTeamId: number; awayTeamId: number; homeGoals: number; awayGoals: number }> = [];

  for (const m of confirmedMatches) {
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

  const tieBreakers = season.tieBreakerOrder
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

  const sorted = Array.from(statsMap.values()).sort((a, b) => {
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

  // Also synchronize player aggregates for teams in the active season (or all confirmed events across all matches for these players)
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
        .where(eq(fixtures.status, 'full_time'));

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
          else if (ev.eventType === 'red_card') agg.redCards += 1;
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
        // Appearances remain at least the played matches or existing appearances if manually tracked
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

  // Silence unused import lint if sql not used
  void sql;

  return sorted;
}

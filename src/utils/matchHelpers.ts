import type {
  MatchCommentaryItem,
  MatchEventItem,
  MatchLineupPlayer,
  MatchLineups,
  MatchStats,
  PlayerItem,
} from '../types/league.ts';

export const PLAYER_POSITIONS = [
  'Goalkeeper',
  'Left Back',
  'Right Back',
  'Centre Back',
  'Defensive Midfielder',
  'Central Midfielder',
  'Attacking Midfielder',
  'Centre Forward',
  'Left Winger',
  'Right Winger',
] as const;

export type PlayerPosition = (typeof PLAYER_POSITIONS)[number];

export const COMMON_FORMATIONS = [
  '4-4-2',
  '4-3-3',
  '4-2-3-1',
  '3-5-2',
  '3-4-3',
  '4-5-1',
  '5-3-2',
  '4-1-4-1',
] as const;

export const MATCH_EVENT_TYPES = [
  'goal',
  'penalty_goal',
  'penalty_missed',
  'own_goal',
  'yellow_card',
  'second_yellow',
  'red_card',
  'substitution',
  'shot_on_target',
  'shot_off_target',
  'foul',
  'offside',
  'save',
  'corner',
  'throw_in',
  'free_kick',
  'goal_kick',
] as const;

export type MatchEventType = (typeof MATCH_EVENT_TYPES)[number];

export const PLAYER_EVENT_TYPES: MatchEventType[] = [
  'goal',
  'penalty_goal',
  'penalty_missed',
  'own_goal',
  'yellow_card',
  'second_yellow',
  'red_card',
  'substitution',
  'shot_on_target',
  'shot_off_target',
  'foul',
  'offside',
  'save',
];

export const TEAM_MATCH_EVENT_TYPES: MatchEventType[] = [
  'corner',
  'throw_in',
  'free_kick',
  'goal_kick',
];

export const ON_PITCH_RESTRICTED_EVENT_TYPES: MatchEventType[] = [
  'goal',
  'penalty_goal',
  'penalty_missed',
  'own_goal',
  'shot_on_target',
  'shot_off_target',
  'foul',
  'offside',
  'save',
];

export const BOOKING_EVENT_TYPES: MatchEventType[] = [
  'yellow_card',
  'second_yellow',
  'red_card',
];

export const FIXTURE_STAGES = [
  { value: 'matchday', label: 'League Matchday' },
  { value: 'group_stage', label: 'Group Stage' },
  { value: 'round_of_16', label: 'Round of 16' },
  { value: 'quarter_final', label: 'Quarter-Final' },
  { value: 'semi_final', label: 'Semi-Final' },
  { value: 'third_place', label: '3rd Place Playoff' },
  { value: 'final', label: 'Final' },
  { value: 'friendly', label: 'Friendly' },
] as const;

export type FixtureStage = (typeof FIXTURE_STAGES)[number]['value'];

export function stageUsesMatchdayNumber(stage?: string | null): boolean {
  const s = (stage || 'matchday').trim();
  return s === 'matchday' || s === 'group_stage' || s === '';
}

export function formatStageLabel(stage?: string | null, matchweek?: number | null): string {
  const s = (stage || 'matchday').trim();
  const found = FIXTURE_STAGES.find((f) => f.value === s);
  const mw = Number(matchweek || 0);
  if (!found || s === 'matchday') {
    return mw > 0 ? `Matchday ${mw}` : 'League Matchday';
  }
  if (s === 'group_stage') {
    return mw > 0 ? `Group Stage · MD ${mw}` : 'Group Stage';
  }
  return found.label;
}

export function isKnockoutStage(stage?: string | null): boolean {
  const s = (stage || '').trim();
  return (
    s === 'round_of_16' ||
    s === 'quarter_final' ||
    s === 'semi_final' ||
    s === 'third_place' ||
    s === 'final'
  );
}

export function getPositionSortRank(pos?: string | null): number {
  const norm = normalizePlayerPosition(pos);
  const idx = PLAYER_POSITIONS.indexOf(norm);
  return idx >= 0 ? idx : PLAYER_POSITIONS.length;
}

export function comparePlayersByPosition<
  T extends { position?: string | null; shirtNumber?: number | null; fullName?: string | null; name?: string | null }
>(a: T, b: T): number {
  const ra = getPositionSortRank(a.position);
  const rb = getPositionSortRank(b.position);
  if (ra !== rb) return ra - rb;
  const na = a.shirtNumber ?? 999;
  const nb = b.shirtNumber ?? 999;
  if (na !== nb) return na - nb;
  return (a.fullName || a.name || '').localeCompare(b.fullName || b.name || '');
}

export function getContrastingTextColor(hex?: string | null): string {
  const raw = (hex || '').trim().replace('#', '');
  if (!raw) return '#FFFFFF';
  const normalized =
    raw.length === 3
      ? raw
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : raw.length >= 6
        ? raw.slice(0, 6)
        : '';
  if (!/^[0-9a-fA-F]{6}$/.test(normalized)) return '#FFFFFF';
  const r = parseInt(normalized.slice(0, 2), 16);
  const g = parseInt(normalized.slice(2, 4), 16);
  const b = parseInt(normalized.slice(4, 6), 16);
  const yiq = (r * 299 + g * 587 + b * 114) / 1000;
  return yiq >= 145 ? '#071428' : '#FFFFFF';
}

export function normalizePlayerPosition(pos: string | null | undefined): PlayerPosition {
  const raw = (pos || '').trim();
  const lower = raw.toLowerCase();
  if (lower === 'gk' || lower === 'goalkeeper' || lower === 'keeper') return 'Goalkeeper';
  if (lower === 'lb' || lower === 'left back' || lower === 'left-back') return 'Left Back';
  if (lower === 'rb' || lower === 'right back' || lower === 'right-back') return 'Right Back';
  if (
    lower === 'cb' ||
    lower === 'def' ||
    lower === 'centre back' ||
    lower === 'center back' ||
    lower === 'central defender' ||
    lower === 'centre back / central defender'
  ) {
    return 'Centre Back';
  }
  if (lower === 'cdm' || lower === 'dm' || lower === 'defensive midfielder') {
    return 'Defensive Midfielder';
  }
  if (lower === 'cm' || lower === 'mid' || lower === 'central midfielder' || lower === 'midfielder') {
    return 'Central Midfielder';
  }
  if (lower === 'cam' || lower === 'am' || lower === 'attacking midfielder') {
    return 'Attacking Midfielder';
  }
  if (lower === 'cf' || lower === 'st' || lower === 'fwd' || lower === 'centre forward' || lower === 'center forward' || lower === 'striker') {
    return 'Centre Forward';
  }
  if (lower === 'lw' || lower === 'left winger') return 'Left Winger';
  if (lower === 'rw' || lower === 'right winger') return 'Right Winger';

  const exact = PLAYER_POSITIONS.find((p) => p.toLowerCase() === lower);
  return exact ?? 'Central Midfielder';
}

export function getPositionShortCode(pos: string | null | undefined): string {
  const normalized = normalizePlayerPosition(pos);
  switch (normalized) {
    case 'Goalkeeper':
      return 'GK';
    case 'Left Back':
      return 'LB';
    case 'Right Back':
      return 'RB';
    case 'Centre Back':
      return 'CB';
    case 'Defensive Midfielder':
      return 'CDM';
    case 'Central Midfielder':
      return 'CM';
    case 'Attacking Midfielder':
      return 'CAM';
    case 'Centre Forward':
      return 'CF';
    case 'Left Winger':
      return 'LW';
    case 'Right Winger':
      return 'RW';
  }
}

export function isGoalkeeperPosition(pos: string | null | undefined): boolean {
  return normalizePlayerPosition(pos) === 'Goalkeeper';
}

export function getPlayerDisplayLabel(player: { fullName: string; jerseyName?: string | null }): string {
  const j = (player.jerseyName || '').trim();
  return j || player.fullName;
}

export function resolveShortJerseyName(fullName?: string | null, jerseyName?: string | null): string {
  const explicit = (jerseyName || '').trim();
  if (explicit) return explicit;
  const cleaned = (fullName || '').trim();
  if (!cleaned) return 'Player';
  const parts = cleaned.split(/\s+/);
  if (parts.length === 1) return parts[0];
  return parts[parts.length - 1];
}

/**
 * Formats a player name for match lineups with a full stop before the initial of the next name
 * for quick identification (e.g. "Wasswa Paul" -> "Wasswa. P").
 */
export function formatLineupPlayerName(fullName?: string | null, jerseyName?: string | null): string {
  const cleanedFull = (fullName || '').trim();
  const parts = cleanedFull ? cleanedFull.split(/\s+/).filter(Boolean) : [];
  const explicit = (jerseyName || '').trim();

  if (explicit) {
    const expParts = explicit.split(/\s+/).filter(Boolean);
    if (expParts.length >= 2) {
      return explicit;
    }
    const matchIdx = parts.findIndex((p) => p.toLowerCase() === explicit.toLowerCase());
    if (matchIdx >= 0) {
      const nextPart = parts[matchIdx + 1] ?? (matchIdx > 0 ? parts[0] : undefined);
      if (nextPart && nextPart[0]) {
        return `${explicit}. ${nextPart[0].toUpperCase()}`;
      }
    } else if (parts.length > 0 && parts[0][0]) {
      return `${explicit}. ${parts[0][0].toUpperCase()}`;
    }
    return explicit;
  }

  if (parts.length === 0) return 'Player';
  if (parts.length === 1) return parts[0];
  return `${parts[0]}. ${parts[1][0].toUpperCase()}`;
}

export function isValidFormation(formation: string): boolean {
  const trimmed = formation.trim();
  if (!/^[1-8](-[1-8]){1,4}$/.test(trimmed)) return false;
  const sum = trimmed.split('-').reduce((acc, part) => acc + Number(part), 0);
  return sum >= 2 && sum <= 10;
}

export function formatMatchMinuteDisplay(
  minute: number,
  livePeriod?: string | null,
  added1st = 0,
  added2nd = 0,
  halfDuration = 45
): string {
  const halfDur = Math.max(5, Math.min(60, halfDuration || 45));
  const fullDur = halfDur * 2;
  const min = Math.max(1, Math.round(minute || 1));
  const period = (livePeriod || '').trim();
  if (period === '1st Half' && min > halfDur) {
    const cap = added1st > 0 ? Math.min(min - halfDur, Math.max(added1st, min - halfDur)) : min - halfDur;
    return `${halfDur}+${cap}'`;
  }
  if ((period === '2nd Half' || period === 'Added Time') && min > fullDur) {
    const cap = added2nd > 0 ? Math.min(min - fullDur, Math.max(added2nd, min - fullDur)) : min - fullDur;
    return `${fullDur}+${cap}'`;
  }
  return `${min}'`;
}

export function formatEventMinuteCore(ev: { minute: number; displayMinute?: string | null }): string {
  const dm = (ev.displayMinute || '').trim();
  if (dm) return dm.endsWith("'") ? dm : `${dm}'`;
  return `${ev.minute || 1}'`;
}

export function formatSummaryEventMinute(ev: {
  minute: number;
  displayMinute?: string | null;
  eventType: string;
}): string {
  const core = formatEventMinuteCore(ev);
  if (ev.eventType === 'penalty_goal') return `${core} p`;
  if (ev.eventType === 'own_goal') return `${core} og`;
  return core;
}

export function isFirstHalfEvent(
  ev: { minute: number; displayMinute?: string | null; notes?: string | null },
  halfDuration = 45
): boolean {
  const halfDur = Math.max(5, Math.min(60, halfDuration || 45));
  const fullDur = halfDur * 2;
  const dm = (ev.displayMinute || '').trim();
  if (dm.startsWith(`${halfDur}+`) || (halfDur === 45 && dm.startsWith('45+'))) return true;
  if (dm.startsWith(`${fullDur}+`) || dm.startsWith('90+')) return false;
  if ((ev.notes || '').includes('[1H]')) return true;
  if ((ev.notes || '').includes('[2H]')) return false;
  return (ev.minute || 0) <= halfDur;
}

export function computeTeamRedCards(
  events: Array<{ teamId: number; playerId?: number | null; playerName?: string; eventType: string }>,
  homeTeamId: number,
  awayTeamId: number
): { home: number; away: number } {
  const dismissedHome = new Set<string>();
  const dismissedAway = new Set<string>();

  events.forEach((ev, idx) => {
    if (ev.eventType !== 'red_card' && ev.eventType !== 'second_yellow') return;
    const key = ev.playerId
      ? `pid:${ev.playerId}`
      : ev.playerName?.trim()
        ? `name:${ev.playerName.trim().toLowerCase()}`
        : `idx:${idx}`;
    if (ev.teamId === homeTeamId) dismissedHome.add(key);
    else if (ev.teamId === awayTeamId) dismissedAway.add(key);
  });

  return {
    home: dismissedHome.size,
    away: dismissedAway.size,
  };
}

export function computeActivePlayersCount(
  events: Array<{ teamId: number; playerId?: number | null; playerName?: string; eventType: string }>,
  homeTeamId: number,
  awayTeamId: number
): { home: number; away: number } {
  const redCards = computeTeamRedCards(events, homeTeamId, awayTeamId);
  return {
    home: Math.max(7, 11 - redCards.home),
    away: Math.max(7, 11 - redCards.away),
  };
}

export interface CategorizedPlayerOption {
  playerId: number | null;
  fullName: string;
  jerseyName: string;
  shirtNumber: number | null;
  position: string;
  status: 'on_pitch' | 'bench' | 'sent_off';
}

export interface FixturePlayerStates {
  hasConfirmedLineup: boolean;
  onPitch: CategorizedPlayerOption[];
  bench: CategorizedPlayerOption[];
  sentOff: CategorizedPlayerOption[];
  bookedOnYellow: CategorizedPlayerOption[];
  activeGk: CategorizedPlayerOption | null;
  isSentOff: (playerId?: number | null, playerName?: string | null) => boolean;
  isOnPitch: (playerId?: number | null, playerName?: string | null) => boolean;
  hasActiveYellow: (playerId?: number | null, playerName?: string | null) => boolean;
}

export function getFixturePlayerStates(params: {
  lineups?: Partial<MatchLineups> | null;
  events: Array<{
    teamId: number;
    playerId?: number | null;
    playerName?: string | null;
    assistPlayerId?: number | null;
    assistPlayerName?: string | null;
    eventType: string;
    minute?: number;
  }>;
  squadPlayers: PlayerItem[];
  teamId: number;
  isHome: boolean;
}): FixturePlayerStates {
  const { lineups, events, squadPlayers, teamId, isHome } = params;
  const startingRaw: MatchLineupPlayer[] = isHome
    ? lineups?.homeStarting || []
    : lineups?.awayStarting || [];
  const subsRaw: MatchLineupPlayer[] = isHome
    ? lineups?.homeSubs || []
    : lineups?.awaySubs || [];

  const hasConfirmedLineup = startingRaw.length > 0;
  const teamEvents = events.filter((e) => e.teamId === teamId);

  const dismissedIds = new Set<number>();
  const dismissedNames = new Set<string>();
  const yellowIds = new Set<number>();
  const yellowNames = new Set<string>();
  for (const ev of teamEvents) {
    if (ev.eventType === 'yellow_card') {
      if (ev.playerId && ev.playerId > 0) yellowIds.add(ev.playerId);
      if (ev.playerName?.trim()) yellowNames.add(ev.playerName.trim().toLowerCase());
    }
    if (ev.eventType === 'red_card' || ev.eventType === 'second_yellow') {
      if (ev.playerId && ev.playerId > 0) dismissedIds.add(ev.playerId);
      if (ev.playerName?.trim()) dismissedNames.add(ev.playerName.trim().toLowerCase());
    }
  }

  const isSentOff = (playerId?: number | null, playerName?: string | null) => {
    if (playerId && playerId > 0 && dismissedIds.has(playerId)) return true;
    const nm = (playerName || '').trim().toLowerCase();
    return Boolean(nm && dismissedNames.has(nm));
  };

  const hasActiveYellow = (playerId?: number | null, playerName?: string | null) => {
    if (isSentOff(playerId, playerName)) return false;
    if (playerId && playerId > 0 && yellowIds.has(playerId)) return true;
    const nm = (playerName || '').trim().toLowerCase();
    return Boolean(nm && yellowNames.has(nm));
  };

  // Track effective on-pitch vs bench using lineups + substitutions
  const onPitchIds = new Set<number>();
  const onPitchNames = new Set<string>();
  const benchIds = new Set<number>();
  const benchNames = new Set<string>();

  const addNameVariants = (target: Set<string>, name?: string | null, jerseyName?: string | null) => {
    const raw = (name || '').trim();
    const jn = (jerseyName || '').trim();
    if (raw) target.add(raw.toLowerCase());
    if (jn) target.add(jn.toLowerCase());
    if (raw || jn) {
      const shortNm = resolveShortJerseyName(raw, jn).trim().toLowerCase();
      if (shortNm) target.add(shortNm);
    }
  };
  const matchSquad = (playerId?: number | null, playerName?: string | null) => {
    if (playerId && playerId > 0) {
      const byId = squadPlayers.find((p) => p.id === playerId);
      if (byId) return byId;
    }
    const nm = (playerName || '').trim().toLowerCase();
    if (!nm) return undefined;
    return squadPlayers.find(
      (p) =>
        p.fullName.trim().toLowerCase() === nm ||
        (p.jerseyName || '').trim().toLowerCase() === nm ||
        resolveShortJerseyName(p.fullName, p.jerseyName).trim().toLowerCase() === nm
    );
  };

  if (hasConfirmedLineup) {
    for (const s of startingRaw) {
      if (s.playerId && s.playerId > 0) onPitchIds.add(s.playerId);
      addNameVariants(onPitchNames, s.name, s.jerseyName);
      const sq = matchSquad(s.playerId, s.name);
      if (sq) {
        onPitchIds.add(sq.id);
        addNameVariants(onPitchNames, sq.fullName, sq.jerseyName);
      }
    }
    for (const b of subsRaw) {
      if (b.playerId && b.playerId > 0) benchIds.add(b.playerId);
      addNameVariants(benchNames, b.name, b.jerseyName);
      const sq = matchSquad(b.playerId, b.name);
      if (sq) {
        benchIds.add(sq.id);
        addNameVariants(benchNames, sq.fullName, sq.jerseyName);
      }
    }

    const sortedSubs = [...teamEvents]
      .filter((e) => e.eventType === 'substitution')
      .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));

    for (const sub of sortedSubs) {
      // Sub On: playerId / playerName
      const inSq = matchSquad(sub.playerId, sub.playerName);
      if (sub.playerId && sub.playerId > 0) {
        benchIds.delete(sub.playerId);
        onPitchIds.add(sub.playerId);
      }
      if (sub.playerName?.trim()) {
        const subInNm = sub.playerName.trim().toLowerCase();
        benchNames.delete(subInNm);
        onPitchNames.add(subInNm);
      }
      if (inSq) {
        benchIds.delete(inSq.id);
        onPitchIds.add(inSq.id);
        const variants = new Set<string>();
        addNameVariants(variants, inSq.fullName, inSq.jerseyName);
        variants.forEach((v) => {
          benchNames.delete(v);
          onPitchNames.add(v);
        });
      }
      // Sub Off: assistPlayerId / assistPlayerName
      const outSq = matchSquad(sub.assistPlayerId, sub.assistPlayerName);
      if (sub.assistPlayerId && sub.assistPlayerId > 0) {
        onPitchIds.delete(sub.assistPlayerId);
        benchIds.add(sub.assistPlayerId);
      }
      if (sub.assistPlayerName?.trim()) {
        const subOutNm = sub.assistPlayerName.trim().toLowerCase();
        onPitchNames.delete(subOutNm);
        benchNames.add(subOutNm);
      }
      if (outSq) {
        onPitchIds.delete(outSq.id);
        benchIds.add(outSq.id);
        const variants = new Set<string>();
        addNameVariants(variants, outSq.fullName, outSq.jerseyName);
        variants.forEach((v) => {
          onPitchNames.delete(v);
          benchNames.add(v);
        });
      }
    }
  }

  const isOnPitch = (playerId?: number | null, playerName?: string | null) => {
    if (isSentOff(playerId, playerName)) return false;
    if (!hasConfirmedLineup) return true;
    if (playerId && playerId > 0 && onPitchIds.has(playerId)) return true;
    const nm = (playerName || '').trim().toLowerCase();
    return Boolean(nm && onPitchNames.has(nm));
  };

  // Build lineup metadata overrides so slot swaps (e.g. a defender moved into Goal) take precedence
  const lineupOverrideById = new Map<number, MatchLineupPlayer>();
  const lineupOverrideByName = new Map<string, MatchLineupPlayer>();
  const gkSubbedInIds = new Set<number>();
  const gkSubbedInNames = new Set<string>();
  let starterGkWasSubbedOut = false;

  for (const lp of [...startingRaw, ...subsRaw]) {
    if (lp.playerId && lp.playerId > 0) lineupOverrideById.set(lp.playerId, lp);
    if (lp.name?.trim()) lineupOverrideByName.set(lp.name.trim().toLowerCase(), lp);
  }

  // Merge squadPlayers + any lineup entries missing from squadPlayers
  const seenKeys = new Set<string>();
  const combined: Array<{
    playerId: number | null;
    fullName: string;
    jerseyName: string;
    shirtNumber: number | null;
    position: string;
    inStartingXI: boolean;
  }> = [];

  for (const p of squadPlayers) {
    if (!p.isActive) continue;
    const override =
      lineupOverrideById.get(p.id) ||
      lineupOverrideByName.get(p.fullName.trim().toLowerCase());
    seenKeys.add(`id:${p.id}`);
    seenKeys.add(`nm:${p.fullName.trim().toLowerCase()}`);
    combined.push({
      playerId: p.id,
      fullName: p.fullName,
      jerseyName: override?.jerseyName?.trim() || p.jerseyName || '',
      shirtNumber: override?.shirtNumber ?? p.shirtNumber ?? null,
      position: override?.position?.trim() ? override.position : p.position,
      inStartingXI: startingRaw.some(
        (s) =>
          (s.playerId && s.playerId === p.id) ||
          s.name.trim().toLowerCase() === p.fullName.trim().toLowerCase()
      ),
    });
  }

  for (const lp of [...startingRaw, ...subsRaw]) {
    const nmKey = `nm:${(lp.name || '').trim().toLowerCase()}`;
    const idKey = lp.playerId ? `id:${lp.playerId}` : '';
    if ((idKey && seenKeys.has(idKey)) || seenKeys.has(nmKey) || !lp.name?.trim()) continue;
    if (idKey) seenKeys.add(idKey);
    seenKeys.add(nmKey);
    combined.push({
      playerId: lp.playerId ?? null,
      fullName: lp.name,
      jerseyName: lp.jerseyName || '',
      shirtNumber: lp.shirtNumber ?? null,
      position: lp.position,
      inStartingXI: startingRaw.includes(lp),
    });
  }

  // Track if a goalkeeper was substituted out and who replaced them
  const starterGk =
    startingRaw.find((s) => isGoalkeeperPosition(s.position)) ||
    combined.find((c) => c.inStartingXI && isGoalkeeperPosition(c.position)) ||
    null;

  if (hasConfirmedLineup) {
    const sortedSubs = [...teamEvents]
      .filter((e) => e.eventType === 'substitution')
      .sort((a, b) => (a.minute ?? 0) - (b.minute ?? 0));
    for (const sub of sortedSubs) {
      const subOutIsGk =
        Boolean(starterGk) &&
        ((sub.assistPlayerId && starterGk?.playerId && sub.assistPlayerId === starterGk.playerId) ||
          (sub.assistPlayerName?.trim() &&
            starterGk &&
            sub.assistPlayerName.trim().toLowerCase() === (starterGk as MatchLineupPlayer).name?.trim?.().toLowerCase()));
      const subOutAlsoSubbedGk =
        (sub.assistPlayerId && gkSubbedInIds.has(sub.assistPlayerId)) ||
        (sub.assistPlayerName?.trim() && gkSubbedInNames.has(sub.assistPlayerName.trim().toLowerCase()));

      if (subOutIsGk || subOutAlsoSubbedGk) {
        starterGkWasSubbedOut = true;
        if (sub.playerId && sub.playerId > 0) gkSubbedInIds.add(sub.playerId);
        if (sub.playerName?.trim()) gkSubbedInNames.add(sub.playerName.trim().toLowerCase());
      }
    }
  }

  // Strict ID-safe matching helper for player event status (prevents surname collisions)
  const matchesPlayerNameOnly = (
    targetNames: Set<string>,
    playerId: number | null | undefined,
    fullName: string | null | undefined,
    idSet: Set<number>
  ): boolean => {
    if (playerId && playerId > 0 && idSet.has(playerId)) return true;
    const nm = (fullName || '').trim().toLowerCase();
    return Boolean(nm && targetNames.has(nm));
  };

  const onPitch: CategorizedPlayerOption[] = [];
  const bench: CategorizedPlayerOption[] = [];
  const sentOff: CategorizedPlayerOption[] = [];
  const bookedOnYellow: CategorizedPlayerOption[] = [];

  for (const pl of combined) {
    const sent = matchesPlayerNameOnly(dismissedNames, pl.playerId, pl.fullName, dismissedIds);
    const onP =
      !sent &&
      (!hasConfirmedLineup ||
        matchesPlayerNameOnly(onPitchNames, pl.playerId, pl.fullName, onPitchIds));
    const yellow =
      !sent && matchesPlayerNameOnly(yellowNames, pl.playerId, pl.fullName, yellowIds);

    if (sent) {
      sentOff.push({ ...pl, status: 'sent_off' });
    } else if (onP) {
      const item: CategorizedPlayerOption = { ...pl, status: 'on_pitch' };
      onPitch.push(item);
      if (yellow) bookedOnYellow.push(item);
    } else {
      const item: CategorizedPlayerOption = { ...pl, status: 'bench' };
      bench.push(item);
      if (yellow) bookedOnYellow.push(item);
    }
  }

  // Active GK priority:
  // 1) Any on-pitch replacement who directly replaced the substituted GK (even if squad position wasn't GK)
  // 2) Any on-pitch player whose effective/lineup position is Goalkeeper
  // 3) Starting slot 0 if in confirmed lineup and still on pitch (fallback GK slot)
  // 4) Bench GK only if no GK is on pitch
  const directSubInGk =
    starterGkWasSubbedOut
      ? onPitch.find(
          (p) =>
            (p.playerId && gkSubbedInIds.has(p.playerId)) ||
            gkSubbedInNames.has(p.fullName.trim().toLowerCase())
        )
      : undefined;

  const activeGk =
    directSubInGk ||
    onPitch.find((p) => isGoalkeeperPosition(p.position)) ||
    (startingRaw[0]
      ? onPitch.find(
          (p) =>
            (startingRaw[0].playerId && p.playerId === startingRaw[0].playerId) ||
            p.fullName.trim().toLowerCase() === (startingRaw[0].name || '').trim().toLowerCase()
        )
      : undefined) ||
    bench.find((p) => isGoalkeeperPosition(p.position)) ||
    onPitch[0] ||
    null;

  return {
    hasConfirmedLineup,
    onPitch,
    bench,
    sentOff,
    bookedOnYellow,
    activeGk,
    isSentOff,
    isOnPitch,
    hasActiveYellow,
  };
}

export function deriveStatsFromEvents(
  events: Array<Pick<MatchEventItem, 'teamId' | 'eventType'>>,
  homeTeamId: number,
  awayTeamId: number,
  existingStats?: Partial<MatchStats> | null
): MatchStats {
  let shotsHome = 0;
  let shotsAway = 0;
  let shotsOnTargetHome = 0;
  let shotsOnTargetAway = 0;
  let cornersHome = 0;
  let cornersAway = 0;
  let foulsHome = 0;
  let foulsAway = 0;
  let offsidesHome = 0;
  let offsidesAway = 0;
  let savesHome = 0;
  let savesAway = 0;
  let throwInsHome = 0;
  let throwInsAway = 0;
  let freeKicksHome = 0;
  let freeKicksAway = 0;
  let goalKicksHome = 0;
  let goalKicksAway = 0;
  let yellowCardsHome = 0;
  let yellowCardsAway = 0;
  let redCardsHome = 0;
  let redCardsAway = 0;

  for (const ev of events) {
    const isHome = ev.teamId === homeTeamId;
    const isAway = ev.teamId === awayTeamId;
    if (!isHome && !isAway) continue;

    switch (ev.eventType) {
      case 'goal':
      case 'penalty_goal':
      case 'shot_on_target':
        if (isHome) {
          shotsHome += 1;
          shotsOnTargetHome += 1;
        } else {
          shotsAway += 1;
          shotsOnTargetAway += 1;
        }
        break;
      case 'penalty_missed':
      case 'shot_off_target':
        if (isHome) shotsHome += 1;
        else shotsAway += 1;
        break;
      case 'corner':
        if (isHome) cornersHome += 1;
        else cornersAway += 1;
        break;
      case 'foul':
        if (isHome) foulsHome += 1;
        else foulsAway += 1;
        break;
      case 'yellow_card':
        if (isHome) {
          foulsHome += 1;
          yellowCardsHome += 1;
        } else {
          foulsAway += 1;
          yellowCardsAway += 1;
        }
        break;
      case 'second_yellow':
        if (isHome) {
          foulsHome += 1;
          yellowCardsHome += 1;
          redCardsHome += 1;
        } else {
          foulsAway += 1;
          yellowCardsAway += 1;
          redCardsAway += 1;
        }
        break;
      case 'red_card':
        if (isHome) {
          foulsHome += 1;
          redCardsHome += 1;
        } else {
          foulsAway += 1;
          redCardsAway += 1;
        }
        break;
      case 'offside':
        if (isHome) offsidesHome += 1;
        else offsidesAway += 1;
        break;
      case 'save':
        if (isHome) savesHome += 1;
        else savesAway += 1;
        break;
      case 'throw_in':
        if (isHome) throwInsHome += 1;
        else throwInsAway += 1;
        break;
      case 'free_kick':
        if (isHome) {
          freeKicksHome += 1;
          foulsAway += 1;
        } else {
          freeKicksAway += 1;
          foulsHome += 1;
        }
        break;
      case 'goal_kick':
        if (isHome) goalKicksHome += 1;
        else goalKicksAway += 1;
        break;
      default:
        break;
    }
  }

  const posH = Number.isFinite(Number(existingStats?.possessionHome))
    ? Math.max(0, Math.min(100, Number(existingStats?.possessionHome)))
    : 50;
  const posA = 100 - posH;

  return {
    possessionHome: posH,
    possessionAway: posA,
    shotsHome,
    shotsAway,
    shotsOnTargetHome,
    shotsOnTargetAway,
    cornersHome,
    cornersAway,
    foulsHome,
    foulsAway,
    offsidesHome,
    offsidesAway,
    savesHome,
    savesAway,
    throwInsHome,
    throwInsAway,
    freeKicksHome,
    freeKicksAway,
    goalKicksHome,
    goalKicksAway,
    yellowCardsHome,
    yellowCardsAway,
    redCardsHome,
    redCardsAway,
  };
}

export function getCommentarySortWeight(
  c: {
    minute: number;
    displayMinute?: string | null;
    type?: string | null;
    text?: string | null;
  },
  halfDuration = 45
): number {
  const halfDur = Math.max(5, Math.min(60, halfDuration || 45));
  const t = (c.type || '').toLowerCase();
  const dm = (c.displayMinute || '').trim();
  if (t === 'fulltime' || dm === 'FT') return 9999;
  if (t === 'halftime' || dm === 'HT') return halfDur + 0.99;

  const addedMatch = /^(\d+)\+(\d+)'?$/.exec(dm);
  if (addedMatch) {
    const baseMin = Number(addedMatch[1]) || halfDur;
    const extra = Math.min(98, Number(addedMatch[2]) || 0) * 0.01;
    return baseMin + extra;
  }

  const minVal = Number(c.minute) || 0;
  if (minVal > halfDur && (c.text || '').toLowerCase().includes('1st half')) {
    return halfDur + Math.min(98, minVal - halfDur) * 0.01;
  }
  return minVal;
}

export function sortCommentaryNewestFirst<
  T extends { id?: string; minute: number; displayMinute?: string | null; type?: string | null; eventType?: string | null; text?: string | null }
>(items: T[], halfDuration = 45): T[] {
  const isAssistItem = (c: T): boolean => {
    const id = c.id || '';
    if (id.endsWith('-assist')) return true;
    const evType = (c.eventType || '').toLowerCase();
    const type = (c.type || '').toLowerCase();
    const text = (c.text || '').toLowerCase();
    if (evType === 'assist' || type === 'assist') return true;
    if (text.startsWith('goal') || text.includes('own goal') || text.includes('penalty')) {
      return false;
    }
    return (
      text.includes('provided the assist') ||
      text.includes('provvided the assist') ||
      text.includes('assist for the goal') ||
      text.startsWith('assist:')
    );
  };

  const isGoalItem = (c: T): boolean => {
    const evType = (c.eventType || '').toLowerCase();
    const type = (c.type || '').toLowerCase();
    const text = (c.text || '').toLowerCase();
    if (isAssistItem(c)) return false;
    return (
      evType === 'goal' ||
      evType === 'penalty_goal' ||
      type === 'goal' ||
      type === 'penalty_goal' ||
      text.startsWith('goal')
    );
  };

  const pairedAssists = new Map<string, T[]>();
  const assistItems: T[] = [];
  const primaryItems: T[] = [];
  const itemIds = new Set(items.map((c) => c.id).filter((id): id is string => Boolean(id)));

  for (const item of items) {
    if (isAssistItem(item)) {
      assistItems.push(item);
    } else {
      primaryItems.push(item);
    }
  }

  const unpairedAssists: T[] = [];
  for (const assist of assistItems) {
    let paired = false;
    const id = assist.id || '';
    if (id.endsWith('-assist')) {
      const parentId = id.slice(0, -'-assist'.length);
      if (itemIds.has(parentId)) {
        const list = pairedAssists.get(parentId) || [];
        list.push(assist);
        pairedAssists.set(parentId, list);
        paired = true;
      }
    }

    if (!paired) {
      const matchingGoal = primaryItems.find(
        (g) => isGoalItem(g) && g.minute === assist.minute
      );
      if (matchingGoal && matchingGoal.id) {
        const list = pairedAssists.get(matchingGoal.id) || [];
        list.push(assist);
        pairedAssists.set(matchingGoal.id, list);
        paired = true;
      }
    }

    if (!paired) {
      unpairedAssists.push(assist);
    }
  }

  const allSortable = [...primaryItems, ...unpairedAssists];
  const sortedPrimary = allSortable.sort((a, b) => {
    const wa = getCommentarySortWeight(a, halfDuration);
    const wb = getCommentarySortWeight(b, halfDuration);
    if (wb !== wa) return wb - wa;
    const aGoal = isGoalItem(a);
    const bGoal = isGoalItem(b);
    const aAst = isAssistItem(a);
    const bAst = isAssistItem(b);
    // In newest-first (latest-on-top) feeds, assist sits ABOVE the goal so it comes chronologically after the goal
    if (aAst && bGoal) return -1;
    if (bAst && aGoal) return 1;
    return 0;
  });

  const result: T[] = [];
  for (const item of sortedPrimary) {
    if (item.id && pairedAssists.has(item.id)) {
      const assists = pairedAssists.get(item.id)!;
      for (const ast of assists) {
        result.push(ast);
      }
    }
    result.push(item);
  }
  return result;
}

export interface AutoCommentaryParams {
  id: string;
  eventType: string;
  minute: number;
  displayMinute?: string;
  teamId: number;
  teamName: string;
  opponentTeamName?: string;
  playerId?: number | null;
  playerName?: string;
  shirtNumber?: number | null;
  assistPlayerName?: string;
  assistShirtNumber?: number | null;
  dismissalReason?: string;
  subReason?: 'tactical' | 'injury' | '' | string;
  activePlayersAfter?: number;
  notes?: string;
}

function formatCommentaryPlayerTag(name?: string, shirtNumber?: number | null): string {
  const trimmed = (name || '').trim();
  if (!trimmed) return 'Player';
  const num = shirtNumber && shirtNumber > 0 ? Number(shirtNumber) : null;
  if (num && !trimmed.startsWith(`#${num}`)) {
    return `#${num} ${trimmed}`;
  }
  return trimmed;
}

export function sortAdminFixtures<
  T extends { status: string; matchDate: string; kickoffTime?: string | null; id?: number }
>(list: T[]): T[] {
  const statusRank: Record<string, number> = {
    live: 0,
    scheduled: 1,
    full_time: 2,
    postponed: 3,
    cancelled: 4,
  };
  return [...list].sort((a, b) => {
    const rankA = statusRank[a.status] ?? 5;
    const rankB = statusRank[b.status] ?? 5;
    if (rankA !== rankB) return rankA - rankB;

    const dateA = String(a.matchDate || '');
    const dateB = String(b.matchDate || '');
    const timeA = String(a.kickoffTime || '');
    const timeB = String(b.kickoffTime || '');

    // Latest played first for full_time (and cancelled)
    if (a.status === 'full_time' || a.status === 'cancelled') {
      if (dateA !== dateB) return dateB.localeCompare(dateA);
      if (timeA !== timeB) return timeB.localeCompare(timeA);
      return Number(b.id ?? 0) - Number(a.id ?? 0);
    }

    // Live and Scheduled: earliest/active first
    if (dateA !== dateB) return dateA.localeCompare(dateB);
    if (timeA !== timeB) return timeA.localeCompare(timeB);
    return Number(a.id ?? 0) - Number(b.id ?? 0);
  });
}

export function buildAutoCommentaryItems(params: AutoCommentaryParams): MatchCommentaryItem[] {
  const rawPlayer = (params.playerName || '').trim();
  const hasNamedPlayer =
    Boolean(rawPlayer) &&
    rawPlayer.toLowerCase() !== 'scorer pending' &&
    rawPlayer.toLowerCase() !== 'unidentified' &&
    rawPlayer.toLowerCase() !== 'player';
  const player = hasNamedPlayer ? formatCommentaryPlayerTag(rawPlayer, params.shirtNumber) : 'Player';
  const team = (params.teamName || '').trim() || 'Team';
  const oppTeam = (params.opponentTeamName || '').trim() || 'the opposition';
  const rawAssist = (params.assistPlayerName || '').trim();
  const assist = rawAssist ? formatCommentaryPlayerTag(rawAssist, params.assistShirtNumber) : '';
  const minStr = formatEventMinuteCore({ minute: params.minute, displayMinute: params.displayMinute });
  const base = {
    id: params.id,
    minute: params.minute,
    displayMinute: minStr,
    teamId: params.teamId,
    playerId: params.playerId ?? null,
    eventType: params.eventType,
  };

  switch (params.eventType) {
    case 'goal': {
      const items: MatchCommentaryItem[] = [
        {
          ...base,
          type: 'goal',
          text: hasNamedPlayer
            ? `GOAL!! ${player} scores for ${team}.`
            : `GOAL!! ${team} score! (Scorer to be confirmed)`,
        },
      ];
      if (assist) {
        items.push({
          ...base,
          id: `${params.id}-assist`,
          eventType: 'assist',
          type: 'assist',
          text: `${assist} provided the assist for the goal.`,
        });
      }
      return items;
    }
    case 'penalty_goal': {
      const items: MatchCommentaryItem[] = [
        {
          ...base,
          type: 'penalty_goal',
          text: hasNamedPlayer
            ? `GOAL!! ${player} converts from the penalty spot for ${team}.`
            : `GOAL!! ${team} convert from the penalty spot! (Scorer to be confirmed)`,
        },
      ];
      if (assist) {
        items.push({
          ...base,
          id: `${params.id}-assist`,
          eventType: 'assist',
          type: 'assist',
          text: `${assist} provided the assist for the goal.`,
        });
      }
      return items;
    }
    case 'penalty_missed':
      return [
        {
          ...base,
          type: 'penalty_missed',
          text: `PENALTY MISSED! ${player} (${team}) fails to convert from the spot.`,
        },
      ];
    case 'own_goal':
      return [
        {
          ...base,
          type: 'own_goal',
          text: hasNamedPlayer
            ? `OWN GOAL! ${player} inadvertently turns the ball into his own net (${team}).`
            : `OWN GOAL! ${team} concede an own goal. (Player to be confirmed)`,
        },
      ];
    case 'yellow_card':
      return [
        {
          ...base,
          type: 'yellow_card',
          text: `Yellow card shown to ${player} (${team}) for a cautionable offence.`,
        },
      ];
    case 'second_yellow': {
      const rem = typeof params.activePlayersAfter === 'number' ? ` ${team} are down to ${params.activePlayersAfter} players.` : '';
      return [
        {
          ...base,
          type: 'second_yellow',
          text: `SECOND YELLOW & RED CARD! ${player} (${team}) receives a second booking and is sent off.${rem}`,
        },
      ];
    }
    case 'red_card': {
      const reasonText =
        params.dismissalReason === 'second_yellow'
          ? 'after receiving a second yellow card'
          : params.dismissalReason === 'violent_conduct'
            ? 'for violent conduct'
            : params.notes?.trim()
              ? `(${params.notes.trim()})`
              : 'for a serious offence';
      const rem = typeof params.activePlayersAfter === 'number' ? ` ${team} are down to ${params.activePlayersAfter} players.` : '';
      return [
        {
          ...base,
          type: 'red_card',
          text: `RED CARD! ${player} (${team}) is sent off ${reasonText}.${rem}`,
        },
      ];
    }
    case 'corner':
      return [
        {
          ...base,
          type: 'corner',
          text: `Corner kick awarded to ${team}.`,
        },
      ];
    case 'save':
      return [
        {
          ...base,
          type: 'save',
          text: `${player} (${team}) denies ${oppTeam} a scoring opportunity to keep his team alive in the game.`,
        },
      ];
    case 'shot_on_target':
      return [
        {
          ...base,
          type: 'chance',
          text: `Shot on target by ${player} (${team}).`,
        },
      ];
    case 'shot_off_target':
      return [
        {
          ...base,
          type: 'chance',
          text: `Shot off target from ${player} (${team}).`,
        },
      ];
    case 'foul':
      return [
        {
          ...base,
          type: 'foul',
          text: `Foul committed by ${player} (${team}).`,
        },
      ];
    case 'offside':
      return [
        {
          ...base,
          type: 'offside',
          text: `Offside flag raised against ${player} (${team}).`,
        },
      ];
    case 'throw_in':
      return [
        {
          ...base,
          type: 'throw_in',
          text: `Throw-in for ${team}.`,
        },
      ];
    case 'free_kick':
      return [
        {
          ...base,
          type: 'free_kick',
          text: `Free kick awarded to ${team}.`,
        },
      ];
    case 'goal_kick':
      return [
        {
          ...base,
          type: 'goal_kick',
          text: `Goal kick for ${team}.`,
        },
      ];
    case 'substitution': {
      const reasonLabel =
        params.subReason === 'injury'
          ? 'Injury-forced substitution'
          : 'Tactical substitution';
      const subText = assist
        ? `${reasonLabel} for ${team}: ${assist} replaced by ${player}.`
        : `${reasonLabel} for ${team}: ${player} comes on.`;
      return [
        {
          ...base,
          type: 'sub',
          text: subText,
        },
      ];
    }
    default:
      return [];
  }
}

export function buildAutoCommentaryItem(params: AutoCommentaryParams): MatchCommentaryItem | null {
  return buildAutoCommentaryItems(params)[0] ?? null;
}

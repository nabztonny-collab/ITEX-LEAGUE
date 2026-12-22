import { useRef, useState } from 'react';
import type {
  FixtureItem,
  MatchEventItem,
  MatchLineupPlayer,
  MatchLineups,
} from '../types/league.ts';
import {
  FootballBallIcon,
  FootballBootIcon,
  PenaltyMissedIcon,
  PenaltyScoredIcon,
  RedCardIcon,
  SecondYellowCardIcon,
  YellowCardIcon,
} from './MatchEventIcons.tsx';
import { ImageLightboxModal } from './ImageLightboxModal.tsx';
import { TeamBadge } from './TeamBadge.tsx';
import {
  formatEventMinuteCore,
  formatLineupPlayerName,
  getContrastingTextColor,
  isGoalkeeperPosition,
  normalizePlayerPosition,
  resolveShortJerseyName,
} from '../utils/matchHelpers.ts';

interface TacticalLineupPitchProps {
  match: FixtureItem;
  lineups: MatchLineups;
  events: MatchEventItem[];
  lastUpdatedLabel?: string;
  editable?: boolean;
  onSwapPlayers?: (side: 'home' | 'away', fromIndex: number, toIndex: number) => void;
}

interface PlayerMatchSignals {
  goals: number;
  penaltyGoals: number;
  penaltyMissed: number;
  ownGoals: number;
  assists: number;
  yellowCard: boolean;
  secondYellow: boolean;
  redCard: boolean;
  subOffMinute?: string;
  subOnMinute?: string;
  tags: string[];
}

interface PositionedNode {
  player: MatchLineupPlayer;
  origIdx: number;
  x: number;
  y: number;
  isGk: boolean;
}

function SubOffBadge({ minute }: { minute?: string }) {
  return (
    <span
      title={minute ? `Substituted off (${minute})` : 'Substituted off'}
      className="inline-flex items-center justify-center w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-[#DC2626] border border-white/85 text-white shrink-0 shadow"
    >
      <svg viewBox="0 0 16 16" className="w-2.5 h-2.5" fill="currentColor" aria-hidden="true">
        <path d="M8 12.5L3.5 7.5H6.5V3.5H9.5V7.5H12.5L8 12.5Z" />
      </svg>
    </span>
  );
}

function SubOnBadge({ minute }: { minute?: string }) {
  return (
    <span
      title={minute ? `Substituted on (${minute})` : 'Substituted on'}
      className="inline-flex items-center justify-center w-3.5 h-3.5 sm:w-4 sm:h-4 rounded-full bg-[#16A34A] border border-white/80 text-white shrink-0 shadow"
    >
      <svg viewBox="0 0 16 16" className="w-2.5 h-2.5" fill="currentColor" aria-hidden="true">
        <path d="M8 3.5L12.5 8.5H9.5V12.5H6.5V8.5H3.5L8 3.5Z" />
      </svg>
    </span>
  );
}

function CircleTokenBadge({
  shirtNumber,
  kitColor,
  numberColor,
  trimColor,
  isCaptain,
  selected,
  dragging,
  swapTarget,
}: {
  shirtNumber: number | null;
  kitColor: string;
  numberColor: string;
  trimColor: string;
  isCaptain?: boolean;
  selected: boolean;
  dragging: boolean;
  swapTarget: boolean;
}) {
  const autoContrast = getContrastingTextColor(kitColor);
  const resolvedNumColor = numberColor || autoContrast;
  const ringColor = swapTarget
    ? '#F5C518'
    : selected
      ? '#38BDF8'
      : isCaptain
        ? '#F5C518'
        : autoContrast === '#071428'
          ? '#0F172A'
          : '#FFFFFF';

  return (
    <div className="relative inline-flex items-center justify-center">
      {isCaptain && (
        <span
          title="Team Captain"
          className="absolute -top-2.5 left-1/2 -translate-x-1/2 z-30 w-4 h-4 rounded-full bg-[#F5C518] border border-[#071428] text-[#071428] text-[9px] font-black flex items-center justify-center shadow pointer-events-none"
        >
          C
        </span>
      )}
      <span
        style={{
          backgroundColor: kitColor,
          color: resolvedNumColor,
          borderColor: ringColor,
          boxShadow: swapTarget
            ? '0 0 0 4px rgba(245, 197, 24, 0.55), 0 6px 14px rgba(0,0,0,0.75)'
            : selected
              ? `0 0 0 2px ${trimColor}, 0 4px 10px rgba(0,0,0,0.7)`
              : '0 3px 6px rgba(0,0,0,0.65)',
        }}
        className={`w-7 h-7 sm:w-8 sm:h-8 rounded-full border-2 flex items-center justify-center font-mono-tabular text-xs sm:text-sm font-black select-none transition-transform ${
          dragging
            ? 'scale-110 opacity-45'
            : swapTarget
              ? 'scale-125'
              : selected
                ? 'scale-110'
                : 'group-hover:scale-105'
        }`}
      >
        {shirtNumber ?? '·'}
      </span>
    </div>
  );
}

function normalizeName(value: string): string {
  return value.trim().toLowerCase();
}

function parseFormationLines(formationStr: string, outfieldCount: number): number[] {
  const nums = formationStr
    .split(/[^0-9]+/)
    .map((s) => Number(s))
    .filter((n) => Number.isFinite(n) && n > 0 && n <= 8);

  if (outfieldCount <= 0) return [];
  if (nums.length === 0) {
    if (outfieldCount >= 10) return [4, 3, 3];
    if (outfieldCount >= 6) return [Math.ceil(outfieldCount / 2), Math.floor(outfieldCount / 2)];
    return [outfieldCount];
  }

  const total = nums.reduce((acc, n) => acc + n, 0);
  if (total === outfieldCount) return nums;

  const scaled: number[] = [];
  let remaining = outfieldCount;
  for (let i = 0; i < nums.length; i++) {
    if (i === nums.length - 1) {
      if (remaining > 0) scaled.push(remaining);
    } else {
      const share = Math.max(1, Math.round((nums[i] / total) * outfieldCount));
      const take = Math.min(share, Math.max(0, remaining - (nums.length - 1 - i)));
      if (take > 0) {
        scaled.push(take);
        remaining -= take;
      }
    }
  }
  return scaled.length > 0 ? scaled : [outfieldCount];
}

function computeHalfNodes(
  players: MatchLineupPlayer[],
  formation: string,
  side: 'home' | 'away'
): PositionedNode[] {
  if (!players || players.length === 0) return [];
  const indexed = players.map((player, origIdx) => ({ player, origIdx }));
  const gkPos = indexed.findIndex((p) => isGoalkeeperPosition(p.player.position));
  const actualGkIdx = gkPos >= 0 ? gkPos : 0;
  const gk = indexed[actualGkIdx];
  const outfield = indexed.filter((_, i) => i !== actualGkIdx);

  const lines = parseFormationLines(formation, outfield.length);
  const rows: Array<Array<{ player: MatchLineupPlayer; origIdx: number }>> = [[gk]];
  let cursor = 0;
  for (const count of lines) {
    const slice = outfield.slice(cursor, cursor + count);
    if (slice.length > 0) rows.push(slice);
    cursor += count;
  }
  if (cursor < outfield.length) {
    rows.push(outfield.slice(cursor));
  }

  const orderedRows = side === 'home' ? rows : [...rows].reverse();
  const gkRowIdx = side === 'home' ? 0 : orderedRows.length - 1;
  const rowCount = orderedRows.length;

  // Positions are strictly system-determined inside each club's own half
  const yMin = side === 'home' ? 8 : 57.5;
  const yMax = side === 'home' ? 42.5 : 92;

  const nodes: PositionedNode[] = [];
  orderedRows.forEach((row, rIdx) => {
    const y =
      rowCount <= 1 ? (yMin + yMax) / 2 : yMin + (rIdx / (rowCount - 1)) * (yMax - yMin);

    row.forEach((entry, pIdx) => {
      const x = row.length === 1 ? 50 : 12 + ((pIdx + 0.5) / row.length) * 76;

      nodes.push({
        player: entry.player,
        origIdx: entry.origIdx,
        x: Number(x.toFixed(1)),
        y: Number(y.toFixed(1)),
        isGk: rIdx === gkRowIdx,
      });
    });
  });

  return nodes;
}

export function TacticalLineupPitch({
  match,
  lineups,
  events,
  lastUpdatedLabel,
  editable = false,
  onSwapPlayers,
}: TacticalLineupPitchProps) {
  const pitchRef = useRef<HTMLDivElement | null>(null);
  const [dragState, setDragState] = useState<{
    side: 'home' | 'away';
    fromIdx: number;
    pctX: number;
    pctY: number;
    hoverIdx: number | null;
    shirtNumber: number | null;
    label: string;
    kitColor: string;
    numberColor: string;
  } | null>(null);
  const [tapSwapSource, setTapSwapSource] = useState<{ side: 'home' | 'away'; origIdx: number } | null>(null);
  const [selectedPlayer, setSelectedPlayer] = useState<{
    jerseyLabel: string;
    teamName: string;
    shirtNumber: number | null;
    position: string;
    tags: string[];
  } | null>(null);
  const [zoomCoach, setZoomCoach] = useState<{ src: string; alt: string } | null>(null);

  const resolveCoachDetails = (
    explicitPhoto: string | undefined,
    selectedName: string,
    teamHeadCoach: string | undefined,
    teamPhoto: string | undefined,
    assistantProfiles: Array<{ name: string; photoUrl?: string; bio?: string }> | undefined
  ) => {
    const sel = selectedName.trim().toLowerCase();
    const head = (teamHeadCoach || '').trim().toLowerCase();
    const isHead = !sel || (Boolean(head) && sel === head);
    const asst =
      !isHead && Array.isArray(assistantProfiles)
        ? assistantProfiles.find((a) => a.name.trim().toLowerCase() === sel)
        : undefined;
    const cleanExplicit = (explicitPhoto || '').trim();
    const photo = isHead
      ? (teamPhoto || '').trim() || cleanExplicit
      : (asst?.photoUrl || '').trim() || cleanExplicit;
    const role = isHead ? 'Head Coach' : asst ? 'Assistant Coach' : 'Coach';
    const bio = asst?.bio?.trim() || '';
    return { photo, role, bio };
  };

  const getCoachInitials = (name: string) => {
    const parts = name
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    if (parts.length === 0) return 'HC';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  };

  const homeCoachName = (lineups.homeManager || match.homeTeam?.managerName || '').trim();
  const awayCoachName = (lineups.awayManager || match.awayTeam?.managerName || '').trim();
  const homeCoach = resolveCoachDetails(
    lineups.homeManagerPhotoUrl,
    homeCoachName,
    match.homeTeam?.managerName,
    match.homeTeam?.managerPhotoUrl,
    match.homeTeam?.assistantManagerProfiles
  );
  const awayCoach = resolveCoachDetails(
    lineups.awayManagerPhotoUrl,
    awayCoachName,
    match.awayTeam?.managerName,
    match.awayTeam?.managerPhotoUrl,
    match.awayTeam?.assistantManagerProfiles
  );
  const homeCoachPhoto = homeCoach.photo;
  const awayCoachPhoto = awayCoach.photo;

  const homeStarting = lineups.homeStarting || [];
  const awayStarting = lineups.awayStarting || [];
  const homeSubs = lineups.homeSubs || [];
  const awaySubs = lineups.awaySubs || [];

  const homeNodes = computeHalfNodes(homeStarting, lineups.homeFormation || '4-3-3', 'home');
  const awayNodes = computeHalfNodes(awayStarting, lineups.awayFormation || '4-2-3-1', 'away');

  const homeOutfieldBg = lineups.homeKitColor || match.homeTeam?.primaryColor || '#1D6FF2';
  const homeOutfieldNum = lineups.homeNumberColor || getContrastingTextColor(homeOutfieldBg);
  const homeGkBg = lineups.homeGkKitColor || '#F59E0B';
  const homeGkNum = lineups.homeGkNumberColor || getContrastingTextColor(homeGkBg);
  const homeTrim = match.homeTeam?.secondaryColor || '#F5C518';

  const rawAwayColor = match.awayTeam?.primaryColor || '#B91C1C';
  const defaultAwayColor =
    rawAwayColor.toLowerCase() === homeOutfieldBg.toLowerCase() ? '#DC2626' : rawAwayColor;
  const awayOutfieldBg = lineups.awayKitColor || defaultAwayColor;
  const awayOutfieldNum = lineups.awayNumberColor || getContrastingTextColor(awayOutfieldBg);
  const awayGkBg = lineups.awayGkKitColor || '#0D9488';
  const awayGkNum = lineups.awayGkNumberColor || getContrastingTextColor(awayGkBg);
  const awayTrim = match.awayTeam?.secondaryColor || '#FFFFFF';

  const lineupIdentityLookup = new Map<string, MatchLineupPlayer>();
  for (const pl of [...homeStarting, ...homeSubs, ...awayStarting, ...awaySubs]) {
    const keys = [
      normalizeName(pl.name || ''),
      normalizeName(pl.jerseyName || ''),
      normalizeName(resolveShortJerseyName(pl.name, pl.jerseyName)),
    ].filter(Boolean);
    for (const k of keys) {
      if (!lineupIdentityLookup.has(k)) {
        lineupIdentityLookup.set(k, pl);
      }
    }
  }

  const getPlayerSignals = (player: MatchLineupPlayer, teamId: number): PlayerMatchSignals => {
    const candidateNames = new Set<string>(
      [
        normalizeName(player.name || ''),
        normalizeName(player.jerseyName || ''),
        normalizeName(resolveShortJerseyName(player.name || '', player.jerseyName)),
      ].filter(Boolean)
    );
    const pId = player.playerId && player.playerId > 0 ? player.playerId : null;

    const matchesPrimary = (ev: MatchEventItem) => {
      if (pId && ev.playerId && ev.playerId > 0) {
        return ev.playerId === pId;
      }
      const evNm = normalizeName(ev.playerName || '');
      const evJn = normalizeName(ev.playerJerseyName || '');
      return Boolean((evNm && candidateNames.has(evNm)) || (evJn && candidateNames.has(evJn)));
    };
    const matchesAssist = (ev: MatchEventItem) => {
      if (pId && ev.assistPlayerId && ev.assistPlayerId > 0) {
        return ev.assistPlayerId === pId;
      }
      const asNm = normalizeName(ev.assistPlayerName || '');
      const asJn = normalizeName(ev.assistJerseyName || '');
      return Boolean((asNm && candidateNames.has(asNm)) || (asJn && candidateNames.has(asJn)));
    };

    const matching = events.filter((ev) => ev.teamId === teamId);
    let goals = 0;
    let penaltyGoals = 0;
    let penaltyMissed = 0;
    let ownGoals = 0;
    let assists = 0;
    let yellowCard = false;
    let secondYellow = false;
    let redCard = false;
    let subOffMinute: string | undefined;
    let subOnMinute: string | undefined;
    const tags: string[] = [];

    for (const ev of matching) {
      const mStr = formatEventMinuteCore(ev);
      const isPrimary = matchesPrimary(ev);
      const isAssist = matchesAssist(ev);

      if (ev.eventType === 'goal') {
        if (isPrimary) {
          goals += 1;
          tags.push(`Goal (${mStr})`);
        }
        if (isAssist) {
          assists += 1;
          tags.push(`Assist (${mStr})`);
        }
      } else if (ev.eventType === 'penalty_goal') {
        if (isPrimary) {
          penaltyGoals += 1;
          tags.push(`Penalty Scored (${mStr})`);
        }
        if (isAssist) {
          assists += 1;
          tags.push(`Assist (${mStr})`);
        }
      } else if (ev.eventType === 'penalty_missed') {
        if (isPrimary) {
          penaltyMissed += 1;
          tags.push(`Penalty Missed (${mStr})`);
        }
      } else if (ev.eventType === 'own_goal') {
        if (isPrimary) {
          ownGoals += 1;
          tags.push(`Own Goal (${mStr})`);
        }
      } else if (ev.eventType === 'yellow_card') {
        if (isPrimary) {
          yellowCard = true;
          tags.push(`Yellow Card (${mStr})`);
        }
      } else if (ev.eventType === 'second_yellow') {
        if (isPrimary) {
          secondYellow = true;
          redCard = true;
          tags.push(`2nd Yellow / Red (${mStr})`);
        }
      } else if (ev.eventType === 'red_card') {
        if (isPrimary) {
          redCard = true;
          tags.push(`Red Card (${mStr})`);
        }
      } else if (ev.eventType === 'substitution') {
        if (isPrimary) {
          subOnMinute = mStr;
          tags.push(`Subbed On (${mStr})`);
        }
        if (isAssist) {
          subOffMinute = mStr;
          tags.push(`Subbed Off (${mStr})`);
        }
      }
    }

    return {
      goals,
      penaltyGoals,
      penaltyMissed,
      ownGoals,
      assists,
      yellowCard,
      secondYellow,
      redCard,
      subOffMinute,
      subOnMinute,
      tags,
    };
  };

  const homeSubEvents = events
    .filter((ev) => ev.teamId === match.homeTeamId && ev.eventType === 'substitution')
    .sort((a, b) => a.minute - b.minute || a.id - b.id);
  const awaySubEvents = events
    .filter((ev) => ev.teamId === match.awayTeamId && ev.eventType === 'substitution')
    .sort((a, b) => a.minute - b.minute || a.id - b.id);

  const maxSubRows = Math.max(homeSubEvents.length, awaySubEvents.length);
  const maxBenchRows = Math.max(homeSubs.length, awaySubs.length);

  const renderPlayerActionTags = (signals: PlayerMatchSignals) => (
    <>
      {(signals.penaltyGoals > 0 ||
        signals.penaltyMissed > 0 ||
        signals.goals > 0 ||
        signals.ownGoals > 0) && (
        <div className="absolute -top-2 -left-2 flex items-center gap-0.5 z-20 pointer-events-none">
          {signals.penaltyGoals > 0 && (
            <PenaltyScoredIcon
              onDarkPitch
              className="w-6 h-3.5 sm:w-7 sm:h-4"
              title={`Penalty Scored (${signals.penaltyGoals})`}
            />
          )}
          {signals.penaltyMissed > 0 && (
            <PenaltyMissedIcon
              onDarkPitch
              className="w-6 h-3.5 sm:w-7 sm:h-4"
              title={`Penalty Missed (${signals.penaltyMissed})`}
            />
          )}
          {signals.goals > 0 && (
            <span className="relative inline-flex">
              <FootballBallIcon
                onDarkPitch
                className="w-3.5 h-3.5 sm:w-4 sm:h-4"
                title={`Goal (${signals.goals})`}
              />
              {signals.goals > 1 && (
                <span className="absolute -top-1.5 -right-1.5 px-1 rounded-full bg-[#F5C518] text-[#071428] text-[8px] font-black leading-tight">
                  {signals.goals}
                </span>
              )}
            </span>
          )}
          {signals.ownGoals > 0 && (
            <FootballBallIcon onDarkPitch ownGoal className="w-3.5 h-3.5" title="Own Goal" />
          )}
        </div>
      )}

      {signals.assists > 0 && (
        <div className="absolute -bottom-0.5 -left-2 z-20 pointer-events-none">
          <span className="relative inline-flex">
            <FootballBootIcon
              onDarkPitch
              className="w-3.5 h-3.5 sm:w-4 sm:h-4"
              title={`Assist (${signals.assists})`}
            />
            {signals.assists > 1 && (
              <span className="absolute -top-1.5 -right-1.5 px-1 rounded-full bg-[#60A5FA] text-[#071428] text-[8px] font-black leading-tight">
                {signals.assists}
              </span>
            )}
          </span>
        </div>
      )}

      {signals.secondYellow ? (
        <span
          className="absolute -top-2 -right-2 z-20 pointer-events-none inline-flex items-center justify-center"
          title="Second Yellow / Red card"
        >
          <SecondYellowCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow" />
        </span>
      ) : signals.redCard ? (
        <span
          className="absolute -top-2 -right-2 z-20 pointer-events-none inline-flex items-center justify-center"
          title="Red card"
        >
          <RedCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow" />
        </span>
      ) : signals.yellowCard ? (
        <span
          className="absolute -top-2 -right-2 z-20 pointer-events-none inline-flex items-center justify-center"
          title="Yellow card"
        >
          <YellowCardIcon className="w-3.5 h-3.5 sm:w-4 sm:h-4 drop-shadow" />
        </span>
      ) : null}

      {signals.subOffMinute !== undefined && (
        <div className="absolute -bottom-0.5 -right-2 z-20 pointer-events-none">
          <SubOffBadge minute={signals.subOffMinute} />
        </div>
      )}
    </>
  );

  const handleNodePointerDown = (
    e: React.PointerEvent<HTMLButtonElement>,
    side: 'home' | 'away',
    node: PositionedNode,
    teamName: string,
    signals: PlayerMatchSignals,
    kitColor: string,
    numberColor: string
  ) => {
    const jerseyLabel = formatLineupPlayerName(node.player.name, node.player.jerseyName);
    if (!editable || !onSwapPlayers || !pitchRef.current) return;
    e.preventDefault();

    const startX = e.clientX;
    const startY = e.clientY;
    const sameSideNodes = side === 'home' ? homeNodes : awayNodes;
    let hasMoved = false;
    let latestHoverIdx: number | null = null;

    const findNearestTeammate = (clientX: number, clientY: number): number | null => {
      if (!pitchRef.current) return null;
      const rect = pitchRef.current.getBoundingClientRect();
      let closestIdx: number | null = null;
      let bestDist = 44; // px threshold for comfortable drag-to-swap hit area
      for (const candidate of sameSideNodes) {
        if (candidate.origIdx === node.origIdx) continue;
        const cx = rect.left + (candidate.x / 100) * rect.width;
        const cy = rect.top + (candidate.y / 100) * rect.height;
        const d = Math.hypot(clientX - cx, clientY - cy);
        if (d < bestDist) {
          bestDist = d;
          closestIdx = candidate.origIdx;
        }
      }
      return closestIdx;
    };

    const onPointerMove = (moveEvent: PointerEvent) => {
      if (!pitchRef.current) return;
      const dist = Math.hypot(moveEvent.clientX - startX, moveEvent.clientY - startY);
      if (dist > 6) {
        hasMoved = true;
      }
      if (!hasMoved) return;

      const rect = pitchRef.current.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      const rawPctX = ((moveEvent.clientX - rect.left) / rect.width) * 100;
      const rawPctY = ((moveEvent.clientY - rect.top) / rect.height) * 100;
      const minY = side === 'home' ? 5 : 53;
      const maxY = side === 'home' ? 47 : 95;

      latestHoverIdx = findNearestTeammate(moveEvent.clientX, moveEvent.clientY);
      setDragState({
        side,
        fromIdx: node.origIdx,
        pctX: Math.max(4, Math.min(96, rawPctX)),
        pctY: Math.max(minY, Math.min(maxY, rawPctY)),
        hoverIdx: latestHoverIdx,
        shirtNumber: node.player.shirtNumber,
        label: jerseyLabel,
        kitColor,
        numberColor,
      });
    };

    const onPointerUp = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      setDragState(null);

      if (hasMoved) {
        if (latestHoverIdx !== null && latestHoverIdx !== node.origIdx) {
          onSwapPlayers(side, node.origIdx, latestHoverIdx);
          setTapSwapSource(null);
        }
        return;
      }

      // Tap-to-swap fallback (also displays selected player info)
      if (tapSwapSource && tapSwapSource.side === side) {
        if (tapSwapSource.origIdx === node.origIdx) {
          setTapSwapSource(null);
        } else {
          onSwapPlayers(side, tapSwapSource.origIdx, node.origIdx);
          setTapSwapSource(null);
        }
      } else {
        setTapSwapSource({ side, origIdx: node.origIdx });
        setSelectedPlayer({
          jerseyLabel,
          teamName,
          shirtNumber: node.player.shirtNumber,
          position: normalizePlayerPosition(node.player.position),
          tags: signals.tags,
        });
      }
    };

    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp, { once: true });
  };

  const renderNode = (
    node: PositionedNode,
    side: 'home' | 'away',
    teamId: number,
    teamName: string,
    kitColor: string,
    numberColor: string,
    trimColor: string
  ) => {
    const signals = getPlayerSignals(node.player, teamId);
    const displayTag = formatLineupPlayerName(node.player.name, node.player.jerseyName);
    const isTapSelected =
      editable && tapSwapSource?.side === side && tapSwapSource?.origIdx === node.origIdx;
    const isInspectSelected =
      !editable &&
      selectedPlayer?.jerseyLabel === displayTag &&
      selectedPlayer?.teamName === teamName;
    const isDragging = dragState?.side === side && dragState?.fromIdx === node.origIdx;
    const isSwapTarget =
      (dragState?.side === side && dragState?.hoverIdx === node.origIdx) || isTapSelected;

    return (
      <button
        key={`${teamId}-${node.origIdx}-${node.player.name}`}
        type="button"
        style={{
          left: `${node.x}%`,
          top: `${node.y}%`,
          transform: 'translate(-50%, -50%)',
        }}
        onPointerDown={(e) =>
          handleNodePointerDown(e, side, node, teamName, signals, kitColor, numberColor)
        }
        onClick={() => {
          if (editable) return;
          setSelectedPlayer({
            jerseyLabel: displayTag,
            teamName,
            shirtNumber: node.player.shirtNumber,
            position: normalizePlayerPosition(node.player.position),
            tags: signals.tags,
          });
        }}
        className={`absolute z-10 group flex flex-col items-center justify-start focus:outline-none ${
          editable ? 'cursor-grab active:cursor-grabbing touch-none' : 'cursor-pointer'
        }`}
      >
        <div className="relative">
          <CircleTokenBadge
            shirtNumber={node.player.shirtNumber}
            kitColor={kitColor}
            numberColor={numberColor}
            trimColor={trimColor}
            isCaptain={node.player.isCaptain}
            selected={isInspectSelected || isTapSelected}
            dragging={isDragging}
            swapTarget={isSwapTarget}
          />
          {renderPlayerActionTags(signals)}
        </div>

        <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[#071428]/85 backdrop-blur-[1px] text-[10px] sm:text-xs font-semibold text-white text-center leading-tight max-w-[88px] sm:max-w-[116px] truncate shadow inline-flex items-center gap-0.5">
          <span className="truncate">{displayTag}</span>
          {node.player.isCaptain && (
            <span className="text-[#F5C518] font-black shrink-0">(C)</span>
          )}
        </span>
      </button>
    );
  };

  const renderSubCard = (ev: MatchEventItem | undefined) => {
    if (!ev) return <div className="py-2 px-1.5 sm:px-3" />;
    const minStr = formatEventMinuteCore(ev);
    const outRecord = ev.assistPlayerName
      ? lineupIdentityLookup.get(normalizeName(ev.assistPlayerName))
      : undefined;
    const inRecord = ev.playerName
      ? lineupIdentityLookup.get(normalizeName(ev.playerName))
      : undefined;
    const subOutLabel = ev.assistPlayerName
      ? formatLineupPlayerName(
          outRecord?.name || ev.assistPlayerName,
          ev.assistJerseyName || outRecord?.jerseyName
        )
      : '';
    const subInLabel = formatLineupPlayerName(
      inRecord?.name || ev.playerName,
      ev.playerJerseyName || inRecord?.jerseyName
    );

    const reasonTag =
      ev.subReason === 'injury'
        ? { label: 'Injury', cls: 'bg-rose-500/15 text-rose-500 dark:text-rose-300 border-rose-500/30' }
        : ev.subReason === 'tactical'
          ? { label: 'Tactical', cls: 'bg-sky-500/15 text-sky-600 dark:text-sky-300 border-sky-500/30' }
          : null;

    return (
      <div className="py-2 px-1.5 sm:px-3 flex items-center gap-1 text-[11px] sm:text-xs">
        <span className="font-mono-tabular font-bold text-slate-600 dark:text-slate-300 w-6 sm:w-8 shrink-0">
          {minStr}
        </span>
        <div className="space-y-0.5 min-w-0 flex-1">
          {subOutLabel && (
            <div className="flex items-center gap-1 min-w-0">
              <SubOffBadge minute={minStr} />
              <span className="text-slate-600 dark:text-slate-300 truncate">{subOutLabel}</span>
            </div>
          )}
          <div className="flex items-center gap-1 min-w-0">
            <SubOnBadge minute={minStr} />
            <span className="text-slate-900 dark:text-white font-semibold truncate">{subInLabel}</span>
            {reasonTag && (
              <span className={`ml-auto px-1.5 py-0.2 rounded border text-[9px] font-bold shrink-0 ${reasonTag.cls}`}>
                {reasonTag.label}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };

  const renderBenchRowSide = (sub: MatchLineupPlayer | undefined, teamId: number | null) => {
    if (!sub) return <span />;
    const sig = teamId ? getPlayerSignals(sub, teamId) : {
      goals: 0, assists: 0, yellowCard: false, secondYellow: false, redCard: false, penaltyGoals: 0, penaltyMissed: 0, subOnMinute: undefined, subOffMinute: undefined, saves: 0, tags: [] as string[],
    };
    return (
      <>
        <div className="flex items-center gap-1.5 min-w-0">
          {sig.subOnMinute !== undefined ? (
            <SubOnBadge minute={sig.subOnMinute} />
          ) : (
            <span className="min-w-[20px] px-1 py-0.5 rounded bg-amber-500/15 border border-amber-500/30 shrink-0 font-mono-tabular text-[10px] font-bold text-amber-700 dark:text-amber-300 text-center">
              {sub.shirtNumber ?? '·'}
            </span>
          )}
          <span className="text-amber-900 dark:text-amber-100 font-semibold truncate">
            {formatLineupPlayerName(sub.name, sub.jerseyName)}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {sig.penaltyGoals > 0 && <PenaltyScoredIcon className="w-6 h-3.5" />}
          {sig.penaltyMissed > 0 && <PenaltyMissedIcon className="w-6 h-3.5" />}
          {sig.goals > 0 && <FootballBallIcon className="w-3.5 h-3.5" />}
          {sig.assists > 0 && <FootballBootIcon className="w-3.5 h-3.5" />}
          {sig.yellowCard && !sig.secondYellow && (
            <YellowCardIcon className="w-3 h-3" title="Yellow card" />
          )}
          {sig.secondYellow ? (
            <SecondYellowCardIcon className="w-3.5 h-3.5" title="Second Yellow / Red" />
          ) : sig.redCard ? (
            <RedCardIcon className="w-3 h-3" title="Red card" />
          ) : null}
        </div>
      </>
    );
  };

  return (
    <div className="bg-white dark:bg-[#091833] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden shadow-xl">
      {/* Confirmation Banner */}
      <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-2.5 border-b border-slate-200 dark:border-[#18315A] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
        <span>
          {editable
            ? tapSwapSource
              ? 'Tap any teammate on the same half to swap positions (tap same player to cancel).'
              : 'System locks pitch geometry. Drag any player onto a teammate (or tap two teammates) to swap positions.'
            : `Line-ups are confirmed.${lastUpdatedLabel ? ` Last update: ${lastUpdatedLabel}` : ''}`}
        </span>
        <span className="font-mono-tabular text-[11px] text-[#1D6FF2] dark:text-[#F5C518] font-semibold">
          {match.homeTeam?.shortName} {lineups.homeFormation || '4-3-3'} vs{' '}
          {lineups.awayFormation || '4-2-3-1'} {match.awayTeam?.shortName}
        </span>
      </div>

      {/* Top Team Bar (Home) */}
      <div className="bg-[#113D23] border-b border-white/15 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <TeamBadge
            name={match.homeTeam?.name ?? 'Home'}
            shortName={match.homeTeam?.shortName}
            badgeUrl={match.homeTeam?.badgeUrl}
            primaryColor={match.homeTeam?.primaryColor}
            secondaryColor={match.homeTeam?.secondaryColor}
            redCardsCount={match.redCardsHome}
            size={24}
          />
          <span className="font-display text-base sm:text-lg font-extrabold text-white truncate">
            {match.homeTeam?.name}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {homeCoachPhoto && (
            <button
              type="button"
              onClick={() =>
                setZoomCoach({
                  src: homeCoachPhoto,
                  alt: `${homeCoachName || 'Head Coach'} (${match.homeTeam?.name ?? 'Home'})`,
                })
              }
              title={`Coach: ${homeCoachName || 'Head Coach'} (tap to zoom)`}
              className="rounded-full overflow-hidden border border-[#F5C518]/75 shrink-0 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#F5C518]"
            >
              <img
                src={homeCoachPhoto}
                alt={homeCoachName || 'Home coach'}
                className="w-7 h-7 object-cover block"
                referrerPolicy="no-referrer"
              />
            </button>
          )}
          <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518] bg-[#071428]/70 px-2.5 py-0.5 rounded">
            {lineups.homeFormation || '4-3-3'}
          </span>
        </div>
      </div>

      {/* Procedurally Generated Stadium Pitch Container */}
      <div className="relative bg-[#0B2316] p-2 sm:p-3.5">
        <div
          ref={pitchRef}
          className="relative w-full h-[560px] sm:h-[700px] overflow-hidden rounded-lg shadow-[inset_0_0_40px_rgba(0,0,0,0.45)] select-none"
        >
          {/* Procedural Multi-Layer Pitch SVG */}
          <svg
            viewBox="0 0 120 176"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              <pattern id="itex-mow-stripes" width="120" height="22" patternUnits="userSpaceOnUse">
                <rect x="0" y="0" width="120" height="11" fill="#2F6E2C" />
                <rect x="0" y="11" width="120" height="11" fill="#377D33" />
              </pattern>
              <radialGradient id="itex-pitch-floodlight" cx="50%" cy="50%" r="65%">
                <stop offset="0%" stopColor="rgba(190,255,170,0.13)" />
                <stop offset="65%" stopColor="rgba(0,0,0,0)" />
                <stop offset="100%" stopColor="rgba(2,14,8,0.42)" />
              </radialGradient>
              <pattern id="itex-goal-net" width="2.2" height="2.2" patternUnits="userSpaceOnUse">
                <path d="M 2.2 0 L 0 0 0 2.2" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.3" />
              </pattern>
            </defs>

            <rect x="0" y="0" width="120" height="176" fill="url(#itex-mow-stripes)" />
            <rect x="0" y="0" width="120" height="176" fill="url(#itex-pitch-floodlight)" />

            <rect x="49" y="1.2" width="22" height="4.8" fill="url(#itex-goal-net)" stroke="rgba(255,255,255,0.75)" strokeWidth="0.6" />
            <rect x="49" y="170" width="22" height="4.8" fill="url(#itex-goal-net)" stroke="rgba(255,255,255,0.75)" strokeWidth="0.6" />

            <rect x="1.2" y="65" width="2.4" height="16" fill="rgba(15,23,42,0.55)" stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" />
            <rect x="1.2" y="95" width="2.4" height="16" fill="rgba(15,23,42,0.55)" stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" />

            <rect x="4.5" y="6" width="111" height="164" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />

            <path d="M 4.5 9.2 A 3.2 3.2 0 0 0 7.7 6" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 112.3 6 A 3.2 3.2 0 0 0 115.5 9.2" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 4.5 166.8 A 3.2 3.2 0 0 1 7.7 170" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 112.3 170 A 3.2 3.2 0 0 1 115.5 166.8" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />

            <rect x="26" y="6" width="68" height="23" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <rect x="42" y="6" width="36" height="8.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 47 29 A 15 11 0 0 0 73 29" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <circle cx="60" cy="21" r="0.8" fill="rgba(255,255,255,0.85)" />

            <line x1="4.5" y1="88" x2="115.5" y2="88" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />
            <circle cx="60" cy="88" r="13.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />
            <circle cx="60" cy="88" r="1" fill="rgba(255,255,255,0.85)" />

            <rect x="26" y="147" width="68" height="23" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <rect x="42" y="161.5" width="36" height="8.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 47 147 A 15 11 0 0 1 73 147" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <circle cx="60" cy="155" r="0.8" fill="rgba(255,255,255,0.85)" />
          </svg>

          {/* Home Half (strictly top half) */}
          {homeNodes.map((node) =>
            renderNode(
              node,
              'home',
              match.homeTeamId ?? 0,
              match.homeTeam?.name ?? match.homePlaceholder ?? 'Home',
              node.isGk ? homeGkBg : homeOutfieldBg,
              node.isGk ? homeGkNum : homeOutfieldNum,
              homeTrim
            )
          )}

          {/* Away Half (strictly bottom half) */}
          {awayNodes.map((node) =>
            renderNode(
              node,
              'away',
              match.awayTeamId ?? 0,
              match.awayTeam?.name ?? match.awayPlaceholder ?? 'Away',
              node.isGk ? awayGkBg : awayOutfieldBg,
              node.isGk ? awayGkNum : awayOutfieldNum,
              awayTrim
            )
          )}

          {/* Floating drag-to-swap preview token */}
          {dragState && (
            <div
              style={{
                left: `${dragState.pctX}%`,
                top: `${dragState.pctY}%`,
                transform: 'translate(-50%, -50%)',
              }}
              className="absolute z-40 pointer-events-none flex flex-col items-center"
            >
              <span
                style={{
                  backgroundColor: dragState.kitColor,
                  color: dragState.numberColor,
                  borderColor: '#F5C518',
                  boxShadow: '0 8px 20px rgba(0,0,0,0.8)',
                }}
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-full border-2 flex items-center justify-center font-mono-tabular text-xs sm:text-sm font-black scale-110"
              >
                {dragState.shirtNumber ?? '·'}
              </span>
              <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[#071428]/90 text-[10px] font-bold text-[#F5C518] shadow">
                {dragState.label}
              </span>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Team Bar (Away) */}
      <div className="bg-[#113D23] border-t border-white/15 px-4 py-2.5 flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <TeamBadge
            name={match.awayTeam?.name ?? 'Away'}
            shortName={match.awayTeam?.shortName}
            badgeUrl={match.awayTeam?.badgeUrl}
            primaryColor={match.awayTeam?.primaryColor}
            secondaryColor={match.awayTeam?.secondaryColor}
            redCardsCount={match.redCardsAway}
            size={24}
          />
          <span className="font-display text-base sm:text-lg font-extrabold text-white truncate">
            {match.awayTeam?.name}
          </span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          {awayCoachPhoto && (
            <button
              type="button"
              onClick={() =>
                setZoomCoach({
                  src: awayCoachPhoto,
                  alt: `${awayCoachName || 'Head Coach'} (${match.awayTeam?.name ?? 'Away'})`,
                })
              }
              title={`Coach: ${awayCoachName || 'Head Coach'} (tap to zoom)`}
              className="rounded-full overflow-hidden border border-[#F5C518]/75 shrink-0 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#F5C518]"
            >
              <img
                src={awayCoachPhoto}
                alt={awayCoachName || 'Away coach'}
                className="w-7 h-7 object-cover block"
                referrerPolicy="no-referrer"
              />
            </button>
          )}
          <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518] bg-[#071428]/70 px-2.5 py-0.5 rounded">
            {lineups.awayFormation || '4-2-3-1'}
          </span>
        </div>
      </div>

      {/* Interactive Player Inspection Bar (shown only when a player is tapped) */}
      {selectedPlayer && (
        <div className="bg-slate-50 dark:bg-[#071428] border-t border-slate-200 dark:border-[#18315A] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-2 text-slate-900 dark:text-white font-semibold">
            <span className="font-mono-tabular text-[#1D6FF2] dark:text-[#F5C518]">#{selectedPlayer.shirtNumber ?? '-'}</span>
            <span>{selectedPlayer.jerseyLabel}</span>
            <span className="text-slate-500 dark:text-slate-400">({selectedPlayer.teamName} · {selectedPlayer.position})</span>
            {selectedPlayer.tags.length > 0 && (
              <span className="text-emerald-600 dark:text-emerald-300">· {selectedPlayer.tags.join(' · ')}</span>
            )}
          </div>
        </div>
      )}

      {/* Substitutions Section (Two-column Home | Away) */}
      <div className="border-t border-slate-200 dark:border-[#18315A]">
        <div className="bg-slate-100 dark:bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-[#18315A]">
          Substitutions:
        </div>
        {maxSubRows === 0 ? (
          <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">No substitutions made yet.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
            {Array.from({ length: maxSubRows }).map((_, idx) => (
              <div key={`sub-row-${idx}`} className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-[#172D52]">
                {renderSubCard(homeSubEvents[idx])}
                {renderSubCard(awaySubEvents[idx])}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Substitute Players Bench (Two-column Home | Away) */}
      <div className="border-t border-slate-200 dark:border-[#18315A]">
        <div className="bg-slate-100 dark:bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-[#18315A]">
          Substitute players:
        </div>
        {maxBenchRows === 0 ? (
          <p className="px-4 py-3 text-xs text-slate-500 dark:text-slate-400">No substitute players listed.</p>
        ) : (
          <div className="divide-y divide-slate-200 dark:divide-[#172D52]">
            {Array.from({ length: maxBenchRows }).map((_, idx) => (
              <div key={`bench-row-${idx}`} className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-[#172D52]">
                <div className="py-2 px-2 sm:px-3 flex items-center justify-between gap-2 text-xs min-w-0">
                  {renderBenchRowSide(homeSubs[idx], match.homeTeamId)}
                </div>
                <div className="py-2 px-2 sm:px-3 flex items-center justify-between gap-2 text-xs min-w-0">
                  {renderBenchRowSide(awaySubs[idx], match.awayTeamId)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Coaches Section (Two-column Home | Away) */}
      <div className="border-t border-slate-200 dark:border-[#18315A]">
        <div className="bg-slate-100 dark:bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-800 dark:text-slate-200 border-b border-slate-200 dark:border-[#18315A]">
          Coaches:
        </div>
        <div className="grid grid-cols-2 divide-x divide-slate-200 dark:divide-[#172D52] text-xs sm:text-sm">
          <div className="py-3 px-3 sm:px-4 flex items-center gap-2.5 min-w-0">
            {homeCoachPhoto ? (
              <button
                type="button"
                onClick={() =>
                  setZoomCoach({
                    src: homeCoachPhoto,
                    alt: `${homeCoachName || 'Head Coach'} (${match.homeTeam?.name ?? 'Home'})`,
                  })
                }
                title="Tap to zoom"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full overflow-hidden border-2 border-[#1D6FF2]/40 dark:border-[#F5C518]/60 shrink-0 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
              >
                <img
                  src={homeCoachPhoto}
                  alt={homeCoachName || 'Home coach'}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </button>
            ) : (
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-200 dark:bg-[#13294E] border border-slate-300 dark:border-[#1E3A6B] flex items-center justify-center text-[11px] font-extrabold text-slate-600 dark:text-slate-300 shrink-0">
                {getCoachInitials(homeCoachName)}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white truncate">
                {homeCoachName || 'TBA'}
              </p>
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                {homeCoach.role}
              </p>
              {homeCoach.bio && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                  {homeCoach.bio}
                </p>
              )}
            </div>
          </div>
          <div className="py-3 px-3 sm:px-4 flex items-center gap-2.5 min-w-0">
            {awayCoachPhoto ? (
              <button
                type="button"
                onClick={() =>
                  setZoomCoach({
                    src: awayCoachPhoto,
                    alt: `${awayCoachName || 'Head Coach'} (${match.awayTeam?.name ?? 'Away'})`,
                  })
                }
                title="Tap to zoom"
                className="w-10 h-10 sm:w-11 sm:h-11 rounded-full overflow-hidden border-2 border-[#1D6FF2]/40 dark:border-[#F5C518]/60 shrink-0 cursor-zoom-in focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
              >
                <img
                  src={awayCoachPhoto}
                  alt={awayCoachName || 'Away coach'}
                  className="w-full h-full object-cover"
                  referrerPolicy="no-referrer"
                />
              </button>
            ) : (
              <span className="w-10 h-10 sm:w-11 sm:h-11 rounded-full bg-slate-200 dark:bg-[#13294E] border border-slate-300 dark:border-[#1E3A6B] flex items-center justify-center text-[11px] font-extrabold text-slate-600 dark:text-slate-300 shrink-0">
                {getCoachInitials(awayCoachName)}
              </span>
            )}
            <div className="min-w-0">
              <p className="font-semibold text-slate-900 dark:text-white truncate">
                {awayCoachName || 'TBA'}
              </p>
              <p className="text-[10px] font-medium text-slate-500 dark:text-slate-400 uppercase tracking-wide">
                {awayCoach.role}
              </p>
              {awayCoach.bio && (
                <p className="text-[11px] text-slate-600 dark:text-slate-300 mt-0.5 line-clamp-2">
                  {awayCoach.bio}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>

      <ImageLightboxModal
        open={Boolean(zoomCoach)}
        src={zoomCoach?.src || ''}
        alt={zoomCoach?.alt || ''}
        caption={zoomCoach?.alt}
        onClose={() => setZoomCoach(null)}
      />
    </div>
  );
}

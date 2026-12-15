import { useState } from 'react';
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
} from './MatchEventIcons.tsx';
import { TeamBadge } from './TeamBadge.tsx';

interface TacticalLineupPitchProps {
  match: FixtureItem;
  lineups: MatchLineups;
  events: MatchEventItem[];
  lastUpdatedLabel?: string;
}

interface PlayerMatchSignals {
  goals: number;
  penaltyGoals: number;
  penaltyMissed: number;
  ownGoals: number;
  assists: number;
  yellowCard: boolean;
  redCard: boolean;
  subOffMinute?: number;
  subOnMinute?: number;
  tags: string[];
}

function SubOffBadge({ minute }: { minute?: number }) {
  return (
    <span
      title={minute ? `Substituted off (${minute}')` : 'Substituted off'}
      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#DC2626] border border-white/85 text-white shadow"
    >
      <svg viewBox="0 0 16 16" className="w-2.5 h-2.5" fill="currentColor" aria-hidden="true">
        <path d="M8 12.5L3.5 7.5H6.5V3.5H9.5V7.5H12.5L8 12.5Z" />
      </svg>
    </span>
  );
}

function SubOnBadge({ minute }: { minute?: number }) {
  return (
    <span
      title={minute ? `Substituted on (${minute}')` : 'Substituted on'}
      className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#16A34A] border border-white/80 text-white shrink-0 shadow"
    >
      <svg viewBox="0 0 16 16" className="w-2.5 h-2.5" fill="currentColor" aria-hidden="true">
        <path d="M8 3.5L12.5 8.5H9.5V12.5H6.5V8.5H3.5L8 3.5Z" />
      </svg>
    </span>
  );
}

function JerseyTokenSvg({
  shirtNumber,
  primaryColor,
  secondaryColor,
  isGk,
  selected,
}: {
  shirtNumber: number | null;
  primaryColor: string;
  secondaryColor: string;
  isGk: boolean;
  selected: boolean;
}) {
  const fill = isGk ? '#0D2B6B' : primaryColor;
  const trim = isGk ? '#F5C518' : secondaryColor;

  return (
    <svg
      viewBox="0 0 48 46"
      className={`w-10 h-10 sm:w-12 sm:h-11 drop-shadow-[0_4px_5px_rgba(0,0,0,0.65)] transition-transform ${
        selected ? 'scale-110' : 'group-hover:scale-105'
      }`}
      aria-hidden="true"
    >
      {/* Subtle ground shadow */}
      <ellipse cx="24" cy="43" rx="13" ry="2.4" fill="rgba(0,0,0,0.42)" />
      {/* Jersey body & sleeves */}
      <path
        d="M15 5L6 11L9.5 19L13.5 17V40H34.5V17L38.5 19L42 11L33 5C30.8 8.2 27.6 9.5 24 9.5C20.4 9.5 17.2 8.2 15 5Z"
        fill={fill}
        stroke={selected ? '#F5C518' : '#FFFFFF'}
        strokeWidth={selected ? '2.2' : '1.6'}
        strokeLinejoin="round"
      />
      {/* Subtle center sash / collar highlight */}
      <path
        d="M18.2 6.5C19.8 9.2 21.8 10.4 24 10.4C26.2 10.4 28.2 9.2 29.8 6.5"
        fill="none"
        stroke={trim}
        strokeWidth="2.1"
        strokeLinecap="round"
      />
      <path
        d="M7.5 12.2L10.3 17.5M40.5 12.2L37.7 17.5"
        stroke={trim}
        strokeWidth="2"
        strokeLinecap="round"
      />
      {/* Shirt number */}
      <text
        x="24"
        y="28.5"
        textAnchor="middle"
        fill="#FFFFFF"
        fontSize="14"
        fontWeight="900"
        fontFamily="'JetBrains Mono', ui-monospace, monospace"
        style={{ textShadow: '0 1px 2px rgba(0,0,0,0.8)' }}
      >
        {shirtNumber ?? '·'}
      </text>
    </svg>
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

function buildPitchRows(players: MatchLineupPlayer[], formation: string): MatchLineupPlayer[][] {
  if (!players || players.length === 0) return [];
  const gkIdx = players.findIndex((p) => p.position.toUpperCase() === 'GK');
  const gk = gkIdx >= 0 ? players[gkIdx] : players[0];
  const outfield = players.filter((_, idx) => idx !== (gkIdx >= 0 ? gkIdx : 0));

  const lines = parseFormationLines(formation, outfield.length);
  const rows: MatchLineupPlayer[][] = [[gk]];
  let cursor = 0;
  for (const count of lines) {
    const slice = outfield.slice(cursor, cursor + count);
    if (slice.length > 0) rows.push(slice);
    cursor += count;
  }
  if (cursor < outfield.length) {
    rows.push(outfield.slice(cursor));
  }
  return rows;
}

function shortPitchName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  if (parts.length <= 1) return fullName;
  if (fullName.length <= 13) return fullName;
  return `${parts[0][0]}. ${parts.slice(1).join(' ')}`;
}

export function TacticalLineupPitch({
  match,
  lineups,
  events,
  lastUpdatedLabel,
}: TacticalLineupPitchProps) {
  const [selectedPlayer, setSelectedPlayer] = useState<{
    name: string;
    teamName: string;
    shirtNumber: number | null;
    position: string;
    tags: string[];
  } | null>(null);

  const homeStarting = lineups.homeStarting || [];
  const awayStarting = lineups.awayStarting || [];
  const homeSubs = lineups.homeSubs || [];
  const awaySubs = lineups.awaySubs || [];

  const homeRows = buildPitchRows(homeStarting, lineups.homeFormation || '4-3-3');
  const awayRows = buildPitchRows(awayStarting, lineups.awayFormation || '4-2-3-1').reverse();

  const homeColor = match.homeTeam?.primaryColor || '#1D6FF2';
  const homeTrim = match.homeTeam?.secondaryColor || '#F5C518';
  const rawAwayColor = match.awayTeam?.primaryColor || '#B91C1C';
  const awayColor =
    rawAwayColor.toLowerCase() === homeColor.toLowerCase() ? '#DC2626' : rawAwayColor;
  const awayTrim = match.awayTeam?.secondaryColor || '#FFFFFF';

  const getPlayerSignals = (playerName: string, teamId: number): PlayerMatchSignals => {
    const target = normalizeName(playerName);
    const matching = events.filter((ev) => ev.teamId === teamId);
    let goals = 0;
    let penaltyGoals = 0;
    let penaltyMissed = 0;
    let ownGoals = 0;
    let assists = 0;
    let yellowCard = false;
    let redCard = false;
    let subOffMinute: number | undefined;
    let subOnMinute: number | undefined;
    const tags: string[] = [];

    for (const ev of matching) {
      const pName = normalizeName(ev.playerName || '');
      const aName = normalizeName(ev.assistPlayerName || '');

      if (ev.eventType === 'goal') {
        if (pName === target) {
          goals += 1;
          tags.push(`Goal (${ev.minute}')`);
        }
        if (aName === target) {
          assists += 1;
          tags.push(`Assist (${ev.minute}')`);
        }
      } else if (ev.eventType === 'penalty_goal') {
        if (pName === target) {
          penaltyGoals += 1;
          tags.push(`Penalty Scored (${ev.minute}')`);
        }
        if (aName === target) {
          assists += 1;
          tags.push(`Assist (${ev.minute}')`);
        }
      } else if (ev.eventType === 'penalty_missed') {
        if (pName === target) {
          penaltyMissed += 1;
          tags.push(`Penalty Missed (${ev.minute}')`);
        }
      } else if (ev.eventType === 'own_goal') {
        if (pName === target) {
          ownGoals += 1;
          tags.push(`Own Goal (${ev.minute}')`);
        }
      } else if (ev.eventType === 'yellow_card') {
        if (pName === target) {
          yellowCard = true;
          tags.push(`Yellow Card (${ev.minute}')`);
        }
      } else if (ev.eventType === 'red_card') {
        if (pName === target) {
          redCard = true;
          tags.push(`Red Card (${ev.minute}')`);
        }
      } else if (ev.eventType === 'substitution') {
        if (pName === target) {
          subOnMinute = ev.minute;
          tags.push(`Subbed On (${ev.minute}')`);
        }
        if (aName === target) {
          subOffMinute = ev.minute;
          tags.push(`Subbed Off (${ev.minute}')`);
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
      {/* Top-Left: Penalty Scored / Penalty Missed / Regular Goal / Own Goal */}
      {(signals.penaltyGoals > 0 ||
        signals.penaltyMissed > 0 ||
        signals.goals > 0 ||
        signals.ownGoals > 0) && (
        <div className="absolute -top-2 -left-2 flex items-center gap-0.5 z-20">
          {signals.penaltyGoals > 0 && (
            <PenaltyScoredIcon
              className="w-5 h-4 sm:w-[22px] sm:h-[18px]"
              title={`Penalty Scored (${signals.penaltyGoals})`}
            />
          )}
          {signals.penaltyMissed > 0 && (
            <PenaltyMissedIcon
              className="w-5 h-4 sm:w-[22px] sm:h-[18px]"
              title={`Penalty Missed (${signals.penaltyMissed})`}
            />
          )}
          {signals.goals > 0 && (
            <span className="relative inline-flex">
              <FootballBallIcon
                className="w-4 h-4 sm:w-[18px] sm:h-[18px]"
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
            <FootballBallIcon ownGoal className="w-4 h-4" title="Own Goal" />
          )}
        </div>
      )}

      {/* Bottom-Left: Assist Football Boot */}
      {signals.assists > 0 && (
        <div className="absolute -bottom-0.5 -left-2 z-20">
          <span className="relative inline-flex">
            <FootballBootIcon
              className="w-4 h-4 sm:w-[18px] sm:h-[18px]"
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

      {/* Top-Right: Yellow or Red Card */}
      {signals.redCard ? (
        <span
          title="Red card"
          className="absolute -top-1 -right-1.5 w-2.5 h-3.5 rounded-[2px] bg-[#DC2626] border border-white/85 shadow z-20"
        />
      ) : signals.yellowCard ? (
        <span
          title="Yellow card"
          className="absolute -top-1 -right-1.5 w-2.5 h-3.5 rounded-[2px] bg-[#F5C518] border border-slate-900/70 shadow z-20"
        />
      ) : null}

      {/* Bottom-Right: Substituted Off */}
      {signals.subOffMinute !== undefined && (
        <div className="absolute -bottom-0.5 -right-2 z-20">
          <SubOffBadge minute={signals.subOffMinute} />
        </div>
      )}
    </>
  );

  const renderPlayerToken = (
    player: MatchLineupPlayer,
    teamId: number,
    teamName: string,
    primaryColor: string,
    secondaryColor: string,
    isGk: boolean
  ) => {
    const signals = getPlayerSignals(player.name, teamId);
    const isSelected = selectedPlayer?.name === player.name && selectedPlayer?.teamName === teamName;

    return (
      <button
        key={`${teamId}-${player.name}-${player.shirtNumber ?? ''}`}
        type="button"
        onClick={() =>
          setSelectedPlayer({
            name: player.name,
            teamName,
            shirtNumber: player.shirtNumber,
            position: player.position,
            tags: signals.tags,
          })
        }
        className="group flex flex-col items-center justify-start min-w-0 px-0.5 focus:outline-none"
      >
        <div className="relative">
          <JerseyTokenSvg
            shirtNumber={player.shirtNumber}
            primaryColor={primaryColor}
            secondaryColor={secondaryColor}
            isGk={isGk}
            selected={isSelected}
          />
          {renderPlayerActionTags(signals)}
        </div>

        <span className="mt-0.5 px-1.5 py-0.5 rounded bg-[#071428]/70 backdrop-blur-[1px] text-[10px] sm:text-xs font-semibold text-white text-center leading-tight max-w-[74px] sm:max-w-[104px] truncate shadow">
          {shortPitchName(player.name)}
          {player.isCaptain ? ' (C)' : ''}
        </span>
      </button>
    );
  };

  const renderFormationHalf = (
    rows: MatchLineupPlayer[][],
    teamId: number,
    teamName: string,
    primaryColor: string,
    secondaryColor: string,
    gkRowIndex: number
  ) => (
    <div className="relative z-10 flex-1 flex flex-col justify-evenly py-4 sm:py-6 px-2 sm:px-6">
      {rows.map((row, rIdx) => (
        <div
          key={`${teamId}-row-${rIdx}`}
          className="flex items-start justify-around gap-1 sm:gap-3"
        >
          {row.map((pl) =>
            renderPlayerToken(
              pl,
              teamId,
              teamName,
              primaryColor,
              secondaryColor,
              rIdx === gkRowIndex
            )
          )}
        </div>
      ))}
    </div>
  );

  const renderSubCard = (ev: MatchEventItem | undefined) => {
    if (!ev) return <div className="py-2.5 px-3" />;
    return (
      <div className="py-2.5 px-3 flex items-center gap-2.5 text-xs">
        <span className="font-mono-tabular font-bold text-slate-300 w-8 shrink-0">
          {ev.minute}&apos;
        </span>
        <div className="space-y-1 min-w-0">
          {ev.assistPlayerName && (
            <div className="flex items-center gap-1.5 min-w-0">
              <SubOffBadge minute={ev.minute} />
              <span className="text-slate-300 truncate">{ev.assistPlayerName}</span>
            </div>
          )}
          <div className="flex items-center gap-1.5 min-w-0">
            <SubOnBadge minute={ev.minute} />
            <span className="text-white font-semibold truncate">{ev.playerName}</span>
          </div>
        </div>
      </div>
    );
  };

  const renderBenchRowSide = (sub: MatchLineupPlayer | undefined, teamId: number) => {
    if (!sub) return <span />;
    const sig = getPlayerSignals(sub.name, teamId);
    return (
      <>
        <div className="flex items-center gap-2 min-w-0">
          {sig.subOnMinute !== undefined ? (
            <SubOnBadge minute={sig.subOnMinute} />
          ) : (
            <span className="w-4 shrink-0 font-mono-tabular text-[11px] text-slate-400 text-center">
              {sub.shirtNumber ?? '·'}
            </span>
          )}
          <span className="text-slate-100 font-medium truncate">{sub.name}</span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          {sig.penaltyGoals > 0 && <PenaltyScoredIcon className="w-4 h-3.5" />}
          {sig.penaltyMissed > 0 && <PenaltyMissedIcon className="w-4 h-3.5" />}
          {sig.goals > 0 && <FootballBallIcon className="w-3.5 h-3.5" />}
          {sig.assists > 0 && <FootballBootIcon className="w-3.5 h-3.5" />}
          {sig.yellowCard && (
            <span className="w-2 h-3 rounded-[1px] bg-[#F5C518]" title="Yellow card" />
          )}
          {sig.redCard && (
            <span className="w-2 h-3 rounded-[1px] bg-[#DC2626]" title="Red card" />
          )}
        </div>
      </>
    );
  };

  return (
    <div className="bg-[#091833] border border-[#1B335C] rounded-2xl overflow-hidden shadow-xl">
      {/* Confirmation Banner */}
      <div className="bg-[#050E1E] px-4 py-2.5 border-b border-[#18315A] flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
        <span>
          Line-ups are confirmed.{lastUpdatedLabel ? ` Last update: ${lastUpdatedLabel}` : ''}
        </span>
        <span className="font-mono-tabular text-[11px] text-[#F5C518] font-semibold">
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
            size={24}
          />
          <span className="font-display text-base sm:text-lg font-extrabold text-white truncate">
            {match.homeTeam?.name}
          </span>
        </div>
        <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518] bg-[#071428]/70 px-2.5 py-0.5 rounded">
          {lineups.homeFormation || '4-3-3'}
        </span>
      </div>

      {/* Procedurally Generated Stadium Pitch Container */}
      <div className="relative bg-[#0B2316] p-2 sm:p-3.5">
        <div className="relative w-full min-h-[590px] sm:min-h-[730px] flex flex-col justify-between overflow-hidden rounded-lg shadow-[inset_0_0_40px_rgba(0,0,0,0.45)] select-none">
          {/* Procedural Multi-Layer Pitch SVG (Mowed Grass Bands, Turf Texture, Floodlights, Goal Nets, Technical Areas) */}
          <svg
            viewBox="0 0 120 176"
            preserveAspectRatio="none"
            className="absolute inset-0 w-full h-full pointer-events-none"
            aria-hidden="true"
          >
            <defs>
              {/* Alternating mowed grass bands */}
              <pattern id="itex-mow-stripes" width="120" height="22" patternUnits="userSpaceOnUse">
                <rect x="0" y="0" width="120" height="11" fill="#2F6E2C" />
                <rect x="0" y="11" width="120" height="11" fill="#377D33" />
              </pattern>
              {/* Subtle stadium floodlight radial glow */}
              <radialGradient id="itex-pitch-floodlight" cx="50%" cy="50%" r="65%">
                <stop offset="0%" stopColor="rgba(190,255,170,0.13)" />
                <stop offset="65%" stopColor="rgba(0,0,0,0)" />
                <stop offset="100%" stopColor="rgba(2,14,8,0.42)" />
              </radialGradient>
              {/* Goal net mesh pattern */}
              <pattern id="itex-goal-net" width="2.2" height="2.2" patternUnits="userSpaceOnUse">
                <path d="M 2.2 0 L 0 0 0 2.2" fill="none" stroke="rgba(255,255,255,0.45)" strokeWidth="0.3" />
              </pattern>
            </defs>

            {/* Base stadium turf */}
            <rect x="0" y="0" width="120" height="176" fill="url(#itex-mow-stripes)" />
            <rect x="0" y="0" width="120" height="176" fill="url(#itex-pitch-floodlight)" />

            {/* Top Goal Frame & Net */}
            <rect x="49" y="1.2" width="22" height="4.8" fill="url(#itex-goal-net)" stroke="rgba(255,255,255,0.75)" strokeWidth="0.6" />
            {/* Bottom Goal Frame & Net */}
            <rect x="49" y="170" width="22" height="4.8" fill="url(#itex-goal-net)" stroke="rgba(255,255,255,0.75)" strokeWidth="0.6" />

            {/* Technical Areas / Dugout Boxes along touchline */}
            <rect x="1.2" y="65" width="2.4" height="16" fill="rgba(15,23,42,0.55)" stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" />
            <rect x="1.2" y="95" width="2.4" height="16" fill="rgba(15,23,42,0.55)" stroke="rgba(255,255,255,0.45)" strokeWidth="0.35" />

            {/* Pitch Chalk Boundary */}
            <rect x="4.5" y="6" width="111" height="164" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />

            {/* Corner Arcs */}
            <path d="M 4.5 9.2 A 3.2 3.2 0 0 0 7.7 6" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 112.3 6 A 3.2 3.2 0 0 0 115.5 9.2" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 4.5 166.8 A 3.2 3.2 0 0 1 7.7 170" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 112.3 170 A 3.2 3.2 0 0 1 115.5 166.8" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />

            {/* Top 18-yard Box, 6-yard Box, Penalty Spot & Arc */}
            <rect x="26" y="6" width="68" height="23" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <rect x="42" y="6" width="36" height="8.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 47 29 A 15 11 0 0 0 73 29" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <circle cx="60" cy="21" r="0.8" fill="rgba(255,255,255,0.85)" />

            {/* Halfway Line & Center Circle */}
            <line x1="4.5" y1="88" x2="115.5" y2="88" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />
            <circle cx="60" cy="88" r="13.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.65" />
            <circle cx="60" cy="88" r="1" fill="rgba(255,255,255,0.85)" />

            {/* Bottom 18-yard Box, 6-yard Box, Penalty Spot & Arc */}
            <rect x="26" y="147" width="68" height="23" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <rect x="42" y="161.5" width="36" height="8.5" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <path d="M 47 147 A 15 11 0 0 1 73 147" fill="none" stroke="rgba(255,255,255,0.68)" strokeWidth="0.6" />
            <circle cx="60" cy="155" r="0.8" fill="rgba(255,255,255,0.85)" />
          </svg>

          {/* Home Half (GK top -> Attackers center) */}
          {renderFormationHalf(
            homeRows,
            match.homeTeamId,
            match.homeTeam?.name ?? 'Home',
            homeColor,
            homeTrim,
            0
          )}

          {/* Away Half (Attackers center -> GK bottom) */}
          {renderFormationHalf(
            awayRows,
            match.awayTeamId,
            match.awayTeam?.name ?? 'Away',
            awayColor,
            awayTrim,
            awayRows.length - 1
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
            size={24}
          />
          <span className="font-display text-base sm:text-lg font-extrabold text-white truncate">
            {match.awayTeam?.name}
          </span>
        </div>
        <span className="font-mono-tabular text-xs sm:text-sm font-extrabold text-[#F5C518] bg-[#071428]/70 px-2.5 py-0.5 rounded">
          {lineups.awayFormation || '4-2-3-1'}
        </span>
      </div>

      {/* Interactive Player Inspection & Match Icon Legend */}
      <div className="bg-[#071428] border-t border-[#18315A] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300">
        {selectedPlayer ? (
          <div className="flex flex-wrap items-center gap-2 text-white font-semibold">
            <span className="font-mono-tabular text-[#F5C518]">#{selectedPlayer.shirtNumber ?? '-'}</span>
            <span>{selectedPlayer.name}</span>
            <span className="text-slate-400">({selectedPlayer.teamName} · {selectedPlayer.position})</span>
            {selectedPlayer.tags.length > 0 && (
              <span className="text-emerald-300">· {selectedPlayer.tags.join(' · ')}</span>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1">
            <span className="inline-flex items-center gap-1">
              <FootballBallIcon className="w-3.5 h-3.5" /> Goal
            </span>
            <span className="inline-flex items-center gap-1">
              <FootballBootIcon className="w-3.5 h-3.5" /> Assist
            </span>
            <span className="inline-flex items-center gap-1">
              <PenaltyScoredIcon className="w-4 h-3.5" /> Pen Scored
            </span>
            <span className="inline-flex items-center gap-1">
              <PenaltyMissedIcon className="w-4 h-3.5" /> Pen Missed
            </span>
            <span className="inline-flex items-center gap-1">
              <SubOffBadge /> Sub Off
            </span>
            <span className="inline-flex items-center gap-1">
              <SubOnBadge /> Sub On
            </span>
          </div>
        )}
      </div>

      {/* Substitutions Section (Two-column Home | Away) */}
      <div className="border-t border-[#18315A]">
        <div className="bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-200 border-b border-[#18315A]">
          Substitutions:
        </div>
        {maxSubRows === 0 ? (
          <p className="px-4 py-3 text-xs text-slate-400">No substitutions made yet.</p>
        ) : (
          <div className="divide-y divide-[#172D52]">
            {Array.from({ length: maxSubRows }).map((_, idx) => (
              <div key={`sub-row-${idx}`} className="grid grid-cols-2 divide-x divide-[#172D52]">
                {renderSubCard(homeSubEvents[idx])}
                {renderSubCard(awaySubEvents[idx])}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Substitute Players Bench (Two-column Home | Away) */}
      <div className="border-t border-[#18315A]">
        <div className="bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-200 border-b border-[#18315A]">
          Substitute players:
        </div>
        {maxBenchRows === 0 ? (
          <p className="px-4 py-3 text-xs text-slate-400">No substitute players listed.</p>
        ) : (
          <div className="divide-y divide-[#172D52]">
            {Array.from({ length: maxBenchRows }).map((_, idx) => (
              <div key={`bench-row-${idx}`} className="grid grid-cols-2 divide-x divide-[#172D52]">
                <div className="py-2.5 px-3 flex items-center justify-between gap-2 text-xs min-w-0">
                  {renderBenchRowSide(homeSubs[idx], match.homeTeamId)}
                </div>
                <div className="py-2.5 px-3 flex items-center justify-between gap-2 text-xs min-w-0">
                  {renderBenchRowSide(awaySubs[idx], match.awayTeamId)}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Coaches Section (Two-column Home | Away) */}
      <div className="border-t border-[#18315A]">
        <div className="bg-[#13294E] px-4 py-2 text-xs font-bold text-slate-200 border-b border-[#18315A]">
          Coaches:
        </div>
        <div className="grid grid-cols-2 divide-x divide-[#172D52] text-xs sm:text-sm">
          <div className="py-3 px-4 font-semibold text-white truncate">
            {lineups.homeManager || 'TBA'}
          </div>
          <div className="py-3 px-4 font-semibold text-white truncate">
            {lineups.awayManager || 'TBA'}
          </div>
        </div>
      </div>
    </div>
  );
}

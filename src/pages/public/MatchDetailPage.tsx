import { useEffect, useState } from 'react';
import { Award, ChevronLeft, Clock, FileText, MapPin, Users } from 'lucide-react';
import { TeamBadge } from '../../components/TeamBadge.tsx';
import type { FixtureItem, MatchEventItem, PlayerItem } from '../../types/league.ts';
import { formatDateShort, statusLabel } from '../../utils/format.ts';

interface MatchDetailPayload {
  match: FixtureItem;
  result: {
    homeGoals: number;
    awayGoals: number;
    halfTimeHome: number | null;
    halfTimeAway: number | null;
    attendance: number | null;
    referee: string;
    matchReport: string;
  } | null;
  motmPlayer: PlayerItem | null;
  events: MatchEventItem[];
  headToHead: FixtureItem[];
}

interface MatchDetailPageProps {
  matchId: number;
  onNavigate: (path: string) => void;
  syncVersion: number;
}

export function MatchDetailPage({ matchId, onNavigate, syncVersion }: MatchDetailPageProps) {
  const [data, setData] = useState<MatchDetailPayload | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetch(`/api/public/matches/${matchId}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((res) => {
        if (!cancelled) setData(res);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [matchId, syncVersion]);

  if (loading) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-6 space-y-4">
        <div className="h-56 rounded-2xl bg-[#0E2242] animate-pulse" />
        <div className="h-64 rounded-2xl bg-[#0E2242] animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="max-w-4xl mx-auto px-4 sm:px-6 py-10 text-center space-y-3">
        <p className="text-lg font-semibold text-white">Match record not found.</p>
        <button
          type="button"
          onClick={() => onNavigate('/fixtures')}
          className="px-4 py-2 rounded-xl bg-[#1D6FF2] text-white text-sm font-semibold"
        >
          Back to Fixtures
        </button>
      </div>
    );
  }

  const { match, result, motmPlayer, events, headToHead } = data;
  const isCompleted = match.status === 'full_time';
  const isLive = match.status === 'live';

  const eventLabel = (type: string) => {
    switch (type) {
      case 'goal':
        return 'Goal';
      case 'penalty_goal':
        return 'Penalty Goal';
      case 'own_goal':
        return 'Own Goal';
      case 'yellow_card':
        return 'Yellow Card';
      case 'red_card':
        return 'Red Card';
      case 'substitution':
        return 'Substitution';
      default:
        return type;
    }
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <button
        type="button"
        onClick={() => onNavigate(isCompleted ? '/results' : '/fixtures')}
        className="hidden md:inline-flex items-center gap-1.5 text-sm text-slate-300 hover:text-white font-medium"
      >
        <ChevronLeft className="w-4 h-4" />
        Back to {isCompleted ? 'Results' : 'Fixtures'}
      </button>

      {/* Scoreboard Stadium Banner (matches Match Details screenshot) */}
      <section className="relative rounded-2xl overflow-hidden border border-[#1B335C] bg-[#0A1A36]">
        <img
          src="/src/assets/images/itex_match_backdrop_1797172072901.jpg"
          alt="Stadium matchday backdrop"
          referrerPolicy="no-referrer"
          className="w-full h-64 sm:h-72 object-cover"
        />
        <div className="absolute inset-0 bg-[#071428]/75" />
        <div className="absolute inset-0 p-5 sm:p-8 flex flex-col justify-between items-center text-center">
          <div className="text-xs font-semibold text-[#F5C518] tracking-wide">
            {match.seasonName} · Matchday {match.matchweek}
          </div>

          <div className="w-full grid grid-cols-[1fr_auto_1fr] items-center gap-3 sm:gap-6">
            <button
              type="button"
              onClick={() => match.homeTeam && onNavigate(`/team/${match.homeTeam.id}`)}
              className="flex flex-col items-center gap-2 group"
            >
              <TeamBadge
                name={match.homeTeam?.name ?? 'Home'}
                shortName={match.homeTeam?.shortName}
                badgeUrl={match.homeTeam?.badgeUrl}
                primaryColor={match.homeTeam?.primaryColor}
                secondaryColor={match.homeTeam?.secondaryColor}
                size={68}
              />
              <span className="font-display text-xl sm:text-2xl font-extrabold text-white group-hover:text-[#F5C518] transition-colors">
                {match.homeTeam?.name}
              </span>
            </button>

            <div className="flex flex-col items-center gap-2">
              {isCompleted || isLive ? (
                <div className="font-mono-tabular text-4xl sm:text-5xl font-extrabold text-white tracking-tight">
                  {match.homeScore ?? 0} - {match.awayScore ?? 0}
                </div>
              ) : (
                <div className="font-mono-tabular text-2xl sm:text-3xl font-extrabold text-[#F5C518]">
                  {match.kickoffTime}
                </div>
              )}
              <span
                className={`px-3 py-1 rounded-lg text-xs font-bold ${
                  isLive
                    ? 'bg-[#16A34A] text-white'
                    : isCompleted
                      ? 'bg-[#1D6FF2] text-white'
                      : 'bg-[#0E2242] border border-[#2B4E8A] text-slate-200'
                }`}
              >
                {statusLabel(match.status)}
              </span>
            </div>

            <button
              type="button"
              onClick={() => match.awayTeam && onNavigate(`/team/${match.awayTeam.id}`)}
              className="flex flex-col items-center gap-2 group"
            >
              <TeamBadge
                name={match.awayTeam?.name ?? 'Away'}
                shortName={match.awayTeam?.shortName}
                badgeUrl={match.awayTeam?.badgeUrl}
                primaryColor={match.awayTeam?.primaryColor}
                secondaryColor={match.awayTeam?.secondaryColor}
                size={68}
              />
              <span className="font-display text-xl sm:text-2xl font-extrabold text-white group-hover:text-[#F5C518] transition-colors">
                {match.awayTeam?.name}
              </span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 text-xs text-slate-200">
            <span className="inline-flex items-center gap-1">
              <Clock className="w-3.5 h-3.5 text-[#F5C518]" />
              {formatDateShort(match.matchDate)} · {match.kickoffTime} {match.timezone}
            </span>
            <span className="inline-flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-[#60A5FA]" />
              {match.venueName}
            </span>
          </div>
        </div>
      </section>

      {/* Match Events Timeline (only if verified events exist) */}
      {events.length > 0 && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5">
          <h2 className="font-display text-xl font-bold text-white tracking-wide mb-3">
            Match Events
          </h2>
          <div className="divide-y divide-[#172D52]">
            {events.map((ev) => {
              const isHome = ev.teamId === match.homeTeamId;
              const teamName = isHome ? match.homeTeam?.name : match.awayTeam?.name;
              const isCard = ev.eventType === 'yellow_card' || ev.eventType === 'red_card';
              return (
                <div key={ev.id} className="py-3 flex items-center justify-between gap-3 text-sm">
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="font-mono-tabular text-xs font-bold text-slate-300 w-9 shrink-0">
                      {ev.minute}&apos;
                    </span>
                    {ev.eventType === 'yellow_card' ? (
                      <span className="w-3.5 h-4.5 rounded-xs bg-[#F5C518] shrink-0" title="Yellow Card" />
                    ) : ev.eventType === 'red_card' ? (
                      <span className="w-3.5 h-4.5 rounded-xs bg-[#DC2626] shrink-0" title="Red Card" />
                    ) : (
                      <span className="w-3.5 h-3.5 rounded-full bg-[#16A34A] shrink-0" title={eventLabel(ev.eventType)} />
                    )}
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">
                        {ev.playerName || 'Team Player'}{' '}
                        <span className="text-xs text-slate-400 font-normal">({teamName})</span>
                      </p>
                      {ev.assistPlayerName && !isCard && (
                        <p className="text-xs text-slate-400">Assist: {ev.assistPlayerName}</p>
                      )}
                    </div>
                  </div>
                  <span className="text-xs font-medium text-slate-300 shrink-0">
                    {eventLabel(ev.eventType)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Match Report & Official Facts (only shown when recorded) */}
      {(result?.matchReport || result?.referee || result?.attendance || motmPlayer) && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
          <div className="flex items-center gap-2">
            <FileText className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl font-bold text-white tracking-wide">
              Official Match Report
            </h2>
          </div>

          {result?.matchReport && (
            <p className="text-sm text-slate-200 leading-relaxed">{result.matchReport}</p>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-[#172D52] text-xs">
            {motmPlayer && (
              <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3 flex items-center gap-2.5">
                <Award className="w-5 h-5 text-[#F5C518] shrink-0" />
                <div>
                  <p className="text-slate-400">Player of the Match</p>
                  <p className="font-bold text-white">{motmPlayer.fullName}</p>
                </div>
              </div>
            )}
            {result?.referee && (
              <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3">
                <p className="text-slate-400">Match Referee</p>
                <p className="font-bold text-white mt-0.5">{result.referee}</p>
              </div>
            )}
            {result?.attendance && (
              <div className="bg-[#091833] border border-[#18315A] rounded-xl p-3 flex items-center gap-2.5">
                <Users className="w-4 h-4 text-[#60A5FA] shrink-0" />
                <div>
                  <p className="text-slate-400">Attendance</p>
                  <p className="font-mono-tabular font-bold text-white">
                    {result.attendance.toLocaleString()}
                  </p>
                </div>
              </div>
            )}
          </div>
        </section>
      )}

      {/* Head-to-Head History (only shown if previous meetings exist) */}
      {headToHead.length > 0 && (
        <section className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3">
          <h2 className="font-display text-xl font-bold text-white tracking-wide">
            Previous Head-to-Head Meetings
          </h2>
          <div className="space-y-2.5">
            {headToHead.map((h) => (
              <button
                key={h.id}
                type="button"
                onClick={() => onNavigate(`/match/${h.id}`)}
                className="w-full text-left bg-[#091833] border border-[#18315A] hover:border-[#1D6FF2] rounded-xl p-3 flex items-center justify-between text-xs sm:text-sm"
              >
                <span className="text-slate-400">{formatDateShort(h.matchDate)}</span>
                <span className="font-bold text-white">
                  {h.homeTeam?.shortName} {h.homeScore} - {h.awayScore} {h.awayTeam?.shortName}
                </span>
                <span className="text-slate-400 hidden sm:inline">{h.seasonName}</span>
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

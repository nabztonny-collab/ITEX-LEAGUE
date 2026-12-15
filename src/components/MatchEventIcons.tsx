interface IconProps {
  className?: string;
  title?: string;
}

export function FootballBallIcon({
  ownGoal = false,
  className = 'w-4 h-4',
  title,
}: IconProps & { ownGoal?: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
      fill="none"
      aria-label={title || (ownGoal ? 'Own Goal' : 'Goal')}
    >
      {title && <title>{title}</title>}
      <circle
        cx="12"
        cy="12"
        r="10"
        fill={ownGoal ? '#DC2626' : '#FFFFFF'}
        stroke={ownGoal ? '#FCA5A5' : '#0F172A'}
        strokeWidth="1.4"
      />
      <polygon
        points="12,6.8 16.4,10 14.7,15.1 9.3,15.1 7.6,10"
        fill={ownGoal ? '#FFFFFF' : '#1E293B'}
      />
      <path
        d="M12 2.2V6.8M21.2 8.8L16.4 10M18.2 19.6L14.7 15.1M5.8 19.6L9.3 15.1M2.8 8.8L7.6 10"
        stroke={ownGoal ? '#FECACA' : '#334155'}
        strokeWidth="1.25"
        strokeLinecap="round"
      />
    </svg>
  );
}

/** Football cleat / boot icon representing an assist (inspired by DLS / modern match feeds). */
export function FootballBootIcon({ className = 'w-4 h-4', title = 'Assist' }: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      className={`${className} shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
      fill="none"
      aria-label={title}
    >
      <title>{title}</title>
      {/* Sleek angled football boot silhouette */}
      <path
        d="M4.2 15.5L8.4 6.8C8.8 6 9.7 5.8 10.4 6.2L12.1 7.2C12.7 7.6 13.6 7.5 14.1 7L15.1 6C15.5 5.6 16.2 5.7 16.5 6.2L19.6 11.4C20.5 12.9 20.1 14.9 18.6 15.8L16.4 17.1C15.8 17.5 15 17.6 14.3 17.6H5.6C4.4 17.6 3.7 16.5 4.2 15.5Z"
        fill="#FFFFFF"
        stroke="#0F172A"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      {/* Lace & collar trim */}
      <path
        d="M12.5 9.2L14.6 8.3M13.6 11.2L15.8 10.2"
        stroke="#1D6FF2"
        strokeWidth="1.3"
        strokeLinecap="round"
      />
      {/* Studs underneath */}
      <rect x="5.8" y="17.6" width="1.8" height="2.3" rx="0.6" fill="#E2E8F0" />
      <rect x="9.8" y="17.6" width="1.8" height="2.3" rx="0.6" fill="#E2E8F0" />
      <rect x="14.2" y="17.6" width="1.8" height="2.3" rx="0.6" fill="#E2E8F0" />
      <rect x="17.5" y="16.4" width="1.8" height="2.1" rx="0.6" fill="#E2E8F0" transform="rotate(-18 17.5 16.4)" />
    </svg>
  );
}

/** Penalty Scored: Goalposts framing a football with a green checkmark badge. */
export function PenaltyScoredIcon({
  className = 'w-5 h-5',
  title = 'Penalty Scored',
}: IconProps) {
  return (
    <svg
      viewBox="0 0 28 24"
      className={`${className} shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
      fill="none"
      aria-label={title}
    >
      <title>{title}</title>
      {/* Goal net mesh */}
      <path
        d="M4 5.5H20V16.5H4V5.5Z"
        fill="rgba(255,255,255,0.08)"
      />
      <path
        d="M8 5.5V16.5M12 5.5V16.5M16 5.5V16.5M4 9H20M4 12.5H20"
        stroke="rgba(226,232,240,0.45)"
        strokeWidth="0.7"
      />
      {/* White Goalposts (crossbar + left/right posts) */}
      <path
        d="M3.5 17V5.2C3.5 4.5 4 4 4.7 4H19.3C20 4 20.5 4.5 20.5 5.2V17"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Football inside goal */}
      <circle cx="11.5" cy="12" r="4.6" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1" />
      <polygon points="11.5,9.6 13.5,11.1 12.7,13.5 10.3,13.5 9.5,11.1" fill="#1E293B" />
      {/* Green tick badge in front */}
      <circle cx="20.8" cy="16.5" r="5.5" fill="#16A34A" stroke="#FFFFFF" strokeWidth="1.2" />
      <path
        d="M18.3 16.6L20 18.3L23.5 14.8"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Penalty Missed: Goalposts framing a football with a red X badge. */
export function PenaltyMissedIcon({
  className = 'w-5 h-5',
  title = 'Penalty Missed',
}: IconProps) {
  return (
    <svg
      viewBox="0 0 28 24"
      className={`${className} shrink-0 drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
      fill="none"
      aria-label={title}
    >
      <title>{title}</title>
      {/* Goal net mesh */}
      <path d="M4 5.5H20V16.5H4V5.5Z" fill="rgba(255,255,255,0.06)" />
      <path
        d="M8 5.5V16.5M12 5.5V16.5M16 5.5V16.5M4 9H20M4 12.5H20"
        stroke="rgba(226,232,240,0.4)"
        strokeWidth="0.7"
      />
      {/* White Goalposts */}
      <path
        d="M3.5 17V5.2C3.5 4.5 4 4 4.7 4H19.3C20 4 20.5 4.5 20.5 5.2V17"
        stroke="#FFFFFF"
        strokeWidth="2.1"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Football */}
      <circle cx="11.5" cy="12" r="4.6" fill="#FFFFFF" stroke="#0F172A" strokeWidth="1" />
      <polygon points="11.5,9.6 13.5,11.1 12.7,13.5 10.3,13.5 9.5,11.1" fill="#1E293B" />
      {/* Red X badge */}
      <circle cx="20.8" cy="16.5" r="5.5" fill="#DC2626" stroke="#FFFFFF" strokeWidth="1.2" />
      <path
        d="M18.6 14.3L23 18.7M23 14.3L18.6 18.7"
        stroke="#FFFFFF"
        strokeWidth="1.9"
        strokeLinecap="round"
      />
    </svg>
  );
}

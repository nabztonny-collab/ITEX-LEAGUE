interface IconProps {
  className?: string;
  title?: string;
  onDarkPitch?: boolean;
}

const MATCH_EVENT_ICON_URLS = [
  '/assets/aistudio/own_goal_1b29ab7f.png',
  '/assets/aistudio/balll_b9edd0b1.png',
  '/assets/aistudio/BALL_4eb6bca5.png',
  '/assets/aistudio/assistt_6a3b8c98.png',
  '/assets/aistudio/ASSIST_13cf73a0.png',
  '/assets/aistudio/pen_score_e37118f3.png',
  '/assets/aistudio/PENALTY_SCORED_8b75cea0.png',
  '/assets/aistudio/pen_miss_fa964f28.png',
  '/assets/aistudio/PENALTY_MISSED_cb004b69.png',
];

// Eagerly preload both light & dark icon variants so theme switching is instantaneous (0ms flicker).
if (typeof window !== 'undefined') {
  for (const url of MATCH_EVENT_ICON_URLS) {
    const img = new Image();
    img.decoding = 'sync';
    img.src = url;
  }
}

export function FootballBallIcon({
  ownGoal = false,
  className = 'w-4 h-4',
  title,
  onDarkPitch = false,
}: IconProps & { ownGoal?: boolean }) {
  if (ownGoal) {
    return (
      <span
        className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden rounded-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
        title={title || 'Own Goal'}
      >
        <img
          src="/assets/aistudio/own_goal_1b29ab7f.png"
          alt={title || 'Own Goal'}
          loading="eager"
          decoding="sync"
          draggable={false}
          className="w-full h-full object-cover rounded-full scale-[1.1] select-none"
        />
      </span>
    );
  }

  if (onDarkPitch) {
    return (
      <span
        className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden rounded-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
        title={title || 'Goal'}
      >
        <img
          src="/assets/aistudio/BALL_4eb6bca5.png"
          alt={title || 'Goal'}
          loading="eager"
          decoding="sync"
          draggable={false}
          className="w-full h-full object-cover rounded-full scale-[1.1] select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden rounded-full drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
      title={title || 'Goal'}
    >
      <img
        src="/assets/aistudio/balll_b9edd0b1.png"
        alt={title || 'Goal'}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="w-full h-full object-cover rounded-full scale-[1.1] select-none dark:hidden"
      />
      <img
        src="/assets/aistudio/BALL_4eb6bca5.png"
        alt={title || 'Goal'}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="hidden dark:block w-full h-full object-cover rounded-full scale-[1.1] select-none"
      />
    </span>
  );
}

/** Football boot icon representing an assist; both theme variants stay mounted for instant CSS switching. */
export function FootballBootIcon({
  className = 'w-4 h-4',
  title = 'Assist',
  onDarkPitch = false,
}: IconProps) {
  if (onDarkPitch) {
    return (
      <span
        className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
        title={title}
      >
        <img
          src="/assets/aistudio/ASSIST_13cf73a0.png"
          alt={title}
          loading="eager"
          decoding="sync"
          draggable={false}
          style={{ filter: 'brightness(0) invert(1)' }}
          className="w-[145%] h-[145%] max-w-none object-contain select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.35)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.65)]`}
      title={title}
    >
      <img
        src="/assets/aistudio/assistt_6a3b8c98.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="w-[145%] h-[145%] max-w-none object-contain select-none dark:hidden"
      />
      <img
        src="/assets/aistudio/ASSIST_13cf73a0.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        style={{ filter: 'brightness(0) invert(1)' }}
        className="hidden dark:block w-[145%] h-[145%] max-w-none object-contain select-none"
      />
    </span>
  );
}

/** Penalty Scored icon; both theme variants stay mounted for instant CSS switching. */
export function PenaltyScoredIcon({
  className = 'w-7 h-4',
  title = 'Penalty Scored',
  onDarkPitch = false,
}: IconProps) {
  if (onDarkPitch) {
    return (
      <span
        className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
        title={title}
      >
        <img
          src="/assets/aistudio/PENALTY_SCORED_8b75cea0.png"
          alt={title}
          loading="eager"
          decoding="sync"
          draggable={false}
          className="h-[185%] w-auto max-w-none aspect-square object-contain select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
      title={title}
    >
      <img
        src="/assets/aistudio/pen_score_e37118f3.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="h-[185%] w-auto max-w-none aspect-square object-contain select-none dark:hidden"
      />
      <img
        src="/assets/aistudio/PENALTY_SCORED_8b75cea0.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="hidden dark:block h-[185%] w-auto max-w-none aspect-square object-contain select-none"
      />
    </span>
  );
}

/** Penalty Missed icon; both theme variants stay mounted for instant CSS switching. */
export function PenaltyMissedIcon({
  className = 'w-7 h-4',
  title = 'Penalty Missed',
  onDarkPitch = false,
}: IconProps) {
  if (onDarkPitch) {
    return (
      <span
        className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
        title={title}
      >
        <img
          src="/assets/aistudio/PENALTY_MISSED_cb004b69.png"
          alt={title}
          loading="eager"
          decoding="sync"
          draggable={false}
          className="h-[185%] w-auto max-w-none aspect-square object-contain select-none"
        />
      </span>
    );
  }

  return (
    <span
      className={`${className} inline-flex items-center justify-center shrink-0 overflow-hidden drop-shadow-[0_1px_2px_rgba(0,0,0,0.4)] dark:drop-shadow-[0_1px_2px_rgba(0,0,0,0.7)]`}
      title={title}
    >
      <img
        src="/assets/aistudio/pen_miss_fa964f28.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="h-[185%] w-auto max-w-none aspect-square object-contain select-none dark:hidden"
      />
      <img
        src="/assets/aistudio/PENALTY_MISSED_cb004b69.png"
        alt={title}
        loading="eager"
        decoding="sync"
        draggable={false}
        className="hidden dark:block h-[185%] w-auto max-w-none aspect-square object-contain select-none"
      />
    </span>
  );
}

/** Yellow Card icon */
export function YellowCardIcon({ className = 'w-4 h-4', title = 'Yellow Card' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-label={title}>
      <title>{title}</title>
      <rect
        x="6.5"
        y="3"
        width="11"
        height="18"
        rx="2"
        fill="#FACC15"
        stroke="#78350F"
        strokeWidth="1.2"
      />
    </svg>
  );
}

/** Red Card icon */
export function RedCardIcon({ className = 'w-4 h-4', title = 'Red Card' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-label={title}>
      <title>{title}</title>
      <rect
        x="6.5"
        y="3"
        width="11"
        height="18"
        rx="2"
        fill="#EF4444"
        stroke="#7F1D1D"
        strokeWidth="1.2"
      />
    </svg>
  );
}

/** Second Yellow Card -> Red Card overlapping cards icon */
export function SecondYellowCardIcon({
  className = 'w-4 h-4',
  title = 'Second Yellow / Red Card',
}: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-label={title}>
      <title>{title}</title>
      <rect
        x="3.8"
        y="3.5"
        width="9.5"
        height="14.5"
        rx="1.8"
        transform="rotate(-12 3.8 3.5)"
        fill="#FACC15"
        stroke="#78350F"
        strokeWidth="1.1"
      />
      <rect
        x="10.2"
        y="5.5"
        width="9.5"
        height="14.5"
        rx="1.8"
        transform="rotate(9 10.2 5.5)"
        fill="#EF4444"
        stroke="#7F1D1D"
        strokeWidth="1.1"
      />
    </svg>
  );
}

/** Corner Flag icon (CSS theme classes for instantaneous paint switch) */
export function CornerFlagIcon({ className = 'w-4 h-4', title = 'Corner Kick' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0 text-slate-800 dark:text-slate-200`} fill="none" aria-label={title}>
      <title>{title}</title>
      <path d="M5 19.5C7 16.5 11.5 16.5 14 19.5" stroke="#64748B" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M8.5 4V19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      <path d="M9.5 4.2L19.5 7.4L9.5 10.8Z" fill="#F5C518" stroke="#D97706" strokeWidth="0.9" strokeLinejoin="round" />
    </svg>
  );
}

/** Goalkeeper Save Glove icon (CSS theme classes for instantaneous paint switch) */
export function GloveSaveIcon({ className = 'w-4 h-4', title = 'Goalkeeper Save' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0 text-sky-600 dark:text-sky-400`} fill="none" aria-label={title}>
      <title>{title}</title>
      <path
        d="M8 10V5.5C8 4.7 8.6 4 9.4 4C10.2 4 10.8 4.7 10.8 5.5V9.5M10.8 9V4.5C10.8 3.7 11.4 3 12.2 3C13 3 13.6 3.7 13.6 4.5V9.5M13.6 9.5V5.2C13.6 4.4 14.2 3.8 15 3.8C15.8 3.8 16.4 4.4 16.4 5.2V11.2M8 10V13.8L6.2 11.8C5.6 11.1 4.5 11.2 4 12C3.6 12.7 3.8 13.5 4.3 14.1L7.8 18.4C8.5 19.3 9.5 19.8 10.6 19.8H14.5C16.5 19.8 18 18.2 18 16.2V11.2"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="8.2" y="19.6" width="8.2" height="2.2" rx="1" fill="#F5C518" />
    </svg>
  );
}

/** Modern sleek championship trophy SVG icon */
export function ModernTrophyIcon({ className = 'w-5 h-5', title = 'Trophy' }: IconProps) {
  return (
    <svg viewBox="0 0 24 24" className={`${className} shrink-0`} fill="none" aria-label={title}>
      {title && <title>{title}</title>}
      <path
        d="M7 4H17V9.5C17 12.5 14.8 14.8 12 14.8C9.2 14.8 7 12.5 7 9.5V4Z"
        fill="currentColor"
        fillOpacity="0.22"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinejoin="round"
      />
      <path
        d="M7 5.5H4.8C4 5.5 3.5 6.1 3.5 6.9C3.5 9.1 4.9 10.7 7 10.9M17 5.5H19.2C20 5.5 20.5 6.1 20.5 6.9C20.5 9.1 19.1 10.7 17 10.9"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path d="M12 14.8V18.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
      <path
        d="M8.2 20.5H15.8C15.5 19 14 18.4 12 18.4C10 18.4 8.5 19 8.2 20.5Z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
      <path d="M10.2 8.2L11.5 9.5L14 7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

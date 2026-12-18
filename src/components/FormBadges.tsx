interface FormBadgesProps {
  form?: string | null;
  size?: 'xs' | 'sm' | 'md';
  align?: 'left' | 'right' | 'center';
}

export function FormBadges({ form, size = 'md', align = 'right' }: FormBadgesProps) {
  const items = (form || '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter((s): s is 'W' | 'D' | 'L' => s === 'W' || s === 'D' || s === 'L')
    .slice(-5);

  const alignClass =
    align === 'left'
      ? 'justify-start'
      : align === 'center'
        ? 'justify-center'
        : 'justify-end';

  const dimClass =
    size === 'xs'
      ? 'w-3.5 h-3.5 sm:w-5 sm:h-5 text-[7.5px] sm:text-[10px]'
      : size === 'sm'
        ? 'w-4 h-4 sm:w-5 sm:h-5 text-[9px] sm:text-[10px]'
        : 'w-5 h-5 sm:w-6 sm:h-6 text-[10px] sm:text-[11px]';

  const gapClass = size === 'xs' ? 'gap-0.5 sm:gap-1' : 'gap-1 sm:gap-1.5';

  if (items.length === 0) {
    return (
      <div className={`flex items-center ${alignClass}`}>
        <span className="text-[10px] sm:text-xs text-slate-400 font-mono-tabular">—</span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center ${alignClass} ${gapClass}`}
      aria-label={`Last 5 form (oldest to latest): ${items.join(', ')}`}
    >
      {items.map((res, idx) => {
        const isLatest = idx === items.length - 1;
        const label = res === 'W' ? 'Win' : res === 'D' ? 'Draw' : 'Loss';
        return (
          <span
            key={`${res}-${idx}`}
            title={isLatest ? `Latest match: ${label}` : label}
            className={`${dimClass} rounded-full font-extrabold text-white inline-flex items-center justify-center shrink-0 shadow-xs transition-transform ${
              res === 'W'
                ? 'bg-[#22C55E]'
                : res === 'D'
                  ? 'bg-[#475569]'
                  : 'bg-[#EF4444]'
            } ${
              isLatest
                ? 'ring-[1.5px] ring-[#F5C518] ring-offset-1 ring-offset-white dark:ring-offset-[#071428] scale-105'
                : 'opacity-90'
            }`}
          >
            {res}
          </span>
        );
      })}
    </div>
  );
}

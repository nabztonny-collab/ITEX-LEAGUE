interface FormBadgesProps {
  form?: string | null;
  size?: 'sm' | 'md';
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

  const dimClass = size === 'sm' ? 'w-5 h-5 text-[10px]' : 'w-6 h-6 text-[11px]';

  if (items.length === 0) {
    return (
      <div className={`flex items-center ${alignClass}`}>
        <span className="text-xs text-slate-400 font-mono-tabular">—</span>
      </div>
    );
  }

  return (
    <div className={`flex items-center ${alignClass} gap-1.5`} aria-label={`Last 5 form: ${items.join(', ')}`}>
      {items.map((res, idx) => (
        <span
          key={`${res}-${idx}`}
          title={res === 'W' ? 'Win' : res === 'D' ? 'Draw' : 'Loss'}
          className={`${dimClass} rounded-full font-extrabold text-white inline-flex items-center justify-center shrink-0 shadow-xs ${
            res === 'W'
              ? 'bg-[#22C55E]'
              : res === 'D'
                ? 'bg-[#475569]'
                : 'bg-[#EF4444]'
          }`}
        >
          {res}
        </span>
      ))}
    </div>
  );
}

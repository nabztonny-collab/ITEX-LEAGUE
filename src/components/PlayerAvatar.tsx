import { User } from 'lucide-react';

interface PlayerAvatarProps {
  name: string;
  photoUrl?: string | null;
  shirtNumber?: number | null;
  size?: number;
  className?: string;
}

export function PlayerAvatar({
  name,
  photoUrl,
  shirtNumber,
  size = 32,
  className = '',
}: PlayerAvatarProps) {
  const cleanUrl = (photoUrl || '').trim();
  const style = { width: size, height: size, minWidth: size, minHeight: size };

  if (cleanUrl) {
    return (
      <img
        src={cleanUrl}
        alt={name}
        referrerPolicy="no-referrer"
        style={style}
        className={`rounded-full object-cover border border-slate-300 dark:border-[#2B4E87] bg-slate-100 dark:bg-[#071428] shrink-0 ${className}`}
      />
    );
  }

  return (
    <span
      style={style}
      aria-label={name}
      className={`rounded-full bg-slate-100 dark:bg-[#091A38] border border-slate-300 dark:border-[#234378] flex flex-col items-center justify-center shrink-0 text-[#1D6FF2] dark:text-[#60A5FA] ${className}`}
    >
      {shirtNumber ? (
        <span className="font-mono-tabular text-[11px] font-extrabold text-[#B45309] dark:text-[#F5C518] leading-none">
          #{shirtNumber}
        </span>
      ) : (
        <User style={{ width: Math.max(14, Math.round(size * 0.5)), height: Math.max(14, Math.round(size * 0.5)) }} />
      )}
    </span>
  );
}

import { useEffect, useState } from 'react';
import { User } from 'lucide-react';
import { ImageLightboxModal } from './ImageLightboxModal.tsx';

interface PlayerAvatarProps {
  name: string;
  photoUrl?: string | null;
  shirtNumber?: number | null;
  size?: number;
  className?: string;
  zoomable?: boolean;
}

export function PlayerAvatar({
  name,
  photoUrl,
  shirtNumber,
  size = 32,
  className = '',
  zoomable = false,
}: PlayerAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const cleanUrl = (photoUrl || '').trim();
  const style = { width: size, height: size, minWidth: size, minHeight: size };

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUrl]);

  if (cleanUrl && !imgFailed) {
    return (
      <>
        <img
          src={cleanUrl}
          alt={name}
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          onError={() => setImgFailed(true)}
          onClick={
            zoomable
              ? (e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }
              : undefined
          }
          style={style}
          className={`rounded-full object-cover border border-slate-300 dark:border-[#2B4E87] bg-slate-100 dark:bg-[#071428] shrink-0 ${
            zoomable ? 'cursor-zoom-in' : ''
          } ${className}`}
        />
        {zoomable && (
          <ImageLightboxModal
            open={lightboxOpen}
            src={cleanUrl}
            alt={name}
            caption={shirtNumber ? `#${shirtNumber} ${name}` : name}
            onClose={() => setLightboxOpen(false)}
          />
        )}
      </>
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

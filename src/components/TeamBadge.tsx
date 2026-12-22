import { useEffect, useState } from 'react';
import { Shield } from 'lucide-react';
import type { BrandingConfig } from '../types/league.ts';
import { ImageLightboxModal } from './ImageLightboxModal.tsx';

const DEFAULT_LEAGUE_LOGO = '/assets/aistudio/EAL_ITEX_LOGO_438f4501.png';

interface ItexLogoProps {
  size?: number;
  branding?: BrandingConfig | null;
  variant?: 'default' | 'light' | 'dark';
  zoomable?: boolean;
}

export function ItexLogo({ size = 40, branding, variant = 'default', zoomable = false }: ItexLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);

  const chosenUrl =
    variant === 'light'
      ? branding?.logoLightUrl || branding?.logoUrl || DEFAULT_LEAGUE_LOGO
      : variant === 'dark'
        ? branding?.logoDarkUrl || branding?.logoUrl || DEFAULT_LEAGUE_LOGO
        : branding?.logoUrl || branding?.logoDarkUrl || branding?.logoLightUrl || DEFAULT_LEAGUE_LOGO;

  useEffect(() => {
    setImgFailed(false);
  }, [chosenUrl]);

  if (chosenUrl && !imgFailed) {
    return (
      <>
        <span
          style={{ width: size, height: size }}
          onClick={
            zoomable
              ? (e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }
              : undefined
          }
          className={`inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 bg-white shadow-sm ring-1 ring-slate-300/90 dark:ring-white/30 ${
            zoomable ? 'cursor-zoom-in' : ''
          }`}
        >
          <img
            src={chosenUrl}
            alt={branding?.leagueName || 'ITEX League logo'}
            referrerPolicy="no-referrer"
            loading="eager"
            decoding="async"
            fetchPriority="high"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover object-center rounded-full scale-[1.03]"
          />
        </span>
        {zoomable && (
          <ImageLightboxModal
            open={lightboxOpen}
            src={chosenUrl}
            alt={branding?.leagueName || 'ITEX League logo'}
            caption={branding?.leagueName || 'ITEX League'}
            onClose={() => setLightboxOpen(false)}
          />
        )}
      </>
    );
  }

  return (
    <span
      style={{ width: size, height: size }}
      aria-label={branding?.leagueName || 'ITEX League'}
      className="inline-flex items-center justify-center rounded-full bg-slate-200 dark:bg-[#0B1D3B] border border-slate-300 dark:border-[#1E3B6E] text-slate-400 dark:text-slate-500 shrink-0"
    >
      <Shield style={{ width: Math.round(size * 0.52), height: Math.round(size * 0.52) }} />
    </span>
  );
}

interface TeamBadgeProps {
  name: string;
  shortName?: string;
  badgeUrl?: string;
  primaryColor?: string;
  secondaryColor?: string;
  size?: number;
  className?: string;
  redCardsCount?: number;
  zoomable?: boolean;
}

export function TeamBadge({
  name,
  badgeUrl,
  size = 40,
  className = '',
  redCardsCount = 0,
  zoomable = false,
}: TeamBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const cleanUrl = (badgeUrl || '').trim();

  useEffect(() => {
    setImgFailed(false);
  }, [cleanUrl]);

  const hasUploadedBadge = Boolean(cleanUrl && !imgFailed);
  const hasRedCards = redCardsCount > 0;
  const badgeDims =
    size <= 26
      ? 'min-w-[14px] h-[14px] px-0.5 text-[9px] -top-1 -right-1'
      : size <= 44
        ? 'min-w-[16px] h-[16px] px-1 text-[10px] -top-1 -right-1.5'
        : 'min-w-[19px] h-[19px] px-1 text-[11px] -top-1 -right-1.5';

  return (
    <span className="relative inline-flex items-center justify-center shrink-0">
      {hasUploadedBadge ? (
        <img
          src={cleanUrl}
          alt={`${name} crest`}
          referrerPolicy="no-referrer"
          loading="eager"
          decoding="async"
          fetchPriority="high"
          onError={() => setImgFailed(true)}
          onClick={
            zoomable
              ? (e) => {
                  e.stopPropagation();
                  setLightboxOpen(true);
                }
              : undefined
          }
          style={{ width: size, height: size }}
          className={`object-contain shrink-0 ${zoomable ? 'cursor-zoom-in' : ''} ${className}`}
        />
      ) : (
        <span
          style={{ width: size, height: size }}
          aria-label={`${name} crest placeholder`}
          title={`${name} — no badge uploaded`}
          className={`inline-flex items-center justify-center rounded-xl bg-slate-100 dark:bg-[#0B1D3B] border border-dashed border-slate-300 dark:border-[#244477] text-slate-400 dark:text-slate-500 shrink-0 ${className}`}
        >
          <Shield
            style={{
              width: Math.max(12, Math.round(size * 0.54)),
              height: Math.max(12, Math.round(size * 0.54)),
            }}
          />
        </span>
      )}
      {hasRedCards && (
        <span
          title={`${redCardsCount} red card${redCardsCount > 1 ? 's' : ''}`}
          className={`absolute ${badgeDims} rounded-[4px] bg-[#DC2626] border border-white/90 text-white font-mono-tabular font-black leading-none flex items-center justify-center shadow-md pointer-events-none z-10`}
        >
          {redCardsCount}
        </span>
      )}
      {zoomable && hasUploadedBadge && (
        <ImageLightboxModal
          open={lightboxOpen}
          src={cleanUrl}
          alt={`${name} crest`}
          caption={name}
          onClose={() => setLightboxOpen(false)}
        />
      )}
    </span>
  );
}

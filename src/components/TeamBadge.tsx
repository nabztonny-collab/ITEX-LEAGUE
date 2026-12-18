import { useEffect, useState } from 'react';
import type { BrandingConfig } from '../types/league.ts';

interface ItexLogoProps {
  size?: number;
  branding?: BrandingConfig | null;
  variant?: 'default' | 'light' | 'dark';
}

export function ItexLogo({ size = 40, branding, variant = 'default' }: ItexLogoProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const chosenUrl =
    variant === 'light'
      ? branding?.logoLightUrl || branding?.logoUrl
      : variant === 'dark'
        ? branding?.logoDarkUrl || branding?.logoUrl
        : branding?.logoUrl || branding?.logoDarkUrl || branding?.logoLightUrl;

  useEffect(() => {
    setImgFailed(false);
  }, [chosenUrl]);

  if (chosenUrl && !imgFailed) {
    return (
      <span
        style={{ width: size, height: size }}
        className="inline-flex items-center justify-center rounded-full overflow-hidden shrink-0 shadow-sm"
      >
        <img
          src={chosenUrl}
          alt={branding?.leagueName || 'ITEX League logo'}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          className="w-full h-full object-cover scale-[1.04]"
        />
      </span>
    );
  }

  const accent = branding?.accentColor || '#1D6FF2';
  const highlight = branding?.highlightColor || '#F5C518';
  const primaryBg = branding?.primaryBg || '#0D2347';

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        d="M32 4L56 12V31C56 45.5 45.8 56.2 32 60C18.2 56.2 8 45.5 8 31V12L32 4Z"
        fill={primaryBg}
        stroke={highlight}
        strokeWidth="3.5"
      />
      <path
        d="M32 9L50 15.5V30.5C50 42 42.2 50.8 32 54.2C21.8 50.8 14 42 14 30.5V15.5L32 9Z"
        fill={accent}
        fillOpacity="0.22"
        stroke={accent}
        strokeWidth="1.5"
      />
      <circle cx="32" cy="34" r="11" fill="#FFFFFF" stroke="#071428" strokeWidth="2" />
      <polygon points="32,27 36,30.2 34.5,35 29.5,35 28,30.2" fill="#071428" />
      <path d="M32 23V27M21.5 31L28 30.2M42.5 31L36 30.2M25.5 42.5L29.5 35M38.5 42.5L34.5 35" stroke="#071428" strokeWidth="1.8" />
      <text
        x="32"
        y="19.5"
        textAnchor="middle"
        fill={highlight}
        fontSize="7.5"
        fontWeight="800"
        fontFamily="Barlow Condensed, sans-serif"
        letterSpacing="1"
      >
        ITEX
      </text>
    </svg>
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
}

export function TeamBadge({
  name,
  shortName,
  badgeUrl,
  primaryColor = '#1D6FF2',
  secondaryColor = '#F5C518',
  size = 40,
  className = '',
  redCardsCount = 0,
}: TeamBadgeProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const label = (shortName || name.slice(0, 3)).toUpperCase().slice(0, 4);
  const hasRedCards = redCardsCount > 0;
  const badgeDims =
    size <= 26
      ? 'min-w-[14px] h-[14px] px-0.5 text-[9px] -top-1 -right-1'
      : size <= 44
        ? 'min-w-[16px] h-[16px] px-1 text-[10px] -top-1 -right-1.5'
        : 'min-w-[19px] h-[19px] px-1 text-[11px] -top-1 -right-1.5';

  return (
    <span className="relative inline-flex items-center justify-center shrink-0">
      {badgeUrl && !imgFailed ? (
        <img
          src={badgeUrl}
          alt={`${name} crest`}
          referrerPolicy="no-referrer"
          onError={() => setImgFailed(true)}
          style={{ width: size, height: size }}
          className={`object-contain shrink-0 ${className}`}
        />
      ) : (
        <svg
          width={size}
          height={size}
          viewBox="0 0 48 48"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          aria-label={`${name} crest`}
          className={`shrink-0 ${className}`}
        >
          <path
            d="M24 3L42 9.5V23.5C42 34.4 34.3 42.3 24 45C13.7 42.3 6 34.4 6 23.5V9.5L24 3Z"
            fill={primaryColor}
            stroke={secondaryColor}
            strokeWidth="2.8"
          />
          <path
            d="M24 6.5L38.5 11.8V23.3C38.5 32.1 32.3 38.6 24 41.1C15.7 38.6 9.5 32.1 9.5 23.3V11.8L24 6.5Z"
            fill="#071428"
            fillOpacity="0.32"
          />
          <text
            x="24"
            y="27"
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize={label.length >= 4 ? '10' : '12'}
            fontWeight="800"
            fontFamily="Barlow Condensed, sans-serif"
            letterSpacing="0.5"
          >
            {label}
          </text>
        </svg>
      )}
      {hasRedCards && (
        <span
          title={`${redCardsCount} red card${redCardsCount > 1 ? 's' : ''}`}
          className={`absolute ${badgeDims} rounded-[4px] bg-[#DC2626] border border-white/90 text-white font-mono-tabular font-black leading-none flex items-center justify-center shadow-md pointer-events-none z-10`}
        >
          {redCardsCount}
        </span>
      )}
    </span>
  );
}

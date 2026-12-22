import { Flag } from 'lucide-react';
import { findCountryByName } from '../utils/countries.ts';

interface CountryFlagProps {
  country?: string | null;
  code?: string | null;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CountryFlagProps['size']>, string> = {
  xs: 'w-4 h-3',
  sm: 'w-5 h-[14px]',
  md: 'w-6 h-[17px]',
  lg: 'w-7 h-5',
};

/**
 * Renders a crisp real SVG country flag from the locally bundled `flag-icons` package.
 * Falls back to a clean vector Flag icon only if no matching ISO/FIFA country is found.
 */
export function CountryFlag({
  country,
  code,
  size = 'sm',
  className = '',
}: CountryFlagProps) {
  const resolvedCode = (code || findCountryByName(country)?.code || '').toLowerCase();
  const sizeClass = SIZE_CLASSES[size];

  if (!resolvedCode) {
    return (
      <Flag
        aria-hidden="true"
        className={`shrink-0 text-[#B45309] dark:text-[#F5C518] ${size === 'xs' ? 'w-3 h-3' : 'w-3.5 h-3.5'} ${className}`}
      />
    );
  }

  return (
    <span
      aria-hidden="true"
      title={country || resolvedCode.toUpperCase()}
      className={`fi fi-${resolvedCode} shrink-0 inline-block rounded-[2px] ring-1 ring-black/15 dark:ring-white/20 bg-cover bg-center ${sizeClass} ${className}`}
    />
  );
}

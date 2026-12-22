import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, Search, X } from 'lucide-react';
import { findCountryByName, searchCountries, type CountryOption } from '../utils/countries.ts';
import { CountryFlag } from './CountryFlag.tsx';

interface CountrySelectProps {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}

export function CountrySelect({
  value,
  onChange,
  placeholder = 'Select country...',
}: CountrySelectProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLUListElement | null>(null);

  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);

  const selected = useMemo(() => findCountryByName(value), [value]);
  const matches = useMemo(() => searchCountries(query), [query]);

  useEffect(() => {
    setActiveIndex(0);
  }, [query, open]);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  useEffect(() => {
    if (!open || !listRef.current) return;
    const el = listRef.current.children[activeIndex] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [activeIndex, open]);

  const handleSelect = (country: CountryOption) => {
    onChange(country.name);
    setOpen(false);
    setQuery('');
  };

  const openMenu = () => {
    setOpen(true);
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => (open ? setOpen(false) : openMenu())}
        aria-haspopup="listbox"
        aria-expanded={open}
        className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] hover:border-[#2C5496] focus:outline-none focus:border-[#1D6FF2] text-sm text-white flex items-center justify-between gap-2 text-left transition-colors"
      >
        <span className="flex items-center gap-2 min-w-0">
          {value ? (
            <>
              <CountryFlag country={selected?.name || value} code={selected?.code} size="sm" />
              <span className="truncate">{selected?.name || value}</span>
            </>
          ) : (
            <span className="text-slate-400 truncate">{placeholder}</span>
          )}
        </span>
        <ChevronDown
          className={`w-4 h-4 text-slate-400 shrink-0 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div className="absolute left-0 right-0 z-50 mt-1.5 rounded-xl bg-[#0B1D3A] border border-[#1E3A6B] shadow-2xl overflow-hidden">
          <div className="p-2 border-b border-[#1B335C] flex items-center gap-2 bg-[#071428]">
            <Search className="w-4 h-4 text-slate-400 shrink-0" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'ArrowDown') {
                  e.preventDefault();
                  setActiveIndex((prev) => (matches.length ? (prev + 1) % matches.length : 0));
                } else if (e.key === 'ArrowUp') {
                  e.preventDefault();
                  setActiveIndex((prev) =>
                    matches.length ? (prev - 1 + matches.length) % matches.length : 0
                  );
                } else if (e.key === 'Enter') {
                  e.preventDefault();
                  const hit = matches[activeIndex];
                  if (hit) handleSelect(hit);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  setOpen(false);
                  setQuery('');
                }
              }}
              placeholder="Type letters to search country..."
              className="w-full bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
            />
            {query && (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="p-0.5 text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <ul
            ref={listRef}
            role="listbox"
            className="max-h-60 overflow-y-auto py-1 divide-y divide-[#13294E]/60"
          >
            {matches.length === 0 ? (
              <li className="px-3 py-4 text-center text-xs text-slate-400">
                No matching countries for &ldquo;{query}&rdquo;
              </li>
            ) : (
              matches.map((country, idx) => {
                const isSelected = selected?.code === country.code;
                const isActive = idx === activeIndex;
                return (
                  <li key={country.code}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => handleSelect(country)}
                      className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                        isActive
                          ? 'bg-[#1D6FF2]/25 text-white'
                          : isSelected
                          ? 'bg-[#15315E]/60 text-[#F5C518]'
                          : 'text-slate-200 hover:bg-[#15315E]/50'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <CountryFlag country={country.name} code={country.code} size="sm" />
                        <span className="truncate font-medium">{country.name}</span>
                      </span>
                      <span className="text-[10px] font-mono-tabular uppercase text-slate-400 shrink-0">
                        {country.code.replace('gb-', '')}
                      </span>
                    </button>
                  </li>
                );
              })
            )}
          </ul>
        </div>
      )}
    </div>
  );
}

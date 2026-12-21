import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Star, X } from 'lucide-react';
import {
  detectAppPlatform,
  getActiveUsageHours,
  getAppReviewState,
  markAppReviewSubmitted,
  snoozeAppReviewPrompt,
} from '../utils/appUsageTracker.ts';
import { getOrCreateDeviceId } from '../utils/deviceId.ts';
import { ItexLogo } from './TeamBadge.tsx';
import type { BrandingConfig } from '../types/league.ts';

interface AppReviewModalProps {
  open: boolean;
  onClose: (submitted?: boolean) => void;
  branding?: BrandingConfig;
  manualOpen?: boolean;
}

const RATING_LABELS: Record<number, string> = {
  1: 'Needs major improvement',
  2: 'Could be better',
  3: 'Good experience',
  4: 'Very good',
  5: 'Excellent!',
};

const PERFORMANCE_AREAS = [
  'Speed & Loading',
  'Live Scores & Updates',
  'Chat & Community',
  'Fixtures & Table',
  'Design & Navigation',
  'Notifications',
] as const;

export function AppReviewModal({ open, onClose, branding, manualOpen = false }: AppReviewModalProps) {
  const [rating, setRating] = useState<number>(0);
  const [hoverRating, setHoverRating] = useState<number>(0);
  const [selectedAreas, setSelectedAreas] = useState<string[]>([]);
  const [feedback, setFeedback] = useState('');
  const [reviewerName, setReviewerName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    setError('');
    setSubmitted(false);
    setHoverRating(0);
    if (!manualOpen) {
      setRating(0);
      setSelectedAreas([]);
      setFeedback('');
    }
    const existing = getAppReviewState();
    if (manualOpen && existing.lastRating && rating === 0) {
      setRating(existing.lastRating);
    }
    // Pre-fill display name only (never email) if user has one saved from chat
    try {
      const savedName = window.localStorage.getItem('itex_chat_display_name')?.trim() || '';
      if (savedName && !reviewerName) {
        setReviewerName(savedName.slice(0, 60));
      }
    } catch {
      // ignore storage restrictions
    }
  }, [open, manualOpen]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        if (!submitted) snoozeAppReviewPrompt();
        onClose(submitted);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [open, onClose, submitted, submitting]);

  if (!open) return null;

  const displayedRating = hoverRating || rating;
  const activeHours = getActiveUsageHours();

  const toggleArea = (area: string) => {
    setSelectedAreas((prev) =>
      prev.includes(area) ? prev.filter((item) => item !== area) : [...prev, area]
    );
  };

  const handleDismiss = () => {
    if (submitting) return;
    if (!submitted && !manualOpen) {
      snoozeAppReviewPrompt();
    }
    onClose(submitted);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (rating < 1 || rating > 5) {
      setError('Please tap a star rating before submitting.');
      return;
    }

    setSubmitting(true);
    try {
      const reviewText = feedback.trim();
      const response = await fetch('https://api.web3forms.com/submit', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: JSON.stringify({
          access_key: 'fb4999b4-168b-486a-93be-73567afa8bfc',
          subject: `New App Review: ${rating} Stars`,
          rating: `${rating} / 5`,
          message: reviewText || 'No written comment',
          device: typeof navigator !== 'undefined' ? navigator.userAgent : '',
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(
          typeof data?.message === 'string' && data.message.trim()
            ? data.message
            : 'Could not send your review right now. Please check your connection and try again.'
        );
      }

      // Keep the Super Admin App Reviews tab synced in the background without blocking confirmation.
      void fetch('/api/public/app-reviews', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rating,
          performanceAreas: selectedAreas,
          feedback: reviewText,
          reviewerName: reviewerName.trim(),
          activeUsageHours: activeHours,
          appPlatform: detectAppPlatform(),
          deviceId: getOrCreateDeviceId(),
        }),
      }).catch(() => {});

      markAppReviewSubmitted(rating);
      setSubmitted(true);
      setFeedback('');
      setSelectedAreas([]);
    } catch (err: unknown) {
      const fallbackMsg =
        typeof navigator !== 'undefined' && !navigator.onLine
          ? 'You appear to be offline. Please reconnect to the internet and try again.'
          : 'Unable to send your review. Please check your connection and try again.';
      setError(
        err instanceof TypeError
          ? fallbackMsg
          : err instanceof Error && err.message
            ? err.message
            : fallbackMsg
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="app-review-modal-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) handleDismiss();
      }}
    >
      <div className="w-full sm:max-w-lg rounded-t-3xl sm:rounded-2xl bg-white dark:bg-[#0A1A36] border border-slate-200 dark:border-[#1D396B] shadow-2xl overflow-hidden max-h-[92vh] flex flex-col">
        {/* Header */}
        <div className="relative bg-gradient-to-br from-[#0B2252] via-[#0E2B66] to-[#071428] px-5 pt-5 pb-4 text-white border-b border-[#1E3B70]">
          <button
            type="button"
            onClick={handleDismiss}
            aria-label="Close review dialog"
            className="absolute top-3.5 right-3.5 min-w-[38px] min-h-[38px] rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-slate-200 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>

          <div className="flex items-center gap-3 pr-10">
            <ItexLogo size={42} branding={branding} variant="dark" />
            <div>
              <h2
                id="app-review-modal-title"
                className="font-display text-2xl font-extrabold tracking-wide text-[#F5C518] leading-tight"
              >
                Rate {branding?.leagueName || 'ITEX League'}
              </h2>
              <p className="text-xs text-slate-200/90 mt-0.5">
                {manualOpen
                  ? 'Share how the app is performing and what we can make even better.'
                  : 'Thanks for spending time with us! How is the app performing for you?'}
              </p>
            </div>
          </div>
        </div>

        {/* Body */}
        {submitted ? (
          <div className="px-6 py-8 text-center flex flex-col items-center gap-3">
            <div className="w-14 h-14 rounded-full bg-emerald-500/15 border border-emerald-500/40 flex items-center justify-center text-emerald-500">
              <CheckCircle2 className="w-8 h-8" />
            </div>
            <h3 className="font-display text-2xl font-extrabold text-slate-900 dark:text-white">
              Thank you for your feedback!
            </h3>
            <p className="text-sm text-slate-600 dark:text-slate-300 max-w-sm">
              Your {rating}-star review and suggestions have been shared with the{' '}
              {branding?.leagueName || 'ITEX League'} team to help improve future updates.
            </p>
            <button
              type="button"
              onClick={() => onClose(true)}
              className="mt-2 min-h-[44px] px-7 rounded-xl bg-[#1D6FF2] hover:bg-[#1559C7] text-white text-sm font-bold transition-colors"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="px-5 py-5 space-y-4 overflow-y-auto">
            {/* 5-star rating */}
            <div className="text-center">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 mb-2">
                Overall App Performance
              </p>
              <div
                className="flex items-center justify-center gap-2"
                role="radiogroup"
                aria-label="Star rating from 1 to 5"
              >
                {[1, 2, 3, 4, 5].map((value) => {
                  const filled = value <= displayedRating;
                  return (
                    <button
                      key={value}
                      type="button"
                      role="radio"
                      aria-checked={rating === value}
                      aria-label={`${value} star${value > 1 ? 's' : ''}`}
                      onMouseEnter={() => setHoverRating(value)}
                      onMouseLeave={() => setHoverRating(0)}
                      onClick={() => {
                        setRating(value);
                        if (error) setError('');
                      }}
                      className="p-1.5 rounded-xl hover:scale-110 active:scale-95 transition-transform focus:outline-none focus:ring-2 focus:ring-[#F5C518]"
                    >
                      <Star
                        className={`w-9 h-9 transition-colors ${
                          filled
                            ? 'fill-[#F5C518] text-[#F5C518] drop-shadow-xs'
                            : 'text-slate-300 dark:text-slate-600'
                        }`}
                      />
                    </button>
                  );
                })}
              </div>
              <p
                className={`mt-1.5 text-xs font-semibold min-h-[18px] ${
                  displayedRating > 0
                    ? 'text-[#0A2558] dark:text-[#F5C518]'
                    : 'text-slate-400 dark:text-slate-500'
                }`}
              >
                {displayedRating > 0 ? RATING_LABELS[displayedRating] : 'Tap a star to rate'}
              </p>
            </div>

            {/* Focus areas */}
            <div>
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300 mb-2">
                Which areas stand out or need improvement?{' '}
                <span className="font-normal text-slate-400">(optional)</span>
              </p>
              <div className="flex flex-wrap gap-2">
                {PERFORMANCE_AREAS.map((area) => {
                  const active = selectedAreas.includes(area);
                  return (
                    <button
                      key={area}
                      type="button"
                      onClick={() => toggleArea(area)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${
                        active
                          ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                          : 'bg-slate-100 dark:bg-[#0E2242] border-slate-200 dark:border-[#1D396B] text-slate-700 dark:text-slate-300 hover:border-[#1D6FF2]'
                      }`}
                    >
                      {area}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Feedback textarea */}
            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="app-review-feedback"
                  className="text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  Where should we improve?{' '}
                  <span className="font-normal text-slate-400">(optional)</span>
                </label>
                <span className="text-[11px] font-mono-tabular text-slate-400">
                  {feedback.length}/1500
                </span>
              </div>
              <textarea
                id="app-review-feedback"
                rows={4}
                maxLength={1500}
                value={feedback}
                onChange={(e) => setFeedback(e.target.value)}
                placeholder="Tell us about speed, live match updates, design, or any feature you'd love to see improved..."
                className="w-full rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-300 dark:border-[#1E3A6B] px-3.5 py-2.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D6FF2] resize-none"
              />
            </div>

            {/* Optional reviewer name */}
            <div>
              <label
                htmlFor="app-review-name"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Your Name <span className="font-normal text-slate-400">(optional — stay anonymous if blank)</span>
              </label>
              <input
                id="app-review-name"
                type="text"
                maxLength={60}
                value={reviewerName}
                onChange={(e) => setReviewerName(e.target.value)}
                placeholder="e.g. Tonny"
                className="w-full min-h-[42px] rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-300 dark:border-[#1E3A6B] px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#1D6FF2]"
              />
            </div>

            {error && (
              <div className="rounded-xl bg-rose-500/10 border border-rose-500/40 px-3.5 py-2 text-xs font-semibold text-rose-600 dark:text-rose-300">
                {error}
              </div>
            )}

            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="button"
                onClick={handleDismiss}
                disabled={submitting}
                className="min-h-[44px] px-4 rounded-xl text-xs font-bold text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#13294E] transition-colors"
              >
                {manualOpen ? 'Cancel' : 'Remind Me Later'}
              </button>
              <button
                type="submit"
                disabled={submitting || rating < 1}
                className="min-h-[44px] px-6 rounded-xl bg-[#1D6FF2] hover:bg-[#1559C7] disabled:opacity-50 text-white text-sm font-bold shadow-sm transition-colors"
              >
                {submitting ? 'Sending...' : 'Submit Review'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}

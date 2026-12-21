import { useCallback, useEffect, useState } from 'react';
import { MessageSquareHeart, RefreshCw, Smartphone, Star, Trash2 } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';

interface AppReviewRecord {
  id: number;
  rating: number;
  performanceAreas: string[];
  feedback: string;
  reviewerName: string;
  activeUsageHours: number;
  appPlatform: string;
  createdAt: string;
}

interface AppReviewSummary {
  totalReviews: number;
  averageRating: number;
  ratingBreakdown: Record<number, number>;
  topAreas: Array<{ area: string; count: number }>;
}

interface AdminReviewsTabProps {
  syncVersion?: number;
}

export function AdminReviewsTab({ syncVersion = 0 }: AdminReviewsTabProps) {
  const [summary, setSummary] = useState<AppReviewSummary>({
    totalReviews: 0,
    averageRating: 0,
    ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
    topAreas: [],
  });
  const [reviews, setReviews] = useState<AppReviewRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filterRating, setFilterRating] = useState<number | 'all'>('all');
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const loadReviews = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/app-reviews');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load app reviews.');
      setSummary(
        data.summary || {
          totalReviews: 0,
          averageRating: 0,
          ratingBreakdown: { 1: 0, 2: 0, 3: 0, 4: 0, 5: 0 },
          topAreas: [],
        }
      );
      setReviews(Array.isArray(data.reviews) ? data.reviews : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to load app reviews.');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadReviews(reviews.length > 0);
  }, [loadReviews, syncVersion]);

  const handleDelete = async (id: number) => {
    setDeletingId(id);
    setError('');
    try {
      const res = await authFetch(`/api/admin/app-reviews/${id}`, { method: 'DELETE' });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Failed to delete review.');
      void loadReviews(true);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Could not delete review.');
    } finally {
      setDeletingId(null);
    }
  };

  const filteredReviews =
    filterRating === 'all' ? reviews : reviews.filter((r) => r.rating === filterRating);

  const formatDate = (iso: string) => {
    try {
      return new Date(iso).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
            App Reviews &amp; Ratings
          </h2>
          <p className="text-xs sm:text-sm text-slate-400 mt-1">
            Feedback submitted by fans after 72 active hours in the app (or via Rate App in the menu).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadReviews(false)}
          disabled={loading}
          className="min-h-[40px] px-4 rounded-xl bg-[#0E2242] hover:bg-[#173361] border border-[#1E3B70] text-sm font-semibold text-white inline-flex items-center gap-2 disabled:opacity-60"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div className="rounded-xl bg-rose-500/15 border border-rose-500/40 px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {/* Summary metrics */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <div className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-5 flex flex-col justify-center">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400">Average Rating</p>
          <div className="flex items-end gap-3 mt-2">
            <span className="font-mono-tabular text-5xl font-extrabold text-[#F5C518] leading-none">
              {summary.totalReviews > 0 ? summary.averageRating.toFixed(1) : '—'}
            </span>
            <div className="pb-1">
              <div className="flex items-center gap-0.5">
                {[1, 2, 3, 4, 5].map((s) => (
                  <Star
                    key={s}
                    className={`w-4 h-4 ${
                      s <= Math.round(summary.averageRating)
                        ? 'fill-[#F5C518] text-[#F5C518]'
                        : 'text-slate-600'
                    }`}
                  />
                ))}
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {summary.totalReviews} review{summary.totalReviews === 1 ? '' : 's'}
              </p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-5 space-y-2">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-2">
            Rating Breakdown
          </p>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = summary.ratingBreakdown[star] || 0;
            const pct = summary.totalReviews > 0 ? Math.round((count / summary.totalReviews) * 100) : 0;
            return (
              <div key={star} className="flex items-center gap-2.5 text-xs">
                <span className="w-8 font-mono-tabular font-bold text-slate-200 inline-flex items-center gap-1">
                  {star} <Star className="w-3 h-3 fill-[#F5C518] text-[#F5C518]" />
                </span>
                <div className="flex-1 h-2 rounded-full bg-[#071428] overflow-hidden">
                  <div
                    className="h-full bg-[#F5C518] rounded-full transition-all"
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <span className="w-10 text-right font-mono-tabular text-slate-400">{count}</span>
              </div>
            );
          })}
        </div>

        <div className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-5">
          <p className="text-xs font-bold uppercase tracking-wider text-slate-400 mb-3">
            Most Mentioned Areas
          </p>
          {summary.topAreas.length === 0 ? (
            <p className="text-xs text-slate-500">No area tags submitted yet.</p>
          ) : (
            <div className="space-y-2">
              {summary.topAreas.slice(0, 6).map((item) => (
                <div key={item.area} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200 font-medium">{item.area}</span>
                  <span className="px-2 py-0.5 rounded-md bg-[#1D6FF2]/20 text-[#93C5FD] font-mono-tabular font-bold">
                    {item.count}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Filter bar */}
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => setFilterRating('all')}
          className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${
            filterRating === 'all'
              ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
              : 'bg-[#0E2242] border-[#1D396B] text-slate-300 hover:text-white'
          }`}
        >
          All ({reviews.length})
        </button>
        {[5, 4, 3, 2, 1].map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => setFilterRating(s)}
            className={`px-3 py-1.5 rounded-lg text-xs font-bold border inline-flex items-center gap-1 ${
              filterRating === s
                ? 'bg-[#F5C518] border-[#F5C518] text-[#071428]'
                : 'bg-[#0E2242] border-[#1D396B] text-slate-300 hover:text-white'
            }`}
          >
            <span>{s}</span>
            <Star className="w-3 h-3 fill-current" />
            <span>({summary.ratingBreakdown[s] || 0})</span>
          </button>
        ))}
      </div>

      {/* Review list */}
      {loading && reviews.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-8 text-center text-sm text-slate-400">
          Loading app reviews...
        </div>
      ) : filteredReviews.length === 0 ? (
        <div className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-10 text-center flex flex-col items-center gap-2">
          <MessageSquareHeart className="w-8 h-8 text-slate-500" />
          <p className="text-sm font-semibold text-slate-300">No reviews match this filter yet.</p>
          <p className="text-xs text-slate-500">
            Reviews submitted by users will appear here immediately.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredReviews.map((review) => (
            <div
              key={review.id}
              className="rounded-2xl bg-[#0B1D3B] border border-[#1A3563] p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex items-center gap-0.5">
                      {[1, 2, 3, 4, 5].map((s) => (
                        <Star
                          key={s}
                          className={`w-4 h-4 ${
                            s <= review.rating ? 'fill-[#F5C518] text-[#F5C518]' : 'text-slate-600'
                          }`}
                        />
                      ))}
                    </div>
                    <span className="text-sm font-bold text-white">
                      {review.reviewerName || 'Anonymous Fan'}
                    </span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-[#071428] border border-[#1A3563] text-[10px] font-semibold uppercase text-slate-300">
                      <Smartphone className="w-3 h-3" />
                      {review.appPlatform}
                    </span>
                    {review.activeUsageHours > 0 && (
                      <span className="text-[11px] font-mono-tabular text-slate-400">
                        {review.activeUsageHours}h active
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-slate-400 mt-1">{formatDate(review.createdAt)}</p>
                </div>

                <button
                  type="button"
                  disabled={deletingId === review.id}
                  onClick={() => void handleDelete(review.id)}
                  aria-label="Delete review"
                  className="min-h-[34px] min-w-[34px] rounded-lg bg-[#071428] hover:bg-rose-950/70 border border-[#1A3563] hover:border-rose-600/60 text-slate-400 hover:text-rose-300 flex items-center justify-center transition-colors disabled:opacity-50"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>

              {review.performanceAreas.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {review.performanceAreas.map((area) => (
                    <span
                      key={area}
                      className="px-2.5 py-0.5 rounded-md bg-[#1D6FF2]/20 border border-[#1D6FF2]/40 text-[11px] font-semibold text-[#BFDBFE]"
                    >
                      {area}
                    </span>
                  ))}
                </div>
              )}

              {review.feedback ? (
                <p className="text-sm text-slate-200 whitespace-pre-wrap leading-relaxed">
                  {review.feedback}
                </p>
              ) : (
                <p className="text-xs italic text-slate-500">No written comment provided.</p>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

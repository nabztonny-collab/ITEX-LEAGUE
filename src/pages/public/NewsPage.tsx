import { useEffect, useState } from 'react';
import { Calendar, ChevronRight, Megaphone, RotateCcw, X, ZoomIn, ZoomOut } from 'lucide-react';
import type { NewsItem } from '../../types/league.ts';
import { categoryLabel, formatTimestamp } from '../../utils/format.ts';
import { safeFetchJson } from '../../utils/safeFetch.ts';

interface NewsPageProps {
  syncVersion: number;
}

export function NewsPage({ syncVersion }: NewsPageProps) {
  const [articles, setArticles] = useState<NewsItem[]>([]);
  const [category, setCategory] = useState('all');
  const [activeArticle, setActiveArticle] = useState<NewsItem | null>(null);
  const [zoomOpen, setZoomOpen] = useState(false);
  const [zoomScale, setZoomScale] = useState(1);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const controller = new AbortController();
    setLoading((prev) => (articles.length === 0 ? true : prev));
    const qs = category !== 'all' ? `?category=${category}` : '';
    void safeFetchJson<{ news?: NewsItem[] }>(`/api/public/news${qs}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted || !res) return;
        const list: NewsItem[] = res.news || [];
        setArticles(list);
        try {
          const params = new URLSearchParams(window.location.search);
          const targetId = Number(params.get('article'));
          if (targetId > 0) {
            const found = list.find((a) => a.id === targetId);
            if (found) setActiveArticle(found);
          }
        } catch {
          // ignore query parse errors
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [category, syncVersion]);

  const openImageZoom = () => {
    setZoomScale(1);
    setZoomOpen(true);
  };

  const adjustZoom = (delta: number) => {
    setZoomScale((prev) => Math.max(1, Math.min(4, Number((prev + delta).toFixed(2)))));
  };

  const categories = [
    { key: 'all', label: 'All' },
    { key: 'tournament_news', label: 'Tournament News' },
    { key: 'fixture_announcements', label: 'Fixture Updates' },
    { key: 'registration_updates', label: 'Registrations' },
    { key: 'match_reports', label: 'Match Reports' },
    { key: 'disciplinary_announcements', label: 'Disciplinary' },
    { key: 'awards', label: 'Awards' },
    { key: 'transfers', label: 'Transfers' },
    { key: 'general_announcements', label: 'General' },
  ];

  const extractArticleCaption = (article: NewsItem): { caption: string; body: string } => {
    const raw = article.content || '';
    const match = raw.match(/^Photo Caption:\s*(.+?)(?:\n\n|\r\n\r\n)([\s\S]*)$/);
    if (match) {
      return { caption: match[1].trim(), body: match[2].trim() };
    }
    return { caption: '', body: raw };
  };

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex items-center gap-2.5">
        <Megaphone className="w-7 h-7 text-[#B45309] dark:text-[#F5C518]" />
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-wide">
            News &amp; Announcements
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
            Official league bulletins, match reports, fixture changes, and disciplinary updates.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-xl overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setCategory(cat.key)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              category === cat.key
                ? 'bg-[#1D6FF2] text-white'
                : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-[#15315E]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {loading && articles.length === 0 ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-slate-200 dark:bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl p-10 text-center">
          <Megaphone className="w-9 h-9 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No announcements published in this category.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {articles.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                setActiveArticle(item);
                setZoomOpen(false);
                setZoomScale(1);
              }}
              className="w-full text-left bg-white dark:bg-[#0E2242] hover:bg-slate-50 dark:hover:bg-[#122B52] border border-slate-200 dark:border-[#1B335C] hover:border-[#1D6FF2] rounded-2xl p-4 flex gap-4 items-center transition-colors"
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className={`w-24 h-24 sm:w-28 sm:h-28 rounded-xl shrink-0 bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#18315A] ${
                    item.category === 'transfers' ? 'object-cover object-top' : 'object-contain'
                  }`}
                />
              ) : (
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl bg-[#1D6FF2] flex items-center justify-center shrink-0">
                  <Calendar className="w-9 h-9 text-white" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <span className="text-[#B45309] dark:text-[#F5C518] font-semibold">
                    {categoryLabel(item.category)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimestamp(item.publishedAt || item.createdAt)}</span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white line-clamp-2">
                  {item.title}
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2">
                  {item.summary || item.content}
                </p>
              </div>
              <ChevronRight className="w-5 h-5 text-slate-400 shrink-0" />
            </button>
          ))}
        </div>
      )}

      {/* Article Reader Modal */}
      {activeArticle && (
        <div
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
          onClick={() => setActiveArticle(null)}
        >
          <div
            className="w-full max-w-3xl bg-white dark:bg-[#0A1A36] border border-slate-200 dark:border-[#1E3A6B] rounded-2xl overflow-hidden max-h-[92vh] flex flex-col shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3 px-5 pt-4 pb-3 border-b border-slate-200 dark:border-[#18315A] shrink-0">
              <div className="min-w-0">
                <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                  <span className="text-[#B45309] dark:text-[#F5C518] font-semibold">
                    {categoryLabel(activeArticle.category)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimestamp(activeArticle.publishedAt || activeArticle.createdAt)}</span>
                </div>
                <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-slate-900 dark:text-white leading-tight">
                  {activeArticle.title}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setActiveArticle(null)}
                aria-label="Close article"
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-slate-100 dark:bg-[#0E2242] text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="overflow-y-auto flex-1">
              {(() => {
                const { caption, body } = extractArticleCaption(activeArticle);
                return (
                  <>
                    {activeArticle.imageUrl && (
                      <figure className="relative bg-slate-100 dark:bg-[#050E1E] border-b border-slate-200 dark:border-[#18315A] p-2 sm:p-3 flex flex-col items-center">
                        <button
                          type="button"
                          onClick={openImageZoom}
                          className="group relative w-full flex items-center justify-center focus:outline-none"
                          title="Tap or click to inspect full image with zoom"
                        >
                          <img
                            src={activeArticle.imageUrl}
                            alt={caption || activeArticle.title}
                            referrerPolicy="no-referrer"
                            className={`w-full max-h-[60vh] rounded-lg ${
                              activeArticle.category === 'transfers'
                                ? 'object-contain bg-[#071428]'
                                : 'object-contain'
                            }`}
                          />
                          <span className="absolute bottom-3 right-3 px-3 py-1.5 rounded-full bg-black/75 text-white text-xs font-semibold inline-flex items-center gap-1.5 shadow-md group-hover:bg-[#1D6FF2] transition-colors">
                            <ZoomIn className="w-3.5 h-3.5" />
                            Tap to Zoom Full Image
                          </span>
                        </button>
                        {caption && (
                          <figcaption className="mt-2.5 w-full px-2 text-center text-xs sm:text-sm italic text-slate-600 dark:text-slate-300">
                            {caption}
                          </figcaption>
                        )}
                      </figure>
                    )}

                    <div className="p-5 sm:p-6">
                      <p className="text-sm sm:text-base text-slate-700 dark:text-slate-200 leading-relaxed whitespace-pre-line">
                        {body}
                      </p>
                    </div>
                  </>
                );
              })()}
            </div>
          </div>
        </div>
      )}

      {/* Fullscreen Interactive Zoom & Pan Lightbox */}
      {activeArticle && activeArticle.imageUrl && zoomOpen && (
        <div
          className="fixed inset-0 z-[60] bg-black/95 flex flex-col"
          onWheel={(e) => {
            if (e.deltaY < 0) adjustZoom(0.25);
            else adjustZoom(-0.25);
          }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 bg-[#071428]/90 border-b border-[#1E3A6B] text-white shrink-0">
            <span className="text-xs sm:text-sm font-bold truncate max-w-[45vw]">
              {activeArticle.title}
            </span>
            <div className="flex items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => adjustZoom(-0.5)}
                disabled={zoomScale <= 1}
                aria-label="Zoom out"
                className="min-h-[38px] px-2.5 rounded-lg bg-[#0E2242] border border-[#1E3A6B] text-white disabled:opacity-40 inline-flex items-center gap-1 text-xs font-semibold"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="font-mono-tabular text-xs font-bold text-[#F5C518] min-w-[46px] text-center">
                {Math.round(zoomScale * 100)}%
              </span>
              <button
                type="button"
                onClick={() => adjustZoom(0.5)}
                disabled={zoomScale >= 4}
                aria-label="Zoom in"
                className="min-h-[38px] px-2.5 rounded-lg bg-[#0E2242] border border-[#1E3A6B] text-white disabled:opacity-40 inline-flex items-center gap-1 text-xs font-semibold"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setZoomScale(1)}
                aria-label="Reset zoom"
                className="min-h-[38px] px-2.5 rounded-lg bg-[#0E2242] border border-[#1E3A6B] text-slate-200 hover:text-white inline-flex items-center gap-1 text-xs font-semibold"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Reset
              </button>
              <button
                type="button"
                onClick={() => setZoomOpen(false)}
                aria-label="Close zoomed image"
                className="min-h-[38px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white text-xs font-bold inline-flex items-center gap-1"
              >
                <X className="w-4 h-4" />
                Close
              </button>
            </div>
          </div>

          <div className="flex-1 overflow-auto p-4 flex items-center justify-center touch-pan-x touch-pan-y">
            <img
              src={activeArticle.imageUrl}
              alt={activeArticle.title}
              referrerPolicy="no-referrer"
              onClick={() => adjustZoom(zoomScale >= 2 ? -zoomScale + 1 : 0.75)}
              style={{
                width: `${Math.round(zoomScale * 100)}%`,
                maxWidth: zoomScale === 1 ? '100%' : 'none',
                maxHeight: zoomScale === 1 ? '85vh' : 'none',
              }}
              className="object-contain transition-[width] duration-150 cursor-zoom-in select-none"
            />
          </div>
        </div>
      )}
    </div>
  );
}

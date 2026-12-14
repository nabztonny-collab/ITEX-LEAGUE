import { useEffect, useState } from 'react';
import { Calendar, ChevronRight, Megaphone, X } from 'lucide-react';
import type { NewsItem } from '../../types/league.ts';
import { categoryLabel, formatTimestamp } from '../../utils/format.ts';

interface NewsPageProps {
  syncVersion: number;
}

export function NewsPage({ syncVersion }: NewsPageProps) {
  const [articles, setArticles] = useState<NewsItem[]>([]);
  const [category, setCategory] = useState('all');
  const [activeArticle, setActiveArticle] = useState<NewsItem | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    const qs = category !== 'all' ? `?category=${category}` : '';
    fetch(`/api/public/news${qs}`)
      .then((r) => r.json())
      .then((res) => {
        if (!cancelled) setArticles(res.news || []);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [category, syncVersion]);

  const categories = [
    { key: 'all', label: 'All' },
    { key: 'tournament_news', label: 'Tournament News' },
    { key: 'fixture_announcements', label: 'Fixture Updates' },
    { key: 'registration_updates', label: 'Registrations' },
    { key: 'match_reports', label: 'Match Reports' },
    { key: 'disciplinary_announcements', label: 'Disciplinary' },
    { key: 'awards', label: 'Awards' },
    { key: 'general_announcements', label: 'General' },
  ];

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-5 sm:py-8 space-y-5">
      <div className="flex items-center gap-2.5">
        <Megaphone className="w-7 h-7 text-[#F5C518]" />
        <div>
          <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-white tracking-wide">
            News & Announcements
          </h1>
          <p className="text-xs sm:text-sm text-slate-300">
            Official league bulletins, match reports, fixture changes, and disciplinary updates.
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#0E2242] border border-[#1B335C] rounded-xl overflow-x-auto">
        {categories.map((cat) => (
          <button
            key={cat.key}
            type="button"
            onClick={() => setCategory(cat.key)}
            className={`min-h-[40px] px-3.5 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors ${
              category === cat.key
                ? 'bg-[#1D6FF2] text-white'
                : 'text-slate-300 hover:text-white hover:bg-[#15315E]'
            }`}
          >
            {cat.label}
          </button>
        ))}
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((i) => (
            <div key={i} className="h-32 rounded-2xl bg-[#0E2242] animate-pulse" />
          ))}
        </div>
      ) : articles.length === 0 ? (
        <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-10 text-center">
          <Megaphone className="w-9 h-9 text-slate-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-white">No announcements published in this category.</p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {articles.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setActiveArticle(item)}
              className="w-full text-left bg-[#0E2242] hover:bg-[#122B52] border border-[#1B335C] hover:border-[#1D6FF2] rounded-2xl p-4 flex gap-4 items-center transition-colors"
            >
              {item.imageUrl ? (
                <img
                  src={item.imageUrl}
                  alt={item.title}
                  referrerPolicy="no-referrer"
                  className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl object-cover shrink-0 bg-[#071428]"
                />
              ) : (
                <div className="w-24 h-24 sm:w-28 sm:h-28 rounded-xl bg-[#1D6FF2] flex items-center justify-center shrink-0">
                  <Calendar className="w-9 h-9 text-white" />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-slate-400">
                  <span className="text-[#F5C518] font-semibold">
                    {categoryLabel(item.category)}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatTimestamp(item.publishedAt || item.createdAt)}</span>
                </div>
                <h2 className="text-base sm:text-lg font-bold text-white line-clamp-2">
                  {item.title}
                </h2>
                <p className="text-xs text-slate-300 line-clamp-2">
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
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-2xl bg-[#0A1A36] border border-[#1E3A6B] rounded-2xl overflow-hidden max-h-[90vh] flex flex-col">
            {activeArticle.imageUrl && (
              <img
                src={activeArticle.imageUrl}
                alt={activeArticle.title}
                referrerPolicy="no-referrer"
                className="w-full h-52 object-cover"
              />
            )}
            <div className="p-5 sm:p-6 overflow-y-auto space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-400 mb-1">
                    <span className="text-[#F5C518] font-semibold">
                      {categoryLabel(activeArticle.category)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{formatTimestamp(activeArticle.publishedAt || activeArticle.createdAt)}</span>
                  </div>
                  <h2 className="font-display text-2xl sm:text-3xl font-extrabold text-white">
                    {activeArticle.title}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveArticle(null)}
                  aria-label="Close article"
                  className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-lg bg-[#0E2242] text-slate-300 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
              <p className="text-sm text-slate-200 leading-relaxed whitespace-pre-line">
                {activeArticle.content}
              </p>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

import { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  CheckCircle2,
  ChevronDown,
  Eye,
  EyeOff,
  Film,
  GripVertical,
  History,
  Image as ImageIcon,
  Images,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { optimizeHeroPhotoForUpload, uploadMediaWithProgress } from '../../lib/mediaUpload.ts';
import {
  DEFAULT_BRANDING_CONFIG,
  DEFAULT_CONTENT_CONFIG,
  DEFAULT_HERO_CONFIG,
  DEFAULT_HERO_SLIDES,
  HERO_SLIDE_CATEGORIES,
} from '../../services/siteDefaults.ts';
import { AnimatedHero } from '../../components/AnimatedHero.tsx';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type {
  BrandingConfig,
  ContentConfig,
  HeroConfig,
  HeroSlideItem,
  HeroTransitionEffect,
  SiteConfigAdminEntry,
} from '../../types/league.ts';

interface AdminHeroTabProps {
  entry: SiteConfigAdminEntry<HeroConfig> | null;
  branding: BrandingConfig;
  content: ContentConfig;
  onRefresh: () => void;
}

type PickerTarget =
  | { kind: 'slot'; slot: 'activeImageUrl' | 'activeVideoUrl' | 'mobileBackgroundUrl' | 'staticFallbackUrl' }
  | { kind: 'add_slide' }
  | { kind: 'replace_slide'; slideId: string }
  | { kind: 'replace_slide_mobile'; slideId: string };

function ensureUniqueSlides(list: HeroSlideItem[]): HeroSlideItem[] {
  const seen = new Set<string>();
  return list.map((item, idx) => {
    const base = (item.id || `slide-${idx + 1}`).trim() || `slide-${idx + 1}`;
    let id = base;
    let counter = 2;
    while (seen.has(id)) {
      id = `${base}-${counter++}`;
    }
    seen.add(id);
    return id === item.id ? item : { ...item, id };
  });
}

export function AdminHeroTab({ entry, branding, content, onRefresh }: AdminHeroTabProps) {
  const [form, setForm] = useState<HeroConfig>(() => {
    const base = entry?.draft ?? DEFAULT_HERO_CONFIG;
    return {
      ...DEFAULT_HERO_CONFIG,
      ...base,
      slideshow: {
        ...DEFAULT_HERO_CONFIG.slideshow,
        ...(base.slideshow || {}),
        slides: ensureUniqueSlides(base.slideshow?.slides ?? DEFAULT_HERO_SLIDES),
      },
    };
  });
  const [pickerTarget, setPickerTarget] = useState<PickerTarget | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<{
    current: number;
    total: number;
    pct: number;
    fileName: string;
  } | null>(null);
  const [draggedIndex, setDraggedIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [newCaptionDraft, setNewCaptionDraft] = useState('');
  const [editingCaptionIdx, setEditingCaptionIdx] = useState<number | null>(null);
  const [editingCaptionVal, setEditingCaptionVal] = useState('');
  const [openCaptionSlideId, setOpenCaptionSlideId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (!openCaptionSlideId) return;
    const handleOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement | null;
      if (!target?.closest('[data-caption-combo]')) {
        setOpenCaptionSlideId(null);
      }
    };
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpenCaptionSlideId(null);
    };
    document.addEventListener('mousedown', handleOutside);
    document.addEventListener('keydown', handleKey);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      document.removeEventListener('keydown', handleKey);
    };
  }, [openCaptionSlideId]);

  useEffect(() => {
    if (entry?.draft) {
      setForm({
        ...DEFAULT_HERO_CONFIG,
        ...entry.draft,
        slideshow: {
          ...DEFAULT_HERO_CONFIG.slideshow,
          ...(entry.draft.slideshow || {}),
          categories: Array.isArray(entry.draft.slideshow?.categories)
            ? entry.draft.slideshow.categories
            : [...HERO_SLIDE_CATEGORIES],
          slides: ensureUniqueSlides(entry.draft.slideshow?.slides ?? DEFAULT_HERO_SLIDES),
        },
      });
    }
  }, [entry]);

  const slideshow = form.slideshow ?? DEFAULT_HERO_CONFIG.slideshow;
  const slides = ensureUniqueSlides(slideshow.slides ?? []);
  const slideCategories = Array.isArray(slideshow.categories)
    ? slideshow.categories
    : [...HERO_SLIDE_CATEGORIES];
  const allSystemCaptions = (() => {
    const seen = new Set<string>();
    const list: string[] = [];
    for (const raw of [...slideCategories, ...slides.map((s) => s.category)]) {
      const clean = (raw || '').trim();
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      list.push(clean);
    }
    return list;
  })();
  const enabledCount = slides.filter((s) => s.enabled).length;

  const updateSlideshow = (patch: Partial<HeroConfig['slideshow']>) => {
    setForm((prev) => ({
      ...prev,
      slideshow: {
        ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
        ...patch,
        ...(patch.slides ? { slides: ensureUniqueSlides(patch.slides) } : {}),
      },
    }));
  };

  const addCaptionPreset = () => {
    const clean = newCaptionDraft.trim().slice(0, 80);
    if (!clean) return;
    if (slideCategories.some((c) => c.toLowerCase() === clean.toLowerCase())) {
      setNewCaptionDraft('');
      return;
    }
    updateSlideshow({ categories: [...slideCategories, clean] });
    setNewCaptionDraft('');
  };

  const saveEditedCaptionPreset = (idx: number) => {
    const oldVal = slideCategories[idx];
    const clean = editingCaptionVal.trim().slice(0, 80);
    if (!clean || !oldVal) return;
    const nextCats = [...slideCategories];
    const dupIdx = nextCats.findIndex((c, i) => i !== idx && c.toLowerCase() === clean.toLowerCase());
    if (dupIdx !== -1) {
      nextCats.splice(idx, 1);
    } else {
      nextCats[idx] = clean;
    }
    const nextSlides = slides.map((s) =>
      s.category.trim().toLowerCase() === oldVal.trim().toLowerCase()
        ? { ...s, category: clean }
        : s
    );
    updateSlideshow({ categories: nextCats, slides: nextSlides });
    setEditingCaptionIdx(null);
    setEditingCaptionVal('');
  };

  const removeCaptionPreset = (idx: number) => {
    const nextCats = slideCategories.filter((_, i) => i !== idx);
    updateSlideshow({ categories: nextCats });
    if (editingCaptionIdx === idx) {
      setEditingCaptionIdx(null);
      setEditingCaptionVal('');
    }
  };

  const resetCaptionPresets = () => {
    updateSlideshow({ categories: [...HERO_SLIDE_CATEGORIES] });
    setEditingCaptionIdx(null);
    setEditingCaptionVal('');
  };

  const runAction = async (mode: 'draft' | 'publish' | 'cancel' | 'restore') => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/site-config/hero/${mode}`, {
        method: mode === 'draft' ? 'PUT' : 'POST',
        body: mode === 'draft' || mode === 'publish' ? JSON.stringify(form) : undefined,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Hero update failed.');
      if (body.entry?.draft) {
        setForm({
          ...DEFAULT_HERO_CONFIG,
          ...body.entry.draft,
          slideshow: {
            ...DEFAULT_HERO_CONFIG.slideshow,
            ...(body.entry.draft.slideshow || {}),
            slides: ensureUniqueSlides(body.entry.draft.slideshow?.slides ?? DEFAULT_HERO_SLIDES),
          },
        });
      }
      setFeedback({
        type: 'ok',
        text:
          mode === 'draft'
            ? 'Hero slideshow draft saved. Review the live preview above and click Save & Publish when ready.'
            : mode === 'publish'
              ? 'Hero slideshow and display settings published live to the public homepage.'
              : mode === 'cancel'
                ? 'Reverted draft hero configuration back to the live published version.'
                : 'Restored previous published hero slideshow configuration.',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const handleMultiPhotoUpload = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList).filter((f) => f.type.startsWith('image/'));
    if (files.length === 0) {
      setFeedback({ type: 'err', text: 'Please select PNG, JPEG, or WebP photograph files.' });
      return;
    }

    setFeedback(null);
    const newlyCreatedSlides: HeroSlideItem[] = [];
    const errors: string[] = [];

    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadStatus({
        current: i + 1,
        total: files.length,
        pct: 8,
        fileName: file.name,
      });

      try {
        const optimized = await optimizeHeroPhotoForUpload(file, 1600, 0.85);
        const cleanTitle = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim() || 'Football Highlight';
        const asset = await uploadMediaWithProgress(optimized.blob, {
          fileName: optimized.fileName,
          title: cleanTitle,
          category: 'stadium_backgrounds',
          onProgress: (pct) => {
            setUploadStatus({
              current: i + 1,
              total: files.length,
              pct,
              fileName: file.name,
            });
          },
        });

        newlyCreatedSlides.push({
          id: `slide-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          imageUrl: asset.url,
          title: cleanTitle.slice(0, 100),
          category: slideCategories[0] || 'Matchday Highlights',
          enabled: true,
        });
      } catch (err: unknown) {
        errors.push(`${file.name}: ${err instanceof Error ? err.message : 'Upload failed'}`);
      }
    }

    setUploadStatus(null);

    if (newlyCreatedSlides.length > 0) {
      setForm((prev) => {
        const existingSlides = prev.slideshow?.slides ?? DEFAULT_HERO_CONFIG.slideshow.slides;
        const existingIds = new Set(existingSlides.map((s) => s.id));
        const uniqueNewSlides = newlyCreatedSlides.filter((s) => !existingIds.has(s.id));
        return {
          ...prev,
          backgroundType: 'slideshow',
          slideshow: {
            ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
            slides: ensureUniqueSlides([...existingSlides, ...uniqueNewSlides]),
          },
        };
      });
    }

    if (errors.length > 0) {
      setFeedback({
        type: 'err',
        text: `Uploaded ${newlyCreatedSlides.length} photo(s), with errors: ${errors.join(' | ')}`,
      });
    } else if (newlyCreatedSlides.length > 0) {
      setFeedback({
        type: 'ok',
        text: `Added ${newlyCreatedSlides.length} optimized photograph${newlyCreatedSlides.length === 1 ? '' : 's'} to the slideshow. Click Save & Publish to make them live.`,
      });
    }
  };

  const reorderSlides = (fromIdx: number, toIdx: number) => {
    setForm((prev) => {
      const current = prev.slideshow?.slides ?? [];
      if (fromIdx === toIdx || fromIdx < 0 || toIdx < 0 || fromIdx >= current.length || toIdx >= current.length) {
        return prev;
      }
      const next = [...current];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      return {
        ...prev,
        slideshow: {
          ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
          slides: next,
        },
      };
    });
  };

  const updateSingleSlide = (slideId: string, patch: Partial<HeroSlideItem>) => {
    setForm((prev) => {
      const current = prev.slideshow?.slides ?? [];
      return {
        ...prev,
        slideshow: {
          ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
          slides: current.map((s) => (s.id === slideId ? { ...s, ...patch } : s)),
        },
      };
    });
  };

  const removeSlide = (slideId: string) => {
    setForm((prev) => {
      const current = prev.slideshow?.slides ?? [];
      return {
        ...prev,
        slideshow: {
          ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
          slides: current.filter((s) => s.id !== slideId),
        },
      };
    });
  };

  const toggleEffect = (key: keyof HeroConfig['effects']) => {
    setForm((prev) => ({
      ...prev,
      effects: {
        ...prev.effects,
        [key]: !prev.effects[key],
      },
    }));
  };

  return (
    <div className="space-y-6">
      {/* Header & Workflow Controls */}
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Images className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Hero Slideshow Manager
            </h2>
            {entry?.hasUnpublishedChanges && (
              <span className="px-2.5 py-0.5 rounded-md bg-[#F5C518]/20 border border-[#F5C518]/50 text-[#F5C518] text-[11px] font-bold">
                Unpublished Draft
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300">
            Upload and curate rotating football photography, reorder slides by drag and drop, tune transition timing, and publish directly to the homepage.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction('draft')}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <Save className="w-4 h-4" />
            Save Draft
          </button>
          <button
            type="button"
            disabled={busy || !entry?.hasUnpublishedChanges}
            onClick={() => void runAction('cancel')}
            className="min-h-[40px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-slate-300 hover:text-white inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Cancel Changes
          </button>
          {entry?.hasPrevious && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void runAction('restore')}
              className="min-h-[40px] px-3 rounded-xl bg-[#071428] border border-[#F5C518]/40 text-xs font-semibold text-[#F5C518] inline-flex items-center gap-1.5"
            >
              <History className="w-3.5 h-3.5" />
              Restore Previous
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction('publish')}
            className="min-h-[40px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5"
          >
            <CheckCircle2 className="w-4 h-4" />
            Save & Publish
          </button>
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 rounded-xl border text-sm font-medium ${
            feedback.type === 'ok'
              ? 'bg-emerald-950/60 border-emerald-600 text-emerald-200'
              : 'bg-red-950/60 border-red-600 text-red-200'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Embedded Live Interactive Preview */}
      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold text-[#F5C518] uppercase tracking-wider">
          <div className="flex items-center gap-2">
            <Eye className="w-4 h-4" />
            <span>Live Homepage Slideshow Preview (Draft)</span>
          </div>
          <span className="text-[11px] font-medium text-slate-300 normal-case">
            {form.backgroundType === 'slideshow'
              ? `${enabledCount} active photo${enabledCount === 1 ? '' : 's'} · ${slideshow.autoRotate ? `Rotates every ${slideshow.intervalSeconds}s` : 'Auto-rotation paused'}`
              : `Mode: ${form.backgroundType.replace('_', ' ')}`}
          </span>
        </div>
        <AnimatedHero
          branding={branding || DEFAULT_BRANDING_CONFIG}
          hero={form}
          content={content || DEFAULT_CONTENT_CONFIG}
          compactPreview
        />
      </div>

      {/* Dedicated Hero Slideshow Manager Card */}
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[#172D52] pb-4">
          <div>
            <h3 className="font-display text-lg sm:text-xl font-bold text-[#F5C518]">
              Homepage Photography Slideshow ({enabledCount}/{slides.length} Active)
            </h3>
            <p className="text-xs text-slate-300">
              Drag and drop cards (or use arrow buttons on mobile) to reorder slides. All uploaded photos are compressed for fast mobile loading and saved in Cloud SQL.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <label className="min-h-[42px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
              <Upload className="w-4 h-4" />
              Upload Multiple Photos
              <input
                type="file"
                multiple
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => {
                  void handleMultiPhotoUpload(e.target.files);
                  e.currentTarget.value = '';
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={() => setPickerTarget({ kind: 'add_slide' })}
              className="min-h-[42px] px-3.5 rounded-xl bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold inline-flex items-center gap-1.5"
            >
              <Plus className="w-4 h-4" />
              Add from Media Library
            </button>

            <button
              type="button"
              onClick={() => {
                updateSlideshow({ slides: DEFAULT_HERO_SLIDES });
                setForm((prev) => ({ ...prev, backgroundType: 'slideshow' }));
              }}
              className="min-h-[42px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] text-slate-300 hover:text-white text-xs font-semibold inline-flex items-center gap-1.5"
              title="Restore default 8-category football photography deck"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#F5C518]" />
              Default 8 Photos
            </button>
          </div>
        </div>

        {uploadStatus && (
          <div className="bg-[#091833] border border-[#1D6FF2]/60 rounded-xl p-3 space-y-1.5">
            <div className="flex items-center justify-between text-xs text-slate-200">
              <span className="truncate">
                Optimizing & uploading photo {uploadStatus.current} of {uploadStatus.total}: {uploadStatus.fileName}
              </span>
              <span className="font-mono-tabular font-bold text-[#F5C518] shrink-0 ml-2">
                {uploadStatus.pct}%
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#071428] overflow-hidden">
              <div
                className="h-full bg-[#1D6FF2] transition-all"
                style={{ width: `${uploadStatus.pct}%` }}
              />
            </div>
          </div>
        )}

        {slides.length === 0 ? (
          <div className="py-10 px-4 rounded-xl border border-dashed border-[#244478] bg-[#091833] text-center space-y-2">
            <ImageIcon className="w-9 h-9 text-[#F5C518] mx-auto opacity-85" />
            <p className="text-sm font-bold text-white">No slideshow photographs configured yet</p>
            <p className="text-xs text-slate-400">
              Upload multiple football photographs above or load the 8 curated football photography slides.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {slides.map((slide, index) => {
              const isDropTarget = dragOverIndex === index && draggedIndex !== index;
              return (
                <div
                  key={slide.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggedIndex(index);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = 'move';
                    if (dragOverIndex !== index) setDragOverIndex(index);
                  }}
                  onDragLeave={() => {
                    if (dragOverIndex === index) setDragOverIndex(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    if (draggedIndex !== null) {
                      reorderSlides(draggedIndex, index);
                    }
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  onDragEnd={() => {
                    setDraggedIndex(null);
                    setDragOverIndex(null);
                  }}
                  className={`relative rounded-xl border p-3 bg-[#091833] transition-colors space-y-3 ${
                    openCaptionSlideId === slide.id ? 'z-30' : 'z-0'
                  } ${
                    isDropTarget
                      ? 'border-[#F5C518] ring-2 ring-[#F5C518]/40'
                      : slide.enabled
                        ? 'border-[#1E3A6B]'
                        : 'border-[#16294B] opacity-65'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    {/* Drag Grip & Order Number */}
                    <div className="flex flex-col items-center gap-1 pt-1 shrink-0">
                      <span
                        className="cursor-grab active:cursor-grabbing p-1 rounded bg-[#071428] border border-[#1B335C] text-slate-400 hover:text-white"
                        title="Drag to reorder"
                      >
                        <GripVertical className="w-4 h-4" />
                      </span>
                      <span className="font-mono-tabular text-[11px] font-bold text-[#F5C518]">
                        #{index + 1}
                      </span>
                    </div>

                    {/* Thumbnail */}
                    <div className="relative w-28 sm:w-32 h-20 rounded-lg overflow-hidden bg-[#071428] border border-[#1B335C] shrink-0">
                      <img
                        src={slide.imageUrl}
                        alt={slide.title || 'Slide photo'}
                        className="w-full h-full object-cover"
                      />
                      {!slide.enabled && (
                        <div className="absolute inset-0 bg-[#061124]/75 flex items-center justify-center text-[10px] font-bold text-slate-200 uppercase">
                          Disabled
                        </div>
                      )}
                    </div>

                    {/* Slide Fields */}
                    <div className="flex-1 min-w-0 space-y-2">
                      <input
                        type="text"
                        value={slide.title}
                        onChange={(e) => updateSingleSlide(slide.id, { title: e.target.value })}
                        placeholder="Photo caption / description..."
                        aria-label={`Slide ${index + 1} title`}
                        className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-white"
                      />

                      <div className="relative" data-caption-combo>
                        <input
                          type="text"
                          value={slide.category}
                          onChange={(e) => updateSingleSlide(slide.id, { category: e.target.value })}
                          placeholder="Type custom caption or click arrow to pick..."
                          aria-label={`Slide ${index + 1} caption`}
                          className="w-full min-h-[36px] pl-2.5 pr-9 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-slate-200 focus:outline-none focus:border-[#F5C518]"
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setOpenCaptionSlideId((prev) => (prev === slide.id ? null : slide.id))
                          }
                          aria-label={`Show all captions for slide ${index + 1}`}
                          aria-expanded={openCaptionSlideId === slide.id}
                          title="Show all captions"
                          className="absolute right-0 top-0 bottom-0 w-9 flex items-center justify-center rounded-r-lg text-slate-300 hover:text-[#F5C518] hover:bg-[#102850]/70 transition-colors"
                        >
                          <ChevronDown
                            className={`w-4 h-4 transition-transform ${
                              openCaptionSlideId === slide.id ? 'rotate-180 text-[#F5C518]' : ''
                            }`}
                          />
                        </button>

                        {openCaptionSlideId === slide.id && (
                          <div
                            role="listbox"
                            aria-label="Available captions"
                            className="absolute left-0 right-0 top-[calc(100%+4px)] z-40 max-h-56 overflow-y-auto rounded-lg bg-[#071428] border border-[#24467D] shadow-2xl py-1"
                          >
                            {slide.category.trim() &&
                              !slideCategories.some(
                                (c) => c.toLowerCase() === slide.category.trim().toLowerCase()
                              ) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const clean = slide.category.trim().slice(0, 80);
                                    updateSlideshow({ categories: [...slideCategories, clean] });
                                    setOpenCaptionSlideId(null);
                                  }}
                                  className="w-full px-3 py-2 text-left text-xs text-[#F5C518] hover:bg-[#102A54] border-b border-[#172D52] flex items-center gap-1.5 font-semibold"
                                >
                                  <Plus className="w-3.5 h-3.5 shrink-0" />
                                  <span className="truncate">Save &ldquo;{slide.category.trim()}&rdquo; to list</span>
                                </button>
                              )}
                            {allSystemCaptions.length === 0 ? (
                              <p className="px-3 py-2 text-xs text-slate-400">
                                No captions saved yet. Type one or add labels below.
                              </p>
                            ) : (
                              allSystemCaptions.map((cat) => {
                                const isSelected =
                                  slide.category.trim().toLowerCase() === cat.toLowerCase();
                                return (
                                  <button
                                    key={cat}
                                    type="button"
                                    role="option"
                                    aria-selected={isSelected}
                                    onClick={() => {
                                      updateSingleSlide(slide.id, { category: cat });
                                      setOpenCaptionSlideId(null);
                                    }}
                                    className={`w-full px-3 py-2 text-left text-xs flex items-center justify-between gap-2 transition-colors ${
                                      isSelected
                                        ? 'bg-[#15315E] text-[#F5C518] font-semibold'
                                        : 'text-slate-200 hover:bg-[#102A54] hover:text-white'
                                    }`}
                                  >
                                    <span className="truncate">{cat}</span>
                                    {isSelected && <Check className="w-3.5 h-3.5 shrink-0" />}
                                  </button>
                                );
                              })
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Action Controls Row (Mobile-accessible reorder + replace + enable/disable + delete) */}
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-[#142A4F]">
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={index === 0}
                        onClick={() => reorderSlides(index, index - 1)}
                        className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-[#071428] border border-[#1B335C] text-slate-300 hover:text-white disabled:opacity-35 inline-flex items-center justify-center"
                        title="Move earlier"
                        aria-label={`Move slide ${index + 1} up`}
                      >
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        disabled={index === slides.length - 1}
                        onClick={() => reorderSlides(index, index + 1)}
                        className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-[#071428] border border-[#1B335C] text-slate-300 hover:text-white disabled:opacity-35 inline-flex items-center justify-center"
                        title="Move later"
                        aria-label={`Move slide ${index + 1} down`}
                      >
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() => updateSingleSlide(slide.id, { enabled: !slide.enabled })}
                        className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-bold inline-flex items-center gap-1 ${
                          slide.enabled
                            ? 'bg-emerald-950/50 border-emerald-600/60 text-emerald-300'
                            : 'bg-[#071428] border-[#1E3A6B] text-slate-400'
                        }`}
                      >
                        {slide.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                        {slide.enabled ? 'Enabled' : 'Hidden'}
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'replace_slide', slideId: slide.id })}
                        className="min-h-[36px] px-2.5 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                      >
                        <Upload className="w-3 h-3" />
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => setPickerTarget({ kind: 'replace_slide_mobile', slideId: slide.id })}
                        className={`min-h-[36px] px-2.5 rounded-lg border text-[11px] font-semibold inline-flex items-center gap-1 ${
                          slide.mobileImageUrl
                            ? 'bg-[#102A54] border-[#1D6FF2] text-[#93C5FD]'
                            : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                        }`}
                        title="Optional lightweight photo specifically for smartphones"
                      >
                        <Smartphone className="w-3 h-3" />
                        {slide.mobileImageUrl ? 'Mobile Set' : 'Mobile'}
                      </button>
                      <button
                        type="button"
                        onClick={() => removeSlide(slide.id)}
                        className="min-h-[36px] min-w-[36px] px-2 rounded-lg bg-red-950/60 border border-red-700/50 text-red-300 hover:text-white inline-flex items-center justify-center"
                        title="Remove photograph from slideshow"
                        aria-label={`Delete slide ${index + 1}`}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

          {/* Manage Slideshow Captions / Labels List */}
          <div className="rounded-xl bg-[#071428]/70 border border-[#172D52] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold text-[#F5C518]">
                  Slideshow Caption Labels List ({slideCategories.length})
                </h4>
                <p className="text-[11px] text-slate-400">
                  Edit, rename, add, or remove labels here. Renaming a label updates any slide using it.
                </p>
              </div>
              <button
                type="button"
                onClick={resetCaptionPresets}
                className="min-h-[30px] px-2.5 rounded-lg bg-[#0E2242] hover:bg-[#15315E] border border-[#1B335C] text-[11px] font-semibold text-slate-200 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                Reset Defaults
              </button>
            </div>

            <div className="flex items-center gap-2">
              <input
                type="text"
                maxLength={80}
                value={newCaptionDraft}
                onChange={(e) => setNewCaptionDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addCaptionPreset();
                  }
                }}
                placeholder="Add new caption label (e.g. Derby Day Atmosphere)"
                className="flex-1 min-w-0 min-h-[36px] px-3 rounded-lg bg-[#091833] border border-[#1E3A6B] text-xs text-white"
              />
              <button
                type="button"
                onClick={addCaptionPreset}
                className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1 shrink-0"
              >
                <Plus className="w-3.5 h-3.5" />
                Add
              </button>
            </div>

            {slideCategories.length === 0 ? (
              <p className="text-[11px] text-slate-400">
                No preset labels yet. Add one above or type custom captions directly on each slide.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {slideCategories.map((cat, idx) => (
                  <li
                    key={`${cat}-${idx}`}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-[#0E2242] border border-[#1B335C]"
                  >
                    {editingCaptionIdx === idx ? (
                      <>
                        <input
                          type="text"
                          maxLength={80}
                          value={editingCaptionVal}
                          onChange={(e) => setEditingCaptionVal(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              saveEditedCaptionPreset(idx);
                            } else if (e.key === 'Escape') {
                              setEditingCaptionIdx(null);
                              setEditingCaptionVal('');
                            }
                          }}
                          aria-label="Edit caption label"
                          className="flex-1 min-w-0 min-h-[30px] px-2 rounded bg-[#071428] border border-[#F5C518] text-xs text-white"
                        />
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => saveEditedCaptionPreset(idx)}
                            aria-label="Save caption label"
                            className="p-1.5 rounded bg-emerald-700 hover:bg-emerald-600 text-white"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCaptionIdx(null);
                              setEditingCaptionVal('');
                            }}
                            aria-label="Cancel edit caption label"
                            className="p-1.5 rounded bg-[#15315E] hover:bg-[#1D407A] text-slate-200"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    ) : (
                      <>
                        <span className="text-xs text-slate-100 truncate">{cat}</span>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setEditingCaptionIdx(idx);
                              setEditingCaptionVal(cat);
                            }}
                            aria-label={`Edit caption ${cat}`}
                            className="p-1.5 rounded bg-[#15315E] hover:bg-[#1D407A] text-slate-200"
                          >
                            <Pencil className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => removeCaptionPreset(idx)}
                            aria-label={`Delete caption ${cat}`}
                            className="p-1.5 rounded bg-red-950/60 hover:bg-red-900 border border-red-800/60 text-red-200"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>
      </div>

      {/* Controls Grid: Slideshow Timing & Mode + Fallback & Readability */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Slideshow Timing & Background Mode */}
        <div className="lg:col-span-6 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-5">
          <h3 className="font-display text-lg font-bold text-[#F5C518]">
            Slideshow Timing, Transitions & Mode
          </h3>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Active Hero Display Mode</label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {[
                { key: 'slideshow', label: 'Photo Slideshow' },
                { key: 'image', label: 'Single Image' },
                { key: 'video', label: 'Video Loop' },
                { key: 'animated_scene', label: 'Animated Scene' },
              ].map((m) => (
                <button
                  key={m.key}
                  type="button"
                  onClick={() =>
                    setForm({ ...form, backgroundType: m.key as HeroConfig['backgroundType'] })
                  }
                  className={`min-h-[42px] px-2 rounded-xl text-xs font-bold border transition-colors ${
                    form.backgroundType === m.key
                      ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                      : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <label
              className={`min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between cursor-pointer text-xs font-semibold ${
                slideshow.autoRotate
                  ? 'bg-[#102A54] border-[#1D6FF2] text-white'
                  : 'bg-[#071428] border-[#1B335C] text-slate-300'
              }`}
            >
              <span>Enable Automatic Rotation</span>
              <input
                type="checkbox"
                checked={slideshow.autoRotate}
                onChange={(e) => updateSlideshow({ autoRotate: e.target.checked })}
              />
            </label>

            <label
              className={`min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between cursor-pointer text-xs font-semibold ${
                slideshow.showSlideIndicators
                  ? 'bg-[#102A54] border-[#1D6FF2] text-white'
                  : 'bg-[#071428] border-[#1B335C] text-slate-300'
              }`}
            >
              <span>Show Slide Progress Bars</span>
              <input
                type="checkbox"
                checked={slideshow.showSlideIndicators}
                onChange={(e) => updateSlideshow({ showSlideIndicators: e.target.checked })}
              />
            </label>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1.5">Transition Effect</label>
            <div className="grid grid-cols-3 gap-2">
              {[
                { key: 'crossfade', label: 'Crossfade' },
                { key: 'zoom_fade', label: 'Zoom Dissolve' },
                { key: 'slide_fade', label: 'Slide & Fade' },
              ].map((fx) => (
                <button
                  key={fx.key}
                  type="button"
                  onClick={() =>
                    updateSlideshow({ transitionEffect: fx.key as HeroTransitionEffect })
                  }
                  className={`min-h-[42px] px-2 rounded-xl text-xs font-bold border transition-colors ${
                    slideshow.transitionEffect === fx.key
                      ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                      : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                  }`}
                >
                  {fx.label}
                </button>
              ))}
            </div>
          </div>

          <div className="space-y-4 pt-2 border-t border-[#172D52]">
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium">Slide Display Duration</span>
                <span className="font-mono-tabular font-bold text-[#F5C518]">
                  {slideshow.intervalSeconds}s
                </span>
              </div>
              <input
                type="range"
                min={3}
                max={15}
                step={1}
                value={slideshow.intervalSeconds}
                onChange={(e) => updateSlideshow({ intervalSeconds: Number(e.target.value) })}
                className="w-full accent-[#1D6FF2]"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-200 font-medium">Transition Fade Duration</span>
                <span className="font-mono-tabular font-bold text-[#F5C518]">
                  {slideshow.transitionDurationMs} ms
                </span>
              </div>
              <input
                type="range"
                min={400}
                max={2000}
                step={100}
                value={slideshow.transitionDurationMs}
                onChange={(e) => updateSlideshow({ transitionDurationMs: Number(e.target.value) })}
                className="w-full accent-[#1D6FF2]"
              />
            </div>
          </div>

          {/* Static Fallback & Optional Video / Single Image Slots */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-[#172D52]">
            {[
              {
                key: 'staticFallbackUrl' as const,
                label: 'Static Fallback Image',
                type: 'image' as const,
                hint: 'Used on data-saver or if slideshow unavailable',
              },
              {
                key: 'activeVideoUrl' as const,
                label: 'Optional Loop Video',
                type: 'video' as const,
                hint: 'Used only when Video Loop mode is active',
              },
            ].map((slot) => {
              const val = form[slot.key];
              return (
                <div
                  key={slot.key}
                  className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-white">{slot.label}</p>
                      <p className="text-[11px] text-slate-400">{slot.hint}</p>
                    </div>
                    {val && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, [slot.key]: '' })}
                        className="p-1 rounded bg-red-950/60 text-red-300 hover:text-white"
                        title="Clear media"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="h-16 rounded-lg bg-[#071428] border border-[#162C50] flex items-center justify-center overflow-hidden">
                    {val ? (
                      slot.type === 'video' ? (
                        <div className="flex items-center gap-2 text-xs text-[#60A5FA] font-semibold px-2 truncate">
                          <Film className="w-5 h-5 shrink-0" />
                          <span className="truncate">Video Connected</span>
                        </div>
                      ) : (
                        <img src={val} alt={slot.label} className="w-full h-full object-cover" />
                      )
                    ) : (
                      <span className="text-[11px] text-slate-500 inline-flex items-center gap-1">
                        <ImageIcon className="w-4 h-4" /> Not set
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPickerTarget({ kind: 'slot', slot: slot.key })}
                    className="min-h-[36px] w-full rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {val ? 'Replace Media' : `Select ${slot.type === 'video' ? 'Video' : 'Image'}`}
                  </button>
                </div>
              );
            })}
          </div>

          <label className="flex items-center gap-2.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={form.useStaticOnMobile}
              onChange={(e) => setForm({ ...form, useStaticOnMobile: e.target.checked })}
            />
            <span>Force static single fallback image on small mobile screens (data-saver always uses static automatically)</span>
          </label>
        </div>

        {/* Animation Effects & Readability Controls */}
        <div className="lg:col-span-6 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-5">
          <h3 className="font-display text-lg font-bold text-[#F5C518]">
            Cinematic Effects & Readability Scrim
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {[
              { key: 'cinematicZoom', label: 'Subtle Cinematic Zoom (Ken Burns)' },
              { key: 'stadiumLights', label: 'Stadium Floodlight Sweep' },
              { key: 'floatingParticles', label: 'Floating Stadium Particles' },
              { key: 'movingBall', label: 'Moving Football Crest Accent' },
              { key: 'actionOverlay', label: 'Pitch Tactical Arc Overlay' },
            ].map((fx) => {
              const active = form.effects[fx.key as keyof HeroConfig['effects']];
              return (
                <label
                  key={fx.key}
                  className={`min-h-[44px] px-3.5 rounded-xl border flex items-center justify-between cursor-pointer text-xs font-semibold ${
                    active
                      ? 'bg-[#102A54] border-[#1D6FF2] text-white'
                      : 'bg-[#071428] border-[#1B335C] text-slate-300'
                  }`}
                >
                  <span>{fx.label}</span>
                  <input
                    type="checkbox"
                    checked={active}
                    onChange={() => toggleEffect(fx.key as keyof HeroConfig['effects'])}
                  />
                </label>
              );
            })}
          </div>

          <div className="space-y-4 pt-2 border-t border-[#172D52]">
            {[
              {
                key: 'darkOverlayOpacity',
                label: 'Dark Scrim Overlay (Text Readability Over Photos)',
                min: 25,
                max: 92,
                unit: '%',
              },
              {
                key: 'brightness',
                label: 'Photo Brightness',
                min: 45,
                max: 125,
                unit: '%',
              },
              {
                key: 'animationIntensity',
                label: 'Ambient Effect Intensity',
                min: 0,
                max: 100,
                unit: '%',
              },
              {
                key: 'animationSpeed',
                label: 'Cinematic Motion Speed',
                min: 10,
                max: 100,
                unit: '%',
              },
            ].map((slider) => {
              const val = form[slider.key as keyof HeroConfig] as number;
              return (
                <div key={slider.key} className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-200 font-medium">{slider.label}</span>
                    <span className="font-mono-tabular font-bold text-[#F5C518]">
                      {val}
                      {slider.unit}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={slider.min}
                    max={slider.max}
                    value={val}
                    onChange={(e) => setForm({ ...form, [slider.key]: Number(e.target.value) })}
                    className="w-full accent-[#1D6FF2]"
                  />
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <MediaPickerModal
        open={Boolean(pickerTarget)}
        title={
          pickerTarget?.kind === 'slot' && pickerTarget.slot === 'activeVideoUrl'
            ? 'Select or Upload Hero Video (MP4 / WebM)'
            : pickerTarget?.kind === 'replace_slide_mobile'
              ? 'Select Lightweight Mobile Slide Photograph'
              : 'Select or Upload Hero Slideshow Photograph'
        }
        defaultCategory={
          pickerTarget?.kind === 'slot' && pickerTarget.slot === 'activeVideoUrl'
            ? 'hero_videos'
            : 'stadium_backgrounds'
        }
        allowedMediaTypes={
          pickerTarget?.kind === 'slot' && pickerTarget.slot === 'activeVideoUrl' ? ['video'] : ['image']
        }
        cropAspectRatio={16 / 9}
        onClose={() => setPickerTarget(null)}
        onSelect={(asset) => {
          if (!pickerTarget) return;
          if (pickerTarget.kind === 'slot') {
            setForm((prev) => ({ ...prev, [pickerTarget.slot]: asset.url }));
          } else if (pickerTarget.kind === 'add_slide') {
            const newSlide: HeroSlideItem = {
              id: `slide-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
              imageUrl: asset.url,
              title: asset.title || 'ITEX League Highlight',
              category: slideCategories[0] || 'Matchday Highlights',
              enabled: true,
            };
            setForm((prev) => {
              const current = prev.slideshow?.slides ?? [];
              return {
                ...prev,
                backgroundType: 'slideshow',
                slideshow: {
                  ...(prev.slideshow ?? DEFAULT_HERO_CONFIG.slideshow),
                  slides: ensureUniqueSlides([...current, newSlide]),
                },
              };
            });
          } else if (pickerTarget.kind === 'replace_slide') {
            updateSingleSlide(pickerTarget.slideId, {
              imageUrl: asset.url,
              title: asset.title || undefined,
            });
          } else if (pickerTarget.kind === 'replace_slide_mobile') {
            updateSingleSlide(pickerTarget.slideId, {
              mobileImageUrl: asset.url,
            });
          }
        }}
      />
    </div>
  );
}

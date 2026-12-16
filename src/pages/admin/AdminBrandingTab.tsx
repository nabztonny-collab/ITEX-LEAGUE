import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  History,
  Image as ImageIcon,
  Palette,
  RotateCcw,
  Save,
  Trash2,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { DEFAULT_BRANDING_CONFIG } from '../../services/siteDefaults.ts';
import { ItexLogo } from '../../components/TeamBadge.tsx';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type {
  BodyFontOption,
  BrandingConfig,
  DisplayFontOption,
  SiteConfigAdminEntry,
  UiRadiusPreset,
} from '../../types/league.ts';

interface AdminBrandingTabProps {
  entry: SiteConfigAdminEntry<BrandingConfig> | null;
  onRefresh: () => void;
}

type LogoSlotKey =
  | 'logoUrl'
  | 'logoLightUrl'
  | 'logoDarkUrl'
  | 'appIconUrl'
  | 'faviconUrl'
  | 'homepageBannerUrl';

export function AdminBrandingTab({ entry, onRefresh }: AdminBrandingTabProps) {
  const [form, setForm] = useState<BrandingConfig>(entry?.draft ?? DEFAULT_BRANDING_CONFIG);
  const [pickerSlot, setPickerSlot] = useState<LogoSlotKey | null>(null);
  const [showPreview, setShowPreview] = useState(false);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    if (entry?.draft) {
      setForm(entry.draft);
    }
  }, [entry]);

  const runAction = async (mode: 'draft' | 'publish' | 'cancel' | 'restore') => {
    setBusy(true);
    setFeedback(null);
    try {
      const endpoint = `/api/admin/site-config/branding/${mode}`;
      const res = await authFetch(endpoint, {
        method: mode === 'draft' ? 'PUT' : 'POST',
        body: mode === 'draft' || mode === 'publish' ? JSON.stringify(form) : undefined,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Branding action failed.');

      if (body.entry?.draft) setForm(body.entry.draft);
      setFeedback({
        type: 'ok',
        text:
          mode === 'draft'
            ? 'Branding draft saved. Preview your changes and click Publish Changes to update the public website.'
            : mode === 'publish'
              ? 'Branding updated and published live across all public pages and browser metadata.'
              : mode === 'cancel'
                ? 'Reverted unpublished branding draft back to the live published version.'
                : 'Restored the previous published branding version live.',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const logoSlots: Array<{
    key: LogoSlotKey;
    label: string;
    hint: string;
    aspect: number;
  }> = [
    { key: 'logoUrl', label: 'Main League Logo', hint: 'Shown across headers, hero & public pages', aspect: 1 },
    { key: 'logoLightUrl', label: 'Light Logo Variation', hint: 'Optimized for dark backgrounds', aspect: 1 },
    { key: 'logoDarkUrl', label: 'Dark Logo Variation', hint: 'Optimized for light surfaces or print', aspect: 1 },
    { key: 'appIconUrl', label: 'Application Icon', hint: 'Square 1:1 PNG for mobile home screens', aspect: 1 },
    { key: 'faviconUrl', label: 'Browser Favicon', hint: 'PNG or ICO shown in browser tabs', aspect: 1 },
    { key: 'homepageBannerUrl', label: 'Homepage Banner Image', hint: 'Wide 16:9 promotional banner artwork', aspect: 16 / 9 },
  ];

  return (
    <div className="space-y-6">
      {/* Workflow Action Header */}
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <Palette className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Complete Branding & Appearance
            </h2>
            {entry?.hasUnpublishedChanges && (
              <span className="px-2.5 py-0.5 rounded-md bg-[#F5C518]/20 border border-[#F5C518]/50 text-[#F5C518] text-[11px] font-bold">
                Unpublished Draft
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300">
            Configure league logos, colors, favicon, banners, and footer identity. Public visitors only see published changes.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#071428] border border-[#1E3A6B] hover:border-[#60A5FA] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <Eye className="w-4 h-4 text-[#60A5FA]" />
            {showPreview ? 'Hide Preview' : 'Preview'}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction('draft')}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1.5 disabled:opacity-60"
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
              className="min-h-[40px] px-3 rounded-xl bg-[#071428] border border-[#F5C518]/40 text-xs font-semibold text-[#F5C518] hover:bg-[#10254A] inline-flex items-center gap-1.5 disabled:opacity-50"
            >
              <History className="w-3.5 h-3.5" />
              Restore Previous
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction('publish')}
            className="min-h-[40px] px-4 rounded-xl bg-[#16A34A] hover:bg-[#15803D] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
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

      {/* Live Preview Panel */}
      {showPreview && (
        <div
          style={{ backgroundColor: form.primaryBg }}
          className="rounded-2xl border-2 border-[#F5C518]/60 p-5 space-y-4"
        >
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5C518]">
            Live Branding Preview (Draft State)
          </p>
          <div
            style={{
              backgroundColor: form.secondaryBg,
              fontFamily: `'${form.bodyFont || 'Plus Jakarta Sans'}', system-ui, sans-serif`,
              fontSize: `${form.fontScalePct || 100}%`,
              borderRadius:
                form.uiRadiusPreset === 'sharp'
                  ? '6px'
                  : form.uiRadiusPreset === 'rounded'
                    ? '22px'
                    : '12px',
            }}
            className="p-4 border border-white/10 flex flex-wrap items-center justify-between gap-4"
          >
            <div className="flex items-center gap-3">
              <ItexLogo size={48} branding={form} />
              <div>
                <h3
                  style={{
                    color: form.highlightColor,
                    fontFamily: `'${form.displayFont || 'Barlow Condensed'}', system-ui, sans-serif`,
                  }}
                  className="text-2xl font-extrabold leading-none"
                >
                  {form.leagueName}
                </h3>
                <p style={{ color: form.textPrimaryColor || '#FFFFFF' }} className="text-xs font-semibold mt-1">
                  {form.tagline}
                </p>
                <p style={{ color: form.textSecondaryColor || '#CBD5E1' }} className="text-[11px] mt-0.5">
                  Font: {form.displayFont} / {form.bodyFont} · Size {form.fontScalePct}% · Shape: {form.uiRadiusPreset}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span
                style={{
                  backgroundColor: form.accentColor,
                  borderRadius:
                    form.uiRadiusPreset === 'sharp'
                      ? '4px'
                      : form.uiRadiusPreset === 'rounded'
                        ? '14px'
                        : '8px',
                }}
                className="px-4 py-2 text-xs font-bold text-white"
              >
                Primary Accent Button
              </span>
              <span
                style={{ backgroundColor: form.highlightColor, color: form.primaryBg }}
                className="px-3 py-2 rounded-lg text-xs font-extrabold"
              >
                Highlight Tag
              </span>
            </div>
          </div>

          {form.homepageBannerEnabled && (
            <div className="relative rounded-xl overflow-hidden border border-white/15 h-28 flex items-center px-5 bg-[#071428]">
              {form.homepageBannerUrl && (
                <img
                  src={form.homepageBannerUrl}
                  alt="Banner preview"
                  className="absolute inset-0 w-full h-full object-cover opacity-50"
                />
              )}
              <div className="relative z-10">
                <p style={{ color: form.highlightColor }} className="font-display text-xl font-bold">
                  {form.homepageBannerTitle || 'Official Homepage Banner'}
                </p>
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-300">
            <span className="font-bold text-white">{form.footerBrandText} — {form.footerTagline}</span>
            <span>{form.footerCopyright}</span>
          </div>
        </div>
      )}

      {/* Identity, Colors & Footer */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-lg font-bold text-[#F5C518]">League Identity & Palette</h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">League Name</label>
              <input
                value={form.leagueName}
                onChange={(e) => setForm({ ...form, leagueName: e.target.value })}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Tagline</label>
              <input
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
            {[
              { key: 'primaryBg', label: 'Primary Bg' },
              { key: 'secondaryBg', label: 'Secondary Bg' },
              { key: 'accentColor', label: 'Accent Blue' },
              { key: 'highlightColor', label: 'Highlight Gold' },
              { key: 'textPrimaryColor', label: 'Primary Text' },
              { key: 'textSecondaryColor', label: 'Secondary Text' },
            ].map((c) => {
              const val = (form[c.key as keyof BrandingConfig] as string) || '#FFFFFF';
              return (
                <div key={c.key}>
                  <label className="block text-xs text-slate-300 mb-1">{c.label}</label>
                  <div className="flex items-center gap-1.5 bg-[#071428] border border-[#1E3A6B] rounded-lg p-1.5">
                    <input
                      type="color"
                      value={val}
                      onChange={(e) => setForm({ ...form, [c.key]: e.target.value })}
                      className="w-8 h-8 rounded bg-transparent cursor-pointer"
                    />
                    <span className="font-mono-tabular text-[11px] text-slate-200 uppercase">
                      {val}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Font Style, Text Size Scale & Device-Adaptive Shapes */}
          <div className="pt-3 border-t border-[#172D52] space-y-3">
            <div>
              <h4 className="text-sm font-bold text-white">Typography, Text Size &amp; Responsive Shapes</h4>
              <p className="text-[11px] text-slate-400">
                Sizes, cards, and buttons automatically scale to fit mobile phones, tablets, and desktops while honoring your selected base scale.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Heading / Display Font</label>
                <select
                  value={form.displayFont || 'Barlow Condensed'}
                  onChange={(e) =>
                    setForm({ ...form, displayFont: e.target.value as DisplayFontOption })
                  }
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                >
                  <option value="Barlow Condensed">Barlow Condensed (Athletic)</option>
                  <option value="Oswald">Oswald (Bold Headline)</option>
                  <option value="Outfit">Outfit (Modern Geometric)</option>
                  <option value="Playfair Display">Playfair Display (Editorial Serif)</option>
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans (Clean Sans)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Body / Page Font</label>
                <select
                  value={form.bodyFont || 'Plus Jakarta Sans'}
                  onChange={(e) =>
                    setForm({ ...form, bodyFont: e.target.value as BodyFontOption })
                  }
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                >
                  <option value="Plus Jakarta Sans">Plus Jakarta Sans (Default)</option>
                  <option value="Manrope">Manrope (Crisp UI)</option>
                  <option value="DM Sans">DM Sans (Compact Modern)</option>
                  <option value="Public Sans">Public Sans (Neutral Clear)</option>
                  <option value="Lora">Lora (Classic Serif)</option>
                </select>
              </div>
            </div>

            <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-semibold text-slate-200">Page Text Size Scale</span>
                <span className="font-mono-tabular font-bold text-[#F5C518]">
                  {form.fontScalePct || 100}%
                </span>
              </div>
              <input
                type="range"
                min={85}
                max={125}
                step={5}
                value={form.fontScalePct || 100}
                onChange={(e) => setForm({ ...form, fontScalePct: Number(e.target.value) })}
                className="w-full accent-[#1D6FF2]"
              />
              <div className="flex flex-wrap gap-1.5">
                {[
                  { pct: 90, label: 'Compact (90%)' },
                  { pct: 100, label: 'Standard (100%)' },
                  { pct: 110, label: 'Large (110%)' },
                  { pct: 120, label: 'Extra Large (120%)' },
                ].map((opt) => (
                  <button
                    key={opt.pct}
                    type="button"
                    onClick={() => setForm({ ...form, fontScalePct: opt.pct })}
                    className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                      (form.fontScalePct || 100) === opt.pct
                        ? 'bg-[#1D6FF2] border-[#60A5FA] text-white'
                        : 'bg-[#071428] border-[#1E3A6B] text-slate-300'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1.5">
                Card &amp; Button Corner Shape (Adaptive Across Screens)
              </label>
              <div className="grid grid-cols-3 gap-2">
                {(
                  [
                    { key: 'sharp', label: 'Sharp' },
                    { key: 'balanced', label: 'Balanced' },
                    { key: 'rounded', label: 'Rounded' },
                  ] as Array<{ key: UiRadiusPreset; label: string }>
                ).map((shape) => (
                  <button
                    key={shape.key}
                    type="button"
                    onClick={() => setForm({ ...form, uiRadiusPreset: shape.key })}
                    className={`min-h-[38px] px-3 text-xs font-semibold border rounded-lg transition-colors ${
                      (form.uiRadiusPreset || 'balanced') === shape.key
                        ? 'bg-[#1D6FF2] border-[#60A5FA] text-white'
                        : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                    }`}
                  >
                    {shape.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-2 border-t border-[#172D52] space-y-3">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-white">Homepage Banner & Footer Branding</h4>
              <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.homepageBannerEnabled}
                  onChange={(e) => setForm({ ...form, homepageBannerEnabled: e.target.checked })}
                />
                <span>Show Homepage Banner</span>
              </label>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Homepage Banner Title</label>
              <input
                value={form.homepageBannerTitle}
                onChange={(e) => setForm({ ...form, homepageBannerTitle: e.target.value })}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Footer Brand Name</label>
                <input
                  value={form.footerBrandText}
                  onChange={(e) => setForm({ ...form, footerBrandText: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Footer Copyright Text</label>
                <input
                  value={form.footerCopyright}
                  onChange={(e) => setForm({ ...form, footerCopyright: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Footer Tagline</label>
              <input
                value={form.footerTagline}
                onChange={(e) => setForm({ ...form, footerTagline: e.target.value })}
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              />
            </div>
          </div>
        </div>

        {/* Logos, Icons & Visual Assets */}
        <div className="lg:col-span-6 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
          <h3 className="font-display text-lg font-bold text-[#F5C518]">
            Logos, App Icon, Favicon & Banners
          </h3>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
            {logoSlots.map((slot) => {
              const currentUrl = form[slot.key];
              return (
                <div
                  key={slot.key}
                  className="bg-[#091833] border border-[#1B335C] rounded-xl p-3.5 flex flex-col justify-between gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold text-white">{slot.label}</p>
                      <p className="text-[11px] text-slate-400">{slot.hint}</p>
                    </div>
                    {currentUrl && (
                      <button
                        type="button"
                        onClick={() => setForm({ ...form, [slot.key]: '' })}
                        title="Remove asset"
                        className="p-1.5 rounded-lg bg-red-950/60 text-red-300 hover:text-white"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>

                  <div className="h-20 rounded-lg bg-[#071428] border border-[#162C50] flex items-center justify-center overflow-hidden p-2">
                    {currentUrl ? (
                      slot.key === 'homepageBannerUrl' ? (
                        <img
                          src={currentUrl}
                          alt={slot.label}
                          className="max-h-full max-w-full object-contain"
                        />
                      ) : (
                        <span className="w-16 h-16 rounded-full overflow-hidden inline-flex items-center justify-center">
                          <img
                            src={currentUrl}
                            alt={slot.label}
                            className="w-full h-full object-cover scale-[1.04]"
                          />
                        </span>
                      )
                    ) : (
                      <div className="flex flex-col items-center gap-1 text-slate-500">
                        <ImageIcon className="w-5 h-5" />
                        <span className="text-[10px]">Default Fallback</span>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setPickerSlot(slot.key)}
                    className="min-h-[38px] w-full rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    {currentUrl ? 'Replace Asset' : 'Upload / Choose'}
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      <MediaPickerModal
        open={Boolean(pickerSlot)}
        title="Choose Branding Asset"
        defaultCategory={pickerSlot === 'homepageBannerUrl' ? 'promo_banners' : 'league_logos'}
        allowedMediaTypes={['image', 'icon']}
        cropAspectRatio={pickerSlot === 'homepageBannerUrl' ? 16 / 9 : 1}
        onClose={() => setPickerSlot(null)}
        onSelect={(asset) => {
          if (pickerSlot) {
            setForm((prev) => ({ ...prev, [pickerSlot]: asset.url }));
          }
        }}
      />
    </div>
  );
}

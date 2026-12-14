import { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Eye,
  FileText,
  History,
  RotateCcw,
  Save,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { DEFAULT_CONTENT_CONFIG } from '../../services/siteDefaults.ts';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type { ContentConfig, SiteConfigAdminEntry, TeamDetail } from '../../types/league.ts';

interface AdminContentTabProps {
  entry: SiteConfigAdminEntry<ContentConfig> | null;
  teams: TeamDetail[];
  onRefresh: () => void;
}

export function AdminContentTab({ entry, teams, onRefresh }: AdminContentTabProps) {
  const [form, setForm] = useState<ContentConfig>(entry?.draft ?? DEFAULT_CONTENT_CONFIG);
  const [pickerOpen, setPickerOpen] = useState(false);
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
      const res = await authFetch(`/api/admin/site-config/content/${mode}`, {
        method: mode === 'draft' ? 'PUT' : 'POST',
        body: mode === 'draft' || mode === 'publish' ? JSON.stringify(form) : undefined,
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Content update failed.');
      if (body.entry?.draft) setForm(body.entry.draft);
      setFeedback({
        type: 'ok',
        text:
          mode === 'draft'
            ? 'Content draft saved. Use Preview or Publish Changes when ready.'
            : mode === 'publish'
              ? 'Website text, sections, promo banner, and navigation labels published live.'
              : mode === 'cancel'
                ? 'Reverted draft content changes back to live version.'
                : 'Restored previous published content configuration.',
      });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Action failed.' });
    } finally {
      setBusy(false);
    }
  };

  const toggleFeaturedTeam = (teamId: number) => {
    setForm((prev) => {
      const exists = prev.featuredTeamIds.includes(teamId);
      const next = exists
        ? prev.featuredTeamIds.filter((id) => id !== teamId)
        : [...prev.featuredTeamIds, teamId].slice(0, 6);
      return { ...prev, featuredTeamIds: next };
    });
  };

  return (
    <div className="space-y-6">
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <FileText className="w-5 h-5 text-[#F5C518]" />
            <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
              Website Content Management (CMS)
            </h2>
            {entry?.hasUnpublishedChanges && (
              <span className="px-2.5 py-0.5 rounded-md bg-[#F5C518]/20 border border-[#F5C518]/50 text-[#F5C518] text-[11px] font-bold">
                Unpublished Draft
              </span>
            )}
          </div>
          <p className="text-xs text-slate-300">
            Manage homepage headlines, navigation labels, visibility toggles, section titles, promotional banners, featured teams, and contact details.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowPreview((v) => !v)}
            className="min-h-[40px] px-3.5 rounded-xl bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-white inline-flex items-center gap-1.5"
          >
            <Eye className="w-4 h-4 text-[#60A5FA]" />
            {showPreview ? 'Hide Summary' : 'Preview Content'}
          </button>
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
            className="min-h-[40px] px-3 rounded-xl bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-slate-300 inline-flex items-center gap-1.5 disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Cancel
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

      {showPreview && (
        <div className="bg-[#091833] border-2 border-[#F5C518]/60 rounded-2xl p-5 space-y-3">
          <p className="text-[11px] font-bold uppercase tracking-wider text-[#F5C518]">
            Draft Content Summary Preview
          </p>
          <div className="space-y-1">
            <p className="text-xs uppercase tracking-widest text-slate-400">{form.heroEyebrow}</p>
            <h3 className="font-display text-3xl font-extrabold text-white">{form.heroHeading}</h3>
            <p className="text-sm text-[#F5C518]">{form.heroSubheading}</p>
            <p className="text-xs text-slate-300 max-w-2xl">{form.heroDescription}</p>
          </div>
          {form.promoBannerEnabled && (
            <div className="rounded-xl bg-[#102A54] border border-[#1D6FF2] px-4 py-3 flex items-center justify-between gap-3">
              <span className="text-xs font-bold text-white">{form.promoBannerText}</span>
              <span className="px-3 py-1 rounded-lg bg-[#1D6FF2] text-white text-xs font-semibold">
                {form.promoBannerCtaLabel}
              </span>
            </div>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Hero Copy, Tournament Info & Promo Banner */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3.5">
            <h3 className="font-display text-lg font-bold text-[#F5C518]">Hero & Tournament Copy</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs text-slate-300 mb-1">Hero Eyebrow</label>
                <input
                  value={form.heroEyebrow}
                  onChange={(e) => setForm({ ...form, heroEyebrow: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Hero Heading</label>
                <input
                  value={form.heroHeading}
                  onChange={(e) => setForm({ ...form, heroHeading: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-300 mb-1">Hero Subheading</label>
                <input
                  value={form.heroSubheading}
                  onChange={(e) => setForm({ ...form, heroSubheading: e.target.value })}
                  className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Primary CTA</label>
                  <input
                    value={form.primaryCtaLabel}
                    onChange={(e) => setForm({ ...form, primaryCtaLabel: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-300 mb-1">Secondary CTA</label>
                  <input
                    value={form.secondaryCtaLabel}
                    onChange={(e) => setForm({ ...form, secondaryCtaLabel: e.target.value })}
                    className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Hero Description</label>
              <textarea
                rows={2}
                value={form.heroDescription}
                onChange={(e) => setForm({ ...form, heroDescription: e.target.value })}
                className="w-full p-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>

            <div>
              <label className="block text-xs text-slate-300 mb-1">Footer Tournament Description</label>
              <textarea
                rows={2}
                value={form.tournamentDescription}
                onChange={(e) => setForm({ ...form, tournamentDescription: e.target.value })}
                className="w-full p-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>
          </div>

          {/* Contact & Promo Banner */}
          <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-3.5">
            <h3 className="font-display text-lg font-bold text-[#F5C518]">
              Contact Details & Promo Banner
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <input
                value={form.contactEmail}
                onChange={(e) => setForm({ ...form, contactEmail: e.target.value })}
                placeholder="Email"
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
              <input
                value={form.contactPhone}
                onChange={(e) => setForm({ ...form, contactPhone: e.target.value })}
                placeholder="Phone"
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
              <input
                value={form.contactAddress}
                onChange={(e) => setForm({ ...form, contactAddress: e.target.value })}
                placeholder="Stadium / Address"
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
            </div>

            <div className="pt-2 border-t border-[#172D52] space-y-3">
              <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.promoBannerEnabled}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      promoBannerEnabled: e.target.checked,
                      sections: { ...form.sections, showPromoBanner: e.target.checked },
                    })
                  }
                />
                <span>Enable Promotional Homepage Banner</span>
              </label>
              <input
                value={form.promoBannerText}
                onChange={(e) => setForm({ ...form, promoBannerText: e.target.value })}
                placeholder="Promotional announcement text..."
                className="w-full min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                <input
                  value={form.promoBannerCtaLabel}
                  onChange={(e) => setForm({ ...form, promoBannerCtaLabel: e.target.value })}
                  placeholder="Button label"
                  className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
                <input
                  value={form.promoBannerCtaPath}
                  onChange={(e) => setForm({ ...form, promoBannerCtaPath: e.target.value })}
                  placeholder="/fixtures"
                  className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setPickerOpen(true)}
                  className="col-span-2 sm:col-span-1 min-h-[40px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  {form.promoBannerImageUrl ? 'Change Img' : 'Banner Img'}
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Section Visibility, Titles, Nav Labels & Featured Teams */}
        <div className="lg:col-span-6 space-y-5">
          <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-[#F5C518]">
              Homepage Sections & Custom Titles
            </h3>
            <div className="space-y-2.5">
              {[
                { toggleKey: 'showSummaryStats', titleKey: null, label: 'Season Summary KPI Strip' },
                { toggleKey: 'showLatestResults', titleKey: 'latestResults', label: 'Latest Match Results' },
                { toggleKey: 'showUpcomingFixtures', titleKey: 'upcomingFixtures', label: 'Upcoming Fixtures' },
                { toggleKey: 'showTopStandings', titleKey: 'topStandings', label: 'Top 5 Standings' },
                { toggleKey: 'showTopScorers', titleKey: 'topScorers', label: 'Top Scorers' },
                { toggleKey: 'showFeaturedTeams', titleKey: 'featuredTeams', label: 'Featured Clubs Grid' },
                { toggleKey: 'showRecentNews', titleKey: 'recentNews', label: 'Recent News' },
              ].map((sec) => {
                const visible = form.sections[sec.toggleKey as keyof ContentConfig['sections']];
                return (
                  <div
                    key={sec.toggleKey}
                    className="bg-[#091833] border border-[#1B335C] rounded-xl p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                  >
                    <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={visible}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            sections: { ...form.sections, [sec.toggleKey]: e.target.checked },
                          })
                        }
                      />
                      <span>{sec.label}</span>
                    </label>
                    {sec.titleKey && (
                      <input
                        value={form.sectionTitles[sec.titleKey as keyof ContentConfig['sectionTitles']]}
                        onChange={(e) =>
                          setForm({
                            ...form,
                            sectionTitles: {
                              ...form.sectionTitles,
                              [sec.titleKey!]: e.target.value,
                            },
                          })
                        }
                        className="sm:w-56 min-h-[34px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      />
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
            <h3 className="font-display text-lg font-bold text-[#F5C518]">
              Navigation Labels & Featured Clubs
            </h3>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(Object.keys(form.navLabels) as Array<keyof ContentConfig['navLabels']>).map((navKey) => (
                <div key={navKey}>
                  <label className="block text-[10px] uppercase text-slate-400 mb-0.5">
                    {navKey}
                  </label>
                  <input
                    value={form.navLabels[navKey]}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        navLabels: { ...form.navLabels, [navKey]: e.target.value },
                      })
                    }
                    className="w-full min-h-[36px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                  />
                </div>
              ))}
            </div>

            <div className="pt-2 border-t border-[#172D52] space-y-2">
              <p className="text-xs text-slate-300">
                Featured Clubs on Homepage (leave unchecked to auto-select active clubs, or pick up to 6):
              </p>
              <div className="flex flex-wrap gap-2">
                {teams
                  .filter((t) => !t.isArchived)
                  .map((t) => {
                    const selected = form.featuredTeamIds.includes(t.id);
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleFeaturedTeam(t.id)}
                        className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                          selected
                            ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                            : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                        }`}
                      >
                        {t.name}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        </div>
      </div>

      <MediaPickerModal
        open={pickerOpen}
        title="Select Promo Banner Image"
        defaultCategory="promo_banners"
        allowedMediaTypes={['image']}
        cropAspectRatio={16 / 9}
        onClose={() => setPickerOpen(false)}
        onSelect={(asset) => setForm((prev) => ({ ...prev, promoBannerImageUrl: asset.url }))}
      />
    </div>
  );
}

import { useState, type FormEvent } from 'react';
import { Archive, Image as ImageIcon, Send, Trash2, Upload } from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { MediaPickerModal } from '../../components/MediaPickerModal.tsx';
import type { NewsItem, Season } from '../../types/league.ts';
import { categoryLabel, formatTimestamp } from '../../utils/format.ts';

interface AdminNewsTabProps {
  news: NewsItem[];
  seasons: Season[];
  activeSeasonId: number | null;
  onRefresh: () => void;
}

export function AdminNewsTab({ news, seasons, activeSeasonId, onRefresh }: AdminNewsTabProps) {
  const [editingId, setEditingId] = useState<number | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('tournament_news');
  const [summary, setSummary] = useState('');
  const [content, setContent] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [seasonId, setSeasonId] = useState(activeSeasonId ? String(activeSeasonId) : '');
  const [status, setStatus] = useState<'published' | 'draft' | 'scheduled'>('published');
  const [scheduledFor, setScheduledFor] = useState('');
  const [isImportant, setIsImportant] = useState(false);
  const [mediaPickerOpen, setMediaPickerOpen] = useState(false);

  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const resetForm = () => {
    setEditingId(null);
    setTitle('');
    setCategory('tournament_news');
    setSummary('');
    setContent('');
    setImageUrl('');
    setStatus('published');
    setScheduledFor('');
    setIsImportant(false);
  };

  const startEdit = (n: NewsItem) => {
    setEditingId(n.id);
    setTitle(n.title);
    setCategory(n.category);
    setSummary(n.summary);
    setContent(n.content);
    setImageUrl(n.imageUrl);
    setSeasonId(n.seasonId ? String(n.seasonId) : '');
    setStatus(n.status === 'archived' ? 'draft' : (n.status as 'published' | 'draft' | 'scheduled'));
    setIsImportant(n.isImportant);
    setFeedback(null);
  };

  const handleImageUpload = (file: File | undefined) => {
    if (!file) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      setFeedback({ type: 'err', text: 'Use PNG, JPEG, or WEBP images.' });
      return;
    }
    if (file.size > 600_000) {
      setFeedback({ type: 'err', text: 'Image must be smaller than 600KB.' });
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') setImageUrl(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setFeedback(null);
    try {
      const payload = {
        title,
        category,
        summary,
        content,
        imageUrl,
        seasonId: seasonId ? Number(seasonId) : null,
        status,
        scheduledFor: status === 'scheduled' ? scheduledFor : null,
        isImportant,
      };
      const res = editingId
        ? await authFetch(`/api/admin/news/${editingId}`, {
            method: 'PATCH',
            body: JSON.stringify(payload),
          })
        : await authFetch('/api/admin/news', {
            method: 'POST',
            body: JSON.stringify(payload),
          });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to save announcement.');
      setFeedback({
        type: 'ok',
        text:
          status === 'published'
            ? 'Announcement published and synchronized with the public News page.'
            : `Announcement saved (${status}).`,
      });
      resetForm();
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Save failed.' });
    } finally {
      setBusy(false);
    }
  };

  const changeArticleStatus = async (id: number, nextStatus: string) => {
    setBusy(true);
    try {
      const res = await authFetch(`/api/admin/news/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ status: nextStatus }),
      });
      if (!res.ok) throw new Error('Failed to update article status.');
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Update failed.' });
    } finally {
      setBusy(false);
    }
  };

  const deleteArticle = async (item: NewsItem) => {
    setBusy(true);
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/news/${item.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to delete announcement.');
      setConfirmDeleteId(null);
      if (editingId === item.id) resetForm();
      setFeedback({ type: 'ok', text: `Deleted announcement "${item.title}".` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete failed.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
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

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <form
          onSubmit={handleSubmit}
          className="lg:col-span-5 bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4 h-fit"
        >
          <div className="flex items-center justify-between">
            <h2 className="font-display text-xl font-bold text-[#F5C518]">
              {editingId ? 'Edit Announcement' : 'Publish Announcement'}
            </h2>
            {editingId && (
              <button type="button" onClick={resetForm} className="text-xs text-slate-300 underline">
                Cancel
              </button>
            )}
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Title *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Headline..."
              className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="tournament_news">Tournament News</option>
                <option value="fixture_announcements">Fixture Announcements</option>
                <option value="registration_updates">Registration Updates</option>
                <option value="match_reports">Match Reports</option>
                <option value="disciplinary_announcements">Disciplinary</option>
                <option value="awards">Awards</option>
                <option value="transfers">Transfers</option>
                <option value="general_announcements">General</option>
              </select>
            </div>
            <div>
              <label className="block text-xs text-slate-300 mb-1">Season (Optional)</label>
              <select
                value={seasonId}
                onChange={(e) => setSeasonId(e.target.value)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="">League-Wide</option>
                {seasons.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Summary</label>
            <input
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Short 1-sentence excerpt..."
              className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Content *</label>
            <textarea
              required
              rows={5}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="Write full official announcement..."
              className="w-full p-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
            />
          </div>

          <div>
            <label className="block text-xs text-slate-300 mb-1">Article Image</label>
            <div className="flex flex-wrap items-center gap-2">
              <input
                value={imageUrl.startsWith('data:') ? 'Uploaded Image' : imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://... or select from library"
                className="flex-1 min-w-[140px] min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              />
              <button
                type="button"
                onClick={() => setMediaPickerOpen(true)}
                className="min-h-[40px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D6FF2] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                Library
              </button>
              <label className="min-h-[40px] px-3 rounded-lg bg-[#15315E] text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer">
                <Upload className="w-3.5 h-3.5" />
                Upload
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => handleImageUpload(e.target.files?.[0])}
                  className="hidden"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block text-xs text-slate-300 mb-1">Publish Mode</label>
              <select
                value={status}
                onChange={(e) => setStatus(e.target.value as typeof status)}
                className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-sm text-white"
              >
                <option value="published">Publish Immediately</option>
                <option value="draft">Save as Draft</option>
                <option value="scheduled">Schedule Publication</option>
              </select>
            </div>
            {status === 'scheduled' && (
              <div>
                <label className="block text-xs text-slate-300 mb-1">Publish Date &amp; Time *</label>
                <input
                  type="datetime-local"
                  required
                  value={scheduledFor}
                  onChange={(e) => setScheduledFor(e.target.value)}
                  className="w-full min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
              </div>
            )}
          </div>

          <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={isImportant}
              onChange={(e) => setIsImportant(e.target.checked)}
            />
            <span>Mark as Priority Tournament Alert (sends Web Push notification)</span>
          </label>

          <button
            type="submit"
            disabled={busy}
            className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-sm font-semibold flex items-center justify-center gap-2"
          >
            <Send className="w-4 h-4" />
            {editingId ? 'Save Changes' : status === 'published' ? 'Publish Announcement' : 'Save Announcement'}
          </button>
        </form>

        <div className="lg:col-span-7 space-y-3">
          {news.map((item) => (
            <div
              key={item.id}
              className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="flex items-center gap-2 text-xs text-slate-400">
                    <span
                      className={`font-bold ${
                        item.status === 'published'
                          ? 'text-emerald-400'
                          : item.status === 'scheduled'
                            ? 'text-[#60A5FA]'
                            : 'text-[#F5C518]'
                      }`}
                    >
                      {item.status.toUpperCase()}
                    </span>
                    <span>·</span>
                    <span>{categoryLabel(item.category)}</span>
                    <span>·</span>
                    <span>{formatTimestamp(item.publishedAt || item.createdAt)}</span>
                  </div>
                  <h3 className="font-bold text-white truncate">{item.title}</h3>
                  <p className="text-xs text-slate-300 line-clamp-1">{item.summary || item.content}</p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => startEdit(item)}
                    className="min-h-[36px] px-3 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-white text-xs font-semibold"
                  >
                    Edit
                  </button>
                  {item.status !== 'published' && (
                    <button
                      type="button"
                      onClick={() => changeArticleStatus(item.id, 'published')}
                      className="min-h-[36px] px-3 rounded-lg bg-[#16A34A] text-white text-xs font-semibold"
                    >
                      Publish
                    </button>
                  )}
                  {item.status !== 'archived' && (
                    <button
                      type="button"
                      onClick={() => changeArticleStatus(item.id, 'archived')}
                      className="min-h-[36px] px-2.5 rounded-lg bg-[#091833] border border-[#1E3A6B] text-slate-300 hover:text-white text-xs"
                      title="Archive"
                    >
                      <Archive className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() =>
                      setConfirmDeleteId(confirmDeleteId === item.id ? null : item.id)
                    }
                    className="min-h-[36px] px-2.5 rounded-lg bg-red-950/70 border border-red-800 text-red-200 hover:bg-red-900 text-xs"
                    title="Delete announcement permanently"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {confirmDeleteId === item.id && (
                <div className="bg-red-950/60 border border-red-700 rounded-xl p-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-red-100">
                    Delete announcement <strong>{item.title}</strong>?
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => void deleteArticle(item)}
                      className="min-h-[32px] px-3 rounded-lg bg-red-600 hover:bg-red-500 text-white font-bold"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(null)}
                      className="min-h-[32px] px-3 rounded-lg bg-[#091833] text-slate-200"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <MediaPickerModal
        open={mediaPickerOpen}
        title="Select Article Image"
        defaultCategory="news_images"
        allowedMediaTypes={['image']}
        cropAspectRatio={16 / 9}
        onClose={() => setMediaPickerOpen(false)}
        onSelect={(asset) => setImageUrl(asset.url)}
      />
    </div>
  );
}

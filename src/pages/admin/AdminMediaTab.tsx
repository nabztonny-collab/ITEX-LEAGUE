import { useState } from 'react';
import {
  Check,
  Crop,
  Edit3,
  Eye,
  Film,
  HardDrive,
  Image as ImageIcon,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase.ts';
import { formatBytes, uploadMediaWithProgress } from '../../lib/mediaUpload.ts';
import { ImageCropModal } from '../../components/ImageCropModal.tsx';
import type { MediaAssetItem, MediaCategory, RoleName } from '../../types/league.ts';

interface AdminMediaTabProps {
  assets: MediaAssetItem[];
  totalBytes: number;
  quotaBytes: number;
  roleName: RoleName;
  onRefresh: () => void;
}

const CATEGORIES: Array<{ key: 'all' | MediaCategory; label: string }> = [
  { key: 'all', label: 'All Assets' },
  { key: 'league_logos', label: 'League Logos' },
  { key: 'team_badges', label: 'Team Badges' },
  { key: 'player_photos', label: 'Player Photos' },
  { key: 'team_photos', label: 'Team Photos' },
  { key: 'stadium_backgrounds', label: 'Stadium Backgrounds' },
  { key: 'hero_videos', label: 'Hero Videos' },
  { key: 'news_images', label: 'News Images' },
  { key: 'promo_banners', label: 'Promo Banners' },
  { key: 'award_images', label: 'Award Images' },
];

export function AdminMediaTab({
  assets,
  totalBytes,
  quotaBytes,
  roleName,
  onRefresh,
}: AdminMediaTabProps) {
  const canDelete = roleName === 'SUPER_ADMIN' || roleName === 'LEAGUE_ADMIN' || roleName === 'EDITOR';

  const [categoryFilter, setCategoryFilter] = useState<'all' | MediaCategory>('all');
  const [uploadCategory, setUploadCategory] = useState<MediaCategory>('stadium_backgrounds');
  const [search, setSearch] = useState('');
  const [cropBeforeUpload, setCropBeforeUpload] = useState(false);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);

  const [previewAsset, setPreviewAsset] = useState<MediaAssetItem | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editCategory, setEditCategory] = useState<MediaCategory>('news_images');
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const quotaPct = Math.min(100, Math.round((totalBytes / Math.max(1, quotaBytes)) * 100));

  const performUpload = async (blob: Blob, fileName: string, replaceId?: number) => {
    setUploadProgress(5);
    setFeedback(null);
    try {
      const saved = await uploadMediaWithProgress(blob, {
        fileName,
        title: fileName.replace(/\.[^.]+$/, ''),
        category: uploadCategory,
        replaceId,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setUploadProgress(null);
      setFeedback({
        type: 'ok',
        text: replaceId
          ? `Replaced media binary for "${saved.title}".`
          : `Uploaded "${saved.title}" (${formatBytes(saved.sizeBytes)}) to media library.`,
      });
      onRefresh();
    } catch (err: unknown) {
      setUploadProgress(null);
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Upload failed.' });
    }
  };

  const handleFileChosen = (file: File | undefined) => {
    if (!file) return;
    if (cropBeforeUpload && file.type.startsWith('image/') && file.type !== 'image/x-icon') {
      setPendingCropFile(file);
      return;
    }
    void performUpload(file, file.name);
  };

  const saveMetadata = async (id: number) => {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/media/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: editTitle, category: editCategory }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Failed to rename asset.');
      setEditingId(null);
      setFeedback({ type: 'ok', text: 'Updated media title and category.' });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Rename failed.' });
    }
  };

  const handleDelete = async (asset: MediaAssetItem) => {
    setFeedback(null);
    try {
      const res = await authFetch(`/api/admin/media/${asset.id}`, { method: 'DELETE' });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Cannot delete asset.');
      setFeedback({ type: 'ok', text: `Deleted unused media "${asset.title}".` });
      onRefresh();
    } catch (err: unknown) {
      setFeedback({ type: 'err', text: err instanceof Error ? err.message : 'Delete blocked.' });
    }
  };

  const filtered = assets.filter((a) => {
    if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!a.title.toLowerCase().includes(q) && !a.fileName.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* Storage Quota & Upload Panel */}
      <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-5 space-y-4">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <ImageIcon className="w-5 h-5 text-[#F5C518]" />
              <h2 className="font-display text-xl sm:text-2xl font-bold text-white">
                Central Media Library
              </h2>
            </div>
            <p className="text-xs text-slate-300">
              Persistent storage for league logos, badges, player portraits, stadium imagery, and MP4/WebM hero videos. Active assets are protected from accidental deletion.
            </p>
          </div>

          <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3 min-w-[230px] space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="inline-flex items-center gap-1.5 text-slate-300">
                <HardDrive className="w-3.5 h-3.5 text-[#60A5FA]" />
                Storage Used
              </span>
              <span className="font-mono-tabular font-bold text-[#F5C518]">
                {formatBytes(totalBytes)} / {formatBytes(quotaBytes)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-[#071428] overflow-hidden">
              <div
                className={`h-full ${quotaPct > 85 ? 'bg-red-500' : 'bg-[#1D6FF2]'}`}
                style={{ width: `${quotaPct}%` }}
              />
            </div>
          </div>
        </div>

        {/* Upload Bar */}
        <div className="bg-[#091833] border border-[#1B335C] rounded-xl p-3.5 flex flex-wrap items-center gap-3">
          <select
            value={uploadCategory}
            onChange={(e) => setUploadCategory(e.target.value as MediaCategory)}
            className="min-h-[42px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-white"
            aria-label="Target Upload Category"
          >
            {CATEGORIES.filter((c) => c.key !== 'all').map((c) => (
              <option key={c.key} value={c.key}>
                Upload to: {c.label}
              </option>
            ))}
          </select>

          <label className="flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={cropBeforeUpload}
              onChange={(e) => setCropBeforeUpload(e.target.checked)}
            />
            <Crop className="w-3.5 h-3.5 text-[#F5C518]" />
            <span>Crop image before upload</span>
          </label>

          <label className="ml-auto min-h-[42px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer">
            <Upload className="w-4 h-4" />
            Upload Image, Icon, or Video
            <input
              type="file"
              accept="image/png,image/jpeg,image/webp,image/x-icon,.ico,video/mp4,video/webm"
              onChange={(e) => {
                handleFileChosen(e.target.files?.[0]);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
          </label>
        </div>

        {uploadProgress !== null && (
          <div className="space-y-1">
            <div className="flex justify-between text-xs text-slate-300">
              <span>Uploading asset...</span>
              <span className="font-mono-tabular font-bold text-[#F5C518]">{uploadProgress}%</span>
            </div>
            <div className="h-2 rounded-full bg-[#071428] overflow-hidden">
              <div
                className="h-full bg-[#16A34A] transition-all"
                style={{ width: `${uploadProgress}%` }}
              />
            </div>
          </div>
        )}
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

      {/* Search & Category Filter Pills */}
      <div className="space-y-3">
        <div className="relative max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter assets by title or filename..."
            className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-[#0E2242] border border-[#1B335C] text-xs sm:text-sm text-white"
          />
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              type="button"
              onClick={() => setCategoryFilter(c.key)}
              className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors ${
                categoryFilter === c.key
                  ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                  : 'bg-[#0E2242] border-[#1B335C] text-slate-300 hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {/* Assets Grid */}
      {filtered.length === 0 ? (
        <div className="bg-[#0E2242] border border-[#1B335C] rounded-2xl p-10 text-center text-sm text-slate-300">
          No media files match your current filter.
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
          {filtered.map((asset) => {
            const isEditing = editingId === asset.id;
            return (
              <div
                key={asset.id}
                className="bg-[#0E2242] border border-[#1B335C] rounded-2xl overflow-hidden flex flex-col justify-between"
              >
                <div className="relative h-40 bg-[#071428] flex items-center justify-center overflow-hidden">
                  {asset.mediaType === 'video' ? (
                    <video
                      src={asset.url}
                      muted
                      loop
                      playsInline
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <img
                      src={asset.url}
                      alt={asset.title}
                      className="max-h-full max-w-full object-contain p-2"
                    />
                  )}
                  <button
                    type="button"
                    onClick={() => setPreviewAsset(asset)}
                    className="absolute top-2.5 right-2.5 min-h-[32px] px-2.5 rounded-lg bg-black/70 hover:bg-[#1D6FF2] text-white text-[11px] font-semibold inline-flex items-center gap-1"
                  >
                    <Eye className="w-3.5 h-3.5" /> Preview
                  </button>
                  <span className="absolute bottom-2 left-2 px-2 py-0.5 rounded bg-black/70 text-[10px] font-mono-tabular text-slate-200">
                    {asset.mediaType === 'video' ? (
                      <span className="inline-flex items-center gap-1">
                        <Film className="w-3 h-3 text-[#60A5FA]" /> {formatBytes(asset.sizeBytes)}
                      </span>
                    ) : (
                      formatBytes(asset.sizeBytes)
                    )}
                  </span>
                </div>

                <div className="p-3.5 space-y-2.5 flex-1 flex flex-col justify-between">
                  {isEditing ? (
                    <div className="space-y-2">
                      <input
                        value={editTitle}
                        onChange={(e) => setEditTitle(e.target.value)}
                        className="w-full min-h-[34px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      />
                      <select
                        value={editCategory}
                        onChange={(e) => setEditCategory(e.target.value as MediaCategory)}
                        className="w-full min-h-[34px] px-2 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                      >
                        {CATEGORIES.filter((c) => c.key !== 'all').map((c) => (
                          <option key={c.key} value={c.key}>
                            {c.label}
                          </option>
                        ))}
                      </select>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void saveMetadata(asset.id)}
                          className="flex-1 min-h-[32px] rounded-lg bg-[#16A34A] text-white text-xs font-semibold inline-flex items-center justify-center gap-1"
                        >
                          <Check className="w-3.5 h-3.5" /> Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[32px] px-2.5 rounded-lg bg-[#071428] text-slate-300 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <div>
                        <p className="text-sm font-bold text-white truncate">{asset.title}</p>
                        <p className="text-[11px] text-slate-400 truncate">
                          {CATEGORIES.find((c) => c.key === asset.category)?.label || asset.category} · {asset.fileName}
                        </p>
                      </div>

                      {asset.usedBy.length > 0 && (
                        <div className="bg-[#091833] border border-[#1B335C] rounded-lg p-2">
                          <p className="text-[10px] font-bold text-[#F5C518] uppercase">
                            Active In ({asset.usageCount}):
                          </p>
                          <p className="text-[11px] text-slate-300 line-clamp-2">
                            {asset.usedBy.join(', ')}
                          </p>
                        </div>
                      )}
                    </>
                  )}

                  {!isEditing && (
                    <div className="flex items-center gap-1.5 pt-1 border-t border-[#172D52]">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingId(asset.id);
                          setEditTitle(asset.title);
                          setEditCategory((asset.category as MediaCategory) || 'news_images');
                        }}
                        className="min-h-[34px] px-2.5 rounded-lg bg-[#15315E] hover:bg-[#1D407A] text-xs font-semibold text-white inline-flex items-center gap-1"
                      >
                        <Edit3 className="w-3 h-3" /> Edit
                      </button>

                      <label className="min-h-[34px] px-2.5 rounded-lg bg-[#091833] border border-[#1E3A6B] hover:border-[#60A5FA] text-xs font-semibold text-slate-200 inline-flex items-center gap-1 cursor-pointer">
                        <RefreshCw className="w-3 h-3" /> Replace
                        <input
                          type="file"
                          accept={
                            asset.mediaType === 'video'
                              ? 'video/mp4,video/webm'
                              : 'image/png,image/jpeg,image/webp,image/x-icon,.ico'
                          }
                          onChange={(e) => {
                            const f = e.target.files?.[0];
                            if (f) void performUpload(f, f.name, asset.id);
                            e.currentTarget.value = '';
                          }}
                          className="hidden"
                        />
                      </label>

                      {canDelete && (
                        <button
                          type="button"
                          onClick={() => void handleDelete(asset)}
                          title={
                            asset.usedBy.length > 0
                              ? 'In use (protected)'
                              : 'Delete unused media asset'
                          }
                          className={`ml-auto min-h-[34px] px-2.5 rounded-lg border text-xs inline-flex items-center ${
                            asset.usedBy.length > 0
                              ? 'bg-[#091833] border-[#1E3A6B] text-slate-400 hover:text-[#F5C518]'
                              : 'bg-red-950/70 border-red-800 text-red-200 hover:bg-red-900'
                          }`}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Full Preview Modal */}
      {previewAsset && (
        <div className="fixed inset-0 z-[80] bg-black/85 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-3xl bg-[#0E2242] border border-[#1E3A6B] rounded-2xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-[#1B335C] flex items-center justify-between">
              <div>
                <h3 className="font-bold text-white">{previewAsset.title}</h3>
                <p className="text-xs text-slate-400">
                  {previewAsset.fileName} · {previewAsset.mimeType} · {formatBytes(previewAsset.sizeBytes)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewAsset(null)}
                className="min-h-[36px] min-w-[36px] rounded-lg bg-[#071428] text-slate-300 hover:text-white flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="p-5 bg-[#071428] flex items-center justify-center max-h-[70vh]">
              {previewAsset.mediaType === 'video' ? (
                <video src={previewAsset.url} controls autoPlay muted loop className="max-h-[60vh] rounded-xl" />
              ) : (
                <img
                  src={previewAsset.url}
                  alt={previewAsset.title}
                  className="max-h-[60vh] max-w-full object-contain rounded-xl"
                />
              )}
            </div>
          </div>
        </div>
      )}

      <ImageCropModal
        file={pendingCropFile}
        title="Crop Image Before Upload"
        onCancel={() => setPendingCropFile(null)}
        onComplete={(blob, fileName) => {
          setPendingCropFile(null);
          void performUpload(blob, fileName);
        }}
      />
    </div>
  );
}

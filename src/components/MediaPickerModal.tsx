import { useCallback, useEffect, useState } from 'react';
import { Check, Crop, Film, Image as ImageIcon, Search, Upload, X } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';
import { formatBytes, uploadMediaWithProgress } from '../lib/mediaUpload.ts';
import { ImageCropModal } from './ImageCropModal.tsx';
import type { MediaAssetItem, MediaCategory } from '../types/league.ts';

interface MediaPickerModalProps {
  open: boolean;
  title?: string;
  defaultCategory?: MediaCategory;
  allowedMediaTypes?: Array<'image' | 'video' | 'icon'>;
  cropAspectRatio?: number;
  onClose: () => void;
  onSelect: (asset: MediaAssetItem) => void;
}

const CATEGORY_LABELS: Record<string, string> = {
  all: 'All Categories',
  league_logos: 'League Logos',
  team_badges: 'Team Badges',
  player_photos: 'Player Photos',
  team_photos: 'Team Photos',
  stadium_backgrounds: 'Stadium Backgrounds',
  hero_videos: 'Hero Videos',
  news_images: 'News Images',
  promo_banners: 'Promo Banners',
  award_images: 'Award Images',
};

export function MediaPickerModal({
  open,
  title = 'Select or Upload Media',
  defaultCategory = 'news_images',
  allowedMediaTypes = ['image', 'icon'],
  cropAspectRatio = 1,
  onClose,
  onSelect,
}: MediaPickerModalProps) {
  const [assets, setAssets] = useState<MediaAssetItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [cropOnUpload, setCropOnUpload] = useState(false);
  const [pendingCropFile, setPendingCropFile] = useState<File | null>(null);
  const [error, setError] = useState('');

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const res = await authFetch('/api/admin/media');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Failed to load media library.');
      setAssets(data.assets || []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Unable to fetch media assets.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (open) {
      void loadAssets();
    }
  }, [open, loadAssets]);

  if (!open) return null;

  const performUpload = async (blob: Blob, fileName: string) => {
    setUploadProgress(5);
    setError('');
    try {
      const created = await uploadMediaWithProgress(blob, {
        fileName,
        title: fileName.replace(/\.[^.]+$/, ''),
        category: defaultCategory,
        onProgress: (pct) => setUploadProgress(pct),
      });
      setAssets((prev) => [created, ...prev]);
      setUploadProgress(null);
      onSelect(created);
      onClose();
    } catch (err: unknown) {
      setUploadProgress(null);
      setError(err instanceof Error ? err.message : 'Upload failed.');
    }
  };

  const handleFileInput = (file: File | undefined) => {
    if (!file) return;
    if (cropOnUpload && file.type.startsWith('image/') && file.type !== 'image/x-icon') {
      setPendingCropFile(file);
      return;
    }
    void performUpload(file, file.name);
  };

  const filtered = assets.filter((a) => {
    if (!allowedMediaTypes.includes(a.mediaType)) return false;
    if (categoryFilter !== 'all' && a.category !== categoryFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      if (!a.title.toLowerCase().includes(q) && !a.fileName.toLowerCase().includes(q)) {
        return false;
      }
    }
    return true;
  });

  const acceptAttr = allowedMediaTypes.includes('video')
    ? 'video/mp4,video/webm,image/png,image/jpeg,image/webp'
    : 'image/png,image/jpeg,image/webp,image/x-icon,.ico';

  return (
    <>
      <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5">
        <div className="w-full max-w-4xl max-h-[90vh] bg-[#0E2242] border border-[#1E3A6B] rounded-2xl flex flex-col overflow-hidden shadow-2xl">
          <div className="px-5 py-4 border-b border-[#1B335C] flex items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-xl font-bold text-[#F5C518] tracking-wide">
                {title}
              </h3>
              <p className="text-xs text-slate-300">
                Choose an existing asset from persistent Cloud SQL storage or upload a new file.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-lg bg-[#071428] text-slate-300 hover:text-white"
              aria-label="Close Media Picker"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Upload & Filters Bar */}
          <div className="p-4 bg-[#091833] border-b border-[#1B335C] space-y-3">
            {error && (
              <div className="p-2.5 rounded-lg bg-red-950/70 border border-red-700 text-xs text-red-200">
                {error}
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[180px]">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search media by title or filename..."
                  className="w-full min-h-[40px] pl-9 pr-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
                />
              </div>

              <select
                value={categoryFilter}
                onChange={(e) => setCategoryFilter(e.target.value)}
                className="min-h-[40px] px-3 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-white"
              >
                {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                  <option key={k} value={k}>
                    {label}
                  </option>
                ))}
              </select>

              {!allowedMediaTypes.includes('video') && (
                <label className="flex items-center gap-1.5 text-xs text-slate-200 cursor-pointer px-2">
                  <input
                    type="checkbox"
                    checked={cropOnUpload}
                    onChange={(e) => setCropOnUpload(e.target.checked)}
                  />
                  <Crop className="w-3.5 h-3.5 text-[#F5C518]" />
                  <span>Crop image</span>
                </label>
              )}

              <label className="min-h-[40px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-bold inline-flex items-center gap-2 cursor-pointer shrink-0">
                <Upload className="w-4 h-4" />
                Upload New File
                <input
                  type="file"
                  accept={acceptAttr}
                  onChange={(e) => {
                    handleFileInput(e.target.files?.[0]);
                    e.currentTarget.value = '';
                  }}
                  className="hidden"
                />
              </label>
            </div>

            {uploadProgress !== null && (
              <div className="space-y-1">
                <div className="flex justify-between text-[11px] text-slate-300">
                  <span>Uploading to persistent database storage...</span>
                  <span className="font-mono-tabular font-bold text-[#F5C518]">
                    {uploadProgress}%
                  </span>
                </div>
                <div className="h-2 rounded-full bg-[#071428] overflow-hidden">
                  <div
                    className="h-full bg-[#1D6FF2] transition-all"
                    style={{ width: `${uploadProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Media Grid */}
          <div className="flex-1 overflow-y-auto p-4">
            {loading ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="h-36 rounded-xl bg-[#142D57] animate-pulse" />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="py-12 text-center space-y-2 text-slate-300">
                <ImageIcon className="w-10 h-10 text-[#F5C518] mx-auto opacity-80" />
                <p className="text-sm font-semibold text-white">No matching media files found</p>
                <p className="text-xs text-slate-400">
                  Use "Upload New File" above to upload an asset directly to the media library.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3">
                {filtered.map((asset) => (
                  <button
                    key={asset.id}
                    type="button"
                    onClick={() => {
                      onSelect(asset);
                      onClose();
                    }}
                    className="group text-left bg-[#091833] border border-[#1B335C] hover:border-[#F5C518] rounded-xl overflow-hidden flex flex-col transition-colors"
                  >
                    <div className="relative h-28 w-full bg-[#071428] flex items-center justify-center overflow-hidden">
                      {asset.mediaType === 'video' ? (
                        <div className="flex flex-col items-center gap-1 text-[#60A5FA]">
                          <Film className="w-7 h-7" />
                          <span className="text-[10px] font-semibold">VIDEO</span>
                        </div>
                      ) : (
                        <img
                          src={asset.url}
                          alt={asset.title}
                          className="w-full h-full object-contain p-1.5"
                        />
                      )}
                      <span className="opacity-0 group-hover:opacity-100 transition-opacity absolute top-2 right-2 w-6 h-6 rounded-full bg-[#1D6FF2] text-white flex items-center justify-center">
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </div>
                    <div className="p-2.5 space-y-0.5">
                      <p className="text-xs font-bold text-white truncate">{asset.title}</p>
                      <p className="text-[10px] text-slate-400 truncate">
                        {CATEGORY_LABELS[asset.category] || asset.category} · {formatBytes(asset.sizeBytes)}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      <ImageCropModal
        file={pendingCropFile}
        aspectRatio={cropAspectRatio}
        title="Crop Image Before Upload"
        onCancel={() => setPendingCropFile(null)}
        onComplete={(blob, fileName) => {
          setPendingCropFile(null);
          void performUpload(blob, fileName);
        }}
      />
    </>
  );
}

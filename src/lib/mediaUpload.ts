import { auth } from './firebase.ts';
import type { MediaAssetItem, MediaCategory } from '../types/league.ts';

const CATEGORY_UPLOAD_SPECS: Record<
  MediaCategory,
  { maxWidth: number; quality: number; keepPng: boolean }
> = {
  league_logos: { maxWidth: 384, quality: 0.85, keepPng: true },
  team_badges: { maxWidth: 384, quality: 0.85, keepPng: true },
  award_images: { maxWidth: 384, quality: 0.85, keepPng: true },
  player_photos: { maxWidth: 640, quality: 0.72, keepPng: false },
  team_photos: { maxWidth: 960, quality: 0.72, keepPng: false },
  stadium_backgrounds: { maxWidth: 960, quality: 0.68, keepPng: false },
  news_images: { maxWidth: 960, quality: 0.7, keepPng: false },
  promo_banners: { maxWidth: 960, quality: 0.7, keepPng: false },
  hero_videos: { maxWidth: 0, quality: 0, keepPng: false },
};

export async function optimizeImageForUpload(
  input: Blob | File,
  category: MediaCategory,
  fileName: string
): Promise<{ blob: Blob; fileName: string }> {
  const mime = (input.type || '').toLowerCase();
  if (
    !mime.startsWith('image/') ||
    mime === 'image/x-icon' ||
    mime === 'image/svg+xml' ||
    mime === 'image/gif' ||
    typeof document === 'undefined'
  ) {
    return { blob: input, fileName };
  }

  const spec = CATEGORY_UPLOAD_SPECS[category] ?? { maxWidth: 960, quality: 0.7, keepPng: false };
  if (spec.maxWidth <= 0) return { blob: input, fileName };

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(input);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = img.width > spec.maxWidth ? spec.maxWidth / img.width : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));

      // Keep small PNG badges/logos if already tiny (< 48KB and within target dimensions)
      if (scale === 1 && mime === 'image/png' && spec.keepPng && input.size <= 48 * 1024) {
        resolve({ blob: input, fileName });
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: input, fileName });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const usePng = mime === 'image/png' && spec.keepPng;
      const outMime = usePng ? 'image/png' : 'image/jpeg';
      const ext = usePng ? 'png' : 'jpg';
      const baseName = fileName.replace(/\.[^.]+$/, '') || 'image';

      canvas.toBlob(
        (outBlob) => {
          if (!outBlob || (scale === 1 && outBlob.size >= input.size)) {
            resolve({ blob: input, fileName });
          } else {
            resolve({ blob: outBlob, fileName: `${baseName}.${ext}` });
          }
        },
        outMime,
        usePng ? undefined : spec.quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: input, fileName });
    };
    img.src = objectUrl;
  });
}

export async function uploadMediaWithProgress(
  blob: Blob,
  options: {
    fileName: string;
    title: string;
    category: MediaCategory;
    replaceId?: number;
    onProgress?: (pct: number) => void;
  }
): Promise<MediaAssetItem> {
  await auth.authStateReady();
  const user = auth.currentUser;
  if (!user) {
    throw new Error('Authentication required. Please sign in first.');
  }
  const token = await user.getIdToken();

  // Automatically compress every image before upload so slow connections succeed quickly
  const optimized = await optimizeImageForUpload(blob, options.category, options.fileName);
  const uploadBlob = optimized.blob;
  const uploadFileName = optimized.fileName;

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = options.replaceId
      ? `/api/admin/media/${options.replaceId}/replace`
      : '/api/admin/media/upload';
    const method = options.replaceId ? 'PUT' : 'POST';

    xhr.open(method, url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', uploadBlob.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Mime', uploadBlob.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(uploadFileName));
    xhr.setRequestHeader('X-Media-Title', encodeURIComponent(options.title || uploadFileName));
    xhr.setRequestHeader('X-Media-Category', options.category);

    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable && options.onProgress) {
        options.onProgress(Math.min(99, Math.round((ev.loaded / ev.total) * 100)));
      }
    };

    xhr.onload = () => {
      try {
        const parsed = JSON.parse(xhr.responseText || '{}');
        if (xhr.status >= 200 && xhr.status < 300 && parsed.asset) {
          options.onProgress?.(100);
          resolve(parsed.asset as MediaAssetItem);
        } else {
          reject(new Error(parsed.error || `Upload failed with status ${xhr.status}.`));
        }
      } catch {
        reject(new Error(`Upload failed with status ${xhr.status}.`));
      }
    };

    xhr.onerror = () => reject(new Error('Network error during media upload.'));
    xhr.send(uploadBlob);
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function optimizeHeroPhotoForUpload(
  file: File,
  maxWidth = 960,
  quality = 0.68
): Promise<{ blob: Blob; fileName: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/x-icon') {
    return { blob: file, fileName: file.name };
  }
  const res = await optimizeImageForUpload(file, 'stadium_backgrounds', file.name);
  if (maxWidth !== 960 || quality !== 0.68) {
    // Allow custom hero dimensions when explicitly passed
    return new Promise((resolve) => {
      const objectUrl = URL.createObjectURL(res.blob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(objectUrl);
        if (img.width <= maxWidth && res.blob.size <= 160 * 1024) {
          resolve(res);
          return;
        }
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(res);
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'hero';
        canvas.toBlob(
          (outBlob) => {
            if (!outBlob || outBlob.size >= res.blob.size) {
              resolve(res);
            } else {
              resolve({ blob: outBlob, fileName: `${baseName}.jpg` });
            }
          },
          'image/jpeg',
          quality
        );
      };
      img.onerror = () => {
        URL.revokeObjectURL(objectUrl);
        resolve(res);
      };
      img.src = objectUrl;
    });
  }
  return res;
}

import { auth } from './firebase.ts';
import type { MediaAssetItem, MediaCategory } from '../types/league.ts';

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

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = options.replaceId
      ? `/api/admin/media/${options.replaceId}/replace`
      : '/api/admin/media/upload';
    const method = options.replaceId ? 'PUT' : 'POST';

    xhr.open(method, url, true);
    xhr.setRequestHeader('Authorization', `Bearer ${token}`);
    xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Mime', blob.type || 'application/octet-stream');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(options.fileName));
    xhr.setRequestHeader('X-Media-Title', encodeURIComponent(options.title || options.fileName));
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
    xhr.send(blob);
  });
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes < 1024) return `${bytes || 0} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export async function optimizeHeroPhotoForUpload(
  file: File,
  maxWidth = 1600,
  quality = 0.85
): Promise<{ blob: Blob; fileName: string }> {
  if (!file.type.startsWith('image/') || file.type === 'image/x-icon') {
    return { blob: file, fileName: file.name };
  }

  return new Promise((resolve) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(objectUrl);
      const scale = img.width > maxWidth ? maxWidth / img.width : 1;
      const targetW = Math.max(1, Math.round(img.width * scale));
      const targetH = Math.max(1, Math.round(img.height * scale));

      // Keep original file if it is already well-sized and compact (< 420 KB)
      if (scale === 1 && file.size < 420 * 1024) {
        resolve({ blob: file, fileName: file.name });
        return;
      }

      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve({ blob: file, fileName: file.name });
        return;
      }
      ctx.drawImage(img, 0, 0, targetW, targetH);

      const useWebp = file.type === 'image/webp' || file.type === 'image/png';
      const outMime = useWebp ? 'image/webp' : 'image/jpeg';
      const ext = useWebp ? 'webp' : 'jpg';
      const baseName = file.name.replace(/\.[^.]+$/, '');

      canvas.toBlob(
        (outBlob) => {
          if (!outBlob || (scale === 1 && outBlob.size >= file.size)) {
            resolve({ blob: file, fileName: file.name });
          } else {
            resolve({ blob: outBlob, fileName: `${baseName}.${ext}` });
          }
        },
        outMime,
        quality
      );
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      resolve({ blob: file, fileName: file.name });
    };
    img.src = objectUrl;
  });
}

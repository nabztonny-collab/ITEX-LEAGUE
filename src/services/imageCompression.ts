import { spawn } from 'node:child_process';

export interface CompressedImageResult {
  buffer: Buffer;
  mimeType: string;
  compressed: boolean;
}

const TRANSPARENCY_PRESERVED_CATEGORIES = new Set([
  'league_logos',
  'team_badges',
  'award_images',
]);

function getCategoryGeometry(category: string): { geom: string; quality: number; maxBytes: number } {
  switch (category) {
    case 'league_logos':
    case 'team_badges':
    case 'award_images':
      return { geom: '384x384>', quality: 68, maxBytes: 2 * 1024 * 1024 };
    case 'chat_avatar':
      return { geom: '512x512>', quality: 70, maxBytes: 2 * 1024 * 1024 };
    case 'player_photos':
      return { geom: '640x640>', quality: 64, maxBytes: 3 * 1024 * 1024 };
    case 'team_photos':
    case 'stadium_backgrounds':
    case 'news_images':
    case 'promo_banners':
    default:
      return { geom: '960x720>', quality: 62, maxBytes: 4 * 1024 * 1024 };
  }
}

function runConvert(buffer: Buffer, args: string[], maxOutputBytes: number): Promise<Buffer | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result: Buffer | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(result);
    };

    let child: ReturnType<typeof spawn>;
    try {
      child = spawn('convert', args, { stdio: ['pipe', 'pipe', 'ignore'] });
    } catch {
      finish(null);
      return;
    }

    const chunks: Buffer[] = [];
    let totalBytes = 0;

    const timer = setTimeout(() => {
      try {
        child.kill('SIGKILL');
      } catch {
        // ignore kill error
      }
      finish(null);
    }, 10000);

    child.stdout?.on('data', (chunk: Buffer) => {
      totalBytes += chunk.length;
      if (totalBytes > maxOutputBytes) {
        try {
          child.kill('SIGKILL');
        } catch {
          // ignore kill error
        }
        finish(null);
        return;
      }
      chunks.push(chunk);
    });

    child.on('error', () => finish(null));
    child.on('close', (code) => {
      if (code === 0 && totalBytes > 0) {
        finish(Buffer.concat(chunks));
      } else {
        finish(null);
      }
    });

    child.stdin?.on('error', () => {
      // ignore EPIPE if convert exits early
    });
    child.stdin?.end(buffer);
  });
}

/**
 * Compresses any supported raster image buffer using ImageMagick.
 * Preserves alpha transparency for PNG badges, logos, and awards.
 * Converts photos to progressive 4:2:0 JPEG for fast loading on slow connections.
 * Never inflates file size: returns the original buffer if compression isn't smaller.
 */
export async function compressImageBuffer(
  buffer: Buffer,
  mimeType: string,
  category = 'news_images'
): Promise<CompressedImageResult> {
  const normalizedMime = (mimeType || '').toLowerCase();
  if (
    !normalizedMime.startsWith('image/') ||
    normalizedMime === 'image/svg+xml' ||
    normalizedMime === 'image/gif' ||
    normalizedMime === 'image/x-icon'
  ) {
    return { buffer, mimeType, compressed: false };
  }

  const { geom, quality, maxBytes } = getCategoryGeometry(category);
  const keepPng =
    normalizedMime === 'image/png' && TRANSPARENCY_PRESERVED_CATEGORIES.has(category);

  const args = keepPng
    ? [
        '-',
        '-auto-orient',
        '-strip',
        '-resize',
        geom,
        '-define',
        'png:compression-level=9',
        '-define',
        'png:compression-strategy=1',
        'png:-',
      ]
    : [
        '-',
        '-auto-orient',
        '-strip',
        '-resize',
        geom,
        '-interlace',
        'Plane',
        '-sampling-factor',
        '4:2:0',
        '-quality',
        String(quality),
        'jpeg:-',
      ];

  const outMime = keepPng ? 'image/png' : 'image/jpeg';
  const compressed = await runConvert(buffer, args, maxBytes);

  if (compressed && compressed.length > 0 && compressed.length < buffer.length) {
    return { buffer: compressed, mimeType: outMime, compressed: true };
  }
  return { buffer, mimeType, compressed: false };
}

/**
 * On-the-fly responsive image resizer for GET /api/public/media/:id.
 */
export async function resizeImageForDelivery(
  buffer: Buffer,
  mimeType: string,
  targetWidth: number,
  preserveTransparency = false
): Promise<{ buffer: Buffer; mimeType: string }> {
  const normalizedMime = (mimeType || '').toLowerCase();
  if (
    !normalizedMime.startsWith('image/') ||
    normalizedMime === 'image/svg+xml' ||
    normalizedMime === 'image/gif' ||
    normalizedMime === 'image/x-icon'
  ) {
    return { buffer, mimeType };
  }

  const width = targetWidth <= 256 ? 256 : targetWidth <= 480 ? 480 : targetWidth <= 720 ? 720 : 960;
  const maxHeight = preserveTransparency ? width : Math.round((width * 9) / 16);
  const keepPng = preserveTransparency && normalizedMime === 'image/png';

  const args = keepPng
    ? [
        '-',
        '-auto-orient',
        '-strip',
        '-resize',
        `${width}x${maxHeight}>`,
        '-define',
        'png:compression-level=9',
        '-define',
        'png:compression-strategy=1',
        'png:-',
      ]
    : [
        '-',
        '-auto-orient',
        '-strip',
        '-resize',
        `${width}x${maxHeight}>`,
        '-interlace',
        'Plane',
        '-sampling-factor',
        '4:2:0',
        '-quality',
        '62',
        'jpeg:-',
      ];

  const compressed = await runConvert(buffer, args, 4 * 1024 * 1024);
  if (compressed && compressed.length > 0 && compressed.length < buffer.length) {
    return { buffer: compressed, mimeType: keepPng ? 'image/png' : 'image/jpeg' };
  }
  return { buffer, mimeType };
}

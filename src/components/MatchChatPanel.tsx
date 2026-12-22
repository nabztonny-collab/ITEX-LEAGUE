import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Camera,
  Lock,
  LogOut,
  Mail,
  MessageSquare,
  Minus,
  Plus,
  Reply,
  RotateCcw,
  Send,
  ShieldAlert,
  Trash2,
  X,
} from 'lucide-react';
import type { ChatParticipant, MatchChatMessage } from '../types/league.ts';
import { getOrCreateDeviceId } from '../utils/deviceId.ts';

interface MatchChatPanelProps {
  fixtureId: number;
  isLive: boolean;
  matchLabel: string;
  initialCount?: number;
  onCountChange?: (nextCount: number) => void;
}

// Keep any issued chat Bearer token and current participant strictly in memory (never in localStorage/sessionStorage).
let memoryChatToken = '';
let cachedChatParticipant: ChatParticipant | null = null;
let cachedAuthChecked = false;
const LAST_CHAT_EMAIL_KEY = 'itex_chat_last_email';

// In-memory decoded image cache keyed by avatar URL (avoids repeated authenticated fetches).
const avatarImageCache = new Map<string, HTMLImageElement>();
const avatarLoadPromises = new Map<string, Promise<HTMLImageElement | null>>();

function buildChatHeaders(extra?: Record<string, string>): HeadersInit {
  const headers: Record<string, string> = {
    'X-Requested-With': 'XMLHttpRequest',
    ...extra,
  };
  const deviceId = getOrCreateDeviceId();
  if (deviceId) {
    headers['X-Itex-Device-Id'] = deviceId;
  }
  if (memoryChatToken) {
    headers.Authorization = `Bearer ${memoryChatToken}`;
  }
  return headers;
}

function formatMessageTime(iso: string): string {
  try {
    const dt = new Date(iso);
    if (Number.isNaN(dt.getTime())) return '';
    return dt.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
}

function initialLetter(name: string): string {
  const trimmed = (name || '').trim();
  return trimmed ? trimmed[0].toUpperCase() : '?';
}

function loadProtectedAvatarImage(avatarUrl: string): Promise<HTMLImageElement | null> {
  if (!avatarUrl) return Promise.resolve(null);
  const cached = avatarImageCache.get(avatarUrl);
  if (cached) return Promise.resolve(cached);
  const inflight = avatarLoadPromises.get(avatarUrl);
  if (inflight) return inflight;

  const promise = (async () => {
    try {
      const res = await fetch(avatarUrl, {
        credentials: 'include',
        headers: buildChatHeaders(),
        cache: 'no-store',
      });
      if (!res.ok) return null;
      const blob = await res.blob();
      const objectUrl = URL.createObjectURL(blob);
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const image = new Image();
        image.decoding = 'async';
        image.onload = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(image);
        };
        image.onerror = () => {
          URL.revokeObjectURL(objectUrl);
          resolve(null);
        };
        image.src = objectUrl;
      });
      if (img) {
        if (avatarImageCache.size > 80) {
          const oldestKey = avatarImageCache.keys().next().value;
          if (oldestKey) avatarImageCache.delete(oldestKey);
        }
        avatarImageCache.set(avatarUrl, img);
      }
      return img;
    } catch {
      return null;
    } finally {
      avatarLoadPromises.delete(avatarUrl);
    }
  })();

  avatarLoadPromises.set(avatarUrl, promise);
  return promise;
}

const ALLOWED_FILE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);
const MAX_UPLOAD_INPUT_BYTES = 10 * 1024 * 1024;
const MAX_DIMENSION = 960;
const MAX_DATA_URL_BYTES = 850 * 1024;

function estimateBase64Bytes(dataUrl: string): number {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return dataUrl.length;
  return Math.ceil(((dataUrl.length - commaIdx - 1) * 3) / 4);
}

async function prepareAvatarDataUrl(file: File): Promise<string> {
  if (!ALLOWED_FILE_TYPES.has((file.type || '').toLowerCase())) {
    throw new Error('Please choose a JPG, PNG, or WebP photo.');
  }
  if (file.size > MAX_UPLOAD_INPUT_BYTES) {
    throw new Error('Selected photo is too large (max 10 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not read the selected image.'));
      el.src = objectUrl;
    });

    const scale = Math.min(1, MAX_DIMENSION / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const width = Math.max(1, Math.round((img.naturalWidth || 1) * scale));
    const height = Math.max(1, Math.round((img.naturalHeight || 1) * scale));

    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Image processing is not available in this browser.');
    }
    ctx.drawImage(img, 0, 0, width, height);

    let result = canvas.toDataURL('image/jpeg', 0.88);
    if (estimateBase64Bytes(result) > MAX_DATA_URL_BYTES) {
      result = canvas.toDataURL('image/jpeg', 0.72);
    }
    if (estimateBase64Bytes(result) > MAX_DATA_URL_BYTES) {
      const downCanvas = document.createElement('canvas');
      downCanvas.width = Math.max(1, Math.round(width * 0.75));
      downCanvas.height = Math.max(1, Math.round(height * 0.75));
      const dCtx = downCanvas.getContext('2d');
      if (dCtx) {
        dCtx.drawImage(canvas, 0, 0, downCanvas.width, downCanvas.height);
        result = downCanvas.toDataURL('image/jpeg', 0.76);
      }
    }
    if (estimateBase64Bytes(result) > MAX_DATA_URL_BYTES) {
      throw new Error('Could not compress this photo small enough. Please choose another image.');
    }
    return result;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

interface ProtectedAvatarProps {
  name: string;
  avatarColor: string;
  avatarUrl?: string;
  sizePx: number;
  onInspect?: () => void;
  title?: string;
}

function ProtectedAvatar({
  name,
  avatarColor,
  avatarUrl,
  sizePx,
  onInspect,
  title,
}: ProtectedAvatarProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [loadedImg, setLoadedImg] = useState<HTMLImageElement | null>(() =>
    avatarUrl ? avatarImageCache.get(avatarUrl) ?? null : null
  );

  useEffect(() => {
    let cancelled = false;
    if (!avatarUrl) {
      setLoadedImg(null);
      return;
    }
    const cached = avatarImageCache.get(avatarUrl);
    if (cached) {
      setLoadedImg(cached);
      return;
    }
    setLoadedImg(null);
    void loadProtectedAvatarImage(avatarUrl).then((img) => {
      if (!cancelled) setLoadedImg(img);
    });
    return () => {
      cancelled = true;
    };
  }, [avatarUrl]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImg) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(sizePx * dpr);
    canvas.height = Math.round(sizePx * dpr);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, sizePx, sizePx);

    try {
      const iw = loadedImg.naturalWidth || 1;
      const ih = loadedImg.naturalHeight || 1;
      const coverScale = Math.max(sizePx / iw, sizePx / ih);
      const dw = iw * coverScale;
      const dh = ih * coverScale;
      const dx = (sizePx - dw) / 2;
      const dy = (sizePx - dh) / 2;
      ctx.drawImage(loadedImg, dx, dy, dw, dh);
    } catch {
      // ignore transient decode errors
    }
  }, [loadedImg, sizePx]);

  const sharedSizeClass = sizePx >= 32 ? 'w-8 h-8 text-xs' : sizePx >= 28 ? 'w-7 h-7 text-xs' : 'w-6 h-6 text-[11px]';

  if (loadedImg && avatarUrl) {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onInspect?.();
        }}
        onContextMenu={(e) => e.preventDefault()}
        onDragStart={(e) => e.preventDefault()}
        title={title || `View ${name}'s photo`}
        aria-label={`Zoom ${name}'s profile photo`}
        className={`${sharedSizeClass} rounded-full overflow-hidden shrink-0 select-none cursor-zoom-in ring-1 ring-slate-300 dark:ring-[#2B4E8A] hover:ring-2 hover:ring-[#1D6FF2] dark:hover:ring-[#F5C518] transition-all p-0 border-0 bg-slate-200 dark:bg-[#0A1A36] [touch-action:manipulation] [-webkit-touch-callout:none]`}
      >
        <canvas
          ref={canvasRef}
          className="w-full h-full block pointer-events-none select-none"
          aria-hidden="true"
        />
      </button>
    );
  }

  return (
    <span
      className={`${sharedSizeClass} rounded-full text-white font-extrabold inline-flex items-center justify-center shrink-0 select-none`}
      style={{ backgroundColor: avatarColor || '#1D6FF2' }}
      title={title || name}
    >
      {initialLetter(name)}
    </span>
  );
}

interface ProtectedAvatarViewerModalProps {
  open: boolean;
  name: string;
  avatarUrl: string;
  onClose: () => void;
}

const MIN_VIEW_ZOOM = 1;
const MAX_VIEW_ZOOM = 4;
const VIEW_ZOOM_STEP = 0.5;

function getTouchDistance(t1: Touch, t2: Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

function ProtectedAvatarViewerModal({
  open,
  name,
  avatarUrl,
  onClose,
}: ProtectedAvatarViewerModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [loading, setLoading] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [viewportTick, setViewportTick] = useState(0);
  const [shieldReason, setShieldReason] = useState<string>('');
  const imageRef = useRef<HTMLImageElement | null>(null);
  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    panX: number;
    panY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const shieldTimerRef = useRef<number | null>(null);

  imageRef.current = image;
  zoomRef.current = zoom;
  panRef.current = pan;

  const clampPan = useCallback((rawX: number, rawY: number, targetZoom: number) => {
    if (targetZoom <= 1) return { x: 0, y: 0 };
    const img = imageRef.current;
    const canvas = canvasRef.current;
    if (!img || !canvas) return { x: rawX, y: rawY };
    const rect = canvas.getBoundingClientRect();
    const viewW = Math.max(240, rect.width || window.innerWidth - 32);
    const viewH = Math.max(240, rect.height || window.innerHeight - 160);
    const iw = img.naturalWidth || 1;
    const ih = img.naturalHeight || 1;
    const fitScale = Math.min(viewW / iw, viewH / ih);
    const drawW = iw * fitScale * targetZoom;
    const drawH = ih * fitScale * targetZoom;
    const maxPanX = Math.max(0, (drawW - viewW) / 2);
    const maxPanY = Math.max(0, (drawH - viewH) / 2);
    return {
      x: Math.max(-maxPanX, Math.min(maxPanX, rawX)),
      y: Math.max(-maxPanY, Math.min(maxPanY, rawY)),
    };
  }, []);

  const triggerShield = useCallback((reason: string, durationMs = 2600) => {
    setShieldReason(reason);
    if (shieldTimerRef.current !== null) {
      window.clearTimeout(shieldTimerRef.current);
      shieldTimerRef.current = null;
    }
    if (durationMs > 0) {
      shieldTimerRef.current = window.setTimeout(() => {
        setShieldReason('');
        shieldTimerRef.current = null;
      }, durationMs);
    }
  }, []);

  // Load high-resolution photo strictly into memory (never rendered as <img>).
  useEffect(() => {
    if (!open || !avatarUrl) return;
    let cancelled = false;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    dragStartRef.current = null;
    pinchStartRef.current = null;
    setShieldReason('');
    setLoading(true);
    void loadProtectedAvatarImage(avatarUrl).then((img) => {
      if (!cancelled) {
        setImage(img);
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [open, avatarUrl]);

  // Deter screenshots, downloads, printing, and capture-tool focus switches.
  useEffect(() => {
    if (!open) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const onKeyDown = (e: KeyboardEvent) => {
      const key = (e.key || '').toLowerCase();
      if (e.key === 'Escape') {
        onClose();
        return;
      }
      if (e.key === '+' || e.key === '=') {
        const nextZoom = Math.min(MAX_VIEW_ZOOM, Number((zoomRef.current + VIEW_ZOOM_STEP).toFixed(2)));
        const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
        return;
      }
      if (e.key === '-') {
        const nextZoom = Math.max(MIN_VIEW_ZOOM, Number((zoomRef.current - VIEW_ZOOM_STEP).toFixed(2)));
        const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
        return;
      }
      if (e.key === '0') {
        zoomRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }

      const isScreenshotKey = e.key === 'PrintScreen' || e.code === 'PrintScreen';
      const isMacCapture = e.metaKey && e.shiftKey && ['3', '4', '5'].includes(key);
      const isSaveOrPrint = (e.ctrlKey || e.metaKey) && (key === 's' || key === 'p' || key === 'c');
      const isWinSnip = e.metaKey && e.shiftKey && key === 's';
      if (isScreenshotKey || isMacCapture || isSaveOrPrint || isWinSnip) {
        e.preventDefault();
        e.stopPropagation();
        triggerShield("Can't take screenshots while on this page.", 3500);
        if (isScreenshotKey && navigator.clipboard?.writeText) {
          void navigator.clipboard.writeText('').catch(() => {});
        }
      }
    };

    const onBlur = () => {
      triggerShield("Can't take screenshots while on this page.", 0);
    };
    const onFocus = () => {
      setShieldReason('');
    };
    const onVisibilityChange = () => {
      if (document.hidden) {
        triggerShield("Can't take screenshots while on this page.", 0);
      } else {
        setShieldReason('');
      }
    };
    const onBeforePrint = () => {
      triggerShield("Can't take screenshots while on this page.", 0);
    };

    // Enable OS-level FLAG_SECURE screenshot blocking when running inside the native Android wrapper (WhatsApp-style).
    try {
      window.ItexAndroid?.setSecureScreen?.(true);
    } catch {
      // ignore if native bridge is absent
    }

    const onResize = () => setViewportTick((v) => v + 1);
    const viewportEl = viewportRef.current;

    const getMidOffset = (t1: Touch, t2: Touch) => {
      const rect = viewportEl?.getBoundingClientRect();
      const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
      const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
      return {
        midX: (t1.clientX + t2.clientX) / 2 - centerX,
        midY: (t1.clientY + t2.clientY) / 2 - centerY,
      };
    };

    const applyZoomAtPoint = (targetZoom: number, clientX?: number, clientY?: number) => {
      const prevZoom = zoomRef.current;
      const prevPan = panRef.current;
      const clampedZoom = Math.max(MIN_VIEW_ZOOM, Math.min(MAX_VIEW_ZOOM, targetZoom));
      const nextZoom = clampedZoom <= 1.02 ? 1 : Number(clampedZoom.toFixed(3));
      if (nextZoom === 1) {
        zoomRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setZoom(1);
        setPan({ x: 0, y: 0 });
        return;
      }
      let rawPanX = prevPan.x * (nextZoom / (prevZoom || 1));
      let rawPanY = prevPan.y * (nextZoom / (prevZoom || 1));
      const canvas = canvasRef.current;
      if (canvas && typeof clientX === 'number' && typeof clientY === 'number') {
        const rect = canvas.getBoundingClientRect();
        const fx = clientX - (rect.left + rect.width / 2);
        const fy = clientY - (rect.top + rect.height / 2);
        const ratio = nextZoom / (prevZoom || 1);
        rawPanX = fx - (fx - prevPan.x) * ratio;
        rawPanY = fy - (fy - prevPan.y) * ratio;
      }
      const nextPan = clampPan(rawPanX, rawPanY, nextZoom);
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
    };

    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
      const sensitivity = e.ctrlKey ? 0.01 : 0.0028;
      const factor = Math.exp(-clampedDelta * sensitivity);
      applyZoomAtPoint(zoomRef.current * factor, e.clientX, e.clientY);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        dragStartRef.current = null;
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (dist <= 0) return;
        const { midX, midY } = getMidOffset(e.touches[0], e.touches[1]);
        pinchStartRef.current = {
          dist,
          zoom: zoomRef.current,
          panX: panRef.current.x,
          panY: panRef.current.y,
          midX,
          midY,
        };
      } else if (e.touches.length > 2) {
        pinchStartRef.current = null;
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartRef.current) {
        e.preventDefault();
        const pinch = pinchStartRef.current;
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (dist <= 0 || pinch.dist <= 0) return;
        const rawZoom = pinch.zoom * (dist / pinch.dist);
        const clampedZoom = Math.max(MIN_VIEW_ZOOM, Math.min(MAX_VIEW_ZOOM, rawZoom));
        const nextZoom = clampedZoom <= 1.02 ? 1 : Number(clampedZoom.toFixed(3));
        const { midX, midY } = getMidOffset(e.touches[0], e.touches[1]);
        const scaleRatio = nextZoom / (pinch.zoom || 1);
        const rawPanX = (pinch.panX - pinch.midX) * scaleRatio + midX;
        const rawPanY = (pinch.panY - pinch.midY) * scaleRatio + midY;
        const nextPan = clampPan(rawPanX, rawPanY, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
      if (e.touches.length === 1 && zoomRef.current > 1) {
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          origX: panRef.current.x,
          origY: panRef.current.y,
        };
      } else if (e.touches.length === 0) {
        dragStartRef.current = null;
      }
    };

    window.addEventListener('keydown', onKeyDown, true);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    window.addEventListener('beforeprint', onBeforePrint);
    window.addEventListener('resize', onResize);
    document.addEventListener('visibilitychange', onVisibilityChange);
    viewportEl?.addEventListener('wheel', onNativeWheel, { passive: false });
    viewportEl?.addEventListener('touchstart', onTouchStart, { passive: false });
    viewportEl?.addEventListener('touchmove', onTouchMove, { passive: false });
    viewportEl?.addEventListener('touchend', onTouchEnd);
    viewportEl?.addEventListener('touchcancel', onTouchEnd);

    return () => {
      document.body.style.overflow = prevOverflow;
      if (shieldTimerRef.current !== null) {
        window.clearTimeout(shieldTimerRef.current);
        shieldTimerRef.current = null;
      }
      window.removeEventListener('keydown', onKeyDown, true);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('beforeprint', onBeforePrint);
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      viewportEl?.removeEventListener('wheel', onNativeWheel);
      viewportEl?.removeEventListener('touchstart', onTouchStart);
      viewportEl?.removeEventListener('touchmove', onTouchMove);
      viewportEl?.removeEventListener('touchend', onTouchEnd);
      viewportEl?.removeEventListener('touchcancel', onTouchEnd);
      try {
        window.ItexAndroid?.setSecureScreen?.(false);
      } catch {
        // ignore if native bridge is absent
      }
    };
  }, [clampPan, open, onClose, triggerShield]);

  // Draw crisp zoomed photo with baked-in subtle watermark onto <canvas>.
  useEffect(() => {
    if (!open || !canvasRef.current) return;
    const canvas = canvasRef.current;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const rect = canvas.getBoundingClientRect();
    const viewW = Math.max(240, Math.round(rect.width || window.innerWidth - 32));
    const viewH = Math.max(240, Math.round(rect.height || window.innerHeight - 160));
    canvas.width = Math.round(viewW * dpr);
    canvas.height = Math.round(viewH * dpr);

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, viewW, viewH);

    if (shieldReason || !image) {
      return;
    }

    const iw = image.naturalWidth || 1;
    const ih = image.naturalHeight || 1;
    const fitScale = Math.min(viewW / iw, viewH / ih);
    const drawW = iw * fitScale * zoom;
    const drawH = ih * fitScale * zoom;

    const maxPanX = Math.max(0, (drawW - viewW) / 2);
    const maxPanY = Math.max(0, (drawH - viewH) / 2);
    const clampedX = Math.max(-maxPanX, Math.min(maxPanX, pan.x));
    const clampedY = Math.max(-maxPanY, Math.min(maxPanY, pan.y));

    const drawX = (viewW - drawW) / 2 + clampedX;
    const drawY = (viewH - drawH) / 2 + clampedY;

    try {
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(image, drawX, drawY, drawW, drawH);
    } catch {
      // ignore transient canvas draw error
    }
  }, [image, open, pan, shieldReason, viewportTick, zoom]);

  if (!open) return null;

  const zoomIn = () => {
    const nextZoom = Math.min(MAX_VIEW_ZOOM, Number((zoomRef.current + VIEW_ZOOM_STEP).toFixed(2)));
    const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  };
  const zoomOut = () => {
    const nextZoom = Math.max(MIN_VIEW_ZOOM, Number((zoomRef.current - VIEW_ZOOM_STEP).toFixed(2)));
    const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  };
  const resetView = () => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDown = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pinchStartRef.current || zoomRef.current <= 1) return;
    if (e.pointerType === 'touch') return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // ignore browsers that reject pointer capture on canceled touch events
    }
    dragStartRef.current = { x: e.clientX, y: e.clientY, origX: panRef.current.x, origY: panRef.current.y };
  };

  const handlePointerMove = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (pinchStartRef.current || !dragStartRef.current) return;
    if (e.pointerType === 'touch') return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    setPan(clampPan(dragStartRef.current.origX + dx, dragStartRef.current.origY + dy, zoomRef.current));
  };

  const handlePointerUp = (e: ReactPointerEvent<HTMLCanvasElement>) => {
    if (e.pointerType === 'touch') return;
    dragStartRef.current = null;
  };

  const handleSingleTouchPanMove = (e: React.TouchEvent<HTMLCanvasElement>) => {
    if (e.touches.length !== 1 || pinchStartRef.current || zoomRef.current <= 1) return;
    if (!dragStartRef.current) {
      dragStartRef.current = {
        x: e.touches[0].clientX,
        y: e.touches[0].clientY,
        origX: panRef.current.x,
        origY: panRef.current.y,
      };
      return;
    }
    const dx = e.touches[0].clientX - dragStartRef.current.x;
    const dy = e.touches[0].clientY - dragStartRef.current.y;
    const nextPan = clampPan(dragStartRef.current.origX + dx, dragStartRef.current.origY + dy, zoomRef.current);
    panRef.current = nextPan;
    setPan(nextPan);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`${name}'s profile photo`}
      onContextMenu={(e) => {
        e.preventDefault();
        triggerShield('Saving or downloading profile photos is disabled.');
      }}
      onDragStart={(e) => e.preventDefault()}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[130] bg-black/95 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-5 select-none print:hidden [-webkit-touch-callout:none]"
    >
      {/* Controls bar */}
      <div className="w-full max-w-4xl flex items-center justify-between gap-2 pb-3 text-white">
        <div className="min-w-0 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 text-[#F5C518] shrink-0" />
          <p className="text-sm font-bold truncate">{name}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={zoomOut}
            disabled={zoom <= MIN_VIEW_ZOOM}
            aria-label="Zoom out"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="font-mono-tabular text-xs font-bold min-w-[44px] text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={zoom >= MAX_VIEW_ZOOM}
            aria-label="Zoom in"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetView}
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            aria-label="Reset zoom"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close photo viewer"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-red-600 flex items-center justify-center transition-colors ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Protected Canvas Viewport */}
      <div
        ref={viewportRef}
        className="relative w-full max-w-4xl flex-1 min-h-0 rounded-2xl overflow-hidden bg-black/70 border border-white/10 flex items-center justify-center touch-none"
      >
        <canvas
          ref={canvasRef}
          onDoubleClick={(e) => {
            if (zoomRef.current >= 2) {
              resetView();
              return;
            }
            const nextZoom = 2.5;
            const prevZoom = zoomRef.current;
            const prevPan = panRef.current;
            const rect = e.currentTarget.getBoundingClientRect();
            const fx = e.clientX - (rect.left + rect.width / 2);
            const fy = e.clientY - (rect.top + rect.height / 2);
            const ratio = nextZoom / (prevZoom || 1);
            const nextPan = clampPan(
              fx - (fx - prevPan.x) * ratio,
              fy - (fy - prevPan.y) * ratio,
              nextZoom
            );
            zoomRef.current = nextZoom;
            panRef.current = nextPan;
            setZoom(nextZoom);
            setPan(nextPan);
          }}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onTouchStart={(e) => {
            if (e.touches.length === 1 && zoomRef.current > 1) {
              dragStartRef.current = {
                x: e.touches[0].clientX,
                y: e.touches[0].clientY,
                origX: panRef.current.x,
                origY: panRef.current.y,
              };
            }
          }}
          onTouchMove={handleSingleTouchPanMove}
          onContextMenu={(e) => {
            e.preventDefault();
            triggerShield('Saving or downloading profile photos is disabled.');
          }}
          className={`w-full h-full block select-none touch-none ${
            zoom > 1 ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        />

        {(loading || !image) && !shieldReason && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/70 text-white/80 text-sm font-semibold pointer-events-none">
            {loading ? 'Loading protected photo...' : 'Photo unavailable.'}
          </div>
        )}

        {shieldReason && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-black text-white px-6 text-center">
            <ShieldAlert className="w-10 h-10 text-[#F5C518]" />
            <p className="text-sm sm:text-base font-bold">{shieldReason}</p>
            <p className="text-xs text-white/60">Return to this view to see the photo again.</p>
          </div>
        )}
      </div>

      <p className="pt-2 text-[11px] text-white/60 text-center">
        Screenshot protection active · Pinch with two fingers, double-tap, or use +/− to zoom
      </p>
    </div>
  );
}

export function MatchChatPanel({
  fixtureId,
  isLive,
  matchLabel,
  initialCount = 0,
  onCountChange,
}: MatchChatPanelProps) {
  const [participant, setParticipant] = useState<ChatParticipant | null>(() => cachedChatParticipant);
  const [authChecked, setAuthChecked] = useState<boolean>(() => cachedAuthChecked);
  const [authMode, setAuthMode] = useState<'login' | 'signup'>('login');
  const [email, setEmail] = useState<string>(() => {
    try {
      return window.localStorage.getItem(LAST_CHAT_EMAIL_KEY) || '';
    } catch {
      return '';
    }
  });
  const [displayName, setDisplayName] = useState('');
  const [pendingAvatarDataUrl, setPendingAvatarDataUrl] = useState('');
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState('');

  const [messages, setMessages] = useState<MatchChatMessage[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [messageCount, setMessageCount] = useState<number>(initialCount);
  const [canPost, setCanPost] = useState<boolean>(isLive);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [chatError, setChatError] = useState('');
  const [inspectedAvatar, setInspectedAvatar] = useState<{ name: string; avatarUrl: string } | null>(
    null
  );
  const [replyTarget, setReplyTarget] = useState<MatchChatMessage | null>(null);
  const [contextMenu, setContextMenu] = useState<{
    message: MatchChatMessage;
    x: number;
    y: number;
  } | null>(null);
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null);
  const [swipeState, setSwipeState] = useState<{ id: number; dx: number } | null>(null);

  const registerFileInputRef = useRef<HTMLInputElement | null>(null);
  const profileFileInputRef = useRef<HTMLInputElement | null>(null);
  const feedRef = useRef<HTMLDivElement | null>(null);
  const messageInputRef = useRef<HTMLInputElement | null>(null);
  const messageNodesRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const swipeStartRef = useRef<{
    id: number;
    startX: number;
    startY: number;
    locked: 'horizontal' | 'vertical' | null;
  } | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const shouldStickToBottomRef = useRef(true);

  const startReply = useCallback((msg: MatchChatMessage) => {
    if (!canPost) return;
    setReplyTarget(msg);
    setContextMenu(null);
    window.setTimeout(() => {
      messageInputRef.current?.focus();
    }, 20);
  }, [canPost]);

  const jumpToMessage = useCallback((targetId: number) => {
    const node = messageNodesRef.current.get(targetId);
    if (!node) return;
    node.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedMsgId(targetId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedMsgId(null);
      highlightTimerRef.current = null;
    }, 1500);
  }, []);

  useEffect(() => {
    if (!contextMenu && !replyTarget) return;
    const onGlobalKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (contextMenu) setContextMenu(null);
        else if (replyTarget) setReplyTarget(null);
      }
    };
    const onGlobalClick = () => {
      if (contextMenu) setContextMenu(null);
    };
    window.addEventListener('keydown', onGlobalKey);
    window.addEventListener('click', onGlobalClick);
    window.addEventListener('scroll', onGlobalClick, true);
    return () => {
      window.removeEventListener('keydown', onGlobalKey);
      window.removeEventListener('click', onGlobalClick);
      window.removeEventListener('scroll', onGlobalClick, true);
    };
  }, [contextMenu, replyTarget]);

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const updateCount = useCallback(
    (next: number) => {
      setMessageCount(next);
      onCountChange?.(next);
    },
    [onCountChange]
  );

  const scrollToBottom = useCallback(() => {
    const el = feedRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
  }, []);

  const loadMessages = useCallback(async () => {
    setLoadingMessages(true);
    setChatError('');
    try {
      const res = await fetch(`/api/public/matches/${fixtureId}/chat`, {
        credentials: 'include',
        headers: buildChatHeaders(),
        cache: 'no-store',
      });
      if (res.status === 401) {
        const data = (await res.json().catch(() => ({}))) as { count?: number; canPost?: boolean };
        if (typeof data.count === 'number') updateCount(data.count);
        if (typeof data.canPost === 'boolean') setCanPost(data.canPost);
        setParticipant(null);
        cachedChatParticipant = null;
        memoryChatToken = '';
        return;
      }
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { error?: string };
        setChatError(err.error || 'Could not load chat messages.');
        return;
      }
      const data = (await res.json()) as {
        messages: MatchChatMessage[];
        count: number;
        canPost: boolean;
      };
      setMessages(Array.isArray(data.messages) ? data.messages : []);
      updateCount(typeof data.count === 'number' ? data.count : data.messages?.length ?? 0);
      setCanPost(Boolean(data.canPost));
      window.setTimeout(scrollToBottom, 20);
    } catch {
      setChatError('Connection issue while loading Chat.');
    } finally {
      setLoadingMessages(false);
    }
  }, [fixtureId, scrollToBottom, updateCount]);

  // Check existing persistent device / email chat session on mount
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch('/api/public/chat/me', {
          credentials: 'include',
          headers: buildChatHeaders(),
          cache: 'no-store',
        });
        if (cancelled) return;
        if (res.ok) {
          const data = (await res.json()) as {
            participant: ChatParticipant | null;
            sessionToken?: string;
          };
          if (data.sessionToken) {
            memoryChatToken = data.sessionToken;
          }
          cachedChatParticipant = data.participant || null;
          cachedAuthChecked = true;
          setParticipant(cachedChatParticipant);
        }
      } catch {
        // preserve current in-memory state on transient offline hiccup
      } finally {
        if (!cancelled) {
          cachedAuthChecked = true;
          setAuthChecked(true);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load messages once signed in with email
  useEffect(() => {
    if (!authChecked || !participant) return;
    void loadMessages();
  }, [authChecked, participant, loadMessages]);

  // Sync canPost with live match status changes
  useEffect(() => {
    setCanPost(isLive);
  }, [isLive]);

  // Keep count synced from prop when not yet loaded
  useEffect(() => {
    if (!participant && typeof initialCount === 'number') {
      setMessageCount(initialCount);
    }
  }, [initialCount, participant]);

  // Real-time Server-Sent Events stream for instant multi-user chat updates
  useEffect(() => {
    if (!participant || typeof EventSource === 'undefined') return;
    let es: EventSource | null = null;
    try {
      es = new EventSource('/api/public/chat/events');
    } catch {
      return;
    }
    let hasConnectedOnce = false;

    const onConnected = () => {
      if (hasConnectedOnce) {
        void loadMessages();
      }
      hasConnectedOnce = true;
    };

    const onChat = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as { fixtureId?: number; message?: MatchChatMessage };
        if (payload.fixtureId !== fixtureId || !payload.message) return;
        const incoming = payload.message;
        setMessages((prev) => {
          if (prev.some((m) => m.id === incoming.id)) return prev;
          const next = [...prev, incoming];
          updateCount(next.length);
          return next;
        });
        if (shouldStickToBottomRef.current) {
          window.setTimeout(scrollToBottom, 20);
        }
      } catch {
        // ignore malformed event
      }
    };

    const onChatDelete = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as { fixtureId?: number; messageId?: number };
        if (payload.fixtureId !== fixtureId || !payload.messageId) return;
        const deletedId = payload.messageId;
        setReplyTarget((prev) => (prev && prev.id === deletedId ? null : prev));
        setMessages((prev) => {
          const filtered = prev.filter((m) => m.id !== deletedId);
          const next = filtered.map((m) =>
            m.replyToMessageId === deletedId && m.replyTo
              ? {
                  ...m,
                  replyTo: {
                    id: deletedId,
                    participantId: 0,
                    displayName: '',
                    avatarColor: '#64748B',
                    message: '',
                    deleted: true,
                  },
                }
              : m
          );
          updateCount(next.length);
          return next;
        });
      } catch {
        // ignore malformed event
      }
    };

    const onChatAvatar = (ev: MessageEvent) => {
      try {
        const payload = JSON.parse(ev.data) as { participantId?: number; avatarUrl?: string };
        if (!payload.participantId) return;
        const nextUrl = payload.avatarUrl || '';
        setMessages((prev) =>
          prev.map((m) =>
            m.participantId === payload.participantId ? { ...m, avatarUrl: nextUrl } : m
          )
        );
        setParticipant((prev) =>
          prev && prev.id === payload.participantId ? { ...prev, avatarUrl: nextUrl } : prev
        );
      } catch {
        // ignore malformed event
      }
    };

    es.addEventListener('connected', onConnected);
    es.addEventListener('chat', onChat);
    es.addEventListener('chat_delete', onChatDelete);
    es.addEventListener('chat_avatar', onChatAvatar);
    return () => {
      es?.removeEventListener('connected', onConnected);
      es?.removeEventListener('chat', onChat);
      es?.removeEventListener('chat_delete', onChatDelete);
      es?.removeEventListener('chat_avatar', onChatAvatar);
      es?.close();
    };
  }, [fixtureId, loadMessages, participant, scrollToBottom, updateCount]);

  const handleFeedScroll = () => {
    const el = feedRef.current;
    if (!el) return;
    shouldStickToBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
  };

  const handleRegisterAvatarPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setAuthError('');
    setAvatarBusy(true);
    try {
      const dataUrl = await prepareAvatarDataUrl(file);
      setPendingAvatarDataUrl(dataUrl);
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Could not process profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleUpdateOwnAvatar = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setChatError('');
    setAvatarBusy(true);
    try {
      const dataUrl = await prepareAvatarDataUrl(file);
      const res = await fetch('/api/public/chat/me/avatar', {
        method: 'PATCH',
        credentials: 'include',
        headers: buildChatHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ avatarDataUrl: dataUrl }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        participant?: ChatParticipant;
        error?: string;
      };
      if (!res.ok || !data.participant) {
        setChatError(data.error || 'Could not update profile picture.');
        return;
      }
      setParticipant(data.participant);
      setMessages((prev) =>
        prev.map((m) =>
          m.participantId === data.participant!.id
            ? { ...m, avatarUrl: data.participant!.avatarUrl || '' }
            : m
        )
      );
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Could not update profile picture.');
    } finally {
      setAvatarBusy(false);
    }
  };

  const switchAuthMode = (nextMode: 'login' | 'signup') => {
    setAuthMode(nextMode);
    setAuthError('');
  };

  const handleAccessSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError('');
    if (authMode === 'signup' && displayName.trim().length < 2) {
      setAuthError('Chat name must be at least 2 characters.');
      return;
    }
    setAuthBusy(true);
    try {
      const payload =
        authMode === 'signup'
          ? {
              mode: 'signup',
              email: email.trim(),
              displayName: displayName.trim(),
              ...(pendingAvatarDataUrl ? { avatarDataUrl: pendingAvatarDataUrl } : {}),
            }
          : {
              mode: 'login',
              email: email.trim(),
            };

      const res = await fetch('/api/public/chat/access', {
        method: 'POST',
        credentials: 'include',
        headers: buildChatHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => ({}))) as {
        participant?: ChatParticipant;
        sessionToken?: string;
        error?: string;
      };
      if (!res.ok || !data.participant) {
        setAuthError(
          data.error ||
            (authMode === 'signup'
              ? 'Could not create your Chat account. Please check your details.'
              : 'Could not log in to Chat. Please check your email address.')
        );
        return;
      }
      try {
        window.localStorage.setItem(LAST_CHAT_EMAIL_KEY, email.trim().toLowerCase());
      } catch {
        // ignore storage restrictions
      }
      if (data.sessionToken) {
        memoryChatToken = data.sessionToken;
      }
      cachedChatParticipant = data.participant;
      cachedAuthChecked = true;
      setParticipant(data.participant);
      setPendingAvatarDataUrl('');
    } catch {
      setAuthError('Network error. Please try again.');
    } finally {
      setAuthBusy(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch('/api/public/chat/logout', {
        method: 'POST',
        credentials: 'include',
        headers: buildChatHeaders(),
      });
    } catch {
      // best effort logout
    }
    if (participant?.email) {
      setEmail(participant.email);
      try {
        window.localStorage.setItem(LAST_CHAT_EMAIL_KEY, participant.email.trim().toLowerCase());
      } catch {
        // ignore storage restrictions
      }
    }
    memoryChatToken = '';
    cachedChatParticipant = null;
    cachedAuthChecked = true;
    avatarImageCache.clear();
    setParticipant(null);
    setAuthMode('login');
    setMessages([]);
    setInspectedAvatar(null);
    setChatError('');
  };

  const handleSend = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = draft.trim();
    if (!trimmed || sending || !canPost) return;
    setSending(true);
    setChatError('');
    try {
      const res = await fetch(`/api/public/matches/${fixtureId}/chat`, {
        method: 'POST',
        credentials: 'include',
        headers: buildChatHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({
          message: trimmed,
          ...(replyTarget ? { replyToMessageId: replyTarget.id } : {}),
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        message?: MatchChatMessage;
        error?: string;
      };
      if (res.status === 401) {
        setParticipant(null);
        cachedChatParticipant = null;
        memoryChatToken = '';
        setAuthError(data.error || 'Please sign in with your email to continue chatting.');
        return;
      }
      if (!res.ok || !data.message) {
        setChatError(data.error || 'Could not send message.');
        return;
      }
      const saved = data.message;
      setMessages((prev) => {
        if (prev.some((m) => m.id === saved.id)) return prev;
        const next = [...prev, saved];
        updateCount(next.length);
        return next;
      });
      setDraft('');
      setReplyTarget(null);
      shouldStickToBottomRef.current = true;
      window.setTimeout(scrollToBottom, 20);
    } catch {
      setChatError('Connection lost. Message was not sent.');
    } finally {
      setSending(false);
    }
  };

  const handleDelete = async (messageId: number) => {
    try {
      const res = await fetch(`/api/public/matches/${fixtureId}/chat/${messageId}`, {
        method: 'DELETE',
        credentials: 'include',
        headers: buildChatHeaders(),
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setChatError(data.error || 'Could not delete message.');
        return;
      }
      const targetId = messageId;
      setReplyTarget((prev) => (prev && prev.id === targetId ? null : prev));
      setMessages((prev) => {
        const filtered = prev.filter((m) => m.id !== targetId);
        const next = filtered.map((m) =>
          m.replyToMessageId === targetId && m.replyTo
            ? {
                ...m,
                replyTo: {
                  id: targetId,
                  participantId: 0,
                  displayName: '',
                  avatarColor: '#64748B',
                  message: '',
                  deleted: true,
                },
              }
            : m
        );
        updateCount(next.length);
        return next;
      });
    } catch {
      setChatError('Could not delete message right now.');
    }
  };

  return (
    <section className="bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1B335C] rounded-2xl overflow-hidden shadow-xs">
      {/* Header */}
      <div className="bg-slate-50 dark:bg-[#050E1E] px-4 py-3 border-b border-slate-200 dark:border-[#18315A] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <MessageSquare className="w-4 h-4 text-[#1D6FF2] dark:text-[#F5C518] shrink-0" />
          <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white tracking-wide">
            Chat
          </h2>
          {isLive && (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#FF0000] text-white text-[10px] font-extrabold tracking-wide shadow-xs">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              LIVE
            </span>
          )}
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            ({messageCount})
          </span>
        </div>

        {participant && (
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex items-center gap-2 min-w-0">
              <div className="relative shrink-0">
                <ProtectedAvatar
                  name={participant.displayName}
                  avatarColor={participant.avatarColor}
                  avatarUrl={participant.avatarUrl}
                  sizePx={28}
                  onInspect={
                    participant.avatarUrl
                      ? () =>
                          setInspectedAvatar({
                            name: participant.displayName,
                            avatarUrl: participant.avatarUrl!,
                          })
                      : undefined
                  }
                  title={participant.avatarUrl ? 'View your photo' : participant.displayName}
                />
                <button
                  type="button"
                  disabled={avatarBusy}
                  onClick={() => profileFileInputRef.current?.click()}
                  title={participant.avatarUrl ? 'Change profile photo' : 'Add profile photo'}
                  aria-label={participant.avatarUrl ? 'Change profile photo' : 'Add profile photo'}
                  className="absolute -bottom-1 -right-1 w-4 h-4 rounded-full bg-[#1D6FF2] hover:bg-[#1559C7] text-white flex items-center justify-center border border-white dark:border-[#050E1E] shadow-xs"
                >
                  <Camera className="w-2.5 h-2.5" />
                </button>
                <input
                  ref={profileFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleUpdateOwnAvatar(e)}
                  className="sr-only"
                />
              </div>
              <div className="min-w-0 hidden sm:block leading-tight">
                <p className="text-xs font-bold text-slate-900 dark:text-white truncate max-w-[170px]">
                  {participant.displayName}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] hover:border-red-500 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:text-red-600 dark:hover:text-red-400 inline-flex items-center gap-1 transition-colors"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign out
            </button>
          </div>
        )}
      </div>

      {!authChecked ? (
        <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
          Checking Chat access...
        </div>
      ) : !participant ? (
        /* Log In / Sign Up Gate */
        <div className="p-5 sm:p-7 max-w-md mx-auto space-y-4">
          <div className="text-center space-y-1.5">
            <div className="w-11 h-11 rounded-2xl bg-[#1D6FF2]/10 dark:bg-[#1D6FF2]/20 border border-[#1D6FF2]/25 mx-auto flex items-center justify-center">
              <Lock className="w-5 h-5 text-[#1D6FF2] dark:text-[#60A5FA]" />
            </div>
            <h3 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
              {authMode === 'login' ? 'Log In to Live Chat' : 'Sign Up for Live Chat'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300">
              {authMode === 'login'
                ? `Log in with your email to join and discuss ${matchLabel}.`
                : `Create your chat account to join and discuss ${matchLabel}. Your email is kept private.`}
            </p>
          </div>

          <div
            role="tablist"
            aria-label="Chat account options"
            className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B]"
          >
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'login'}
              onClick={() => switchAuthMode('login')}
              className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                authMode === 'login'
                  ? 'bg-[#1D6FF2] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Log In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={authMode === 'signup'}
              onClick={() => switchAuthMode('signup')}
              className={`min-h-[38px] rounded-lg text-xs font-bold transition-colors ${
                authMode === 'signup'
                  ? 'bg-[#1D6FF2] text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              Sign Up
            </button>
          </div>

          <form
            method="post"
            autoComplete="on"
            onSubmit={(e) => void handleAccessSubmit(e)}
            className="space-y-3"
          >
            {authMode === 'signup' && (
              <div className="flex items-center gap-3 p-2.5 rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-200 dark:border-[#1E3A6B]">
                <div className="relative w-12 h-12 rounded-full bg-[#1D6FF2]/15 dark:bg-[#1D6FF2]/25 border border-[#1D6FF2]/30 flex items-center justify-center overflow-hidden shrink-0">
                  {pendingAvatarDataUrl ? (
                    <img
                      src={pendingAvatarDataUrl}
                      alt="Selected profile preview"
                      className="w-full h-full object-cover select-none"
                      draggable={false}
                      onContextMenu={(e) => e.preventDefault()}
                    />
                  ) : (
                    <Camera className="w-5 h-5 text-[#1D6FF2] dark:text-[#60A5FA]" />
                  )}
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
                    Profile Picture{' '}
                    <span className="font-normal text-slate-500 dark:text-slate-400">(Optional)</span>
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-tight">
                    Protected against downloads &amp; screenshots.
                  </p>
                  <div className="flex items-center gap-2 pt-0.5">
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => registerFileInputRef.current?.click()}
                      className="px-2.5 py-1 rounded-lg bg-[#1D6FF2]/10 hover:bg-[#1D6FF2]/20 dark:bg-[#1D6FF2]/25 dark:hover:bg-[#1D6FF2]/35 text-[11px] font-bold text-[#1D6FF2] dark:text-[#93C5FD] transition-colors disabled:opacity-60"
                    >
                      {avatarBusy
                        ? 'Processing...'
                        : pendingAvatarDataUrl
                          ? 'Change Photo'
                          : 'Add Photo'}
                    </button>
                    {pendingAvatarDataUrl && (
                      <button
                        type="button"
                        onClick={() => setPendingAvatarDataUrl('')}
                        className="text-[11px] font-semibold text-slate-500 hover:text-red-600 dark:text-slate-400 dark:hover:text-red-400"
                      >
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                <input
                  ref={registerFileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => void handleRegisterAvatarPick(e)}
                  className="sr-only"
                />
              </div>
            )}

            <div className="space-y-1">
              <label
                htmlFor="chat-email"
                className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
              >
                Email Address
              </label>
              <div className="relative">
                <Mail className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="chat-email"
                  name="email"
                  type="email"
                  required
                  autoComplete="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="you@example.com"
                  className="w-full min-h-[42px] pl-9 pr-3 rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-300 dark:border-[#1E3A6B] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#1D6FF2]"
                />
              </div>
            </div>

            {authMode === 'signup' && (
              <div className="space-y-1">
                <label
                  htmlFor="chat-display-name"
                  className="block text-xs font-semibold text-slate-700 dark:text-slate-200"
                >
                  Chat Name
                </label>
                <input
                  id="chat-display-name"
                  name="nickname"
                  type="text"
                  required
                  minLength={2}
                  maxLength={40}
                  autoComplete="nickname"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="How your name appears in Chat"
                  className="w-full min-h-[42px] px-3 rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-300 dark:border-[#1E3A6B] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#1D6FF2]"
                />
              </div>
            )}

            {authError && (
              <p className="text-xs font-semibold text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/70 rounded-lg px-3 py-2">
                {authError}
              </p>
            )}

            <button
              type="submit"
              disabled={authBusy || avatarBusy}
              className="w-full min-h-[44px] rounded-xl bg-[#1D6FF2] hover:bg-[#1559C7] text-white text-sm font-bold transition-colors disabled:opacity-60"
            >
              {authMode === 'signup'
                ? authBusy
                  ? 'Creating account...'
                  : 'Sign Up'
                : authBusy
                  ? 'Logging in...'
                  : 'Log In'}
            </button>

            <p className="text-center text-xs text-slate-500 dark:text-slate-400 pt-1">
              {authMode === 'login' ? (
                <>
                  New to Live Chat?{' '}
                  <button
                    type="button"
                    onClick={() => switchAuthMode('signup')}
                    className="font-bold text-[#1D6FF2] dark:text-[#60A5FA] hover:underline"
                  >
                    Sign Up
                  </button>
                </>
              ) : (
                <>
                  Already have an account?{' '}
                  <button
                    type="button"
                    onClick={() => switchAuthMode('login')}
                    className="font-bold text-[#1D6FF2] dark:text-[#60A5FA] hover:underline"
                  >
                    Log In
                  </button>
                </>
              )}
            </p>
          </form>
        </div>
      ) : (
        /* Live Discussion Feed */
        <div className="flex flex-col">
          <div
            ref={feedRef}
            onScroll={handleFeedScroll}
            className="h-[340px] sm:h-[380px] overflow-y-auto p-4 space-y-3 bg-slate-50/70 dark:bg-[#08162E]"
          >
            {loadingMessages && messages.length === 0 ? (
              <p className="text-center text-xs text-slate-500 dark:text-slate-400 py-8">
                Loading messages...
              </p>
            ) : messages.length === 0 ? (
              <div className="py-12 text-center space-y-1.5">
                <MessageSquare className="w-8 h-8 text-slate-400 mx-auto opacity-60" />
                <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                  No messages yet
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {canPost
                    ? 'Be the first supporter to share your thoughts on the match!'
                    : 'No fan comments were posted during this match.'}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const isMine = msg.participantId === participant.id;
                const isSwiping = swipeState?.id === msg.id;
                const swipeOffset = isSwiping ? swipeState.dx : 0;
                const isHighlighted = highlightedMsgId === msg.id;
                const quoted = msg.replyTo;
                const quotedName = quoted?.deleted
                  ? ''
                  : quoted && quoted.participantId === participant.id
                    ? 'You'
                    : quoted?.displayName || '';

                return (
                  <div
                    key={msg.id}
                    ref={(el) => {
                      if (el) messageNodesRef.current.set(msg.id, el);
                      else messageNodesRef.current.delete(msg.id);
                    }}
                    className={`group relative flex items-end gap-2 rounded-xl transition-colors duration-300 ${
                      isMine ? 'justify-end' : 'justify-start'
                    } ${isHighlighted ? 'bg-[#F5C518]/20 dark:bg-[#F5C518]/15 p-1 -m-1' : ''}`}
                    onTouchStart={(e) => {
                      if (!canPost || e.touches.length !== 1) return;
                      swipeStartRef.current = {
                        id: msg.id,
                        startX: e.touches[0].clientX,
                        startY: e.touches[0].clientY,
                        locked: null,
                      };
                    }}
                    onTouchMove={(e) => {
                      const s = swipeStartRef.current;
                      if (!s || s.id !== msg.id || e.touches.length !== 1) return;
                      const dx = e.touches[0].clientX - s.startX;
                      const dy = e.touches[0].clientY - s.startY;
                      if (!s.locked) {
                        if (Math.abs(dy) > 10 && Math.abs(dy) > Math.abs(dx)) {
                          s.locked = 'vertical';
                          swipeStartRef.current = null;
                          setSwipeState(null);
                          return;
                        }
                        if (dx > 10 && Math.abs(dx) > Math.abs(dy)) {
                          s.locked = 'horizontal';
                        } else {
                          return;
                        }
                      }
                      if (s.locked === 'horizontal') {
                        const clamped = Math.max(0, Math.min(72, dx));
                        setSwipeState({ id: msg.id, dx: clamped });
                      }
                    }}
                    onTouchEnd={() => {
                      const s = swipeStartRef.current;
                      if (s && s.id === msg.id && s.locked === 'horizontal' && swipeOffset >= 52) {
                        startReply(msg);
                      }
                      swipeStartRef.current = null;
                      setSwipeState(null);
                    }}
                    onTouchCancel={() => {
                      swipeStartRef.current = null;
                      setSwipeState(null);
                    }}
                  >
                    {/* Swipe-right Reply reveal indicator */}
                    {swipeOffset > 8 && (
                      <div
                        className="absolute left-1 top-1/2 -translate-y-1/2 w-8 h-8 rounded-full bg-[#1D6FF2]/15 dark:bg-[#F5C518]/20 text-[#1D6FF2] dark:text-[#F5C518] flex items-center justify-center pointer-events-none transition-transform"
                        style={{
                          opacity: Math.min(1, swipeOffset / 52),
                          transform: `translateY(-50%) scale(${Math.min(1.08, 0.7 + (swipeOffset / 52) * 0.35)})`,
                        }}
                      >
                        <Reply className="w-4 h-4" />
                      </div>
                    )}

                    <div
                      style={{
                        transform: swipeOffset > 0 ? `translateX(${swipeOffset}px)` : undefined,
                      }}
                      className={`flex items-end gap-2 max-w-full ${isMine ? 'flex-row-reverse' : 'flex-row'} ${
                        isSwiping ? 'transition-none' : 'transition-transform duration-150'
                      }`}
                    >
                      {!isMine && (
                        <div className="mb-0.5 shrink-0">
                          <ProtectedAvatar
                            name={msg.displayName}
                            avatarColor={msg.avatarColor}
                            avatarUrl={msg.avatarUrl}
                            sizePx={28}
                            onInspect={
                              msg.avatarUrl
                                ? () =>
                                    setInspectedAvatar({
                                      name: msg.displayName,
                                      avatarUrl: msg.avatarUrl!,
                                    })
                                : undefined
                            }
                            title={msg.avatarUrl ? `Tap to zoom ${msg.displayName}'s photo` : msg.displayName}
                          />
                        </div>
                      )}

                      <div
                        onContextMenu={(e) => {
                          if (!canPost && !isMine) return;
                          e.preventDefault();
                          e.stopPropagation();
                          const menuWidth = 152;
                          const menuHeight = canPost && isMine ? 88 : 48;
                          const x = Math.min(window.innerWidth - menuWidth - 8, Math.max(8, e.clientX));
                          const y = Math.min(window.innerHeight - menuHeight - 8, Math.max(8, e.clientY));
                          setContextMenu({ message: msg, x, y });
                        }}
                        className={`max-w-[82%] sm:max-w-[74%] rounded-2xl px-3.5 py-2 shadow-xs select-text ${
                          isMine
                            ? 'bg-[#1D6FF2] text-white rounded-br-sm'
                            : 'bg-white dark:bg-[#10254A] text-slate-900 dark:text-white border border-slate-200 dark:border-[#1E3A6B] rounded-bl-sm'
                        }`}
                      >
                        <div
                          className={`flex items-center gap-2 mb-0.5 ${
                            isMine ? 'justify-end text-blue-100' : 'text-slate-500 dark:text-slate-400'
                          }`}
                        >
                          <span
                            className={`text-[11px] font-bold truncate ${
                              isMine ? 'text-white' : 'text-[#1D6FF2] dark:text-[#F5C518]'
                            }`}
                          >
                            {isMine ? 'You' : msg.displayName}
                          </span>
                          <span className="text-[10px] font-mono-tabular shrink-0">
                            {formatMessageTime(msg.createdAt)}
                          </span>
                          {isMine && (
                            <button
                              type="button"
                              onClick={() => void handleDelete(msg.id)}
                              aria-label="Delete message"
                              title="Delete message"
                              className="text-blue-100 hover:text-white transition-colors ml-0.5"
                            >
                              <Trash2 className="w-3 h-3" />
                            </button>
                          )}
                        </div>

                        {/* WhatsApp-style quoted reply box */}
                        {quoted && (
                          <button
                            type="button"
                            disabled={quoted.deleted}
                            onClick={() => {
                              if (!quoted.deleted) jumpToMessage(quoted.id);
                            }}
                            style={{
                              borderLeftColor: quoted.deleted
                                ? '#94A3B8'
                                : isMine
                                  ? '#F5C518'
                                  : quoted.avatarColor || '#1D6FF2',
                            }}
                            className={`w-full text-left mb-1.5 px-2.5 py-1.5 rounded-lg border-l-4 transition-colors ${
                              isMine
                                ? 'bg-black/20 hover:bg-black/25 text-white/95'
                                : 'bg-slate-100 dark:bg-[#071428] hover:bg-slate-200/70 dark:hover:bg-[#0A1E3D] text-slate-700 dark:text-slate-200'
                            } ${quoted.deleted ? 'cursor-default opacity-80' : 'cursor-pointer'}`}
                          >
                            {quoted.deleted ? (
                              <p className="text-[11px] italic opacity-80">
                                Original message was deleted
                              </p>
                            ) : (
                              <>
                                <p
                                  className="text-[11px] font-bold truncate"
                                  style={{
                                    color: isMine ? '#F5C518' : quoted.avatarColor || '#1D6FF2',
                                  }}
                                >
                                  {quotedName}
                                </p>
                                <p className="text-[11px] opacity-85 line-clamp-2 break-words">
                                  {quoted.message}
                                </p>
                              </>
                            )}
                          </button>
                        )}

                        <p className="text-xs sm:text-sm leading-snug whitespace-pre-wrap break-words">
                          {msg.message}
                        </p>
                      </div>

                      {canPost && (
                        <button
                          type="button"
                          onClick={() => startReply(msg)}
                          aria-label={`Reply to ${isMine ? 'your message' : msg.displayName}`}
                          title="Reply"
                          className="hidden sm:inline-flex mb-1 w-7 h-7 rounded-full items-center justify-center text-slate-400 hover:text-[#1D6FF2] dark:hover:text-[#F5C518] hover:bg-slate-200/70 dark:hover:bg-[#16305A] opacity-0 group-hover:opacity-100 focus:opacity-100 transition-all shrink-0"
                        >
                          <Reply className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {chatError && (
            <div className="px-4 py-2 bg-red-50 dark:bg-red-950/60 border-t border-red-200 dark:border-red-800/70 text-xs font-semibold text-red-600 dark:text-red-400">
              {chatError}
            </div>
          )}

          {canPost ? (
            <div className="bg-white dark:bg-[#0E2242] border-t border-slate-200 dark:border-[#18315A]">
              {replyTarget && (
                <div className="px-3 pt-2.5 flex items-center gap-2">
                  <div
                    style={{ borderLeftColor: replyTarget.avatarColor || '#1D6FF2' }}
                    className="flex-1 min-w-0 bg-slate-100 dark:bg-[#071428] border-l-4 rounded-lg px-3 py-1.5"
                  >
                    <p
                      className="text-[11px] font-bold truncate"
                      style={{ color: replyTarget.avatarColor || '#1D6FF2' }}
                    >
                      Replying to {replyTarget.participantId === participant.id ? 'You' : replyTarget.displayName}
                    </p>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">
                      {replyTarget.message}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setReplyTarget(null)}
                    aria-label="Cancel reply"
                    className="w-8 h-8 rounded-full flex items-center justify-center text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-[#16305A] shrink-0"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              )}

              <form onSubmit={(e) => void handleSend(e)} className="p-3 flex items-center gap-2">
                <input
                  ref={messageInputRef}
                  type="text"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  maxLength={400}
                  placeholder={
                    replyTarget ? 'Write a reply...' : 'Write a message about the match...'
                  }
                  aria-label="Chat message"
                  className="flex-1 min-h-[42px] px-3.5 rounded-xl bg-slate-50 dark:bg-[#071428] border border-slate-300 dark:border-[#1E3A6B] text-sm text-slate-900 dark:text-white focus:outline-none focus:border-[#1D6FF2]"
                />
                <button
                  type="submit"
                  disabled={sending || !draft.trim()}
                  className="min-h-[42px] px-4 rounded-xl bg-[#1D6FF2] hover:bg-[#1559C7] text-white text-xs sm:text-sm font-bold inline-flex items-center gap-1.5 shrink-0 transition-colors disabled:opacity-50"
                >
                  <Send className="w-4 h-4" />
                  <span>Send</span>
                </button>
              </form>
            </div>
          ) : (
            <div className="px-4 py-3 bg-white dark:bg-[#0E2242] border-t border-slate-200 dark:border-[#18315A] text-center text-xs font-semibold text-slate-500 dark:text-slate-400">
              Chat posting has closed now that this match is finished.
            </div>
          )}
        </div>
      )}

      {/* Right-click context menu for replying / deleting */}
      {contextMenu && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          style={{ left: contextMenu.x, top: contextMenu.y }}
          className="fixed z-[140] w-[152px] rounded-xl bg-white dark:bg-[#0E2242] border border-slate-200 dark:border-[#1E3A6B] shadow-xl py-1 overflow-hidden"
        >
          {canPost && (
            <button
              type="button"
              role="menuitem"
              onClick={() => startReply(contextMenu.message)}
              className="w-full px-3.5 py-2 text-left text-xs font-bold text-slate-800 dark:text-white hover:bg-slate-100 dark:hover:bg-[#16305A] flex items-center gap-2"
            >
              <Reply className="w-3.5 h-3.5 text-[#1D6FF2] dark:text-[#F5C518]" />
              Reply
            </button>
          )}
          {participant && contextMenu.message.participantId === participant.id && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                const targetId = contextMenu.message.id;
                setContextMenu(null);
                void handleDelete(targetId);
              }}
              className="w-full px-3.5 py-2 text-left text-xs font-bold text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/50 flex items-center gap-2"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Delete
            </button>
          )}
        </div>
      )}

      <ProtectedAvatarViewerModal
        open={Boolean(inspectedAvatar)}
        name={inspectedAvatar?.name || ''}
        avatarUrl={inspectedAvatar?.avatarUrl || ''}
        onClose={() => setInspectedAvatar(null)}
      />
    </section>
  );
}

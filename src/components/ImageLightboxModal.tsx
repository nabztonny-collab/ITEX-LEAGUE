import { useEffect, useRef, useState } from 'react';
import { Minus, Plus, RotateCcw, X } from 'lucide-react';

interface ImageLightboxModalProps {
  open: boolean;
  src: string;
  alt: string;
  caption?: string;
  onClose: () => void;
}

const MIN_ZOOM = 1;
const MAX_ZOOM = 5;
const ZOOM_STEP = 0.5;

function getTouchDistance(t1: Touch, t2: Touch): number {
  return Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);
}

export function ImageLightboxModal({
  open,
  src,
  alt,
  caption,
  onClose,
}: ImageLightboxModalProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [interacting, setInteracting] = useState(false);

  const zoomRef = useRef(1);
  const panRef = useRef({ x: 0, y: 0 });
  const dragStartRef = useRef<{ x: number; y: number; origX: number; origY: number } | null>(null);
  const mouseDraggingRef = useRef(false);
  const pinchStartRef = useRef<{
    dist: number;
    zoom: number;
    panX: number;
    panY: number;
    midX: number;
    midY: number;
  } | null>(null);
  const suppressClickRef = useRef(false);

  zoomRef.current = zoom;
  panRef.current = pan;

  const clampPan = (rawX: number, rawY: number, targetZoom: number) => {
    if (targetZoom <= 1) return { x: 0, y: 0 };
    const viewportEl = viewportRef.current;
    const imgEl = imgRef.current;
    if (!viewportEl) return { x: rawX, y: rawY };
    const viewRect = viewportEl.getBoundingClientRect();
    const baseW = imgEl?.offsetWidth || viewRect.width;
    const baseH = imgEl?.offsetHeight || viewRect.height;
    const maxX = Math.max(0, (baseW * targetZoom - viewRect.width) / 2);
    const maxY = Math.max(0, (baseH * targetZoom - viewRect.height) / 2);
    return {
      x: Math.max(-maxX, Math.min(maxX, rawX)),
      y: Math.max(-maxY, Math.min(maxY, rawY)),
    };
  };

  /**
   * Zooms while keeping the exact image pixel beneath (clientX, clientY) anchored under the cursor/tap.
   */
  const zoomToPoint = (targetZoom: number, clientX?: number, clientY?: number) => {
    const prevZoom = zoomRef.current;
    const prevPan = panRef.current;
    const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, targetZoom));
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

    const viewportEl = viewportRef.current;
    if (viewportEl && typeof clientX === 'number' && typeof clientY === 'number') {
      const rect = viewportEl.getBoundingClientRect();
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

  useEffect(() => {
    if (!open) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    dragStartRef.current = null;
    mouseDraggingRef.current = false;
    pinchStartRef.current = null;
    suppressClickRef.current = false;
    setInteracting(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        zoomToPoint(zoomRef.current + ZOOM_STEP);
      } else if (e.key === '-') {
        zoomToPoint(zoomRef.current - ZOOM_STEP);
      } else if (e.key === '0') {
        zoomToPoint(1);
      }
    };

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

    const onNativeWheel = (e: WheelEvent) => {
      e.preventDefault();
      // Support both notched mouse wheels and smooth trackpad pinch (ctrlKey + small deltaY).
      const clampedDelta = Math.max(-180, Math.min(180, e.deltaY));
      const sensitivity = e.ctrlKey ? 0.01 : 0.0028;
      const factor = Math.exp(-clampedDelta * sensitivity);
      zoomToPoint(zoomRef.current * factor, e.clientX, e.clientY);
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!mouseDraggingRef.current || !dragStartRef.current || zoomRef.current <= 1) return;
      const dx = e.clientX - dragStartRef.current.x;
      const dy = e.clientY - dragStartRef.current.y;
      if (Math.hypot(dx, dy) > 5) {
        suppressClickRef.current = true;
      }
      const nextPan = clampPan(
        dragStartRef.current.origX + dx,
        dragStartRef.current.origY + dy,
        zoomRef.current
      );
      panRef.current = nextPan;
      setPan(nextPan);
    };

    const onMouseUp = () => {
      if (!mouseDraggingRef.current) return;
      mouseDraggingRef.current = false;
      dragStartRef.current = null;
      setInteracting(false);
      if (suppressClickRef.current) {
        window.setTimeout(() => {
          suppressClickRef.current = false;
        }, 120);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        suppressClickRef.current = true;
        dragStartRef.current = null;
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (dist <= 0) return;
        const { midX, midY } = getMidOffset(e.touches[0], e.touches[1]);
        setInteracting(true);
        pinchStartRef.current = {
          dist,
          zoom: zoomRef.current,
          panX: panRef.current.x,
          panY: panRef.current.y,
          midX,
          midY,
        };
      } else if (e.touches.length === 1 && zoomRef.current > 1) {
        setInteracting(true);
        dragStartRef.current = {
          x: e.touches[0].clientX,
          y: e.touches[0].clientY,
          origX: panRef.current.x,
          origY: panRef.current.y,
        };
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartRef.current) {
        e.preventDefault();
        suppressClickRef.current = true;
        const pinch = pinchStartRef.current;
        const dist = getTouchDistance(e.touches[0], e.touches[1]);
        if (dist <= 0 || pinch.dist <= 0) return;
        const rawZoom = pinch.zoom * (dist / pinch.dist);
        const clampedZoom = Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, rawZoom));
        const nextZoom = clampedZoom <= 1.02 ? 1 : Number(clampedZoom.toFixed(3));
        const { midX, midY } = getMidOffset(e.touches[0], e.touches[1]);
        const scaleRatio = nextZoom / (pinch.zoom || 1);
        const rawPanX = midX - (pinch.midX - pinch.panX) * scaleRatio;
        const rawPanY = midY - (pinch.midY - pinch.panY) * scaleRatio;
        const nextPan = clampPan(rawPanX, rawPanY, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
      } else if (e.touches.length === 1 && dragStartRef.current && zoomRef.current > 1) {
        e.preventDefault();
        const dx = e.touches[0].clientX - dragStartRef.current.x;
        const dy = e.touches[0].clientY - dragStartRef.current.y;
        if (Math.hypot(dx, dy) > 6) {
          suppressClickRef.current = true;
        }
        const nextPan = clampPan(
          dragStartRef.current.origX + dx,
          dragStartRef.current.origY + dy,
          zoomRef.current
        );
        panRef.current = nextPan;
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
        setInteracting(false);
        if (suppressClickRef.current) {
          window.setTimeout(() => {
            suppressClickRef.current = false;
          }, 220);
        }
      }
    };

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    viewportEl?.addEventListener('wheel', onNativeWheel, { passive: false });
    viewportEl?.addEventListener('touchstart', onTouchStart, { passive: false });
    viewportEl?.addEventListener('touchmove', onTouchMove, { passive: false });
    viewportEl?.addEventListener('touchend', onTouchEnd);
    viewportEl?.addEventListener('touchcancel', onTouchEnd);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      viewportEl?.removeEventListener('wheel', onNativeWheel);
      viewportEl?.removeEventListener('touchstart', onTouchStart);
      viewportEl?.removeEventListener('touchmove', onTouchMove);
      viewportEl?.removeEventListener('touchend', onTouchEnd);
      viewportEl?.removeEventListener('touchcancel', onTouchEnd);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, onClose]);

  if (!open || !src) return null;

  const zoomIn = () => zoomToPoint(zoomRef.current + ZOOM_STEP);
  const zoomOut = () => zoomToPoint(zoomRef.current - ZOOM_STEP);
  const resetZoom = () => zoomToPoint(1);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={alt || 'Image viewer'}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      className="fixed inset-0 z-[120] bg-black/92 backdrop-blur-sm flex flex-col items-center justify-center p-3 sm:p-6"
    >
      {/* Controls bar */}
      <div className="w-full max-w-4xl flex items-center justify-between gap-2 pb-3 text-white">
        <div className="min-w-0">
          <p className="text-sm font-semibold truncate">{caption || alt}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={zoomOut}
            disabled={zoom <= MIN_ZOOM}
            aria-label="Zoom out"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Minus className="w-4 h-4" />
          </button>
          <span className="font-mono-tabular text-xs font-bold min-w-[44px] text-center select-none">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={zoomIn}
            disabled={zoom >= MAX_ZOOM}
            aria-label="Zoom in"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <Plus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={resetZoom}
            disabled={zoom === 1 && pan.x === 0 && pan.y === 0}
            aria-label="Reset zoom"
            className="w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 disabled:opacity-40 flex items-center justify-center transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close image viewer"
            className="w-9 h-9 rounded-full bg-white/15 hover:bg-red-500/80 flex items-center justify-center transition-colors ml-1"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Focal-point pinch, cursor-zoom & pan viewport */}
      <div
        ref={viewportRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="w-full max-w-5xl flex-1 min-h-0 overflow-hidden flex items-center justify-center rounded-2xl touch-none"
      >
        <img
          ref={imgRef}
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          draggable={false}
          onMouseDown={(e) => {
            if (e.button !== 0 || zoomRef.current <= 1) return;
            e.preventDefault();
            mouseDraggingRef.current = true;
            setInteracting(true);
            dragStartRef.current = {
              x: e.clientX,
              y: e.clientY,
              origX: panRef.current.x,
              origY: panRef.current.y,
            };
          }}
          onClick={(e) => {
            e.stopPropagation();
            if (suppressClickRef.current) return;
            const currentZoom = zoomRef.current;
            const nextZoom = currentZoom < 2 ? 2.25 : currentZoom < 3.25 ? 3.5 : 1;
            zoomToPoint(nextZoom, e.clientX, e.clientY);
          }}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            cursor: zoom > 1 ? (interacting ? 'grabbing' : 'grab') : 'zoom-in',
          }}
          className={`max-w-full max-h-[80vh] object-contain select-none rounded-lg ${
            interacting ? 'transition-none' : 'transition-transform duration-150 ease-out'
          }`}
        />
      </div>
      <p className="pt-2 text-[11px] text-white/60 select-none text-center">
        Scroll, click, or pinch any spot to zoom right into it · Drag to pan · Esc to close
      </p>
    </div>
  );
}

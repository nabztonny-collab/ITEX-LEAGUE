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
const MAX_ZOOM = 4;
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
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [interacting, setInteracting] = useState(false);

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
  const suppressClickRef = useRef(false);

  zoomRef.current = zoom;
  panRef.current = pan;

  const clampPan = (rawX: number, rawY: number, targetZoom: number) => {
    if (targetZoom <= 1) return { x: 0, y: 0 };
    const rect = viewportRef.current?.getBoundingClientRect();
    const maxX = rect ? (rect.width * (targetZoom - 1)) / 2 : 300 * (targetZoom - 1);
    const maxY = rect ? (rect.height * (targetZoom - 1)) / 2 : 300 * (targetZoom - 1);
    return {
      x: Math.max(-maxX, Math.min(maxX, rawX)),
      y: Math.max(-maxY, Math.min(maxY, rawY)),
    };
  };

  useEffect(() => {
    if (!open) return;
    setZoom(1);
    setPan({ x: 0, y: 0 });
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    dragStartRef.current = null;
    pinchStartRef.current = null;
    suppressClickRef.current = false;
    setInteracting(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        const nextZoom = Math.min(MAX_ZOOM, Number((zoomRef.current + ZOOM_STEP).toFixed(2)));
        const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
      } else if (e.key === '-') {
        const nextZoom = Math.max(MIN_ZOOM, Number((zoomRef.current - ZOOM_STEP).toFixed(2)));
        const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
        zoomRef.current = nextZoom;
        panRef.current = nextPan;
        setZoom(nextZoom);
        setPan(nextPan);
      } else if (e.key === '0') {
        zoomRef.current = 1;
        panRef.current = { x: 0, y: 0 };
        setZoom(1);
        setPan({ x: 0, y: 0 });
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
      const nextZoom =
        e.deltaY < 0
          ? Math.min(MAX_ZOOM, Number((zoomRef.current + ZOOM_STEP).toFixed(2)))
          : Math.max(MIN_ZOOM, Number((zoomRef.current - ZOOM_STEP).toFixed(2)));
      const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
      zoomRef.current = nextZoom;
      panRef.current = nextPan;
      setZoom(nextZoom);
      setPan(nextPan);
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
        const rawPanX = (pinch.panX - pinch.midX) * scaleRatio + midX;
        const rawPanY = (pinch.panY - pinch.midY) * scaleRatio + midY;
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
    viewportEl?.addEventListener('wheel', onNativeWheel, { passive: false });
    viewportEl?.addEventListener('touchstart', onTouchStart, { passive: false });
    viewportEl?.addEventListener('touchmove', onTouchMove, { passive: false });
    viewportEl?.addEventListener('touchend', onTouchEnd);
    viewportEl?.addEventListener('touchcancel', onTouchEnd);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
      viewportEl?.removeEventListener('wheel', onNativeWheel);
      viewportEl?.removeEventListener('touchstart', onTouchStart);
      viewportEl?.removeEventListener('touchmove', onTouchMove);
      viewportEl?.removeEventListener('touchend', onTouchEnd);
      viewportEl?.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [open, onClose]);

  if (!open || !src) return null;

  const zoomIn = () => {
    const nextZoom = Math.min(MAX_ZOOM, Number((zoomRef.current + ZOOM_STEP).toFixed(2)));
    const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  };
  const zoomOut = () => {
    const nextZoom = Math.max(MIN_ZOOM, Number((zoomRef.current - ZOOM_STEP).toFixed(2)));
    const nextPan = clampPan(panRef.current.x, panRef.current.y, nextZoom);
    zoomRef.current = nextZoom;
    panRef.current = nextPan;
    setZoom(nextZoom);
    setPan(nextPan);
  };
  const resetZoom = () => {
    zoomRef.current = 1;
    panRef.current = { x: 0, y: 0 };
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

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

      {/* Pinch & pan zoom viewport */}
      <div
        ref={viewportRef}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
        className="w-full max-w-5xl flex-1 min-h-0 overflow-hidden flex items-center justify-center rounded-2xl touch-none"
      >
        <img
          src={src}
          alt={alt}
          referrerPolicy="no-referrer"
          draggable={false}
          onClick={(e) => {
            e.stopPropagation();
            if (interacting || suppressClickRef.current) return;
            const currentZoom = zoomRef.current;
            const nextZoom = currentZoom < 2 ? 2 : currentZoom < 3 ? 3 : 1;
            const nextPan = nextZoom === 1 ? { x: 0, y: 0 } : clampPan(panRef.current.x, panRef.current.y, nextZoom);
            zoomRef.current = nextZoom;
            panRef.current = nextPan;
            setZoom(nextZoom);
            setPan(nextPan);
          }}
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: 'center center',
            cursor: zoom > 1 ? 'grab' : 'zoom-in',
          }}
          className={`max-w-full max-h-[80vh] object-contain select-none rounded-lg ${
            interacting ? 'transition-none' : 'transition-transform duration-150'
          }`}
        />
      </div>
      <p className="pt-2 text-[11px] text-white/60 select-none text-center">
        Pinch with two fingers, tap image, or scroll to zoom · Esc to close
      </p>
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import { Check, Crop, RotateCcw, X, ZoomIn } from 'lucide-react';

interface ImageCropModalProps {
  file: File | null;
  aspectRatio?: number; // e.g. 1 (square), 16/9, 4/3, or undefined for free/square default
  title?: string;
  onCancel: () => void;
  onComplete: (croppedBlob: Blob, fileName: string) => void;
}

const ASPECT_OPTIONS: Array<{ label: string; value: number }> = [
  { label: '1:1 Square', value: 1 },
  { label: '4:3 Portrait', value: 4 / 3 },
  { label: '16:9 Wide', value: 16 / 9 },
];

export function ImageCropModal({
  file,
  aspectRatio = 1,
  title = 'Crop & Resize Image',
  onCancel,
  onComplete,
}: ImageCropModalProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);
  const draggingRef = useRef(false);
  const pinchStartRef = useRef<{ dist: number; zoom: number } | null>(null);
  const dragStartRef = useRef<{ x: number; y: number; offsetX: number; offsetY: number }>({
    x: 0,
    y: 0,
    offsetX: 0,
    offsetY: 0,
  });

  const [imgLoaded, setImgLoaded] = useState(false);
  const [selectedAspect, setSelectedAspect] = useState(aspectRatio);
  const [zoom, setZoom] = useState(1);
  const zoomRef = useRef(1);
  zoomRef.current = zoom;
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [outputMime, setOutputMime] = useState<'image/png' | 'image/jpeg'>('image/jpeg');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSelectedAspect(aspectRatio);
    setZoom(1);
    zoomRef.current = 1;
    setOffset({ x: 0, y: 0 });
    pinchStartRef.current = null;
    if (!file) {
      setImgLoaded(false);
      return;
    }
    setOutputMime(file.type === 'image/png' || file.type === 'image/webp' ? 'image/png' : 'image/jpeg');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      setImgLoaded(true);
    };
    img.src = url;
    return () => {
      URL.revokeObjectURL(url);
      imgRef.current = null;
    };
  }, [file, aspectRatio]);

  useEffect(() => {
    if (!file || !imgLoaded) return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const getDist = (t1: Touch, t2: Touch) =>
      Math.hypot(t2.clientX - t1.clientX, t2.clientY - t1.clientY);

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        draggingRef.current = false;
        const dist = getDist(e.touches[0], e.touches[1]);
        if (dist > 0) {
          pinchStartRef.current = { dist, zoom: zoomRef.current };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartRef.current) {
        e.preventDefault();
        const dist = getDist(e.touches[0], e.touches[1]);
        if (dist <= 0 || pinchStartRef.current.dist <= 0) return;
        const nextZoom = Math.max(
          1,
          Math.min(3, Number((pinchStartRef.current.zoom * (dist / pinchStartRef.current.dist)).toFixed(2)))
        );
        zoomRef.current = nextZoom;
        setZoom(nextZoom);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
    };

    canvas.addEventListener('touchstart', onTouchStart, { passive: false });
    canvas.addEventListener('touchmove', onTouchMove, { passive: false });
    canvas.addEventListener('touchend', onTouchEnd);
    canvas.addEventListener('touchcancel', onTouchEnd);

    return () => {
      canvas.removeEventListener('touchstart', onTouchStart);
      canvas.removeEventListener('touchmove', onTouchMove);
      canvas.removeEventListener('touchend', onTouchEnd);
      canvas.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [file, imgLoaded]);

  // Canvas dimensions matching selected aspect ratio cleanly
  const canvasWidth = 360;
  const canvasHeight = Math.round(canvasWidth / selectedAspect);

  useEffect(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img || !imgLoaded) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    canvas.width = canvasWidth;
    canvas.height = canvasHeight;

    ctx.clearRect(0, 0, canvasWidth, canvasHeight);
    ctx.fillStyle = '#071428';
    ctx.fillRect(0, 0, canvasWidth, canvasHeight);

    const baseScale = Math.max(canvasWidth / img.width, canvasHeight / img.height);
    const drawW = img.width * baseScale * zoom;
    const drawH = img.height * baseScale * zoom;
    const drawX = (canvasWidth - drawW) / 2 + offset.x;
    const drawY = (canvasHeight - drawH) / 2 + offset.y;

    ctx.drawImage(img, drawX, drawY, drawW, drawH);

    // Subtle rule-of-thirds guide lines
    ctx.strokeStyle = 'rgba(245, 197, 24, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(canvasWidth / 3, 0);
    ctx.lineTo(canvasWidth / 3, canvasHeight);
    ctx.moveTo((canvasWidth * 2) / 3, 0);
    ctx.lineTo((canvasWidth * 2) / 3, canvasHeight);
    ctx.moveTo(0, canvasHeight / 3);
    ctx.lineTo(canvasWidth, canvasHeight / 3);
    ctx.moveTo(0, (canvasHeight * 2) / 3);
    ctx.lineTo(canvasWidth, (canvasHeight * 2) / 3);
    ctx.stroke();
  }, [imgLoaded, zoom, offset, canvasWidth, canvasHeight]);

  if (!file) return null;

  const handleConfirm = async () => {
    const img = imgRef.current;
    if (!img) return;
    setBusy(true);
    try {
      const targetWidth = selectedAspect >= 1.5 ? 1280 : 720;
      const targetHeight = Math.round(targetWidth / selectedAspect);
      const outCanvas = document.createElement('canvas');
      outCanvas.width = targetWidth;
      outCanvas.height = targetHeight;
      const ctx = outCanvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const ratioMultiplier = targetWidth / canvasWidth;
      const baseScale = Math.max(canvasWidth / img.width, canvasHeight / img.height);
      const drawW = img.width * baseScale * zoom * ratioMultiplier;
      const drawH = img.height * baseScale * zoom * ratioMultiplier;
      const drawX = (targetWidth - drawW) / 2 + offset.x * ratioMultiplier;
      const drawY = (targetHeight - drawH) / 2 + offset.y * ratioMultiplier;

      if (outputMime === 'image/jpeg') {
        ctx.fillStyle = '#071428';
        ctx.fillRect(0, 0, targetWidth, targetHeight);
      }
      ctx.drawImage(img, drawX, drawY, drawW, drawH);

      const blob = await new Promise<Blob>((resolve, reject) => {
        outCanvas.toBlob(
          (b) => (b ? resolve(b) : reject(new Error('Failed to export cropped image.'))),
          outputMime,
          outputMime === 'image/jpeg' ? 0.9 : undefined
        );
      });

      const baseName = file.name.replace(/\.[^.]+$/, '') || 'cropped';
      const ext = outputMime === 'image/png' ? 'png' : 'jpg';
      onComplete(blob, `${baseName}-crop.${ext}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[80] bg-black/80 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="w-full max-w-lg bg-[#0E2242] border border-[#1E3A6B] rounded-2xl overflow-hidden shadow-2xl">
        <div className="px-5 py-3.5 border-b border-[#1B335C] flex items-center justify-between">
          <div className="flex items-center gap-2">
            <Crop className="w-4 h-4 text-[#F5C518]" />
            <h3 className="font-display text-lg font-bold text-white">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-lg text-slate-300 hover:bg-[#15315E]"
            aria-label="Close cropper"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {/* Aspect Ratio Switcher */}
          <div className="flex flex-wrap items-center gap-2">
            {ASPECT_OPTIONS.map((opt) => (
              <button
                key={opt.label}
                type="button"
                onClick={() => {
                  setSelectedAspect(opt.value);
                  setOffset({ x: 0, y: 0 });
                }}
                className={`min-h-[34px] px-3 rounded-lg text-xs font-semibold border transition-colors ${
                  Math.abs(selectedAspect - opt.value) < 0.02
                    ? 'bg-[#1D6FF2] border-[#1D6FF2] text-white'
                    : 'bg-[#071428] border-[#1E3A6B] text-slate-300 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
            <button
              type="button"
              onClick={() => {
                setZoom(1);
                setOffset({ x: 0, y: 0 });
              }}
              className="ml-auto min-h-[34px] px-2.5 rounded-lg bg-[#071428] border border-[#1E3A6B] text-xs text-slate-300 hover:text-white inline-flex items-center gap-1"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Reset
            </button>
          </div>

          {/* Interactive Drag Canvas */}
          <div className="flex flex-col items-center">
            <canvas
              ref={canvasRef}
              onPointerDown={(e) => {
                if (pinchStartRef.current) return;
                draggingRef.current = true;
                try {
                  (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
                } catch {
                  // ignore pointer capture rejection
                }
                dragStartRef.current = {
                  x: e.clientX,
                  y: e.clientY,
                  offsetX: offset.x,
                  offsetY: offset.y,
                };
              }}
              onPointerMove={(e) => {
                if (pinchStartRef.current || !draggingRef.current) return;
                setOffset({
                  x: dragStartRef.current.offsetX + (e.clientX - dragStartRef.current.x),
                  y: dragStartRef.current.offsetY + (e.clientY - dragStartRef.current.y),
                });
              }}
              onPointerUp={() => {
                draggingRef.current = false;
              }}
              onPointerCancel={() => {
                draggingRef.current = false;
              }}
              className="max-w-full rounded-xl border-2 border-[#F5C518]/70 cursor-grab active:cursor-grabbing touch-none bg-[#071428]"
            />
            <p className="text-[11px] text-slate-400 mt-2 text-center">
              Drag to reposition · Pinch with two fingers or use slider to zoom
            </p>
          </div>

          {/* Zoom Slider */}
          <div className="flex items-center gap-3">
            <ZoomIn className="w-4 h-4 text-[#F5C518] shrink-0" />
            <input
              type="range"
              min={1}
              max={3}
              step={0.05}
              value={zoom}
              onChange={(e) => setZoom(Number(e.target.value))}
              className="flex-1 accent-[#1D6FF2]"
              aria-label="Zoom level"
            />
            <span className="font-mono-tabular text-xs text-slate-300 w-12 text-right">
              {zoom.toFixed(2)}x
            </span>
          </div>

          <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-[#1B335C]">
            <button
              type="button"
              onClick={onCancel}
              className="min-h-[42px] px-4 rounded-xl bg-[#071428] border border-[#1E3A6B] text-xs font-semibold text-slate-300 hover:text-white"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={!imgLoaded || busy}
              onClick={handleConfirm}
              className="min-h-[42px] px-5 rounded-xl bg-[#1D6FF2] hover:bg-[#155AD0] text-white text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-60"
            >
              <Check className="w-4 h-4" />
              {busy ? 'Processing...' : 'Crop & Upload'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

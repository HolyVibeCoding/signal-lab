import { useEffect, useRef, useState } from 'react';
import { Camera, Check, Copy, Crosshair, Download, FileDown, RotateCcw, Upload, X } from 'lucide-react';
import type { Language, WindowTraceResult } from '../types';
import type { Translations } from '../i18n';
import { applyVisionFilter, downscaleImageDataUrl, getAccentRgb } from '../utils/canvasFilters';
import { postAnalyzeJson } from '../utils/api';
import { downloadJson } from '../utils/storage';
import { generateWindowTracePdf } from '../utils/pdfReport';
import { PdfLanguageModal } from './PdfLanguageModal';
import { TacticalMap } from './TacticalMap';

interface WindowTraceModuleProps {
  t: Translations;
  language: Language;
  accent: string;
  onSaveResult: (title: string, subtitle: string, data: WindowTraceResult) => void;
  restoredResult?: WindowTraceResult | null;
}

interface CropRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const FULL_CROP: CropRect = { x: 0, y: 0, w: 1, h: 1 };

export function WindowTraceModule({
  t,
  language,
  accent,
  onSaveResult,
  restoredResult,
}: WindowTraceModuleProps) {
  const [imageSrc, setImageSrc] = useState('');
  const [fileMeta, setFileMeta] = useState('');
  const [viewMode, setViewMode] = useState<'original' | 'blueprint' | 'split'>('split');
  const [splitPos, setSplitPos] = useState(50);
  const [edgeThreshold, setEdgeThreshold] = useState(34);
  const [contrast, setContrast] = useState(110);
  const [brightness, setBrightness] = useState(100);
  const [crop, setCrop] = useState<CropRect>(FULL_CROP);
  const [isDragging, setIsDragging] = useState(false);
  const dragStartRef = useRef<{ x: number; y: number } | null>(null);

  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const blueprintCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imgContainerRef = useRef<HTMLDivElement | null>(null);
  const imgElRef = useRef<HTMLImageElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [result, setResult] = useState<WindowTraceResult | null>(restoredResult ?? null);

  useEffect(() => {
    if (restoredResult) setResult(restoredResult);
  }, [restoredResult]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  useEffect(() => {
    if (!imageSrc || !blueprintCanvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      const canvas = blueprintCanvasRef.current;
      if (!canvas || !img.naturalWidth || !img.naturalHeight) return;
      const maxW = 680;
      const scale = Math.min(1, maxW / img.naturalWidth);
      const cw = Math.max(1, Math.round(img.naturalWidth * scale));
      const ch = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.filter = `contrast(${contrast}%) brightness(${brightness}%)`;
      ctx.drawImage(img, 0, 0, cw, ch);
      ctx.filter = 'none';
      applyVisionFilter(ctx, cw, ch, 'outline', getAccentRgb(accent), edgeThreshold);
    };
    img.src = imageSrc;
  }, [imageSrc, edgeThreshold, accent, viewMode, contrast, brightness]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const startCamera = async (nextFacing: 'environment' | 'user' = facingMode) => {
    setError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          videoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setError(t.common.cameraError);
    }
  };

  const captureFromCamera = () => {
    if (!videoRef.current) return;
    const dataUrl = downscaleImageDataUrl(videoRef.current, 1024, 0.86);
    if (dataUrl) {
      setImageSrc(dataUrl);
      setFileMeta(`Camera · ${videoRef.current.videoWidth}×${videoRef.current.videoHeight}`);
      setCrop(FULL_CROP);
      setResult(null);
      stopCamera();
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setImageSrc(downscaleImageDataUrl(img, 1024, 0.86));
        setFileMeta(`${img.naturalWidth}×${img.naturalHeight} · ${(file.size / 1024).toFixed(0)} KB`);
        setCrop(FULL_CROP);
        setResult(null);
        stopCamera();
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const getRelPoint = (clientX: number, clientY: number) => {
    const el = imgContainerRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    return {
      x: Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (clientY - rect.top) / rect.height)),
    };
  };

  const onPointerDown = (e: React.PointerEvent) => {
    if (!imageSrc || viewMode === 'split') return;
    const pt = getRelPoint(e.clientX, e.clientY);
    if (!pt) return;
    dragStartRef.current = pt;
    setIsDragging(true);
    setCrop({ x: pt.x, y: pt.y, w: 0, h: 0 });
  };

  const onPointerMove = (e: React.PointerEvent) => {
    if (!isDragging || !dragStartRef.current) return;
    const pt = getRelPoint(e.clientX, e.clientY);
    if (!pt) return;
    const sx = dragStartRef.current.x;
    const sy = dragStartRef.current.y;
    setCrop({
      x: Math.min(sx, pt.x),
      y: Math.min(sy, pt.y),
      w: Math.abs(pt.x - sx),
      h: Math.abs(pt.y - sy),
    });
  };

  const onPointerUp = () => {
    setIsDragging(false);
    dragStartRef.current = null;
    setCrop((prev) => (prev.w < 0.06 || prev.h < 0.06 ? FULL_CROP : prev));
  };

  const buildCroppedDataUrl = (): string => {
    const img = imgElRef.current;
    if (!img || !imageSrc || !img.naturalWidth) return imageSrc;
    const isFull = crop.w >= 0.98 && crop.h >= 0.98;
    const sx = isFull ? 0 : crop.x * img.naturalWidth;
    const sy = isFull ? 0 : crop.y * img.naturalHeight;
    const sw = isFull ? img.naturalWidth : Math.max(32, crop.w * img.naturalWidth);
    const sh = isFull ? img.naturalHeight : Math.max(32, crop.h * img.naturalHeight);
    const c = document.createElement('canvas');
    const scale = Math.min(1, 960 / Math.max(sw, sh));
    c.width = Math.max(1, Math.round(sw * scale));
    c.height = Math.max(1, Math.round(sh * scale));
    const ctx = c.getContext('2d');
    if (!ctx) return imageSrc;
    ctx.filter = `contrast(${contrast}%) brightness(${brightness}%)`;
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.88);
  };

  const runAnalysis = async () => {
    if (!imageSrc) return;
    setLoading(true);
    setError('');
    try {
      const roiImage = isCropped ? buildCroppedDataUrl() : undefined;
      const typed = await postAnalyzeJson<WindowTraceResult>('/api/analyze/window-trace', {
        image: imageSrc,
        roiImage,
        language,
      });
      setResult(typed);
      onSaveResult(
        `${typed.cityEstimate || typed.region || typed.country}`,
        `${typed.country} · ${Math.round(typed.confidence)}%`,
        typed,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Request failed');
    } finally {
      setLoading(false);
    }
  };

  const saveBlueprintPng = () => {
    const canvas = blueprintCanvasRef.current;
    if (!canvas || canvas.width <= 0) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `window-trace-edges-${Date.now()}.png`;
    a.click();
  };

  const copyCoords = async () => {
    if (!result) return;
    try {
      await navigator.clipboard.writeText(
        `${result.latitude.toFixed(5)}, ${result.longitude.toFixed(5)}`,
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Ignore clipboard errors in restricted frames
    }
  };

  const handleExportPdf = async (pdfLang: Language) => {
    if (!result) return;
    setPdfGenerating(true);
    setError('');
    try {
      let reportData = result;
      if (pdfLang !== language) {
        reportData = await postAnalyzeJson<WindowTraceResult>('/api/report/translate', {
          payload: result,
          targetLanguage: pdfLang,
        });
      }
      await generateWindowTracePdf({
        result: reportData,
        lang: pdfLang,
        originalSrc: imageSrc,
        contourSrc: blueprintCanvasRef.current?.toDataURL('image/jpeg', 0.85),
        roiSrc: isCropped ? buildCroppedDataUrl() : undefined,
      });
      setPdfModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed');
      setPdfModalOpen(false);
    } finally {
      setPdfGenerating(false);
    }
  };

  const isCropped = crop.w < 0.98 || crop.h < 0.98;

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.windowTrace.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.windowTrace.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.upload}</span>
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={() => startCamera()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t.common.cameraStart}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={captureFromCamera}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>{t.capture}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const next = facingMode === 'environment' ? 'user' : 'environment';
                  setFacingMode(next);
                  startCamera(next);
                }}
                className="px-3 py-2 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-200 whitespace-nowrap cursor-pointer"
              >
                {t.common.flipCamera}
              </button>
              <button
                type="button"
                onClick={stopCamera}
                className="px-3 py-2 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-300 cursor-pointer"
                aria-label={t.common.cameraStop}
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </>
          )}

          {imageSrc && (
            <>
              <button
                type="button"
                onClick={saveBlueprintPng}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.savePng}</span>
              </button>
              <button
                type="button"
                onClick={runAnalysis}
                disabled={loading}
                className="px-5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {loading ? t.analyzing : t.analyze}
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-neutral-500 bg-[#141414] px-4 py-3 text-sm text-neutral-100 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={runAnalysis}
            disabled={loading}
            className="px-3 py-1 text-xs font-semibold bg-white text-black shrink-0 cursor-pointer"
          >
            {t.retry}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1 p-1 bg-[#0a0a0a] border border-[#242424]">
              {(
                [
                  { id: 'original', label: t.windowTrace.viewOriginal },
                  { id: 'split', label: t.windowTrace.viewSplit },
                  { id: 'blueprint', label: t.windowTrace.viewBlueprint },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setViewMode(m.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    viewMode === m.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            {isCropped && (
              <button
                type="button"
                onClick={() => setCrop(FULL_CROP)}
                className="inline-flex items-center gap-1 text-xs text-[var(--accent)] hover:underline whitespace-nowrap cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>{t.windowTrace.resetCrop}</span>
              </button>
            )}
          </div>

          <div className="border border-[#242424] bg-[#050505] panel-grid relative overflow-hidden">
            {cameraActive ? (
              <video ref={videoRef} autoPlay playsInline muted className="w-full max-h-[520px] object-contain block mx-auto" />
            ) : imageSrc ? (
              <div
                ref={imgContainerRef}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerLeave={onPointerUp}
                className={`relative select-none touch-none ${viewMode === 'split' ? 'cursor-ew-resize' : 'cursor-crosshair'}`}
              >
                <img
                  ref={imgElRef}
                  src={imageSrc}
                  alt="Window Trace input"
                  referrerPolicy="no-referrer"
                  style={{ filter: `contrast(${contrast}%) brightness(${brightness}%)` }}
                  className={`w-full max-h-[520px] object-contain block mx-auto ${
                    viewMode === 'blueprint' ? 'invisible' : 'visible'
                  }`}
                />
                <canvas
                  ref={blueprintCanvasRef}
                  style={
                    viewMode === 'split'
                      ? { clipPath: `inset(0 0 0 ${splitPos}%)` }
                      : undefined
                  }
                  className={`absolute inset-0 w-full h-full object-contain pointer-events-none ${
                    viewMode === 'original' ? 'invisible' : 'visible'
                  }`}
                />

                {viewMode === 'split' && (
                  <div
                    className="absolute top-0 bottom-0 w-px bg-white pointer-events-none"
                    style={{ left: `${splitPos}%` }}
                  >
                    <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-6 h-6 bg-black border border-white flex items-center justify-center text-[10px] font-mono-num text-white">
                      ↔
                    </div>
                  </div>
                )}

                {isCropped && viewMode !== 'split' && (
                  <div
                    className="absolute border-2 border-[var(--accent)] pointer-events-none"
                    style={{
                      left: `${crop.x * 100}%`,
                      top: `${crop.y * 100}%`,
                      width: `${crop.w * 100}%`,
                      height: `${crop.h * 100}%`,
                      boxShadow: '0 0 0 9999px rgba(0, 0, 0, 0.6)',
                    }}
                  >
                    <span className="absolute -top-5 left-0 text-[10px] font-mono-num bg-[var(--accent)] text-[var(--accent-ink)] px-1.5 py-0.5 whitespace-nowrap">
                      ROI {Math.round(crop.w * 100)}×{Math.round(crop.h * 100)}%
                    </span>
                  </div>
                )}
              </div>
            ) : (
              <div className="aspect-[16/10] flex flex-col items-center justify-center p-8 text-center">
                <Crosshair className="w-8 h-8 text-neutral-600 mb-3" />
                <p className="text-sm text-neutral-400 max-w-sm">{t.windowTrace.placeholder}</p>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-4 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer"
                >
                  {t.upload}
                </button>
              </div>
            )}
          </div>

          {imageSrc && !cameraActive && (
            <div className="border border-[#242424] bg-[#0a0a0a] p-3 grid grid-cols-1 sm:grid-cols-4 gap-3 text-xs text-neutral-400">
              {viewMode === 'split' && (
                <label className="space-y-1">
                  <div className="flex justify-between">
                    <span>{t.windowTrace.viewSplit}</span>
                    <span className="font-mono-num text-neutral-200">{splitPos}%</span>
                  </div>
                  <input type="range" min={0} max={100} value={splitPos} onChange={(e) => setSplitPos(Number(e.target.value))} className="lab-range w-full" />
                </label>
              )}
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span>{t.windowTrace.edgeThreshold}</span>
                  <span className="font-mono-num text-neutral-200">{edgeThreshold}</span>
                </div>
                <input type="range" min={12} max={90} value={edgeThreshold} onChange={(e) => setEdgeThreshold(Number(e.target.value))} className="lab-range w-full" />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span>{t.windowTrace.contrast}</span>
                  <span className="font-mono-num text-neutral-200">{contrast}%</span>
                </div>
                <input type="range" min={60} max={220} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="lab-range w-full" />
              </label>
              <label className="space-y-1">
                <div className="flex justify-between">
                  <span>{t.windowTrace.brightness}</span>
                  <span className="font-mono-num text-neutral-200">{brightness}%</span>
                </div>
                <input type="range" min={60} max={180} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="lab-range w-full" />
              </label>
            </div>
          )}

          {imageSrc && !cameraActive && (
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{t.windowTrace.cropHint}</span>
              <span className="font-mono-num">{fileMeta}</span>
            </div>
          )}
        </div>

        {/* Right: Map + clues */}
        <div className="lg:col-span-5 space-y-5">
          {result ? (
            <>
              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-4">
                <div className="flex items-start justify-between gap-4">
                  <div>
                    <p className="text-xs text-neutral-400">
                      {result.country} · {result.region}
                    </p>
                    <h2 className="font-display text-2xl font-semibold text-white mt-0.5">
                      {result.cityEstimate || result.region}
                    </h2>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="text-xs text-neutral-400 block">{t.common.confidence}</span>
                    <span className="font-mono-num text-2xl font-semibold text-[var(--accent)]">
                      {Math.round(result.confidence)}%
                    </span>
                  </div>
                </div>

                <p className="text-sm text-neutral-300 leading-relaxed">{result.summary}</p>

                <div className="flex items-center gap-2 flex-wrap pt-2 border-t border-[#242424]">
                  <button
                    type="button"
                    onClick={copyCoords}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#141414] border border-[#303030] text-neutral-200 hover:border-white cursor-pointer"
                  >
                    {copied ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                    <span>{copied ? t.copied : t.copyCoords}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadJson(`window-trace-${Date.now()}.json`, result)}
                    className="px-3 py-1.5 text-xs font-mono-num bg-[#141414] border border-[#303030] text-neutral-200 hover:border-white cursor-pointer"
                  >
                    {t.exportJson}
                  </button>
                  <button
                    type="button"
                    onClick={() => setPdfModalOpen(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    <span>{t.pdfReport}</span>
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-3 pt-3 border-t border-[#242424] text-xs">
                  <div>
                    <span className="text-neutral-500 block">{t.windowTrace.envLabel}</span>
                    <span className="text-neutral-200 mt-0.5 block">{result.environmentType}</span>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">{t.windowTrace.timeLabel}</span>
                    <span className="text-neutral-200 mt-0.5 block">{result.timeOfDay}</span>
                  </div>
                  <div>
                    <span className="text-neutral-500 block">{t.windowTrace.weatherLabel}</span>
                    <span className="text-neutral-200 mt-0.5 block">{result.weather}</span>
                  </div>
                </div>
              </div>

              <TacticalMap
                lat={result.latitude}
                lng={result.longitude}
                radiusKm={result.radiusKm}
                label={t.windowTrace.mapTitle}
                openCoordsLabel={t.windowTrace.openCoords}
                radiusLabel={t.windowTrace.radiusLabel}
              />

              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
                <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                  {t.windowTrace.cluesTitle}
                </h3>
                <div className="divide-y divide-[#1e1e1e]">
                  {result.clues.map((clue, idx) => (
                    <div key={idx} className="py-2.5 first:pt-0 last:pb-0 flex items-start justify-between gap-3">
                      <div className="text-sm">
                        <span className="text-white font-medium">{clue.category}</span>
                        <span className="text-neutral-500 mx-1.5">·</span>
                        <span className="text-neutral-400">{clue.observation}</span>
                      </div>
                      <span
                        className={`font-mono-num text-xs shrink-0 ${
                          clue.weight === 'high' ? 'text-white' : clue.weight === 'medium' ? 'text-neutral-400' : 'text-neutral-600'
                        }`}
                      >
                        {clue.weight}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {result.reasoningSteps && result.reasoningSteps.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.windowTrace.reasoningTitle}
                  </h3>
                  <ol className="space-y-2">
                    {result.reasoningSteps.map((step, idx) => (
                      <li key={idx} className="flex items-start gap-2.5 text-xs leading-relaxed text-neutral-300">
                        <span className="font-mono-num text-neutral-500 shrink-0">
                          {String(idx + 1).padStart(2, '0')}
                        </span>
                        <span>{step}</span>
                      </li>
                    ))}
                  </ol>
                </div>
              )}

              {result.alternativeRegions.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.windowTrace.altRegions}
                  </h3>
                  {result.alternativeRegions.map((alt, i) => (
                    <div key={i} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-neutral-300">{alt.name}</span>
                        <span className="font-mono-num text-neutral-400">{Math.round(alt.confidence)}%</span>
                      </div>
                      <div className="h-1 bg-[#1e1e1e]">
                        <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.max(4, Math.min(100, alt.confidence))}%` }} />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </>
          ) : (
            <div className="border border-[#242424] bg-[#0a0a0a] p-5 space-y-4">
              <h2 className="font-display text-lg font-semibold text-neutral-200">
                {t.windowTrace.mapTitle}
              </h2>
              <TacticalMap
                lat={50.4501}
                lng={30.5234}
                radiusKm={180}
                label={t.windowTrace.mapTitle}
                openCoordsLabel={t.windowTrace.openCoords}
                radiusLabel={t.windowTrace.radiusLabel}
              />
              <p className="text-xs text-neutral-400 leading-relaxed">
                {loading ? t.analyzing : t.common.demoNote}
              </p>
            </div>
          )}
        </div>
      </div>

      <PdfLanguageModal
        open={pdfModalOpen}
        defaultLang={language}
        generating={pdfGenerating}
        onClose={() => setPdfModalOpen(false)}
        onConfirm={handleExportPdf}
      />
    </div>
  );
}

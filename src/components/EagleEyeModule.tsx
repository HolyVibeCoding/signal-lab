import { useEffect, useRef, useState } from 'react';
import { Camera, Crosshair, Disc, Download, RotateCcw, Upload, X } from 'lucide-react';
import type { EagleEyeResult, Language } from '../types';
import type { Translations } from '../i18n';
import {
  applyVisionFilter,
  downscaleImageDataUrl,
  getAccentRgb,
  type VisionFilterMode,
} from '../utils/canvasFilters';
import { postAnalyzeJson } from '../utils/api';
import { downloadJson } from '../utils/storage';

interface EagleEyeModuleProps {
  t: Translations;
  language: Language;
  accent: string;
  onSaveResult: (title: string, subtitle: string, data: EagleEyeResult) => void;
  restoredResult?: EagleEyeResult | null;
}

export function EagleEyeModule({
  t,
  language,
  accent,
  onSaveResult,
  restoredResult,
}: EagleEyeModuleProps) {
  const [filterMode, setFilterMode] = useState<VisionFilterMode>('outline');
  const [showRadial, setShowRadial] = useState(false);
  const [heading, setHeading] = useState(24);
  const [fps, setFps] = useState(0);
  const [cameraActive, setCameraActive] = useState(false);
  const [facingMode, setFacingMode] = useState<'environment' | 'user'>('environment');

  const [frozenImage, setFrozenImage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<EagleEyeResult | null>(restoredResult ?? null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const filterRef = useRef<VisionFilterMode>(filterMode);
  const accentRef = useRef<string>(accent);
  const frameStatsRef = useRef({ count: 0, lastTs: performance.now() });

  filterRef.current = filterMode;
  accentRef.current = accent;

  useEffect(() => {
    if (restoredResult) setResult(restoredResult);
  }, [restoredResult]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  useEffect(() => {
    if (!cameraActive || frozenImage) return;
    let rafId = 0;
    let active = true;

    const loop = (now: number) => {
      if (!active) return;
      const vid = videoRef.current;
      const canvas = canvasRef.current;
      if (vid && canvas && vid.readyState >= 2 && vid.videoWidth > 0) {
        const isOutline = filterRef.current === 'outline';
        const maxW = isOutline ? 420 : 560;
        const scale = Math.min(1, maxW / vid.videoWidth);
        const w = Math.max(1, Math.round(vid.videoWidth * scale));
        const h = Math.max(1, Math.round(vid.videoHeight * scale));
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w;
          canvas.height = h;
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (ctx) {
          ctx.drawImage(vid, 0, 0, w, h);
          applyVisionFilter(ctx, w, h, filterRef.current, getAccentRgb(accentRef.current), 42);
        }

        frameStatsRef.current.count += 1;
        if (now - frameStatsRef.current.lastTs >= 600) {
          setFps(Math.round((frameStatsRef.current.count * 1000) / (now - frameStatsRef.current.lastTs)));
          frameStatsRef.current.count = 0;
          frameStatsRef.current.lastTs = now;
        }
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      active = false;
      cancelAnimationFrame(rafId);
    };
  }, [cameraActive, frozenImage]);

  useEffect(() => {
    if (!frozenImage || !canvasRef.current) return;
    const img = new Image();
    img.onload = () => {
      const canvas = canvasRef.current;
      if (!canvas || !img.naturalWidth) return;
      const maxW = 720;
      const scale = Math.min(1, maxW / img.naturalWidth);
      const w = Math.max(1, Math.round(img.naturalWidth * scale));
      const h = Math.max(1, Math.round(img.naturalHeight * scale));
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;
      ctx.drawImage(img, 0, 0, w, h);
      applyVisionFilter(ctx, w, h, filterMode, getAccentRgb(accent), 42);
    };
    img.src = frozenImage;
  }, [frozenImage, filterMode, accent]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCameraActive(false);
    setFps(0);
  };

  const startCamera = async (nextFacing: 'environment' | 'user' = facingMode) => {
    setError('');
    setFrozenImage('');
    setResult(null);
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: nextFacing, width: { ideal: 960 }, height: { ideal: 540 } },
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

  const scanFrame = async () => {
    let rawImage = frozenImage;
    if (!rawImage && videoRef.current && videoRef.current.videoWidth > 0) {
      rawImage = downscaleImageDataUrl(videoRef.current, 1024, 0.86);
      setFrozenImage(rawImage);
    }
    if (!rawImage) return;

    setLoading(true);
    setError('');
    try {
      const typed = await postAnalyzeJson<EagleEyeResult>('/api/analyze/eagle-eye', {
        image: rawImage,
        language,
      });
      setResult(typed);
      onSaveResult(`${typed.detections.length} objects`, typed.sceneSummary.slice(0, 48), typed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setLoading(false);
    }
  };

  const saveAnnotatedPng = () => {
    const srcCanvas = canvasRef.current;
    if (!srcCanvas || srcCanvas.width <= 0) return;
    const out = document.createElement('canvas');
    out.width = srcCanvas.width;
    out.height = srcCanvas.height;
    const ctx = out.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(srcCanvas, 0, 0);
    if (result) {
      const color = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';
      result.detections.forEach((d) => {
        const [ymin, xmin, ymax, xmax] = d.box2d;
        if (![ymin, xmin, ymax, xmax].every((v) => Number.isFinite(v))) return;
        const x = (xmin / 1000) * out.width;
        const y = (ymin / 1000) * out.height;
        const w = ((xmax - xmin) / 1000) * out.width;
        const h = ((ymax - ymin) / 1000) * out.height;
        ctx.strokeStyle = color;
        ctx.lineWidth = 2;
        ctx.strokeRect(x, y, w, h);
        const label = `${d.label} ${Math.round(d.confidence)}%`;
        ctx.font = 'bold 12px monospace';
        const tw = ctx.measureText(label).width;
        ctx.fillStyle = color;
        ctx.fillRect(x, Math.max(0, y - 18), tw + 8, 18);
        ctx.fillStyle = '#000000';
        ctx.fillText(label, x + 4, Math.max(13, y - 5));
      });
    }
    const a = document.createElement('a');
    a.href = out.toDataURL('image/png');
    a.download = `eagle-eye-${Date.now()}.png`;
    a.click();
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    stopCamera();
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setFrozenImage(downscaleImageDataUrl(img, 1024, 0.86));
        setResult(null);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const modes: Array<{ id: VisionFilterMode; label: string }> = [
    { id: 'day', label: t.eagleEye.modeDay },
    { id: 'lowlight', label: t.eagleEye.modeLowlight },
    { id: 'thermal', label: t.eagleEye.modeThermal },
    { id: 'outline', label: t.eagleEye.modeOutline },
  ];

  const compassTicks = Array.from({ length: 13 }).map((_, i) => {
    const deg = (heading - 60 + i * 10 + 360) % 360;
    const isMajor = deg % 30 === 0;
    const cardinal = deg === 0 ? 'N' : deg === 90 ? 'E' : deg === 180 ? 'S' : deg === 270 ? 'W' : String(deg);
    return { deg, isMajor, cardinal, x: (i / 12) * 100 };
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.eagleEye.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.eagleEye.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input ref={fileInputRef} type="file" accept="image/*" onChange={handleFileChange} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.eagleEye.uploadPhoto}</span>
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={() => startCamera()}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t.common.cameraStart}</span>
            </button>
          ) : (
            <>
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
        </div>
      </div>

      {error && (
        <div className="border border-neutral-500 bg-[#141414] px-4 py-3 text-sm text-neutral-100 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={scanFrame}
            disabled={loading}
            className="px-3 py-1 text-xs font-semibold bg-white text-black shrink-0 cursor-pointer"
          >
            {t.retry}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-3">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div className="flex items-center gap-1 p-1 bg-[#0a0a0a] border border-[#242424]">
              {modes.map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setFilterMode(m.id)}
                  className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    filterMode === m.id
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                      : 'text-neutral-400 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setShowRadial((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-200 hover:border-white whitespace-nowrap cursor-pointer"
              >
                <Disc className="w-3.5 h-3.5" />
                <span>{t.eagleEye.radialMenu}</span>
              </button>

              {(cameraActive || frozenImage) && (
                <>
                  <button
                    type="button"
                    onClick={saveAnnotatedPng}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-200 hover:border-white whitespace-nowrap cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>{t.savePng}</span>
                  </button>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={scanFrame}
                    className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <Crosshair className="w-3.5 h-3.5" />
                    <span>{loading ? t.analyzing : t.eagleEye.scanBtn}</span>
                  </button>
                </>
              )}

              {frozenImage && cameraActive && (
                <button
                  type="button"
                  onClick={() => {
                    setFrozenImage('');
                    setResult(null);
                  }}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-200 whitespace-nowrap cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t.eagleEye.resumeLive}</span>
                </button>
              )}
            </div>
          </div>

          <div className="relative border border-[#242424] bg-black overflow-hidden panel-grid">
            <video ref={videoRef} autoPlay playsInline muted className="hidden" />

            {cameraActive || frozenImage ? (
              <div className="relative w-full aspect-[16/10] bg-black flex items-center justify-center">
                <canvas ref={canvasRef} className="w-full h-full object-contain block" />

                <div className="absolute top-0 left-0 right-0 h-11 bg-gradient-to-b from-black/85 to-transparent pointer-events-none px-4 flex items-end pb-1">
                  <div className="relative w-full h-6 border-b border-white/25">
                    {compassTicks.map((tk) => (
                      <div key={tk.deg} className="absolute bottom-0 -translate-x-1/2 flex flex-col items-center" style={{ left: `${tk.x}%` }}>
                        {tk.isMajor && <span className="font-mono-num text-[10px] text-white/85 leading-none mb-0.5">{tk.cardinal}</span>}
                        <div className={`w-px ${tk.isMajor ? 'h-2 bg-white/80' : 'h-1 bg-white/35'}`} />
                      </div>
                    ))}
                    <div className="absolute left-1/2 -bottom-1 -translate-x-1/2 w-2 h-2 rotate-45 bg-[var(--accent)]" />
                  </div>
                </div>

                {!showRadial && !result && (
                  <div className="absolute inset-0 pointer-events-none flex items-center justify-center">
                    <div className="w-12 h-12 border border-[var(--accent)]/60 rounded-full flex items-center justify-center">
                      <div className="w-1.5 h-1.5 bg-[var(--accent)] rounded-full" />
                    </div>
                  </div>
                )}

                {showRadial && (
                  <div className="absolute inset-0 bg-black/55 flex items-center justify-center z-20">
                    <div className="relative w-56 h-56 rounded-full border border-white/50 bg-black/80">
                      {modes.map((m, i) => {
                        const positions = [
                          'top-2 left-1/2 -translate-x-1/2',
                          'right-2 top-1/2 -translate-y-1/2',
                          'bottom-2 left-1/2 -translate-x-1/2',
                          'left-2 top-1/2 -translate-y-1/2',
                        ];
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setFilterMode(m.id);
                              setShowRadial(false);
                            }}
                            className={`absolute ${positions[i]} px-3 py-1.5 text-xs font-semibold border transition-colors whitespace-nowrap cursor-pointer ${
                              filterMode === m.id
                                ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                                : 'bg-[#0a0a0a] text-neutral-200 border-[#303030] hover:border-white'
                            }`}
                          >
                            {m.label}
                          </button>
                        );
                      })}
                      <button
                        type="button"
                        onClick={() => setShowRadial(false)}
                        className="absolute inset-0 m-auto w-14 h-14 rounded-full border border-[#303030] bg-[#141414] text-neutral-300 flex items-center justify-center cursor-pointer"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}

                {result &&
                  result.detections.map((d, i) => {
                    const [ymin, xmin, ymax, xmax] = d.box2d;
                    if (![ymin, xmin, ymax, xmax].every((v) => typeof v === 'number' && Number.isFinite(v))) {
                      return null;
                    }
                    const top = Math.max(0, Math.min(100, ymin / 10));
                    const left = Math.max(0, Math.min(100, xmin / 10));
                    const height = Math.max(2, Math.min(100 - top, (ymax - ymin) / 10));
                    const width = Math.max(2, Math.min(100 - left, (xmax - xmin) / 10));
                    return (
                      <div key={i} className="absolute border border-[var(--accent)] pointer-events-none" style={{ top: `${top}%`, left: `${left}%`, width: `${width}%`, height: `${height}%` }}>
                        <div className="absolute -top-5 left-0 bg-[var(--accent)] text-[var(--accent-ink)] px-1.5 py-0.5 text-[10px] font-mono-num font-semibold whitespace-nowrap">
                          {d.label} · {Math.round(d.confidence)}% · {d.estimatedDistanceM.toFixed(1)}m
                        </div>
                      </div>
                    );
                  })}

                <div className="absolute bottom-2 left-2 bg-black/85 border border-[#2a2a2a] px-2.5 py-1 text-xs font-mono-num text-neutral-200 pointer-events-none">
                  {String(heading).padStart(3, '0')}° · {filterMode.toUpperCase()}
                  {cameraActive && !frozenImage && fps > 0 ? ` · ${fps} FPS` : ''}
                </div>
              </div>
            ) : (
              <div className="aspect-[16/10] flex flex-col items-center justify-center p-8 text-center">
                <Crosshair className="w-8 h-8 text-neutral-600 mb-3" />
                <p className="text-sm text-neutral-400 max-w-sm">{t.eagleEye.placeholder}</p>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={() => startCamera()}
                    className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer"
                  >
                    {t.common.cameraStart}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 text-xs border border-[#303030] bg-[#0e0e0e] text-neutral-200 cursor-pointer"
                  >
                    {t.eagleEye.uploadPhoto}
                  </button>
                </div>
              </div>
            )}
          </div>

          <label className="flex items-center gap-3 text-xs text-neutral-400">
            <span className="whitespace-nowrap">{t.eagleEye.heading}</span>
            <input type="range" min={0} max={359} value={heading} onChange={(e) => setHeading(Number(e.target.value))} className="lab-range flex-1" />
            <span className="font-mono-num text-neutral-200 w-10 text-right">{heading}°</span>
          </label>
        </div>

        <div className="lg:col-span-4 space-y-4">
          {result ? (
            <>
              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-neutral-400">
                    {t.eagleEye.lighting}: {result.lightingCondition}
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadJson(`eagle-eye-${Date.now()}.json`, result)}
                    className="px-2.5 py-1 text-[11px] font-mono-num border border-[#303030] text-neutral-300 hover:border-white cursor-pointer"
                  >
                    {t.exportJson}
                  </button>
                </div>
                <p className="text-sm text-neutral-200 leading-relaxed">{result.sceneSummary}</p>
              </div>

              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.eagleEye.detectionsTitle}
                  </h2>
                  <span className="font-mono-num text-xs text-[var(--accent)]">{result.detections.length}</span>
                </div>
                <div className="divide-y divide-[#1e1e1e]">
                  {result.detections.map((d, i) => (
                    <div key={i} className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <span className="text-white font-medium block truncate">{d.label}</span>
                        <span className="text-neutral-500">{d.category}</span>
                      </div>
                      <div className="text-right font-mono-num shrink-0">
                        <span className="text-[var(--accent)] block">{Math.round(d.confidence)}%</span>
                        <span className="text-neutral-400">~{d.estimatedDistanceM.toFixed(1)} m</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {result.detectedText.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.eagleEye.textDetected}
                  </h3>
                  <ul className="space-y-1 text-xs font-mono-num text-neutral-200">
                    {result.detectedText.map((txt, i) => (
                      <li key={i} className="border-b border-[#1c1c1c] pb-1 last:border-0">
                        {txt}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </>
          ) : (
            <div className="border border-[#242424] bg-[#0a0a0a] p-5 text-xs text-neutral-400 leading-relaxed space-y-2">
              <p className="text-white font-medium">{t.eagleEye.detectionsTitle}</p>
              <p>{t.eagleEye.placeholder}</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

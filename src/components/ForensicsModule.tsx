import { useEffect, useRef, useState } from 'react';
import { Camera, Download, FileDown, FlipHorizontal, RotateCcw, Search, Upload, X } from 'lucide-react';
import type { ForensicsResult, Language } from '../types';
import type { Translations } from '../i18n';
import { computeHistogram, downscaleImageDataUrl } from '../utils/canvasFilters';
import { postAnalyzeJson } from '../utils/api';
import { downloadJson } from '../utils/storage';
import { generateForensicsPdf } from '../utils/pdfReport';
import { PdfLanguageModal } from './PdfLanguageModal';

interface ForensicsModuleProps {
  t: Translations;
  language: Language;
  onSaveResult: (title: string, subtitle: string, data: ForensicsResult) => void;
  restoredResult?: ForensicsResult | null;
}

export function ForensicsModule({
  t,
  language,
  onSaveResult,
  restoredResult,
}: ForensicsModuleProps) {
  const [imageSrc, setImageSrc] = useState('');
  const [fileMeta, setFileMeta] = useState('');
  const [loupeOn, setLoupeOn] = useState(true);
  const [zoom, setZoom] = useState(3.5);
  const [invert, setInvert] = useState(false);
  const [mirror, setMirror] = useState(false);
  const [grayscale, setGrayscale] = useState(true);
  const [contrast, setContrast] = useState(125);
  const [brightness, setBrightness] = useState(105);
  const [histogram, setHistogram] = useState<number[]>([]);
  const [loupePos, setLoupePos] = useState<{ x: number; y: number; active: boolean }>({
    x: 0.5,
    y: 0.5,
    active: false,
  });

  const [cameraActive, setCameraActive] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfModalOpen, setPdfModalOpen] = useState(false);
  const [pdfGenerating, setPdfGenerating] = useState(false);
  const [result, setResult] = useState<ForensicsResult | null>(restoredResult ?? null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const mainCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loupeCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const histCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImgRef = useRef<HTMLImageElement | null>(null);

  useEffect(() => {
    if (restoredResult) setResult(restoredResult);
  }, [restoredResult]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
    };
  }, []);

  const renderMainCanvas = (img: HTMLImageElement) => {
    const canvas = mainCanvasRef.current;
    if (!canvas || !img.naturalWidth || !img.naturalHeight) return;
    const maxW = 900;
    const scale = Math.min(1, maxW / img.naturalWidth);
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return;

    ctx.save();
    ctx.filter = `contrast(${contrast}%) brightness(${brightness}%) ${grayscale ? 'grayscale(100%)' : ''} ${invert ? 'invert(100%)' : ''}`;
    if (mirror) {
      ctx.translate(w, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(img, 0, 0, w, h);
    ctx.restore();
    ctx.filter = 'none';

    setHistogram(computeHistogram(ctx, w, h));
  };

  useEffect(() => {
    if (!imageSrc) return;
    if (loadedImgRef.current && loadedImgRef.current.src === imageSrc) {
      renderMainCanvas(loadedImgRef.current);
      return;
    }
    const img = new Image();
    img.onload = () => {
      loadedImgRef.current = img;
      renderMainCanvas(img);
    };
    img.src = imageSrc;
  }, [imageSrc, invert, mirror, grayscale, contrast, brightness]);

  // Draw histogram
  useEffect(() => {
    const canvas = histCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    if (histogram.length === 0) return;

    const max = Math.max(1, ...histogram);
    const bw = w / histogram.length;
    histogram.forEach((v, i) => {
      const bh = Math.max(1, (v / max) * (h - 6));
      const tone = 90 + Math.round((i / histogram.length) * 165);
      ctx.fillStyle = `rgb(${tone},${tone},${tone})`;
      ctx.fillRect(i * bw, h - bh, Math.max(1, bw - 1), bh);
    });
  }, [histogram]);

  // Draw loupe magnifier
  useEffect(() => {
    const main = mainCanvasRef.current;
    const loupe = loupeCanvasRef.current;
    if (!main || !loupe || !loupeOn || !imageSrc) return;
    if (main.width <= 0 || main.height <= 0) return;
    const ctx = loupe.getContext('2d');
    if (!ctx) return;
    const lw = loupe.width;
    const lh = loupe.height;
    const sw = main.width / zoom;
    const sh = (sw * lh) / lw;
    const sx = Math.max(0, Math.min(main.width - sw, loupePos.x * main.width - sw / 2));
    const sy = Math.max(0, Math.min(main.height - sh, loupePos.y * main.height - sh / 2));

    ctx.clearRect(0, 0, lw, lh);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(main, sx, sy, sw, sh, 0, 0, lw, lh);

    // Precision crosshair
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(lw / 2 - 14, lh / 2);
    ctx.lineTo(lw / 2 + 14, lh / 2);
    ctx.moveTo(lw / 2, lh / 2 - 14);
    ctx.lineTo(lw / 2, lh / 2 + 14);
    ctx.stroke();
  }, [loupePos, zoom, loupeOn, imageSrc, invert, mirror, grayscale, contrast, brightness]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCameraActive(false);
  };

  const startCamera = async () => {
    setError('');
    stopCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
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

  const captureCamera = () => {
    if (!videoRef.current) return;
    const url = downscaleImageDataUrl(videoRef.current, 1200, 0.9);
    if (url) {
      setImageSrc(url);
      setFileMeta(`Camera · ${videoRef.current.videoWidth}×${videoRef.current.videoHeight}`);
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
        setImageSrc(downscaleImageDataUrl(img, 1200, 0.9));
        setFileMeta(
          `${img.naturalWidth}×${img.naturalHeight} · ${(file.size / 1024).toFixed(0)} KB`,
        );
        setResult(null);
        stopCamera();
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const runAnalysis = async (sendLoupeCrop = false) => {
    const sourceCanvas = sendLoupeCrop ? loupeCanvasRef.current : mainCanvasRef.current;
    if (!sourceCanvas || sourceCanvas.width <= 0) return;
    setLoading(true);
    setError('');
    try {
      const payload = sourceCanvas.toDataURL('image/jpeg', 0.88);
      const data = await postAnalyzeJson<ForensicsResult>('/api/analyze/forensics', {
        image: payload,
        language,
      });
      setResult(data);
      onSaveResult(
        data.headline,
        `${data.extractedText.length} OCR · ${data.details.length} findings`,
        data,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Inspection failed');
    } finally {
      setLoading(false);
    }
  };

  const saveSnapshot = () => {
    const canvas = mainCanvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `signal-lab-forensics-${Date.now()}.png`;
    a.click();
  };

  const handleExportPdf = async (pdfLang: Language) => {
    if (!result) return;
    setPdfGenerating(true);
    setError('');
    try {
      let reportData = result;
      if (pdfLang !== language) {
        reportData = await postAnalyzeJson<ForensicsResult>('/api/report/translate', {
          payload: result,
          targetLanguage: pdfLang,
        });
      }
      await generateForensicsPdf({
        result: reportData,
        lang: pdfLang,
        mainSrc: mainCanvasRef.current?.toDataURL('image/jpeg', 0.85),
        loupeSrc: loupeOn ? loupeCanvasRef.current?.toDataURL('image/jpeg', 0.85) : undefined,
      });
      setPdfModalOpen(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF export failed');
      setPdfModalOpen(false);
    } finally {
      setPdfGenerating(false);
    }
  };

  const resetFilters = () => {
    setInvert(false);
    setMirror(false);
    setGrayscale(true);
    setContrast(125);
    setBrightness(105);
    setZoom(3.5);
  };

  const handlePointer = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setLoupePos({
      x: Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width)),
      y: Math.max(0, Math.min(1, (e.clientY - rect.top) / rect.height)),
      active: true,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.forensics.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.forensics.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleFileChange}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.upload}</span>
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
            >
              <Camera className="w-3.5 h-3.5" />
              <span>{t.common.cameraStart}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={captureCamera}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
              >
                {t.capture}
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
                onClick={saveSnapshot}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span>{t.savePng}</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => runAnalysis(false)}
                className="px-5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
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
            onClick={() => runAnalysis(false)}
            className="px-3 py-1 text-xs font-semibold bg-white text-black shrink-0 cursor-pointer"
          >
            {t.retry}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left: Main inspected canvas */}
        <div className="lg:col-span-7 space-y-3">
          {/* Forensic toggle strip */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-1 flex-wrap">
              {[
                { label: t.forensics.grayscale, active: grayscale, toggle: () => setGrayscale((v) => !v) },
                { label: t.forensics.invert, active: invert, toggle: () => setInvert((v) => !v) },
                { label: t.forensics.mirror, active: mirror, toggle: () => setMirror((v) => !v), icon: true },
                { label: t.forensics.loupeToggle, active: loupeOn, toggle: () => setLoupeOn((v) => !v) },
              ].map((btn) => (
                <button
                  key={btn.label}
                  type="button"
                  onClick={btn.toggle}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border transition-colors whitespace-nowrap cursor-pointer ${
                    btn.active
                      ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                      : 'bg-[#0a0a0a] text-neutral-400 border-[#242424] hover:text-white'
                  }`}
                >
                  {btn.icon && <FlipHorizontal className="w-3 h-3" />}
                  <span>{btn.label}</span>
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={resetFilters}
              className="inline-flex items-center gap-1 text-xs text-neutral-400 hover:text-white whitespace-nowrap cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>{t.reset}</span>
            </button>
          </div>

          <div className="border border-[#242424] bg-[#050505] panel-grid relative overflow-hidden">
            {cameraActive ? (
              <video ref={videoRef} autoPlay playsInline muted className="w-full max-h-[500px] object-contain block mx-auto" />
            ) : imageSrc ? (
              <canvas
                ref={mainCanvasRef}
                onPointerMove={handlePointer}
                onPointerDown={handlePointer}
                className="w-full max-h-[500px] object-contain block mx-auto cursor-crosshair touch-none"
              />
            ) : (
              <div className="aspect-[16/10] flex flex-col items-center justify-center p-8 text-center">
                <Search className="w-8 h-8 text-neutral-600 mb-3" />
                <p className="text-sm text-neutral-400 max-w-sm">{t.forensics.placeholder}</p>
              </div>
            )}
          </div>

          {imageSrc && (
            <div className="border border-[#242424] bg-[#0a0a0a] p-3 grid grid-cols-1 sm:grid-cols-3 gap-4 text-xs text-neutral-400">
              <label className="space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.forensics.contrast}</span>
                  <span className="font-mono-num text-neutral-200">{contrast}%</span>
                </div>
                <input type="range" min={50} max={280} value={contrast} onChange={(e) => setContrast(Number(e.target.value))} className="lab-range w-full" />
              </label>
              <label className="space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.forensics.brightness}</span>
                  <span className="font-mono-num text-neutral-200">{brightness}%</span>
                </div>
                <input type="range" min={40} max={220} value={brightness} onChange={(e) => setBrightness(Number(e.target.value))} className="lab-range w-full" />
              </label>
              <label className="space-y-1.5">
                <div className="flex justify-between">
                  <span>{t.forensics.zoomLabel}</span>
                  <span className="font-mono-num text-neutral-200">{zoom.toFixed(1)}×</span>
                </div>
                <input type="range" min={1.5} max={8} step={0.5} value={zoom} onChange={(e) => setZoom(Number(e.target.value))} className="lab-range w-full" />
              </label>
            </div>
          )}

          {imageSrc && (
            <div className="flex items-center justify-between text-xs text-neutral-500">
              <span>{t.forensics.hint}</span>
              <span className="font-mono-num">{fileMeta}</span>
            </div>
          )}
        </div>

        {/* Right: Loupe + Histogram + AI findings */}
        <div className="lg:col-span-5 space-y-4">
          {loupeOn && (
            <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-neutral-200">
                  {t.forensics.loupeToggle} · {zoom.toFixed(1)}×
                </span>
                {imageSrc && (
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => runAnalysis(true)}
                    className="text-[var(--accent)] hover:underline whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    {t.analyze} ROI →
                  </button>
                )}
              </div>
              <canvas
                ref={loupeCanvasRef}
                width={380}
                height={200}
                className="w-full aspect-[19/10] bg-black border border-[#242424] block"
              />
            </div>
          )}

          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
            <span className="text-xs font-medium text-neutral-300 block">{t.forensics.histogram}</span>
            <canvas ref={histCanvasRef} width={380} height={72} className="w-full h-[72px] bg-black block border border-[#1a1a1a]" />
          </div>

          {result && (
            <div className="space-y-4">
              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                <div className="flex items-start justify-between gap-2 flex-wrap">
                  <h2 className="font-display text-xl font-semibold text-white">{result.headline}</h2>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => downloadJson(`forensics-${Date.now()}.json`, result)}
                      className="px-2.5 py-1 text-[11px] font-mono-num border border-[#303030] text-neutral-300 hover:border-white cursor-pointer"
                    >
                      {t.exportJson}
                    </button>
                    <button
                      type="button"
                      onClick={() => setPdfModalOpen(true)}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer"
                    >
                      <FileDown className="w-3 h-3" />
                      <span>{t.pdfReport}</span>
                    </button>
                  </div>
                </div>
                <p className="text-sm text-neutral-300 leading-relaxed">{result.summary}</p>
                <p className="text-xs text-neutral-500">
                  {t.forensics.lightingNotes}: {result.lightingNotes}
                </p>
              </div>

              {result.reasoningSteps && result.reasoningSteps.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.forensics.reasoningTitle}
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

              {result.extractedText.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-neutral-300">{t.forensics.extractedText}</h3>
                  <ul className="space-y-1 text-xs font-mono-num text-white">
                    {result.extractedText.map((line, i) => (
                      <li key={i} className="border-b border-[#1c1c1c] pb-1 last:border-0">
                        {line}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {result.details.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2.5">
                  <h3 className="text-xs font-semibold text-neutral-300">{t.forensics.detailsTitle}</h3>
                  <div className="divide-y divide-[#1e1e1e]">
                    {result.details.map((d, i) => (
                      <div key={i} className="py-2 first:pt-0 last:pb-0 flex items-start justify-between gap-3 text-xs">
                        <div>
                          <span className="text-white font-medium">{d.label}</span>
                          <span className="text-neutral-500 mx-1.5">·</span>
                          <span className="text-neutral-400">{d.finding}</span>
                        </div>
                        <span className="font-mono-num text-neutral-300 shrink-0">
                          {Math.round(d.confidence)}%
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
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

import { useEffect, useRef, useState } from 'react';
import { Pause, Play, Upload, Video, X } from 'lucide-react';
import type { Language, LipMotionResult } from '../types';
import type { Translations } from '../i18n';
import { postAnalyzeJson } from '../utils/api';
import { downloadJson } from '../utils/storage';

interface LipMotionModuleProps {
  t: Translations;
  language: Language;
  onSaveResult: (title: string, subtitle: string, data: LipMotionResult) => void;
  restoredResult?: LipMotionResult | null;
}

interface MouthRoi {
  x: number;
  y: number;
  size: number;
}

export function LipMotionModule({
  t,
  language,
  onSaveResult,
  restoredResult,
}: LipMotionModuleProps) {
  const [videoUrl, setVideoUrl] = useState('');
  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [roi, setRoi] = useState<MouthRoi>({ x: 0.5, y: 0.58, size: 0.34 });
  const [motionEnergy, setMotionEnergy] = useState<number[]>([]);
  const [cameraActive, setCameraActive] = useState(false);
  const [isRecording, setIsRecording] = useState(false);
  const [recCountdown, setRecCountdown] = useState(0);

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<LipMotionResult | null>(restoredResult ?? null);

  const liveVideoRef = useRef<HTMLVideoElement | null>(null);
  const playbackVideoRef = useRef<HTMLVideoElement | null>(null);
  const zoomCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const prevUrlRef = useRef('');
  const roiDragRef = useRef(false);
  const videoContainerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (restoredResult) setResult(restoredResult);
  }, [restoredResult]);

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((tr) => tr.stop());
      if (prevUrlRef.current && prevUrlRef.current.startsWith('blob:')) {
        URL.revokeObjectURL(prevUrlRef.current);
      }
    };
  }, []);

  const setNewVideoUrl = (url: string) => {
    if (prevUrlRef.current && prevUrlRef.current.startsWith('blob:')) {
      URL.revokeObjectURL(prevUrlRef.current);
    }
    prevUrlRef.current = url;
    setVideoUrl(url);
    setMotionEnergy([]);
    setCurrentTime(0);
    setResult(null);
  };

  useEffect(() => {
    let rafId = 0;
    const renderZoom = () => {
      const vid = playbackVideoRef.current;
      const canvas = zoomCanvasRef.current;
      if (vid && canvas && vid.readyState >= 2 && vid.videoWidth > 0) {
        const vw = vid.videoWidth;
        const vh = vid.videoHeight;
        const cropW = vw * roi.size;
        const cropH = cropW * 0.6;
        const sx = Math.max(0, Math.min(vw - cropW, roi.x * vw - cropW / 2));
        const sy = Math.max(0, Math.min(vh - cropH, roi.y * vh - cropH / 2));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          canvas.width = 360;
          canvas.height = 216;
          ctx.drawImage(vid, sx, sy, cropW, cropH, 0, 0, 360, 216);

          const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';
          const cx = 180;
          const cy = 112;
          ctx.strokeStyle = accent;
          ctx.lineWidth = 1.2;
          ctx.setLineDash([4, 4]);
          ctx.beginPath();
          ctx.ellipse(cx, cy, 88, 34, 0, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = accent;
          for (const [ax, ay] of [
            [cx - 88, cy],
            [cx + 88, cy],
            [cx, cy - 34],
            [cx, cy + 34],
          ]) {
            ctx.beginPath();
            ctx.arc(ax, ay, 2.5, 0, Math.PI * 2);
            ctx.fill();
          }
        }
        setCurrentTime(vid.currentTime);
      }
      if (isPlaying) {
        rafId = requestAnimationFrame(renderZoom);
      }
    };
    renderZoom();
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, currentTime, roi, videoUrl]);

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = '#242424';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, h / 2);
    ctx.lineTo(w, h / 2);
    ctx.stroke();

    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';
    if (motionEnergy.length > 1) {
      const maxVal = Math.max(8, ...motionEnergy);
      ctx.beginPath();
      motionEnergy.forEach((v, i) => {
        const x = (i / (motionEnergy.length - 1)) * w;
        const y = h - 8 - (v / maxVal) * (h - 18);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = 1.8;
      ctx.stroke();
      ctx.lineTo(w, h);
      ctx.lineTo(0, h);
      ctx.closePath();
      ctx.fillStyle = accent === '#ffffff' ? 'rgba(255,255,255,0.12)' : `${accent}22`;
      ctx.fill();
    }

    if (duration > 0) {
      const px = Math.max(0, Math.min(w, (currentTime / duration) * w));
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      ctx.lineTo(px, h);
      ctx.stroke();
    }
  }, [motionEnergy, currentTime, duration]);

  const stopCamera = () => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    setCameraActive(false);
    setIsRecording(false);
  };

  const startCamera = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      requestAnimationFrame(() => {
        if (liveVideoRef.current) {
          liveVideoRef.current.srcObject = stream;
          liveVideoRef.current.play().catch(() => {});
        }
      });
    } catch {
      setError(t.common.cameraError);
    }
  };

  const recordClip5s = () => {
    if (!streamRef.current) return;
    setError('');
    const chunks: BlobPart[] = [];
    const mime = MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
      ? 'video/webm;codecs=vp8'
      : MediaRecorder.isTypeSupported('video/mp4')
        ? 'video/mp4'
        : 'video/webm';

    try {
      const rec = new MediaRecorder(streamRef.current, { mimeType: mime });
      recorderRef.current = rec;
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(chunks, { type: mime });
        setNewVideoUrl(URL.createObjectURL(blob));
        stopCamera();
      };
      rec.start();
      setIsRecording(true);
      setRecCountdown(5);

      const timer = setInterval(() => {
        setRecCountdown((prev) => {
          if (prev <= 1) {
            clearInterval(timer);
            if (recorderRef.current?.state === 'recording') {
              recorderRef.current.stop();
            }
            return 0;
          }
          return prev - 1;
        });
      }, 1000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Recording not supported.');
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    stopCamera();
    setNewVideoUrl(URL.createObjectURL(file));
    e.target.value = '';
  };

  const seekTo = (timeSec: number) => {
    const vid = playbackVideoRef.current;
    if (!vid) return;
    vid.currentTime = Math.max(0, Math.min(duration || 1, timeSec));
    setCurrentTime(vid.currentTime);
  };

  const togglePlay = () => {
    const vid = playbackVideoRef.current;
    if (!vid) return;
    if (vid.paused) {
      vid.play().catch(() => {});
      setIsPlaying(true);
    } else {
      vid.pause();
      setIsPlaying(false);
    }
  };

  const extractFramesAndAnalyze = async () => {
    const vid = playbackVideoRef.current;
    if (!vid || !videoUrl || !vid.videoWidth) return;
    setLoading(true);
    setError('');

    try {
      vid.pause();
      setIsPlaying(false);

      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.min(vid.duration, 10) : 5;
      const frameCount = 12;
      const frames: Array<{ image: string; timeSec: number }> = [];
      const energySeries: number[] = [];

      const off = document.createElement('canvas');
      off.width = 320;
      off.height = 192;
      const ctx = off.getContext('2d', { willReadFrequently: true });
      if (!ctx) throw new Error('Canvas unavailable');

      let prevPixels: Uint8ClampedArray | null = null;

      for (let i = 0; i < frameCount; i++) {
        const tSec = (i / (frameCount - 1)) * Math.max(0.2, dur - 0.08);
        await new Promise<void>((resolve) => {
          const onSeeked = () => {
            vid.removeEventListener('seeked', onSeeked);
            resolve();
          };
          vid.addEventListener('seeked', onSeeked);
          vid.currentTime = tSec;
        });

        const vw = vid.videoWidth;
        const vh = vid.videoHeight;
        const cropW = vw * roi.size;
        const cropH = cropW * 0.6;
        const sx = Math.max(0, Math.min(vw - cropW, roi.x * vw - cropW / 2));
        const sy = Math.max(0, Math.min(vh - cropH, roi.y * vh - cropH / 2));

        ctx.drawImage(vid, sx, sy, cropW, cropH, 0, 0, 320, 192);
        const cur = ctx.getImageData(0, 0, 320, 192).data;

        if (prevPixels) {
          let diff = 0;
          for (let p = 0; p < cur.length; p += 16) {
            diff += Math.abs(cur[p + 1] - prevPixels[p + 1]);
          }
          energySeries.push(diff / (cur.length / 16));
        } else {
          energySeries.push(0);
        }
        prevPixels = new Uint8ClampedArray(cur);
        frames.push({ timeSec: tSec, image: off.toDataURL('image/jpeg', 0.78) });
      }

      setMotionEnergy(energySeries);

      let maxDelta = 0;
      let peakIdx = 0;
      let sumDelta = 0;
      for (let i = 0; i < energySeries.length; i++) {
        sumDelta += energySeries[i];
        if (energySeries[i] > maxDelta) {
          maxDelta = energySeries[i];
          peakIdx = i;
        }
      }
      const avgDelta = energySeries.length > 0 ? sumDelta / energySeries.length : 0;
      const peakSec = frames[peakIdx]?.timeSec ?? 0;
      const motionSummary = `avgDelta=${avgDelta.toFixed(2)}, maxDelta=${maxDelta.toFixed(2)} at t=${peakSec.toFixed(2)}s`;

      const typed = await postAnalyzeJson<LipMotionResult>('/api/analyze/lip-motion', {
        frames,
        durationSec: dur,
        motionSummary,
        language,
      });
      setResult(typed);
      onSaveResult(
        typed.primaryPhrase || t.lipMotion.noSpeech,
        `${Math.round(typed.confidence)}% · ${frameCount} frames`,
        typed,
      );
      seekTo(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Lip analysis failed');
    } finally {
      setLoading(false);
    }
  };

  const updateRoiFromPointer = (clientX: number, clientY: number) => {
    const el = videoContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    setRoi((prev) => ({
      ...prev,
      x: Math.max(prev.size / 2, Math.min(1 - prev.size / 2, (clientX - rect.left) / rect.width)),
      y: Math.max(prev.size * 0.3, Math.min(1 - prev.size * 0.3, (clientY - rect.top) / rect.height)),
    }));
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.lipMotion.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.lipMotion.subtitle}</p>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <input ref={fileInputRef} type="file" accept="video/*" onChange={handleFileChange} className="hidden" />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            <span>{t.lipMotion.uploadVideo}</span>
          </button>

          {!cameraActive ? (
            <button
              type="button"
              onClick={startCamera}
              className="inline-flex items-center gap-2 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
            >
              <Video className="w-3.5 h-3.5" />
              <span>{t.common.cameraStart}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={isRecording}
                onClick={recordClip5s}
                className="px-4 py-2 text-xs font-semibold bg-white text-black disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {isRecording ? `${t.lipMotion.recording} ${recCountdown}s` : t.lipMotion.recordBtn}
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

          {videoUrl && !cameraActive && (
            <button
              type="button"
              disabled={loading}
              onClick={extractFramesAndAnalyze}
              className="px-5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-50 whitespace-nowrap cursor-pointer"
            >
              {loading ? t.analyzing : t.analyze}
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-neutral-500 bg-[#141414] px-4 py-3 text-sm text-neutral-100 flex items-center justify-between gap-4">
          <span>{error}</span>
          <button
            type="button"
            onClick={extractFramesAndAnalyze}
            className="px-3 py-1 text-xs font-semibold bg-white text-black shrink-0 cursor-pointer"
          >
            {t.retry}
          </button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-3">
          <div className="border border-[#242424] bg-[#050505] overflow-hidden relative">
            {cameraActive ? (
              <div className="relative">
                <video ref={liveVideoRef} autoPlay playsInline muted className="w-full max-h-[440px] object-cover block scale-x-[-1]" />
                <div
                  className="absolute border border-[var(--accent)] pointer-events-none"
                  style={{
                    left: `${(roi.x - roi.size / 2) * 100}%`,
                    top: `${(roi.y - roi.size * 0.3) * 100}%`,
                    width: `${roi.size * 100}%`,
                    height: `${roi.size * 0.6 * 100}%`,
                  }}
                />
              </div>
            ) : videoUrl ? (
              <div
                ref={videoContainerRef}
                className="relative select-none touch-none cursor-crosshair"
                onPointerDown={(e) => {
                  roiDragRef.current = true;
                  updateRoiFromPointer(e.clientX, e.clientY);
                }}
                onPointerMove={(e) => {
                  if (roiDragRef.current) updateRoiFromPointer(e.clientX, e.clientY);
                }}
                onPointerUp={() => {
                  roiDragRef.current = false;
                }}
                onPointerLeave={() => {
                  roiDragRef.current = false;
                }}
              >
                <video
                  ref={playbackVideoRef}
                  src={videoUrl}
                  playsInline
                  muted
                  loop
                  onLoadedMetadata={(e) => {
                    setDuration(e.currentTarget.duration || 0);
                    setCurrentTime(0.01);
                  }}
                  onPlay={() => setIsPlaying(true)}
                  onPause={() => setIsPlaying(false)}
                  onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
                  className="w-full max-h-[440px] object-contain block mx-auto"
                />
                <div
                  className="absolute border-2 border-[var(--accent)] pointer-events-none"
                  style={{
                    left: `${(roi.x - roi.size / 2) * 100}%`,
                    top: `${(roi.y - roi.size * 0.3) * 100}%`,
                    width: `${roi.size * 100}%`,
                    height: `${roi.size * 0.6 * 100}%`,
                  }}
                >
                  <span className="absolute -top-5 left-0 text-[10px] font-mono-num bg-[var(--accent)] text-[var(--accent-ink)] px-1.5 py-0.5 whitespace-nowrap">
                    ROI MOUTH
                  </span>
                </div>
              </div>
            ) : (
              <div className="aspect-[16/10] flex flex-col items-center justify-center p-8 text-center panel-grid">
                <Video className="w-8 h-8 text-neutral-600 mb-3" />
                <p className="text-sm text-neutral-400 max-w-sm">{t.lipMotion.placeholder}</p>
                <div className="mt-4 flex gap-2">
                  <button
                    type="button"
                    onClick={startCamera}
                    className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] cursor-pointer"
                  >
                    {t.common.cameraStart}
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-4 py-2 text-xs font-medium border border-[#303030] bg-[#0e0e0e] text-neutral-200 cursor-pointer"
                  >
                    {t.lipMotion.uploadVideo}
                  </button>
                </div>
              </div>
            )}
          </div>

          {videoUrl && !cameraActive && (
            <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-3">
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-[#141414] border border-[#303030] text-neutral-100 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{isPlaying ? t.lipMotion.pause : t.lipMotion.play}</span>
                </button>
                <input
                  type="range"
                  min={0}
                  max={Math.max(0.1, duration)}
                  step={0.02}
                  value={currentTime}
                  onChange={(e) => seekTo(Number(e.target.value))}
                  className="lab-range flex-1"
                />
                <span className="font-mono-num text-xs text-neutral-300 whitespace-nowrap">
                  {currentTime.toFixed(2)}s / {duration.toFixed(2)}s
                </span>
              </div>

              <div className="flex items-center justify-between gap-4 flex-wrap text-xs text-neutral-400">
                <span>{t.lipMotion.roiHint}</span>
                <label className="flex items-center gap-2 whitespace-nowrap">
                  <span>{t.lipMotion.mouthZoom}</span>
                  <input
                    type="range"
                    min={0.18}
                    max={0.56}
                    step={0.02}
                    value={roi.size}
                    onChange={(e) => setRoi((prev) => ({ ...prev, size: Number(e.target.value) }))}
                    className="lab-range w-24"
                  />
                </label>
              </div>
            </div>
          )}

          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-300 font-medium">{t.lipMotion.motionWave}</span>
              <span className="font-mono-num text-neutral-500">
                {t.lipMotion.frameCount}: {motionEnergy.length}
              </span>
            </div>
            <canvas ref={waveCanvasRef} width={640} height={84} className="w-full h-[84px] block bg-black border border-[#1a1a1a]" />
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-neutral-300">01. {t.lipMotion.mouthZoom}</span>
              <span className="font-mono-num text-neutral-500">ROI {(roi.size * 100).toFixed(0)}%</span>
            </div>
            <canvas ref={zoomCanvasRef} width={360} height={216} className="w-full aspect-[5/3] block bg-black border border-[#242424]" />
          </div>

          {result ? (
            <>
              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <span className="text-xs text-neutral-400 block">
                      {result.speechDetected ? t.lipMotion.hypotheses : t.lipMotion.noSpeech}
                    </span>
                    <h2 className="font-display text-2xl font-semibold text-white mt-0.5">
                      “{result.primaryPhrase}”
                    </h2>
                  </div>
                  <div className="text-right shrink-0">
                    <span className="font-mono-num text-2xl font-semibold text-[var(--accent)] block">
                      {Math.round(result.confidence)}%
                    </span>
                    <button
                      type="button"
                      onClick={() => downloadJson(`lip-motion-${Date.now()}.json`, result)}
                      className="text-[11px] font-mono-num text-neutral-400 hover:text-white cursor-pointer"
                    >
                      {t.exportJson}
                    </button>
                  </div>
                </div>
                <p className="text-sm text-neutral-300 leading-relaxed">{result.summary}</p>
                <p className="text-xs text-neutral-500">{t.lipMotion.honestNote}</p>
              </div>

              <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
                <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                  {t.lipMotion.hypotheses}
                </h3>
                <div className="space-y-3">
                  {result.hypotheses.map((h, i) => (
                    <div key={i} className="space-y-1">
                      <div className="flex items-baseline justify-between gap-2 text-sm">
                        <span className="text-white font-medium">{h.phrase}</span>
                        <span className="font-mono-num text-xs text-[var(--accent)] shrink-0">
                          {Math.round(h.confidence)}%
                        </span>
                      </div>
                      <div className="h-1 bg-[#1e1e1e]">
                        <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.max(4, Math.min(100, h.confidence))}%` }} />
                      </div>
                      <p className="text-xs text-neutral-400">{h.notes}</p>
                    </div>
                  ))}
                </div>
              </div>

              {result.segments.length > 0 && (
                <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2">
                  <h3 className="text-xs font-semibold text-neutral-300 tracking-wide">
                    {t.lipMotion.segments}
                  </h3>
                  <div className="divide-y divide-[#1e1e1e]">
                    {result.segments.map((seg, i) => (
                      <button
                        key={i}
                        type="button"
                        onClick={() => seekTo(seg.timeSec)}
                        className="w-full py-2 text-left flex items-start justify-between gap-3 hover:bg-[#141414] px-1 transition-colors cursor-pointer"
                      >
                        <div className="text-xs">
                          <span className="text-white font-medium">{seg.guessedFragment}</span>
                          <span className="text-neutral-500 mx-1.5">·</span>
                          <span className="text-neutral-400">{seg.visemeCue}</span>
                        </div>
                        <span className="font-mono-num text-xs text-[var(--accent)] shrink-0">
                          {seg.timeSec.toFixed(2)}s
                        </span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </>
          ) : (
            <div className="border border-[#242424] bg-[#0a0a0a] p-4 text-xs text-neutral-400 leading-relaxed">
              {t.lipMotion.honestNote}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

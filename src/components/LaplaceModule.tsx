import { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, RefreshCw, Square, Upload } from 'lucide-react';
import type { Language, LaplaceAiResult } from '../types';
import type { Translations } from '../i18n';
import { downscaleImageDataUrl } from '../utils/canvasFilters';
import { postAnalyzeJson } from '../utils/api';

interface LaplaceModuleProps {
  t: Translations;
  language: Language;
  onSaveResult: (title: string, subtitle: string, data: LaplaceAiResult) => void;
}

const GRAVITY = 9.81;

interface SimData {
  mode: 'coin' | 'dice';
  flightSec: number;
  peakHeightCm: number;
  launchSpeedMs: number;
  spinRpm: number;
  hits: number[];
  waveform: number[];
  outcome: string;
  probabilities: number[];
}

function generateSim(
  mode: 'coin' | 'dice',
  measuredFlightSec?: number,
  measuredWave?: number[],
  measuredHits?: number[],
): SimData {
  const flightSec =
    measuredFlightSec && measuredFlightSec >= 0.2 && measuredFlightSec <= 2.4
      ? measuredFlightSec
      : mode === 'coin'
        ? 0.62 + Math.random() * 0.45
        : 0.9 + Math.random() * 0.7;

  const peakHeightCm = Math.round(((GRAVITY * flightSec * flightSec) / 8) * 1000) / 10;
  const launchSpeedMs = Math.round(GRAVITY * flightSec * 0.5 * 100) / 100;
  const spinRpm = mode === 'coin' ? Math.round(320 + Math.random() * 240) : Math.round(180 + Math.random() * 140);

  const hits =
    measuredHits && measuredHits.length > 0
      ? measuredHits
      : mode === 'coin'
        ? [0.06, 0.92]
        : [0.08, 0.22, 0.35, 0.51, 0.66, 0.81, 0.93];

  const waveform =
    measuredWave && measuredWave.length > 10
      ? measuredWave
      : Array.from({ length: 120 }, (_, i) => {
          const u = i / 119;
          let amp = 0.04 + Math.random() * 0.05;
          for (const h of hits) {
            const d = Math.abs(u - h);
            if (d < 0.03) amp += Math.exp(-d * 90) * (0.65 + Math.random() * 0.3);
          }
          return Math.min(1, amp);
        });

  if (mode === 'coin') {
    const heads = Math.max(12, Math.min(88, Math.round(50 + (Math.random() > 0.5 ? 26 : -26) + (Math.random() * 8 - 4))));
    return {
      mode,
      flightSec: Math.round(flightSec * 100) / 100,
      peakHeightCm,
      launchSpeedMs,
      spinRpm,
      hits,
      waveform,
      outcome: heads >= 50 ? 'HEADS' : 'TAILS',
      probabilities: [heads, 100 - heads],
    };
  }

  const raw = Array.from({ length: 6 }, () => 8 + Math.random() * 24);
  const sum = raw.reduce((a, b) => a + b, 0);
  const probs = raw.map((v) => Math.round((v / sum) * 100));
  probs[0] += 100 - probs.reduce((a, b) => a + b, 0);
  return {
    mode,
    flightSec: Math.round(flightSec * 100) / 100,
    peakHeightCm,
    launchSpeedMs,
    spinRpm,
    hits,
    waveform,
    outcome: String(probs.indexOf(Math.max(...probs)) + 1),
    probabilities: probs,
  };
}

export function LaplaceModule({ t, language, onSaveResult }: LaplaceModuleProps) {
  const [mode, setMode] = useState<'coin' | 'dice'>('coin');
  const [sim, setSim] = useState<SimData>(() => generateSim('coin'));
  const [progress, setProgress] = useState(0);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isListening, setIsListening] = useState(false);
  const [error, setError] = useState('');
  const [aiResult, setAiResult] = useState<LaplaceAiResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);

  const canvas3dRef = useRef<HTMLCanvasElement | null>(null);
  const waveCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const listenTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => () => stopListening(), []);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const dt = (now - last) / 1000;
      last = now;
      setProgress((prev) => {
        const next = prev + dt / Math.max(0.9, sim.flightSec * 1.45);
        return next > 1 ? 0 : next;
      });
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [isPlaying, sim.flightSec]);

  useEffect(() => {
    const canvas = canvas3dRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const w = canvas.width;
    const h = canvas.height;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';

    ctx.clearRect(0, 0, w, h);

    ctx.strokeStyle = '#1d1d1d';
    ctx.lineWidth = 1;
    const horizonY = h * 0.72;
    for (let i = -5; i <= 5; i++) {
      ctx.beginPath();
      ctx.moveTo(w / 2 + i * 36, horizonY);
      ctx.lineTo(w / 2 + i * 74, h - 10);
      ctx.stroke();
    }
    for (let r = 0; r <= 4; r++) {
      const ry = horizonY + (r / 4) * (h - 10 - horizonY);
      ctx.beginPath();
      ctx.moveTo(20, ry);
      ctx.lineTo(w - 20, ry);
      ctx.stroke();
    }

    if (sim.mode === 'coin') {
      const startX = w * 0.18;
      const endX = w * 0.82;
      const baseY = horizonY + 12;
      const maxArcPx = Math.min(h * 0.56, 80 + sim.peakHeightCm * 0.8);

      ctx.strokeStyle = '#383838';
      ctx.lineWidth = 1.4;
      ctx.setLineDash([4, 4]);
      ctx.beginPath();
      for (let i = 0; i <= 60; i++) {
        const u = i / 60;
        const x = startX + (endX - startX) * u;
        const y = baseY - 4 * u * (1 - u) * maxArcPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = accent;
      ctx.lineWidth = 2.2;
      ctx.beginPath();
      const steps = Math.max(2, Math.round(progress * 60));
      for (let i = 0; i <= steps; i++) {
        const u = i / 60;
        const x = startX + (endX - startX) * u;
        const y = baseY - 4 * u * (1 - u) * maxArcPx;
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();

      const cx = startX + (endX - startX) * progress;
      const cy = baseY - 4 * progress * (1 - progress) * maxArcPx;
      const curHeightCm = Math.max(0, 4 * progress * (1 - progress) * sim.peakHeightCm);

      const shadowScale = 0.35 + 0.65 * (1 - curHeightCm / Math.max(1, sim.peakHeightCm));
      ctx.fillStyle = 'rgba(255,255,255,0.08)';
      ctx.beginPath();
      ctx.ellipse(cx, baseY + 4, 22 * shadowScale, 6 * shadowScale, 0, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = '#404040';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.lineTo(cx, baseY);
      ctx.stroke();
      ctx.setLineDash([]);

      const angle = progress * (sim.spinRpm / 60) * sim.flightSec * Math.PI * 2;
      const ry = Math.max(3, Math.abs(Math.cos(angle)) * 24);
      ctx.fillStyle = accent === '#ffffff' ? 'rgba(255,255,255,0.16)' : `${accent}26`;
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 24, ry, 0.14, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.beginPath();
      ctx.ellipse(cx, cy, 17, ry * 0.72, 0.14, 0, Math.PI * 2);
      ctx.stroke();

      ctx.fillStyle = '#f5f5f5';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText(`h = ${curHeightCm.toFixed(1)} cm`, 18, 28);
      ctx.fillStyle = '#9a9a9a';
      ctx.fillText(`v = ${(sim.launchSpeedMs * (1 - 2 * progress)).toFixed(2)} m/s`, 18, 46);
    } else {
      const cx = w / 2;
      const cy = h * 0.48;
      const shakeOffset = Math.sin(progress * Math.PI * 10) * (1 - progress * 0.6) * 14;

      ctx.strokeStyle = '#444444';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx + shakeOffset * 0.4, cy - 68, 72, 18, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx + shakeOffset * 0.2, cy + 72, 56, 14, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.moveTo(cx - 72 + shakeOffset * 0.4, cy - 68);
      ctx.lineTo(cx - 56 + shakeOffset * 0.2, cy + 72);
      ctx.moveTo(cx + 72 + shakeOffset * 0.4, cy - 68);
      ctx.lineTo(cx + 56 + shakeOffset * 0.2, cy + 72);
      ctx.stroke();

      ctx.strokeStyle = '#5a5a5a';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      for (let i = 0; i <= 50; i++) {
        const u = (i / 50) * progress;
        const dx = cx + Math.sin(u * 23) * 38;
        const dy = cy + Math.cos(u * 17) * 46;
        if (i === 0) ctx.moveTo(dx, dy);
        else ctx.lineTo(dx, dy);
      }
      ctx.stroke();

      const dx = cx + Math.sin(progress * 23) * 38;
      const dy = cy + Math.cos(progress * 17) * 46;
      const rot = progress * Math.PI * 8;
      const size = 20;
      const verts: Array<[number, number, number]> = [
        [-1, -1, -1], [1, -1, -1], [1, 1, -1], [-1, 1, -1],
        [-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1],
      ];
      const edges: Array<[number, number]> = [
        [0,1],[1,2],[2,3],[3,0],
        [4,5],[5,6],[6,7],[7,4],
        [0,4],[1,5],[2,6],[3,7],
      ];
      const projected = verts.map(([x, y, z]) => {
        const rx = x * Math.cos(rot) - z * Math.sin(rot);
        const rz = x * Math.sin(rot) + z * Math.cos(rot);
        const ry = y * Math.cos(rot * 0.7) - rz * Math.sin(rot * 0.7);
        const fz = y * Math.sin(rot * 0.7) + rz * Math.cos(rot * 0.7);
        const p = 3.2 / (3.2 + fz * 0.45);
        return [dx + rx * size * p, dy + ry * size * p] as [number, number];
      });
      ctx.strokeStyle = accent;
      ctx.lineWidth = 2;
      for (const [a, b] of edges) {
        ctx.beginPath();
        ctx.moveTo(projected[a][0], projected[a][1]);
        ctx.lineTo(projected[b][0], projected[b][1]);
        ctx.stroke();
      }

      ctx.fillStyle = '#f5f5f5';
      ctx.font = '12px "JetBrains Mono", monospace';
      ctx.fillText(`impacts = ${sim.hits.length}`, 18, 28);
      ctx.fillStyle = '#9a9a9a';
      ctx.fillText(`spin = ${sim.spinRpm} rpm`, 18, 46);
    }
  }, [sim, progress]);

  useEffect(() => {
    const canvas = waveCanvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const w = canvas.width;
    const h = canvas.height;
    const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';

    ctx.clearRect(0, 0, w, h);

    const barW = w / sim.waveform.length;
    sim.waveform.forEach((amp, i) => {
      const bh = Math.max(2, amp * (h * 0.42));
      ctx.fillStyle = 'rgba(255,255,255,0.34)';
      ctx.fillRect(i * barW, h * 0.35 - bh / 2, Math.max(1, barW - 1), bh);
    });

    sim.hits.forEach((u) => {
      const hx = u * w;
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(hx, 0);
      ctx.lineTo(hx, h * 0.65);
      ctx.stroke();
    });

    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.8;
    ctx.beginPath();
    for (let i = 0; i <= 80; i++) {
      const u = i / 80;
      const y = h - 6 - 4 * u * (1 - u) * (h * 0.3);
      if (i === 0) ctx.moveTo(u * w, y);
      else ctx.lineTo(u * w, y);
    }
    ctx.stroke();

    const px = progress * w;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(px, 0);
    ctx.lineTo(px, h);
    ctx.stroke();
  }, [sim, progress]);

  const stopListening = () => {
    if (listenTimerRef.current) {
      window.clearTimeout(listenTimerRef.current);
      listenTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    setIsListening(false);
  };

  const listenMicForEvent = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);

      const timeBuf = new Uint8Array(analyser.fftSize);
      const samples: number[] = [];
      const hitIndices: number[] = [];
      let lastHitIdx = -10;
      const startTime = performance.now();
      const listenMs = 2400;

      setIsListening(true);
      setIsPlaying(false);

      const poll = () => {
        if (!streamRef.current) return;
        analyser.getByteTimeDomainData(timeBuf);
        let maxDev = 0;
        for (let i = 0; i < timeBuf.length; i++) {
          const dev = Math.abs(timeBuf[i] - 128) / 128;
          if (dev > maxDev) maxDev = dev;
        }
        const idx = samples.length;
        samples.push(Math.min(1, maxDev * 2.2));
        if (maxDev > 0.16 && idx - lastHitIdx > 8) {
          hitIndices.push(idx);
          lastHitIdx = idx;
        }

        if (performance.now() - startTime < listenMs) {
          listenTimerRef.current = window.setTimeout(poll, 22);
        } else {
          stopListening();
          const total = Math.max(1, samples.length - 1);
          const normHits = hitIndices.map((hi) => hi / total);
          let measuredFlight: number | undefined;
          if (hitIndices.length >= 2) {
            const dtSec = ((hitIndices[hitIndices.length - 1] - hitIndices[0]) / total) * (listenMs / 1000);
            if (dtSec >= 0.2 && dtSec <= 2.2) measuredFlight = dtSec;
          }
          setSim(generateSim(mode, measuredFlight, samples, normHits));
          setProgress(0);
          setIsPlaying(true);
        }
      };
      poll();
    } catch {
      setError(t.common.micError);
      stopListening();
    }
  };

  const handleUploadFrame = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setAiLoading(true);
    setError('');
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = async () => {
        try {
          const dataUrl = downscaleImageDataUrl(img, 960, 0.85);
          const typed = await postAnalyzeJson<LaplaceAiResult>('/api/analyze/laplace', {
            image: dataUrl,
            mode,
            measuredFlightSec: sim.flightSec,
            hitCount: sim.hits.length,
            language,
          });
          setAiResult(typed);
          onSaveResult(typed.objectType, `${typed.estimatedOutcome} · ${Math.round(typed.confidence)}%`, typed);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Frame analysis failed');
        } finally {
          setAiLoading(false);
        }
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.laplace.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.laplace.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <div className="flex items-center gap-1 p-1 bg-[#0a0a0a] border border-[#242424]">
            {(['coin', 'dice'] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMode(m);
                  setSim(generateSim(m));
                  setProgress(0);
                  setAiResult(null);
                }}
                className={`px-3 py-1.5 text-xs font-medium whitespace-nowrap cursor-pointer ${
                  mode === m ? 'bg-[var(--accent)] text-[var(--accent-ink)]' : 'text-neutral-400 hover:text-white'
                }`}
              >
                {m === 'coin' ? t.laplace.modeCoin : t.laplace.modeDice}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => {
              setSim(generateSim(mode));
              setProgress(0);
              setIsPlaying(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>{t.laplace.runSim}</span>
          </button>

          {!isListening ? (
            <button
              type="button"
              onClick={listenMicForEvent}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{t.laplace.listenMic}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={stopListening}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold bg-white text-black whitespace-nowrap cursor-pointer"
            >
              <Square className="w-3.5 h-3.5" />
              <span>{t.laplace.listening}</span>
            </button>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-neutral-500 bg-[#141414] px-4 py-3 text-sm text-neutral-100">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-3">
          <div className="border border-[#242424] bg-[#050505] panel-grid overflow-hidden">
            <canvas ref={canvas3dRef} width={720} height={380} className="w-full aspect-[72/38] block" />
          </div>

          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setIsPlaying((v) => !v)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#141414] border border-[#303030] text-neutral-100 whitespace-nowrap cursor-pointer"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? t.lipMotion.pause : t.lipMotion.play}</span>
              </button>
              <input
                type="range"
                min={0}
                max={1}
                step={0.01}
                value={progress}
                onChange={(e) => {
                  setIsPlaying(false);
                  setProgress(Number(e.target.value));
                }}
                className="lab-range flex-1"
              />
              <span className="font-mono-num text-xs text-neutral-300 whitespace-nowrap">
                {(progress * sim.flightSec).toFixed(2)}s / {sim.flightSec.toFixed(2)}s
              </span>
            </div>

            <div className="flex items-center justify-between text-[11px] text-neutral-400">
              <span>{t.laplace.audioTrack}</span>
              <span>{t.laplace.heightCurve}</span>
            </div>
            <canvas ref={waveCanvasRef} width={680} height={96} className="w-full h-[96px] block bg-black border border-[#1a1a1a]" />
          </div>
        </div>

        <div className="lg:col-span-4 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div className="border border-[#242424] bg-[#0a0a0a] p-3.5">
              <span className="text-xs text-neutral-400 block">{t.laplace.flightTime}</span>
              <span className="font-mono-num text-xl font-semibold text-white mt-1 block">
                {sim.flightSec.toFixed(2)} <span className="text-xs text-neutral-500">s</span>
              </span>
            </div>
            <div className="border border-[#242424] bg-[#0a0a0a] p-3.5">
              <span className="text-xs text-neutral-400 block">{t.laplace.peakHeight}</span>
              <span className="font-mono-num text-xl font-semibold text-[var(--accent)] mt-1 block">
                {sim.peakHeightCm.toFixed(1)} <span className="text-xs text-neutral-500">cm</span>
              </span>
            </div>
            <div className="border border-[#242424] bg-[#0a0a0a] p-3.5">
              <span className="text-xs text-neutral-400 block">{t.laplace.launchSpeed}</span>
              <span className="font-mono-num text-xl font-semibold text-white mt-1 block">
                {sim.launchSpeedMs.toFixed(2)} <span className="text-xs text-neutral-500">m/s</span>
              </span>
            </div>
            <div className="border border-[#242424] bg-[#0a0a0a] p-3.5">
              <span className="text-xs text-neutral-400 block">{t.laplace.hits}</span>
              <span className="font-mono-num text-xl font-semibold text-white mt-1 block">
                {sim.hits.length}
              </span>
            </div>
          </div>

          <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-neutral-300">{t.laplace.outcome}</span>
              <span className="font-display text-lg font-semibold text-[var(--accent)]">
                {sim.mode === 'coin'
                  ? sim.outcome === 'HEADS'
                    ? t.laplace.heads
                    : t.laplace.tails
                  : `#${sim.outcome}`}
              </span>
            </div>
            <div className="space-y-2">
              {sim.mode === 'coin'
                ? [t.laplace.heads, t.laplace.tails].map((lbl, i) => (
                    <div key={lbl} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="text-neutral-300">{lbl}</span>
                        <span className="font-mono-num text-neutral-200">{sim.probabilities[i]}%</span>
                      </div>
                      <div className="h-1.5 bg-[#1e1e1e]">
                        <div className="h-full bg-[var(--accent)]" style={{ width: `${sim.probabilities[i]}%` }} />
                      </div>
                    </div>
                  ))
                : sim.probabilities.map((p, i) => (
                    <div key={i} className="flex items-center gap-2 text-xs">
                      <span className="font-mono-num text-neutral-400 w-5">{i + 1}</span>
                      <div className="flex-1 h-2 bg-[#1e1e1e]">
                        <div className="h-full bg-[var(--accent)]" style={{ width: `${Math.min(100, p * 2.2)}%` }} />
                      </div>
                      <span className="font-mono-num text-neutral-200 w-9 text-right">{p}%</span>
                    </div>
                  ))}
            </div>
          </div>

          <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
            <input ref={fileInputRef} type="file" accept="image/*" onChange={handleUploadFrame} className="hidden" />
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-neutral-300">{t.laplace.aiCheck}</span>
              <button
                type="button"
                disabled={aiLoading}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#141414] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap cursor-pointer"
              >
                <Upload className="w-3 h-3" />
                <span>{aiLoading ? t.analyzing : t.laplace.uploadFrame}</span>
              </button>
            </div>
            {aiResult && (
              <div className="text-xs space-y-1.5 text-neutral-300 pt-2 border-t border-[#242424]">
                <p className="font-medium text-white">
                  {aiResult.objectType} · {aiResult.estimatedOutcome} ({Math.round(aiResult.confidence)}%)
                </p>
                <p className="text-neutral-400">{aiResult.summary}</p>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

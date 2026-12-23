import { useEffect, useRef, useState } from 'react';
import { Mic, Radio, RotateCcw, Square } from 'lucide-react';
import type { AcousticResult, Language } from '../types';
import type { Translations } from '../i18n';
import { postAnalyzeJson } from '../utils/api';
import { downloadJson } from '../utils/storage';

interface AcousticModuleProps {
  t: Translations;
  language: Language;
  onSaveResult: (title: string, subtitle: string, data: AcousticResult) => void;
  restoredResult?: AcousticResult | null;
}

export function AcousticModule({
  t,
  language,
  onSaveResult,
  restoredResult,
}: AcousticModuleProps) {
  const [micActive, setMicActive] = useState(false);
  const [threshold, setThreshold] = useState(0.24);
  const [tapCount, setTapCount] = useState(0);
  const [peakDb, setPeakDb] = useState(-60);
  const [dominantHz, setDominantHz] = useState(0);
  const [echoMs, setEchoMs] = useState<number | null>(null);
  const [bpm, setBpm] = useState<number | null>(null);

  const [isRecording, setIsRecording] = useState(false);
  const [aiLoading, setAiLoading] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<AcousticResult | null>(restoredResult ?? null);

  const spectrumCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const radarCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number>(0);
  const thresholdRef = useRef(threshold);
  const lastTapRef = useRef(0);
  const tapIntervalsRef = useRef<number[]>([]);
  const radarAngleRef = useRef(0);
  const radarBlipsRef = useRef<Array<{ angle: number; dist: number; life: number }>>([]);
  const statsRef = useRef({ peakDb: -60, sumDb: 0, count: 0, dominantHz: 0, hitCount: 0 });

  thresholdRef.current = threshold;

  useEffect(() => {
    if (restoredResult) setResult(restoredResult);
  }, [restoredResult]);

  useEffect(() => () => stopMic(), []);

  const stopMic = () => {
    cancelAnimationFrame(rafRef.current);
    streamRef.current?.getTracks().forEach((tr) => tr.stop());
    streamRef.current = null;
    audioCtxRef.current?.close().catch(() => {});
    audioCtxRef.current = null;
    analyserRef.current = null;
    setMicActive(false);
    setIsRecording(false);
  };

  const startMic = async () => {
    setError('');
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const ctx = new AudioContext();
      if (ctx.state === 'suspended') await ctx.resume();
      audioCtxRef.current = ctx;
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 1024;
      analyser.smoothingTimeConstant = 0.72;
      src.connect(analyser);
      analyserRef.current = analyser;
      setMicActive(true);

      const freqData = new Uint8Array(analyser.frequencyBinCount);
      const timeData = new Uint8Array(analyser.fftSize);
      const sampleRate = ctx.sampleRate;

      const loop = () => {
        if (!analyserRef.current) return;
        analyser.getByteFrequencyData(freqData);
        analyser.getByteTimeDomainData(timeData);

        const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#ffffff';

        let maxDev = 0;
        for (let i = 0; i < timeData.length; i++) {
          const d = Math.abs(timeData[i] - 128) / 128;
          if (d > maxDev) maxDev = d;
        }
        const db = maxDev > 0.001 ? Math.max(-60, Math.round(20 * Math.log10(maxDev))) : -60;
        setPeakDb(db);

        let maxBin = 0;
        let maxVal = 0;
        for (let i = 1; i < freqData.length; i++) {
          if (freqData[i] > maxVal) {
            maxVal = freqData[i];
            maxBin = i;
          }
        }
        const domHz = Math.round((maxBin * sampleRate) / analyser.fftSize);
        if (maxVal > 35) setDominantHz(domHz);

        statsRef.current.peakDb = Math.max(statsRef.current.peakDb, db);
        statsRef.current.sumDb += db;
        statsRef.current.count += 1;
        statsRef.current.dominantHz = domHz;

        const now = performance.now();
        if (maxDev > thresholdRef.current && now - lastTapRef.current > 180) {
          if (lastTapRef.current > 0) {
            const interval = now - lastTapRef.current;
            if (interval < 2600) {
              tapIntervalsRef.current = [...tapIntervalsRef.current.slice(-5), interval];
              const avgMs =
                tapIntervalsRef.current.reduce((a, b) => a + b, 0) /
                tapIntervalsRef.current.length;
              setBpm(Math.round(60000 / avgMs));
            }
          }
          lastTapRef.current = now;
          statsRef.current.hitCount += 1;
          setTapCount((c) => c + 1);
          radarBlipsRef.current.push({
            angle: radarAngleRef.current,
            dist: Math.min(0.92, 0.25 + (1 - Math.min(1, maxDev)) * 0.65),
            life: 1,
          });
        }

        const sCanvas = spectrumCanvasRef.current;
        if (sCanvas && sCanvas.width > 0 && sCanvas.height > 0) {
          const sCtx = sCanvas.getContext('2d');
          if (sCtx) {
            const sw = sCanvas.width;
            const sh = sCanvas.height;
            sCtx.clearRect(0, 0, sw, sh);
            const bars = 64;
            const step = Math.floor(freqData.length / 2 / bars);
            const bw = sw / bars;
            for (let b = 0; b < bars; b++) {
              const v = freqData[b * step] / 255;
              const bh = Math.max(2, v * (sh - 10));
              sCtx.fillStyle = accent;
              sCtx.globalAlpha = v > 0.72 ? 1 : 0.35 + v * 0.65;
              sCtx.fillRect(b * bw + 1, sh - bh, Math.max(1, bw - 2), bh);
            }
            sCtx.globalAlpha = 1;
          }
        }

        const wCanvas = waterfallCanvasRef.current;
        if (wCanvas && wCanvas.width > 0 && wCanvas.height > 4) {
          const wCtx = wCanvas.getContext('2d', { willReadFrequently: true });
          if (wCtx) {
            const ww = wCanvas.width;
            const wh = wCanvas.height;
            const snapshot = wCtx.getImageData(0, 0, ww, wh - 2);
            wCtx.putImageData(snapshot, 0, 2);
            const bins = Math.min(128, Math.floor(freqData.length / 2));
            const colW = ww / bins;
            for (let i = 0; i < bins; i++) {
              const v = freqData[i] / 255;
              const tone = v < 0.06 ? 0 : Math.min(255, Math.round(v * 255));
              wCtx.fillStyle = `rgb(${tone},${tone},${tone})`;
              wCtx.fillRect(i * colW, 0, Math.ceil(colW), 2);
            }
          }
        }

        const rCanvas = radarCanvasRef.current;
        if (rCanvas && rCanvas.width > 0 && rCanvas.height > 0) {
          const rCtx = rCanvas.getContext('2d');
          if (rCtx) {
            const rw = rCanvas.width;
            const rh = rCanvas.height;
            const cx = rw / 2;
            const cy = rh / 2;
            const maxR = Math.min(cx, cy) - 12;

            rCtx.clearRect(0, 0, rw, rh);
            rCtx.strokeStyle = '#242424';
            rCtx.lineWidth = 1;
            for (const f of [0.25, 0.5, 0.75, 1]) {
              rCtx.beginPath();
              rCtx.arc(cx, cy, maxR * f, 0, Math.PI * 2);
              rCtx.stroke();
            }
            rCtx.beginPath();
            rCtx.moveTo(cx - maxR, cy);
            rCtx.lineTo(cx + maxR, cy);
            rCtx.moveTo(cx, cy - maxR);
            rCtx.lineTo(cx, cy + maxR);
            rCtx.stroke();

            radarAngleRef.current = (radarAngleRef.current + 0.045) % (Math.PI * 2);
            const sx = cx + Math.cos(radarAngleRef.current) * maxR;
            const sy = cy + Math.sin(radarAngleRef.current) * maxR;
            rCtx.strokeStyle = accent;
            rCtx.lineWidth = 1.6;
            rCtx.beginPath();
            rCtx.moveTo(cx, cy);
            rCtx.lineTo(sx, sy);
            rCtx.stroke();

            const normDb = Math.max(0.05, (db + 60) / 60);
            rCtx.strokeStyle = 'rgba(255,255,255,0.35)';
            rCtx.lineWidth = 1.2;
            rCtx.beginPath();
            rCtx.arc(cx, cy, maxR * normDb, 0, Math.PI * 2);
            rCtx.stroke();

            radarBlipsRef.current = radarBlipsRef.current
              .map((bl) => ({ ...bl, life: bl.life - 0.015 }))
              .filter((bl) => bl.life > 0);
            radarBlipsRef.current.forEach((bl) => {
              const bx = cx + Math.cos(bl.angle) * maxR * bl.dist;
              const by = cy + Math.sin(bl.angle) * maxR * bl.dist;
              rCtx.fillStyle = `rgba(255, 255, 255, ${bl.life})`;
              rCtx.beginPath();
              rCtx.arc(bx, by, 4 + (1 - bl.life) * 8, 0, Math.PI * 2);
              rCtx.fill();
            });
          }
        }

        rafRef.current = requestAnimationFrame(loop);
      };
      rafRef.current = requestAnimationFrame(loop);
    } catch {
      setError(t.common.micError);
    }
  };

  const sendSonarPing = () => {
    if (!audioCtxRef.current || !analyserRef.current) return;
    const ctx = audioCtxRef.current;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(2200, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1400, ctx.currentTime + 0.07);
    gain.gain.setValueAtTime(0.001, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.32, ctx.currentTime + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.09);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.1);

    const start = performance.now();
    const buf = new Uint8Array(analyserRef.current.fftSize);
    let peakSeen = false;
    const probe = () => {
      if (!analyserRef.current) return;
      analyserRef.current.getByteTimeDomainData(buf);
      let dev = 0;
      for (let i = 0; i < buf.length; i++) {
        dev = Math.max(dev, Math.abs(buf[i] - 128) / 128);
      }
      const elapsed = performance.now() - start;
      if (dev > 0.12) peakSeen = true;
      if (elapsed > 140 && peakSeen && dev < 0.04) {
        setEchoMs(Math.round(elapsed));
        return;
      }
      if (elapsed < 900) setTimeout(probe, 20);
      else setEchoMs(Math.round(elapsed));
    };
    setTimeout(probe, 40);
  };

  const record4sAndAnalyze = () => {
    if (!streamRef.current) return;
    setError('');
    statsRef.current = { peakDb: -60, sumDb: 0, count: 0, dominantHz: 0, hitCount: 0 };

    const mime = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
      ? 'audio/webm;codecs=opus'
      : MediaRecorder.isTypeSupported('audio/mp4')
        ? 'audio/mp4'
        : 'audio/webm';

    try {
      const rec = new MediaRecorder(streamRef.current, { mimeType: mime });
      const chunks: BlobPart[] = [];
      rec.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunks.push(ev.data);
      };
      rec.onstop = async () => {
        setIsRecording(false);
        setAiLoading(true);
        try {
          const blob = new Blob(chunks, { type: mime });
          const dataUrl = await new Promise<string>((resolve) => {
            const r = new FileReader();
            r.onload = () => resolve(String(r.result));
            r.readAsDataURL(blob);
          });
          const s = statsRef.current;
          const typed = await postAnalyzeJson<AcousticResult>('/api/analyze/acoustic', {
            audio: dataUrl,
            stats: {
              peakDb: s.peakDb,
              avgDb: s.count > 0 ? s.sumDb / s.count : -60,
              hitCount: s.hitCount,
              dominantHz: s.dominantHz,
              durationSec: 4,
            },
            language,
          });
          setResult(typed);
          onSaveResult(typed.primarySource, `${typed.category} · ${Math.round(typed.confidence)}%`, typed);
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Audio analysis failed');
        } finally {
          setAiLoading(false);
        }
      };

      rec.start();
      setIsRecording(true);
      setTimeout(() => {
        if (rec.state === 'recording') rec.stop();
      }, 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Audio recording unavailable');
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] pb-4">
        <div>
          <h1 className="font-display text-2xl sm:text-3xl font-semibold tracking-tight text-white">
            {t.acoustic.title}
          </h1>
          <p className="text-sm text-neutral-400 mt-1 max-w-2xl">{t.acoustic.subtitle}</p>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          {!micActive ? (
            <button
              type="button"
              onClick={startMic}
              className="inline-flex items-center gap-2 px-5 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
            >
              <Mic className="w-3.5 h-3.5" />
              <span>{t.acoustic.startMic}</span>
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={sendSonarPing}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 whitespace-nowrap cursor-pointer"
              >
                <Radio className="w-3.5 h-3.5" />
                <span>{t.acoustic.pingBtn}</span>
              </button>
              <button
                type="button"
                disabled={isRecording || aiLoading}
                onClick={record4sAndAnalyze}
                className="px-4 py-2 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] disabled:opacity-60 whitespace-nowrap cursor-pointer"
              >
                {isRecording ? t.acoustic.recording5s : aiLoading ? t.analyzing : t.acoustic.recordAnalyze}
              </button>
              <button
                type="button"
                onClick={stopMic}
                className="inline-flex items-center gap-1 px-3 py-2 text-xs bg-[#0e0e0e] border border-[#303030] text-neutral-200 whitespace-nowrap cursor-pointer"
              >
                <Square className="w-3.5 h-3.5" />
                <span>{t.acoustic.stopMic}</span>
              </button>
            </>
          )}
        </div>
      </div>

      {error && (
        <div className="border border-neutral-500 bg-[#141414] px-4 py-3 text-sm text-neutral-100">
          {error}
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-5 gap-3">
        <div className="border border-[#242424] bg-[#0a0a0a] p-3">
          <span className="text-xs text-neutral-400 block">{t.acoustic.peakDb}</span>
          <span className="font-mono-num text-xl font-semibold text-white mt-0.5 block">
            {peakDb} <span className="text-xs text-neutral-500">dB</span>
          </span>
        </div>
        <div className="border border-[#242424] bg-[#0a0a0a] p-3">
          <span className="text-xs text-neutral-400 block">{t.acoustic.dominantHz}</span>
          <span className="font-mono-num text-xl font-semibold text-white mt-0.5 block">
            {dominantHz} <span className="text-xs text-neutral-500">Hz</span>
          </span>
        </div>
        <div className="border border-[#242424] bg-[#0a0a0a] p-3">
          <span className="text-xs text-neutral-400 block">{t.acoustic.tapCount}</span>
          <div className="flex items-baseline justify-between mt-0.5">
            <span className="font-mono-num text-xl font-semibold text-[var(--accent)]">{tapCount}</span>
            {tapCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  setTapCount(0);
                  setBpm(null);
                  tapIntervalsRef.current = [];
                }}
                className="text-neutral-500 hover:text-white cursor-pointer"
                aria-label={t.reset}
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>
        <div className="border border-[#242424] bg-[#0a0a0a] p-3">
          <span className="text-xs text-neutral-400 block">{t.acoustic.bpmLabel}</span>
          <span className="font-mono-num text-xl font-semibold text-white mt-0.5 block">
            {bpm ?? '—'} <span className="text-xs text-neutral-500">BPM</span>
          </span>
        </div>
        <div className="border border-[#242424] bg-[#0a0a0a] p-3">
          <span className="text-xs text-neutral-400 block">{t.acoustic.echoMs}</span>
          <span className="font-mono-num text-xl font-semibold text-white mt-0.5 block">
            {echoMs ?? '—'} <span className="text-xs text-neutral-500">ms</span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 space-y-4">
          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="text-neutral-300 font-medium">{t.acoustic.spectrum}</span>
              <label className="flex items-center gap-2 text-neutral-400 whitespace-nowrap">
                <span>{t.acoustic.threshold}</span>
                <input
                  type="range"
                  min={0.08}
                  max={0.75}
                  step={0.02}
                  value={threshold}
                  onChange={(e) => setThreshold(Number(e.target.value))}
                  className="lab-range w-20"
                />
                <span className="font-mono-num text-neutral-200">{threshold.toFixed(2)}</span>
              </label>
            </div>
            <canvas ref={spectrumCanvasRef} width={640} height={150} className="w-full h-[150px] block bg-black border border-[#1a1a1a]" />
          </div>

          <div className="border border-[#242424] bg-[#0a0a0a] p-3 space-y-2">
            <span className="text-xs text-neutral-300 font-medium block">{t.acoustic.waterfall}</span>
            <canvas ref={waterfallCanvasRef} width={640} height={170} className="w-full h-[170px] block bg-black border border-[#1a1a1a]" />
          </div>
        </div>

        <div className="lg:col-span-5 space-y-4">
          <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-2">
            <span className="text-xs text-neutral-300 font-medium block">{t.acoustic.radar}</span>
            <canvas ref={radarCanvasRef} width={280} height={280} className="w-full max-w-[260px] mx-auto block" />
            {!micActive && (
              <p className="text-xs text-neutral-500 text-center">{t.acoustic.placeholder}</p>
            )}
          </div>

          {result && (
            <div className="border border-[#242424] bg-[#0a0a0a] p-4 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <span className="text-xs text-neutral-400 block">
                    {result.category} · {t.acoustic.intensity}: {result.intensityLevel}
                  </span>
                  <h2 className="font-display text-xl font-semibold text-white mt-0.5">
                    {result.primarySource}
                  </h2>
                </div>
                <div className="text-right shrink-0">
                  <span className="font-mono-num text-xl font-semibold text-[var(--accent)] block">
                    {Math.round(result.confidence)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => downloadJson(`acoustic-${Date.now()}.json`, result)}
                    className="text-[11px] font-mono-num text-neutral-400 hover:text-white cursor-pointer"
                  >
                    {t.exportJson}
                  </button>
                </div>
              </div>
              <p className="text-sm text-neutral-300 leading-relaxed">{result.summary}</p>
              <p className="text-xs text-neutral-400">{result.patternDescription}</p>
              {result.possibleCauses.length > 0 && (
                <div className="pt-2 border-t border-[#242424]">
                  <span className="text-xs font-semibold text-neutral-300 block mb-1">
                    {t.acoustic.causesTitle}
                  </span>
                  <ul className="text-xs text-neutral-400 space-y-1">
                    {result.possibleCauses.map((c, i) => (
                      <li key={i}>· {c}</li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

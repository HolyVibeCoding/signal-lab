// MediaRecorder API wrapper supporting BOTH composite canvas export AND
// live webcam / front-camera capture with safe track cleanup, error handling,
// audio track fallback, and mobile-safe Blob URL revocation.

export class CanvasRecorder {
  constructor() {
    this.recorder = null;
    this.canvasStream = null;
    this.audioStream = null;
    this.externalStream = null;
    this.combinedStream = null;
    this.chunks = [];
    this.isRecording = false;
    this.hasAudio = false;
    this.mode = 'composite'; // 'composite' | 'camera'
    this.startedAt = 0;
    this.mimeType = CanvasRecorder.detectMimeType(true);
  }

  static isSupported() {
    return typeof window !== 'undefined' && typeof window.MediaRecorder !== 'undefined';
  }

  static isCanvasSupported() {
    return (
      CanvasRecorder.isSupported() &&
      typeof HTMLCanvasElement !== 'undefined' &&
      typeof HTMLCanvasElement.prototype.captureStream === 'function'
    );
  }

  static isCameraSupported() {
    return (
      CanvasRecorder.isSupported() &&
      typeof navigator !== 'undefined' &&
      Boolean(navigator.mediaDevices && typeof navigator.mediaDevices.getUserMedia === 'function')
    );
  }

  static isSafariOrIOS() {
    if (typeof navigator === 'undefined') return false;
    const ua = navigator.userAgent || '';
    const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isSafari = /Safari/i.test(ua) && !/Chrome|Chromium|CriOS|Edg|OPR|Android|Firefox|FxiOS/i.test(ua);
    return isIOS || isSafari;
  }

  static _isMimeSupported(mime) {
    if (!mime || !CanvasRecorder.isSupported()) return false;
    if (typeof MediaRecorder.isTypeSupported !== 'function') return false;
    try {
      return Boolean(MediaRecorder.isTypeSupported(mime));
    } catch {
      return false;
    }
  }

  static getCodecCandidates(includeAudio = true) {
    const webmAudio = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const webmVideo = [
      'video/webm;codecs=vp9',
      'video/webm;codecs=vp8',
      'video/webm',
    ];
    const mp4Audio = [
      'video/mp4;codecs=avc1.42E01E,mp4a.40.2',
      'video/mp4;codecs=h264,aac',
      'video/mp4;codecs=avc1.4D401E,mp4a.40.2',
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ];
    const mp4Video = [
      'video/mp4;codecs=avc1.42E01E',
      'video/mp4;codecs=avc1.4D401E',
      'video/mp4;codecs=h264',
      'video/mp4;codecs=avc1',
      'video/mp4',
    ];

    const preferMp4 = CanvasRecorder.isSafariOrIOS();
    if (includeAudio) {
      return preferMp4 ? [...mp4Audio, ...webmAudio] : [...webmAudio, ...mp4Audio];
    }
    return preferMp4 ? [...mp4Video, ...webmVideo] : [...webmVideo, ...mp4Video];
  }

  static getSupportedMimeTypes(includeAudio = true) {
    return CanvasRecorder.getCodecCandidates(includeAudio).filter((m) => CanvasRecorder._isMimeSupported(m));
  }

  static detectMimeType(includeAudio = true) {
    if (!CanvasRecorder.isSupported()) return '';
    const supported = CanvasRecorder.getSupportedMimeTypes(includeAudio);
    return supported[0] || '';
  }

  static getCodecLabel(mime) {
    if (!mime) return 'Auto';
    const low = mime.toLowerCase();
    if (low.includes('mp4')) {
      if (low.includes('avc1') || low.includes('h264')) return 'MP4 / H.264';
      return 'MP4';
    }
    if (low.includes('webm')) {
      if (low.includes('vp9')) return 'WebM / VP9';
      if (low.includes('vp8')) return 'WebM / VP8';
      return 'WebM';
    }
    return mime.split(';')[0];
  }

  static getSupportedCodecsSummary() {
    const supportedAll = CanvasRecorder.getSupportedMimeTypes(true);
    const vp9 = supportedAll.some((m) => m.includes('vp9'));
    const vp8 = supportedAll.some((m) => m.includes('vp8'));
    const mp4 = supportedAll.some((m) => m.includes('mp4'));
    const active = supportedAll[0] || CanvasRecorder.detectMimeType(false);
    return {
      active,
      activeLabel: CanvasRecorder.getCodecLabel(active),
      preferMp4: CanvasRecorder.isSafariOrIOS(),
      vp9,
      vp8,
      mp4,
    };
  }

  _stopTracks() {
    for (const s of [this.canvasStream, this.audioStream, this.externalStream, this.combinedStream]) {
      if (!s) continue;
      try {
        for (const track of s.getTracks()) {
          track.stop();
        }
      } catch {
        // ignore track stop errors
      }
    }
    this.canvasStream = null;
    this.audioStream = null;
    this.externalStream = null;
    this.combinedStream = null;
    this.hasAudio = false;
  }

  _beginRecorder(stream, onError, bitrate = 4_000_000) {
    const candidates = CanvasRecorder.getSupportedMimeTypes(this.hasAudio);
    const targetBitrate = Number.isFinite(bitrate) && bitrate > 500_000 ? Math.round(bitrate) : 4_000_000;

    this.chunks = [];
    this.recorder = null;
    this.mimeType = '';

    // Try each supported codec in platform-preferred order before bare constructor fallback
    for (const candidate of candidates) {
      try {
        this.recorder = new MediaRecorder(stream, {
          mimeType: candidate,
          videoBitsPerSecond: targetBitrate,
        });
        this.mimeType = this.recorder.mimeType || candidate;
        break;
      } catch {
        try {
          this.recorder = new MediaRecorder(stream, { mimeType: candidate });
          this.mimeType = this.recorder.mimeType || candidate;
          break;
        } catch {
          // try next codec
        }
      }
    }

    if (!this.recorder) {
      try {
        this.recorder = new MediaRecorder(stream);
        this.mimeType = this.recorder.mimeType || '';
      } catch (fallbackErr) {
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        throw fallbackErr;
      }
    }

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) {
        this.chunks.push(e.data);
      }
    };

    this.recorder.onerror = (event) => {
      const err = event?.error || new Error('MediaRecorder encountered an encoding error.');
      this.chunks = [];
      this.isRecording = false;
      this.recorder = null;
      this._stopTracks();
      onError?.(err);
    };

    // Safari/iOS produces more reliable MP4 containers with 1000ms timeslice
    const timeslice = CanvasRecorder.isSafariOrIOS() ? 1000 : 250;
    try {
      this.recorder.start(timeslice);
    } catch {
      try {
        this.recorder.start();
      } catch (startErr) {
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        throw startErr;
      }
    }
    this.isRecording = true;
    this.startedAt = performance.now();
  }

  start(canvas, fps = 30, options = {}) {
    if (!CanvasRecorder.isCanvasSupported()) {
      throw new Error('Canvas MediaRecorder capture is not supported in this browser.');
    }
    if (this.isRecording) return;

    const { audioEl = null, extraAudioStream = null, onError = null, bitrate = 4_000_000 } = options;
    this.mode = options.mode || 'composite';
    this.canvasStream = canvas.captureStream(fps);
    const tracks = [...this.canvasStream.getVideoTracks()];
    this.hasAudio = false;

    // Option A: attach mic/camera audio tracks from an existing stream
    if (extraAudioStream && typeof extraAudioStream.getAudioTracks === 'function') {
      const aTracks = extraAudioStream.getAudioTracks().filter((t) => t.readyState === 'live');
      if (aTracks.length > 0) {
        tracks.push(aTracks[0].clone());
        this.hasAudio = true;
      }
    } else if (audioEl && !audioEl.muted) {
      // Option B: capture audio from playing HTMLVideoElement
      try {
        const cap =
          typeof audioEl.captureStream === 'function'
            ? audioEl.captureStream()
            : typeof audioEl.mozCaptureStream === 'function'
              ? audioEl.mozCaptureStream()
              : null;
        if (cap) {
          const audioTracks = cap.getAudioTracks();
          if (audioTracks.length > 0) {
            this.audioStream = cap;
            tracks.push(audioTracks[0]);
            this.hasAudio = true;
          }
        }
      } catch {
        // Fallback silently to video-only recording
      }
    }

    this.combinedStream = new MediaStream(tracks);
    this._beginRecorder(this.combinedStream, onError, bitrate);
  }

  startStream(stream, options = {}) {
    if (!CanvasRecorder.isSupported()) {
      throw new Error('MediaRecorder API is not supported in this browser.');
    }
    if (this.isRecording) return;
    if (!stream) {
      throw new Error('No camera media stream available.');
    }

    const { onError = null, bitrate = 4_000_000 } = options;
    this.mode = 'camera';
    this.externalStream = stream;
    this.hasAudio = stream.getAudioTracks().length > 0;
    this._beginRecorder(stream, onError, bitrate);
  }

  stop() {
    return new Promise((resolve) => {
      if (!this.isRecording || !this.recorder) {
        this._stopTracks();
        resolve(null);
        return;
      }

      const rec = this.recorder;
      const hadAudio = this.hasAudio;
      const mode = this.mode;

      rec.onstop = () => {
        const chunkType = this.chunks[0]?.type || '';
        const finalMime = rec.mimeType || this.mimeType || chunkType || (CanvasRecorder.isSafariOrIOS() ? 'video/mp4' : 'video/webm');
        const blob = new Blob(this.chunks, { type: finalMime });
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        resolve({ blob, mime: finalMime, hasAudio: hadAudio, mode });
      };

      try {
        if (rec.state === 'recording' && typeof rec.requestData === 'function') {
          try { rec.requestData(); } catch {}
        }
        rec.stop();
      } catch {
        this.chunks = [];
        this.isRecording = false;
        this.recorder = null;
        this._stopTracks();
        resolve(null);
      }
    });
  }

  elapsedMs() {
    if (!this.isRecording) return 0;
    return performance.now() - this.startedAt;
  }
}

export function triggerDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.rel = 'noopener';
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 30_000);
}

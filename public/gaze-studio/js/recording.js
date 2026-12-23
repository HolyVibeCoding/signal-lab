// Media recording, live camera capture (clean / overlay / +3D PiP),
// PNG snapshot export, and 3D Wavefront .obj mesh export.

import { APP_CONFIG } from './config.js';
import { CanvasRecorder, triggerDownload } from './exporter.js';

export const CAMERA_RESOLUTIONS = Object.freeze({
  '720p': { w: 1280, h: 720, bitrate: 4_000_000 },
  '1080p': { w: 1920, h: 1080, bitrate: 7_500_000 },
});

function timestampSlug() {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

export function renderCompositeRecordFrame({ el, recordCanvas, recordCtx, state, t }) {
  const vw = el.overlayCanvas.width;
  const vh = el.overlayCanvas.height;
  if (!vw || !vh) return;

  const includeDock = el.chkBurnTelemetry.checked;
  const dockH = includeDock ? Math.round(vh * 0.27) : 0;
  const totalW = vw;
  const totalH = vh + dockH;

  if (recordCanvas.width !== totalW || recordCanvas.height !== totalH) {
    recordCanvas.width = totalW;
    recordCanvas.height = totalH;
  }

  recordCtx.fillStyle = '#050d14';
  recordCtx.fillRect(0, 0, totalW, totalH);
  recordCtx.drawImage(el.overlayCanvas, 0, 0, vw, vh);

  if (!includeDock) return;

  const dockY = vh;
  recordCtx.fillStyle = '#081521';
  recordCtx.fillRect(0, dockY, totalW, dockH);
  recordCtx.strokeStyle = 'rgba(148,200,224,0.2)';
  recordCtx.lineWidth = 1;
  recordCtx.beginPath();
  recordCtx.moveTo(0, dockY + 0.5);
  recordCtx.lineTo(totalW, dockY + 0.5);
  recordCtx.stroke();

  const pad = Math.round(totalH * 0.014);
  const headerH = Math.round(dockH * 0.19);
  const leftW = Math.round(totalW * 0.34);
  const rightX = pad + leftW + pad;
  const rightW = totalW - rightX - pad;
  const innerH = dockH - pad * 2 - headerH;

  recordCtx.fillStyle = '#0b1c2c';
  recordCtx.fillRect(pad, dockY + pad, leftW, headerH);
  recordCtx.fillStyle = state.accentHex;
  recordCtx.font = `700 ${Math.max(10, Math.round(headerH * 0.48))}px ui-monospace, monospace`;
  recordCtx.textBaseline = 'middle';
  recordCtx.fillText(t('eyeDetail').toUpperCase(), pad + 8, dockY + pad + headerH * 0.5);
  if (el.eyeDetailCanvas.width > 0 && el.eyeDetailCanvas.height > 0) {
    recordCtx.drawImage(el.eyeDetailCanvas, pad, dockY + pad + headerH, leftW, innerH);
  }

  recordCtx.fillStyle = '#0b1c2c';
  recordCtx.fillRect(rightX, dockY + pad, rightW, headerH);
  recordCtx.fillStyle = state.accentHex;
  recordCtx.fillText(t('eyeMovement').toUpperCase(), rightX + 8, dockY + pad + headerH * 0.5);
  if (el.movementChartCanvas.width > 0 && el.movementChartCanvas.height > 0) {
    recordCtx.drawImage(el.movementChartCanvas, rightX, dockY + pad + headerH, rightW, innerH);
  }
}

export function exportPngSnapshot({ el, recordCanvas, recordCtx, state, t, showToast }) {
  if (!state.hasMedia && !state.isCameraRecording) {
    showToast(t('toastNoMediaExport'));
    return;
  }
  const vw = el.overlayCanvas.width;
  const vh = el.overlayCanvas.height;
  if (!vw || !vh) {
    showToast(t('toastNoMediaExport'));
    return;
  }

  let targetCanvas = el.overlayCanvas;
  if (el.chkBurnTelemetry?.checked && !state.isCameraRecording) {
    renderCompositeRecordFrame({ el, recordCanvas, recordCtx, state, t });
    targetCanvas = recordCanvas;
  }

  const filename = `gaze-snapshot-${timestampSlug()}.png`;
  targetCanvas.toBlob((blob) => {
    if (!blob) return;
    triggerDownload(blob, filename);
    showToast(t('toastPngSaved', { name: filename }));
  }, 'image/png');
}

export function exportFaceMeshOBJ({ face3d, t, showToast }) {
  const objText = face3d.exportOBJ('GazeFaceMesh');
  const blob = new Blob([objText], { type: 'text/plain;charset=utf-8' });
  const filename = `gaze-face-mesh-${timestampSlug()}.obj`;
  triggerDownload(blob, filename);
  showToast(t('toastObjSaved', { name: filename }));
}

export function cleanupCameraPreview(el, state) {
  state.isCameraRecording = false;
  el.cameraPreview.classList.remove('camera-active');
  el.cameraPreview.hidden = true;
  const streams = [el.cameraPreview.srcObject, state.cameraStream];
  for (const stream of streams) {
    if (stream && typeof stream.getTracks === 'function') {
      for (const track of stream.getTracks()) {
        try { track.stop(); } catch {}
      }
    }
  }
  el.cameraPreview.srcObject = null;
  state.cameraStream = null;
}

export function setRecordingUI(el, active, t, updateDiagnosticsUI) {
  el.btnRecord.classList.toggle('recording', active);
  el.btnRecordDrawer.classList.toggle('recording', active);
  el.recordLabel.textContent = active ? t('stop') : t('record');
  el.recordDrawerLabel.textContent = active ? t('stopRecording') : t('startRecording');
  el.recBadge.hidden = !active;
  updateDiagnosticsUI();
}

export function closeRecPreviewModal(el) {
  el.recPreviewModal.hidden = true;
  el.recPreviewVideo.pause();
}

export function updateCodecMeta(el) {
  if (!el.metaRec) return;
  if (!CanvasRecorder.isSupported()) {
    el.metaRec.textContent = 'Unsupported';
    if (el.metaCodecs) el.metaCodecs.textContent = '—';
    return;
  }
  const s = CanvasRecorder.getSupportedCodecsSummary();
  el.metaRec.textContent = s.activeLabel || 'Auto';
  if (el.metaCodecs) {
    const tags = [];
    if (s.vp9) tags.push('VP9');
    if (s.vp8) tags.push('VP8');
    if (s.mp4) tags.push('MP4');
    el.metaCodecs.textContent = tags.length > 0 ? tags.join(' · ') : 'Auto';
  }
}

export async function toggleRecording(ctx) {
  const {
    el,
    state,
    recorder,
    tracker,
    heatmap,
    rawFrameCanvas,
    recordCanvas,
    recordCtx,
    t,
    showToast,
    setStartScreenVisible,
    initAutoTracker,
    loadVideoBlob,
    isPaused,
    togglePlayPause,
    updateDiagnosticsUI,
  } = ctx;

  if (!CanvasRecorder.isSupported()) {
    showToast(t('toastRecUnsupported'), 4000);
    return;
  }

  // STOP active recording
  if (recorder.isRecording) {
    const result = await recorder.stop();
    cleanupCameraPreview(el, state);
    setRecordingUI(el, false, t, updateDiagnosticsUI);

    if (result && result.blob.size > 0) {
      if (state.recordedUrl) URL.revokeObjectURL(state.recordedUrl);
      const ext = result.mime.includes('mp4') ? 'mp4' : 'webm';
      state.recordedBlob = result.blob;
      state.recordedFilename = `gaze-capture-${timestampSlug()}.${ext}`;
      state.recordedUrl = URL.createObjectURL(result.blob);

      if (state.autoLoadRecording) {
        loadVideoBlob(result.blob, state.recordedFilename, t('toastRecAutoLoaded'));
      }

      el.recPreviewVideo.src = state.recordedUrl;
      const mb = (result.blob.size / (1024 * 1024)).toFixed(2);
      el.recMetaText.textContent = `${state.recordedFilename} · ${mb} MB · ${result.mime.split(';')[0]}${result.hasAudio ? ' · Audio' : ''}`;
      el.recPreviewModal.hidden = false;
    } else {
      showToast(t('toastRecEmpty'));
    }
    return;
  }

  // START Live Camera recording (720p/1080p, facingMode, clean / overlay / +3D)
  if (state.recordSource === 'camera') {
    if (!CanvasRecorder.isCameraSupported()) {
      showToast(t('toastCameraUnsupported'), 4000);
      return;
    }
    const resCfg = CAMERA_RESOLUTIONS[state.cameraResolution] || CAMERA_RESOLUTIONS['720p'];
    const facing = state.cameraFacing === 'environment' ? 'environment' : 'user';
    const captureMode = state.cameraCaptureMode || 'clean';

    const requestCam = async (videoConstraints, wantAudio) => {
      try {
        return await navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: wantAudio });
      } catch (err) {
        if (!wantAudio) throw err;
        return navigator.mediaDevices.getUserMedia({ video: videoConstraints, audio: false });
      }
    };

    try {
      let stream;
      try {
        stream = await requestCam(
          { facingMode: { ideal: facing }, width: { ideal: resCfg.w }, height: { ideal: resCfg.h } },
          state.captureAudio
        );
      } catch {
        try {
          stream = await requestCam(
            { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
            state.captureAudio
          );
        } catch {
          stream = await requestCam({ facingMode: { ideal: facing } }, state.captureAudio);
        }
      }

      el.cameraPreview.muted = true;
      el.cameraPreview.setAttribute('playsinline', '');
      el.cameraPreview.setAttribute('webkit-playsinline', '');
      el.cameraPreview.setAttribute('muted', '');
      el.cameraPreview.srcObject = stream;
      el.cameraPreview.hidden = false;
      el.cameraPreview.classList.add('camera-active');
      await el.cameraPreview.play().catch(() => {});

      state.cameraStream = stream;
      state.cameraLastDetectTs = 0;
      state.cameraFrameSeq = 0;
      setStartScreenVisible(false);
      el.emptyState.hidden = true;
      el.stageHud.hidden = false;
      state.isCameraRecording = true;

      if (captureMode === 'overlay' || captureMode === '3d') {
        if (!CanvasRecorder.isCanvasSupported()) {
          throw new Error('Canvas captureStream is not supported in this browser.');
        }
        const trackSettings = stream.getVideoTracks?.()[0]?.getSettings?.() || {};
        const initW = trackSettings.width || resCfg.w;
        const initH = trackSettings.height || resCfg.h;
        el.overlayCanvas.width = initW;
        el.overlayCanvas.height = initH;
        rawFrameCanvas.width = initW;
        rawFrameCanvas.height = initH;
        tracker.reset();
        heatmap.clear();
        initAutoTracker();

        recorder.start(el.overlayCanvas, APP_CONFIG.defaultFps, {
          mode: `camera-${captureMode}`,
          extraAudioStream: state.captureAudio ? stream : null,
          bitrate: resCfg.bitrate,
          onError: (err) => {
            cleanupCameraPreview(el, state);
            setRecordingUI(el, false, t, updateDiagnosticsUI);
            showToast(t('toastRecError', { err: err?.message || String(err) }), 4500);
          },
        });
      } else {
        recorder.startStream(stream, {
          bitrate: resCfg.bitrate,
          onError: (err) => {
            cleanupCameraPreview(el, state);
            setRecordingUI(el, false, t, updateDiagnosticsUI);
            showToast(t('toastRecError', { err: err?.message || String(err) }), 4500);
          },
        });
      }

      setRecordingUI(el, true, t, updateDiagnosticsUI);
      showToast(recorder.hasAudio ? t('toastRecStartedAudio') : t('toastRecStarted'));
    } catch (err) {
      cleanupCameraPreview(el, state);
      setRecordingUI(el, false, t, updateDiagnosticsUI);
      showToast(t('toastCameraError', { err: err?.message || String(err) }), 4500);
    }
    return;
  }

  // START Composite Canvas recording
  if (!state.hasMedia) {
    showToast(t('toastRecNoMedia'));
    return;
  }

  try {
    const resCfg = CAMERA_RESOLUTIONS[state.cameraResolution] || CAMERA_RESOLUTIONS['720p'];
    state.forceRender = true;
    renderCompositeRecordFrame({ el, recordCanvas, recordCtx, state, t });
    el.video.muted = !state.captureAudio;
    recorder.start(recordCanvas, APP_CONFIG.defaultFps, {
      audioEl: state.sourceType === 'video' && state.captureAudio ? el.video : null,
      bitrate: resCfg.bitrate,
      onError: (err) => {
        setRecordingUI(el, false, t, updateDiagnosticsUI);
        showToast(t('toastRecError', { err: err?.message || String(err) }), 4500);
      },
    });
    setRecordingUI(el, true, t, updateDiagnosticsUI);
    if (isPaused()) togglePlayPause();
    showToast(recorder.hasAudio ? t('toastRecStartedAudio') : t('toastRecStarted'));
  } catch (err) {
    setRecordingUI(el, false, t, updateDiagnosticsUI);
    showToast(t('toastRecError', { err: err.message }), 4000);
  }
}

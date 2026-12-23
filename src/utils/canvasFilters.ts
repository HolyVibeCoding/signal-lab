export type VisionFilterMode = 'day' | 'lowlight' | 'thermal' | 'outline';

export function getAccentRgb(accent: string): [number, number, number] {
  switch (accent) {
    case 'lime':
      return [132, 204, 22];
    case 'cyan':
      return [6, 182, 212];
    case 'amber':
      return [245, 158, 11];
    default:
      return [255, 255, 255];
  }
}

export function applyVisionFilter(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  mode: VisionFilterMode,
  accentRgb: [number, number, number],
  edgeThreshold = 38,
): void {
  if (mode === 'day' || width <= 0 || height <= 0) return;

  const imgData = ctx.getImageData(0, 0, width, height);
  const data = imgData.data;
  const [ar, ag, ab] = accentRgb;
  const isMono = ar === 255 && ag === 255 && ab === 255;

  if (mode === 'lowlight') {
    for (let i = 0; i < data.length; i += 4) {
      const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
      const boosted = Math.max(0, Math.min(255, Math.pow(lum / 255, 0.68) * 265 + (Math.random() - 0.5) * 12));
      if (isMono) {
        data[i] = boosted;
        data[i + 1] = boosted;
        data[i + 2] = boosted;
      } else {
        data[i] = boosted * (0.14 + (ar / 255) * 0.28);
        data[i + 1] = Math.min(255, boosted * (0.72 + (ag / 255) * 0.34));
        data[i + 2] = boosted * (0.28 + (ab / 255) * 0.35);
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  if (mode === 'thermal') {
    for (let i = 0; i < data.length; i += 4) {
      const t = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) / 255;
      if (isMono) {
        // High-contrast forensic B&W thermal curve
        const v = t < 0.35 ? t * 0.55 : t < 0.72 ? 0.19 + (t - 0.35) * 1.6 : 0.78 + (t - 0.72) * 0.8;
        const c = Math.max(0, Math.min(255, Math.round(v * 255)));
        data[i] = c;
        data[i + 1] = c;
        data[i + 2] = c;
      } else {
        let r = 0;
        let g = 0;
        let b = 0;
        if (t < 0.25) {
          const k = t / 0.25;
          r = 6 + k * 10;
          g = 14 + k * 60;
          b = 42 + k * 110;
        } else if (t < 0.55) {
          const k = (t - 0.25) / 0.3;
          r = 16 + k * 120;
          g = 74 + k * 115;
          b = 152 - k * 45;
        } else if (t < 0.82) {
          const k = (t - 0.55) / 0.27;
          r = 136 + k * 112;
          g = 189 + k * 45;
          b = 107 - k * 82;
        } else {
          const k = (t - 0.82) / 0.18;
          r = 248 + k * 7;
          g = 234 + k * 21;
          b = 25 + k * 210;
        }
        data[i] = r;
        data[i + 1] = g;
        data[i + 2] = b;
      }
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  // Sobel edge outline (crisp black & white blueprint in mono mode)
  const gray = new Uint8Array(width * height);
  for (let p = 0, i = 0; p < gray.length; p++, i += 4) {
    gray[p] = (0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2]) | 0;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = (y * width + x) * 4;
      if (x === 0 || y === 0 || x === width - 1 || y === height - 1) {
        data[idx] = 0;
        data[idx + 1] = 0;
        data[idx + 2] = 0;
        continue;
      }
      const p = y * width + x;
      const gx =
        -gray[p - width - 1] +
        gray[p - width + 1] -
        2 * gray[p - 1] +
        2 * gray[p + 1] -
        gray[p + width - 1] +
        gray[p + width + 1];
      const gy =
        -gray[p - width - 1] -
        2 * gray[p - width] -
        gray[p - width + 1] +
        gray[p + width - 1] +
        2 * gray[p + width] +
        gray[p + width + 1];
      const mag = Math.min(255, Math.abs(gx) + Math.abs(gy));
      if (mag > edgeThreshold) {
        const s = Math.min(1, (mag - edgeThreshold) / 130);
        data[idx] = Math.round(s * ar);
        data[idx + 1] = Math.round(s * ag);
        data[idx + 2] = Math.round(s * ab);
      } else {
        const base = Math.round(gray[p] * 0.05);
        data[idx] = base;
        data[idx + 1] = base;
        data[idx + 2] = base;
      }
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

export function downscaleImageDataUrl(
  source: HTMLImageElement | HTMLVideoElement | HTMLCanvasElement,
  maxDim = 1024,
  quality = 0.85,
): string {
  const sw =
    source instanceof HTMLVideoElement
      ? source.videoWidth
      : source instanceof HTMLImageElement
        ? source.naturalWidth
        : source.width;
  const sh =
    source instanceof HTMLVideoElement
      ? source.videoHeight
      : source instanceof HTMLImageElement
        ? source.naturalHeight
        : source.height;
  if (!sw || !sh) return '';
  const scale = Math.min(1, maxDim / Math.max(sw, sh));
  const dw = Math.max(1, Math.round(sw * scale));
  const dh = Math.max(1, Math.round(sh * scale));
  const c = document.createElement('canvas');
  c.width = dw;
  c.height = dh;
  const ctx = c.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(source, 0, 0, dw, dh);
  return c.toDataURL('image/jpeg', quality);
}

export function computeHistogram(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
): number[] {
  const bins = new Array<number>(64).fill(0);
  if (width <= 0 || height <= 0) return bins;
  const data = ctx.getImageData(0, 0, width, height).data;
  for (let i = 0; i < data.length; i += 16) {
    const lum = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const b = Math.min(63, Math.floor((lum / 255) * 64));
    bins[b] += 1;
  }
  return bins;
}

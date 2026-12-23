import { jsPDF } from 'jspdf';
import type { ForensicsResult, Language, WindowTraceResult } from '../types';

const LABELS: Record<
  Language,
  {
    osintTitle: string;
    forensicsTitle: string;
    subtitle: string;
    generated: string;
    targetLoc: string;
    coords: string;
    radius: string;
    confidence: string;
    env: string;
    time: string;
    weather: string;
    evidenceImgs: string;
    originalLabel: string;
    contoursLabel: string;
    roiLabel: string;
    summary: string;
    reasoning: string;
    clues: string;
    altRegions: string;
    extractedText: string;
    details: string;
    lighting: string;
    page: string;
    footer: string;
    mapTitle: string;
  }
> = {
  uk: {
    osintTitle: 'OSINT ЗВІТ РОЗСЛІДУВАННЯ',
    forensicsTitle: 'ЗВІТ ЦИФРОВОЇ ІНСПЕКЦІЇ',
    subtitle: 'Signal Lab · Автоматичне досьє',
    generated: 'Сформовано',
    targetLoc: 'Ймовірна локація',
    coords: 'Координати',
    radius: 'Радіус пошуку',
    confidence: 'Впевненість',
    env: 'Середовище',
    time: 'Час доби',
    weather: 'Погода',
    evidenceImgs: 'ВІЗУАЛЬНІ ДОКАЗИ',
    originalLabel: 'Оригінал кадру',
    contoursLabel: 'Контурний скан (Sobel)',
    roiLabel: 'Виділена зона (ROI)',
    summary: 'ПІДСУМОК',
    reasoning: 'ШЛЯХ РОЗВʼЯЗАННЯ ТА ЛОГІКА',
    clues: 'ТАБЛИЦЯ ДОКАЗІВ',
    altRegions: 'АЛЬТЕРНАТИВНІ РЕГІОНИ',
    extractedText: 'ПРОЧИТАНИЙ ТЕКСТ ТА НОМЕРИ',
    details: 'МІКРОДЕТАЛІ ТА ОЗНАКИ',
    lighting: 'ОСВІТЛЕННЯ ТА ВІДБИТТЯ',
    page: 'Стор.',
    footer: 'Signal Lab Monochrome Intelligence Report',
    mapTitle: 'КООРДИНАТНА КАРТА',
  },
  ru: {
    osintTitle: 'OSINT ОТЧЁТ РАССЛЕДОВАНИЯ',
    forensicsTitle: 'ОТЧЁТ ЦИФРОВОЙ ИНСПЕКЦИИ',
    subtitle: 'Signal Lab · Автоматическое досье',
    generated: 'Сформировано',
    targetLoc: 'Вероятная локация',
    coords: 'Координаты',
    radius: 'Радиус поиска',
    confidence: 'Уверенность',
    env: 'Среда',
    time: 'Время суток',
    weather: 'Погода',
    evidenceImgs: 'ВИЗУАЛЬНЫЕ ДОКАЗАТЕЛЬСТВА',
    originalLabel: 'Оригинал кадра',
    contoursLabel: 'Контурный скан (Sobel)',
    roiLabel: 'Выделенная зона (ROI)',
    summary: 'РЕЗЮМЕ',
    reasoning: 'ПУТЬ РЕШЕНИЯ И ЛОГИКА',
    clues: 'ТАБЛИЦА ДОКАЗАТЕЛЬСТВ',
    altRegions: 'АЛЬТЕРНАТИВНЫЕ РЕГИОНЫ',
    extractedText: 'ПРОЧИТАННЫЙ ТЕКСТ И НОМЕРА',
    details: 'МИКРОДЕТАЛИ И ПРИЗНАКИ',
    lighting: 'ОСВЕЩЕНИЕ И ОТРАЖЕНИЯ',
    page: 'Стр.',
    footer: 'Signal Lab Monochrome Intelligence Report',
    mapTitle: 'КООРДИНАТНАЯ КАРТА',
  },
  en: {
    osintTitle: 'OSINT INVESTIGATION REPORT',
    forensicsTitle: 'DIGITAL FORENSICS REPORT',
    subtitle: 'Signal Lab · Automated Dossier',
    generated: 'Generated',
    targetLoc: 'Estimated location',
    coords: 'Coordinates',
    radius: 'Search radius',
    confidence: 'Confidence',
    env: 'Environment',
    time: 'Time of day',
    weather: 'Weather',
    evidenceImgs: 'VISUAL EVIDENCE',
    originalLabel: 'Source frame',
    contoursLabel: 'Edge blueprint (Sobel)',
    roiLabel: 'Target ROI crop',
    summary: 'EXECUTIVE SUMMARY',
    reasoning: 'REASONING & SOLUTION PATH',
    clues: 'EVIDENCE MATRIX',
    altRegions: 'ALTERNATIVE REGIONS',
    extractedText: 'EXTRACTED TEXT & CODES',
    details: 'MICRO-DETAIL FINDINGS',
    lighting: 'LIGHTING & REFLECTIONS',
    page: 'Page',
    footer: 'Signal Lab Monochrome Intelligence Report',
    mapTitle: 'COORDINATE MAP',
  },
};

// Simplified world outline for embedded PDF map rendering
const CONTINENTS: Array<Array<[number, number]>> = [
  [[-168, 66], [-142, 70], [-95, 70], [-78, 62], [-55, 52], [-66, 44], [-75, 35], [-81, 25], [-97, 26], [-88, 16], [-79, 9], [-85, 11], [-105, 20], [-117, 32], [-125, 49], [-140, 60], [-164, 55]],
  [[-79, 9], [-62, 10], [-50, 1], [-35, -6], [-39, -18], [-48, -28], [-64, -40], [-69, -55], [-74, -46], [-71, -30], [-81, -5]],
  [[-10, 36], [-9, 43], [-2, 43], [-4, 48], [3, 51], [9, 54], [6, 61], [15, 69], [30, 70], [42, 66], [42, 47], [28, 46], [28, 41], [20, 39], [16, 44], [12, 42], [5, 43], [-2, 36]],
  [[-17, 15], [-10, 31], [10, 37], [25, 32], [32, 31], [43, 12], [51, 12], [41, -10], [35, -24], [27, -34], [18, -34], [12, -16], [9, 4], [-5, 5], [-16, 11]],
  [[27, 41], [42, 47], [42, 66], [68, 70], [105, 76], [140, 72], [175, 66], [162, 56], [142, 46], [130, 42], [122, 31], [110, 20], [103, 2], [97, 16], [88, 22], [77, 8], [66, 25], [56, 26], [52, 14], [43, 12], [36, 30], [36, 37]],
  [[-6, 50], [-5, 58], [-1, 58], [1, 52], [-4, 50]],
  [[130, 31], [136, 34], [141, 39], [145, 44], [140, 41], [135, 35]],
  [[114, -22], [124, -14], [136, -12], [143, -11], [153, -27], [149, -37], [139, -36], [129, -32], [115, -34]],
  [[-52, 61], [-42, 60], [-20, 71], [-22, 82], [-58, 82], [-66, 76]],
];

const PW = 1240; // A4 width @ ~150dpi
const PH = 1754; // A4 height @ ~150dpi
const MARGIN = 72;
const CONTENT_W = PW - MARGIN * 2;
const FONT_SANS = '"IBM Plex Sans", "Segoe UI", Arial, sans-serif';
const FONT_MONO = '"JetBrains Mono", "Consolas", monospace';

function loadImageEl(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const words = (text || '').split(/\s+/).filter(Boolean);
  if (words.length === 0) return [''];
  const lines: string[] = [];
  let line = words[0];
  for (let i = 1; i < words.length; i++) {
    const test = `${line} ${words[i]}`;
    if (ctx.measureText(test).width <= maxW) {
      line = test;
    } else {
      lines.push(line);
      line = words[i];
    }
  }
  lines.push(line);
  return lines;
}

class PageWriter {
  pages: HTMLCanvasElement[] = [];
  canvas!: HTMLCanvasElement;
  ctx!: CanvasRenderingContext2D;
  y = MARGIN;
  private pageNum = 0;
  private footerText: string;
  private pageWord: string;

  constructor(footerText: string, pageWord: string) {
    this.footerText = footerText;
    this.pageWord = pageWord;
    this.newPage();
  }

  newPage() {
    this.pageNum += 1;
    const c = document.createElement('canvas');
    c.width = PW;
    c.height = PH;
    const ctx = c.getContext('2d')!;
    ctx.fillStyle = '#080808';
    ctx.fillRect(0, 0, PW, PH);

    // Subtle crisp frame border
    ctx.strokeStyle = '#262626';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(32, 32, PW - 64, PH - 64);

    // Footer
    ctx.fillStyle = '#666666';
    ctx.font = `500 18px ${FONT_MONO}`;
    ctx.fillText(this.footerText, MARGIN, PH - 48);
    const pLabel = `${this.pageWord} ${this.pageNum}`;
    const tw = ctx.measureText(pLabel).width;
    ctx.fillText(pLabel, PW - MARGIN - tw, PH - 48);

    this.pages.push(c);
    this.canvas = c;
    this.ctx = ctx;
    this.y = MARGIN;
  }

  ensureSpace(needed: number) {
    if (this.y + needed > PH - 96) {
      this.newPage();
    }
  }

  drawSectionTitle(title: string) {
    this.ensureSpace(56);
    const { ctx } = this;
    ctx.fillStyle = '#ffffff';
    ctx.font = `700 20px ${FONT_MONO}`;
    ctx.fillText(title, MARGIN, this.y + 20);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(MARGIN, this.y + 30);
    ctx.lineTo(PW - MARGIN, this.y + 30);
    ctx.stroke();
    this.y += 50;
  }

  drawParagraph(text: string, fontSize = 22, color = '#d4d4d4') {
    const { ctx } = this;
    ctx.font = `400 ${fontSize}px ${FONT_SANS}`;
    const lines = wrapLines(ctx, text, CONTENT_W);
    const lineH = Math.round(fontSize * 1.48);
    for (const ln of lines) {
      this.ensureSpace(lineH + 6);
      ctx.fillStyle = color;
      ctx.fillText(ln, MARGIN, this.y + fontSize);
      this.y += lineH;
    }
    this.y += 14;
  }

  drawImageContained(img: HTMLImageElement, x: number, y: number, w: number, h: number, label: string) {
    const { ctx } = this;
    ctx.fillStyle = '#0f0f0f';
    ctx.fillRect(x, y, w, h);
    ctx.strokeStyle = '#333333';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, w, h);

    const scale = Math.min(w / img.naturalWidth, h / img.naturalHeight);
    const dw = img.naturalWidth * scale;
    const dh = img.naturalHeight * scale;
    ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);

    ctx.fillStyle = 'rgba(0,0,0,0.85)';
    ctx.fillRect(x + 1, y + h - 32, Math.min(w - 2, ctx.measureText(label).width + 26), 31);
    ctx.fillStyle = '#ffffff';
    ctx.font = `500 17px ${FONT_MONO}`;
    ctx.fillText(label, x + 12, y + h - 10);
  }

  toPdf(filename: string) {
    const pdf = new jsPDF({ orientation: 'portrait', unit: 'pt', format: 'a4' });
    const pdfW = pdf.internal.pageSize.getWidth();
    const pdfH = pdf.internal.pageSize.getHeight();
    this.pages.forEach((canvas, idx) => {
      if (idx > 0) pdf.addPage();
      const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
      pdf.addImage(dataUrl, 'JPEG', 0, 0, pdfW, pdfH);
    });
    pdf.save(filename);
  }
}

function drawVectorMapOnCanvas(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, lat: number, lng: number, radiusKm: number) {
  ctx.fillStyle = '#050505';
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = '#333333';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x, y, w, h);

  // Graticule
  ctx.strokeStyle = '#1c1c1c';
  ctx.lineWidth = 1;
  for (let i = 1; i < 12; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (i / 12) * w, y);
    ctx.lineTo(x + (i / 12) * w, y + h);
    ctx.stroke();
  }
  for (let j = 1; j < 6; j++) {
    ctx.beginPath();
    ctx.moveTo(x, y + (j / 6) * h);
    ctx.lineTo(x + w, y + (j / 6) * h);
    ctx.stroke();
  }

  // Continents
  ctx.fillStyle = '#1a1a1a';
  ctx.strokeStyle = '#404040';
  ctx.lineWidth = 1.2;
  for (const poly of CONTINENTS) {
    ctx.beginPath();
    poly.forEach(([lo, la], i) => {
      const px = x + ((lo + 180) / 360) * w;
      const py = y + ((90 - la) / 180) * h;
      if (i === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  // Pin & crosshair
  const clampedLat = Math.max(-85, Math.min(85, Number.isFinite(lat) ? lat : 0));
  const clampedLng = Math.max(-180, Math.min(180, Number.isFinite(lng) ? lng : 0));
  const px = x + ((clampedLng + 180) / 360) * w;
  const py = y + ((90 - clampedLat) / 180) * h;
  const r = Math.max(10, Math.min(60, 8 + Math.sqrt(Math.max(1, radiusKm)) * 1.1));

  ctx.strokeStyle = 'rgba(255,255,255,0.4)';
  ctx.setLineDash([6, 6]);
  ctx.beginPath();
  ctx.moveTo(px, y);
  ctx.lineTo(px, y + h);
  ctx.moveTo(x, py);
  ctx.lineTo(x + w, py);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.fillStyle = 'rgba(255,255,255,0.16)';
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(px, py, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(px, py, 6, 0, Math.PI * 2);
  ctx.fill();
}

export async function generateWindowTracePdf(params: {
  result: WindowTraceResult;
  lang: Language;
  originalSrc?: string;
  contourSrc?: string;
  roiSrc?: string;
}): Promise<void> {
  const { result, lang, originalSrc, contourSrc, roiSrc } = params;
  const L = LABELS[lang];
  const writer = new PageWriter(L.footer, L.page);
  const { ctx } = writer;

  // Header band
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 38px ${FONT_SANS}`;
  ctx.fillText(L.osintTitle, MARGIN, writer.y + 38);
  ctx.fillStyle = '#888888';
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.fillText(`${L.subtitle}  ·  ${L.generated}: ${new Date().toLocaleString()}`, MARGIN, writer.y + 68);
  writer.y += 96;

  // Primary location card
  ctx.fillStyle = '#121212';
  ctx.fillRect(MARGIN, writer.y, CONTENT_W, 132);
  ctx.strokeStyle = '#383838';
  ctx.lineWidth = 1.5;
  ctx.strokeRect(MARGIN, writer.y, CONTENT_W, 132);

  ctx.fillStyle = '#888888';
  ctx.font = `500 17px ${FONT_MONO}`;
  ctx.fillText(`${L.targetLoc.toUpperCase()} · ${result.country} / ${result.region}`, MARGIN + 24, writer.y + 34);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 34px ${FONT_SANS}`;
  ctx.fillText(result.cityEstimate || result.region || result.country, MARGIN + 24, writer.y + 78);
  ctx.fillStyle = '#a3a3a3';
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.fillText(
    `${L.coords}: ${result.latitude.toFixed(5)}°, ${result.longitude.toFixed(5)}°   ·   ${L.radius}: ±${Math.round(result.radiusKm)} km`,
    MARGIN + 24,
    writer.y + 112,
  );

  // Confidence readout right side
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 44px ${FONT_MONO}`;
  const confText = `${Math.round(result.confidence)}%`;
  const ctw = ctx.measureText(confText).width;
  ctx.fillText(confText, PW - MARGIN - 28 - ctw, writer.y + 74);
  ctx.fillStyle = '#888888';
  ctx.font = `500 16px ${FONT_MONO}`;
  const clbl = L.confidence.toUpperCase();
  ctx.fillText(clbl, PW - MARGIN - 28 - ctx.measureText(clbl).width, writer.y + 102);

  writer.y += 160;

  // Env / Time / Weather strip
  const boxW = (CONTENT_W - 24) / 3;
  [
    [L.env, result.environmentType],
    [L.time, result.timeOfDay],
    [L.weather, result.weather],
  ].forEach(([k, v], i) => {
    const bx = MARGIN + i * (boxW + 12);
    ctx.fillStyle = '#101010';
    ctx.fillRect(bx, writer.y, boxW, 74);
    ctx.strokeStyle = '#2a2a2a';
    ctx.strokeRect(bx, writer.y, boxW, 74);
    ctx.fillStyle = '#777777';
    ctx.font = `500 15px ${FONT_MONO}`;
    ctx.fillText(k.toUpperCase(), bx + 16, writer.y + 26);
    ctx.fillStyle = '#f5f5f5';
    ctx.font = `600 19px ${FONT_SANS}`;
    const trimmed = v.length > 26 ? `${v.slice(0, 24)}…` : v;
    ctx.fillText(trimmed, bx + 16, writer.y + 56);
  });
  writer.y += 102;

  // Visual Evidence Images
  const [origImg, edgeImg, roiImg] = await Promise.all([
    loadImageEl(originalSrc ?? ''),
    loadImageEl(contourSrc ?? ''),
    loadImageEl(roiSrc ?? ''),
  ]);
  if (origImg || edgeImg) {
    writer.drawSectionTitle(L.evidenceImgs);
    const imgH = 290;
    const gap = 16;
    const imgW = (CONTENT_W - gap) / 2;
    writer.ensureSpace(imgH + 24);
    if (origImg) writer.drawImageContained(origImg, MARGIN, writer.y, imgW, imgH, L.originalLabel);
    if (edgeImg) writer.drawImageContained(edgeImg, MARGIN + imgW + gap, writer.y, imgW, imgH, L.contoursLabel);
    writer.y += imgH + 28;
    if (roiImg && roiSrc !== originalSrc) {
      writer.ensureSpace(220);
      writer.drawImageContained(roiImg, MARGIN, writer.y, 440, 200, L.roiLabel);
      writer.y += 224;
    }
  }

  // Embedded Coordinate Map
  writer.drawSectionTitle(L.mapTitle);
  const mapH = 320;
  writer.ensureSpace(mapH + 28);
  drawVectorMapOnCanvas(writer.ctx, MARGIN, writer.y, CONTENT_W, mapH, result.latitude, result.longitude, result.radiusKm);
  writer.y += mapH + 34;

  // Summary
  writer.drawSectionTitle(L.summary);
  writer.drawParagraph(result.summary, 22, '#e5e5e5');

  // Step-by-step reasoning path
  if (result.reasoningSteps && result.reasoningSteps.length > 0) {
    writer.drawSectionTitle(L.reasoning);
    result.reasoningSteps.forEach((step, idx) => {
      writer.drawParagraph(`${String(idx + 1).padStart(2, '0')}.  ${step}`, 20, '#d4d4d4');
    });
  }

  // Visual Clues Table
  writer.drawSectionTitle(L.clues);
  for (const clue of result.clues) {
    writer.ensureSpace(72);
    const c = writer.ctx;
    c.font = `400 19px ${FONT_SANS}`;
    const text = `${clue.category} — ${clue.observation}`;
    const lines = wrapLines(c, text, CONTENT_W - 140);
    const rowH = Math.max(48, lines.length * 28 + 20);
    c.fillStyle = '#0f0f0f';
    c.fillRect(MARGIN, writer.y, CONTENT_W, rowH);
    c.strokeStyle = '#242424';
    c.strokeRect(MARGIN, writer.y, CONTENT_W, rowH);

    lines.forEach((ln, li) => {
      c.fillStyle = '#e5e5e5';
      c.fillText(ln, MARGIN + 16, writer.y + 30 + li * 28);
    });

    c.fillStyle = clue.weight === 'high' ? '#ffffff' : clue.weight === 'medium' ? '#a3a3a3' : '#666666';
    c.font = `600 17px ${FONT_MONO}`;
    const wt = clue.weight.toUpperCase();
    c.fillText(wt, PW - MARGIN - 16 - c.measureText(wt).width, writer.y + 32);
    writer.y += rowH + 8;
  }
  writer.y += 16;

  // Alternative regions
  if (result.alternativeRegions.length > 0) {
    writer.drawSectionTitle(L.altRegions);
    for (const alt of result.alternativeRegions) {
      writer.ensureSpace(46);
      const c = writer.ctx;
      c.fillStyle = '#d4d4d4';
      c.font = `500 20px ${FONT_SANS}`;
      c.fillText(alt.name, MARGIN, writer.y + 22);
      const pct = `${Math.round(alt.confidence)}%`;
      c.font = `600 19px ${FONT_MONO}`;
      c.fillStyle = '#ffffff';
      c.fillText(pct, PW - MARGIN - c.measureText(pct).width, writer.y + 22);
      c.fillStyle = '#1f1f1f';
      c.fillRect(MARGIN, writer.y + 32, CONTENT_W, 8);
      c.fillStyle = '#ffffff';
      c.fillRect(MARGIN, writer.y + 32, Math.max(8, (Math.min(100, alt.confidence) / 100) * CONTENT_W), 8);
      writer.y += 54;
    }
  }

  writer.toPdf(`signal-lab-osint-${lang}-${Date.now()}.pdf`);
}

export async function generateForensicsPdf(params: {
  result: ForensicsResult;
  lang: Language;
  mainSrc?: string;
  loupeSrc?: string;
}): Promise<void> {
  const { result, lang, mainSrc, loupeSrc } = params;
  const L = LABELS[lang];
  const writer = new PageWriter(L.footer, L.page);
  const { ctx } = writer;

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 38px ${FONT_SANS}`;
  ctx.fillText(L.forensicsTitle, MARGIN, writer.y + 38);
  ctx.fillStyle = '#888888';
  ctx.font = `500 18px ${FONT_MONO}`;
  ctx.fillText(`${L.subtitle}  ·  ${L.generated}: ${new Date().toLocaleString()}`, MARGIN, writer.y + 68);
  writer.y += 102;

  ctx.fillStyle = '#ffffff';
  ctx.font = `700 28px ${FONT_SANS}`;
  ctx.fillText(result.headline, MARGIN, writer.y + 28);
  writer.y += 54;

  const [mainImg, loupeImg] = await Promise.all([loadImageEl(mainSrc ?? ''), loadImageEl(loupeSrc ?? '')]);
  if (mainImg || loupeImg) {
    writer.drawSectionTitle(L.evidenceImgs);
    const imgH = 310;
    const gap = 16;
    const imgW = (CONTENT_W - gap) / 2;
    writer.ensureSpace(imgH + 24);
    if (mainImg) writer.drawImageContained(mainImg, MARGIN, writer.y, imgW, imgH, L.originalLabel);
    if (loupeImg) writer.drawImageContained(loupeImg, MARGIN + imgW + gap, writer.y, imgW, imgH, L.roiLabel);
    writer.y += imgH + 34;
  }

  writer.drawSectionTitle(L.summary);
  writer.drawParagraph(result.summary, 22, '#e5e5e5');

  if (result.reasoningSteps && result.reasoningSteps.length > 0) {
    writer.drawSectionTitle(L.reasoning);
    result.reasoningSteps.forEach((step, idx) => {
      writer.drawParagraph(`${String(idx + 1).padStart(2, '0')}.  ${step}`, 20, '#d4d4d4');
    });
  }

  if (result.extractedText.length > 0) {
    writer.drawSectionTitle(L.extractedText);
    for (const line of result.extractedText) {
      writer.drawParagraph(`▸  ${line}`, 20, '#ffffff');
    }
  }

  if (result.details.length > 0) {
    writer.drawSectionTitle(L.details);
    for (const d of result.details) {
      writer.drawParagraph(`${d.label} (${Math.round(d.confidence)}%) — ${d.finding}`, 20, '#d4d4d4');
    }
  }

  writer.drawSectionTitle(L.lighting);
  writer.drawParagraph(result.lightingNotes, 20, '#b5b5b5');

  writer.toPdf(`signal-lab-forensics-${lang}-${Date.now()}.pdf`);
}

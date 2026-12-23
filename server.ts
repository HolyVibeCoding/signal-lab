import express from 'express';
import path from 'path';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

dotenv.config();

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const isProd = process.env.NODE_ENV === 'production';

app.use(express.json({ limit: '24mb' }));

const ALLOWED_ORIGINS = new Set([
  'https://holyvibecoding.github.io',
  'https://localhost',
  'capacitor://localhost',
  ...(process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
]);

app.use('/api', (req, res, next) => {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  next();
});

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
});

// Ordered fallback chain so temporary 503 demand spikes do not break user scans
const MODEL_CANDIDATES = ['gemini-helium', 'gemini-3.5-flash-lite'] as const;

const LANG_LABEL: Record<string, string> = {
  uk: 'Ukrainian',
  ru: 'Russian',
  en: 'English',
};

function resolveLang(raw: unknown): string {
  if (raw === 'uk' || raw === 'ru' || raw === 'en') {
    return LANG_LABEL[raw];
  }
  return 'Ukrainian';
}

function stripDataUrl(input: string): { mimeType: string; data: string } | null {
  if (typeof input !== 'string' || input.length < 16) return null;
  const match = input.match(/^data:([a-zA-Z0-9/+.-]+);base64,(.+)$/);
  if (match) {
    return { mimeType: match[1], data: match[2] };
  }
  return null;
}

function isAllowedImageMime(mime: string): boolean {
  return ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(mime.toLowerCase());
}

function isAllowedAudioMime(mime: string): boolean {
  const base = mime.split(';')[0].trim().toLowerCase();
  return ['audio/webm', 'audio/ogg', 'audio/mp4', 'audio/wav', 'audio/x-wav', 'audio/mpeg', 'audio/aac'].includes(base);
}

function isTransientError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return (
    msg.includes('503') ||
    msg.includes('high demand') ||
    msg.includes('unavailable') ||
    msg.includes('overloaded') ||
    msg.includes('deadline') ||
    msg.includes('timeout') ||
    msg.includes('econnreset') ||
    msg.includes('etimedout') ||
    msg.includes('429') ||
    msg.includes('resource_exhausted')
  );
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function parseJsonResponse<T>(rawText: string | undefined, fallbackMsg: string): T {
  const trimmed = (rawText ?? '').trim();
  if (!trimmed) {
    throw new Error(fallbackMsg);
  }
  const cleaned = trimmed
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned) as T;
}

type InteractionParams = Omit<Parameters<typeof ai.interactions.create>[0], 'model'>;

async function callGeminiWithFallback<T>(params: InteractionParams): Promise<{ data: T; modelUsed: string }> {
  let lastError: unknown;
  for (let mIdx = 0; mIdx < MODEL_CANDIDATES.length; mIdx++) {
    const model = MODEL_CANDIDATES[mIdx];
    const maxAttempts = 2;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        const interaction = await ai.interactions.create({
          ...params,
          model,
          store: false,
        } as Parameters<typeof ai.interactions.create>[0]);
        const outputText = 'output_text' in interaction ? interaction.output_text : undefined;
        const data = parseJsonResponse<T>(outputText, 'Empty model response');
        return { data, modelUsed: model };
      } catch (err) {
        lastError = err;
        if (!isTransientError(err)) {
          throw err;
        }
        if (attempt < maxAttempts) {
          await sleep(600 * attempt);
        }
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error('All AI models are temporarily busy. Please try again.');
}

function handleApiError(res: express.Response, err: unknown): void {
  const rawMessage = err instanceof Error ? err.message : 'Unexpected server error';
  const lower = rawMessage.toLowerCase();
  let status = 500;
  let userMessage = rawMessage;

  if (lower.includes('403') || lower.includes('api_key_invalid')) {
    status = 401;
    userMessage = 'API key is invalid or missing permissions. Check Settings > Secrets.';
  } else if (lower.includes('503') || lower.includes('high demand') || lower.includes('overloaded') || lower.includes('unavailable')) {
    status = 503;
    userMessage = 'AI servers are temporarily overloaded (503). Wait a few seconds and tap Retry.';
  } else if (lower.includes('429') || lower.includes('resource_exhausted')) {
    status = 429;
    userMessage = 'Rate limit reached (429). Please wait a moment and try again.';
  }

  console.error('[API Error]', status, rawMessage);
  res.status(status).json({ error: userMessage });
}

function ensureApiKey(res: express.Response): boolean {
  if (!process.env.GEMINI_API_KEY) {
    res.status(500).json({
      error: 'GEMINI_API_KEY is not configured on the server. Add it in Settings > Secrets.',
    });
    return false;
  }
  return true;
}

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, models: MODEL_CANDIDATES });
});

// 1. Window Trace OSINT Photo/Scene Geo-Locator (Dual-view full frame + ROI crop + step-by-step reasoning path)
app.post('/api/analyze/window-trace', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { image, roiImage, language } = req.body as {
      image?: string;
      roiImage?: string;
      language?: string;
    };
    const parsed = stripDataUrl(image ?? '');
    if (!parsed || !isAllowedImageMime(parsed.mimeType)) {
      res.status(400).json({ error: 'Valid JPEG, PNG, or WebP image data URL is required.' });
      return;
    }

    const lang = resolveLang(language);
    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [
      { type: 'text', text: 'Full scene image for geographic context:' },
      { type: 'image', mime_type: parsed.mimeType, data: parsed.data },
    ];

    if (roiImage && roiImage !== image) {
      const parsedRoi = stripDataUrl(roiImage);
      if (parsedRoi && isAllowedImageMime(parsedRoi.mimeType)) {
        inputBlocks.push({ type: 'text', text: 'Zoomed ROI crop of key target/window/plate/landmark:' });
        inputBlocks.push({ type: 'image', mime_type: parsedRoi.mimeType, data: parsedRoi.data });
      }
    }

    inputBlocks.push({
      type: 'text',
      text: `Perform a high-precision OSINT geolocation investigation in ${lang}. Check: (1) license plates, region codes, fonts, and vehicle side/driving direction; (2) road markings, guardrails, bollards, and utility poles; (3) architecture, window frames, balconies, roofing, and materials; (4) flora, soil, terrain/mountains, climate, weather, and shadow/sun angle; (5) visible signage/scripts/brands. Provide an honest step-by-step reasoningSteps array tracing how each visual cue narrows down the candidate region and coordinates.`,
    });

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are a senior OSINT geolocation investigator. Never invent certainty: carefully distinguish concrete visual facts from hypotheses. Cross-check multiple independent cues before estimating latitude/longitude and search radiusKm. Return structured JSON with ALL text written cleanly in ${lang}.`,
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            country: { type: 'string' },
            region: { type: 'string' },
            cityEstimate: { type: 'string' },
            latitude: { type: 'number' },
            longitude: { type: 'number' },
            radiusKm: { type: 'number' },
            confidence: { type: 'number' },
            environmentType: { type: 'string' },
            timeOfDay: { type: 'string' },
            weather: { type: 'string' },
            summary: { type: 'string' },
            reasoningSteps: {
              type: 'array',
              items: { type: 'string' },
            },
            clues: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  category: { type: 'string' },
                  observation: { type: 'string' },
                  weight: { type: 'string', enum: ['high', 'medium', 'low'] },
                },
                required: ['category', 'observation', 'weight'],
              },
            },
            alternativeRegions: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  confidence: { type: 'number' },
                },
                required: ['name', 'confidence'],
              },
            },
          },
          required: [
            'country',
            'region',
            'cityEstimate',
            'latitude',
            'longitude',
            'radiusKm',
            'confidence',
            'environmentType',
            'timeOfDay',
            'weather',
            'summary',
            'reasoningSteps',
            'clues',
            'alternativeRegions',
          ],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 2. Lip Motion Lab
app.post('/api/analyze/lip-motion', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { frames, durationSec, motionSummary, language } = req.body as {
      frames?: Array<{ image: string; timeSec: number }>;
      durationSec?: number;
      motionSummary?: string;
      language?: string;
    };

    if (!Array.isArray(frames) || frames.length === 0 || frames.length > 20) {
      res.status(400).json({ error: 'Provide between 1 and 20 video frames for analysis.' });
      return;
    }

    const lang = resolveLang(language);
    const inputBlocks: Array<
      | { type: 'image'; mime_type: string; data: string }
      | { type: 'text'; text: string }
    > = [];

    for (let i = 0; i < frames.length; i++) {
      const f = frames[i];
      const parsed = stripDataUrl(f?.image ?? '');
      if (!parsed || !isAllowedImageMime(parsed.mimeType)) {
        res.status(400).json({ error: `Invalid image frame at index ${i}.` });
        return;
      }
      inputBlocks.push({ type: 'text', text: `Frame ${i + 1} at t=${Number(f.timeSec || 0).toFixed(2)}s:` });
      inputBlocks.push({ type: 'image', mime_type: parsed.mimeType, data: parsed.data });
    }

    inputBlocks.push({
      type: 'text',
      text: `Analyze chronological lip, mouth, and jaw movement across these ${frames.length} silent frames (duration ~${Number(durationSec || 0).toFixed(2)}s). ${motionSummary ? `Measured pixel motion curve: ${motionSummary}.` : ''} Infer the most likely short spoken word(s) or phrase in ${lang}. Be honest and calibrated with confidence percentages (no audio means visually ambiguous phonemes like p/b/m must lower confidence). Return 3 ranked hypotheses and timestamped viseme cues in ${lang}.`,
    });

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are a precision visual speech and lip-reading analyst. Return structured JSON with text in ${lang}.`,
      input: inputBlocks,
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            primaryPhrase: { type: 'string' },
            confidence: { type: 'number' },
            speechDetected: { type: 'boolean' },
            frameQuality: { type: 'string' },
            summary: { type: 'string' },
            hypotheses: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  phrase: { type: 'string' },
                  confidence: { type: 'number' },
                  notes: { type: 'string' },
                },
                required: ['phrase', 'confidence', 'notes'],
              },
            },
            segments: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  timeSec: { type: 'number' },
                  visemeCue: { type: 'string' },
                  guessedFragment: { type: 'string' },
                },
                required: ['timeSec', 'visemeCue', 'guessedFragment'],
              },
            },
          },
          required: ['primaryPhrase', 'confidence', 'speechDetected', 'frameQuality', 'summary', 'hypotheses', 'segments'],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 3. EagleEye Recon Object & Text Detection
app.post('/api/analyze/eagle-eye', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { image, language } = req.body as { image?: string; language?: string };
    const parsed = stripDataUrl(image ?? '');
    if (!parsed || !isAllowedImageMime(parsed.mimeType)) {
      res.status(400).json({ error: 'Valid JPEG, PNG, or WebP image data URL is required.' });
      return;
    }

    const lang = resolveLang(language);

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are a precision visual scene scanner. Detect up to 14 prominent real-world objects/people/vehicles/signs in the image with tight, accurate normalized [ymin, xmin, ymax, xmax] bounding boxes scaled 0..1000. Estimate distance in meters realistically based on perspective. Extract all legible text. Return all descriptive text in ${lang}.`,
      input: [
        { type: 'image', mime_type: parsed.mimeType, data: parsed.data },
        { type: 'text', text: 'Scan this frame for prominent objects, people, vehicles, signage, screens, and visible text. Return tight [ymin, xmin, ymax, xmax] boxes in 0..1000 coordinates.' },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            sceneSummary: { type: 'string' },
            lightingCondition: { type: 'string' },
            detectedText: { type: 'array', items: { type: 'string' } },
            detections: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  category: { type: 'string' },
                  confidence: { type: 'number' },
                  estimatedDistanceM: { type: 'number' },
                  box2d: { type: 'array', items: { type: 'number' } },
                },
                required: ['label', 'category', 'confidence', 'estimatedDistanceM', 'box2d'],
              },
            },
          },
          required: ['sceneSummary', 'lightingCondition', 'detectedText', 'detections'],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 4. Acoustic Sound Forensics
app.post('/api/analyze/acoustic', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { audio, stats, language } = req.body as {
      audio?: string;
      stats?: { peakDb?: number; avgDb?: number; hitCount?: number; dominantHz?: number; durationSec?: number };
      language?: string;
    };
    const parsed = stripDataUrl(audio ?? '');
    if (!parsed || !isAllowedAudioMime(parsed.mimeType)) {
      res.status(400).json({ error: 'Valid audio recording data URL is required.' });
      return;
    }

    const lang = resolveLang(language);
    const cleanMime = parsed.mimeType.split(';')[0].trim();

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are an acoustic forensics specialist. Listen carefully and classify the dominant sound source, pattern, intensity, and plausible causes. Return concise structured JSON in ${lang}.`,
      input: [
        { type: 'audio', mime_type: cleanMime, data: parsed.data },
        {
          type: 'text',
          text: `Measured telemetry: duration=${Number(stats?.durationSec || 0).toFixed(1)}s, peak=${Number(stats?.peakDb || -60).toFixed(1)} dB, avg=${Number(stats?.avgDb || -60).toFixed(1)} dB, impacts=${Number(stats?.hitCount || 0)}, dominant=${Math.round(Number(stats?.dominantHz || 0))} Hz.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            primarySource: { type: 'string' },
            category: { type: 'string' },
            confidence: { type: 'number' },
            intensityLevel: { type: 'string' },
            patternDescription: { type: 'string' },
            possibleCauses: { type: 'array', items: { type: 'string' } },
            summary: { type: 'string' },
          },
          required: ['primarySource', 'category', 'confidence', 'intensityLevel', 'patternDescription', 'possibleCauses', 'summary'],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 5. LAPLACE Physics Clip Analysis
app.post('/api/analyze/laplace', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { image, mode, measuredFlightSec, hitCount, language } = req.body as {
      image?: string;
      mode?: 'coin' | 'dice';
      measuredFlightSec?: number;
      hitCount?: number;
      language?: string;
    };
    const parsed = stripDataUrl(image ?? '');
    if (!parsed || !isAllowedImageMime(parsed.mimeType)) {
      res.status(400).json({ error: 'Valid JPEG, PNG, or WebP frame image is required.' });
      return;
    }
    const lang = resolveLang(language);

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are a physical motion analyst reviewing a frame from a coin flip or dice shake clip. Write all fields in ${lang}.`,
      input: [
        { type: 'image', mime_type: parsed.mimeType, data: parsed.data },
        {
          type: 'text',
          text: `Mode: ${mode === 'dice' ? 'dice shake' : 'coin flip'}. Audio-measured flight: ${Number(measuredFlightSec || 0).toFixed(2)}s. Impacts: ${Number(hitCount || 0)}.`,
        },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            objectType: { type: 'string' },
            observedMotion: { type: 'string' },
            estimatedOutcome: { type: 'string' },
            confidence: { type: 'number' },
            peakHeightNote: { type: 'string' },
            summary: { type: 'string' },
          },
          required: ['objectType', 'observedMotion', 'estimatedOutcome', 'confidence', 'peakHeightNote', 'summary'],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 6. Forensics Detail / Plate / Text / Anomaly Inspector (with reasoningSteps)
app.post('/api/analyze/forensics', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { image, language } = req.body as { image?: string; language?: string };
    const parsed = stripDataUrl(image ?? '');
    if (!parsed || !isAllowedImageMime(parsed.mimeType)) {
      res.status(400).json({ error: 'Valid JPEG, PNG, or WebP image is required.' });
      return;
    }
    const lang = resolveLang(language);

    const { data, modelUsed } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `You are a digital image forensics and OCR analyst. Inspect carefully for license plates, region codes, readable text, logos, vehicle/device models, micro-details, reflections, lighting direction, and potential tampering signs. Mark uncertain characters as ?. Provide a step-by-step reasoningSteps array explaining how each finding was deduced. Write all fields in ${lang}.`,
      input: [
        { type: 'image', mime_type: parsed.mimeType, data: parsed.data },
        { type: 'text', text: 'Perform a maximum-precision forensic inspection with step-by-step reasoning.' },
      ],
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            headline: { type: 'string' },
            summary: { type: 'string' },
            extractedText: { type: 'array', items: { type: 'string' } },
            reasoningSteps: { type: 'array', items: { type: 'string' } },
            details: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  label: { type: 'string' },
                  finding: { type: 'string' },
                  confidence: { type: 'number' },
                },
                required: ['label', 'finding', 'confidence'],
              },
            },
            lightingNotes: { type: 'string' },
          },
          required: ['headline', 'summary', 'extractedText', 'reasoningSteps', 'details', 'lightingNotes'],
        },
      },
    });

    res.json({ ...data, modelUsed });
  } catch (err) {
    handleApiError(res, err);
  }
});

// 7. Translate structured OSINT / Forensics report JSON before PDF export (UK/RU/EN)
app.post('/api/report/translate', async (req, res) => {
  if (!ensureApiKey(res)) return;
  try {
    const { payload, targetLanguage } = req.body as { payload?: Record<string, unknown>; targetLanguage?: string };
    if (!payload || typeof payload !== 'object') {
      res.status(400).json({ error: 'Report payload object is required.' });
      return;
    }
    const lang = resolveLang(targetLanguage);
    const { data } = await callGeminiWithFallback<Record<string, unknown>>({
      system_instruction: `Translate all human-readable string values in the provided JSON object accurately into ${lang}. Preserve exact JSON keys, numbers, coordinates, booleans, arrays, and proper license plate/text codes.`,
      input: JSON.stringify(payload),
      response_format: { type: 'text', mime_type: 'application/json' },
    });
    res.json(data);
  } catch (err) {
    handleApiError(res, err);
  }
});

async function startServer() {
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Signal Lab server running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

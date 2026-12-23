export type Language = 'uk' | 'ru' | 'en';
export type AccentTheme = 'mono' | 'lime' | 'cyan' | 'amber';
export type ModuleId =
  | 'window-trace'
  | 'forensics'
  | 'gaze-studio'
  | 'lip-motion'
  | 'laplace'
  | 'acoustic'
  | 'eagle-eye'
  | 'beacon-esp';

export interface WindowTraceClue {
  category: string;
  observation: string;
  weight: 'high' | 'medium' | 'low';
}

export interface WindowTraceResult {
  country: string;
  region: string;
  cityEstimate: string;
  latitude: number;
  longitude: number;
  radiusKm: number;
  confidence: number;
  environmentType: string;
  timeOfDay: string;
  weather: string;
  summary: string;
  reasoningSteps?: string[];
  clues: WindowTraceClue[];
  alternativeRegions: Array<{
    name: string;
    confidence: number;
  }>;
  modelUsed?: string;
}

export interface ForensicsDetail {
  label: string;
  finding: string;
  confidence: number;
}

export interface ForensicsResult {
  headline: string;
  summary: string;
  extractedText: string[];
  reasoningSteps?: string[];
  details: ForensicsDetail[];
  lightingNotes: string;
  modelUsed?: string;
}

export interface GazePoint {
  t: number; // ms relative to start
  x: number; // 0..1 screen norm
  y: number; // 0..1 screen norm
  confidence: number;
}

export interface GazeSessionSummary {
  durationSec: number;
  samples: number;
  avgX: number;
  avgY: number;
  fixations: number;
  saccades: number;
  points: GazePoint[];
}

export interface LipHypothesis {
  phrase: string;
  confidence: number;
  notes: string;
}

export interface LipSegment {
  timeSec: number;
  visemeCue: string;
  guessedFragment: string;
}

export interface LipMotionResult {
  primaryPhrase: string;
  confidence: number;
  speechDetected: boolean;
  frameQuality: string;
  summary: string;
  hypotheses: LipHypothesis[];
  segments: LipSegment[];
  modelUsed?: string;
}

export interface EagleEyeDetection {
  label: string;
  category: string;
  confidence: number;
  estimatedDistanceM: number;
  box2d: [number, number, number, number];
}

export interface EagleEyeResult {
  sceneSummary: string;
  lightingCondition: string;
  detectedText: string[];
  detections: EagleEyeDetection[];
  modelUsed?: string;
}

export interface AcousticResult {
  primarySource: string;
  category: string;
  confidence: number;
  intensityLevel: string;
  patternDescription: string;
  possibleCauses: string[];
  summary: string;
  modelUsed?: string;
}

export interface LaplaceAiResult {
  objectType: string;
  observedMotion: string;
  estimatedOutcome: string;
  confidence: number;
  peakHeightNote: string;
  summary: string;
  modelUsed?: string;
}

export interface HistoryEntry {
  id: string;
  module: ModuleId;
  timestamp: number;
  title: string;
  subtitle: string;
  data: unknown;
}

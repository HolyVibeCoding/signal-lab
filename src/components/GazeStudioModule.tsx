import { useState } from 'react';
import { ExternalLink, Maximize2, Minimize2 } from 'lucide-react';
import type { GazeSessionSummary, Language } from '../types';

interface GazeStudioModuleProps {
  language: Language;
  onSaveResult?: (title: string, subtitle: string, data: GazeSessionSummary) => void;
  restoredResult?: GazeSessionSummary | null;
}

const HEADER_COPY: Record<Language, { title: string; subtitle: string; expand: string; collapse: string; openTab: string; repo: string }> = {
  uk: {
    title: 'Gaze Overlay Studio v2.0.0',
    subtitle: 'Повна інтеграція з репозиторію: MediaPipe FaceLandmarker, 3D-модель обличчя й ока (468 вершин), Heatmap, Scanpath, AOI, PERCLOS, запис відео та експорт CSV / PNG / OBJ.',
    expand: 'На весь екран',
    collapse: 'Згорнути',
    openTab: 'Окрема вкладка',
    repo: 'GitHub',
  },
  ru: {
    title: 'Gaze Overlay Studio v2.0.0',
    subtitle: 'Полная интеграция из репозитория: MediaPipe FaceLandmarker, 3D-модель лица и глаза (468 вершин), Heatmap, Scanpath, AOI, PERCLOS, запись видео и экспорт CSV / PNG / OBJ.',
    expand: 'На весь экран',
    collapse: 'Свернуть',
    openTab: 'Отдельная вкладка',
    repo: 'GitHub',
  },
  en: {
    title: 'Gaze Overlay Studio v2.0.0',
    subtitle: 'Full integration from repo: MediaPipe FaceLandmarker, 468-vertex 3D face & eye models, Heatmap, Scanpath, AOI, PERCLOS, video recording, and CSV / PNG / OBJ export.',
    expand: 'Fullscreen',
    collapse: 'Exit fullscreen',
    openTab: 'Open standalone',
    repo: 'GitHub',
  },
};

export function GazeStudioModule({ language }: GazeStudioModuleProps) {
  const [expanded, setExpanded] = useState(false);
  const c = HEADER_COPY[language];
  const baseUrl = import.meta.env.BASE_URL || '/';
  const studioSrc = `${baseUrl}gaze-studio/index.html?lang=${language}`;

  return (
    <div className={expanded ? 'fixed inset-0 z-50 bg-black flex flex-col' : 'space-y-4'}>
      <div
        className={`flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] ${
          expanded ? 'px-4 py-2.5 bg-[#0a0a0a]' : 'pb-4'
        }`}
      >
        <div>
          <h1 className={`font-display font-semibold tracking-tight text-white ${expanded ? 'text-base' : 'text-2xl sm:text-3xl'}`}>
            {c.title}
          </h1>
          {!expanded && (
            <p className="text-sm text-neutral-400 mt-1 max-w-3xl">{c.subtitle}</p>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <a
            href="https://github.com/HolyVibeCoding/gaze-overlay-studio"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap"
          >
            <span>{c.repo}</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <a
            href={studioSrc}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap"
          >
            <span>{c.openTab}</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold bg-[var(--accent)] text-[var(--accent-ink)] whitespace-nowrap cursor-pointer"
          >
            {expanded ? <Minimize2 className="w-3.5 h-3.5" /> : <Maximize2 className="w-3.5 h-3.5" />}
            <span>{expanded ? c.collapse : c.expand}</span>
          </button>
        </div>
      </div>

      <div
        className={
          expanded
            ? 'flex-1 min-h-0 w-full bg-black'
            : 'border border-[#242424] bg-black overflow-hidden w-full h-[78vh] min-h-[580px]'
        }
      >
        <iframe
          key={language}
          src={studioSrc}
          title="Gaze Overlay Studio v2.0.0"
          allow="camera; microphone; display-capture; clipboard-write; fullscreen"
          className="w-full h-full border-0 block bg-black"
        />
      </div>
    </div>
  );
}

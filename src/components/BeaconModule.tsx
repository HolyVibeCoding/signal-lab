import { useState } from 'react';
import { ExternalLink, Maximize2, Minimize2 } from 'lucide-react';
import type { Language } from '../types';

interface BeaconModuleProps {
  language: Language;
}

const ESP_URL = 'https://esp-v2.ai.studio/';

const COPY: Record<
  Language,
  {
    title: string;
    subtitle: string;
    authHint: string;
    expand: string;
    collapse: string;
    openTab: string;
    repo: string;
  }
> = {
  uk: {
    title: 'ESP V2 — Beacon',
    subtitle:
      'Вбудована версія esp-v2.ai.studio (Мапа, Маяк, Маршрут, оптичний поворот і дед-реконінг для пристроїв без гіроскопа) із робочою авторизацією.',
    authHint:
      'Якщо браузер блокує вхід Google всередині фрейму — натисни «Окрема вкладка», щоб відкрити esp-v2.ai.studio напряму.',
    expand: 'На весь екран',
    collapse: 'Згорнути',
    openTab: 'Окрема вкладка',
    repo: 'GitHub',
  },
  ru: {
    title: 'ESP V2 — Beacon',
    subtitle:
      'Встроенная версия esp-v2.ai.studio (Карта, Маяк, Маршрут, оптический поворот и дед-реконинг для устройств без гироскопа) с рабочей авторизацией.',
    authHint:
      'Если браузер блокирует вход Google внутри фрейма — нажми «Отдельная вкладка», чтобы открыть esp-v2.ai.studio напрямую.',
    expand: 'На весь экран',
    collapse: 'Свернуть',
    openTab: 'Отдельная вкладка',
    repo: 'GitHub',
  },
  en: {
    title: 'ESP V2 — Beacon',
    subtitle:
      'Embedded esp-v2.ai.studio (Map, Beacon, Route log, optical turn & dead-reckoning for devices without a gyroscope) with working sign-in.',
    authHint:
      'If your browser blocks Google sign-in inside the embedded frame, tap "Open standalone" to launch esp-v2.ai.studio directly.',
    expand: 'Fullscreen',
    collapse: 'Exit fullscreen',
    openTab: 'Open standalone',
    repo: 'GitHub',
  },
};

export function BeaconModule({ language }: BeaconModuleProps) {
  const [expanded, setExpanded] = useState(false);
  const c = COPY[language];

  return (
    <div className={expanded ? 'fixed inset-0 z-50 bg-black flex flex-col' : 'space-y-4'}>
      <div
        className={`flex flex-col sm:flex-row sm:items-end justify-between gap-3 border-b border-[#242424] ${
          expanded ? 'px-4 py-2.5 bg-[#0a0a0a]' : 'pb-4'
        }`}
      >
        <div>
          <h1
            className={`font-display font-semibold tracking-tight text-white ${
              expanded ? 'text-base' : 'text-2xl sm:text-3xl'
            }`}
          >
            {c.title}
          </h1>
          {!expanded && (
            <>
              <p className="text-sm text-neutral-400 mt-1 max-w-3xl">{c.subtitle}</p>
              <p className="text-xs text-neutral-500 mt-1 max-w-3xl">{c.authHint}</p>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 flex-wrap shrink-0">
          <a
            href="https://github.com/HolyVibeCoding/espv2"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-200 whitespace-nowrap"
          >
            <span>{c.repo}</span>
            <ExternalLink className="w-3 h-3" />
          </a>

          <a
            href={ESP_URL}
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
          src={ESP_URL}
          title="ESP V2 — Beacon"
          allow="camera; microphone; geolocation; accelerometer; gyroscope; magnetometer; clipboard-write; fullscreen"
          className="w-full h-full border-0 block bg-black"
        />
      </div>
    </div>
  );
}

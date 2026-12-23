import type { AccentTheme, HistoryEntry, Language } from '../types';

const PREFS_KEY = 'signal_lab_prefs_v2';
const HISTORY_KEY = 'signal_lab_history_v1';

export interface UserPrefs {
  language: Language;
  accent: AccentTheme;
}

export function loadPrefs(): UserPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return { language: 'uk', accent: 'mono' };
    const parsed = JSON.parse(raw) as Partial<UserPrefs>;
    const language: Language =
      parsed.language === 'uk' || parsed.language === 'ru' || parsed.language === 'en'
        ? parsed.language
        : 'uk';
    const accent: AccentTheme =
      parsed.accent === 'mono' ||
      parsed.accent === 'lime' ||
      parsed.accent === 'cyan' ||
      parsed.accent === 'amber'
        ? parsed.accent
        : 'mono';
    return { language, accent };
  } catch {
    return { language: 'uk', accent: 'mono' };
  }
}

export function savePrefs(prefs: UserPrefs): void {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as HistoryEntry[]) : [];
  } catch {
    return [];
  }
}

export function addHistoryEntry(entry: Omit<HistoryEntry, 'id' | 'timestamp'>): HistoryEntry[] {
  const existing = loadHistory();
  const next: HistoryEntry[] = [
    {
      ...entry,
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: Date.now(),
    },
    ...existing,
  ].slice(0, 40);
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage quota errors
  }
  return next;
}

export function clearHistoryStorage(): void {
  try {
    localStorage.removeItem(HISTORY_KEY);
  } catch {
    // Ignore
  }
}

export function downloadJson(filename: string, data: unknown): void {
  try {
    const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  } catch {
    // Ignore
  }
}

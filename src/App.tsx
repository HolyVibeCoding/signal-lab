import { useEffect, useState } from 'react';
import { Download, SlidersHorizontal, Trash2, X } from 'lucide-react';
import { TEXT } from './i18n';
import type {
  AccentTheme,
  AcousticResult,
  EagleEyeResult,
  ForensicsResult,
  GazeSessionSummary,
  HistoryEntry,
  Language,
  LipMotionResult,
  ModuleId,
  WindowTraceResult,
} from './types';
import {
  addHistoryEntry,
  clearHistoryStorage,
  downloadJson,
  loadHistory,
  loadPrefs,
  savePrefs,
} from './utils/storage';
import { WindowTraceModule } from './components/WindowTraceModule';
import { ForensicsModule } from './components/ForensicsModule';
import { LipMotionModule } from './components/LipMotionModule';
import { LaplaceModule } from './components/LaplaceModule';
import { AcousticModule } from './components/AcousticModule';
import { EagleEyeModule } from './components/EagleEyeModule';
import { GazeStudioModule } from './components/GazeStudioModule';
import { BeaconModule } from './components/BeaconModule';

const MODULES: ModuleId[] = [
  'window-trace',
  'forensics',
  'lip-motion',
  'laplace',
  'acoustic',
  'eagle-eye',
  'gaze-studio',
  'beacon-esp',
];

const ACCENTS: Array<{ id: AccentTheme; swatch: string; label: string }> = [
  { id: 'mono', swatch: '#ffffff', label: 'Mono B&W' },
  { id: 'lime', swatch: '#84cc16', label: 'Lime' },
  { id: 'cyan', swatch: '#06b6d4', label: 'Cyan' },
  { id: 'amber', swatch: '#f59e0b', label: 'Amber' },
];

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('window-trace');
  const [language, setLanguage] = useState<Language>(() => loadPrefs().language);
  const [accent, setAccent] = useState<AccentTheme>(() => loadPrefs().accent);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  const [restoredWindow, setRestoredWindow] = useState<WindowTraceResult | null>(null);
  const [restoredForensics, setRestoredForensics] = useState<ForensicsResult | null>(null);
  const [restoredLip, setRestoredLip] = useState<LipMotionResult | null>(null);
  const [restoredAcoustic, setRestoredAcoustic] = useState<AcousticResult | null>(null);
  const [restoredEagle, setRestoredEagle] = useState<EagleEyeResult | null>(null);
  const [restoredGaze, setRestoredGaze] = useState<GazeSessionSummary | null>(null);

  const t = TEXT[language];

  useEffect(() => {
    document.documentElement.setAttribute('data-accent', accent);
    document.documentElement.setAttribute('lang', language);
    savePrefs({ language, accent });
  }, [language, accent]);

  // Keyboard shortcuts 1-6 for instant module switching on tablet/desktop keyboards
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'Escape') {
        setDrawerOpen(false);
        return;
      }
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < MODULES.length && !e.metaKey && !e.ctrlKey && !e.altKey) {
        setActiveModule(MODULES[idx]);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const handleSaveResult = (module: ModuleId, title: string, subtitle: string, data: unknown) => {
    setHistory(addHistoryEntry({ module, title, subtitle, data }));
  };

  const handleRestoreHistory = (entry: HistoryEntry) => {
    if (entry.module === 'window-trace') setRestoredWindow(entry.data as WindowTraceResult);
    else if (entry.module === 'forensics') setRestoredForensics(entry.data as ForensicsResult);
    else if (entry.module === 'lip-motion') setRestoredLip(entry.data as LipMotionResult);
    else if (entry.module === 'acoustic') setRestoredAcoustic(entry.data as AcousticResult);
    else if (entry.module === 'eagle-eye') setRestoredEagle(entry.data as EagleEyeResult);
    else if (entry.module === 'gaze-studio') setRestoredGaze(entry.data as GazeSessionSummary);
    setActiveModule(entry.module);
    setDrawerOpen(false);
  };

  const handleClearHistory = () => {
    clearHistoryStorage();
    setHistory([]);
  };

  return (
    <div className="min-h-screen bg-black text-neutral-100 flex flex-col">
      <header className="sticky top-0 z-30 bg-black/95 backdrop-blur-sm border-b border-[#242424]">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
          <button
            type="button"
            onClick={() => setActiveModule('window-trace')}
            className="font-display text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 cursor-pointer"
          >
            {t.appName}
          </button>

          <nav className="hidden lg:flex items-center gap-3 xl:gap-6 text-[13px] xl:text-sm font-medium" aria-label="Modules">
            {MODULES.map((id) => {
              const isActive = activeModule === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveModule(id)}
                  className={`py-1 transition-colors whitespace-nowrap shrink-0 border-b-2 cursor-pointer ${
                    isActive
                      ? 'text-[var(--accent)] border-[var(--accent)]'
                      : 'text-neutral-400 border-transparent hover:text-white'
                  }`}
                >
                  {t.nav[id]}
                </button>
              );
            })}
          </nav>

          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium bg-[#0e0e0e] border border-[#303030] hover:border-white text-neutral-100 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{t.settings}</span>
          </button>
        </div>

        <nav
          className="lg:hidden border-t border-[#242424] px-3 py-1.5 flex items-center gap-1 overflow-x-auto"
          aria-label="Modules"
        >
          {MODULES.map((id) => {
            const isActive = activeModule === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setActiveModule(id)}
                className={`px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  isActive
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                    : 'text-neutral-400 hover:text-white'
                }`}
              >
                {t.nav[id]}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        {activeModule === 'window-trace' && (
          <WindowTraceModule
            t={t}
            language={language}
            accent={accent}
            restoredResult={restoredWindow}
            onSaveResult={(title, subtitle, data) => handleSaveResult('window-trace', title, subtitle, data)}
          />
        )}

        {activeModule === 'forensics' && (
          <ForensicsModule
            t={t}
            language={language}
            restoredResult={restoredForensics}
            onSaveResult={(title, subtitle, data) => handleSaveResult('forensics', title, subtitle, data)}
          />
        )}

        {activeModule === 'lip-motion' && (
          <LipMotionModule
            t={t}
            language={language}
            restoredResult={restoredLip}
            onSaveResult={(title, subtitle, data) => handleSaveResult('lip-motion', title, subtitle, data)}
          />
        )}

        {activeModule === 'laplace' && (
          <LaplaceModule
            t={t}
            language={language}
            onSaveResult={(title, subtitle, data) => handleSaveResult('laplace', title, subtitle, data)}
          />
        )}

        {activeModule === 'acoustic' && (
          <AcousticModule
            t={t}
            language={language}
            restoredResult={restoredAcoustic}
            onSaveResult={(title, subtitle, data) => handleSaveResult('acoustic', title, subtitle, data)}
          />
        )}

        {activeModule === 'eagle-eye' && (
          <EagleEyeModule
            t={t}
            language={language}
            accent={accent}
            restoredResult={restoredEagle}
            onSaveResult={(title, subtitle, data) => handleSaveResult('eagle-eye', title, subtitle, data)}
          />
        )}

        {activeModule === 'gaze-studio' && (
          <GazeStudioModule
            language={language}
            restoredResult={restoredGaze}
            onSaveResult={(title, subtitle, data) => handleSaveResult('gaze-studio', title, subtitle, data)}
          />
        )}

        {activeModule === 'beacon-esp' && <BeaconModule language={language} />}
      </main>

      {drawerOpen && (
        <div className="fixed inset-0 z-50 flex justify-end">
          <div className="absolute inset-0 bg-black/75" onClick={() => setDrawerOpen(false)} />
          <aside className="relative z-10 w-full max-w-sm bg-[#0a0a0a] border-l border-[#242424] h-full flex flex-col">
            <div className="flex items-center justify-between px-5 py-4 border-b border-[#242424]">
              <h2 className="font-display text-lg font-semibold text-white">
                {t.settings} &amp; {t.history}
              </h2>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="p-1.5 text-neutral-400 hover:text-white cursor-pointer"
                aria-label={t.close}
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-6">
              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-neutral-400">{t.language}</h3>
                <div className="grid grid-cols-3 gap-1.5">
                  {(['uk', 'ru', 'en'] as Language[]).map((code) => (
                    <button
                      key={code}
                      type="button"
                      onClick={() => setLanguage(code)}
                      className={`py-2 text-xs font-semibold border transition-colors cursor-pointer ${
                        language === code
                          ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)]'
                          : 'bg-[#121212] text-neutral-300 border-[#303030] hover:border-white'
                      }`}
                    >
                      {code.toUpperCase()}
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-2.5">
                <h3 className="text-xs font-semibold text-neutral-400">{t.accent}</h3>
                <div className="grid grid-cols-2 gap-2">
                  {ACCENTS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setAccent(item.id)}
                      className={`flex items-center gap-2.5 px-3 py-2 text-xs font-medium border transition-colors cursor-pointer ${
                        accent === item.id
                          ? 'border-[var(--accent)] bg-[#141414] text-white'
                          : 'border-[#242424] bg-black text-neutral-400 hover:text-white'
                      }`}
                    >
                      <span className="w-3 h-3 shrink-0 border border-neutral-600" style={{ backgroundColor: item.swatch }} />
                      <span>{item.label}</span>
                    </button>
                  ))}
                </div>
              </section>

              <section className="space-y-3 pt-4 border-t border-[#242424]">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-neutral-400">
                    {t.history} ({history.length})
                  </h3>
                  {history.length > 0 && (
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => downloadJson(`signal-lab-history-${Date.now()}.json`, history)}
                        className="inline-flex items-center gap-1 text-xs text-neutral-300 hover:text-white cursor-pointer"
                      >
                        <Download className="w-3 h-3" />
                        <span>{t.exportAll}</span>
                      </button>
                      <button
                        type="button"
                        onClick={handleClearHistory}
                        className="inline-flex items-center gap-1 text-xs text-neutral-500 hover:text-white cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>{t.clearHistory}</span>
                      </button>
                    </div>
                  )}
                </div>

                {history.length === 0 ? (
                  <p className="text-xs text-neutral-500">{t.emptyHistory}</p>
                ) : (
                  <div className="divide-y divide-[#1e1e1e]">
                    {history.map((entry) => (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => handleRestoreHistory(entry)}
                        className="w-full py-2.5 text-left hover:bg-[#141414] px-1.5 transition-colors cursor-pointer"
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="text-[var(--accent)] font-medium">{t.nav[entry.module]}</span>
                          <span className="font-mono-num text-neutral-500">
                            {new Date(entry.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                        <p className="text-sm text-white truncate mt-0.5">{entry.title}</p>
                        <p className="text-xs text-neutral-400 truncate">{entry.subtitle}</p>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            </div>
          </aside>
        </div>
      )}
    </div>
  );
}

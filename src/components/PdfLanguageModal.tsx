import { FileDown, X } from 'lucide-react';
import type { Language } from '../types';

interface PdfLanguageModalProps {
  open: boolean;
  defaultLang: Language;
  generating: boolean;
  onClose: () => void;
  onConfirm: (lang: Language) => void;
}

const MODAL_COPY: Record<Language, { title: string; subtitle: string; cancel: string; loading: string }> = {
  uk: {
    title: 'Оберіть мову PDF-звіту',
    subtitle: 'Звіт міститиме зображення, контурні докази, карту, таблицю ознак і шлях розвʼязання.',
    cancel: 'Скасувати',
    loading: 'Формування PDF...',
  },
  ru: {
    title: 'Выберите язык PDF-отчёта',
    subtitle: 'Отчёт включит изображения, контурные улики, карту, таблицу признаков и путь решения.',
    cancel: 'Отмена',
    loading: 'Формирование PDF...',
  },
  en: {
    title: 'Select PDF report language',
    subtitle: 'Includes evidence images, contour scan, map, clues table, and step-by-step reasoning path.',
    cancel: 'Cancel',
    loading: 'Building PDF...',
  },
};

export function PdfLanguageModal({
  open,
  defaultLang,
  generating,
  onClose,
  onConfirm,
}: PdfLanguageModalProps) {
  if (!open) return null;
  const copy = MODAL_COPY[defaultLang];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/80" onClick={() => !generating && onClose()} />
      <div className="relative z-10 w-full max-w-md border border-[#3a3a3a] bg-[#0a0a0a] p-6 space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-xl font-semibold text-white">{copy.title}</h2>
            <p className="text-xs text-neutral-400 mt-1 leading-relaxed">{copy.subtitle}</p>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            className="text-neutral-400 hover:text-white p-1 cursor-pointer"
            aria-label={copy.cancel}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { code: 'uk', label: 'Українська' },
              { code: 'ru', label: 'Русский' },
              { code: 'en', label: 'English' },
            ] as const
          ).map((item) => (
            <button
              key={item.code}
              type="button"
              disabled={generating}
              onClick={() => onConfirm(item.code)}
              className="flex flex-col items-center justify-center gap-1 py-4 border border-[#303030] bg-[#121212] hover:border-white hover:bg-white hover:text-black text-neutral-100 transition-colors cursor-pointer disabled:opacity-50"
            >
              <FileDown className="w-4 h-4" />
              <span className="text-xs font-semibold">{item.code.toUpperCase()}</span>
              <span className="text-[11px] opacity-75">{item.label}</span>
            </button>
          ))}
        </div>

        {generating && (
          <p className="text-xs font-mono-num text-center text-white">{copy.loading}</p>
        )}
      </div>
    </div>
  );
}

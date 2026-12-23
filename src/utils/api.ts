const API_BASE = ((import.meta.env.VITE_API_BASE as string | undefined) || '').trim().replace(/\/+$/, '');

function getLang(): 'uk' | 'ru' | 'en' {
  const lang = typeof document !== 'undefined' ? document.documentElement.lang : 'uk';
  if (lang === 'ru' || lang === 'en' || lang === 'uk') return lang;
  return 'uk';
}

function staticBackendMessage(status?: number): string {
  const lang = getLang();
  const code = status ? ` (${status})` : '';
  if (lang === 'ru') {
    return `AI-анализ недоступен на статическом хостинге${code}: GitHub Pages не запускает сервер /api/*. Клиентские инструменты (контуры, лупа, акустика, LAPLACE, Gaze Studio, Beacon) работают локально.`;
  }
  if (lang === 'en') {
    return `AI analysis is unavailable on static hosting${code}: GitHub Pages does not run the /api/* backend. Client-side tools (contours, loupe, acoustics, LAPLACE, Gaze Studio, Beacon) work locally.`;
  }
  return `AI-аналіз недоступний на статичному хостингу${code}: GitHub Pages не запускає сервер /api/*. Усі клієнтські інструменти (контури, лупа, акустика, LAPLACE, Gaze Studio, Beacon) працюють локально.`;
}

function buildApiUrl(url: string): string {
  if (/^https?:\/\//i.test(url)) return url;
  if (!API_BASE) return url;
  return `${API_BASE}${url.startsWith('/') ? url : `/${url}`}`;
}

function isStaticHostingMismatch(status: number, text: string, targetUrl: string): boolean {
  if (status === 405) return true;
  if (status === 404 && !API_BASE) {
    const trimmed = text.trimStart().toLowerCase();
    return trimmed.startsWith('<!doctype') || trimmed.startsWith('<html') || trimmed.includes('github.io');
  }
  if (!API_BASE && targetUrl.startsWith('/api/') && typeof window !== 'undefined') {
    return window.location.hostname.endsWith('.github.io') && (status === 404 || status === 405 || status === 501);
  }
  return false;
}

export async function postAnalyzeJson<T>(url: string, body: unknown): Promise<T> {
  const targetUrl = buildApiUrl(url);
  let res: Response;
  try {
    res = await fetch(targetUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
  } catch {
    const lang = getLang();
    if (typeof window !== 'undefined' && (window.location.hostname.endsWith('.github.io') || window.location.protocol === 'capacitor:' || window.location.hostname === 'localhost') && !API_BASE) {
      throw new Error(staticBackendMessage());
    }
    throw new Error(
      lang === 'ru'
        ? 'Нет соединения с сервером анализа.'
        : lang === 'en'
          ? 'Could not reach the analysis server.'
          : 'Немає з’єднання з сервером аналізу.'
    );
  }

  const text = await res.text();
  let parsed: Record<string, unknown> | null = null;
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = null;
    }
  }

  if (!res.ok) {
    if (isStaticHostingMismatch(res.status, text, url)) {
      throw new Error(staticBackendMessage(res.status));
    }
    const msg =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      (res.status === 503
        ? 'AI service is temporarily busy (503). Tap Retry in a few seconds.'
        : `Request failed (${res.status}).`);
    throw new Error(msg);
  }

  if (!parsed) {
    if (!API_BASE && typeof window !== 'undefined' && window.location.hostname.endsWith('.github.io')) {
      throw new Error(staticBackendMessage());
    }
    throw new Error('Empty response received from server.');
  }

  return parsed as T;
}

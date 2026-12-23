export async function postAnalyzeJson<T>(url: string, body: unknown): Promise<T> {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });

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
    const msg =
      (parsed && typeof parsed.error === 'string' && parsed.error) ||
      (res.status === 503
        ? 'AI service is temporarily busy (503). Tap Retry in a few seconds.'
        : `Request failed (${res.status}).`);
    throw new Error(msg);
  }

  if (!parsed) {
    throw new Error('Empty response received from server.');
  }

  return parsed as T;
}

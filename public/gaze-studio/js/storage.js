// LocalStorage persistence helpers for settings and custom face annotations.

import { APP_CONFIG, DEFAULT_SETTINGS } from './config.js';

let settingsCache = null;

export function loadSettings() {
  let urlLang = null;
  try {
    const p = new URLSearchParams(window.location.search).get('lang');
    if (p && APP_CONFIG.supportedLangs.includes(p)) urlLang = p;
  } catch {
    // ignore
  }
  if (settingsCache) {
    return urlLang ? { ...settingsCache, lang: urlLang } : { ...settingsCache };
  }
  try {
    let raw = localStorage.getItem(APP_CONFIG.storageKey);
    if (!raw && Array.isArray(APP_CONFIG.legacyStorageKeys)) {
      for (const k of APP_CONFIG.legacyStorageKeys) {
        raw = localStorage.getItem(k);
        if (raw) break;
      }
    }
    if (!raw) {
      settingsCache = { ...DEFAULT_SETTINGS, ...(urlLang ? { lang: urlLang } : {}) };
      return { ...settingsCache };
    }
    const parsed = JSON.parse(raw);
    settingsCache = parsed && typeof parsed === 'object'
      ? { ...DEFAULT_SETTINGS, ...parsed, ...(urlLang ? { lang: urlLang } : {}) }
      : { ...DEFAULT_SETTINGS, ...(urlLang ? { lang: urlLang } : {}) };
    return { ...settingsCache };
  } catch {
    settingsCache = { ...DEFAULT_SETTINGS, ...(urlLang ? { lang: urlLang } : {}) };
    return { ...settingsCache };
  }
}

export function saveSettings(partial) {
  try {
    if (!settingsCache) loadSettings();
    settingsCache = { ...settingsCache, ...partial };
    localStorage.setItem(APP_CONFIG.storageKey, JSON.stringify(settingsCache));
  } catch {
    // ignore quota / private browsing errors
  }
}

export function clearSettings() {
  settingsCache = { ...DEFAULT_SETTINGS };
  try {
    localStorage.removeItem(APP_CONFIG.storageKey);
    if (Array.isArray(APP_CONFIG.legacyStorageKeys)) {
      for (const k of APP_CONFIG.legacyStorageKeys) localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function saveAnnotationsRaw(data) {
  try {
    localStorage.setItem(APP_CONFIG.annotationsStorageKey, JSON.stringify(data));
  } catch {
    // ignore quota / private browsing errors
  }
}

export function loadAnnotationsRaw() {
  try {
    const raw = localStorage.getItem(APP_CONFIG.annotationsStorageKey);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

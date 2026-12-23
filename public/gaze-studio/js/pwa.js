// PWA controller: Service Worker registration, reliable cache clearing,
// forced update activation with fallback, beforeinstallprompt flow, and offline state.

export function createPWAController(callbacks = {}) {
  const {
    appVersion = '',
    onInstallChange = () => {},
    onUpdateReady = () => {},
    onOnlineChange = () => {},
    onCacheVersion = () => {},
  } = callbacks;

  let deferredPrompt = null;
  let swReg = null;
  let waitingWorker = null;
  let reloading = false;
  let applyingUpdate = false;
  let clearingCache = false;
  let isInstalled = false;
  let cacheVersion = '—';

  const detectStandalone = () =>
    Boolean(
      window.matchMedia?.('(display-mode: standalone)').matches ||
      window.matchMedia?.('(display-mode: minimal-ui)').matches ||
      window.navigator?.standalone === true
    );

  const detectIOS = () => {
    const ua = navigator.userAgent || '';
    return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  };

  const isIOS = detectIOS();
  isInstalled = detectStandalone();

  const emitInstall = () => {
    onInstallChange({
      isInstalled,
      isInstallable: Boolean(deferredPrompt),
      isIOS,
    });
  };

  const getRunningVersion = () => {
    if (typeof window !== 'undefined' && typeof window.__APP_VERSION__ === 'string' && window.__APP_VERSION__.trim()) {
      return window.__APP_VERSION__.trim();
    }
    return String(appVersion || '').trim();
  };

  const buildFreshUrl = () => {
    try {
      const u = new URL(window.location.href);
      u.searchParams.set('_bust', String(Date.now()));
      return u.toString();
    } catch {
      const base = String(window.location.href || './').split('#')[0];
      const sep = base.includes('?') ? '&' : '?';
      return `${base}${sep}_bust=${Date.now()}`;
    }
  };

  const forceFreshReload = () => {
    if (reloading) return;
    reloading = true;
    try {
      window.location.replace(buildFreshUrl());
    } catch {
      window.location.reload();
    }
  };

  const sendMessageWithTimeout = (worker, msg, timeoutMs = 600) =>
    new Promise((resolve) => {
      if (!worker) {
        resolve(false);
        return;
      }
      let settled = false;
      const done = (ok) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(ok);
      };
      const timer = setTimeout(() => done(false), timeoutMs);
      try {
        const ch = new MessageChannel();
        ch.port1.onmessage = () => done(true);
        worker.postMessage(msg, [ch.port2]);
      } catch {
        try {
          worker.postMessage(msg);
        } catch {
          // ignore
        }
        done(false);
      }
    });

  const wipeAllCachesAndWorkers = async () => {
    const tasks = [];

    if ('serviceWorker' in navigator) {
      const workers = new Set();
      if (navigator.serviceWorker.controller) workers.add(navigator.serviceWorker.controller);
      if (swReg?.active) workers.add(swReg.active);
      if (swReg?.waiting) workers.add(swReg.waiting);
      if (waitingWorker) workers.add(waitingWorker);

      let regs = [];
      try {
        regs = await navigator.serviceWorker.getRegistrations();
      } catch {
        regs = swReg ? [swReg] : [];
      }
      for (const r of regs) {
        if (r?.active) workers.add(r.active);
        if (r?.waiting) workers.add(r.waiting);
      }

      for (const w of workers) {
        tasks.push(sendMessageWithTimeout(w, { type: 'CLEAR_CACHE' }, 500));
      }

      await Promise.allSettled(tasks);

      // Unregister every SW registration matching this origin/scope
      await Promise.allSettled(
        regs.map((r) => (r && typeof r.unregister === 'function' ? r.unregister() : Promise.resolve(false)))
      );
      if (swReg && !regs.includes(swReg)) {
        await swReg.unregister().catch(() => {});
      }
    }

    if ('caches' in window) {
      try {
        const keys = await caches.keys();
        await Promise.allSettled(keys.map((k) => caches.delete(k)));
      } catch {
        // ignore cache API errors in restricted contexts
      }
    }

    // Clear Android WebView HTTP disk cache inside Capacitor APK builds
    try {
      const nativePlugin = window.Capacitor?.Plugins?.GazeSystemOverlay;
      if (nativePlugin && typeof nativePlugin.clearWebCache === 'function') {
        await nativePlugin.clearWebCache();
      }
    } catch {
      // ignore on web browsers or older APKs without clearWebCache
    }

    swReg = null;
    waitingWorker = null;
    cacheVersion = '—';
    onCacheVersion(cacheVersion);
  };

  const queryVersion = (worker) => {
    if (!worker) return;
    try {
      const ch = new MessageChannel();
      ch.port1.onmessage = (e) => {
        if (e.data?.version) {
          cacheVersion = e.data.version;
          onCacheVersion(cacheVersion);
        }
      };
      worker.postMessage({ type: 'GET_VERSION' }, [ch.port2]);
    } catch {
      // ignore messaging errors
    }
  };

  const checkServerVersion = async () => {
    try {
      const res = await fetch(`./version.json?_=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) return false;
      const data = await res.json();
      const serverVer = String(data?.version || '').trim();
      const runningVer = getRunningVersion();
      if (serverVer && runningVer && serverVer !== runningVer) {
        onUpdateReady(true);
        if (swReg) {
          await swReg.update().catch(() => {});
          if (swReg.waiting) waitingWorker = swReg.waiting;
        }
        return true;
      }
    } catch {
      // ignore offline / restricted host fetch errors
    }
    return false;
  };

  const ensureRegistration = async () => {
    if (swReg) return swReg;
    if (!('serviceWorker' in navigator)) return null;
    try {
      const existing = await navigator.serviceWorker.getRegistration('./');
      if (existing) {
        swReg = existing;
        return swReg;
      }
    } catch {
      // ignore lookup error
    }
    return null;
  };

  const registerServiceWorker = async () => {
    if (!('serviceWorker' in navigator)) return;
    try {
      if (window.self !== window.top) return;
    } catch {
      return;
    }
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', {
        scope: './',
        updateViaCache: 'none',
      });
      swReg = reg;

      if (reg.active) queryVersion(reg.active);

      if (reg.waiting && navigator.serviceWorker.controller) {
        waitingWorker = reg.waiting;
        onUpdateReady(true);
      }

      reg.addEventListener('updatefound', () => {
        const next = reg.installing;
        if (!next) return;
        next.addEventListener('statechange', () => {
          if (next.state === 'installed' && navigator.serviceWorker.controller) {
            waitingWorker = next;
            onUpdateReady(true);
          } else if (next.state === 'activated') {
            queryVersion(reg.active || next);
          }
        });
      });

      const hadController = Boolean(navigator.serviceWorker.controller);
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (hadController || applyingUpdate) {
          forceFreshReload();
        }
      });

      // Proactively check for new SW + server version whenever the app launches
      reg.update().catch(() => {});
      checkServerVersion();
    } catch {
      // SW registration may fail on restricted origins or non-HTTPS non-localhost hosts
      checkServerVersion();
    }
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    emitInstall();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    isInstalled = true;
    emitInstall();
  });

  window.addEventListener('online', () => {
    onOnlineChange(true);
    ensureRegistration().then((reg) => reg?.update().catch(() => {}));
    checkServerVersion();
  });
  window.addEventListener('offline', () => onOnlineChange(false));
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      ensureRegistration().then((reg) => reg?.update().catch(() => {}));
      checkServerVersion();
    }
  });

  if (window.matchMedia) {
    const mq = window.matchMedia('(display-mode: standalone)');
    const onMq = (e) => {
      if (e.matches) {
        isInstalled = true;
        emitInstall();
      }
    };
    if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onMq);
  }

  const promptInstall = async () => {
    if (deferredPrompt) {
      try {
        await deferredPrompt.prompt();
        const choice = await deferredPrompt.userChoice;
        deferredPrompt = null;
        if (choice?.outcome === 'accepted') isInstalled = true;
        emitInstall();
        return { outcome: choice?.outcome || 'dismissed' };
      } catch {
        return { outcome: 'error' };
      }
    }
    if (isIOS && !isInstalled) {
      return { outcome: 'ios-guide' };
    }
    return { outcome: 'unavailable' };
  };

  const waitForWorkerReady = (worker, timeoutMs = 4000) =>
    new Promise((resolve) => {
      if (!worker || worker.state === 'installed' || worker.state === 'activated') {
        resolve(worker?.state || null);
        return;
      }
      let settled = false;
      const finish = (st) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve(st);
      };
      const timer = setTimeout(() => finish(worker.state), timeoutMs);
      worker.addEventListener('statechange', () => {
        if (worker.state === 'installed' || worker.state === 'activated' || worker.state === 'redundant') {
          finish(worker.state);
        }
      });
    });

  const checkForUpdates = async () => {
    let found = false;
    const serverAhead = await checkServerVersion();
    if (serverAhead) found = true;

    const reg = await ensureRegistration();
    if (!reg) return found;

    try {
      await reg.update();
      if (reg.installing) {
        await waitForWorkerReady(reg.installing, 3500);
      }
      if (reg.waiting) {
        waitingWorker = reg.waiting;
        onUpdateReady(true);
        return true;
      }
    } catch {
      // fall back to serverAhead result
    }
    return found;
  };

  const applyUpdate = async () => {
    if (applyingUpdate || reloading) return;
    applyingUpdate = true;

    try {
      const reg = await ensureRegistration();
      const target =
        (waitingWorker && waitingWorker.state !== 'redundant' ? waitingWorker : null) ||
        (reg?.waiting && reg.waiting.state !== 'redundant' ? reg.waiting : null);

      if (target) {
        // Safety fallback: if controllerchange never fires (e.g., stale SW / multi-tab),
        // wipe caches + unregister stale SWs and perform a cache-busted reload.
        setTimeout(async () => {
          if (reloading) return;
          await wipeAllCachesAndWorkers();
          forceFreshReload();
        }, 1200);

        try {
          target.postMessage({ type: 'SKIP_WAITING' });
        } catch {
          await wipeAllCachesAndWorkers();
          forceFreshReload();
        }
        return;
      }

      if (reg?.installing) {
        const st = await waitForWorkerReady(reg.installing, 2500);
        if (st === 'installed' && reg.waiting) {
          waitingWorker = reg.waiting;
          setTimeout(async () => {
            if (reloading) return;
            await wipeAllCachesAndWorkers();
            forceFreshReload();
          }, 1200);
          reg.waiting.postMessage({ type: 'SKIP_WAITING' });
          return;
        }
      }

      // No waiting worker found (or version.json is ahead): force clean cache wipe + fresh reload
      await wipeAllCachesAndWorkers();
      forceFreshReload();
    } catch {
      forceFreshReload();
    }
  };

  const clearCachesAndReload = async () => {
    if (clearingCache || reloading) return;
    clearingCache = true;
    try {
      await wipeAllCachesAndWorkers();
    } catch {
      // proceed to forced fresh reload regardless
    }
    forceFreshReload();
  };

  const init = () => {
    emitInstall();
    onOnlineChange(navigator.onLine);
    registerServiceWorker();
  };

  return {
    init,
    promptInstall,
    checkForUpdates,
    applyUpdate,
    clearCachesAndReload,
    getState: () => ({
      isInstalled,
      isInstallable: Boolean(deferredPrompt),
      isIOS,
      isOnline: navigator.onLine,
      cacheVersion,
    }),
  };
}

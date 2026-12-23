// Minimal Capacitor WebView bridge for Gaze Overlay Studio (v2.0.0).
// Provides native WebView disk-cache clearing inside Android APK builds.

function getPlugin() {
  if (typeof window === 'undefined') return null;
  const cap = window.Capacitor;
  if (!cap) return null;
  if (cap.Plugins?.GazeSystemOverlay) return cap.Plugins.GazeSystemOverlay;
  if (typeof cap.registerPlugin === 'function') {
    try {
      return cap.registerPlugin('GazeSystemOverlay');
    } catch {
      return null;
    }
  }
  return null;
}

export function isNativeAndroidBridgeAvailable() {
  return Boolean(getPlugin());
}

export async function clearNativeWebCache() {
  const plugin = getPlugin();
  if (!plugin || typeof plugin.clearWebCache !== 'function') return false;
  try {
    const res = await plugin.clearWebCache();
    return Boolean(res?.cleared);
  } catch {
    return false;
  }
}

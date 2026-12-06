'use strict';

const Backup = (() => {
  const KEY = 'eiken-quest:release:backup-settings';
  const DAY = 86_400_000;
  const first = () => ({ changed: 0, exported: 0, snooze: 0, disabled: false });

  function load() {
    try {
      const stored = JSON.parse(localStorage.getItem(KEY));
      if (stored && ['changed', 'exported', 'snooze'].every(key =>
        Number.isSafeInteger(stored[key]) && stored[key] >= 0) && typeof stored.disabled === 'boolean') return stored;
    } catch { /* Metadata is independent of the learning record. */ }
    return first();
  }

  function save(settings) {
    try { localStorage.setItem(KEY, JSON.stringify(settings)); }
    catch { /* The current session can still use the preference. */ }
  }

  function due(settings, now = Date.now()) {
    return !settings.disabled && now >= settings.snooze &&
      settings.changed > settings.exported &&
      now - (settings.exported || settings.changed) >= 7 * DAY;
  }

  function fileName(now) {
    const timestamp = new Date(now + 9 * 3_600_000).toISOString();
    return `eiken-quest-release-${timestamp.slice(0, 10).replaceAll('-', '')}-${timestamp.slice(11, 19).replaceAll(':', '')}.json`;
  }

  async function handoff(file, download, device = navigator) {
    const share = { files: [file] };
    try {
      if (device.share && device.canShare?.(share)) {
        await device.share(share);
        return 'shared';
      }
    } catch (error) {
      if (error.name === 'AbortError') return 'cancelled';
    }
    download(file);
    return 'downloaded';
  }

  return Object.freeze({ DAY, load, save, defaults: first, due, fileName, handoff });
})();

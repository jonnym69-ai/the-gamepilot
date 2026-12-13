/**
 * Uninstall detection — the mirror of installWatcher.js.
 *
 * The renderer sends library entries that were absent from the latest scan;
 * this module re-checks the same local install markers (Steam appmanifest
 * StateFlags, Epic .item manifests, install-dir existence) and reports a
 * per-game verdict: 'installed' | 'uninstalled' | 'unknown'.
 *
 * 'uninstalled' is only returned when at least one applicable check ran and
 * every one of them failed — absence of evidence is never treated as proof,
 * so launcher-offline or partial-scan situations cannot produce false
 * positives. Entries with no verifiable marker return 'unknown' and stay in
 * the library.
 */

const fs = require('fs');
const { installMarkers } = require('./installWatcher');

const MAX_GAMES = 500;
const FIELD_LIMIT = 500;

const clip = (value) => String(value || '').slice(0, FIELD_LIMIT);

const sanitizeDescriptor = (raw, index) => {
  if (!raw || typeof raw !== 'object') return null;
  const descriptor = {
    index,
    platform: clip(raw.platform).toLowerCase(),
    appid: clip(raw.appid),
    launchId: clip(raw.launchId),
    catalogItemId: clip(raw.catalogItemId),
    appName: clip(raw.appName),
    installDir: clip(raw.installDir),
  };
  return descriptor.platform ||
    descriptor.appid ||
    descriptor.installDir ||
    descriptor.appName ||
    descriptor.launchId ||
    descriptor.catalogItemId
    ? descriptor
    : null;
};

const isNumericAppId = (value) => /^\d{1,10}$/.test(String(value || ''));

// Only absolute paths count as evidence — a relative or junk installDir must
// never be allowed to produce an 'uninstalled' verdict on its own.
const isUsableInstallDir = (value) =>
  typeof value === 'string' &&
  value.length > 0 &&
  (/^[a-zA-Z]:[\\/]/.test(value) || value.startsWith('\\\\') || value.startsWith('/'));

const dirExists = (dir) => {
  try {
    return fs.existsSync(dir);
  } catch {
    return false;
  }
};

/**
 * Pure verdict resolver — exported for tests via __test.
 * `checks` is a list of booleans, one per applicable marker. Any true means
 * installed; all-false means uninstalled; empty means unknown.
 */
const verdictFromChecks = (checks) => {
  if (!checks.length) return 'unknown';
  return checks.some(Boolean) ? 'installed' : 'uninstalled';
};

const collectChecks = (entry, epicIndex) => {
  const checks = [];
  const isWindows = process.platform === 'win32';

  // Steam manifests only count for Steam-platform entries — other launchers
  // can carry numeric ids that would produce meaningless manifest misses.
  if (isWindows && entry.platform === 'steam' && isNumericAppId(entry.appid) && installMarkers) {
    checks.push(installMarkers.isSteamInstalled(entry.appid));
  }

  if (isWindows && epicIndex && epicIndex.size > 0 && (entry.platform === 'epic' || entry.platform === 'epic games')) {
    const ids = [entry.appName, entry.launchId, entry.catalogItemId].filter(Boolean);
    const hits = ids.map((id) => epicIndex.get(id)).filter((value) => value !== undefined);
    // Non-empty index + no manifest for this game = Epic no longer has it.
    checks.push(hits.length > 0 ? hits.some(Boolean) : false);
  }

  if (isUsableInstallDir(entry.installDir)) {
    checks.push(dirExists(entry.installDir));
  }

  return checks;
};

function registerIpcHandlers(ipcMain) {
  ipcMain.handle('check-games-install-status', async (_event, payload) => {
    try {
      const list = (Array.isArray(payload) ? payload : []).slice(0, MAX_GAMES);
      const descriptors = list.map(sanitizeDescriptor).filter((entry) => entry && entry.platform !== 'manual');

      const needsEpicIndex = descriptors.some((entry) => entry.platform === 'epic' || entry.platform === 'epic games');
      let epicIndex = null;
      if (needsEpicIndex && process.platform === 'win32' && installMarkers) {
        try {
          epicIndex = installMarkers.buildEpicInstalledIndex();
        } catch {
          epicIndex = null;
        }
      }

      const results = descriptors.map((entry) => ({
        index: entry.index,
        status: verdictFromChecks(collectChecks(entry, epicIndex)),
      }));
      return { ok: true, results };
    } catch (error) {
      console.warn('[Electron] install-status check failed:', error?.message || error);
      return { ok: false, results: [] };
    }
  });
}

module.exports = {
  registerIpcHandlers,
  __test: {
    sanitizeDescriptor,
    isNumericAppId,
    isUsableInstallDir,
    verdictFromChecks,
    collectChecks,
    MAX_GAMES,
  },
};

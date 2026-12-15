/**
 * FarewellService — records games that have been uninstalled.
 *
 * Store: `farewellGamesV1` (localStorage via StorageService). Each record
 * keeps a snapshot of the last-known library entry so playtime, ratings and
 * launch stats survive the farewell and merge back automatically if the game
 * is ever reinstalled (see prepareMerge).
 *
 * Detection is scan-driven: LibraryScanCoordinatorService calls
 * prepareMerge() before merging and detectUninstalled() after. Detection only
 * tombstones on positive evidence from the main-process install-marker checks
 * (electron/uninstallDetector.js) — a game missing from a scan but still
 * installed is never farewelled.
 */

import StorageService from './StorageService';
import { getCanonicalGameKey } from './LibraryDataService';
import { getElectronAPI, isElectronRuntime } from './ElectronBridge';

const STORAGE_KEY = 'farewellGamesV1';
const SUSPECT_KEY = 'uninstallSuspectsV1';
export const FAREWELLS_CHANGED_EVENT = 'gamepilot:farewells-changed';
const MAX_NOTE_LENGTH = 140;
const MAX_RECORDS = 500;
const MAX_IPC_GAMES = 500;
// A game must verdict 'uninstalled' on two checks at least this far apart
// before it is farewelled — protects against transient misses like an
// unplugged external drive hosting a Steam library.
const SUSPECT_CONFIRM_MS = 30 * 60 * 1000;

const notifyChanged = () => {
  if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
    window.dispatchEvent(new CustomEvent(FAREWELLS_CHANGED_EVENT));
  }
};

const persist = (records) => {
  StorageService.set(STORAGE_KEY, records.slice(0, MAX_RECORDS));
  notifyChanged();
};

// Canonical key first (same dedupe key mergeLibraryUpdates uses), raw
// lowercased name as fallback for punctuation-only titles.
const keyFor = (game) => {
  const canonical = getCanonicalGameKey(game);
  if (canonical) return canonical;
  const name = String(game?.name || '')
    .trim()
    .toLowerCase();
  return name ? `name:${name}` : null;
};

const isValidRecord = (record) =>
  record &&
  typeof record === 'object' &&
  typeof record.name === 'string' &&
  record.name.trim().length > 0 &&
  record.game &&
  typeof record.game === 'object' &&
  typeof record.uninstalledAt === 'string';

const toDescriptor = (game) => ({
  platform: game?.platform || '',
  appid: game?.appid || game?.launchId || '',
  launchId: game?.launchId || '',
  catalogItemId: game?.catalogItemId || '',
  appName: game?.appName || '',
  installDir: game?.installDir || '',
});

const loadSuspects = () => {
  try {
    const stored = StorageService.get(SUSPECT_KEY, {});
    return stored && typeof stored === 'object' ? stored : {};
  } catch {
    return {};
  }
};

const saveSuspects = (map) => {
  try {
    StorageService.set(SUSPECT_KEY, map);
  } catch {
    // suspect tracking is best-effort — never block library flows
  }
};

class FarewellService {
  static list() {
    try {
      const stored = StorageService.get(STORAGE_KEY, []);
      return (Array.isArray(stored) ? stored : [])
        .filter(isValidRecord)
        .sort((a, b) => String(b.uninstalledAt).localeCompare(String(a.uninstalledAt)));
    } catch {
      return [];
    }
  }

  static getByGame(game) {
    const key = keyFor(game);
    const name = String(game?.name || '');
    return (
      this.list().find((record) => {
        if (key && record.key === key) return true;
        return !record.key && record.name === name;
      }) || null
    );
  }

  /** Idempotent — returns the existing record when the game is already gone. */
  static add(game, { detectedBy = 'scan', uninstalledAt = new Date().toISOString() } = {}) {
    if (!game || typeof game !== 'object' || !game.name) return null;
    const existing = this.getByGame(game);
    if (existing) return existing;

    const record = {
      key: keyFor(game),
      name: String(game.name),
      game,
      platform: game.platform || null,
      appid: game.appid || null,
      uninstalledAt,
      detectedBy,
      note: null,
    };
    persist([...this.list(), record]);
    return record;
  }

  static remove(identifier) {
    const needle = String(identifier || '').trim();
    if (!needle) return false;
    const records = this.list();
    const next = records.filter((record) => record.key !== needle && record.name !== needle);
    if (next.length === records.length) return false;
    persist(next);
    return true;
  }

  static updateNote(identifier, note) {
    const records = this.list();
    const index = records.findIndex((record) => record.key === identifier || record.name === identifier);
    if (index < 0) return null;
    const clean = String(note || '')
      .trim()
      .slice(0, MAX_NOTE_LENGTH);
    records[index] = { ...records[index], note: clean || null };
    persist(records);
    return records[index];
  }

  /**
   * Reinstall path: any farewell whose game shows up in a fresh scan is
   * cleared, and its snapshot is returned so the merge can restore stats.
   * Returns { effectiveCurrent, cleared } — effectiveCurrent is the original
   * array untouched when nothing was resurrected.
   */
  static prepareMerge(currentLibrary, scannedGames) {
    const records = this.list();
    if (records.length === 0 || !Array.isArray(scannedGames) || scannedGames.length === 0) {
      return { effectiveCurrent: currentLibrary, cleared: [] };
    }

    const scannedKeys = new Set(scannedGames.map((game) => keyFor(game)).filter(Boolean));
    const scannedNames = new Set(scannedGames.map((game) => game?.name).filter(Boolean));
    const libraryKeys = new Set((currentLibrary || []).map((game) => keyFor(game)).filter(Boolean));
    const libraryNames = new Set((currentLibrary || []).map((game) => game?.name).filter(Boolean));

    const cleared = [];
    const resurrected = [];
    const remaining = records.filter((record) => {
      const reinstalled = (record.key && scannedKeys.has(record.key)) || (!record.key && scannedNames.has(record.name));
      if (!reinstalled) return true;
      cleared.push(record);
      // Only feed the snapshot back when the game isn't already in the
      // library — otherwise it would merge as a duplicate entry.
      const alreadyPresent = record.key ? libraryKeys.has(record.key) : libraryNames.has(record.name);
      if (!alreadyPresent) {
        resurrected.push(record.game);
      }
      return false;
    });

    if (cleared.length === 0) {
      return { effectiveCurrent: currentLibrary, cleared: [] };
    }
    persist(remaining);
    return {
      effectiveCurrent: resurrected.length ? [...(currentLibrary || []), ...resurrected] : currentLibrary,
      cleared,
    };
  }

  /**
   * Post-merge detection: library entries absent from the scan are checked
   * against local install markers in the main process. Confirmed-uninstalled
   * games become farewell records and leave the returned library.
   * Never runs on an empty scan — a scan that found nothing is untrustworthy.
   */
  static async detectUninstalled(mergedLibrary, scannedGames) {
    const library = Array.isArray(mergedLibrary) ? mergedLibrary : [];
    if (!isElectronRuntime() || !Array.isArray(scannedGames) || scannedGames.length === 0) {
      return { library, added: [] };
    }

    const scannedKeys = new Set(scannedGames.map((game) => keyFor(game)).filter(Boolean));
    const scannedNames = new Set(scannedGames.map((game) => game?.name).filter(Boolean));

    const candidates = library.filter((game) => {
      if (!game || game.source === 'manual') return false;
      const key = keyFor(game);
      const stillScanned = (key && scannedKeys.has(key)) || scannedNames.has(game?.name);
      return !stillScanned;
    });
    if (candidates.length === 0) return { library, added: [] };

    const electronAPI = getElectronAPI();
    if (!electronAPI || typeof electronAPI.checkGamesInstallStatus !== 'function') {
      return { library, added: [] };
    }

    const descriptors = candidates.map(toDescriptor);
    let results = [];
    try {
      const response = await electronAPI.checkGamesInstallStatus(descriptors);
      results = response?.ok && Array.isArray(response.results) ? response.results : [];
    } catch {
      return { library, added: [] };
    }

    const statusByIndex = new Map(results.map((entry) => [entry?.index, entry?.status]));
    const entries = candidates.map((game, index) => ({
      game,
      status: statusByIndex.get(index) || 'unknown',
    }));

    // Games verified present by this scan drop any stale suspicion.
    const suspects = loadSuspects();
    let suspectsChanged = false;
    scannedGames.forEach((game) => {
      const key = keyFor(game);
      if (key && suspects[key]) {
        delete suspects[key];
        suspectsChanged = true;
      }
    });
    if (suspectsChanged) saveSuspects(suspects);

    const confirmed = this._applyVerdicts(entries);
    if (confirmed.length === 0) return { library, added: [] };

    const confirmedSet = new Set(confirmed);
    const added = [];
    const next = library.filter((game) => {
      if (!confirmedSet.has(game)) return true;
      const record = this.add(game, { detectedBy: 'scan' });
      if (record) added.push(record);
      return false;
    });

    return { library: next, added };
  }

  /**
   * Two-strike uninstall confirmation. An 'uninstalled' verdict becomes a
   * suspect on first sight and only confirms — returning the game for
   * farewell — when a prior suspect is at least SUSPECT_CONFIRM_MS old.
   * 'installed' clears a suspect; 'unknown' leaves it untouched.
   */
  static _applyVerdicts(entries) {
    const suspects = loadSuspects();
    const now = Date.now();
    const next = { ...suspects };
    const confirmed = [];

    (Array.isArray(entries) ? entries : []).forEach(({ game, status }) => {
      const key = keyFor(game);
      if (!key) return;
      if (status === 'uninstalled') {
        const prev = suspects[key];
        if (prev && now - prev.firstSeen >= SUSPECT_CONFIRM_MS) {
          confirmed.push(game);
          delete next[key];
        } else {
          next[key] = { firstSeen: prev?.firstSeen || now, name: game?.name || key };
        }
      } else if (status === 'installed') {
        delete next[key];
      }
    });

    saveSuspects(next);
    return confirmed;
  }

  /**
   * Launch-time check: verifies every non-manual library game against local
   * install markers — no scan required. Returns the game objects confirmed
   * uninstalled so the caller can drop them from the library; farewell
   * records are written here.
   */
  static async checkLibraryInstallStatus(library) {
    const games = (Array.isArray(library) ? library : []).filter((game) => game && game.source !== 'manual');
    if (!isElectronRuntime() || games.length === 0) return { removed: [], added: [] };

    const electronAPI = getElectronAPI();
    if (!electronAPI || typeof electronAPI.checkGamesInstallStatus !== 'function') {
      return { removed: [], added: [] };
    }

    const checked = games.slice(0, MAX_IPC_GAMES);
    let results = [];
    try {
      const response = await electronAPI.checkGamesInstallStatus(checked.map(toDescriptor));
      results = response?.ok && Array.isArray(response.results) ? response.results : [];
    } catch {
      return { removed: [], added: [] };
    }
    if (results.length === 0) return { removed: [], added: [] };

    const statusByIndex = new Map(results.map((entry) => [entry?.index, entry?.status]));
    const entries = checked.map((game, index) => ({
      game,
      status: statusByIndex.get(index) || 'unknown',
    }));
    const confirmed = this._applyVerdicts(entries);
    if (confirmed.length === 0) return { removed: [], added: [] };

    const added = [];
    confirmed.forEach((game) => {
      const record = this.add(game, { detectedBy: 'startup' });
      if (record) added.push(record);
    });
    return { removed: confirmed, added };
  }
}

export default FarewellService;

import StorageService from './StorageService';
import SessionRepository from './SessionRepository';

const KEY = 'playthroughsV1';

const clone = (value) => JSON.parse(JSON.stringify(value));
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const gameKey = (gameName) => String(gameName || '').trim();

const createRunId = () => `pt-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

const END_STATUSES = ['completed', 'beaten', 'shelved', 'abandoned'];

const emptyRecord = () => ({ runs: [], activeRunId: null });

const readStore = () => {
  const stored = StorageService.get(KEY, {});
  return isPlainObject(stored) ? stored : {};
};

const writeStore = (store) => {
  StorageService.set(KEY, store);
};

const getRecord = (gameName) => {
  const key = gameKey(gameName);
  if (!key) return { ...emptyRecord(), pendingStoreHours: [] };
  const record = readStore()[key];
  if (!isPlainObject(record)) return { ...emptyRecord(), pendingStoreHours: [] };
  return {
    runs: Array.isArray(record.runs) ? clone(record.runs) : [],
    activeRunId: typeof record.activeRunId === 'string' ? record.activeRunId : null,
    pendingStoreHours: Array.isArray(record.pendingStoreHours) ? clone(record.pendingStoreHours) : [],
  };
};

const saveRecord = (gameName, record) => {
  const key = gameKey(gameName);
  if (!key) return false;
  const store = readStore();
  store[key] = {
    runs: Array.isArray(record.runs) ? record.runs : [],
    activeRunId: record.activeRunId || null,
    pendingStoreHours: Array.isArray(record.pendingStoreHours) ? record.pendingStoreHours : [],
  };
  writeStore(store);
  return true;
};

const findRun = (record, runId) => (record.runs || []).find((run) => run && run.id === runId) || null;

const isActiveRun = (run) => Boolean(run) && !run.endedAt;

const toIsoOrNull = (value) => {
  if (!value) return null;
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : null;
};

const normalizeManual = (manual = {}) => {
  const source = isPlainObject(manual) ? manual : {};
  const minutes = Math.max(0, Math.round(Number(source.minutes) || 0));
  const startDate = typeof source.startDate === 'string' && source.startDate ? source.startDate : null;
  const endDate = typeof source.endDate === 'string' && source.endDate ? source.endDate : null;
  const note = typeof source.note === 'string' ? source.note.trim() : '';
  return { minutes, startDate, endDate, note };
};

const sessionTime = (session) => {
  const raw = session?.endTime || session?.timestamp || session?.ended_at || session?.startTime || session?.date;
  const ms = typeof raw === 'number' ? raw : Date.parse(raw);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

/**
 * PlaythroughService — named runs of a game ("Blind", "NG+", "Hard mode",
 * console play, import from another store). Tracked GamePilot sessions opt in
 * by carrying playthroughId; manual hours/dates cover play that happened
 * outside the app. Local-only, keyed by game name like the rest of curation.
 */
class PlaythroughService {
  static listRuns(gameName) {
    return getRecord(gameName).runs;
  }

  static getActiveRun(gameName) {
    const record = getRecord(gameName);
    return findRun(record, record.activeRunId);
  }

  static getActiveRunId(gameName) {
    const run = this.getActiveRun(gameName);
    return run && isActiveRun(run) ? run.id : null;
  }

  static createRun(gameName, options = {}) {
    const name = String(options.name || '').trim() || `Playthrough ${getRecord(gameName).runs.length + 1}`;
    const platform = String(options.platform || '').trim() || null;
    const note = typeof options.note === 'string' ? options.note.trim() : '';
    const manual = normalizeManual(
      options.manual || {
        minutes: options.manualMinutes,
        startDate: options.manualStartDate,
        endDate: options.manualEndDate,
      }
    );
    const record = getRecord(gameName);
    const run = {
      id: createRunId(),
      name,
      platform,
      note,
      createdAt: new Date().toISOString(),
      startedAt: manual.startDate ? `${manual.startDate}T00:00:00.000Z` : null,
      endedAt: null,
      status: 'active',
      manual,
    };
    record.runs.push(run);
    if (options.activate !== false) record.activeRunId = run.id;
    saveRecord(gameName, record);
    return run;
  }

  static updateRun(gameName, runId, patch = {}) {
    const record = getRecord(gameName);
    const run = findRun(record, runId);
    if (!run) return null;
    if (typeof patch.name === 'string' && patch.name.trim()) run.name = patch.name.trim();
    if (typeof patch.platform === 'string') run.platform = patch.platform.trim() || null;
    if (typeof patch.note === 'string') run.note = patch.note.trim();
    if (patch.manual && typeof patch.manual === 'object') {
      run.manual = { ...run.manual, ...normalizeManual({ ...run.manual, ...patch.manual }) };
    }
    if (typeof patch.status === 'string' && END_STATUSES.includes(patch.status)) run.status = patch.status;
    saveRecord(gameName, record);
    return run;
  }

  static deleteRun(gameName, runId) {
    const record = getRecord(gameName);
    const before = record.runs.length;
    record.runs = record.runs.filter((run) => run.id !== runId);
    if (record.runs.length === before) return false;
    if (record.activeRunId === runId) record.activeRunId = null;
    saveRecord(gameName, record);
    return true;
  }

  static setActiveRun(gameName, runId) {
    const record = getRecord(gameName);
    if (runId == null) {
      record.activeRunId = null;
      saveRecord(gameName, record);
      return true;
    }
    const run = findRun(record, runId);
    if (!run || !isActiveRun(run)) return false;
    record.activeRunId = runId;
    saveRecord(gameName, record);
    return true;
  }

  static endRun(gameName, runId, { status = 'completed', endedAt = null } = {}) {
    const record = getRecord(gameName);
    const run = findRun(record, runId);
    if (!run || !isActiveRun(run)) return null;
    run.endedAt = toIsoOrNull(endedAt) || new Date().toISOString();
    run.status = END_STATUSES.includes(status) ? status : 'completed';
    if (record.activeRunId === runId) record.activeRunId = null;
    saveRecord(gameName, record);
    return run;
  }

  static reopenRun(gameName, runId) {
    const record = getRecord(gameName);
    const run = findRun(record, runId);
    if (!run) return null;
    run.endedAt = null;
    run.status = 'active';
    saveRecord(gameName, record);
    return run;
  }

  /** Metadata merged into a new tracked session so the run owns its hours. */
  static getSessionMetadata(gameName) {
    const run = this.getActiveRun(gameName);
    if (!run || !isActiveRun(run)) return {};
    return {
      playthroughId: run.id,
      playthroughName: run.name,
      playthroughPlatform: run.platform || null,
    };
  }

  static getRunStats(gameName, runId, sessions = SessionRepository.getSessionHistory()) {
    const record = getRecord(gameName);
    const run = findRun(record, runId);
    if (!run) return null;
    const name = gameKey(gameName);
    const isGameSession = (session) => {
      const sessionName = gameKey(session?.gameName);
      return sessionName === name || (!sessionName && gameKey(session?.gameId) === name);
    };
    const matched = (Array.isArray(sessions) ? sessions : []).filter(
      (session) => session?.playthroughId === runId && isGameSession(session)
    );
    const times = matched.map(sessionTime).filter((ms) => ms !== null);
    return {
      sessionCount: matched.length,
      trackedMinutes: matched.reduce((sum, session) => sum + Math.max(0, Number(session?.playtimeMinutes) || 0), 0),
      manualMinutes: run.manual?.minutes || 0,
      totalMinutes:
        matched.reduce((sum, session) => sum + Math.max(0, Number(session?.playtimeMinutes) || 0), 0) +
        (run.manual?.minutes || 0),
      firstAt: times.length ? Math.min(...times) : null,
      lastAt: times.length ? Math.max(...times) : null,
      manual: run.manual || { minutes: 0, startDate: null, endDate: null, note: '' },
    };
  }

  /** Per-run stats plus the sessions that never joined a run. */
  static getGamePlaythroughs(gameName, { sessions = SessionRepository.getSessionHistory() } = {}) {
    const record = getRecord(gameName);
    const name = gameKey(gameName);
    const gameSessions = (Array.isArray(sessions) ? sessions : []).filter((session) => {
      const sessionName = gameKey(session?.gameName);
      return sessionName === name || (!sessionName && gameKey(session?.gameId) === name);
    });
    const knownIds = new Set(record.runs.map((run) => run.id));
    const unassigned = gameSessions.filter(
      (session) => !session?.playthroughId || !knownIds.has(session.playthroughId)
    );

    return {
      runs: record.runs.map((run) => ({
        ...clone(run),
        stats: this.getRunStats(gameName, run.id, gameSessions.length ? gameSessions : sessions),
      })),
      unassigned: {
        sessionCount: unassigned.length,
        trackedMinutes: unassigned.reduce(
          (sum, session) => sum + Math.max(0, Number(session?.playtimeMinutes) || 0),
          0
        ),
      },
      activeRunId: record.activeRunId,
      manualTotalMinutes: record.runs.reduce((sum, run) => sum + (run.manual?.minutes || 0), 0),
    };
  }

  /** Manual (outside-GamePilot) hours that should count toward "played". */
  static getManualPlaytimeMinutes(gameName) {
    return getRecord(gameName).runs.reduce((sum, run) => sum + (run.manual?.minutes || 0), 0);
  }

  /**
   * Store-reported hours that lost the merge (another store reported more).
   * Kept as pending entries so the user can turn them into a named run —
   * "Steam 90h + Xbox 24h" — instead of silently dropping them.
   */
  static recordStoreHours(gameName, { platform, appid = null, minutes, lastPlayed = null } = {}) {
    const key = gameKey(gameName);
    const total = Math.max(0, Math.round(Number(minutes) || 0));
    if (!key || total <= 0) return null;
    const store = String(platform || 'Unknown').trim() || 'Unknown';
    const id = appid != null && appid !== '' ? String(appid) : null;

    const record = getRecord(gameName);
    const list = Array.isArray(record.pendingStoreHours) ? record.pendingStoreHours : [];
    const index = list.findIndex((entry) => entry?.platform === store && (entry?.appid || null) === id);
    const entry = { platform: store, appid: id, minutes: total, lastPlayed: lastPlayed || null, consumedRunId: null };
    if (index >= 0) {
      // Hours only grow — keep the larger report, preserve a prior consumption.
      if (total > (list[index].minutes || 0)) {
        list[index] = { ...list[index], ...entry, consumedRunId: list[index].consumedRunId || null };
      }
    } else {
      list.push(entry);
    }
    record.pendingStoreHours = list;
    saveRecord(gameName, record);
    return entry;
  }

  static listPendingStoreHours(gameName) {
    return (getRecord(gameName).pendingStoreHours || []).filter((entry) => entry && !entry.consumedRunId);
  }

  static consumeStoreHours(gameName, { platform, appid = null }, runId = 'dismissed') {
    const key = gameKey(gameName);
    if (!key) return false;
    const record = getRecord(gameName);
    const list = Array.isArray(record.pendingStoreHours) ? record.pendingStoreHours : [];
    const id = appid != null && appid !== '' ? String(appid) : null;
    let changed = false;
    record.pendingStoreHours = list.map((entry) => {
      if (entry?.platform === platform && (entry?.appid || null) === id && !entry.consumedRunId) {
        changed = true;
        return { ...entry, consumedRunId: runId || 'dismissed' };
      }
      return entry;
    });
    if (changed) saveRecord(gameName, record);
    return changed;
  }

  /** Cheap library-enrichment summary — no session scan. */
  static getLibrarySummary(gameName) {
    const record = getRecord(gameName);
    const active = findRun(record, record.activeRunId);
    return {
      manualPlaytimeMinutes: record.runs.reduce((sum, run) => sum + (run.manual?.minutes || 0), 0),
      playthroughCount: record.runs.length,
      activePlaythroughId: active && isActiveRun(active) ? active.id : null,
      activePlaythroughName: active && isActiveRun(active) ? active.name : null,
      pendingStoreHourCount: record.pendingStoreHours.filter((entry) => entry && !entry.consumedRunId).length,
    };
  }
}

export default PlaythroughService;

import StorageService from './StorageService';
import SessionRepository from './SessionRepository';

const KEY = 'gameBadgesV1';

// Launch badges count real sessions/launches — there is no launch data to
// import, so these stay earned-in-app only. Hour badges count total hours,
// including imported store totals: backfilled badges are the onboarding hook.
export const LAUNCH_BADGE_THRESHOLDS = [5, 10, 25, 50, 100, 250];
export const HOUR_BADGE_THRESHOLDS = [5, 10, 25, 50, 75, 100, 250, 500, 1000];

const badgeKey = (kind, threshold) => `${kind}:${threshold}`;

const gameKey = (gameName) => String(gameName || '').trim();
const lowerKey = (gameName) => gameKey(gameName).toLowerCase();

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
};

const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const readStore = () => {
  const stored = StorageService.get(KEY, {});
  return isPlainObject(stored) ? stored : {};
};

const writeStore = (store) => StorageService.set(KEY, store);

// Session stats are memoized against the repository's cached history array —
// enrichLibrary calls this once per game, so rebuilding the index per call
// would be O(games × sessions) every render.
let sessionIndexCache = { source: null, byGame: new Map() };

const sessionStats = () => {
  const source =
    typeof SessionRepository.getSessionHistoryReadOnly === 'function'
      ? SessionRepository.getSessionHistoryReadOnly()
      : SessionRepository.getSessionHistory?.() || [];
  if (sessionIndexCache.source === source) return sessionIndexCache.byGame;
  const byGame = new Map();
  (Array.isArray(source) ? source : []).forEach((entry) => {
    const key = lowerKey(entry?.gameName || entry?.gameId);
    if (!key) return;
    const stats = byGame.get(key) || { sessions: 0, minutes: 0 };
    stats.sessions += 1;
    stats.minutes += num(entry?.playtimeMinutes ?? entry?.playtime ?? entry?.duration);
    byGame.set(key, stats);
  });
  sessionIndexCache = { source, byGame };
  return byGame;
};

const importedMinutes = (game = {}) =>
  num(game.importedPlaytimeMinutes) || num(game.playtimeForever) || num(game.totalPlaytime);

/**
 * Effective totals for badge checks. Hours follow the same no-double-count
 * rule as mergeTrackedGameData: the largest single report wins, then manual
 * playthrough hours (user-entered external time) are added on top.
 */
const gameStats = (game = {}) => {
  const key = lowerKey(game.name);
  const sessions = sessionStats().get(key) || { sessions: 0, minutes: 0 };
  const tracked = num(game.time_played);
  const minutes = Math.max(tracked, importedMinutes(game), sessions.minutes) + num(game.manualPlaytimeMinutes);
  const launches = Math.max(num(game.launch_count), sessions.sessions);
  return { launches: Math.round(launches), minutes: Math.round(minutes) };
};

const earnedMap = (gameName) => {
  const record = readStore()[gameKey(gameName)];
  return isPlainObject(record?.earned) ? record.earned : {};
};

const markEarned = (gameName, kind, threshold, at) => {
  const key = gameKey(gameName);
  if (!key) return null;
  const store = readStore();
  const record = isPlainObject(store[key]) ? store[key] : {};
  const earned = isPlainObject(record.earned) ? record.earned : {};
  const id = badgeKey(kind, threshold);
  if (earned[id]) return earned[id];
  const earnedAt = new Date(at || Date.now()).toISOString();
  earned[id] = earnedAt;
  store[key] = { earned };
  writeStore(store);
  return earnedAt;
};

/**
 * BadgeService — collectible thresholds per game. Launch badges count
 * sessions; hour badges count total hours including imported store totals,
 * so a first scan backfills a library's worth of history. Badges never
 * revoke: they record that a threshold was reached, not current standing.
 */
class BadgeService {
  static launchThresholds() {
    return [...LAUNCH_BADGE_THRESHOLDS];
  }

  static hourThresholds() {
    return [...HOUR_BADGE_THRESHOLDS];
  }

  /** Live stats for a library game entry (or { name } stub). */
  static getGameStats(game = {}) {
    return gameStats(game);
  }

  /**
   * Recompute a game's badges against live stats, persisting any new
   * crossings. Returns the newly earned badges, newest threshold last.
   */
  static syncGame(game = {}) {
    const name = gameKey(game.name || game.gameName);
    if (!name) return [];
    const stats = gameStats(game);
    const earned = earnedMap(name);
    const fresh = [];

    LAUNCH_BADGE_THRESHOLDS.forEach((threshold) => {
      const id = badgeKey('launch', threshold);
      if (stats.launches >= threshold && !earned[id]) {
        fresh.push({ kind: 'launch', threshold, earnedAt: markEarned(name, 'launch', threshold) });
      }
    });
    HOUR_BADGE_THRESHOLDS.forEach((threshold) => {
      const id = badgeKey('hour', threshold);
      if (stats.minutes >= threshold * 60 && !earned[id]) {
        fresh.push({ kind: 'hour', threshold, earnedAt: markEarned(name, 'hour', threshold) });
      }
    });

    return fresh;
  }

  /** All earned badges for a game, with threshold + earnedAt. */
  static list(gameName) {
    const name = gameKey(gameName);
    if (!name) return [];
    const earned = earnedMap(name);
    const badges = [];
    Object.entries(earned).forEach(([id, earnedAt]) => {
      const [kind, threshold] = id.split(':');
      badges.push({ kind, threshold: Number(threshold), earnedAt });
    });
    return badges.sort((a, b) => Date.parse(a.earnedAt || 0) - Date.parse(b.earnedAt || 0));
  }

  /** Progress view for UI: every threshold with earned state + next target. */
  static progress(game = {}) {
    const name = gameKey(game.name || game.gameName);
    const stats = gameStats(game);
    const earned = earnedMap(name);
    const build = (kind, thresholds, value) => {
      const rows = thresholds.map((threshold) => ({
        kind,
        threshold,
        earned: Boolean(earned[badgeKey(kind, threshold)]),
        earnedAt: earned[badgeKey(kind, threshold)] || null,
      }));
      const next = rows.find((row) => !row.earned) || null;
      return { value, rows, next };
    };
    return {
      launches: build('launch', LAUNCH_BADGE_THRESHOLDS, stats.launches),
      hours: build('hour', HOUR_BADGE_THRESHOLDS, Math.floor(stats.minutes / 60)),
    };
  }

  /**
   * Badges earned within a calendar month ('YYYY-MM'), for chronicle
   * narration. `limit` caps how many are reported (highest thresholds win).
   */
  static badgesEarnedInMonth(gameName, monthKey, { limit = 3 } = {}) {
    const name = gameKey(gameName);
    if (!name || !monthKey) return [];
    return this.list(name)
      .filter((badge) => {
        const ms = Date.parse(badge.earnedAt || '');
        if (!Number.isFinite(ms)) return false;
        const date = new Date(ms);
        const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
        return key === monthKey;
      })
      .sort((a, b) => b.threshold - a.threshold || a.kind.localeCompare(b.kind))
      .slice(0, limit)
      .map((badge) => ({ ...badge, gameName: name }));
  }

  /** All badge events across the store, for chronicle/feeds. */
  static getAllEarned({ limit = 500 } = {}) {
    const store = readStore();
    const events = [];
    Object.entries(store).forEach(([name, record]) => {
      const earned = isPlainObject(record?.earned) ? record.earned : {};
      Object.entries(earned).forEach(([id, earnedAt]) => {
        const [kind, threshold] = id.split(':');
        events.push({ kind, threshold: Number(threshold), earnedAt, gameName: name });
      });
    });
    return events
      .filter((event) => Number.isFinite(Date.parse(event.earnedAt || '')))
      .sort((a, b) => Date.parse(b.earnedAt) - Date.parse(a.earnedAt))
      .slice(0, limit);
  }

  /** Total earned badges across a library — for the onboarding card. */
  static countLibraryBadges(library = []) {
    const names = new Set((Array.isArray(library) ? library : []).map((game) => gameKey(game?.name)).filter(Boolean));
    if (names.size === 0) return 0;
    const store = readStore();
    let count = 0;
    names.forEach((name) => {
      const record = store[name];
      if (isPlainObject(record?.earned)) count += Object.keys(record.earned).length;
    });
    return count;
  }
}

export default BadgeService;

/**
 * SealService — "earned seals" for the Profile hero and share cards.
 *
 * Every seal is derived from real recorded data (sessions, completion
 * history, release years, platforms) — nothing is user-assigned and nothing
 * can be earned without the underlying history. Each seal carries a
 * `receipt` sentence that names the game/date/minutes that earned it.
 *
 * Returns newest-earned first, capped for display by callers.
 */
import SessionRepository, { getSessionMinutes, getSessionStartMs } from './SessionRepository';
import { getBlendedPlaytimeMinutes, isNonGameTitle } from './gameClassification';
import { displayGameTitle } from '../utils/gameTitle';
import { GameCurationService } from './GameCurationService';

const DAY_MS = 24 * 60 * 60 * 1000;
const CLEAR_STATUSES = new Set(['beaten', 'completed', '100%']);
const MAX_SEALS = 7;

const normalizeName = (value) => {
  const name = String(value || '').trim();
  return name || null;
};

const eventTime = (value) => {
  const ms = typeof value === 'number' ? value : Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : null;
};

const getReleaseYear = (game) => {
  if (!game) return null;
  const raw = game.releaseDate || game.release_date || game.releaseYear || game.year || game.first_release_date;
  if (!raw) return null;
  const match = String(raw).match(/\b(19|20)\d{2}\b/);
  return match ? Number(match[0]) : null;
};

const getPlatform = (game) => {
  const raw = game?.platform || game?.source || null;
  const name = String(raw || '').trim();
  return name && !/^(unknown|other|pc)$/i.test(name) ? name : null;
};

const formatDate = (ms) => {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
};

const formatDuration = (minutes) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total <= 0) return null;
  if (total < 60) return `${total}m`;
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
};

const push = (seals, seal) => {
  if (seal) seals.push(seal);
};

/**
 * @param {object} args
 * @param {Array}  args.library  - scanned library games
 * @param {Array}  [args.sessions] - session history (defaults to repository)
 * @returns {Array<{id:string, earnedAt:number, receipt:string}>}
 */
export const getSeals = ({ library = [], sessions = null } = {}) => {
  const games = (Array.isArray(library) ? library : []).filter(
    (game) => game && normalizeName(game.name || game.title) && !isNonGameTitle(game.name || game.title)
  );
  const history = Array.isArray(sessions) ? sessions : SessionRepository.getSessionHistory();
  const seals = [];

  // --- Clears: every 'beaten'/'completed'/'100%' completion-history entry ---
  const clears = [];
  games.forEach((game) => {
    const name = normalizeName(game.name || game.title);
    const displayName = displayGameTitle(name);
    (Array.isArray(game.completionHistory) ? game.completionHistory : []).forEach((entry) => {
      if (!CLEAR_STATUSES.has(entry?.status)) return;
      const at = eventTime(entry?.timestamp);
      if (!at) return;
      clears.push({ game, name, displayName, at, year: getReleaseYear(game) });
    });
  });
  clears.sort((a, b) => a.at - b.at);

  const withYear = clears.filter((clear) => clear.year);
  const currentYear = new Date().getFullYear();

  // First Edition — the oldest game you've ever beaten, by release year.
  const oldestClear = withYear.slice().sort((a, b) => a.year - b.year || a.at - b.at)[0];
  if (oldestClear) {
    push(seals, {
      id: 'first-edition',
      label: 'First Edition',
      earnedAt: oldestClear.at,
      receipt: `First Edition — finished ${oldestClear.displayName}, released ${oldestClear.year}, on ${formatDate(oldestClear.at)}.`,
    });
  }

  // The Archaeologist — a clear of a game released a decade+ ago. Suppressed
  // when it's the same title as First Edition (that seal already tells it).
  const archaeologist = withYear
    .filter((clear) => clear.year <= currentYear - 10 && clear.name !== oldestClear?.name)
    .sort((a, b) => b.at - a.at)[0];
  if (archaeologist) {
    push(seals, {
      id: 'archaeologist',
      label: 'Archaeologist',
      earnedAt: archaeologist.at,
      receipt: `The Archaeologist — finished ${archaeologist.displayName} (${archaeologist.year}) on ${formatDate(archaeologist.at)}.`,
    });
  }

  // The Latest Chapter — most recent clear.
  const newestClear = clears[clears.length - 1];
  if (newestClear) {
    push(seals, {
      id: 'latest-clear',
      label: 'Latest Chapter',
      earnedAt: newestClear.at,
      receipt: `The Latest Chapter — finished ${newestClear.displayName} on ${formatDate(newestClear.at)}.`,
    });
  }

  // Backlog Rescuer — a clear where the game sat in the library 365+ days.
  let rescuer = null;
  clears.forEach((clear) => {
    const added = GameCurationService.getDateAdded?.(clear.name) || null;
    if (!added || added >= clear.at) return;
    const shelfDays = Math.floor((clear.at - added) / DAY_MS);
    if (shelfDays >= 365 && (!rescuer || shelfDays > rescuer.shelfDays)) {
      rescuer = { ...clear, shelfDays };
    }
  });
  if (rescuer) {
    push(seals, {
      id: 'backlog-rescuer',
      label: 'Backlog Rescuer',
      earnedAt: rescuer.at,
      receipt: `Backlog Rescuer — ${rescuer.displayName} waited ${Math.floor(rescuer.shelfDays / 30)} months on the shelf before you finished it.`,
    });
  }

  // --- Session-derived seals ---
  const rows = (Array.isArray(history) ? history : [])
    .map((entry) => {
      const startMs = getSessionStartMs(entry);
      return {
        name: normalizeName(entry?.gameName || entry?.gameId),
        minutes: getSessionMinutes(entry),
        startMs,
      };
    })
    .filter((row) => row.name && !isNonGameTitle(row.name) && row.startMs > 0);

  // One-Sitting Legend — a single session of 6+ hours.
  const longest = rows.slice().sort((a, b) => b.minutes - a.minutes)[0];
  if (longest && longest.minutes >= 360) {
    push(seals, {
      id: 'one-sitting-legend',
      label: 'One-Sitting Legend',
      earnedAt: longest.startMs,
      receipt: `One-Sitting Legend — ${formatDuration(longest.minutes)} in ${displayGameTitle(longest.name)} on ${formatDate(longest.startMs)}.`,
    });
  }

  // The Night Owl — 10+ sessions that started between midnight and 5am.
  const nightRows = rows.filter((row) => {
    const hour = new Date(row.startMs).getHours();
    return hour >= 0 && hour < 5;
  });
  if (nightRows.length >= 10) {
    const latest = nightRows[nightRows.length - 1];
    push(seals, {
      id: 'night-owl',
      label: 'Night Owl',
      earnedAt: latest.startMs,
      receipt: `The Night Owl — ${nightRows.length} sessions started between midnight and 5am.`,
    });
  }

  // Multi-Launcher Nomad — real playtime across 3+ platforms/launchers.
  const platforms = new Set();
  games.forEach((game) => {
    if (getBlendedPlaytimeMinutes(game) <= 0) return;
    const platform = getPlatform(game);
    if (platform) platforms.add(platform);
  });
  if (platforms.size >= 3) {
    push(seals, {
      id: 'multi-launcher-nomad',
      label: 'Multi-Launcher Nomad',
      earnedAt: Date.now(),
      receipt: `Multi-Launcher Nomad — tracked playtime across ${platforms.size} platforms: ${[...platforms].slice(0, 4).join(', ')}.`,
    });
  }

  return seals
    .sort((a, b) => b.earnedAt - a.earnedAt)
    .slice(0, MAX_SEALS)
    .map((seal) => ({ id: seal.id, label: seal.label, earnedAt: seal.earnedAt, receipt: seal.receipt }));
};

const SealService = { getSeals };

export default SealService;

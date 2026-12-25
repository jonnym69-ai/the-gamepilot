import StorageService from './StorageService';
import { PlaytimeAutoLogger } from './PlaytimeAutoLogger';
import { isNonGameTitle } from './gameClassification';

const ERA_WINDOW_DAYS = 30;
const PREVIOUS_WINDOW_DAYS = 30;
const HALF_LIFE_DAYS = 14;
// For imported launcher playtime, "current era" is estimated from how recently
// each game was last played — a game touched today outweighs one untouched for
// a month, with a 10-day recency half-life on top of lifetime minutes.
const ESTIMATED_ERA_HALF_LIFE_DAYS = 10;
const ERA_HISTORY_KEY = 'currentEraHistory';
const ERA_PENDING_KEY = 'currentEraPending';
const ERA_HISTORY_LIMIT = 10;

const DAY_MS = 24 * 60 * 60 * 1000;
// An era is a sustained stretch, not a daily reading: the signature must hold
// for a week before it earns a place in the archive, and stored entries that
// were replaced within a day are treated as label churn and dropped on read.
const ERA_COMMIT_MS = 7 * DAY_MS;
const ERA_FLICKER_MS = DAY_MS;
// Real-session eras also need enough sustained evidence: several active days,
// a handful of sessions, and a few hours inside the 30-day window. Anything
// weaker is a focus or a deep run, not an era.
const ERA_MIN_ACTIVE_DAYS = 5;
const ERA_MIN_SESSIONS = 4;
const ERA_MIN_TOTAL_MINUTES = 300;

const eraSignature = (genre, topGame) => `${genre || 'none'}|${topGame || 'none'}`;

// Older entries encoded the derived era name inside their signature, so every
// label change (theme flip, naming tweak) read as a new era. Signatures are
// rebuilt from the stored genre + top game, consecutive duplicates collapse,
// and entries superseded within a day are discarded as churn. Returns the
// original array reference when nothing needed cleaning.
const sanitizeEraHistory = (entries) => {
  if (!Array.isArray(entries)) return [];
  let changed = false;

  const normalized = entries.filter(Boolean).map((entry) => {
    const signature = eraSignature(entry.genre, entry.topGame);
    // Entries archived before the leading-"The" fix can carry "The The X Era" —
    // normalize the stored label so every reader narrates it cleanly.
    const name = entry.name ? String(entry.name).replace(/^The\s+The\b\s*/i, 'The ') : entry.name;
    if (signature !== entry.signature || name !== entry.name) changed = true;
    return { ...entry, signature, name };
  });

  const durable = normalized.filter((entry, i) => {
    const next = normalized[i + 1];
    const flicker =
      next && Number.isFinite(next.since) && Number.isFinite(entry.since) && next.since - entry.since < ERA_FLICKER_MS;
    if (flicker) changed = true;
    return !flicker;
  });

  const merged = [];
  durable.forEach((entry) => {
    const prev = merged[merged.length - 1];
    if (prev && prev.signature === entry.signature) {
      changed = true; // keep the earliest `since`
      return;
    }
    merged.push(entry);
  });

  const trimmed = merged.slice(-ERA_HISTORY_LIMIT);
  if (trimmed.length !== merged.length) changed = true;
  return changed ? trimmed : entries;
};

// Game titles often already start with "The" — strip it before wrapping so
// era names don't read "The The Lord of the Rings Era".
const stripLeadingThe = (value) =>
  String(value || '')
    .replace(/^the\s+/i, '')
    .trim();
const gameEraName = (gameName) => `The ${stripLeadingThe(gameName)} Era`;

// The stable display name for a signature: committed/pending entries keep the
// name they were recorded under instead of re-deriving it every call, so the
// label doesn't flicker while the substance stays the same.
const eraFlavorFor = (name, fallback) => {
  const theme = ERA_THEMES.find((t) => t.name === name);
  if (theme) return theme.flavor;
  if (name === 'The Quiet Season') return 'the games are waiting';
  if (name === 'The Wandering Era') return 'a bit of everything';
  if (name && name.endsWith(' Era')) return 'one game above all';
  return fallback;
};

const getSessionStart = (session) => {
  if (!session) return null;
  const raw = session.startTime || session.startedAt || session.timestamp || session.date || session.endTime || null;
  if (!raw) return null;
  const t = new Date(raw).getTime();
  return Number.isFinite(t) ? t : null;
};

const getSessionDuration = (session) => {
  if (!session) return 0;
  const raw = session.playtimeMinutes ?? session.duration ?? session.durationMinutes ?? session.playtime ?? 0;
  const num = Number(raw);
  if (!Number.isFinite(num)) return 0;
  return Math.max(0, num);
};

const normalizeKey = (value) => (value ? String(value).trim().toLowerCase() : '');

const getGameGenres = (game) => {
  if (!game) return [];
  const genres = game.genres || game.genre || [];
  if (Array.isArray(genres)) return genres.filter(Boolean).map((g) => String(g).toLowerCase());
  if (typeof genres === 'string') return [genres.toLowerCase()];
  return [];
};

// Broad genre clusters -> era flavor names
const ERA_THEMES = [
  {
    match: ['survival', 'zombie', 'crafting', 'open world survival craft'],
    name: 'The Wilderness Era',
    flavor: 'living off the land',
  },
  {
    match: ['souls-like', 'soulslike', 'difficult', 'roguelike', 'roguelite'],
    name: 'The Gauntlet Era',
    flavor: 'chasing the pain',
  },
  {
    match: ['rpg', 'jrpg', 'crpg', 'adventure', 'story-rich', 'visual novel'],
    name: 'The Saga Era',
    flavor: 'living in other worlds',
  },
  {
    match: ['shooter', 'fps', 'action', 'tps', 'boomer shooter'],
    name: 'The Frontline Era',
    flavor: 'running and gunning',
  },
  { match: ['sandbox', 'open world', 'simulation'], name: 'The Wanderer Era', flavor: 'no map, no rules' },
  {
    match: ['strategy', 'grand strategy', '4x', 'city builder', 'management', 'tycoon'],
    name: 'The War Room Era',
    flavor: 'thinking three turns ahead',
  },
  {
    match: ['horror', 'survival horror', 'psychological horror'],
    name: 'The Midnight Era',
    flavor: 'playing with the lights off',
  },
  { match: ['platformer', 'metroidvania', 'precision platformer'], name: 'The Momentum Era', flavor: 'always moving' },
  { match: ['racing', 'sports', 'driving'], name: 'The Grand Prix Era', flavor: 'chasing lap times' },
  { match: ['puzzle', 'logic', 'mystery'], name: 'The Puzzlebox Era', flavor: 'everything is a clue' },
  { match: ['indie', 'casual', 'relaxing'], name: 'The Slow Burn Era', flavor: 'small games, big feelings' },
  { match: ['mmo', 'multiplayer', 'co-op', 'pvp'], name: 'The Guildhall Era', flavor: 'never playing alone' },
];

const buildSnapshot = (sessions, library, now, windowDays) => {
  const cutoff = now - windowDays * DAY_MS;
  const windowSessions = sessions.filter((s) => {
    const start = getSessionStart(s);
    return start !== null && start >= cutoff && start <= now;
  });

  const weightFor = (session) => {
    const start = getSessionStart(session);
    if (start === null) return 1;
    const daysAgo = (now - start) / DAY_MS;
    return Math.exp((-0.6931471805599453 * daysAgo) / HALF_LIFE_DAYS);
  };

  const libraryByName = new Map();
  (Array.isArray(library) ? library : []).forEach((game) => {
    const key = normalizeKey(game?.name || game?.title);
    if (key) libraryByName.set(key, game);
  });

  const playtimeByGame = {};
  const genrePlaytime = {};
  const activeDaySet = new Set();
  let totalMinutes = 0;
  let sessionCount = 0;
  const durations = [];

  windowSessions.forEach((session) => {
    const duration = getSessionDuration(session);
    if (duration <= 0) return;
    const start = getSessionStart(session);
    if (start !== null) activeDaySet.add(Math.floor(start / DAY_MS));
    const weight = weightFor(session);
    const weighted = duration * weight;
    totalMinutes += weighted;
    sessionCount += weight;
    durations.push(duration);

    const key = normalizeKey(session.gameName || session.gameId);
    if (!key) return;
    playtimeByGame[key] = (playtimeByGame[key] || 0) + weighted;

    const game = libraryByName.get(key);
    getGameGenres(game).forEach((genre) => {
      genrePlaytime[genre] = (genrePlaytime[genre] || 0) + weighted;
    });
  });

  const displayNameFor = (key) => {
    const game = libraryByName.get(key);
    return game?.name || game?.title || key;
  };

  const topGames = Object.entries(playtimeByGame)
    .map(([key, minutes]) => ({ name: displayNameFor(key), minutes }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5);

  const sortedGenres = Object.entries(genrePlaytime).sort((a, b) => b[1] - a[1]);
  const dominantGenre = sortedGenres[0]?.[0] || null;
  const totalGenreMinutes = sortedGenres.reduce((acc, [, v]) => acc + v, 0);
  const dominantGenreShare =
    totalGenreMinutes > 0 && dominantGenre ? genrePlaytime[dominantGenre] / totalGenreMinutes : 0;

  const dominantGame = topGames[0] || null;
  const dominantGameShare = totalMinutes > 0 && dominantGame ? dominantGame.minutes / totalMinutes : 0;

  const avgSessionLength = durations.length ? Math.round(durations.reduce((a, b) => a + b, 0) / durations.length) : 0;

  const sessionBucket =
    avgSessionLength === 0 ? null : avgSessionLength < 30 ? 'short' : avgSessionLength < 90 ? 'medium' : 'long';

  return {
    windowDays,
    totalMinutes: Math.round(totalMinutes),
    sessionCount: Math.round(sessionCount * 10) / 10,
    rawSessionCount: windowSessions.length,
    activeDays: activeDaySet.size,
    avgSessionLength,
    sessionBucket,
    topGames,
    dominantGenre,
    dominantGenreShare,
    dominantGame,
    dominantGameShare,
    genreMix: sortedGenres.slice(0, 4).map(([genre, minutes]) => ({ genre, minutes: Math.round(minutes) })),
  };
};

const getImportedMinutes = (game) => {
  const candidates = [game?.importedPlaytimeMinutes, game?.playtimeForever, game?.totalPlaytime];
  return candidates.reduce((max, raw) => {
    const n = Number(raw);
    return Number.isFinite(n) ? Math.max(max, n) : max;
  }, 0);
};

const getLastPlayedMs = (game) => {
  const raw = game?.last_played || game?.lastPlayed || game?.lastPlayedMs;
  if (!raw) return null;
  const t = typeof raw === 'number' ? raw : new Date(raw).getTime();
  return Number.isFinite(t) && t > 0 ? t : null;
};

/**
 * Snapshot built from imported launcher playtime (Steam/GOG totals + last
 * played dates) instead of tracked sessions. Used only when the real session
 * window is empty so a fresh install can still show a meaningful era. Values
 * are recency-weighted estimates, never written to era history — tracked
 * sessions replace the estimate as they accumulate.
 */
const buildImportedEstimate = (library, now, windowDays) => {
  const cutoff = now - windowDays * DAY_MS;
  const playtimeByGame = {};
  const displayByKey = {};
  const genrePlaytime = {};
  let totalMinutes = 0;

  (Array.isArray(library) ? library : []).forEach((game) => {
    if (!game || isNonGameTitle(game.name || game.title)) return;
    const lastPlayedMs = getLastPlayedMs(game);
    if (!lastPlayedMs || lastPlayedMs < cutoff || lastPlayedMs > now) return;
    const minutes = getImportedMinutes(game);
    if (minutes <= 0) return;
    const key = normalizeKey(game.name || game.title);
    if (!key) return;
    const daysAgo = (now - lastPlayedMs) / DAY_MS;
    const weighted = minutes * Math.exp((-0.6931471805599453 * daysAgo) / ESTIMATED_ERA_HALF_LIFE_DAYS);
    if (weighted <= 0) return;
    playtimeByGame[key] = (playtimeByGame[key] || 0) + weighted;
    displayByKey[key] = game.name || game.title;
    totalMinutes += weighted;
    getGameGenres(game).forEach((genre) => {
      genrePlaytime[genre] = (genrePlaytime[genre] || 0) + weighted;
    });
  });

  if (totalMinutes <= 0) return null;

  const topGames = Object.entries(playtimeByGame)
    .map(([key, minutes]) => ({ name: displayByKey[key] || key, minutes }))
    .sort((a, b) => b.minutes - a.minutes)
    .slice(0, 5);

  const sortedGenres = Object.entries(genrePlaytime).sort((a, b) => b[1] - a[1]);
  const dominantGenre = sortedGenres[0]?.[0] || null;
  const totalGenreMinutes = sortedGenres.reduce((acc, [, v]) => acc + v, 0);
  const dominantGenreShare =
    totalGenreMinutes > 0 && dominantGenre ? genrePlaytime[dominantGenre] / totalGenreMinutes : 0;

  const dominantGame = topGames[0] || null;
  const dominantGameShare = totalMinutes > 0 && dominantGame ? dominantGame.minutes / totalMinutes : 0;

  return {
    windowDays,
    estimated: true,
    totalMinutes: Math.round(totalMinutes),
    sessionCount: 0,
    rawSessionCount: 0,
    activeDays: null,
    avgSessionLength: 0,
    sessionBucket: null,
    topGames,
    dominantGenre,
    dominantGenreShare,
    dominantGame,
    dominantGameShare,
    genreMix: sortedGenres.slice(0, 4).map(([genre, minutes]) => ({ genre, minutes: Math.round(minutes) })),
  };
};

const nameEra = (snapshot) => {
  if (!snapshot || snapshot.totalMinutes <= 0) {
    return { name: 'The Quiet Season', flavor: 'the games are waiting' };
  }
  const genre = snapshot.dominantGenre || '';
  const topGame = snapshot.topGames[0]?.name;
  // One game holding most of the window is its own era — "The Zomboid Era"
  // says more about the player than the genre it happened to be.
  if (snapshot.dominantGameShare >= 0.6 && snapshot.dominantGame?.minutes >= 600 && topGame) {
    return { name: gameEraName(topGame), flavor: 'one game above all', gameDominated: true };
  }
  // A themed genre name only applies when the genre genuinely dominates the
  // window — on a weak or mixed signal the top game's own name is the more
  // truthful (and more legible) era title.
  const theme =
    snapshot.dominantGenreShare >= 0.35 ? ERA_THEMES.find((t) => t.match.some((m) => genre.includes(m))) : null;
  if (theme) return { name: theme.name, flavor: theme.flavor };
  if (topGame && snapshot.dominantGameShare >= 0.35) {
    return { name: gameEraName(topGame), flavor: 'one game above all', gameDominated: true };
  }
  return { name: 'The Wandering Era', flavor: 'a bit of everything' };
};

const meetsEraThreshold = (snapshot) => {
  if (!snapshot || snapshot.totalMinutes <= 0) return false;
  if (snapshot.estimated) return true;
  return (
    (snapshot.activeDays || 0) >= ERA_MIN_ACTIVE_DAYS &&
    (snapshot.rawSessionCount || 0) >= ERA_MIN_SESSIONS &&
    snapshot.totalMinutes >= ERA_MIN_TOTAL_MINUTES
  );
};

const focusRead = (snapshot) => {
  const topGame = snapshot?.topGames?.[0]?.name || null;
  const topMinutes = snapshot?.topGames?.[0]?.minutes || 0;
  const share = snapshot?.dominantGameShare || 0;
  if (!topGame) return { name: 'The Wandering Era', flavor: 'a bit of everything', status: 'focus' };
  if (share >= 0.5 && topMinutes >= 180) {
    return { name: `Deep run: ${topGame}`, flavor: 'one game is getting the hours', status: 'binge' };
  }
  return { name: `Current focus: ${topGame}`, flavor: 'what you are playing right now', status: 'focus' };
};

const detectDrift = (current, previous) => {
  const notes = [];
  if (!current || current.totalMinutes <= 0) {
    return { hasDrift: false, notes: ['No recent play detected — the story is paused.'] };
  }
  if (!previous || previous.totalMinutes <= 0) {
    return { hasDrift: false, notes: ['Not enough history yet to spot a shift.'] };
  }

  if (current.dominantGenre && previous.dominantGenre && current.dominantGenre !== previous.dominantGenre) {
    notes.push(`Genre shift: ${previous.dominantGenre} → ${current.dominantGenre}`);
  }

  const prevTop = new Set((previous.topGames || []).slice(0, 3).map((g) => normalizeKey(g.name)));
  const newEntries = (current.topGames || []).filter((g) => !prevTop.has(normalizeKey(g.name)));
  if (newEntries.length > 0) {
    const names = newEntries
      .slice(0, 3)
      .map((g) => g.name)
      .join(', ');
    notes.push(`New in rotation: ${names}`);
  }

  const prevTopGame = previous.topGames?.[0]?.name;
  const currTopGame = current.topGames?.[0]?.name;
  if (prevTopGame && currTopGame && normalizeKey(prevTopGame) !== normalizeKey(currTopGame)) {
    notes.push(`Lead changed: ${prevTopGame} → ${currTopGame}`);
  }

  if (current.sessionBucket && previous.sessionBucket && current.sessionBucket !== previous.sessionBucket) {
    notes.push(
      `Session shape: ${previous.sessionBucket} → ${current.sessionBucket} (${previous.avgSessionLength}m → ${current.avgSessionLength}m avg)`
    );
  }

  if (previous.sessionCount > 0) {
    const paceChange = (current.sessionCount - previous.sessionCount) / previous.sessionCount;
    if (paceChange >= 0.4) notes.push('Pace up: playing noticeably more often.');
    else if (paceChange <= -0.4) notes.push('Pace down: sessions are getting rarer.');
  }

  return { hasDrift: notes.length > 0, notes };
};

export class CurrentEraService {
  static getCurrentEra() {
    const sessions = PlaytimeAutoLogger.getSessionHistory() || [];
    const library = StorageService.get('library', []);
    const now = Date.now();

    const current = buildSnapshot(sessions, library, now, ERA_WINDOW_DAYS);
    const previous = buildSnapshot(sessions, library, now - ERA_WINDOW_DAYS * DAY_MS, PREVIOUS_WINDOW_DAYS);
    const estimated = current.totalMinutes <= 0 ? buildImportedEstimate(library, now, ERA_WINDOW_DAYS) : null;
    const effectiveCurrent = estimated || current;

    const theme = nameEra(effectiveCurrent);
    const eraReady = meetsEraThreshold(effectiveCurrent);
    const drift = estimated
      ? {
          hasDrift: false,
          notes: ['Estimated from imported launcher playtime — tracked sessions will sharpen this.'],
        }
      : detectDrift(effectiveCurrent, previous);

    const signature = eraSignature(effectiveCurrent.dominantGenre, effectiveCurrent.topGames[0]?.name);
    const rawHistory = StorageService.get(ERA_HISTORY_KEY, []);
    let eraHistory = sanitizeEraHistory(rawHistory);
    if (eraHistory !== rawHistory) {
      try {
        StorageService.set(ERA_HISTORY_KEY, eraHistory);
      } catch {
        /* ignore */
      }
    }
    let lastEntry = eraHistory[eraHistory.length - 1] || null;
    let pending = StorageService.get(ERA_PENDING_KEY, null);
    if (pending?.signature === lastEntry?.signature) {
      try {
        StorageService.remove(ERA_PENDING_KEY);
      } catch {
        /* ignore */
      }
      pending = null;
    }

    // A signature only reaches the archive after holding for ERA_COMMIT_MS on
    // top of enough sustained evidence. Anything weaker was a wobble in the
    // window maths, not a real era.
    if (!estimated && eraReady) {
      if (lastEntry?.signature === signature) {
        if (pending) {
          try {
            StorageService.remove(ERA_PENDING_KEY);
          } catch {
            /* ignore */
          }
          pending = null;
        }
      } else if (pending?.signature === signature && now - pending.since >= ERA_COMMIT_MS) {
        eraHistory = [
          ...eraHistory.slice(-(ERA_HISTORY_LIMIT - 1)),
          {
            signature,
            name: theme.name,
            genre: effectiveCurrent.dominantGenre || null,
            topGame: effectiveCurrent.topGames[0]?.name || null,
            since: pending.since, // the era began when the pattern did
          },
        ];
        try {
          StorageService.set(ERA_HISTORY_KEY, eraHistory);
          StorageService.remove(ERA_PENDING_KEY);
        } catch {
          /* ignore */
        }
        pending = null;
        lastEntry = eraHistory[eraHistory.length - 1];
      } else if (pending?.signature !== signature) {
        pending = {
          signature,
          name: theme.name,
          genre: effectiveCurrent.dominantGenre || null,
          topGame: effectiveCurrent.topGames[0]?.name || null,
          since: now,
        };
        try {
          StorageService.set(ERA_PENDING_KEY, pending);
        } catch {
          /* ignore */
        }
      }
    } else if (pending) {
      // Nothing tracked in the window — a pending pattern can't mature while
      // nobody is playing, so discard it rather than let it ripen on pause.
      try {
        StorageService.remove(ERA_PENDING_KEY);
      } catch {
        /* ignore */
      }
      pending = null;
    }

    const stable = lastEntry?.signature === signature ? lastEntry : pending?.signature === signature ? pending : null;
    const committedCurrent = lastEntry?.signature === signature;
    const eraSince = stable?.since || now;

    let displayName = theme.name;
    let flavor = theme.flavor;
    let gameDominated = theme.gameDominated === true;
    let eraStatus = 'forming';
    let dayCount = null;

    if (estimated) {
      displayName = stable?.name || theme.name;
      flavor = eraFlavorFor(displayName, theme.flavor);
      gameDominated = Boolean(
        stable?.topGame ? displayName === gameEraName(stable.topGame) : theme.gameDominated === true
      );
      eraStatus = 'estimated';
    } else if (effectiveCurrent.totalMinutes <= 0) {
      displayName = 'The Quiet Season';
      flavor = 'the games are waiting';
      gameDominated = false;
      eraStatus = 'quiet';
    } else if (!eraReady) {
      const read = focusRead(effectiveCurrent);
      displayName = read.name;
      flavor = read.flavor;
      gameDominated = false;
      eraStatus = read.status;
    } else {
      displayName = stable?.name || theme.name;
      flavor = eraFlavorFor(displayName, theme.flavor);
      gameDominated = Boolean(
        stable?.topGame ? displayName === gameEraName(stable.topGame) : theme.gameDominated === true
      );
      eraStatus = committedCurrent ? 'era' : 'forming';
      dayCount = Math.max(1, Math.floor((now - eraSince) / DAY_MS) + 1);
    }

    return {
      name: displayName,
      flavor,
      gameDominated,
      estimated: Boolean(estimated),
      eraStatus,
      topGame: effectiveCurrent.topGames[0]?.name || null,
      dominantGameShare: effectiveCurrent.dominantGameShare,
      dayCount,
      snapshot: effectiveCurrent,
      previousSnapshot: previous,
      drift,
      history: eraHistory,
    };
  }

  /**
   * Past eras with start/end dates, newest first. Each recorded history entry
   * ends when the next signature takes over; the entry matching the current
   * era signature is excluded (it is the live era, not an archive record).
   */
  static getEraArchive() {
    try {
      const era = CurrentEraService.getCurrentEra();
      const history = Array.isArray(era?.history) ? era.history : [];
      if (history.length < 2) return [];

      const archive = [];
      for (let i = 0; i < history.length - 1; i += 1) {
        const entry = history[i];
        const next = history[i + 1];
        if (!entry?.since || !next?.since) continue;
        const days = Math.max(1, Math.round((next.since - entry.since) / DAY_MS));
        archive.push({
          name: entry.name,
          genre: entry.genre || null,
          topGame: entry.topGame || null,
          startedAt: entry.since,
          endedAt: next.since,
          days,
        });
      }
      return archive.reverse();
    } catch {
      return [];
    }
  }

  /**
   * The most recent era transition: which era just ended, how long it ran,
   * and what replaced it. Derived from history's last two signatures — null
   * until at least one real transition has been recorded. `transitionedAt`
   * is when the new era began; `signature` identifies this transition for
   * dismissal ("seen it") purposes.
   */
  static getEraTransition() {
    try {
      const era = CurrentEraService.getCurrentEra();
      const history = Array.isArray(era?.history) ? era.history : [];
      if (history.length < 2) return null;
      const previous = history[history.length - 2];
      const current = history[history.length - 1];
      if (!previous?.since || !current?.since || current.since <= previous.since) return null;
      return {
        endedEra: {
          name: previous.name,
          topGame: previous.topGame || null,
          days: Math.max(1, Math.round((current.since - previous.since) / DAY_MS)),
        },
        newEra: { name: current.name, topGame: current.topGame || null },
        transitionedAt: current.since,
        signature: `${previous.signature}>${current.signature}`,
      };
    } catch {
      return null;
    }
  }

  static getEraTagline() {
    try {
      const era = CurrentEraService.getCurrentEra();
      if (!era || !era.snapshot || era.snapshot.totalMinutes <= 0) return null;
      const topGame = era.snapshot.topGames[0]?.name;
      const parts = [`${era.name}`];
      if (topGame) parts.push(`lately led by ${topGame}`);
      if (era.estimated) {
        parts.push('estimated from imported playtime');
      } else {
        parts.push(`${(era.snapshot.totalMinutes / 60).toFixed(1)}h in the last ${era.snapshot.windowDays} days`);
      }
      return parts.join(' · ');
    } catch {
      return null;
    }
  }
}

export default CurrentEraService;

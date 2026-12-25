import SessionRepository, { getSessionMinutes, getSessionStartMs, getSessionTimestampMs } from './SessionRepository';
import StorageService from './StorageService';
import { isNonGameTitle } from './gameClassification';
import { displayGameTitle } from '../utils/gameTitle';
import { describeContest, CONTEST_DRAMA_KINDS } from '../utils/contest';

const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;
const MAX_ENTRIES = 10;
const MIN_PERIOD_MINUTES = 15;

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const SMALL_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
  'twenty',
];

const numWord = (n) => SMALL_WORDS[n] ?? String(Math.max(0, Math.round(Number(n) || 0)));
const countWords = (n, singular, plural = `${singular}s`) => `${numWord(n)} ${n === 1 ? singular : plural}`;
const capitalize = (text) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text);

// Prose durations in the Chronicle's voice: spelled out when small, numeric
// when large. Returns null for zero so sentences can be gated.
const durationWords = (minutes) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  if (total <= 0) return null;
  if (total < 60) return total === 1 ? 'one minute' : `${numWord(total)} minutes`;
  let hours = Math.floor(total / 60);
  const remainder = total - hours * 60;
  let half = false;
  if (remainder >= 45) hours += 1;
  else if (remainder >= 15) half = true;
  if (hours > 20) return `${Math.round(total / 60)} hours`;
  const head = half ? `${numWord(hours)} and a half` : numWord(hours);
  return `${head} hour${hours === 1 && !half ? '' : 's'}`;
};

const pad = (n) => String(n).padStart(2, '0');

// ISO-ish week key: Monday-start weeks, keyed by the Monday's date.
const weekKeyOf = (ms) => {
  const d = new Date(ms);
  const dow = (d.getDay() + 6) % 7; // Monday = 0
  const monday = new Date(d.getFullYear(), d.getMonth(), d.getDate() - dow);
  return `${monday.getFullYear()}-${pad(monday.getMonth() + 1)}-${pad(monday.getDate())}`;
};

const monthKeyOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
};

const keyToDate = (key, isWeek) => {
  const [y, m, d] = key.split('-').map(Number);
  return isWeek ? new Date(y, m - 1, d) : new Date(y, m - 1, 1);
};

const periodBounds = (kind, startMs) => {
  if (kind === 'week') return { startMs, endMs: startMs + WEEK_MS };
  const d = new Date(startMs);
  return { startMs, endMs: new Date(d.getFullYear(), d.getMonth() + 1, 1).getTime() };
};

const periodLabel = (kind, key, isCurrent) => {
  const date = keyToDate(key, kind === 'week');
  if (kind === 'week') {
    const sunday = new Date(date.getTime() + 6 * DAY_MS);
    const sameMonth = date.getMonth() === sunday.getMonth();
    const range = sameMonth
      ? `${date.getDate()}–${sunday.getDate()} ${MONTH_NAMES[sunday.getMonth()].slice(0, 3)}`
      : `${date.getDate()} ${MONTH_NAMES[date.getMonth()].slice(0, 3)} – ${sunday.getDate()} ${MONTH_NAMES[sunday.getMonth()].slice(0, 3)}`;
    return isCurrent ? `This week · ${range}` : `Week of ${range}`;
  }
  const label = `${MONTH_NAMES[date.getMonth()]} ${date.getFullYear()}`;
  return isCurrent ? `${label} so far` : label;
};

const normalizeName = (value) => {
  const name = String(value || '').trim();
  return name || null;
};

const dayKeyOf = (ms) => {
  const d = new Date(ms);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

const getGenres = (game) => {
  const raw = game?.genres || game?.genre || game?.genreNames || [];
  if (Array.isArray(raw)) return raw.map((g) => String(g).trim()).filter(Boolean);
  if (typeof raw === 'string') return raw.trim() ? [raw.trim()] : [];
  return [];
};

/**
 * Build one digest entry's prose from its stats. Returns a short paragraph —
 * every sentence is gated on a real fact, and only the most interesting
 * highlights are picked, never a full stat readout.
 */
const writeDigest = ({ kind, label, stats, isFirstEver, isPersonalBest }) => {
  const sentences = [];
  const { totalMinutes, sessions, gameCount, daysPlayed, topGame, runnerUp, genreLean, longest, debutNames } = stats;
  const minutes = totalMinutes;

  if (isFirstEver) {
    sentences.push(`Your first recorded ${kind} — the story starts here.`);
  } else if (isPersonalBest) {
    sentences.push(`${label} was your biggest ${kind} on record.`);
  }

  const total = durationWords(minutes);
  if (gameCount === 1 && topGame) {
    sentences.push(`All ${total} went to ${topGame.displayName}.`);
  } else if (gameCount > 1 && topGame && runnerUp) {
    const topShare = topGame.minutes / Math.max(1, minutes);
    const pairShare = (topGame.minutes + runnerUp.minutes) / Math.max(1, minutes);
    if (topShare >= 0.6) {
      sentences.push(
        `${capitalize(total)} across ${countWords(gameCount, 'game')} — ${topGame.displayName} took most of it.`
      );
    } else if (pairShare >= 0.8) {
      sentences.push(`${capitalize(total)} split between ${topGame.displayName} and ${runnerUp.displayName}.`);
    } else {
      sentences.push(`${capitalize(total)} across ${countWords(gameCount, 'game')} — ${topGame.displayName} led.`);
    }
  } else if (gameCount === 1) {
    sentences.push(`${capitalize(total || 'A little time')} in ${countWords(sessions, 'session')}.`);
  } else {
    sentences.push(
      `${capitalize(total || 'A little time')} across ${countWords(sessions, 'session')} and ${countWords(gameCount, 'game')}.`
    );
  }

  // Highlight sentences — contest drama, debuts and a marathon session can
  // coexist, but genre/evenings only fill in when none fired.
  const highlights = [];
  if (stats.contest && CONTEST_DRAMA_KINDS.has(stats.contest.kind)) {
    highlights.push(stats.contest.text);
  }
  if (debutNames.length === 1) {
    highlights.push(`First recorded session in ${debutNames[0]}.`);
  } else if (debutNames.length > 1) {
    const shown = debutNames.slice(0, 2).join(' and ');
    const extra = debutNames.length - 2;
    highlights.push(
      `${countWords(debutNames.length, 'new game')} joined the record — ${shown}${extra > 0 ? ` and ${countWords(extra, 'more', 'more')} besides` : ''}.`
    );
  }
  if (longest && longest.minutes >= 180) {
    highlights.push(
      `Longest session: ${durationWords(longest.minutes)} in ${longest.displayName} on ${WEEKDAY_NAMES[new Date(longest.startMs).getDay()]}.`
    );
  }
  if (highlights.length === 0) {
    if (genreLean) {
      highlights.push(`The record leans toward ${genreLean.join(' and ')}.`);
    } else if (daysPlayed >= 5 && gameCount > 0) {
      highlights.push(`${countWords(daysPlayed, 'evening')} of play.`);
    }
  }
  // Contest drama, debuts and a marathon session can coexist — cap at 3 so
  // a photo finish doesn't evict the debut/longest highlights entirely.
  sentences.push(...highlights.slice(0, 3));

  return sentences.filter(Boolean).slice(0, 5);
};

/**
 * Derive auto-diary digest entries from session history. Pure — callers
 * pass history and the game catalogue used for titles/genres.
 *
 * Returns newest-first entries:
 *   { id, kind: 'week'|'month', label, sentences, stats }
 */
export const buildDigests = (history, games = []) => {
  const rows = (Array.isArray(history) ? history : [])
    .map((entry) => {
      const startMs = getSessionStartMs(entry);
      const ts = getSessionTimestampMs(entry);
      return {
        name: normalizeName(entry?.gameName || entry?.gameId),
        minutes: getSessionMinutes(entry),
        startMs: startMs || ts,
        ts: ts || startMs,
      };
    })
    .filter((row) => row.name && !isNonGameTitle(row.name) && row.startMs > 0);

  if (rows.length === 0) return [];

  // Game catalogue: normalized name -> { displayName, genres }.
  const gameByName = new Map();
  (Array.isArray(games) ? games : []).forEach((game) => {
    const name = normalizeName(game?.name || game?.title);
    if (name && !gameByName.has(name.toLowerCase())) {
      gameByName.set(name.toLowerCase(), {
        displayName: displayGameTitle(name),
        genres: getGenres(game),
      });
    }
  });
  const metaFor = (name) => gameByName.get(name.toLowerCase()) || { displayName: displayGameTitle(name), genres: [] };

  // First-ever session per game — powers "debut" highlights.
  const firstSeenByName = new Map();
  rows.forEach((row) => {
    const key = row.name.toLowerCase();
    const prev = firstSeenByName.get(key);
    if (!prev || row.startMs < prev) firstSeenByName.set(key, row.startMs);
  });

  const periods = new Map(); // `${kind}:${key}` -> { kind, key, startMs, endMs, rows }
  const bucket = (kind, key, startMs, row) => {
    const mapKey = `${kind}:${key}`;
    if (!periods.has(mapKey)) {
      const bounds = periodBounds(kind, startMs);
      periods.set(mapKey, { kind, key, startMs, endMs: bounds.endMs, rows: [] });
    }
    periods.get(mapKey).rows.push(row);
  };
  rows.forEach((row) => {
    bucket('week', weekKeyOf(row.startMs), keyToDate(weekKeyOf(row.startMs), true).getTime(), row);
    bucket('month', monthKeyOf(row.startMs), keyToDate(monthKeyOf(row.startMs), false).getTime(), row);
  });

  const now = Date.now();
  const digests = [];

  [...periods.values()]
    .sort((a, b) => b.startMs - a.startMs)
    .forEach((period) => {
      const totalMinutes = period.rows.reduce((sum, row) => sum + row.minutes, 0);
      if (totalMinutes < MIN_PERIOD_MINUTES) return;

      const byGame = new Map();
      const daySet = new Set();
      let longest = null;
      const debuts = [];
      let genreMinutes = new Map();
      let genreCovered = 0;

      period.rows.forEach((row) => {
        const key = row.name.toLowerCase();
        const agg = byGame.get(key) || { name: row.name, minutes: 0 };
        agg.minutes += row.minutes;
        byGame.set(key, agg);
        daySet.add(dayKeyOf(row.startMs));
        if (row.minutes > (longest?.minutes || 0)) {
          longest = { ...row, displayName: metaFor(row.name).displayName };
        }
        const firstAt = firstSeenByName.get(key);
        if (firstAt >= period.startMs && firstAt < period.endMs) {
          debuts.push(metaFor(row.name).displayName);
        }
        const genres = metaFor(row.name).genres;
        if (genres.length > 0) {
          genreCovered += row.minutes;
          genres.forEach((genre) => {
            genreMinutes.set(genre, (genreMinutes.get(genre) || 0) + row.minutes);
          });
        }
      });

      const ranked = [...byGame.values()].sort((a, b) => b.minutes - a.minutes);
      const topGame = ranked[0] ? { ...ranked[0], displayName: metaFor(ranked[0].name).displayName } : null;
      const runnerUp = ranked[1] ? { ...ranked[1], displayName: metaFor(ranked[1].name).displayName } : null;
      const contest = describeContest({
        winnerName: topGame?.displayName,
        winnerMinutes: topGame?.minutes,
        runnerUpName: runnerUp?.displayName,
        runnerUpMinutes: runnerUp?.minutes,
      });

      // Genre lean: only when most of the period's minutes carry genre data
      // and one genre clearly dominates.
      let genreLean = null;
      if (totalMinutes > 0 && genreCovered / totalMinutes > 0.6 && genreMinutes.size > 0) {
        const [topGenre, topGenreMinutes] = [...genreMinutes.entries()].sort((a, b) => b[1] - a[1])[0];
        if (topGenreMinutes / genreCovered >= 0.5) genreLean = [topGenre];
      }

      digests.push({
        kind: period.kind,
        key: period.key,
        startMs: period.startMs,
        totalMinutes,
        sessions: period.rows.length,
        gameCount: byGame.size,
        daysPlayed: daySet.size,
        topGame,
        runnerUp,
        contest,
        genreLean,
        longest: longest && longest.minutes >= 60 ? longest : null,
        debutNames: [...new Set(debuts)],
      });
    });

  // Personal bests per kind (a period beats every earlier period of its kind)
  // and first-ever detection need chronological order — recompute ascending.
  const ascending = [...digests].sort((a, b) => a.startMs - b.startMs);
  const bestSoFar = { week: 0, month: 0 };
  ascending.forEach((digest) => {
    if (digest.totalMinutes > bestSoFar[digest.kind]) {
      bestSoFar[digest.kind] = digest.totalMinutes;
      digest.isPersonalBest = true;
    }
  });
  // Only the single earliest period per kind is "first ever".
  const earliestByKind = {};
  ascending.forEach((digest) => {
    if (!earliestByKind[digest.kind] || digest.startMs < earliestByKind[digest.kind].startMs) {
      earliestByKind[digest.kind] = digest;
    }
  });
  digests.forEach((digest) => {
    digest.isFirstEver = earliestByKind[digest.kind] === digest;
  });

  // Current-period detection: the period containing now.
  const currentWeekKey = weekKeyOf(now);
  const currentMonthKey = monthKeyOf(now);

  return digests
    .sort((a, b) => b.startMs - a.startMs)
    .slice(0, MAX_ENTRIES)
    .map((digest) => {
      const isCurrent =
        (digest.kind === 'week' && digest.key === currentWeekKey) ||
        (digest.kind === 'month' && digest.key === currentMonthKey);
      const label = periodLabel(digest.kind, digest.key, isCurrent);
      return {
        id: `${digest.kind}-${digest.key}`,
        kind: digest.kind,
        label,
        isCurrent,
        isFirstEver: digest.isFirstEver,
        isPersonalBest: digest.isPersonalBest,
        hasDebut: digest.debutNames.length > 0,
        hasLongRun: Boolean(digest.longest),
        hasDrama: CONTEST_DRAMA_KINDS.has(digest.contest?.kind),
        contest: digest.contest,
        sentences: writeDigest({
          kind: digest.kind,
          label,
          stats: digest,
          isFirstEver: digest.isFirstEver,
          isPersonalBest: digest.isPersonalBest,
        }),
        stats: {
          minutes: digest.totalMinutes,
          sessions: digest.sessions,
          games: digest.gameCount,
          days: digest.daysPlayed,
        },
      };
    })
    .filter((entry) => entry.sentences.length > 0);
};

const DiaryDigestService = {
  getDigests() {
    const history = SessionRepository.getSessionHistory();
    const library = StorageService.get('library', []) || [];
    // Highlights only: firsts, personal bests, debuts and marathon sessions.
    // Ordinary weeks/months stay in buildDigests for tests/callers that want
    // the full record, but the diary surface shouldn't narrate every period.
    return buildDigests(history, library).filter(
      (entry) => entry.isFirstEver || entry.isPersonalBest || entry.hasDebut || entry.hasLongRun || entry.hasDrama
    );
  },
  buildDigests,
};

export default DiaryDigestService;

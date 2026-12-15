import SessionRepository, { getSessionTimestampMs, getSessionMinutes, getSessionStartMs } from './SessionRepository';
import StorageService from './StorageService';
import FarewellService from './FarewellService';
import { resolveGameArtwork } from './GameArtworkService';
import { formatPlaytime } from '../utils/formatPlaytime';

const MIN_SESSIONS_FOR_RECEIPTS = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

// Per-receipt thresholds — below these the "receipt" is a participation
// trophy, not a flex, so the card is skipped entirely.
const THRESHOLDS = {
  'longest-session': 60, // minutes
  'top-game': 600, // total minutes all-time
  'monthly-launches': 5, // sessions in the last 30 days
  'biggest-week': 600, // minutes inside the peak 7-day window
  'longest-streak': 5, // consecutive days
};

const RECEIPT_LABELS = {
  'longest-session': 'Longest session',
  'top-game': 'Most played',
  'monthly-launches': 'Launches this month',
  'biggest-week': 'Biggest week',
  'longest-streak': 'Longest streak',
  'first-game': 'First game ever',
};

const nameOf = (entry) => String(entry?.gameName || entry?.game || '').trim();
const keyOf = (name) => name.toLowerCase();

const formatDate = (ms) => {
  if (!ms) return null;
  try {
    return new Date(ms).toLocaleDateString(undefined, {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    });
  } catch {
    return null;
  }
};

const push = (receipts, receipt) => {
  if (receipt) receipts.push(receipt);
};

/**
 * Derive "receipt" cards from session history. Pure — callers pass the
 * history and the game catalogue used for cover-art lookup.
 *
 * Each receipt: { id, kind, stat, label, gameName, dateLabel, art }.
 */
export const buildReceipts = (history, games = []) => {
  const entries = (Array.isArray(history) ? history : [])
    .map((entry) => ({
      entry,
      name: nameOf(entry),
      minutes: getSessionMinutes(entry),
      ts: getSessionTimestampMs(entry),
      startMs: getSessionStartMs(entry) || getSessionTimestampMs(entry),
    }))
    .filter((row) => row.name && Number.isFinite(row.ts) && row.ts > 0);

  if (entries.length < MIN_SESSIONS_FOR_RECEIPTS) return [];

  // Cover-art lookup: normalized name -> game object (first wins).
  const artByName = new Map();
  (Array.isArray(games) ? games : []).forEach((game) => {
    const name = String(game?.name || '').trim();
    if (name && !artByName.has(keyOf(name))) artByName.set(keyOf(name), game);
  });
  const artFor = (name) => {
    const game = artByName.get(keyOf(name));
    return game ? resolveGameArtwork(game, { preferPortrait: true }) : '';
  };

  const receipts = [];
  const dated = (kind, stat, name, ts) => ({
    id: kind,
    kind,
    stat,
    label: RECEIPT_LABELS[kind],
    gameName: name,
    dateLabel: formatDate(ts),
    art: artFor(name),
  });

  // Longest single session ever.
  const longest = entries.reduce((best, row) => (row.minutes > (best?.minutes || 0) ? row : best), null);
  if (longest && longest.minutes >= THRESHOLDS['longest-session']) {
    push(receipts, dated('longest-session', formatPlaytime(longest.minutes), longest.name, longest.ts));
  }

  // Most total minutes all-time per game.
  const totalsByName = new Map();
  entries.forEach((row) => {
    const key = keyOf(row.name);
    const agg = totalsByName.get(key) || { name: row.name, minutes: 0, lastTs: 0 };
    agg.minutes += row.minutes;
    if (row.ts > agg.lastTs) {
      agg.lastTs = row.ts;
      agg.name = row.name;
    }
    totalsByName.set(key, agg);
  });
  const topGame = [...totalsByName.values()].reduce(
    (best, agg) => (agg.minutes > (best?.minutes || 0) ? agg : best),
    null
  );
  if (topGame && topGame.minutes >= THRESHOLDS['top-game']) {
    push(receipts, dated('top-game', formatPlaytime(topGame.minutes), topGame.name, topGame.lastTs));
  }

  // Most launches in the last 30 days.
  const monthAgo = Date.now() - 30 * DAY_MS;
  const launchesByName = new Map();
  entries.forEach((row) => {
    if (row.ts < monthAgo) return;
    const key = keyOf(row.name);
    launchesByName.set(key, (launchesByName.get(key) || 0) + 1);
  });
  const monthlyTop = [...launchesByName.entries()].reduce(
    (best, [key, count]) => (count > (best?.count || 0) ? { key, count } : best),
    null
  );
  if (monthlyTop && monthlyTop.count >= THRESHOLDS['monthly-launches']) {
    const name = totalsByName.get(monthlyTop.key)?.name || monthlyTop.key;
    push(receipts, dated('monthly-launches', `${monthlyTop.count}×`, name, null));
  }

  // Peak 7-day window by session-start time (two-pointer over sorted rows).
  const byStart = [...entries].sort((a, b) => a.startMs - b.startMs);
  let bestWeek = null;
  let windowSum = 0;
  let right = 0;
  for (let left = 0; left < byStart.length; left += 1) {
    const windowStart = byStart[left].startMs;
    const windowEnd = windowStart + 7 * DAY_MS;
    while (right < byStart.length && byStart[right].startMs < windowEnd) {
      windowSum += byStart[right].minutes;
      right += 1;
    }
    if (!bestWeek || windowSum > bestWeek.minutes) {
      bestWeek = { minutes: windowSum, endTs: byStart[Math.min(right, byStart.length - 1)]?.ts || windowEnd };
    }
    windowSum -= byStart[left].minutes;
  }
  if (bestWeek && bestWeek.minutes >= THRESHOLDS['biggest-week']) {
    // Name the game that contributed most inside that window.
    const windowEnd = bestWeek.endTs;
    const weekStart = windowEnd - 7 * DAY_MS;
    const weekTotals = new Map();
    entries.forEach((row) => {
      if (row.ts < weekStart || row.ts > windowEnd) return;
      const key = keyOf(row.name);
      weekTotals.set(key, (weekTotals.get(key) || 0) + row.minutes);
    });
    const weekTop = [...weekTotals.entries()].reduce(
      (best, [key, minutes]) => (minutes > (best?.minutes || 0) ? { key, minutes } : best),
      null
    );
    const weekName = weekTop ? totalsByName.get(weekTop.key)?.name || weekTop.key : '';
    push(receipts, dated('biggest-week', formatPlaytime(bestWeek.minutes), weekName, bestWeek.endTs));
  }

  // Longest consecutive-day streak (by local calendar day of session start).
  // Keys are zero-padded ISO dates so string sort stays chronological.
  const dayKeys = [
    ...new Set(
      entries.map((row) => {
        const d = new Date(row.startMs);
        const mm = String(d.getMonth() + 1).padStart(2, '0');
        const dd = String(d.getDate()).padStart(2, '0');
        return `${d.getFullYear()}-${mm}-${dd}`;
      })
    ),
  ].sort();
  let bestStreak = 0;
  let run = 0;
  let prevDay = null;
  dayKeys.forEach((key) => {
    const [y, m, d] = key.split('-').map(Number);
    const dayMs = new Date(y, m - 1, d).getTime();
    run = prevDay != null && dayMs - prevDay === DAY_MS ? run + 1 : 1;
    bestStreak = Math.max(bestStreak, run);
    prevDay = dayMs;
  });
  if (bestStreak >= THRESHOLDS['longest-streak']) {
    push(receipts, {
      id: 'longest-streak',
      kind: 'longest-streak',
      stat: `${bestStreak} days`,
      label: RECEIPT_LABELS['longest-streak'],
      gameName: '',
      dateLabel: null,
      art: '',
    });
  }

  // First game ever played — the origin receipt.
  const first = entries.reduce((best, row) => (row.startMs < (best?.startMs || Infinity) ? row : best), null);
  if (first) {
    push(receipts, dated('first-game', 'Day one', first.name, first.ts));
  }

  return receipts;
};

const GamingReceiptsService = {
  getReceipts() {
    const history = SessionRepository.getSessionHistory();
    const library = StorageService.get('library', []) || [];
    const farewells = (FarewellService.list() || []).map((record) => record?.game).filter(Boolean);
    return buildReceipts(history, [...library, ...farewells]);
  },
  buildReceipts,
};

export default GamingReceiptsService;

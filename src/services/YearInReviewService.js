import { StatsAggregationService } from './StatsAggregationService';
import { UserBehaviorProfile } from './UserBehaviorProfile';
import { getDateKey } from './DateKeyService';
import GamingPersonaService from './GamingPersonaService';
import PeriodChampionService, { findLibraryGame } from './PeriodChampionService';
import { getGameArtworkPlaceholder, resolveGameArtwork, resolveGameArtworkBundle } from './GameArtworkService';
import SessionRepository from './SessionRepository';
import SteamAchievementsService from './SteamAchievementsService';
import SteamPublicService from './SteamPublicService';
import { GameCurationService } from './GameCurationService';
import AchievementCompletionService from './AchievementCompletionService';
import { displayGameTitle } from '../utils/gameTitle';

const MONTH_LABELS = Object.freeze([
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
]);
const FULL_MONTH_LABELS = Object.freeze([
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
]);
const SESSION_BUCKET_LABELS = Object.freeze({
  '0-30': 'Sprint Sessions',
  '30-60': 'Focused Runs',
  '60-120': 'Extended Flights',
  '120+': 'Marathon Missions',
});
const incrementCounter = (counter, key, amount = 1) => {
  const normalizedKey = typeof key === 'string' ? key.trim() : '';
  if (!normalizedKey) {
    return;
  }
  counter[normalizedKey] = (counter[normalizedKey] || 0) + amount;
};

const sortCounts = (counts = {}) => {
  const safeCounts = counts && typeof counts === 'object' ? counts : {};
  return Object.entries(safeCounts).sort((left, right) => right[1] - left[1] || left[0].localeCompare(right[0]));
};

const buildRankedList = (counts = {}, limit = 5) => {
  const safeCounts = counts && typeof counts === 'object' ? counts : {};
  const safeLimit = Number.isFinite(limit) && limit > 0 ? limit : 5;
  return sortCounts(safeCounts)
    .slice(0, safeLimit)
    .map(([label, count]) => ({ label, count }));
};

const getPersonaVoice = () => {
  // Year in Review is a retrospective — it deliberately uses the all-time
  // persona rather than the app-wide default current-rotation persona.
  const persona = GamingPersonaService.getPersona(null, null, { mode: 'all-time' });
  const primary = persona?.primaryPersona;
  return {
    id: primary?.id || null,
    label: primary?.label || null,
    themeId: primary?.theme?.id || null,
    roast: persona?.summaryRoast || primary?.roast || null,
    voice: primary?.voice || null,
  };
};

const buildMonthlyBreakdown = (sessions = []) => {
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const playtimeMinutes = Object.fromEntries(MONTH_LABELS.map((label) => [label, 0]));
  const sessionCounts = Object.fromEntries(MONTH_LABELS.map((label) => [label, 0]));

  safeSessions.forEach((session) => {
    if (!session || !session.timestamp || typeof session.playtimeMinutes !== 'number') {
      return;
    }
    const label = MONTH_LABELS[session.timestamp.getMonth()];
    if (label) {
      incrementCounter(playtimeMinutes, label, session.playtimeMinutes);
      incrementCounter(sessionCounts, label, 1);
    }
  });

  return {
    playtimeMinutes,
    playtimeHours: Object.fromEntries(
      Object.entries(playtimeMinutes).map(([label, value]) => [label, Number((value / 60).toFixed(1))])
    ),
    sessionCounts,
  };
};

// --- Eras of the year -------------------------------------------------------
// Buckets the year's real sessions by calendar month, finds each month's
// dominant genre/mood/top game, and merges consecutive months that share the
// same signature into "era" stretches. Imported Steam/GOG totals are undated
// and never appear here — only tracked sessions produce eras.

const weightedDominant = (counts = {}) => sortCounts(counts)[0]?.[0] || null;

const buildMonthSignature = (monthSessions = []) => {
  const genreMinutes = {};
  const moodMinutes = {};
  const gameMinutes = {};
  const gameNames = {};

  monthSessions.forEach((session) => {
    const minutes = Number(session?.playtimeMinutes) || 0;
    const weight = minutes > 0 ? minutes : 1; // zero-minute entries still count as a session signal
    incrementCounter(genreMinutes, session?.primaryGenre, weight);
    incrementCounter(moodMinutes, session?.mood, weight);
    const gameKey = String(session?.gameId || session?.gameName || '').trim();
    if (gameKey) {
      incrementCounter(gameMinutes, gameKey, weight);
      gameNames[gameKey] = session.gameName || gameKey;
    }
  });

  const topGameKey = weightedDominant(gameMinutes);
  return {
    dominantGenre: weightedDominant(genreMinutes),
    dominantMood: weightedDominant(moodMinutes),
    topGame: topGameKey ? gameNames[topGameKey] || topGameKey : null,
    topGameKey,
  };
};

const monthRangeLabel = (startMonth, endMonth) =>
  startMonth === endMonth ? MONTH_LABELS[startMonth] : `${MONTH_LABELS[startMonth]}–${MONTH_LABELS[endMonth]}`;

// Game titles often already start with "The" — strip it before wrapping so
// stretch names don't read "The The X Era".
const gameEraName = (gameName) =>
  `The ${String(gameName || '')
    .replace(/^the\s+/i, '')
    .trim()} Era`;

const nameEraStretch = (signature, topGameShare) => {
  if (signature?.topGame && topGameShare >= 0.6) {
    return { name: gameEraName(signature.topGame), gameDominated: true };
  }
  if (signature?.dominantGenre && signature.dominantGenre !== 'Unknown') {
    return { name: `The ${signature.dominantGenre} Era`, gameDominated: false };
  }
  if (signature?.topGame) {
    return { name: gameEraName(signature.topGame), gameDominated: true };
  }
  return { name: 'The Mixed Era', gameDominated: false };
};

const accumulateGameMinutes = (bucket, target) => {
  bucket.forEach((session) => {
    const key = String(session?.gameId || session?.gameName || '').trim();
    if (key) target[key] = (target[key] || 0) + (Number(session?.playtimeMinutes) || 0);
  });
};

const buildEraStretches = (sessions = []) => {
  const monthBuckets = new Map();
  (Array.isArray(sessions) ? sessions : []).forEach((session) => {
    if (!(session?.timestamp instanceof Date) || Number.isNaN(session.timestamp.getTime())) return;
    const month = session.timestamp.getMonth();
    if (!monthBuckets.has(month)) monthBuckets.set(month, []);
    monthBuckets.get(month).push(session);
  });

  const stretches = [];
  let current = null;

  for (let month = 0; month < MONTH_LABELS.length; month += 1) {
    const bucket = monthBuckets.get(month);
    if (!bucket || bucket.length === 0) {
      current = null; // a quiet month breaks the stretch
      continue;
    }

    const signature = buildMonthSignature(bucket);
    const signatureKey = `${signature.dominantGenre || 'none'}|${signature.dominantMood || 'none'}|${signature.topGameKey || 'none'}`;
    const monthMinutes = bucket.reduce((sum, s) => sum + (Number(s.playtimeMinutes) || 0), 0);

    if (current && current.signatureKey === signatureKey) {
      current.endMonth = month;
      current.playtimeMinutes += monthMinutes;
      current.sessionCount += bucket.length;
      accumulateGameMinutes(bucket, current.gameMinutes);
      continue;
    }

    const gameMinutes = {};
    accumulateGameMinutes(bucket, gameMinutes);
    current = {
      signatureKey,
      startMonth: month,
      endMonth: month,
      dominantGenre: signature.dominantGenre,
      dominantMood: signature.dominantMood,
      topGame: signature.topGame,
      topGameKey: signature.topGameKey,
      playtimeMinutes: monthMinutes,
      sessionCount: bucket.length,
      gameMinutes,
    };
    stretches.push(current);
  }

  return stretches.map((stretch) => {
    const topGameMinutes = stretch.topGame ? stretch.gameMinutes[stretch.topGameKey ?? stretch.topGame] || 0 : 0;
    const named = nameEraStretch(stretch, stretch.playtimeMinutes > 0 ? topGameMinutes / stretch.playtimeMinutes : 0);
    return {
      name: named.name,
      gameDominated: named.gameDominated,
      startMonth: stretch.startMonth,
      endMonth: stretch.endMonth,
      monthLabel: monthRangeLabel(stretch.startMonth, stretch.endMonth),
      monthCount: stretch.endMonth - stretch.startMonth + 1,
      dominantGenre: stretch.dominantGenre,
      dominantMood: stretch.dominantMood,
      topGame: stretch.topGame,
      playtimeMinutes: stretch.playtimeMinutes,
      playtimeHours: Number((stretch.playtimeMinutes / 60).toFixed(1)),
      sessionCount: stretch.sessionCount,
    };
  });
};

// One-line session journal notes left through the post-session feedback modal.
// Read from the raw settled history (normalized sessions drop the `note`
// field); entries keep their real end-time and are never fabricated.
const buildJournalNotes = (year) => {
  try {
    return SessionRepository.getSessionHistory()
      .map((entry) => {
        const raw = entry?.endTime || entry?.timestamp || entry?.startTime || entry?.date || null;
        const timestamp = raw ? new Date(raw) : null;
        if (!timestamp || Number.isNaN(timestamp.getTime()) || timestamp.getFullYear() !== year) return null;
        const note = typeof entry?.note === 'string' ? entry.note.trim() : '';
        if (!note) return null;
        return {
          gameName: entry?.gameName || 'Unknown Game',
          note,
          timestamp,
          dateLabel: formatReviewDate(timestamp),
          playtimeMinutes: Math.max(0, Math.round(Number(entry?.playtimeMinutes ?? entry?.duration ?? 0) || 0)),
        };
      })
      .filter(Boolean)
      .sort((a, b) => a.timestamp - b.timestamp);
  } catch (error) {
    console.warn('YearInReviewService.buildJournalNotes failed', error);
    return [];
  }
};

const buildChampionJourney = (sessions = [], library = [], year = new Date().getFullYear()) => {
  const safeYear = Number(year) || new Date().getFullYear();
  const monthlyChampions = MONTH_LABELS.map((monthLabel, monthIndex) => {
    const periodKey = `${safeYear}-${String(monthIndex + 1).padStart(2, '0')}`;
    const champion = PeriodChampionService.getChampionForPeriod('month', periodKey, {
      library,
      sessions,
      includePersona: false,
    });
    return champion ? { ...champion, monthLabel } : null;
  }).filter(Boolean);
  return {
    yearChampion: PeriodChampionService.getChampionForPeriod('year', String(safeYear), {
      library,
      sessions,
      includePersona: false,
    }),
    monthlyChampions,
  };
};

const buildTopGames = (sessions = [], limit = 5) => {
  const gameMap = new Map();

  sessions.forEach((session) => {
    const key = String(session.gameId || session.gameName);
    if (!gameMap.has(key)) {
      gameMap.set(key, {
        id: key,
        name: session.gameName,
        platform: session.platform,
        coverUrl: session.coverUrl || '',
        totalPlaytime: 0,
        sessions: 0,
        lastPlayed: session.timestamp,
        longestSessionMinutes: 0,
        avgSessionMinutes: 0,
        monthlyMinutes: Array(12).fill(0),
      });
    }

    const entry = gameMap.get(key);
    entry.totalPlaytime += session.playtimeMinutes;
    if (session.timestamp instanceof Date && !Number.isNaN(session.timestamp.getTime())) {
      entry.monthlyMinutes[session.timestamp.getMonth()] += session.playtimeMinutes;
    }
    entry.sessions += 1;
    entry.longestSessionMinutes = Math.max(entry.longestSessionMinutes, session.playtimeMinutes);
    if (!entry.coverUrl && session.coverUrl) {
      entry.coverUrl = session.coverUrl;
    }
    if (!entry.lastPlayed || session.timestamp > entry.lastPlayed) {
      entry.lastPlayed = session.timestamp;
    }
  });

  return Array.from(gameMap.values())
    .map((entry) => ({
      ...entry,
      avgSessionMinutes: entry.sessions > 0 ? Math.round(entry.totalPlaytime / entry.sessions) : 0,
    }))
    .sort((left, right) => right.totalPlaytime - left.totalPlaytime || right.sessions - left.sessions)
    .slice(0, limit);
};

const formatReviewDate = (value) => {
  if (!value) {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return null;
  }

  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
};

const buildDeepStats = (sessions = [], topGames = []) => {
  const safeSessions = Array.isArray(sessions) ? sessions : [];
  const longestSession = safeSessions.reduce((best, session) => {
    if (!best || session.playtimeMinutes > best.playtimeMinutes) {
      return session;
    }
    return best;
  }, null);
  const dayMap = new Map();
  const weekendSessions = safeSessions.filter((session) => [0, 6].includes(session.timestamp.getDay()));
  const lateNightSessions = safeSessions.filter((session) => {
    const hour = session.timestamp.getHours();
    return hour >= 22 || hour < 5;
  });

  safeSessions.forEach((session) => {
    const dateKey = getDateKey(session.timestamp);
    const current = dayMap.get(dateKey) || {
      dateKey,
      dateLabel: formatReviewDate(session.timestamp),
      playtimeMinutes: 0,
      sessions: 0,
    };
    current.playtimeMinutes += session.playtimeMinutes;
    current.sessions += 1;
    dayMap.set(dateKey, current);
  });

  const busiestDay =
    Array.from(dayMap.values()).sort(
      (left, right) => right.playtimeMinutes - left.playtimeMinutes || right.sessions - left.sessions
    )[0] || null;
  const topBySessions =
    [...topGames].sort(
      (left, right) => right.sessions - left.sessions || right.totalPlaytime - left.totalPlaytime
    )[0] || null;

  return {
    longestSession: longestSession
      ? {
          gameName: longestSession.gameName,
          platform: longestSession.platform,
          playtimeMinutes: longestSession.playtimeMinutes,
          dateLabel: formatReviewDate(longestSession.timestamp),
          timestamp: longestSession.timestamp,
        }
      : null,
    busiestDay,
    topBySessions,
    weekendSessions: weekendSessions.length,
    weekendPlaytimeMinutes: weekendSessions.reduce((sum, session) => sum + session.playtimeMinutes, 0),
    lateNightSessions: lateNightSessions.length,
    lateNightPlaytimeMinutes: lateNightSessions.reduce((sum, session) => sum + session.playtimeMinutes, 0),
    gamesWithMultipleSessions: topGames.filter((game) => game.sessions > 1).length,
  };
};

const getSessionStyleDescriptor = (bucket) => {
  switch (bucket) {
    case '0-30':
      return 'quick-hit';
    case '30-60':
      return 'steady';
    case '60-120':
      return 'deep-session';
    case '120+':
      return 'marathon';
    default:
      return 'flexible';
  }
};

const buildBlendedPersonaIdentity = ({ dominantMood, dominantGenre, preferredSessionBucket, peakPlayWindow }) => {
  // Don't inject the current archetype into historical snapshots — evolution
  // should show how mood/genre/session patterns changed over time, not repeat
  // the same archetype label on both sides.

  if (!dominantMood && !dominantGenre && !preferredSessionBucket) {
    return {
      label: 'Adaptive Pilot',
      description: 'Your local profile is still taking shape across moods, genres, and session rhythm.',
    };
  }

  const styleDescriptor = getSessionStyleDescriptor(preferredSessionBucket);
  // Keep the label clean: never combine mood + genre with a separator, and never use 'leaning'.
  const label = dominantGenre
    ? `${dominantGenre} ${styleDescriptor} player`
    : dominantMood
      ? `${dominantMood} Pilot`
      : `${styleDescriptor} player`;

  const descriptionParts = [];
  if (dominantMood) {
    descriptionParts.push(`${dominantMood} showed up as your strongest mood signal`);
  }
  if (dominantGenre) {
    descriptionParts.push(`${dominantGenre.toLowerCase()} games shaped the genre side of your profile`);
  }
  if (preferredSessionBucket) {
    descriptionParts.push(
      `${SESSION_BUCKET_LABELS[preferredSessionBucket] || 'Flexible Sessions'} gave your year a ${styleDescriptor} rhythm`
    );
  }
  if (peakPlayWindow) {
    descriptionParts.push(`${peakPlayWindow.toLowerCase()} was your most active play window`);
  }

  return {
    label,
    description: `${descriptionParts.map((part) => part.charAt(0).toUpperCase() + part.slice(1)).join('. ')}.`,
  };
};

const buildPersonaFromSessions = (sessions = []) => {
  if (!sessions.length) {
    return {
      identityLabel: 'Uncharted Pilot',
      identityDescription: 'Complete a few sessions to generate a local play identity for this year.',
      dominantMood: null,
      dominantGenre: null,
      preferredSessionBucket: null,
      preferredSessionLabel: 'Flexible Sessions',
      peakPlayWindow: null,
      avgSessionMinutes: 0,
      moodMix: [],
      genreMix: [],
    };
  }

  const moodCounts = {};
  const genreCounts = {};
  const hourCounts = {};
  const topMoodEntries = [];
  const totalMinutes = sessions.reduce((sum, session) => {
    incrementCounter(moodCounts, session.mood);
    incrementCounter(genreCounts, session.primaryGenre);
    incrementCounter(hourCounts, String(session.timestamp.getHours()));
    return sum + session.playtimeMinutes;
  }, 0);

  sortCounts(moodCounts)
    .slice(0, 3)
    .forEach(([mood, count]) => {
      topMoodEntries.push({
        mood,
        count,
        completionRate: 0,
      });
    });

  const [dominantMood] = sortCounts(moodCounts)[0] || [null, 0];
  const [dominantGenre] = sortCounts(genreCounts)[0] || [null, 0];
  const [peakHour] = sortCounts(hourCounts)[0] || [null, 0];
  const avgSessionMinutes = Math.round(totalMinutes / sessions.length);
  const preferredSessionBucket = UserBehaviorProfile.getSessionLengthCategory(avgSessionMinutes);
  const peakPlayWindow = peakHour !== null ? UserBehaviorProfile.getTimeOfDay(Number(peakHour)) : null;
  const personaIdentity = buildBlendedPersonaIdentity({
    dominantMood,
    dominantGenre,
    preferredSessionBucket,
    peakPlayWindow,
  });

  return {
    identityLabel: personaIdentity?.label || (dominantMood ? `${dominantMood} Pilot` : 'Adaptive Pilot'),
    identityDescription:
      personaIdentity?.description || 'Built a unique local play profile through completed sessions.',
    dominantMood,
    dominantGenre,
    preferredSessionBucket,
    preferredSessionLabel: SESSION_BUCKET_LABELS[preferredSessionBucket] || 'Flexible Sessions',
    peakPlayWindow,
    avgSessionMinutes,
    moodMix: buildRankedList(moodCounts, 3),
    genreMix: buildRankedList(genreCounts, 3),
  };
};

const buildPersonaEvolution = (sessions = []) => {
  if (sessions.length < 3) {
    return null;
  }

  const segmentSize = Math.max(1, Math.ceil(sessions.length / 3));
  const opening = buildPersonaFromSessions(sessions.slice(0, segmentSize));
  const closing = buildPersonaFromSessions(sessions.slice(-segmentSize));

  let summary = 'Your play profile stayed steady across the year.';
  if (opening.dominantMood && closing.dominantMood && opening.dominantMood !== closing.dominantMood) {
    summary = `You shifted from ${opening.dominantMood.toLowerCase()} sessions into a more ${closing.dominantMood.toLowerCase()} finish.`;
  } else if (opening.dominantGenre && closing.dominantGenre && opening.dominantGenre !== closing.dominantGenre) {
    summary = `Your genre focus moved from ${opening.dominantGenre} into ${closing.dominantGenre} as the year went on.`;
  } else if (
    opening.preferredSessionBucket &&
    closing.preferredSessionBucket &&
    opening.preferredSessionBucket !== closing.preferredSessionBucket
  ) {
    summary = `Your session rhythm evolved from ${opening.preferredSessionLabel.toLowerCase()} to ${closing.preferredSessionLabel.toLowerCase()}.`;
  }

  return {
    opening,
    closing,
    summary,
  };
};

const SEASON_MONTHS = Object.freeze({
  Winter: [11, 0, 1], // Dec, Jan, Feb
  Spring: [2, 3, 4], // Mar, Apr, May
  Summer: [5, 6, 7], // Jun, Jul, Aug
  Autumn: [8, 9, 10], // Sep, Oct, Nov
});

const SEASON_ORDER = Object.freeze(['Winter', 'Spring', 'Summer', 'Autumn']);

const getSeasonForMonth = (monthIndex) => {
  for (const [season, months] of Object.entries(SEASON_MONTHS)) {
    if (months.includes(monthIndex)) return season;
  }
  return null;
};

// --- Data-driven story ------------------------------------------------------
// The story tab is generated from facts, not templates: each builder below
// returns one short paragraph (or null when the underlying fact doesn't
// exist), so a sparse year simply produces fewer sentences — never filler.

const formatStoryDate = (value) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  // Deterministic day-first ("14 Jul") — toLocaleDateString ordering varies
  // by runtime locale and would make the copy (and tests) unstable.
  return `${date.getDate()} ${MONTH_LABELS[date.getMonth()]}`;
};

const formatStoryDuration = (minutes = 0) => {
  const total = Math.max(0, Math.round(Number(minutes) || 0));
  const hours = Math.floor(total / 60);
  const remainder = total % 60;
  if (hours > 0 && remainder > 0) return `${hours}h ${remainder}m`;
  if (hours > 0) return `${hours}h`;
  return `${remainder}m`;
};

const joinList = (items = []) => {
  const list = items.filter(Boolean);
  if (list.length <= 1) return list.join('');
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`;
};

const buildStoryOpener = (sessions = []) => {
  const first = [...sessions].sort((a, b) => a.timestamp - b.timestamp)[0];
  if (!first?.timestamp) return null;
  let text = `Your year started on ${formatStoryDate(first.timestamp)} with ${first.gameName ? displayGameTitle(first.gameName) : 'an untracked game'}.`;
  const firstMonth = first.timestamp.getMonth();
  if (firstMonth > 1) {
    text +=
      firstMonth >= 5
        ? ` GamePilot only started tracking in ${FULL_MONTH_LABELS[firstMonth]}, so this is the story of your second half.`
        : ` GamePilot only started tracking in ${FULL_MONTH_LABELS[firstMonth]}, so this is the story of your year from ${MONTH_LABELS[firstMonth]} onward.`;
  }
  return text;
};

const buildStoryDominantGame = (sessions = [], topGames = []) => {
  const totalMinutes = sessions.reduce((sum, s) => sum + (Number(s.playtimeMinutes) || 0), 0);
  const top = topGames[0] || null;
  if (!top || totalMinutes <= 0) return null;
  const share = top.totalPlaytime / totalMinutes;
  const percent = Math.round(share * 100);
  if (share >= 0.5) {
    return `${displayGameTitle(top.name)} took ${percent}% of your year — ${Math.round(top.totalPlaytime / 60)}h over ${top.sessions} launches.`;
  }
  if (share >= 0.3) {
    const others = topGames
      .slice(1, 3)
      .map((game) => displayGameTitle(game.name))
      .filter(Boolean);
    return others.length > 0
      ? `${displayGameTitle(top.name)} was your main game at ${percent}% of playtime, but it shared the year with ${joinList(others)}.`
      : `${displayGameTitle(top.name)} was your main game at ${percent}% of playtime.`;
  }
  return null;
};

const buildStoryEraParagraphs = (stretches = []) => {
  const paragraphs = [];
  stretches.forEach((era, index) => {
    if (index === 0) {
      paragraphs.push({ id: 'era-0', text: `${era.monthLabel} was ${era.name}.`, gameName: era.topGame });
      return;
    }
    const previous = stretches[index - 1];
    const signatureChanged =
      era.dominantGenre !== previous.dominantGenre ||
      era.dominantMood !== previous.dominantMood ||
      era.topGame !== previous.topGame;
    if (!signatureChanged) {
      // Same signature split by a quiet month — a resume, not a pivot.
      paragraphs.push({
        id: `era-${index}`,
        text: `${era.name} picked back up in ${era.monthLabel} after a quiet gap.`,
        gameName: era.topGame,
      });
      return;
    }
    let transition = null;
    if (era.dominantGenre !== previous.dominantGenre && previous.dominantGenre && era.dominantGenre) {
      transition = `the ${previous.dominantGenre} run gave way to ${era.dominantGenre}`;
    } else if (era.dominantMood !== previous.dominantMood && previous.dominantMood && era.dominantMood) {
      transition = `the ${previous.dominantMood} mood gave way to ${era.dominantMood}`;
    } else if (era.topGame !== previous.topGame && previous.topGame && era.topGame) {
      transition = `${displayGameTitle(previous.topGame)} handed over to ${displayGameTitle(era.topGame)}`;
    }
    paragraphs.push({
      id: `era-${index}`,
      text: transition
        ? `Then ${era.monthLabel} brought ${era.name} — ${transition}.`
        : `Then in ${era.monthLabel}, ${era.name} began.`,
      gameName: era.topGame,
    });
  });
  return paragraphs;
};

const buildStoryPeak = (playtimeMinutes = {}) => {
  const active = MONTH_LABELS.map((label) => [label, Number(playtimeMinutes[label]) || 0]).filter(
    ([, minutes]) => minutes > 0
  );
  if (active.length === 0) return null;
  const peak = active.reduce((best, entry) => (entry[1] > best[1] ? entry : best), active[0]);
  const peakHours = Math.round(peak[1] / 60);
  if (active.length === 1) {
    return `${peak[0]} held all your tracked play — ${peakHours}h in a single month.`;
  }
  const average = active.reduce((sum, [, minutes]) => sum + minutes, 0) / active.length;
  const ratio = average > 0 ? peak[1] / average : 0;
  if (ratio >= 1.9) {
    return `${peak[0]} was the peak — ${peakHours}h, almost double your usual month.`;
  }
  if (ratio >= 1.4) {
    return `${peak[0]} was the peak — ${peakHours}h, well above your usual ${Math.round(average / 60)}h month.`;
  }
  return `${peak[0]} was your busiest month — ${peakHours}h.`;
};

const buildStoryRhythm = (sessions = [], deepStats = {}) => {
  const total = sessions.length;
  if (total === 0) return null;
  const parts = [];
  if ((deepStats.lateNightSessions || 0) / total >= 0.35) {
    parts.push(`${deepStats.lateNightSessions} of your ${total} sessions ran after 10pm — you're a late-night player.`);
  }
  if ((deepStats.weekendSessions || 0) / total >= 0.35) {
    parts.push(`${deepStats.weekendSessions} of your ${total} sessions landed on the weekend.`);
  }
  return parts.length > 0 ? parts.join(' ') : null;
};

const buildStoryLongestSitting = (deepStats = {}) => {
  const longest = deepStats.longestSession;
  if (!longest) return null;
  const date = longest.timestamp ? formatStoryDate(longest.timestamp) : longest.dateLabel;
  return `Your longest single sitting was ${formatStoryDuration(longest.playtimeMinutes)}${date ? ` on ${date}` : ''}${longest.gameName ? `, in ${displayGameTitle(longest.gameName)}` : ''}.`;
};

const buildStoryNewcomers = (sessions = [], allSessions = [], year) => {
  const gameKey = (session) => String(session?.gameId || session?.gameName || '').trim();
  const priorKeys = new Set(
    (Array.isArray(allSessions) ? allSessions : [])
      .filter((session) => session?.timestamp instanceof Date && session.timestamp.getFullYear() < year)
      .map(gameKey)
      .filter(Boolean)
  );
  const yearGames = new Map();
  sessions.forEach((session) => {
    const key = gameKey(session);
    if (!key) return;
    const entry = yearGames.get(key) || { name: session.gameName || key, sessions: 0 };
    entry.sessions += 1;
    yearGames.set(key, entry);
  });
  const newcomers = Array.from(yearGames.entries())
    .filter(([key]) => !priorKeys.has(key))
    .map(([, game]) => game)
    .sort((a, b) => b.sessions - a.sessions || a.name.localeCompare(b.name));
  const wonders = Array.from(yearGames.values()).filter((game) => game.sessions === 1);
  if (newcomers.length === 0 && wonders.length === 0) return null;

  const parts = [];
  const namedGames = [];
  if (newcomers.length > 0) {
    const stuck = newcomers.find((game) => game.sessions > 1) || null;
    const fizzled = newcomers.find((game) => game.sessions === 1) || null;
    if (stuck) namedGames.push(stuck.name);
    if (fizzled) namedGames.push(fizzled.name);
    let sentence = `You picked up ${newcomers.length} new game${newcomers.length === 1 ? '' : 's'} this year`;
    if (stuck && fizzled) {
      sentence += `; ${displayGameTitle(stuck.name)} stuck (${stuck.sessions} sessions), ${displayGameTitle(fizzled.name)} didn't (1).`;
    } else if (stuck) {
      sentence += `; ${displayGameTitle(stuck.name)} stuck (${stuck.sessions} sessions).`;
    } else if (newcomers.length === 1) {
      sentence += ', though it only got one session.';
    } else {
      sentence += ', but none made it past a single session.';
    }
    parts.push(sentence);
    const returningWonders = wonders.length - newcomers.filter((game) => game.sessions === 1).length;
    if (returningWonders > 0) {
      parts.push(
        `${returningWonders} game${returningWonders === 1 ? '' : 's'} you'd played before also got one session and never came back.`
      );
    }
  } else {
    parts.push(`${wonders.length} game${wonders.length === 1 ? '' : 's'} got one session and never came back.`);
  }
  return { text: parts.join(' '), gameNames: namedGames };
};

const buildStorySeasons = (sessions = []) => {
  const uniqueGames = new Set(sessions.map((s) => String(s.gameId || s.gameName))).size;
  // A single-game year would make every season line repeat the same name —
  // the era stretches already tell that story better.
  if (uniqueGames <= 1) return null;

  const seasonGroups = {};
  sessions.forEach((session) => {
    const season = getSeasonForMonth(session.timestamp.getMonth());
    if (!season) return;
    if (!seasonGroups[season]) seasonGroups[season] = [];
    seasonGroups[season].push(session);
  });

  const sentences = [];
  const quietSeasons = [];
  SEASON_ORDER.forEach((season) => {
    const seasonSessions = seasonGroups[season] || [];
    if (seasonSessions.length === 0) {
      quietSeasons.push(season.toLowerCase());
      return;
    }
    const minutes = seasonSessions.reduce((sum, s) => sum + (Number(s.playtimeMinutes) || 0), 0);
    const gameMinutes = {};
    const gameNames = {};
    seasonSessions.forEach((s) => {
      const key = String(s.gameId || s.gameName || '').trim();
      if (!key) return;
      gameMinutes[key] = (gameMinutes[key] || 0) + (Number(s.playtimeMinutes) || 0);
      gameNames[key] = s.gameName || key;
    });
    const [topKey, topMinutes] = sortCounts(gameMinutes)[0] || [null, 0];
    const share = minutes > 0 ? topMinutes / minutes : 0;
    const tail =
      share >= 0.75 && topKey
        ? `, nearly all ${displayGameTitle(gameNames[topKey])}`
        : share >= 0.4 && topKey
          ? `, mostly ${displayGameTitle(gameNames[topKey])}`
          : '';
    sentences.push(`${season}: ${Math.round(minutes / 60)}h${tail}.`);
  });

  if (sentences.length === 0) return null;
  if (quietSeasons.length > 0) {
    const quiet = joinList(quietSeasons);
    sentences.push(`${quiet.charAt(0).toUpperCase()}${quiet.slice(1)} had no tracked sessions.`);
  }
  return sentences.join(' ');
};

const buildStoryCloser = (persona = {}) => (persona?.identityLabel ? `Verdict: ${persona.identityLabel}.` : null);

const buildStory = ({ sessions, allSessions, year, topGames, deepStats, monthly, eras, persona, library }) => {
  if (!Array.isArray(sessions) || sessions.length === 0) {
    return { paragraphs: [] };
  }
  const paragraphs = [];

  // Resolve covers for paragraphs that name specific games. Lookup order:
  // library artwork → a Steam-appid stub built from the session record (covers
  // games never added to the scanned library) → the session's own coverUrl →
  // a name-tile placeholder, so every named game still gets a visual.
  const sessionGameIndex = new Map();
  sessions.forEach((session) => {
    const key = String(session?.gameName || '')
      .toLowerCase()
      .trim();
    if (!key) return;
    const entry = sessionGameIndex.get(key) || {};
    if (!entry.coverUrl && session.coverUrl) entry.coverUrl = session.coverUrl;
    if (!entry.appid) {
      const id = session.appid ?? session.appId ?? session.gameId;
      if (id != null && /^\d+$/.test(String(id))) entry.appid = String(id);
    }
    if (!entry.platform && session.platform) entry.platform = session.platform;
    sessionGameIndex.set(key, entry);
  });
  const coverFor = (gameName) => {
    if (!gameName) return null;
    const stub = sessionGameIndex.get(String(gameName).toLowerCase().trim());
    const libGame = findLibraryGame(library, gameName);
    const artGame = libGame || (stub?.appid ? { appid: stub.appid, name: gameName, platform: stub.platform } : null);
    const bundle = artGame
      ? resolveGameArtworkBundle(artGame, { surface: 'portrait', fallbackSurface: 'library_card' })
      : null;
    return {
      portrait: bundle?.artwork || stub?.coverUrl || null,
      portraitFallback: bundle?.fallbackSrc || null,
      placeholder:
        bundle?.placeholder ||
        getGameArtworkPlaceholder({ game: { name: gameName, platform: stub?.platform }, surface: 'portrait' }),
      name: gameName,
    };
  };
  const push = (id, text, gameNames = []) => {
    if (!text) return;
    const names = (Array.isArray(gameNames) ? gameNames : [gameNames]).filter(Boolean);
    const covers = names.map(coverFor).filter(Boolean).slice(0, 3);
    paragraphs.push(covers.length > 0 ? { id, text, covers } : { id, text });
  };

  const firstSession = [...sessions].sort((a, b) => a.timestamp - b.timestamp)[0];
  push('opener', buildStoryOpener(sessions), [firstSession?.gameName]);
  push('dominant', buildStoryDominantGame(sessions, topGames), [topGames[0]?.name]);
  buildStoryEraParagraphs(eras?.stretches || []).forEach((paragraph) =>
    push(paragraph.id, paragraph.text, [paragraph.gameName])
  );
  push('peak', buildStoryPeak(monthly?.playtimeMinutes));
  push('rhythm', buildStoryRhythm(sessions, deepStats));
  push('longest', buildStoryLongestSitting(deepStats), [deepStats?.longestSession?.gameName]);
  const newcomersResult = buildStoryNewcomers(sessions, allSessions, year);
  push('newcomers', newcomersResult?.text ?? newcomersResult, newcomersResult?.gameNames);
  push('seasons', buildStorySeasons(sessions));
  push('closer', buildStoryCloser(persona));

  return { paragraphs };
};

// --- Milestones --------------------------------------------------------------
// What the player accomplished this year, all from local data: finishes from
// the completion history, cached Steam achievement unlocks, comebacks after
// long gaps, first-time games, and day/month records. Nothing is fabricated —
// a section with no underlying data simply comes back empty.

const MILESTONE_FINISHED_RANK = { beaten: 1, completed: 2, '100%': 3 };
const MILESTONE_COMEBACK_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

const milestoneMs = (value) => {
  if (value == null) return 0;
  const ms = typeof value === 'number' ? value : new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const milestoneGameKey = (value) =>
  String(value || '')
    .toLowerCase()
    .trim();

// Sessions for a completion-history game name, tolerating id-vs-name keys.
const sessionsForGame = (sessions, name, appid) => {
  const wanted = milestoneGameKey(name);
  const wantedId = appid ? String(appid) : null;
  return (Array.isArray(sessions) ? sessions : []).filter((session) => {
    if (milestoneGameKey(session?.gameName) === wanted) return true;
    return wantedId !== null && String(session?.gameId ?? '') === wantedId;
  });
};

const milestoneCover = (library, name, gameSessions = []) => {
  const libGame = findLibraryGame(library, name);
  const artwork = libGame ? resolveGameArtwork(libGame, { surface: 'portrait' }) : '';
  if (artwork) return artwork;
  return gameSessions.map((session) => session?.coverUrl).find(Boolean) || '';
};

// The session a finish happened in. Steam games get evidence from the cached
// achievement data — the achievement named in the completion note when there
// is one ("Detected via Steam achievement \"X\""), otherwise the last unlock
// before the finish timestamp. Other games fall back to the last session for
// the game ending within 24h before the finish.
const resolveFinishingSession = ({ name, milestone, library, allSessions }) => {
  const libGame = findLibraryGame(library, name);
  const appid = libGame ? SteamPublicService.appIdOf?.(libGame) || String(libGame?.appid || '') : '';

  if (appid) {
    const list = SteamAchievementsService.getCachedForGame?.(appid)?.achievements || [];
    const achieved = list.filter((achievement) => achievement?.achieved);
    const noteMatch = /Detected via Steam achievement "([^"]+)"/.exec(String(milestone.note || ''));
    let hit = noteMatch ? achieved.find((achievement) => achievement?.name === noteMatch[1]) || null : null;
    if (!hit) {
      hit =
        achieved
          .map((achievement) => ({
            achievement,
            ms: AchievementCompletionService.unlockMs(achievement?.unlockTime),
          }))
          .filter((entry) => entry.ms > 0 && entry.ms <= milestone.at)
          .sort((left, right) => right.ms - left.ms)[0]?.achievement || null;
    }
    const unlockMs = AchievementCompletionService.unlockMs(hit?.unlockTime);
    return AchievementCompletionService.sessionEvidenceOf(
      AchievementCompletionService.sessionForUnlockMs(name, unlockMs, allSessions),
      unlockMs
    );
  }

  const last = sessionsForGame(allSessions, name)
    .map((session) => ({
      session,
      end: AchievementCompletionService.sessionWindowMs(session)?.end || milestoneMs(session?.timestamp),
    }))
    .filter((entry) => entry.end > 0 && entry.end <= milestone.at && milestone.at - entry.end <= DAY_MS)
    .sort((left, right) => right.end - left.end)[0];
  if (!last) return null;
  return { endTime: last.end, minutes: Math.round(Number(last.session?.playtimeMinutes) || 0) };
};

const buildFinishedMilestones = ({ completions, sessions, allSessions, library, year }) => {
  const finished = [];
  Object.entries(completions || {}).forEach(([name, record]) => {
    const history = Array.isArray(record?.history) ? record.history : [];
    // The highest status the game's history reached inside this year — the
    // earliest entry that reached it supplies the date.
    let best = null;
    history.forEach((entry) => {
      const rank = MILESTONE_FINISHED_RANK[entry?.status];
      const at = milestoneMs(entry?.timestamp);
      if (!rank || !at || new Date(at).getFullYear() !== year) return;
      if (!best || rank > best.rank) best = { rank, status: entry.status, at, note: entry.note };
    });
    if (!best) return;

    const libGame = findLibraryGame(library, name);
    const appid = libGame ? SteamPublicService.appIdOf?.(libGame) || String(libGame?.appid || '') : '';
    const yearSessions = sessionsForGame(sessions, name, appid);
    finished.push({
      name,
      status: best.status,
      at: best.at,
      coverUrl: milestoneCover(library, name, yearSessions),
      finishingSession: resolveFinishingSession({ name, milestone: best, library, allSessions }),
      playtimeMinutes: yearSessions.reduce((sum, session) => sum + (Number(session?.playtimeMinutes) || 0), 0),
    });
  });
  return finished.sort((left, right) => left.at - right.at || left.name.localeCompare(right.name));
};

// Achievement unlocks landed inside the year, read from the local Steam
// achievement cache only — never the network. Null when nothing is cached.
const buildAchievementMilestones = (library, year) => {
  const steamGames = (Array.isArray(library) ? library : [])
    .map((game) => ({
      name: String(game?.name || game?.title || '').trim(),
      appid: SteamPublicService.appIdOf?.(game) || String(game?.appid || ''),
    }))
    .filter((game) => game.name && game.appid);

  let sawCache = false;
  let checkedCount = 0;
  let unlockedThisYear = 0;
  const gamesWithUnlocks = new Set();
  const dayCounts = {};
  let rarest = null;

  steamGames.forEach((game) => {
    const cached = SteamAchievementsService.getCachedForGame?.(game.appid);
    if (!cached?.ok) return;
    sawCache = true;
    checkedCount += 1;
    (Array.isArray(cached.achievements) ? cached.achievements : []).forEach((achievement) => {
      if (!achievement?.achieved) return;
      const unlockedAt = AchievementCompletionService.unlockMs(achievement?.unlockTime);
      if (!unlockedAt || new Date(unlockedAt).getFullYear() !== year) return;
      unlockedThisYear += 1;
      gamesWithUnlocks.add(game.name);
      const dateKey = getDateKey(new Date(unlockedAt));
      if (dateKey) dayCounts[dateKey] = (dayCounts[dateKey] || 0) + 1;
      const percent = achievement?.percent == null ? null : Number(achievement.percent);
      if (percent !== null && Number.isFinite(percent) && (!rarest || percent < rarest.percent)) {
        rarest = {
          name: achievement.name || achievement.apiname || 'Achievement',
          gameName: game.name,
          percent,
          unlockedAt,
        };
      }
    });
  });

  if (!sawCache) return null;
  const busiest = Object.entries(dayCounts).sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0])
  )[0];
  return {
    unlockedThisYear,
    gamesWithUnlocks: gamesWithUnlocks.size,
    rarest,
    busiestDay: busiest ? { date: busiest[0], count: busiest[1] } : null,
    checkedCount,
    steamGameCount: steamGames.length,
  };
};

// A game is a comeback when a session this year follows a 60+ day gap since
// the previous session for that game. One entry per game — the largest gap.
const buildComebackMilestones = ({ sessions, allSessions, library }) => {
  const timelines = new Map();
  (Array.isArray(allSessions) ? allSessions : []).forEach((session) => {
    const key = milestoneGameKey(session?.gameName || session?.gameId);
    const ms = milestoneMs(session?.timestamp);
    if (!key || !ms) return;
    const list = timelines.get(key) || [];
    list.push(ms);
    timelines.set(key, list);
  });
  timelines.forEach((list) => list.sort((a, b) => a - b));

  const found = new Map();
  (Array.isArray(sessions) ? sessions : []).forEach((session) => {
    const key = milestoneGameKey(session?.gameName || session?.gameId);
    const ms = milestoneMs(session?.timestamp);
    const timeline = key ? timelines.get(key) : null;
    if (!ms || !timeline) return;
    let previous = null;
    for (let index = timeline.length - 1; index >= 0; index -= 1) {
      if (timeline[index] < ms) {
        previous = timeline[index];
        break;
      }
    }
    if (!previous) return;
    const gapDays = Math.floor((ms - previous) / DAY_MS);
    if (gapDays < MILESTONE_COMEBACK_DAYS) return;
    const existing = found.get(key);
    if (!existing || gapDays > existing.gapDays) {
      found.set(key, { name: session.gameName || key, gapDays, returnedAt: ms, gameKey: key });
    }
  });

  return Array.from(found.values())
    .sort((left, right) => right.gapDays - left.gapDays || left.returnedAt - right.returnedAt)
    .slice(0, 5)
    .map((entry) => ({
      name: entry.name,
      gapDays: entry.gapDays,
      returnedAt: entry.returnedAt,
      coverUrl: milestoneCover(library, entry.name, sessionsForGame(sessions, entry.name)),
    }));
};

// Games whose first-ever session landed this year — "new to you" titles.
const buildFirstsMilestones = ({ sessions, allSessions, library, year }) => {
  const firstEver = new Map();
  (Array.isArray(allSessions) ? allSessions : []).forEach((session) => {
    const key = milestoneGameKey(session?.gameName || session?.gameId);
    const ms = milestoneMs(session?.timestamp);
    if (!key || !ms) return;
    const current = firstEver.get(key);
    if (!current || ms < current) firstEver.set(key, ms);
  });

  const yearGames = new Map();
  (Array.isArray(sessions) ? sessions : []).forEach((session) => {
    const key = milestoneGameKey(session?.gameName || session?.gameId);
    if (!key) return;
    const entry = yearGames.get(key) || { name: session.gameName || key, minutes: 0, sessions: [] };
    entry.minutes += Number(session?.playtimeMinutes) || 0;
    entry.sessions.push(session);
    yearGames.set(key, entry);
  });

  const firsts = [];
  yearGames.forEach((entry, key) => {
    const firstPlayedAt = firstEver.get(key);
    if (!firstPlayedAt || new Date(firstPlayedAt).getFullYear() !== year) return;
    firsts.push({
      name: entry.name,
      firstPlayedAt,
      coverUrl: milestoneCover(library, entry.name, entry.sessions),
      playtimeMinutes: entry.minutes,
    });
  });
  firsts.sort((left, right) => right.playtimeMinutes - left.playtimeMinutes || left.name.localeCompare(right.name));
  return { firsts: firsts.slice(0, 6), firstsCount: firsts.length };
};

// Calendar records for the year: longest run of consecutive days with a
// session, the biggest month by minutes, the day with the most sessions.
// The streak also carries the games played inside its window (for the
// Wrapped cover strip) — a streak is a story, not just a count.
const buildMilestoneRecords = (sessions = [], library = []) => {
  const dayKeys = new Set();
  const dayCounts = new Map();
  const monthMinutes = new Map();
  (Array.isArray(sessions) ? sessions : []).forEach((session) => {
    const timestamp = session?.timestamp;
    if (!(timestamp instanceof Date) || Number.isNaN(timestamp.getTime())) return;
    const dateKey = getDateKey(timestamp);
    if (dateKey) {
      dayKeys.add(dateKey);
      dayCounts.set(dateKey, (dayCounts.get(dateKey) || 0) + 1);
    }
    monthMinutes.set(
      timestamp.getMonth(),
      (monthMinutes.get(timestamp.getMonth()) || 0) + (session.playtimeMinutes || 0)
    );
  });

  let longestStreakDays = null;
  let runStart = null;
  let runLength = 0;
  let previousDay = null;
  [...dayKeys].sort().forEach((dateKey) => {
    const dayIndex = Date.parse(`${dateKey}T00:00:00Z`) / DAY_MS;
    if (previousDay !== null && dayIndex === previousDay + 1) {
      runLength += 1;
    } else {
      runStart = dateKey;
      runLength = 1;
    }
    previousDay = dayIndex;
    if (!longestStreakDays || runLength > longestStreakDays.days) {
      longestStreakDays = { days: runLength, startDate: runStart, endDate: dateKey };
    }
  });

  if (longestStreakDays) {
    const inWindow = (session) => {
      const dateKey = getDateKey(session?.timestamp);
      return dateKey && dateKey >= longestStreakDays.startDate && dateKey <= longestStreakDays.endDate;
    };
    const streakMap = new Map();
    (Array.isArray(sessions) ? sessions : []).forEach((session) => {
      if (!inWindow(session)) return;
      const key = String(session?.gameId || session?.gameName || '').trim();
      if (!key) return;
      const entry = streakMap.get(key) || { name: session?.gameName || key, minutes: 0, sessions: [] };
      entry.minutes += session?.playtimeMinutes || 0;
      entry.sessions.push(session);
      streakMap.set(key, entry);
    });
    const games = [...streakMap.values()].sort(
      (left, right) => right.minutes - left.minutes || left.name.localeCompare(right.name)
    );
    longestStreakDays = {
      ...longestStreakDays,
      gameCount: games.length,
      games: games.slice(0, 8).map((entry) => ({
        name: entry.name,
        minutes: entry.minutes,
        coverUrl: milestoneCover(library, entry.name, entry.sessions),
      })),
    };
  }

  const biggest = [...monthMinutes.entries()].sort((left, right) => right[1] - left[1] || left[0] - right[0])[0];
  const busiest = [...dayCounts.entries()].sort(
    (left, right) => right[1] - left[1] || left[0].localeCompare(right[0])
  )[0];

  return {
    longestStreakDays,
    biggestMonth: biggest ? { label: FULL_MONTH_LABELS[biggest[0]], minutes: biggest[1] } : null,
    mostSessionsDay: busiest ? { date: busiest[0], count: busiest[1] } : null,
  };
};

const buildMilestones = ({ sessions = [], allSessions = [], library = [], year }) => {
  const safeYear = Number(year) || new Date().getFullYear();
  const safeAll = Array.isArray(allSessions) && allSessions.length > 0 ? allSessions : sessions;

  let completions = {};
  try {
    completions = GameCurationService.getAllCompletions?.() || GameCurationService.getCompletionHistory?.() || {};
  } catch {
    completions = {};
  }

  const finished = buildFinishedMilestones({ completions, sessions, allSessions: safeAll, library, year: safeYear });
  const achievements = buildAchievementMilestones(library, safeYear);
  const comebacks = buildComebackMilestones({ sessions, allSessions: safeAll, library });
  const { firsts, firstsCount } = buildFirstsMilestones({ sessions, allSessions: safeAll, library, year: safeYear });
  const records = buildMilestoneRecords(sessions, library);
  const hasAny =
    finished.length > 0 ||
    Boolean(achievements && achievements.unlockedThisYear > 0) ||
    comebacks.length > 0 ||
    firsts.length > 0 ||
    Object.values(records).some(Boolean);

  return { hasAny, finished, achievements, comebacks, firsts, firstsCount, records };
};

const buildHabitSummary = (selectedYear, sessions = []) => {
  const yearSessions = sessions.filter((s) => new Date(s.timestamp || 0).getFullYear() === selectedYear);
  const daysActive = new Set(yearSessions.map((s) => getDateKey(s.timestamp))).size;
  const avgSessionMinutes =
    yearSessions.length > 0
      ? Math.round(yearSessions.reduce((sum, s) => sum + (s.playtimeMinutes || 0), 0) / yearSessions.length)
      : 0;

  return {
    daysActive,
    avgSessionMinutes,
    sessionsCount: yearSessions.length,
  };
};

const buildDistributionSummary = (sessions = []) => {
  const platforms = {};
  const moods = {};
  const genres = {};

  sessions.forEach((session) => {
    incrementCounter(platforms, session.platform);
    incrementCounter(moods, session.mood);
    incrementCounter(genres, session.primaryGenre);
  });

  return {
    platforms,
    moods,
    genres,
    topPlatforms: buildRankedList(platforms, 4),
    topMoods: buildRankedList(moods, 4),
    topGenres: buildRankedList(genres, 4),
  };
};

// Fixed 8-card glance set — two clean rows of four on the Overview tab.
const buildSummaryCards = ({ year, summary, topGames, distributions, habits, deepStats }) => {
  const topGame = topGames[0] || null;
  const topPlatform = distributions.topPlatforms[0] || null;
  const topMood = distributions.topMoods[0] || null;
  const topGenre = distributions.topGenres[0] || null;
  const longestSession = deepStats?.longestSession || null;
  const busiestDay = deepStats?.busiestDay || null;

  return [
    {
      id: 'headline',
      title: `${year} at a Glance`,
      value: `${summary.playtimeHours}h`,
      detail: `${summary.sessions} sessions across ${summary.uniqueGames} games`,
    },
    {
      id: 'top-game',
      title: 'Most Played',
      value: topGame?.name || 'No sessions yet',
      detail: topGame
        ? `${Math.round(topGame.totalPlaytime / 60)}h · ${topGame.sessions} launch${topGame.sessions !== 1 ? 'es' : ''} this year`
        : 'Launch and finish sessions to populate this card',
    },
    {
      id: 'longest-session',
      title: 'Longest Session',
      value: longestSession?.gameName || 'No marathon yet',
      detail: longestSession
        ? `${formatStoryDuration(longestSession.playtimeMinutes)}${longestSession.dateLabel ? ` · ${longestSession.dateLabel}` : ''}`
        : 'Your biggest single sitting will appear here',
    },
    {
      id: 'habits',
      title: 'Days Active',
      value: `${habits.daysActive}`,
      detail:
        habits.daysActive > 0
          ? `${habits.sessionsCount} sessions · ~${habits.avgSessionMinutes} min avg`
          : 'Play sessions will appear here as you build your habit history',
    },
    {
      id: 'busiest-day',
      title: 'Busiest Day',
      value: busiestDay?.dateLabel || '—',
      detail: busiestDay
        ? `${formatStoryDuration(busiestDay.playtimeMinutes)} across ${busiestDay.sessions} session${busiestDay.sessions === 1 ? '' : 's'}`
        : 'Your most active day will appear here',
    },
    {
      id: 'mood',
      title: 'Mood of the Year',
      value: topMood?.label || '—',
      detail: topMood ? `${topMood.count} tracked sessions` : 'No mood trend yet',
    },
    {
      id: 'top-genre',
      title: 'Top Genre',
      value: topGenre?.label || '—',
      detail: topGenre ? `${topGenre.count} tracked sessions` : 'No genre trend yet',
    },
    {
      id: 'platform',
      title: 'Platform Home',
      value: topPlatform?.label || '—',
      detail: topPlatform ? `${topPlatform.count} sessions` : 'No platform trend yet',
    },
  ];
};

export class YearInReviewService {
  static getNormalizedSessionHistory(library = []) {
    return StatsAggregationService.getNormalizedSessionHistory(library);
  }

  /**
   * Steam app IDs for games with tracked sessions inside `year`, most-played
   * first — the games a year's unlocks could plausibly belong to. Used to warm
   * the local achievement cache before milestone maths runs.
   */
  static getYearSteamAppIds(library = [], year = new Date().getFullYear()) {
    try {
      const safeYear = Number(year) || new Date().getFullYear();
      const sessionCounts = new Map();
      this.getNormalizedSessionHistory(library).forEach((session) => {
        if (session?.timestamp?.getFullYear?.() !== safeYear) return;
        const name = String(session?.gameName || session?.gameId || '').trim();
        if (name) sessionCounts.set(name, (sessionCounts.get(name) || 0) + 1);
      });
      return [...sessionCounts.entries()]
        .sort((left, right) => right[1] - left[1])
        .map(([name]) => {
          const libGame = findLibraryGame(library, name);
          return libGame ? SteamPublicService.appIdOf?.(libGame) || String(libGame?.appid || '') : '';
        })
        .filter(Boolean);
    } catch (e) {
      console.warn('YearInReviewService.getYearSteamAppIds failed', e);
      return [];
    }
  }

  static buildMilestones({ sessions = [], allSessions = [], library = [], year } = {}) {
    try {
      return buildMilestones({ sessions, allSessions, library, year });
    } catch (e) {
      console.error('YearInReviewService: Failed to build milestones', e);
      return {
        finished: [],
        achievements: null,
        comebacks: [],
        firsts: [],
        firstsCount: 0,
        records: {},
        hasAny: false,
      };
    }
  }

  static getLifetimePersonaEvolution(library = []) {
    try {
      const sessions = StatsAggregationService.getNormalizedSessionHistory(library);
      return buildPersonaEvolution(sessions);
    } catch (error) {
      console.warn('YearInReviewService.getLifetimePersonaEvolution failed', error);
      return null;
    }
  }

  static getAvailableYears(library = []) {
    try {
      const years = Array.from(
        new Set(this.getNormalizedSessionHistory(library).map((session) => session.timestamp.getFullYear()))
      ).sort((left, right) => right - left);

      return years.length > 0 ? years : [new Date().getFullYear()];
    } catch (e) {
      console.error('YearInReviewService: Failed to get available years', e);
      return [new Date().getFullYear()];
    }
  }

  static getYearSnapshot(library = [], selectedYear = new Date().getFullYear()) {
    try {
      const safeYear = Number(selectedYear) || new Date().getFullYear();
      const allSessions = StatsAggregationService.getNormalizedSessionHistory(library);
      const sessions = allSessions.filter((session) => session.timestamp.getFullYear() === safeYear);
      const summary = {
        playtimeMinutes: sessions.reduce((sum, session) => sum + session.playtimeMinutes, 0),
        sessions: sessions.length,
        uniqueGames: new Set(sessions.map((session) => String(session.gameId || session.gameName))).size,
        activeDays: new Set(sessions.map((session) => getDateKey(session.timestamp))).size,
        avgSessionMinutes:
          sessions.length > 0
            ? Math.round(sessions.reduce((sum, session) => sum + session.playtimeMinutes, 0) / sessions.length)
            : 0,
        longestSessionMinutes: sessions.reduce((max, session) => Math.max(max, session.playtimeMinutes), 0),
        playtimeHours: Number((sessions.reduce((sum, session) => sum + session.playtimeMinutes, 0) / 60).toFixed(1)),
        totalPlaytimeMinutes: sessions.reduce((sum, session) => sum + session.playtimeMinutes, 0),
      };
      const distributions = buildDistributionSummary(sessions);
      const topGames = buildTopGames(sessions, 6);
      const basePersona = buildPersonaFromSessions(sessions);
      const gamingPersona = getPersonaVoice();
      const persona = {
        ...basePersona,
        identityId: gamingPersona.id || null,
        identityLabel: gamingPersona.label || basePersona.identityLabel,
        identityThemeId: gamingPersona.themeId || null,
        identityDescription: basePersona.identityDescription,
        roast: gamingPersona.roast || null,
      };
      const habits = buildHabitSummary(safeYear, sessions);
      const monthly = buildMonthlyBreakdown(sessions);
      const evolution = buildPersonaEvolution(sessions);
      const deepStats = buildDeepStats(sessions, topGames);
      const championJourney = buildChampionJourney(sessions, library, safeYear);
      const eras = {
        stretches: buildEraStretches(sessions),
      };
      const journalNotes = buildJournalNotes(safeYear);
      const story = buildStory({
        sessions,
        allSessions,
        year: safeYear,
        topGames,
        deepStats,
        monthly,
        eras,
        persona,
        library,
      });
      const milestones = this.buildMilestones({ sessions, allSessions, library, year: safeYear });

      return {
        year: safeYear,
        generatedAt: Date.now(),
        hasData: sessions.length > 0,
        summary,
        distributions,
        topGames,
        persona,
        habits,
        monthly,
        evolution,
        story,
        deepStats,
        championJourney,
        eras,
        journalNotes,
        milestones,
        summaryCards: buildSummaryCards({
          year: safeYear,
          summary,
          topGames,
          distributions,
          habits,
          deepStats,
        }),
      };
    } catch (e) {
      console.error('YearInReviewService: Failed to generate year snapshot', e);
      const fallbackYear = Number(selectedYear) || new Date().getFullYear();
      const fallbackSummary = {
        playtimeMinutes: 0,
        sessions: 0,
        uniqueGames: 0,
        activeDays: 0,
        avgSessionMinutes: 0,
        longestSessionMinutes: 0,
        playtimeHours: 0,
      };
      const fallbackDistributions = {
        platforms: {},
        moods: {},
        genres: {},
        topPlatforms: [],
        topMoods: [],
        topGenres: [],
      };
      const fallbackPersona = {
        identityLabel: 'Uncharted Pilot',
        identityDescription: 'Complete a few sessions to generate a local play identity for this year.',
        roast: null,
        dominantMood: null,
        dominantGenre: null,
        preferredSessionBucket: null,
        preferredSessionLabel: 'Flexible Sessions',
        peakPlayWindow: null,
        avgSessionMinutes: 0,
        moodMix: [],
        genreMix: [],
      };
      const fallbackHabits = {
        daysActive: 0,
        avgSessionMinutes: 0,
        sessionsCount: 0,
      };
      const fallbackMonthly = {
        playtimeMinutes: Object.fromEntries(MONTH_LABELS.map((label) => [label, 0])),
        playtimeHours: Object.fromEntries(MONTH_LABELS.map((label) => [label, 0])),
        sessionCounts: Object.fromEntries(MONTH_LABELS.map((label) => [label, 0])),
      };

      return {
        year: fallbackYear,
        generatedAt: Date.now(),
        hasData: false,
        summary: fallbackSummary,
        distributions: fallbackDistributions,
        topGames: [],
        persona: fallbackPersona,
        habits: fallbackHabits,
        monthly: fallbackMonthly,
        evolution: null,
        story: { paragraphs: [] },
        deepStats: buildDeepStats([], []),
        championJourney: { yearChampion: null, monthlyChampions: [] },
        eras: { stretches: [] },
        journalNotes: [],
        milestones: {
          finished: [],
          achievements: null,
          comebacks: [],
          firsts: [],
          firstsCount: 0,
          records: {},
          hasAny: false,
        },
        summaryCards: buildSummaryCards({
          year: fallbackYear,
          summary: fallbackSummary,
          topGames: [],
          distributions: fallbackDistributions,
          habits: fallbackHabits,
          deepStats: buildDeepStats([], []),
        }),
      };
    }
  }

  static buildExportPayload(library = [], selectedYear = new Date().getFullYear()) {
    try {
      const snapshot = this.getYearSnapshot(library, selectedYear);
      return {
        exportDate: new Date().toISOString(),
        type: 'gamepilot-year-in-review',
        year: snapshot.year,
        summary: snapshot.summary,
        persona: snapshot.persona,
        evolution: snapshot.evolution,
        habits: snapshot.habits,
        monthly: snapshot.monthly,
        story: snapshot.story,
        deepStats: snapshot.deepStats,
        championJourney: snapshot.championJourney,
        eras: snapshot.eras,
        journalNotes: snapshot.journalNotes,
        milestones: snapshot.milestones,
        topGames: snapshot.topGames,
        distributions: {
          topPlatforms: snapshot.distributions.topPlatforms,
          topMoods: snapshot.distributions.topMoods,
          topGenres: snapshot.distributions.topGenres,
        },
        summaryCards: snapshot.summaryCards,
      };
    } catch (e) {
      console.error('YearInReviewService: Failed to build export payload', e);
      return null;
    }
  }
}

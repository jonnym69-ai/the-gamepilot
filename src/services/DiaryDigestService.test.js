import { buildDigests } from './DiaryDigestService';

const DAY = 24 * 60 * 60 * 1000;

// Monday of the week `weeksAgo` weeks back, at 8pm local — deterministic
// placement inside ISO (Monday-start) weeks regardless of run date.
const mondayAt = (weeksAgo, hourOffset = 0) => {
  const d = new Date();
  const dow = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - dow - weeksAgo * 7);
  d.setHours(20 + hourOffset, 0, 0, 0);
  return d.getTime();
};

const entry = (gameName, minutes, startMs) => ({
  gameName,
  playtimeMinutes: minutes,
  startTime: new Date(startMs).toISOString(),
  endTime: new Date(startMs + minutes * 60000).toISOString(),
});

const weeksOf = (digests) => digests.filter((d) => d.kind === 'week');
const monthsOf = (digests) => digests.filter((d) => d.kind === 'month');
const textOf = (digest) => digest.sentences.join(' ');

describe('DiaryDigestService.buildDigests', () => {
  test('returns empty for no history', () => {
    expect(buildDigests([])).toEqual([]);
    expect(buildDigests(null)).toEqual([]);
  });

  test('writes a first-week and first-month entry for a single game', () => {
    const history = [entry('Hades', 120, mondayAt(1))];
    const digests = buildDigests(history, [{ name: 'Hades', genres: ['Action'] }]);

    expect(digests.length).toBeGreaterThanOrEqual(2);
    const week = weeksOf(digests)[0];
    expect(week.label).toMatch(/Week of|This week/);
    expect(textOf(week)).toContain('first recorded week');
    expect(textOf(week)).toContain('All two hours went to Hades');

    const month = monthsOf(digests)[0];
    expect(textOf(month)).toContain('first recorded month');
  });

  test('picks the dominant game and debut highlights in a busy week', () => {
    const base = mondayAt(2);
    const history = [
      entry('Hades', 200, base), // longest session (200m >= 180)
      entry('Hades', 120, base + DAY),
      entry('Celeste', 60, base + 2 * DAY),
      entry('Stardew Valley', 30, base + 3 * DAY), // debut + filler
    ];
    const digests = buildDigests(history, [
      { name: 'Hades', genres: ['Action'] },
      { name: 'Celeste', genres: ['Platformer'] },
      { name: 'Stardew Valley', genres: ['Farming Sim'] },
    ]);
    const week = weeksOf(digests).find((d) => d.stats.games === 3);

    expect(week).toBeTruthy();
    const text = textOf(week);
    expect(text).toContain('Hades');
    // Debuts: all three games are new this week → plural debut sentence.
    expect(text).toMatch(/new games? joined the record/);
    // Longest session highlight.
    expect(text).toContain('Longest session');
    expect(text).toContain('Hades');
  });

  test('marks personal bests only against earlier periods of the same kind', () => {
    const quietWeek = mondayAt(3);
    const bigWeek = mondayAt(2);
    const history = [entry('Hades', 30, quietWeek), entry('Hades', 300, bigWeek), entry('Celeste', 60, bigWeek + DAY)];
    const digests = buildDigests(history, []);
    const weeks = weeksOf(digests).sort((a, b) => a.label.localeCompare(b.label));

    const texts = weeks.map(textOf);
    expect(texts.some((t) => t.includes('biggest week on record'))).toBe(true);
    // The quiet week is first-ever, not a "best" claim.
    const quiet = weeks.find((w) => w.stats.minutes === 30);
    expect(textOf(quiet)).toContain('first recorded week');
    expect(textOf(quiet)).not.toContain('biggest week on record');
  });

  test('skips periods under the minimum minutes', () => {
    const history = [entry('Hades', 10, mondayAt(1))]; // 10min < 15min gate
    const digests = buildDigests(history, []);
    expect(weeksOf(digests)).toHaveLength(0);
    expect(monthsOf(digests)).toHaveLength(0);
  });

  test('current periods are labelled as in-progress', () => {
    // One minute ago — always inside the current ISO week and calendar month.
    // (Monday-of-week can land in the previous month early in a month.)
    const history = [entry('Hades', 60, Date.now() - 60000)];
    const digests = buildDigests(history, []);
    const currentWeek = weeksOf(digests).find((d) => d.label.startsWith('This week'));
    expect(currentWeek).toBeTruthy();
    const currentMonth = monthsOf(digests).find((d) => d.label.includes('so far'));
    expect(currentMonth).toBeTruthy();
  });

  test('surfaces photo-finish and runaway contests as drama', () => {
    const photoWeek = mondayAt(3);
    const runawayWeek = mondayAt(2);
    const history = [
      entry('Rust', 300, photoWeek),
      entry('Project Zomboid', 250, photoWeek + DAY),
      entry('Elden Ring', 400, runawayWeek),
      entry('Celeste', 60, runawayWeek + DAY),
    ];
    const digests = buildDigests(history, []);
    const photo = weeksOf(digests).find((d) => d.contest?.kind === 'photo');
    const runaway = weeksOf(digests).find((d) => d.contest?.kind === 'runaway');

    expect(photo).toBeTruthy();
    expect(photo.hasDrama).toBe(true);
    expect(textOf(photo)).toContain('photo finish');

    expect(runaway).toBeTruthy();
    expect(runaway.hasDrama).toBe(true);
    expect(textOf(runaway)).toContain('ran away with it');
  });

  test('does not narrate an ordinary contested win', () => {
    const base = mondayAt(2);
    const history = [entry('A', 300, base), entry('B', 150, base + DAY)];
    const digests = buildDigests(history, []);
    const week = weeksOf(digests)[0];
    expect(week.contest).toBeNull();
    expect(week.hasDrama).toBe(false);
    expect(textOf(week)).not.toMatch(/photo finish|ran away|dead heat/);
  });

  test('never emits more than five sentences per entry', () => {
    const base = mondayAt(1);
    const history = [
      entry('Hades', 200, base),
      entry('Celeste', 100, base + DAY),
      entry('Stardew Valley', 80, base + 2 * DAY),
      entry('Terraria', 60, base + 3 * DAY),
      entry('NewHotness', 50, base + 4 * DAY),
    ];
    const digests = buildDigests(history, []);
    digests.forEach((digest) => {
      expect(digest.sentences.length).toBeLessThanOrEqual(5);
      expect(digest.sentences.length).toBeGreaterThan(0);
    });
  });
});

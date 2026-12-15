import { buildReceipts } from './GamingReceiptsService';
import { formatPlaytime } from '../utils/formatPlaytime';

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

// Sessions are placed relative to Date.now() so the 30-day/7-day windows in
// the service always see the same shape regardless of when tests run.
const entry = (gameName, minutes, startMsAgo, endMsAgo = startMsAgo - minutes * 60000) => ({
  gameName,
  playtimeMinutes: minutes,
  startTime: new Date(Date.now() - startMsAgo).toISOString(),
  endTime: new Date(Date.now() - endMsAgo).toISOString(),
});

const kindsOf = (receipts) => receipts.map((r) => r.kind);

describe('GamingReceiptsService.buildReceipts', () => {
  test('returns nothing under the minimum session count', () => {
    const history = Array.from({ length: 9 }, (_, i) => entry('Hades', 120, (i + 1) * DAY));
    expect(buildReceipts(history)).toEqual([]);
  });

  test('derives all receipt kinds from a rich history', () => {
    const history = [
      // Longest session ever + all-time top game.
      entry('Project Zomboid', 800, 40 * DAY),
      // Six consecutive evenings → monthly launches + longest streak + big week.
      // 140min each so the Hades week (840) beats the lone Zomboid session.
      ...Array.from({ length: 6 }, (_, i) => entry('Hades', 140, (i + 1) * DAY + 3 * HOUR)),
      // Filler sessions to clear the 10-session gate — kept >7 days away from
      // the Zomboid session so the peak-week window is purely the Hades run.
      entry('Celeste', 60, 75 * DAY),
      entry('Celeste', 60, 55 * DAY),
      entry('Stardew Valley', 300, 20 * DAY),
      entry('Terraria', 45, 70 * DAY),
      entry('Terraria', 45, 65 * DAY),
      entry('Celeste', 60, 50 * DAY),
    ];
    expect(history.length).toBeGreaterThanOrEqual(10);

    const receipts = buildReceipts(history, [
      { name: 'Project Zomboid', header_image: 'https://art.example/zomboid.jpg' },
      { name: 'Hades', header_image: 'https://art.example/hades.jpg' },
    ]);

    expect(kindsOf(receipts)).toEqual([
      'longest-session',
      'top-game',
      'monthly-launches',
      'biggest-week',
      'longest-streak',
      'first-game',
    ]);

    const byKind = Object.fromEntries(receipts.map((r) => [r.kind, r]));

    expect(byKind['longest-session']).toMatchObject({
      stat: formatPlaytime(800),
      gameName: 'Project Zomboid',
      art: 'https://art.example/zomboid.jpg',
    });
    expect(byKind['top-game'].gameName).toBe('Hades');
    expect(byKind['monthly-launches']).toMatchObject({ stat: '6×', gameName: 'Hades' });
    expect(byKind['biggest-week']).toMatchObject({
      stat: formatPlaytime(840),
      gameName: 'Hades',
    });
    expect(byKind['longest-streak'].stat).toBe('6 days');
    expect(byKind['first-game']).toMatchObject({ stat: 'Day one', gameName: 'Celeste' });
    // Celeste has no catalogue entry → no art (component falls back to placeholder).
    expect(byKind['first-game'].art).toBe('');
  });

  test('skips receipts that would not flex', () => {
    // Ten tiny sessions, all old and non-consecutive — streak, monthly
    // launches, week and totals all stay under threshold.
    const history = Array.from({ length: 10 }, (_, i) => entry('Tiny Game', 20, (40 + i * 2) * DAY));
    const receipts = buildReceipts(history, []);
    // Only the origin receipt survives — everything else is under threshold.
    expect(kindsOf(receipts)).toEqual(['first-game']);
  });

  test('monthly launches only counts the last 30 days', () => {
    const history = [
      // 8 launches 40 days ago — outside the window.
      ...Array.from({ length: 8 }, (_, i) => entry('Old Game', 60, (40 + i) * DAY)),
      // 5 launches inside the window.
      ...Array.from({ length: 5 }, (_, i) => entry('New Game', 60, (i + 1) * DAY)),
      entry('Filler', 60, 10 * DAY),
      entry('Filler', 60, 11 * DAY),
    ];
    const receipts = buildReceipts(history, []);
    const monthly = receipts.find((r) => r.kind === 'monthly-launches');
    expect(monthly).toMatchObject({ stat: '5×', gameName: 'New Game' });
  });

  test('matches cover art case-insensitively and prefers catalogue names', () => {
    const history = Array.from({ length: 11 }, (_, i) => entry('HADES II', 90, (i + 1) * DAY));
    const receipts = buildReceipts(history, [{ name: 'Hades II', header_image: 'https://art.example/hades2.jpg' }]);
    const top = receipts.find((r) => r.kind === 'top-game');
    expect(top.art).toBe('https://art.example/hades2.jpg');
  });
});

import BadgeService from './BadgeService';
import StorageService from './StorageService';
import SessionRepository from './SessionRepository';

jest.mock('./SessionRepository', () => ({
  getSessionHistoryReadOnly: jest.fn(() => []),
}));

const session = (gameName, minutes) => ({
  gameName,
  playtimeMinutes: minutes,
  startTime: new Date(2026, 5, 10, 20).toISOString(),
  endTime: new Date(2026, 5, 10, 22).toISOString(),
});

beforeEach(() => {
  jest.clearAllMocks();
  StorageService.set('gameBadgesV1', {});
  SessionRepository.getSessionHistoryReadOnly.mockReturnValue([]);
});

describe('BadgeService', () => {
  it('earns launch and hour badges from live stats', () => {
    SessionRepository.getSessionHistoryReadOnly.mockReturnValue([
      ...Array.from({ length: 6 }, () => session('Hades', 60)),
      session('Hades', 240), // 7 sessions, 600 min = 10h
    ]);
    const game = { name: 'Hades' };

    const fresh = BadgeService.syncGame(game);
    const kinds = fresh.map((b) => `${b.kind}:${b.threshold}`);
    expect(kinds).toEqual(['launch:5', 'hour:5', 'hour:10']);

    // Second sync earns nothing — badges never double-fire.
    expect(BadgeService.syncGame(game)).toEqual([]);
    expect(BadgeService.list('Hades')).toHaveLength(3);
  });

  it('counts imported store hours toward hour badges', () => {
    const game = { name: 'Zomboid', importedPlaytimeMinutes: 100 * 60 };
    const fresh = BadgeService.syncGame(game);
    expect(fresh.map((b) => b.threshold)).toEqual([5, 10, 25, 50, 75, 100]);
    expect(fresh.every((b) => b.kind === 'hour')).toBe(true);
  });

  it('does not double-count tracked vs imported hours (max wins)', () => {
    const game = { name: 'Zomboid', time_played: 6000, importedPlaytimeMinutes: 100 * 60 };
    BadgeService.syncGame(game);
    const badges = BadgeService.list('Zomboid');
    // 6000 min = 100h wins over 100h import — same result either way, but
    // a smaller import must not add on top of a larger tracked total.
    expect(badges.filter((b) => b.kind === 'hour').map((b) => b.threshold)).toContain(100);
    expect(badges.filter((b) => b.kind === 'hour').map((b) => b.threshold)).not.toContain(250);
  });

  it('adds manual playthrough hours on top of tracked totals', () => {
    const game = { name: 'Hades', time_played: 50 * 60, manualPlaytimeMinutes: 30 * 60 };
    BadgeService.syncGame(game);
    expect(BadgeService.list('Hades').map((b) => `${b.kind}:${b.threshold}`)).toContain('hour:75');
  });

  it('reports progress with earned state and next threshold', () => {
    SessionRepository.getSessionHistoryReadOnly.mockReturnValue([session('Hades', 360)]);
    BadgeService.syncGame({ name: 'Hades' });
    const progress = BadgeService.progress({ name: 'Hades' });
    expect(progress.launches.value).toBe(1);
    expect(progress.launches.next.threshold).toBe(5);
    expect(progress.hours.rows.find((r) => r.threshold === 5).earned).toBe(true);
  });

  it('filters badges earned within a month for chronicle narration', () => {
    const store = StorageService.get('gameBadgesV1', {});
    store['Hades'] = {
      earned: {
        'hour:100': new Date(2026, 5, 15).toISOString(),
        'launch:10': new Date(2026, 4, 1).toISOString(), // May — different month
      },
    };
    StorageService.set('gameBadgesV1', store);

    const june = BadgeService.badgesEarnedInMonth('Hades', '2026-06');
    expect(june).toHaveLength(1);
    expect(june[0].kind).toBe('hour');
    expect(june[0].threshold).toBe(100);
    expect(BadgeService.badgesEarnedInMonth('Hades', '2026-05')).toHaveLength(1);
  });

  it('counts library badges for the onboarding summary', () => {
    BadgeService.syncGame({ name: 'Hades', importedPlaytimeMinutes: 600 * 60 });
    BadgeService.syncGame({ name: 'Zomboid', importedPlaytimeMinutes: 30 * 60 });
    const total = BadgeService.countLibraryBadges([{ name: 'Hades' }, { name: 'Zomboid' }, { name: 'Other' }]);
    expect(total).toBe(BadgeService.list('Hades').length + BadgeService.list('Zomboid').length);
  });
});

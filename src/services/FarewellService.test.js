import FarewellService from './FarewellService';
import { getElectronAPI, isElectronRuntime } from './ElectronBridge';

jest.mock('./ElectronBridge', () => ({
  getElectronAPI: jest.fn(),
  isElectronRuntime: jest.fn(() => false),
}));

const steamGame = (overrides = {}) => ({
  name: 'Hades II',
  platform: 'Steam',
  appid: '1145360',
  installDir: 'C:\\Games\\Steam\\steamapps\\common\\HadesII',
  time_played: 600,
  ...overrides,
});

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  isElectronRuntime.mockReturnValue(false);
  getElectronAPI.mockReturnValue(undefined);
});

describe('FarewellService store', () => {
  test('add persists a record and list returns it newest-first', () => {
    FarewellService.add(steamGame(), { uninstalledAt: '2026-01-01T00:00:00.000Z' });
    FarewellService.add(steamGame({ name: 'Celeste', appid: '504230' }), {
      uninstalledAt: '2026-02-01T00:00:00.000Z',
    });

    const records = FarewellService.list();
    expect(records).toHaveLength(2);
    expect(records[0].name).toBe('Celeste');
    expect(records[0].detectedBy).toBe('scan');
    expect(records[0].note).toBeNull();
    expect(FarewellService.getByGame(steamGame({ name: 'Celeste' }))?.name).toBe('Celeste');
  });

  test('add is idempotent for the same canonical game', () => {
    FarewellService.add(steamGame());
    FarewellService.add(steamGame({ name: 'Hades II™' }));
    expect(FarewellService.list()).toHaveLength(1);
  });

  test('updateNote trims, caps and clears notes', () => {
    FarewellService.add(steamGame());
    const record = FarewellService.updateNote('hadesii', '  finished it  ');
    expect(record.note).toBe('finished it');
    expect(FarewellService.updateNote('hadesii', '')).toMatchObject({ note: null });
    expect(FarewellService.updateNote('missing', 'x')).toBeNull();
  });

  test('remove deletes by key or name', () => {
    FarewellService.add(steamGame());
    expect(FarewellService.remove('hadesii')).toBe(true);
    expect(FarewellService.list()).toHaveLength(0);
  });
});

describe('FarewellService.prepareMerge (reinstall)', () => {
  test('clears the record and returns the stats snapshot when the game rescans', () => {
    FarewellService.add(steamGame());
    const currentLibrary = [{ name: 'Other Game', platform: 'Steam', appid: '1' }];
    const scanned = [steamGame({ name: 'Hades II', time_played: 0 })];

    const { effectiveCurrent, cleared } = FarewellService.prepareMerge(currentLibrary, scanned);

    expect(cleared).toHaveLength(1);
    expect(FarewellService.list()).toHaveLength(0);
    expect(effectiveCurrent).toHaveLength(2);
    expect(effectiveCurrent[1].time_played).toBe(600);
  });

  test('does not duplicate the snapshot when the game is still in the library', () => {
    FarewellService.add(steamGame());
    const currentLibrary = [steamGame()];
    const scanned = [steamGame()];

    const { effectiveCurrent, cleared } = FarewellService.prepareMerge(currentLibrary, scanned);

    expect(cleared).toHaveLength(1);
    expect(effectiveCurrent).toBe(currentLibrary);
  });

  test('keeps records for games still absent and tolerates empty scans', () => {
    FarewellService.add(steamGame());
    const currentLibrary = [];

    const untouched = FarewellService.prepareMerge(currentLibrary, []);
    expect(untouched.effectiveCurrent).toBe(currentLibrary);
    expect(FarewellService.list()).toHaveLength(1);

    const otherScan = FarewellService.prepareMerge(currentLibrary, [{ name: 'Celeste' }]);
    expect(otherScan.cleared).toHaveLength(0);
    expect(FarewellService.list()).toHaveLength(1);
  });
});

describe('FarewellService.detectUninstalled', () => {
  const scanned = [{ name: 'Celeste', platform: 'Steam', appid: '504230' }];

  test('passes the library through outside Electron', async () => {
    const library = [steamGame(), { name: 'Celeste', platform: 'Steam', appid: '504230' }];
    const result = await FarewellService.detectUninstalled(library, scanned);
    expect(result.library).toBe(library);
    expect(result.added).toEqual([]);
  });

  test('an uninstalled verdict only records a suspect on first sight', async () => {
    isElectronRuntime.mockReturnValue(true);
    const checkGamesInstallStatus = jest.fn(async (descriptors) => ({
      ok: true,
      results: descriptors.map((_, index) => ({
        index,
        status: index === 0 ? 'uninstalled' : 'installed',
      })),
    }));
    getElectronAPI.mockReturnValue({ checkGamesInstallStatus });

    const library = [
      steamGame(), // uninstalled → suspect only
      steamGame({ name: 'Stardew Valley', appid: '413150' }), // installed → stays
      { name: 'Celeste', platform: 'Steam', appid: '504230' }, // scanned → stays
      { name: 'Manual Game', platform: 'Manual', source: 'manual', installDir: 'D:\\Games' }, // skipped
    ];

    const result = await FarewellService.detectUninstalled(library, scanned);

    expect(result.library).toBe(library);
    expect(result.added).toEqual([]);
    expect(FarewellService.list()).toHaveLength(0);
    // Only non-scanned, non-manual entries are sent for verification.
    expect(checkGamesInstallStatus).toHaveBeenCalledWith([
      expect.objectContaining({ platform: 'Steam', appid: '1145360' }),
      expect.objectContaining({ platform: 'Steam', appid: '413150' }),
    ]);
  });

  test('confirms the farewell on a second uninstalled verdict past the window', async () => {
    isElectronRuntime.mockReturnValue(true);
    const checkGamesInstallStatus = jest.fn(async (descriptors) => ({
      ok: true,
      results: descriptors.map((_, index) => ({
        index,
        status: index === 0 ? 'uninstalled' : 'installed',
      })),
    }));
    getElectronAPI.mockReturnValue({ checkGamesInstallStatus });

    const library = [
      steamGame(), // confirmed uninstalled → farewell
      steamGame({ name: 'Stardew Valley', appid: '413150' }), // confirmed installed → stays
      { name: 'Celeste', platform: 'Steam', appid: '504230' }, // scanned → stays
      { name: 'Manual Game', platform: 'Manual', source: 'manual', installDir: 'D:\\Games' }, // skipped
    ];

    await FarewellService.detectUninstalled(library, scanned);

    const realNow = Date.now;
    jest.spyOn(Date, 'now').mockReturnValue(realNow() + 31 * 60 * 1000);
    try {
      const result = await FarewellService.detectUninstalled(library, scanned);

      expect(result.library.map((game) => game.name)).toEqual(['Stardew Valley', 'Celeste', 'Manual Game']);
      expect(result.added).toHaveLength(1);
      expect(result.added[0].name).toBe('Hades II');
      expect(result.added[0].detectedBy).toBe('scan');
      expect(FarewellService.list().map((record) => record.name)).toEqual(['Hades II']);
    } finally {
      Date.now.mockRestore();
    }
  });

  test('an installed verdict clears a pending suspect', async () => {
    isElectronRuntime.mockReturnValue(true);
    let hadesStatus = 'uninstalled';
    const checkGamesInstallStatus = jest.fn(async (descriptors) => ({
      ok: true,
      results: descriptors.map((_, index) => ({
        index,
        status: index === 0 ? hadesStatus : 'installed',
      })),
    }));
    getElectronAPI.mockReturnValue({ checkGamesInstallStatus });

    const library = [steamGame(), steamGame({ name: 'Stardew Valley', appid: '413150' })];
    const realNow = Date.now;

    await FarewellService.detectUninstalled(library, scanned); // suspect #1

    const spy = jest.spyOn(Date, 'now').mockReturnValue(realNow() + 31 * 60 * 1000);
    try {
      hadesStatus = 'installed'; // drive came back / game reinstalled
      const cleared = await FarewellService.detectUninstalled(library, scanned);
      expect(cleared.added).toEqual([]);
      expect(FarewellService.list()).toHaveLength(0);

      // A later uninstalled verdict starts a fresh suspect window.
      hadesStatus = 'uninstalled';
      spy.mockReturnValue(realNow() + 62 * 60 * 1000);
      const third = await FarewellService.detectUninstalled(library, scanned);
      expect(third.added).toEqual([]);
      expect(FarewellService.list()).toHaveLength(0);
    } finally {
      Date.now.mockRestore();
    }
  });

  test('an empty scan never tombstones anything', async () => {
    isElectronRuntime.mockReturnValue(true);
    const checkGamesInstallStatus = jest.fn();
    getElectronAPI.mockReturnValue({ checkGamesInstallStatus });

    const library = [steamGame()];
    const result = await FarewellService.detectUninstalled(library, []);

    expect(result.library).toBe(library);
    expect(result.added).toEqual([]);
    expect(checkGamesInstallStatus).not.toHaveBeenCalled();
  });
});

describe('FarewellService.checkLibraryInstallStatus', () => {
  test('passes through outside Electron', async () => {
    const result = await FarewellService.checkLibraryInstallStatus([steamGame()]);
    expect(result).toEqual({ removed: [], added: [] });
  });

  test('checks every non-manual game; farewell needs two confirmations', async () => {
    isElectronRuntime.mockReturnValue(true);
    const checkGamesInstallStatus = jest.fn(async (descriptors) => ({
      ok: true,
      results: descriptors.map((_, index) => ({
        index,
        status: index === 0 ? 'uninstalled' : 'installed',
      })),
    }));
    getElectronAPI.mockReturnValue({ checkGamesInstallStatus });

    const library = [
      steamGame(),
      steamGame({ name: 'Stardew Valley', appid: '413150' }),
      { name: 'Manual Game', platform: 'Manual', source: 'manual' },
    ];

    const first = await FarewellService.checkLibraryInstallStatus(library);
    expect(first.removed).toEqual([]);
    expect(first.added).toEqual([]);
    // Manual games are never sent for verification.
    expect(checkGamesInstallStatus).toHaveBeenCalledWith([
      expect.objectContaining({ appid: '1145360' }),
      expect.objectContaining({ appid: '413150' }),
    ]);

    const realNow = Date.now;
    jest.spyOn(Date, 'now').mockReturnValue(realNow() + 31 * 60 * 1000);
    try {
      const second = await FarewellService.checkLibraryInstallStatus(library);
      expect(second.removed).toEqual([library[0]]);
      expect(second.added).toHaveLength(1);
      expect(second.added[0].detectedBy).toBe('startup');
      expect(FarewellService.list().map((record) => record.name)).toEqual(['Hades II']);
    } finally {
      Date.now.mockRestore();
    }
  });

  test('returns empty on IPC failure or empty results', async () => {
    isElectronRuntime.mockReturnValue(true);
    getElectronAPI.mockReturnValue({
      checkGamesInstallStatus: jest.fn(async () => ({ ok: false })),
    });
    const failed = await FarewellService.checkLibraryInstallStatus([steamGame()]);
    expect(failed).toEqual({ removed: [], added: [] });

    getElectronAPI.mockReturnValue({
      checkGamesInstallStatus: jest.fn(async () => ({ ok: true, results: [] })),
    });
    const empty = await FarewellService.checkLibraryInstallStatus([steamGame()]);
    expect(empty).toEqual({ removed: [], added: [] });
  });
});

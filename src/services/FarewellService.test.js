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

  test('tombstones only games the main process confirms uninstalled', async () => {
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

    const result = await FarewellService.detectUninstalled(library, scanned);

    expect(result.library.map((game) => game.name)).toEqual(['Stardew Valley', 'Celeste', 'Manual Game']);
    expect(result.added).toHaveLength(1);
    expect(result.added[0].name).toBe('Hades II');
    expect(FarewellService.list().map((record) => record.name)).toEqual(['Hades II']);
    // Only non-scanned, non-manual entries are sent for verification.
    expect(checkGamesInstallStatus).toHaveBeenCalledWith([
      expect.objectContaining({ platform: 'Steam', appid: '1145360' }),
      expect.objectContaining({ platform: 'Steam', appid: '413150' }),
    ]);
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

import os from 'os';

jest.mock('../../electron/installWatcher', () => ({
  installMarkers: {
    isSteamInstalled: jest.fn(() => false),
    buildEpicInstalledIndex: jest.fn(() => new Map()),
    isGogInstalled: jest.fn(() => false),
  },
}));

const { registerIpcHandlers, __test } = require('../../electron/uninstallDetector');
const { installMarkers } = require('../../electron/installWatcher');

const { sanitizeDescriptor, isNumericAppId, isUsableInstallDir, verdictFromChecks, collectChecks } = __test;

const realPlatform = process.platform;
const setPlatform = (value) => {
  Object.defineProperty(process, 'platform', { value, configurable: true });
};

beforeEach(() => {
  jest.clearAllMocks();
  setPlatform('win32');
});

afterAll(() => {
  setPlatform(realPlatform);
});

describe('verdictFromChecks', () => {
  test('empty checks mean unknown, any true means installed, all false means uninstalled', () => {
    expect(verdictFromChecks([])).toBe('unknown');
    expect(verdictFromChecks([false])).toBe('uninstalled');
    expect(verdictFromChecks([false, false])).toBe('uninstalled');
    expect(verdictFromChecks([false, true])).toBe('installed');
    expect(verdictFromChecks([true])).toBe('installed');
  });
});

describe('sanitizeDescriptor', () => {
  test('keeps marker fields and preserves the payload index', () => {
    const entry = sanitizeDescriptor(
      {
        platform: 'Steam',
        appid: '1145360',
        launchId: 'abc',
        catalogItemId: 'cat1',
        appName: 'Hades II',
        installDir: 'C:\\Games\\HadesII',
        ignored: 'x',
      },
      7
    );
    expect(entry).toMatchObject({
      index: 7,
      platform: 'steam',
      appid: '1145360',
      launchId: 'abc',
      appName: 'Hades II',
      installDir: 'C:\\Games\\HadesII',
    });
    expect(entry.ignored).toBeUndefined();
  });

  test('keeps catalogItemId as its own field and rejects empty payloads', () => {
    const entry = sanitizeDescriptor({ catalogItemId: 'cat9' }, 0);
    expect(entry.catalogItemId).toBe('cat9');
    expect(entry.launchId).toBe('');
    expect(sanitizeDescriptor(null, 0)).toBeNull();
    expect(sanitizeDescriptor({}, 0)).toBeNull();
  });
});

describe('isUsableInstallDir / isNumericAppId', () => {
  test('only absolute paths count as install evidence', () => {
    expect(isUsableInstallDir('C:\\Games\\X')).toBe(true);
    expect(isUsableInstallDir('D:/Games/X')).toBe(true);
    expect(isUsableInstallDir('\\\\nas\\share\\game')).toBe(true);
    expect(isUsableInstallDir('/games/x')).toBe(true);
    expect(isUsableInstallDir('relative/path')).toBe(false);
    expect(isUsableInstallDir('')).toBe(false);
  });

  test('numeric app ids only', () => {
    expect(isNumericAppId('1145360')).toBe(true);
    expect(isNumericAppId('Fortnite')).toBe(false);
    expect(isNumericAppId('')).toBe(false);
  });
});

describe('collectChecks', () => {
  test('steam manifest hit counts as installed even when the dir is gone', () => {
    installMarkers.isSteamInstalled.mockReturnValue(true);
    const checks = collectChecks({ platform: 'steam', appid: '1145360', installDir: 'Z:\\gone' }, null);
    expect(installMarkers.isSteamInstalled).toHaveBeenCalledWith('1145360');
    expect(verdictFromChecks(checks)).toBe('installed');
  });

  test('steam manifest miss plus missing dir means uninstalled', () => {
    installMarkers.isSteamInstalled.mockReturnValue(false);
    const checks = collectChecks({ platform: 'steam', appid: '1145360', installDir: 'Z:\\gone\\game' }, null);
    expect(verdictFromChecks(checks)).toBe('uninstalled');
  });

  test('steam manifest check is skipped for non-steam platforms', () => {
    const checks = collectChecks({ platform: 'gog', appid: '12345', installDir: os.tmpdir() }, null);
    expect(installMarkers.isSteamInstalled).not.toHaveBeenCalled();
    expect(verdictFromChecks(checks)).toBe('installed');
  });

  test('epic index hit and miss', () => {
    const epicIndex = new Map([
      ['Fortnite', true],
      ['OldGame', false],
    ]);
    expect(verdictFromChecks(collectChecks({ platform: 'epic', appName: 'Fortnite' }, epicIndex))).toBe('installed');
    // Manifest absent from a non-empty index = Epic no longer has it.
    expect(verdictFromChecks(collectChecks({ platform: 'epic', appName: 'RemovedGame' }, epicIndex))).toBe(
      'uninstalled'
    );
    expect(verdictFromChecks(collectChecks({ platform: 'epic', appName: 'OldGame' }, epicIndex))).toBe('uninstalled');
  });

  test('empty epic index is inconclusive, not evidence of uninstall', () => {
    const checks = collectChecks({ platform: 'epic', appName: 'Fortnite' }, new Map());
    expect(checks).toEqual([]);
    expect(verdictFromChecks(checks)).toBe('unknown');
  });

  test('non-windows platforms skip launcher markers entirely', () => {
    setPlatform('linux');
    const checks = collectChecks(
      { platform: 'steam', appid: '1145360', installDir: 'Z:\\gone' },
      new Map([['x', true]])
    );
    expect(installMarkers.isSteamInstalled).not.toHaveBeenCalled();
    // Only the installDir check ran (and failed) → uninstalled.
    expect(verdictFromChecks(checks)).toBe('uninstalled');
  });

  test('entries with no markers return unknown', () => {
    expect(verdictFromChecks(collectChecks({ platform: 'battlenet', name: 'Diablo' }, null))).toBe('unknown');
    expect(verdictFromChecks(collectChecks({ platform: 'manual' }, null))).toBe('unknown');
  });
});

describe('check-games-install-status IPC', () => {
  test('maps sanitized descriptors to per-index verdicts', async () => {
    const handlers = {};
    registerIpcHandlers({ handle: (channel, fn) => (handlers[channel] = fn) });
    const handler = handlers['check-games-install-status'];
    expect(handler).toBeDefined();

    installMarkers.isSteamInstalled.mockImplementation((appid) => appid === '1');

    const response = await handler(null, [
      { platform: 'steam', appid: '1', installDir: 'Z:\\gone' },
      { platform: 'steam', appid: '2', installDir: 'Z:\\gone' },
      { platform: 'manual', name: 'skip me' },
    ]);

    expect(response.ok).toBe(true);
    expect(response.results).toEqual([
      { index: 0, status: 'installed' },
      { index: 1, status: 'uninstalled' },
    ]);
  });
});

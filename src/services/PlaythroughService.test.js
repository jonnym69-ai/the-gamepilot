import PlaythroughService from './PlaythroughService';
import StorageService from './StorageService';

const GAME = 'Hades';

const session = (overrides = {}) => ({
  sessionId: `s-${Math.random().toString(36).slice(2, 8)}`,
  gameName: GAME,
  gameId: GAME,
  playtimeMinutes: 60,
  startTime: '2025-01-01T10:00:00.000Z',
  endTime: '2025-01-01T11:00:00.000Z',
  ...overrides,
});

beforeEach(() => {
  localStorage.clear();
});

describe('PlaythroughService', () => {
  test('creates runs, activates one, and exposes session metadata', () => {
    const run = PlaythroughService.createRun(GAME, { name: 'Blind', platform: 'PC' });
    expect(run.id).toBeTruthy();
    expect(run.status).toBe('active');
    expect(PlaythroughService.getActiveRunId(GAME)).toBe(run.id);
    expect(PlaythroughService.getSessionMetadata(GAME)).toEqual({
      playthroughId: run.id,
      playthroughName: 'Blind',
      playthroughPlatform: 'PC',
    });
  });

  test('manual hours count toward the library summary and played total', () => {
    PlaythroughService.createRun(GAME, { name: 'Console', manual: { minutes: 120, startDate: '2020-05-01' } });
    const summary = PlaythroughService.getLibrarySummary(GAME);
    expect(summary.manualPlaytimeMinutes).toBe(120);
    expect(summary.playthroughCount).toBe(1);
    expect(PlaythroughService.getManualPlaytimeMinutes(GAME)).toBe(120);
  });

  test('only one run can be active; ended runs stop receiving sessions', () => {
    const first = PlaythroughService.createRun(GAME, { name: 'First' });
    const second = PlaythroughService.createRun(GAME, { name: 'NG+' });
    expect(PlaythroughService.setActiveRun(GAME, second.id)).toBe(true);
    expect(PlaythroughService.getActiveRunId(GAME)).toBe(second.id);

    PlaythroughService.endRun(GAME, first.id, { status: 'completed' });
    expect(PlaythroughService.getSessionMetadata(GAME).playthroughId).toBe(second.id);

    // Ending the active run clears it.
    PlaythroughService.endRun(GAME, second.id, { status: 'beaten' });
    expect(PlaythroughService.getActiveRunId(GAME)).toBeNull();
    expect(PlaythroughService.getSessionMetadata(GAME)).toEqual({});
  });

  test('run stats combine tracked session minutes and manual minutes', () => {
    const run = PlaythroughService.createRun(GAME, {
      name: 'Hard mode',
      manual: { minutes: 45 },
    });
    const sessions = [
      session({ playthroughId: run.id, playtimeMinutes: 60 }),
      session({ playthroughId: run.id, playtimeMinutes: 30 }),
      session({ playtimeMinutes: 90 }), // unassigned
      session({ gameName: 'Other Game', playthroughId: run.id, playtimeMinutes: 500 }),
    ];
    const stats = PlaythroughService.getRunStats(GAME, run.id, sessions);
    expect(stats.sessionCount).toBe(2);
    expect(stats.trackedMinutes).toBe(90);
    expect(stats.manualMinutes).toBe(45);
    expect(stats.totalMinutes).toBe(135);
    expect(stats.firstAt).toBe(Date.parse('2025-01-01T11:00:00.000Z'));
  });

  test('getGamePlaythroughs separates unassigned sessions and keeps runs ordered', () => {
    const a = PlaythroughService.createRun(GAME, { name: 'A' });
    const b = PlaythroughService.createRun(GAME, { name: 'B', manual: { minutes: 10 } });
    const sessions = [
      session({ playthroughId: a.id, playtimeMinutes: 30 }),
      session({ playthroughId: 'missing-run', playtimeMinutes: 20 }),
      session({ playtimeMinutes: 50 }),
    ];
    const view = PlaythroughService.getGamePlaythroughs(GAME, { sessions });
    expect(view.runs.map((r) => r.id)).toEqual([a.id, b.id]);
    expect(view.runs[0].stats.sessionCount).toBe(1);
    expect(view.unassigned.sessionCount).toBe(2);
    expect(view.unassigned.trackedMinutes).toBe(70);
    expect(view.manualTotalMinutes).toBe(10);
    expect(view.activeRunId).toBe(b.id); // newest run auto-activates
  });

  test('updateRun edits fields and deleteRun clears the active pointer', () => {
    const run = PlaythroughService.createRun(GAME, { name: 'Old' });
    PlaythroughService.setActiveRun(GAME, run.id);
    PlaythroughService.updateRun(GAME, run.id, { name: 'New name', platform: 'Xbox', manual: { minutes: 15 } });
    const updated = PlaythroughService.listRuns(GAME)[0];
    expect(updated.name).toBe('New name');
    expect(updated.platform).toBe('Xbox');
    expect(updated.manual.minutes).toBe(15);

    expect(PlaythroughService.deleteRun(GAME, run.id)).toBe(true);
    expect(PlaythroughService.listRuns(GAME)).toHaveLength(0);
    expect(PlaythroughService.getActiveRunId(GAME)).toBeNull();
    expect(StorageService.get('playthroughsV1')[GAME].runs).toHaveLength(0);
  });

  test('pending store hours dedupe by platform, keep the max, and consume once', () => {
    PlaythroughService.recordStoreHours(GAME, { platform: 'Xbox', appid: '123', minutes: 60 });
    PlaythroughService.recordStoreHours(GAME, { platform: 'Xbox', appid: '123', minutes: 30 }); // lower — ignored
    PlaythroughService.recordStoreHours(GAME, { platform: 'Xbox', appid: '123', minutes: 90 }); // higher — wins
    PlaythroughService.recordStoreHours(GAME, { platform: 'GOG', minutes: 45 });

    expect(PlaythroughService.listPendingStoreHours(GAME)).toHaveLength(2);
    expect(PlaythroughService.getLibrarySummary(GAME).pendingStoreHourCount).toBe(2);

    expect(PlaythroughService.consumeStoreHours(GAME, { platform: 'Xbox', appid: '123' }, 'run-1')).toBe(true);
    const pending = PlaythroughService.listPendingStoreHours(GAME);
    expect(pending).toHaveLength(1);
    expect(pending[0].platform).toBe('GOG');
    // Consuming twice is a no-op.
    expect(PlaythroughService.consumeStoreHours(GAME, { platform: 'Xbox', appid: '123' })).toBe(false);
  });

  test('reopenRun makes an ended run active-eligible again', () => {
    const run = PlaythroughService.createRun(GAME, { name: 'Replay' });
    PlaythroughService.endRun(GAME, run.id, { status: 'abandoned' });
    PlaythroughService.reopenRun(GAME, run.id);
    expect(PlaythroughService.setActiveRun(GAME, run.id)).toBe(true);
    expect(PlaythroughService.getActiveRunId(GAME)).toBe(run.id);
  });
});

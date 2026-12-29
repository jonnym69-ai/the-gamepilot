import SessionFrameCapture from './SessionFrameCapture';
import { PlaytimeAutoLogger } from './PlaytimeAutoLogger';
import GameCapturesService from './GameCapturesService';
import StorageService from './StorageService';

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('SessionFrameCapture', () => {
  beforeAll(() => {
    SessionFrameCapture.init();
  });

  afterAll(() => {
    if (SessionFrameCapture._timer) window.clearInterval(SessionFrameCapture._timer);
  });

  beforeEach(() => {
    StorageService.setString('sessionFrameCaptureEnabled', 'true');
    SessionFrameCapture._started.clear();
    window.electronAPI = {
      frameBufferStart: jest.fn().mockResolvedValue({ ok: true }),
      frameBufferStop: jest.fn().mockResolvedValue({ ok: true, captures: [] }),
    };
    jest.spyOn(PlaytimeAutoLogger, 'getActiveSessions').mockReturnValue({});
    jest.spyOn(GameCapturesService, 'listCaptures').mockResolvedValue([]);
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete window.electronAPI;
  });

  test('isEnabled defaults on and respects the stored opt-out', () => {
    StorageService.remove('sessionFrameCaptureEnabled');
    expect(SessionFrameCapture.isEnabled()).toBe(true);
    SessionFrameCapture.setEnabled(false);
    expect(SessionFrameCapture.isEnabled()).toBe(false);
    SessionFrameCapture.setEnabled(true);
    expect(SessionFrameCapture.isEnabled()).toBe(true);
  });

  test('start/stop call the frame-buffer bridge and track state', async () => {
    await SessionFrameCapture.start('Hades');
    expect(window.electronAPI.frameBufferStart).toHaveBeenCalledWith({ gameName: 'Hades' });
    expect(SessionFrameCapture._started.has('Hades')).toBe(true);

    await SessionFrameCapture.stop('Hades');
    expect(window.electronAPI.frameBufferStop).toHaveBeenCalledWith({ gameName: 'Hades' });
    expect(SessionFrameCapture._started.has('Hades')).toBe(false);
  });

  test('disabled setting prevents buffer start', async () => {
    SessionFrameCapture.setEnabled(false);
    await SessionFrameCapture.start('Hades');
    expect(window.electronAPI.frameBufferStart).not.toHaveBeenCalled();
    SessionFrameCapture.setEnabled(true);
  });

  test('reconcile starts buffers for active sessions and stops stale ones', async () => {
    PlaytimeAutoLogger.getActiveSessions.mockReturnValue({ Hades: {}, Celeste: {} });
    SessionFrameCapture._started.add('Stale Game');

    SessionFrameCapture.reconcile();
    await flush();

    expect(window.electronAPI.frameBufferStart).toHaveBeenCalledWith({ gameName: 'Hades' });
    expect(window.electronAPI.frameBufferStart).toHaveBeenCalledWith({ gameName: 'Celeste' });
    expect(window.electronAPI.frameBufferStop).toHaveBeenCalledWith({ gameName: 'Stale Game' });
  });

  test('session-ended event stops the matching buffer', async () => {
    await SessionFrameCapture.start('Hades');
    window.dispatchEvent(new CustomEvent('gamepilot:session-ended', { detail: { gameName: 'Hades' } }));
    await flush();
    await flush();
    expect(window.electronAPI.frameBufferStop).toHaveBeenCalledWith({ gameName: 'Hades' });
  });
});

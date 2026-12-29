import StorageService from './StorageService';
import { PlaytimeAutoLogger } from './PlaytimeAutoLogger';
import GameCapturesService from './GameCapturesService';

const ENABLED_KEY = 'sessionFrameCaptureEnabled';
const RECONCILE_MS = 30000;

const api = () => (typeof window !== 'undefined' ? window.electronAPI : null);

/**
 * SessionFrameCapture — keeps a rolling ~90s of low-res screen frames in the
 * main process while a game session is live, then flushes the last few
 * distinct frames as captures when the session ends. Powers the "where you
 * left off" captures on game modals and the activity capture strip.
 *
 * Everything stays on-device; frames are written under
 * <userData>/session-captures and indexed by the normal capture pipeline.
 */
export class SessionFrameCapture {
  static _started = new Set();
  static _init = false;
  static _timer = null;

  static isEnabled() {
    // On by default — frames never leave the machine. Users can opt out in
    // Settings → Privacy.
    return StorageService.getString(ENABLED_KEY) !== 'false';
  }

  static setEnabled(enabled) {
    StorageService.setString(ENABLED_KEY, String(Boolean(enabled)));
  }

  static init() {
    if (this._init || typeof window === 'undefined') return;
    this._init = true;

    window.addEventListener('gameSessionStarted', (event) => {
      this.start(event?.detail?.gameName);
    });
    window.addEventListener('gamepilot:session-ended', (event) => {
      this.stop(event?.detail?.gameName);
    });

    this._timer = window.setInterval(() => this.reconcile(), RECONCILE_MS);
    this.reconcile();
  }

  static async start(gameName) {
    if (!gameName || !this.isEnabled()) return;
    const bridge = api()?.frameBufferStart;
    if (typeof bridge !== 'function') return;
    this._started.add(gameName);
    try {
      await bridge({ gameName });
    } catch {
      /* capture is best-effort */
    }
  }

  static async stop(gameName) {
    if (!gameName) return;
    const wasStarted = this._started.delete(gameName);
    const bridge = api()?.frameBufferStop;
    if (typeof bridge !== 'function') return;
    try {
      await bridge({ gameName });
    } catch {
      /* capture is best-effort */
    }
    // Fresh frames were just written — drop the captures cache so the next
    // listCaptures picks them up. Only bother when we actually had a buffer.
    if (wasStarted) {
      GameCapturesService.cache = null;
      GameCapturesService.cacheAt = 0;
    }
  }

  /**
   * Safety net for session ends that bypass the session-ended event
   * (stale-session sweeps inside PlaytimeAutoLogger, missed events): every
   * 30s, buffers are started for active sessions and stopped for games that
   * are no longer tracked.
   */
  static reconcile() {
    if (typeof window === 'undefined') return;
    const active = Object.keys(PlaytimeAutoLogger.getActiveSessions() || {});
    if (!this.isEnabled()) {
      [...this._started].forEach((name) => this.stop(name));
      return;
    }
    active.forEach((name) => {
      if (!this._started.has(name)) this.start(name);
    });
    [...this._started].forEach((name) => {
      if (!active.includes(name)) this.stop(name);
    });
  }
}

export default SessionFrameCapture;

import { GamingIdentity } from '../GamingIdentity';
import { GameProcessMonitor } from '../GameProcessMonitor';
import {
  createActiveSessionEntry,
  getActiveSessionStartTime,
  persistActiveGameSessions,
  readActiveGameSessions,
} from './ActiveSessionService';
import DiscordPresenceService from './DiscordPresenceService';
import { LauncherService } from './LauncherService';
import PlaythroughService from './PlaythroughService';
import { PlaytimeAutoLogger } from './PlaytimeAutoLogger';

const mergeLaunchMetadata = (existingSession = {}, normalizedSessionEntry = {}) => ({
  ...existingSession,
  gameId: existingSession.gameId || normalizedSessionEntry.gameId,
  metadata: {
    ...(existingSession.metadata || {}),
    ...(normalizedSessionEntry.metadata || {}),
  },
});

export class GameLaunchCoordinatorService {
  static prepareExistingSessionForLaunch(game) {
    const activeSessions = readActiveGameSessions();
    const existingSession = activeSessions[game.name];
    const existingStartTime = getActiveSessionStartTime(existingSession);
    const hadExistingSession = Boolean(existingStartTime);

    if (hadExistingSession && typeof existingSession === 'string') {
      activeSessions[game.name] = {
        ...createActiveSessionEntry(game),
        startTime: existingStartTime,
      };
      persistActiveGameSessions(activeSessions);
    }

    return { hadExistingSession };
  }

  static updateLibraryForLaunch(library = [], game, launchTimestamp) {
    let launchedGame = {
      ...game,
      last_played: launchTimestamp,
      launch_count: (game.launch_count || 0) + 1,
    };
    let libraryChanged = false;

    const updatedLibrary = (Array.isArray(library) ? library : []).map((existingGame) => {
      const matchesGame =
        existingGame.name === game.name ||
        (typeof existingGame.appid !== 'undefined' &&
          typeof game.appid !== 'undefined' &&
          String(existingGame.appid) === String(game.appid));

      if (!matchesGame) {
        return existingGame;
      }

      libraryChanged = true;
      launchedGame = {
        ...existingGame,
        last_played: launchTimestamp,
        launch_count: (existingGame.launch_count || 0) + 1,
      };

      return launchedGame;
    });

    return {
      launchedGame,
      updatedLibrary,
      libraryChanged,
    };
  }

  static reconcileSessionAfterLaunch(launchedGame) {
    const currentSessions = readActiveGameSessions();
    const currentSession = currentSessions[launchedGame.name];
    const currentSessionStart = getActiveSessionStartTime(currentSession);
    const normalizedSessionEntry = createActiveSessionEntry(launchedGame);
    // Sessions opt into the game's active playthrough; an already-running
    // session keeps the run it started under.
    const playthroughMetadata = PlaythroughService.getSessionMetadata(launchedGame.name) || {};
    const hasPlaythrough = Boolean(playthroughMetadata.playthroughId);
    const sessionMetadataForNew = hasPlaythrough
      ? { ...normalizedSessionEntry.metadata, ...playthroughMetadata }
      : normalizedSessionEntry.metadata;
    let startedNewSession = false;

    if (!currentSessionStart) {
      PlaytimeAutoLogger.startSession(launchedGame.name, normalizedSessionEntry.gameId, sessionMetadataForNew);
      startedNewSession = true;
    } else if (typeof currentSession === 'string') {
      currentSessions[launchedGame.name] = {
        ...normalizedSessionEntry,
        metadata: sessionMetadataForNew,
        startTime: currentSessionStart,
      };
      persistActiveGameSessions(currentSessions);
    } else {
      const existingMetadata =
        currentSession.metadata && typeof currentSession.metadata === 'object' ? currentSession.metadata : {};
      const merged = mergeLaunchMetadata(currentSession, normalizedSessionEntry);
      if (hasPlaythrough && !existingMetadata.playthroughId) {
        merged.metadata = { ...merged.metadata, ...playthroughMetadata };
      }
      currentSessions[launchedGame.name] = merged;
      persistActiveGameSessions(currentSessions);
    }

    return { startedNewSession };
  }

  static monitorLaunchedGame(launchedGame, onEndSession, { pid = null } = {}) {
    DiscordPresenceService.startGamePresence(launchedGame);
    GameProcessMonitor.stopMonitoringByGame(launchedGame.name);
    GameProcessMonitor.startMonitoring(launchedGame, {
      pid,
      onGameClosed: (closedGame) => {
        DiscordPresenceService.stopGamePresence();
        DiscordPresenceService.setIdlePresence();
        if (typeof onEndSession === 'function') {
          onEndSession(closedGame.name);
        }
      },
      onMonitorTimeout: (timedOutGame, meta) => {
        console.warn(`⚠️ Monitor timeout for ${timedOutGame.name}${meta?.reason ? ` (${meta.reason})` : ''}`);
        // The monitor gave up detecting the process, so nothing will fire
        // game-closed for this session. Flag it so the Still-playing prompt
        // becomes the explicit exit path and the user knows tracking is
        // time-based only from here on.
        try {
          const sessions = readActiveGameSessions();
          const session = sessions[timedOutGame.name];
          if (session && typeof session === 'object') {
            sessions[timedOutGame.name] = {
              ...session,
              metadata: {
                ...(session.metadata && typeof session.metadata === 'object' ? session.metadata : {}),
                monitoringFailed: true,
                monitorTimeoutReason: meta?.reason || null,
              },
            };
            persistActiveGameSessions(sessions);
          }
        } catch (error) {
          console.error('Failed to flag unmonitored session:', error);
        }
        window.dispatchEvent(
          new CustomEvent('gamepilot:monitor-timeout', {
            detail: { gameName: timedOutGame.name, reason: meta?.reason || null },
          })
        );
      },
    });
  }

  static trackLaunchSideEffects(startedNewSession, launchedGame, originalGame) {
    try {
      if (startedNewSession) {
        GamingIdentity.updateGamingIdentity();
      }
    } catch (error) {
      console.error('Error tracking launch side effects:', error);
    }
  }

  static cleanupFailedLaunch(gameName, hadExistingSession) {
    if (hadExistingSession) {
      return;
    }

    const currentSessions = readActiveGameSessions();
    delete currentSessions[gameName];
    persistActiveGameSessions(currentSessions);
  }

  static endSession(gameName) {
    return PlaytimeAutoLogger.endSession(gameName);
  }

  static async launchGame({ game, library, onLibraryUpdated, onLastPlayedGameUpdated, onEndSession }) {
    const { hadExistingSession } = this.prepareExistingSessionForLaunch(game);
    const result = await LauncherService.launchGame(game);

    if (!result?.success) {
      this.cleanupFailedLaunch(game.name, hadExistingSession);
      return {
        success: false,
        mode: result?.mode || 'unknown',
        message: result?.message || 'Failed to launch game.',
        result,
      };
    }

    const launchTimestamp = Date.now();
    const { launchedGame, updatedLibrary, libraryChanged } = this.updateLibraryForLaunch(
      library,
      game,
      launchTimestamp
    );

    if (libraryChanged && typeof onLibraryUpdated === 'function') {
      onLibraryUpdated(updatedLibrary);
    }

    if (typeof onLastPlayedGameUpdated === 'function') {
      onLastPlayedGameUpdated(launchedGame);
    }

    const { startedNewSession } = this.reconcileSessionAfterLaunch(launchedGame);
    this.monitorLaunchedGame(launchedGame, onEndSession, { pid: result?.metadata?.pid ?? null });
    this.trackLaunchSideEffects(startedNewSession, launchedGame, game);

    return {
      success: true,
      mode: result?.mode || 'unknown',
      message: result?.message || `Launched ${game.name}`,
      launchedGame,
      libraryChanged,
      startedNewSession,
      result,
    };
  }
}

import { mergeLibraryUpdates } from './LibraryDataService';
import { LibraryScannerService } from './LibraryScannerService';
import ManualGamesService from './ManualGamesService';
import FarewellService from './FarewellService';
import StorageService from './StorageService';

const SCAN_REPORT_KEY = 'gamepilot-lastScanReport';

export class LibraryScanCoordinatorService {
  static isScanningAvailable() {
    return LibraryScannerService.isElectronRuntime();
  }

  static async collectScannedGames(assignMoodToGame, options = {}) {
    return LibraryScannerService.scanAllLibraries(assignMoodToGame, options);
  }

  static getLastScanReport() {
    return StorageService.get(SCAN_REPORT_KEY, null);
  }

  static clearLastScanReport() {
    StorageService.remove(SCAN_REPORT_KEY);
  }

  static async scanAndMergeLibrary({ currentLibrary = [], assignMoodToGame, manual = false }) {
    const allGames = await this.collectScannedGames(assignMoodToGame, { manual });
    // Farewell lifecycle: games that reappeared in this scan get their
    // tombstone cleared and stats snapshot merged back; games confirmed
    // uninstalled by local markers are moved to the farewell store.
    const { effectiveCurrent } = FarewellService.prepareMerge(currentLibrary, allGames);
    const mergedRaw = mergeLibraryUpdates(effectiveCurrent, allGames);
    const { library: detectedLibrary, added: newFarewells } = await FarewellService.detectUninstalled(
      mergedRaw,
      allGames
    );
    // Manual (user-picked) games are never produced by the native scanners;
    // re-append them post-merge so a rescan can never silently drop them.
    const mergedLibrary = ManualGamesService.mergeIntoLibrary(detectedLibrary);
    const scanReport = LibraryScannerService.getLastScanDebug();

    if (scanReport) {
      StorageService.set(SCAN_REPORT_KEY, scanReport);
    }

    return {
      allGames,
      mergedLibrary,
      scanReport,
      newFarewells,
    };
  }
}

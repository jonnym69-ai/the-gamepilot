import { useState, useEffect, useCallback } from 'react';
import StorageService from '../services/StorageService';
import { normalizeLibraryData, getMostRecentlyPlayedGame } from '../services/LibraryDataService';
import { PlaytimeEnrichmentService } from '../services/PlaytimeEnrichmentService';
import { SteamGenreEnrichmentService } from '../services/SteamGenreEnrichmentService';
import { GameCurationService } from '../services/GameCurationService';
import IgdbArtworkService from '../services/IgdbArtworkService';
import WishlistService from '../services/WishlistService';
import ManualGamesService from '../services/ManualGamesService';
import FarewellService from '../services/FarewellService';

/**
 * Manages initial library loading from localStorage and the saveLibrary
 * persistence callback.
 *
 * Needs:
 *   - setLibrary: state setter for the library array
 *   - setLastPlayedGame: state setter for the most recently played game
 *
 * Returns:
 *   - hasLoadedLibrary: boolean, true after the initial load attempt
 *   - saveLibrary(libraryData): persist the library to localStorage
 */
export default function useLibraryLoading({ setLibrary, setLastPlayedGame }) {
  const [hasLoadedLibrary, setHasLoadedLibrary] = useState(false);

  const saveLibrary = useCallback((libraryData) => {
    try {
      const normalizedLibraryData = normalizeLibraryData(libraryData);
      StorageService.set('library', normalizedLibraryData);
      WishlistService.removeOwnedItems(normalizedLibraryData);
    } catch (err) {
      console.error(' Error saving library:', err);
    }
  }, []);

  useEffect(() => {
    (async () => {
      try {
        const parsedLibrary = StorageService.get('library', null);
        // Manually added games live in their own store and merge in here so a
        // manual-only library still loads, and records dropped from the manual
        // store fall out of the library.
        const mergedLibrary = ManualGamesService.mergeIntoLibrary(Array.isArray(parsedLibrary) ? parsedLibrary : []);
        if (mergedLibrary.length === 0) {
          return;
        }

        const enrichedLibrary = PlaytimeEnrichmentService.enrichLibraryWithPlaytime(mergedLibrary);
        const curatedLibrary = GameCurationService.enrichLibrary(enrichedLibrary);
        const normalizedLibrary = normalizeLibraryData(curatedLibrary);
        setLibrary(normalizedLibrary);

        const mostRecentlyPlayedGame = getMostRecentlyPlayedGame(normalizedLibrary);
        if (mostRecentlyPlayedGame) {
          setLastPlayedGame(mostRecentlyPlayedGame);
        }

        let workingLibrary = normalizedLibrary;

        // Background Steam genre enrichment for games with generic Story-driven fallback
        try {
          const genreEnriched = await SteamGenreEnrichmentService.runBackgroundEnrichment(workingLibrary);
          if (genreEnriched && JSON.stringify(genreEnriched) !== JSON.stringify(workingLibrary)) {
            workingLibrary = normalizeLibraryData(genreEnriched);
            setLibrary(workingLibrary);
            StorageService.set('library', workingLibrary);
          }
        } catch (genreErr) {
          console.warn('Steam genre enrichment skipped:', genreErr.message);
        }

        // Opt-in IGDB cover lookup for games with no artwork source (mainly
        // non-Steam titles). Results cache on-device; misses retry weekly.
        try {
          const coverEnriched = await IgdbArtworkService.enrichLibraryCovers(workingLibrary);
          if (coverEnriched) {
            workingLibrary = coverEnriched;
            setLibrary(workingLibrary);
            StorageService.set('library', workingLibrary);
          }
        } catch (coverErr) {
          console.warn('IGDB cover enrichment skipped:', coverErr.message);
        }

        if (JSON.stringify(mergedLibrary) !== JSON.stringify(workingLibrary)) {
          StorageService.set('library', workingLibrary);
        }

        // Launch-time uninstall check — games confirmed gone move to
        // Farewells without needing a manual scan. Two-strike confirmed, so
        // a transient miss (e.g. unplugged drive) cannot mass-farewell.
        try {
          const { removed = [] } = await FarewellService.checkLibraryInstallStatus(workingLibrary);
          if (removed.length > 0) {
            const removeSet = new Set(removed);
            workingLibrary = workingLibrary.filter((game) => !removeSet.has(game));
            setLibrary(workingLibrary);
            StorageService.set('library', workingLibrary);
          }
        } catch (farewellErr) {
          console.warn('Uninstall check skipped:', farewellErr?.message);
        }

        WishlistService.removeOwnedItems(workingLibrary);
      } catch (error) {
        console.error('Error loading saved library:', error);
      } finally {
        setHasLoadedLibrary(true);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return { hasLoadedLibrary, saveLibrary };
}

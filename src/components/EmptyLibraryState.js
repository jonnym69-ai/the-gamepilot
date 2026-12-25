import React from 'react';
import { Search, Gamepad2, ArrowRight, BookOpen } from 'lucide-react';

/**
 * EmptyLibraryState - Shown when the user has no games in their library.
 * First thing a new user reads, so it carries the whole pitch: GamePilot is
 * a private gaming historian — it tracks sessions automatically and writes
 * your biography, persona and champions. Everything stays local.
 */
function EmptyLibraryState({ onScan, theme = 'dark', scanStatus = 'idle' }) {
  const isScanning = scanStatus === 'scanning';

  return (
    <div className={`empty-library-state ${theme}`}>
      {/* Header */}
      <div className="empty-library-header">
        <div className="empty-library-icon">
          <Gamepad2 size={40} color="#fff" />
        </div>
        <h1>Your gaming historian is waiting</h1>
        <p>
          GamePilot reads the sessions your games already record and writes them into a biography of your gaming life —
          eras, personas, champions and all. Scan once, then just play; the story takes care of itself.
        </p>
      </div>

      {/* Scan CTA */}
      <div className="empty-library-cta">
        <button onClick={onScan} disabled={isScanning} className="empty-library-scan-button" aria-busy={isScanning}>
          {isScanning ? (
            <>
              <span className="empty-library-scan-spinner" aria-hidden="true" />
              Scanning...
            </>
          ) : (
            <>
              <Search size={20} />
              Scan your games
              <ArrowRight size={18} />
            </>
          )}
        </button>
        <button
          type="button"
          className="empty-library-tour-button"
          onClick={() => window.dispatchEvent(new CustomEvent('gamepilot:start-guided-tour'))}
        >
          <BookOpen size={16} />
          See what GamePilot does — 60-second tour
        </button>
      </div>

      {/* Supported Platforms */}
      <div className="empty-library-platforms">
        <h3>Supported Platforms</h3>
        <div className="empty-library-platform-list">
          {[
            'Steam',
            'Epic Games',
            'Xbox Game Pass',
            'GOG',
            'EA App',
            'Ubisoft Connect',
            'Battle.net',
            'Rockstar Launcher',
          ].map((platform) => (
            <span key={platform} className="empty-library-platform-chip">
              {platform}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}

export default EmptyLibraryState;

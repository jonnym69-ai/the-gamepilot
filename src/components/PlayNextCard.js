import React, { useEffect, useMemo, useState } from 'react';
import { Play, Shuffle } from 'lucide-react';
import LazyImage from './LazyImage';
import { CaptureThumb } from './GameCapturesRow';
import GameCapturesService from '../services/GameCapturesService';
import { resolveGameArtworkBundle } from '../services/GameArtworkService';
import PlayNextService from '../services/PlayNextService';
import './PlayNextCard.css';

const getTimeEyebrow = () => {
  const hour = new Date().getHours();
  if (hour < 6) return 'A late-night pick';
  if (hour < 12) return "This morning's pick";
  if (hour < 18) return "This afternoon's pick";
  return "Tonight's pick";
};

/**
 * The startup decision card: one game, one reason, one Play button.
 * Resume mode leads with the last-played game; pick mode leads with the
 * recommendation engine's top choice. "Another" cycles the alternates.
 */
export default function PlayNextCard({ library, onLaunchGame, emptyFallback = null }) {
  const [pickOffset, setPickOffset] = useState(0);

  const suggestion = useMemo(() => {
    try {
      return PlayNextService.getPlayNext(library);
    } catch {
      return null;
    }
  }, [library]);

  const choices = suggestion?.primary?.game ? [suggestion.primary, ...(suggestion.alternates || [])] : [];
  const current = choices.length ? choices[pickOffset % choices.length] : null;
  const gameName = current?.game?.name || current?.game?.title || '';

  // "Where you left off" — the newest captures attributed to this game
  // (end-of-session frames plus the user's own Game Bar/Steam shots).
  const [lastSeen, setLastSeen] = useState([]);
  useEffect(() => {
    let cancelled = false;
    setLastSeen([]);
    if (!gameName) return undefined;
    GameCapturesService.getForGame(gameName, { library })
      .then((captures) => {
        if (!cancelled) setLastSeen((captures || []).slice(0, 3));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [gameName, library]);

  if (!current) return emptyFallback;

  const isResume = suggestion.mode === 'resume' && pickOffset === 0;
  const { game } = current;
  const {
    artwork,
    fallbackSrc: artworkFallback,
    placeholder,
  } = resolveGameArtworkBundle(game, { surface: 'portrait', fallbackSurface: 'hero' });

  return (
    <div className="play-next-card" data-mode={isResume ? 'resume' : 'pick'}>
      <div className="play-next-art" aria-hidden="true">
        {artwork ? (
          <LazyImage
            src={artwork}
            fallbackSrc={artworkFallback}
            alt=""
            placeholder={placeholder}
            className="play-next-artwork"
          />
        ) : (
          <div className="play-next-artwork-placeholder">🎮</div>
        )}
      </div>
      <div className="play-next-body">
        <span className="play-next-eyebrow">{isResume ? 'Pick up where you left off' : getTimeEyebrow()}</span>
        <span className="play-next-title">{gameName}</span>
        <span className="play-next-reason">
          {current.reason}
          {current.detail ? ` · ${current.detail}` : ''}
        </span>
        {current.note && <span className="play-next-note">“{current.note}”</span>}
        {lastSeen.length > 0 && (
          <span className="play-next-lastseen">
            <span className="play-next-lastseen-label">
              Last seen{' '}
              {new Date(lastSeen[0].capturedAt).toLocaleDateString(undefined, { day: 'numeric', month: 'short' })}
            </span>
            <span className="play-next-lastseen-strip">
              {lastSeen.map((capture) => (
                <CaptureThumb key={capture.filePath} capture={capture} badge="" />
              ))}
            </span>
          </span>
        )}
      </div>
      <div className="play-next-actions">
        <button type="button" className="play-next-play" onClick={() => onLaunchGame?.(game)}>
          <Play size={18} aria-hidden="true" />
          Play
        </button>
        {choices.length > 1 && (
          <button
            type="button"
            className="play-next-shuffle"
            onClick={() => setPickOffset((offset) => (offset + 1) % choices.length)}
            title="Another pick"
          >
            <Shuffle size={15} aria-hidden="true" />
            Another
          </button>
        )}
      </div>
      {choices.length > 1 && (
        <div className="play-next-alternates" role="group" aria-label="Other picks">
          {choices.map((choice, index) => {
            if (index === pickOffset % choices.length) return null;
            const altName = choice.game?.name || choice.game?.title || 'Unknown game';
            const altArt = resolveGameArtworkBundle(choice.game, {
              surface: 'portrait',
              fallbackSurface: 'library_card',
            });
            return (
              <button
                key={`${altName}-${index}`}
                type="button"
                className="play-next-alt"
                onClick={() => setPickOffset(index)}
                title={choice.reason}
              >
                {altArt.artwork ? (
                  <LazyImage
                    src={altArt.artwork}
                    fallbackSrc={altArt.fallbackSrc}
                    alt=""
                    placeholder={altArt.placeholder}
                    className="play-next-alt-art"
                  />
                ) : (
                  <span className="play-next-alt-placeholder" aria-hidden="true">
                    {altName[0] || '?'}
                  </span>
                )}
                <span className="play-next-alt-name">{altName}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

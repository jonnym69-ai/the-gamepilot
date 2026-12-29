import React, { useCallback, useEffect, useState } from 'react';
import GameCapturesService from '../services/GameCapturesService';
import './HiddenCapturesPanel.css';

const PAGE_SIZE = 12;

const captureKindLabel = (capture) => {
  if (capture?.source === 'gamepilot-auto') return 'auto frame';
  if (capture?.kind === 'video') return 'clip';
  return 'image';
};

/** Restore surface for captures hidden from Last seen, recent captures, and game rows. */
export default function HiddenCapturesPanel() {
  const [captures, setCaptures] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const [limit, setLimit] = useState(PAGE_SIZE);

  const load = useCallback(async () => {
    try {
      const items = await GameCapturesService.getHiddenCaptures();
      setCaptures(Array.isArray(items) ? items : []);
    } catch {
      setCaptures([]);
    } finally {
      setLoaded(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const unhide = async (capture) => {
    GameCapturesService.unhide(capture);
    await load();
  };

  const unhideAll = async () => {
    GameCapturesService.unhideAll();
    await load();
  };

  if (!loaded || captures.length === 0) return null;

  return (
    <div className="hidden-captures-panel">
      <p className="hidden-captures-title">Hidden captures ({captures.length})</p>
      <p className="hidden-captures-note">
        Hidden captures stay on disk — they just won't appear in Last seen, recent captures, or game capture rows.
      </p>
      <ul className="hidden-captures-list">
        {captures.slice(0, limit).map((capture) => (
          <li key={capture.filePath} className="hidden-captures-item">
            <span className="hidden-captures-name" title={capture.filePath}>
              {capture.titleHint || capture.name}
            </span>
            <span className="hidden-captures-meta">
              {new Date(capture.capturedAt).toLocaleDateString(undefined, {
                day: 'numeric',
                month: 'short',
                year: 'numeric',
              })}
              {' · '}
              {captureKindLabel(capture)}
            </span>
            <button type="button" className="hidden-captures-unhide" onClick={() => unhide(capture)}>
              Unhide
            </button>
          </li>
        ))}
      </ul>
      {captures.length > limit && (
        <button type="button" className="hidden-captures-more" onClick={() => setLimit((n) => n + PAGE_SIZE)}>
          Show {captures.length - limit} more
        </button>
      )}
      <button type="button" className="hidden-captures-restore" onClick={unhideAll}>
        Unhide all
      </button>
    </div>
  );
}

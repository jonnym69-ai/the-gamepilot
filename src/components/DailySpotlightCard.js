import React, { useEffect, useId, useRef, useState } from 'react';
import { BookOpen, Image, LayoutGrid, Maximize2, RefreshCw, Trophy } from 'lucide-react';
import DailySpotlightService from '../services/DailySpotlightService';
import AchievementCompletionService from '../services/AchievementCompletionService';
import SteamAchievementsService from '../services/SteamAchievementsService';
import { getDateKey } from '../services/DateKeyService';
import { getBlendedPlaytimeMinutes, getLibraryRank, isTopShelfRank } from '../services/gameClassification';
import { resolveGameArtworkBundle } from '../services/GameArtworkService';
import GameCapturesService from '../services/GameCapturesService';
import StorageService from '../services/StorageService';
import LazyImage from './LazyImage';
import './DailySpotlightCard.css';

const ART_STYLES = [
  { id: 'poster', label: 'Poster', Icon: Image },
  { id: 'fill', label: 'Fill', Icon: Maximize2 },
  { id: 'mosaic', label: 'Mosaic', Icon: LayoutGrid },
];
const ART_STYLES_KEY = 'spotlightArtStyles';
// Mystery reveal: each day's pick starts veiled (blurred art, "?" cover) until
// the user clicks Reveal. The revealed flag is stored per surface against the
// pick's key — a new pick tomorrow re-veils itself. The opt-out pref is global.
const REVEALED_KEY = 'spotlightRevealedV1';
const MYSTERY_PREF_KEY = 'spotlightMysteryRevealV1';
const readRevealed = () => {
  try {
    const stored = StorageService.get(REVEALED_KEY, {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
};
const isRevealed = (surface, pickKey) => Boolean(pickKey) && readRevealed()[surface] === pickKey;
const markRevealed = (surface, pickKey) => {
  try {
    StorageService.set(REVEALED_KEY, { ...readRevealed(), [surface]: pickKey });
  } catch {
    /* non-persistent storage — the veil still lifts for this mount */
  }
};
const getMysteryEnabled = () => StorageService.get(MYSTERY_PREF_KEY, true) !== false;
const saveMysteryEnabled = (enabled) => {
  try {
    StorageService.set(MYSTERY_PREF_KEY, enabled !== false);
  } catch {
    /* session-only opt-out still applies */
  }
};
const readArtStyles = () => {
  try {
    const stored = StorageService.get(ART_STYLES_KEY, {});
    return stored && typeof stored === 'object' && !Array.isArray(stored) ? stored : {};
  } catch {
    return {};
  }
};
const getArtStyle = (surface) => {
  const saved = readArtStyles()[surface];
  return ART_STYLES.some((style) => style.id === saved) ? saved : 'poster';
};
const saveArtStyle = (surface, style) => {
  try {
    StorageService.set(ART_STYLES_KEY, { ...readArtStyles(), [surface]: style });
  } catch {
    /* non-persistent storage — style change still applies for the session */
  }
};

const text = (value) => (typeof value === 'string' ? value.trim().slice(0, 160) : '');

// Latest session capture joins the screenshot gallery as the first slide —
// "from when you last played". Stale captures (>60 days) stay on the game
// modal instead of decorating a daily card.
const CAPTURE_MAX_AGE_MS = 60 * 24 * 60 * 60 * 1000;
const formatCaptureDate = (ms) =>
  new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
const blurb = (value) => (typeof value === 'string' ? value.trim().slice(0, 320) : '');
const names = (value) =>
  (Array.isArray(value) ? value : [value])
    .map((entry) => text(typeof entry === 'object' && entry ? entry.name || entry.description : entry))
    .filter(Boolean)
    .slice(0, 4)
    .join(', ');
const checkedAt = (value) => {
  const date = new Date(value);
  return Number.isFinite(value) && value > 0 && !Number.isNaN(date.getTime()) ? date.toLocaleString() : '';
};

function SpotlightDetails({ game, day, rediscovery = false, reason = '', onLaunchGame, library = [] }) {
  const id = useId();
  const appid = DailySpotlightService.getSteamAppId(game);
  const surface = rediscovery ? 'rediscovery' : 'spotlight';
  const [artStyle, setArtStyle] = useState(() => getArtStyle(surface));
  const [enabled, setEnabled] = useState(() => DailySpotlightService.isEnabled());
  const [facts, setFacts] = useState(() => DailySpotlightService.getCached(game));
  const [status, setStatus] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [currentScreenshot, setCurrentScreenshot] = useState(0);
  const [captureSlide, setCaptureSlide] = useState(null);
  const [playersBusy, setPlayersBusy] = useState(false);
  const [achievements, setAchievements] = useState(null);
  const pickKey = DailySpotlightService.getKey(game);
  const [mysteryEnabled, setMysteryEnabled] = useState(() => getMysteryEnabled());
  const [revealed, setRevealed] = useState(() => isRevealed(surface, pickKey));
  const [justRevealed, setJustRevealed] = useState(false);
  const reveal = (forGood = false) => {
    if (forGood) {
      saveMysteryEnabled(false);
      setMysteryEnabled(false);
    }
    markRevealed(surface, pickKey);
    setJustRevealed(true);
    setRevealed(true);
  };
  const veiled = mysteryEnabled && !revealed;

  useEffect(() => {
    const onOnline = () => setRefresh((value) => value + 1);
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, []);

  useEffect(() => {
    let active = true;
    if (!appid || !enabled) {
      setStatus('');
      return undefined;
    }
    if (!window.electronAPI?.steamSpotlight) {
      setStatus('Online facts are available in the desktop app.');
      return undefined;
    }
    setStatus('Checking saved and online facts…');
    DailySpotlightService.getFacts({ platform: 'steam', appid }).then((result) => {
      if (!active) return;
      setFacts(result);
      const latest = Math.max(result?.store?.fetchedAt || 0, result?.players?.fetchedAt || 0);
      setStatus(
        result?.store && latest > 0
          ? 'Showing saved facts with source timestamps.'
          : latest > 0
            ? 'Steam store description and screenshots are unavailable. Showing the saved player snapshot.'
            : 'Online facts are unavailable. Your library details are still here.'
      );
    });
    return () => {
      active = false;
    };
  }, [appid, enabled, day, refresh]);

  // Personal achievement progress for the spotlighted game — an online Steam
  // fetch, so it needs both the Spotlight facts toggle and the Steam
  // public-data opt-in. Silent when either is off or the game has none.
  useEffect(() => {
    let active = true;
    setAchievements(null);
    if (!appid || !enabled) return undefined;
    try {
      if (!AchievementCompletionService.isAvailable()) return undefined;
    } catch {
      return undefined;
    }
    SteamAchievementsService.getForGame(appid).then((result) => {
      if (!active || !result?.ok || !result.total) return;
      setAchievements({ unlocked: result.unlocked, total: result.total });
    });
    return () => {
      active = false;
    };
  }, [appid, enabled]);

  // Latest attributed capture for the spotlighted game — resolved to an
  // image/video poster data URL for the gallery slide. Library is read via
  // ref: the `[]` default would otherwise retrigger this effect every render.
  const libraryRef = useRef(library);
  libraryRef.current = library;
  useEffect(() => {
    let active = true;
    setCaptureSlide(null);
    const name = text(game?.name || game?.title);
    if (!name) return undefined;
    GameCapturesService.getForGame(name, { library: libraryRef.current })
      .then(async (captures) => {
        if (!active) return;
        const latest = (Array.isArray(captures) ? captures : [])
          .filter((capture) => Number.isFinite(capture?.capturedAt))
          .sort((a, b) => b.capturedAt - a.capturedAt)[0];
        if (!latest || Date.now() - latest.capturedAt > CAPTURE_MAX_AGE_MS) return;
        const src =
          latest.kind === 'image'
            ? await GameCapturesService.readImageDataUrl(latest)
            : await GameCapturesService.getClipPosterFrame(latest, { maxWidth: 1400 });
        if (active && src) setCaptureSlide({ src, capturedAt: latest.capturedAt });
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- library read via ref
  }, [game?.name, game?.title]);

  const store = facts?.store;
  const players = facts?.players;
  const gameName = text(game.name || game.title);
  const localRelease = game.releaseDate || game.release_date || game.releaseYear;
  const release = store
    ? text(store.releaseDate)
    : text(localRelease?.date || localRelease) ||
      (Number.isInteger(localRelease) && localRelease >= 1970 && localRelease <= 2100 ? String(localRelease) : '');
  const developer = names(store ? store.developers : game.developers || game.developer);
  const publisher = names(store ? store.publishers : game.publishers || game.publisher);
  const rows = [
    [store ? (store.comingSoon ? 'Planned Steam release' : 'Steam release') : 'Release · library', release],
    [publisher === developer ? 'Developer / publisher' : 'Developer', developer],
    ['Publisher', publisher !== developer ? publisher : ''],
    ['Genres', names(store ? store.genres : game.genres || game.genre)],
  ].filter(([, value]) => value);
  if (Number.isInteger(store?.metacritic) && store.metacritic > 0 && store.metacritic <= 100) {
    rows.push(['Metacritic via Steam', `${store.metacritic} / 100`]);
  }
  const minutes = getBlendedPlaytimeMinutes(game);
  const playtime =
    minutes > 0 ? `${(minutes / 60).toLocaleString(undefined, { maximumFractionDigits: 1 })}h` : 'No playtime recorded';
  const libraryRank = getLibraryRank(game, library);
  const topShelf = isTopShelfRank(libraryRank);
  const { artwork, fallbackSrc, placeholder } = resolveGameArtworkBundle(
    { ...game, appid, app_id: null, steamAppId: null },
    { surface: 'portrait', fallbackSurface: 'hero' }
  );
  const showPlayers = Number.isSafeInteger(players?.count) && players.count >= 0 && checkedAt(players.fetchedAt);
  const screenshots =
    enabled && Array.isArray(store?.screenshots)
      ? store.screenshots.filter((image) => image?.path_full && image?.path_thumbnail).slice(0, 4)
      : [];
  const galleryItems = [
    ...(captureSlide
      ? [
          {
            path_full: captureSlide.src,
            path_thumbnail: captureSlide.src,
            isCapture: true,
            capturedAt: captureSlide.capturedAt,
            alt: `${gameName} capture from when you last played`,
            caption: `Your capture · from when you last played ${formatCaptureDate(captureSlide.capturedAt)}`,
          },
        ]
      : []),
    ...screenshots.map((image, index) => ({
      ...image,
      alt: `${gameName} screenshot ${index + 1}`,
      caption: `Steam screenshots · ${index + 1} / ${screenshots.length}`,
    })),
  ];
  const selectedIndex = currentScreenshot < galleryItems.length ? currentScreenshot : 0;
  const screenshot = galleryItems[selectedIndex];
  const mosaicSources = [artwork, fallbackSrc, ...screenshots.map((image) => image.path_full)].filter(
    (source, index, all) => typeof source === 'string' && source && all.indexOf(source) === index
  );
  const chooseArtStyle = (style) => {
    if (!ART_STYLES.some((entry) => entry.id === style)) return;
    saveArtStyle(surface, style);
    setArtStyle(style);
  };
  const refreshPlayers = async () => {
    if (playersBusy) return;
    setPlayersBusy(true);
    try {
      const updated = await DailySpotlightService.refreshPlayerCount(game);
      if (updated) {
        setFacts(updated);
        setStatus('Player count refreshed.');
      } else {
        setStatus('Player count is unavailable right now. Keeping the last snapshot.');
      }
    } finally {
      setPlayersBusy(false);
    }
  };

  return (
    <section className={`daily-spotlight${justRevealed ? ' just-revealed' : ''}`} aria-labelledby={`${id}-heading`}>
      <header className="daily-spotlight-heading">
        <BookOpen size={17} aria-hidden="true" />
        <h2 id={`${id}-heading`}>{rediscovery ? 'Rediscover your library' : "Today's Spotlight"}</h2>
        <div className="daily-spotlight-art-styles" role="group" aria-label="Artwork style">
          {ART_STYLES.map(({ id: styleId, label, Icon }) => (
            <button
              key={styleId}
              type="button"
              className={`daily-spotlight-style-btn${artStyle === styleId ? ' active' : ''}`}
              aria-pressed={artStyle === styleId}
              title={`${label} artwork`}
              onClick={() => chooseArtStyle(styleId)}
            >
              <Icon size={13} aria-hidden="true" />
              <span>{label}</span>
            </button>
          ))}
        </div>
        <time dateTime={day}>{day}</time>
      </header>
      {veiled && (
        <div
          className="daily-spotlight-veil"
          style={artwork ? { '--spotlight-backdrop': `url("${artwork}")` } : undefined}
        >
          <div className="daily-spotlight-veil-inner">
            <p className="daily-spotlight-eyebrow">Mystery pick</p>
            <p className="daily-spotlight-veil-mark" aria-hidden="true">
              ?
            </p>
            <p className="daily-spotlight-veil-copy">
              Today's pick is under wraps. Squint at the blur and take a guess — or just look.
            </p>
            <div className="daily-spotlight-veil-actions">
              <button type="button" className="daily-spotlight-reveal" onClick={() => reveal()}>
                Reveal the pick
              </button>
              <button type="button" className="daily-spotlight-veil-nomore" onClick={() => reveal(true)}>
                don't hide it again
              </button>
            </div>
          </div>
        </div>
      )}
      {!veiled && (
        <>
          <div
            className="daily-spotlight-art"
            data-art-style={artStyle}
            style={artwork ? { '--spotlight-backdrop': `url("${artwork}")` } : undefined}
          >
            {artStyle === 'mosaic' ? (
              <div className="daily-spotlight-mosaic">
                {Array.from({ length: 4 }, (_, index) => (
                  <div key={index} className="daily-spotlight-mosaic-tile">
                    <LazyImage
                      src={mosaicSources[index % mosaicSources.length] || placeholder}
                      placeholder={placeholder}
                      alt={index === 0 ? `${gameName} artwork` : ''}
                    />
                  </div>
                ))}
              </div>
            ) : artStyle === 'fill' ? (
              <LazyImage
                src={fallbackSrc || artwork || placeholder}
                fallbackSrcs={[artwork].filter((source) => source && source !== fallbackSrc)}
                placeholder={placeholder}
                alt={`${gameName} artwork`}
              />
            ) : (
              <LazyImage
                src={artwork || placeholder}
                fallbackSrc={artwork ? fallbackSrc : undefined}
                placeholder={placeholder}
                alt={`${gameName} artwork`}
              />
            )}
          </div>
          {galleryItems.length > 0 && (
            <div className="daily-spotlight-gallery">
              <div className="daily-spotlight-screenshot">
                <LazyImage src={screenshot.path_full} placeholder={placeholder} alt={screenshot.alt} />
                {screenshot.isCapture && <span className="daily-spotlight-capture-tag">Your capture</span>}
              </div>
              <p aria-live="polite">{screenshot.caption}</p>
              {galleryItems.length > 1 && (
                <div className="daily-spotlight-thumbnails" role="group" aria-label={`${gameName} screenshots`}>
                  {galleryItems.map((image, index) => (
                    <button
                      key={`${image.path_full}-${index}`}
                      type="button"
                      aria-label={
                        image.isCapture
                          ? `Show ${gameName} capture from when you last played`
                          : `Show ${gameName} screenshot ${index + 1}`
                      }
                      aria-pressed={index === selectedIndex}
                      onClick={() => setCurrentScreenshot(index)}
                    >
                      <LazyImage src={image.path_thumbnail} placeholder={placeholder} alt="" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
          <div className="daily-spotlight-body">
            <p className="daily-spotlight-eyebrow">
              {rediscovery ? 'Already yours · worth another look' : 'From your library · daily discovery'}
            </p>
            <h3>{gameName}</h3>
            {topShelf && (
              <p className="daily-spotlight-rank">
                <Trophy size={13} aria-hidden="true" />
                Top shelf — #{libraryRank.rank} of {libraryRank.total} in your library
              </p>
            )}
            {reason && <p className="daily-spotlight-intro">{reason}</p>}
            {store?.shortDescription && <p className="daily-spotlight-blurb">{blurb(store.shortDescription)}</p>}
            {onLaunchGame && (
              <button className="discover-launch" type="button" onClick={() => onLaunchGame(game)}>
                Play {gameName}
              </button>
            )}
            {rows.length > 0 && (
              <dl className="daily-spotlight-facts">
                {rows.map(([label, value]) => (
                  <div key={label}>
                    <dt>{label}</dt>
                    <dd>{value}</dd>
                  </div>
                ))}
              </dl>
            )}
            {store && checkedAt(store.fetchedAt) ? (
              <p className="daily-spotlight-source">Source: Steam store · checked {checkedAt(store.fetchedAt)}.</p>
            ) : rows.length > 0 ? (
              <p className="daily-spotlight-source">Facts from your saved library.</p>
            ) : null}
            {showPlayers && (
              <div className="daily-spotlight-players">
                <strong>{players.count.toLocaleString()}</strong>
                <span>Concurrent Steam players</span>
                <small>
                  Source: Steam Web API · checked {checkedAt(players.fetchedAt)}. A snapshot, not a live counter;
                  excludes offline players.
                </small>
                {enabled && window.electronAPI?.steamPlayerCount && (
                  <button
                    type="button"
                    className="daily-spotlight-refresh"
                    onClick={refreshPlayers}
                    disabled={playersBusy}
                  >
                    <RefreshCw size={12} aria-hidden="true" className={playersBusy ? 'spin' : undefined} />
                    {playersBusy ? 'Refreshing…' : 'Refresh'}
                  </button>
                )}
              </div>
            )}
            <dl className="daily-spotlight-personal">
              <div>
                <dt>Your library playtime</dt>
                <dd>{playtime}</dd>
              </div>
              <div>
                <dt>Your platform</dt>
                <dd>{text(game.platform) || 'Local'}</dd>
              </div>
              {libraryRank && libraryRank.minutes > 0 && (
                <div>
                  <dt>Library rank</dt>
                  <dd>
                    #{libraryRank.rank} of {libraryRank.total}
                  </dd>
                </div>
              )}
              {achievements && (
                <div>
                  <dt>Achievements</dt>
                  <dd>
                    {achievements.unlocked} / {achievements.total}
                  </dd>
                </div>
              )}
            </dl>
            {!appid && (
              <p className="daily-spotlight-source">
                Online facts currently cover Steam games. No sales or player counts are inferred for other platforms.
              </p>
            )}
            <label className="daily-spotlight-toggle">
              <input
                type="checkbox"
                checked={mysteryEnabled}
                onChange={(event) => {
                  saveMysteryEnabled(event.target.checked);
                  setMysteryEnabled(getMysteryEnabled());
                }}
              />
              Daily mystery reveal
            </label>
            <label className="daily-spotlight-toggle">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(event) => {
                  DailySpotlightService.setEnabled(event.target.checked);
                  setEnabled(DailySpotlightService.isEnabled());
                }}
              />
              Online Steam facts for Spotlight
            </label>
            <details className="daily-spotlight-options">
              <summary>About these facts &amp; privacy</summary>
              <p>
                Off by default. When enabled, Spotlight sends only the featured game's public app ID to Steam. No
                account, play history or full library is sent. Screenshots load from Steam's image servers while
                enabled; image files may need a connection. Library artwork uses the same loading as your library.
              </p>
              <p>
                Facts are saved locally and normally refreshed once a day. Missing facts are omitted. Release dates
                refer to the Steam listing; player counts are not copies sold. Your library playtime includes imported
                totals where available.
              </p>
            </details>
            {appid && !enabled && (
              <p className="daily-spotlight-source">
                {store || showPlayers
                  ? 'Online refresh is off. Saved facts remain available.'
                  : 'Enable online Steam facts above for release details and player snapshots.'}
              </p>
            )}
            <p className="daily-spotlight-status" role="status">
              {status}
            </p>
          </div>
        </>
      )}
    </section>
  );
}

export default function DailySpotlightCard({ library, rediscovery = false, onLaunchGame, activeSessions }) {
  const [day, setDay] = useState(() => getDateKey());
  const [game, setGame] = useState(null);
  const [reason, setReason] = useState('');
  useEffect(() => {
    const updateDay = () => setDay(getDateKey());
    const timer = window.setInterval(updateDay, 60000);
    window.addEventListener('focus', updateDay);
    document.addEventListener('visibilitychange', updateDay);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', updateDay);
      document.removeEventListener('visibilitychange', updateDay);
    };
  }, []);
  useEffect(() => {
    const selection = rediscovery ? DailySpotlightService.selectRediscovery(library, new Date(), activeSessions) : null;
    setGame(rediscovery ? selection?.game || null : DailySpotlightService.selectGame(library));
    setReason(selection?.reason || '');
  }, [library, day, rediscovery, activeSessions]);
  if (!game)
    return rediscovery ? (
      <section className="daily-spotlight discover-empty">
        <h2>Rediscover your library</h2>
        <p>No overlooked pick right now. Scan more games or explore the mood and time filters below.</p>
        <p>We leave out today's Spotlight, recent sessions, running games and titles you've hidden or finished.</p>
      </section>
    ) : null;
  return (
    <SpotlightDetails
      key={DailySpotlightService.getKey(game)}
      game={game}
      day={day}
      rediscovery={rediscovery}
      reason={reason}
      onLaunchGame={onLaunchGame}
      library={library}
    />
  );
}

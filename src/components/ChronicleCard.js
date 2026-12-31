import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BookOpen, ChevronDown, ChevronLeft, ChevronRight, Download, Feather, ScrollText, X } from 'lucide-react';
import SessionRepository from '../services/SessionRepository';
import StorageService from '../services/StorageService';
import { buildChronicle } from '../services/ChronicleService';
import CurrentEraService from '../services/CurrentEraService';
import PeriodChampionService from '../services/PeriodChampionService';
import PersonaHistoryService from '../services/PersonaHistoryService';
import GamingPersonaService from '../services/GamingPersonaService';
import GameCapturesService from '../services/GameCapturesService';
import MilestoneService from '../services/MilestoneService';
import BadgeService from '../services/BadgeService';
import { LocalShareService } from '../services/LocalShareService';
import { resolveGameArtworkBundle, getGameArtworkPlaceholder } from '../services/GameArtworkService';
import { getPersonaVisual } from './personaVisuals';
import { formatPlaytime } from '../utils/formatPlaytime';
import { displayGameTitle } from '../utils/gameTitle';
import LazyImage from './LazyImage';
import './ChronicleCard.css';

const formatFooterDate = (ms) => {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return null;
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
};

const formatReceiptDate = (ms) => {
  const date = new Date(ms);
  if (!Number.isFinite(date.getTime())) return 'Undated session';
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

const monthKeyOf = (ms) => {
  const date = new Date(ms);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
};

const ROMAN_TABLE = [
  [1000, 'M'],
  [900, 'CM'],
  [500, 'D'],
  [400, 'CD'],
  [100, 'C'],
  [90, 'XC'],
  [50, 'L'],
  [40, 'XL'],
  [10, 'X'],
  [9, 'IX'],
  [5, 'V'],
  [4, 'IV'],
  [1, 'I'],
];
const toRoman = (num) => {
  let value = Math.max(1, Math.floor(num) || 0);
  return ROMAN_TABLE.reduce((out, [amount, glyph]) => {
    let rest = out;
    while (value >= amount) {
      rest += glyph;
      value -= amount;
    }
    return rest;
  }, '');
};

const useProtagonist = () =>
  useMemo(() => {
    try {
      const identity = GamingPersonaService.getPublicIdentity();
      const primary = identity?.primary;
      if (!identity?.label || !primary || identity?.confidence === 'low') {
        return { label: 'the player', visual: null };
      }
      return {
        label: identity.label,
        visual: getPersonaVisual(primary.theme?.id, primary.id),
      };
    } catch {
      return { label: 'the player', visual: null };
    }
  }, []);

const findChapterCapture = (chapter, names, capturesByGame) => {
  for (const name of names.filter(Boolean)) {
    const captures = capturesByGame.get(name) || [];
    const inMonth = captures
      .filter((capture) => monthKeyOf(capture.capturedAt) === chapter.key)
      .sort((a, b) => b.capturedAt - a.capturedAt);
    if (inMonth.length > 0) return { capture: inMonth[0], gameName: name };
  }
  return null;
};

const ChronicleChapter = ({
  chapter,
  previousChapter,
  libraryByName,
  capturesByGame,
  expanded,
  onToggle,
  paged = false,
}) => {
  const dominantName = chapter.dominantGame?.name;
  const repeatsPrevious =
    dominantName && previousChapter?.dominantGame?.name?.toLowerCase() === dominantName.toLowerCase();
  const alternateName = repeatsPrevious ? chapter.month.topGames?.[1]?.name : null;
  const visualName = alternateName || dominantName;
  const captureMatch = findChapterCapture(chapter, [visualName, dominantName], capturesByGame);
  const capture = captureMatch?.capture || null;
  const [captureSrc, setCaptureSrc] = useState(null);
  const [sharing, setSharing] = useState(false);
  const [shareState, setShareState] = useState('idle');
  const shareCardRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    setCaptureSrc(null);
    if (!capture) return undefined;
    const resolve =
      capture.kind === 'image'
        ? GameCapturesService.readImageDataUrl(capture)
        : GameCapturesService.getClipPosterFrame(capture, { maxWidth: 1400 });
    resolve.then((dataUrl) => {
      if (!cancelled && dataUrl) setCaptureSrc(dataUrl);
    });
    return () => {
      cancelled = true;
    };
  }, [capture]);

  const game = visualName ? libraryByName.get(visualName.toLowerCase()) : null;
  const stub = visualName ? { name: visualName, platform: game?.platform } : null;
  const bundle = resolveGameArtworkBundle(game || stub, { surface: 'hero', fallbackSurface: 'portrait' });
  const placeholder = bundle.placeholder || (stub ? getGameArtworkPlaceholder({ game: stub, surface: 'hero' }) : null);
  const visualSrc = captureSrc || bundle.artwork;
  const visualGameName = captureMatch?.gameName || visualName;

  useEffect(() => {
    if (!sharing) return undefined;
    const timer = setTimeout(async () => {
      try {
        if (!shareCardRef.current) throw new Error('Share card is not mounted');
        const html2canvas = (await import('html2canvas')).default;
        const canvas = await html2canvas(shareCardRef.current, {
          scale: 2,
          backgroundColor: '#0b0b10',
          useCORS: true,
          logging: false,
        });
        const fileName = `chronicle-${chapter.key}.png`;
        const result = await LocalShareService.downloadImageFromCanvas(canvas, fileName);
        setShareState(result?.success ? 'saved' : 'error');
      } catch {
        setShareState('error');
      } finally {
        setSharing(false);
      }
    }, 80);
    return () => clearTimeout(timer);
  }, [sharing, chapter.key]);

  const receipts = chapter.month.receipts || [];
  const share = chapter.dominantGame?.share;
  const lastIndex = chapter.paragraphs.length - 1;
  const isOpen = paged || expanded;

  const heading = (
    <span className="chronicle-chapter-heading">
      <span className="chronicle-chapter-title">{chapter.title}</span>
      <span className="chronicle-chapter-dates">{chapter.subtitle}</span>
    </span>
  );

  return (
    <section
      id={`chronicle-chapter-${chapter.key}`}
      className={`chronicle-chapter${chapter.isCurrent ? ' is-current' : ''}${isOpen ? ' is-expanded' : ''}${paged ? ' is-paged' : ''}`}
      aria-label={chapter.title}
    >
      <div className={`chronicle-chapter-visual${visualSrc ? ' has-artwork' : ''}`}>
        {paged ? (
          <div className="chronicle-chapter-head is-static">{heading}</div>
        ) : (
          <button
            type="button"
            className="chronicle-chapter-head"
            onClick={onToggle}
            aria-expanded={expanded}
            aria-controls={`chronicle-pages-${chapter.key}`}
          >
            {heading}
            <ChevronDown size={17} className="chronicle-chapter-chevron" aria-hidden="true" />
          </button>
        )}
        {visualSrc && (
          <figure className="chronicle-chapter-art">
            <LazyImage
              src={visualSrc}
              alt={`${visualGameName ? displayGameTitle(visualGameName) : 'Game'} chapter artwork`}
              placeholder={placeholder}
              fallbackSrc={bundle.fallbackSrc}
              gameName={visualGameName}
              platform={game?.platform}
              className="chronicle-banner-img"
            />
            <figcaption className="chronicle-artwork-credit">
              {captureSrc
                ? `Your capture · ${displayGameTitle(captureMatch.gameName)}`
                : displayGameTitle(visualGameName)}
            </figcaption>
          </figure>
        )}
      </div>

      {isOpen && (
        <div id={`chronicle-pages-${chapter.key}`} className="chronicle-chapter-pages">
          <div className="chronicle-prose-block">
            {chapter.paragraphs.map((text, index) => (
              <p
                key={index}
                className={`chronicle-prose${chapter.isCurrent && index === lastIndex ? ' chronicle-still-writing' : ''}`}
              >
                {text}
                {chapter.isCurrent && index === lastIndex && (
                  <span className="chronicle-writing-dots" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                  </span>
                )}
              </p>
            ))}
          </div>

          {chapter.journalEntries?.length > 0 && (
            <div className="chronicle-journal-entries">
              {chapter.journalEntries.map((entry) => (
                <blockquote className="chronicle-journal-entry" key={`${entry.at}-${entry.name}`}>
                  <p>“{entry.text}”</p>
                  <cite>
                    — you, {formatFooterDate(entry.at)} · {entry.displayName}
                  </cite>
                </blockquote>
              ))}
            </div>
          )}

          <div className="chronicle-margin-notes">
            {Number.isFinite(chapter.month.minutes) && chapter.month.minutes > 0 && (
              <span className="chronicle-note">
                <strong>{formatPlaytime(chapter.month.minutes)}</strong> played
              </span>
            )}
            <span className="chronicle-note">
              <strong>{chapter.month.sessions}</strong> session{chapter.month.sessions === 1 ? '' : 's'}
            </span>
            {chapter.month.varietyCount > 0 && (
              <span className="chronicle-note">
                <strong>{chapter.month.varietyCount}</strong> game{chapter.month.varietyCount === 1 ? '' : 's'}
              </span>
            )}
            {Number.isFinite(share) && share > 0 && (
              <span className="chronicle-note">
                <strong>{Math.round(share * 100)}%</strong>{' '}
                {chapter.dominantGame.displayName || chapter.dominantGame.name}
              </span>
            )}
          </div>

          <div className="chronicle-chapter-actions">
            {receipts.length > 0 && (
              <details className="chronicle-receipts">
                <summary>
                  <ScrollText size={13} aria-hidden="true" /> Receipts · {receipts.length} recorded session
                  {receipts.length === 1 ? '' : 's'}
                </summary>
                <ol className="chronicle-receipt-list">
                  {receipts.map((receipt, index) => (
                    <li key={`${receipt.startMs}-${receipt.gameName}-${index}`}>
                      <span className="chronicle-receipt-date">{formatReceiptDate(receipt.startMs)}</span>
                      <span className="chronicle-receipt-game">
                        {receipt.displayName || receipt.gameName || 'Untracked game'}
                      </span>
                      <strong>{formatPlaytime(receipt.minutes)}</strong>
                    </li>
                  ))}
                </ol>
              </details>
            )}
            <button
              type="button"
              className="chronicle-share-button"
              onClick={() => {
                setShareState('idle');
                setSharing(true);
              }}
              disabled={sharing}
            >
              <Download size={14} aria-hidden="true" />
              {sharing
                ? 'Rendering…'
                : shareState === 'saved'
                  ? 'Saved'
                  : shareState === 'error'
                    ? 'Try again'
                    : 'Share chapter'}
            </button>
          </div>
        </div>
      )}

      {sharing && (
        <div className="chronicle-share-stage" aria-hidden="true">
          <div ref={shareCardRef} className="chronicle-share-card">
            <div className="chronicle-share-kicker">YOUR CHRONICLE · {chapter.subtitle}</div>
            <h3>{chapter.title}</h3>
            {visualSrc && <img src={visualSrc} alt="" className="chronicle-share-artwork" />}
            <div className="chronicle-share-prose">
              {chapter.paragraphs.slice(0, 2).map((text, index) => (
                <p key={index}>{text}</p>
              ))}
              {chapter.journalEntries?.[0] && (
                <p className="chronicle-share-journal">“{chapter.journalEntries[0].text}”</p>
              )}
            </div>
            <div className="chronicle-share-stats">
              <strong>{formatPlaytime(chapter.month.minutes)}</strong>
              <span>
                {chapter.month.sessions} session{chapter.month.sessions === 1 ? '' : 's'}
              </span>
              <span>
                {chapter.month.varietyCount} game{chapter.month.varietyCount === 1 ? '' : 's'}
              </span>
            </div>
            <div className="chronicle-share-watermark">GamePilot · your gaming biography</div>
          </div>
        </div>
      )}
    </section>
  );
};

const DISMISSED_VOLUMES_KEY = 'chronicleVolumesDismissedV1';

// One book spine on the shelf — tinted by the volume's dominant game art.
const ChronicleSpine = ({ volume, libraryByName, onOpen }) => {
  const dominantName = volume.dominantGame?.name;
  const game = dominantName ? libraryByName.get(dominantName.toLowerCase()) : null;
  const stub = dominantName ? { name: dominantName, platform: game?.platform } : null;
  const bundle = resolveGameArtworkBundle(game || stub, { surface: 'hero' });
  const placeholder = bundle.placeholder || (stub ? getGameArtworkPlaceholder({ game: stub, surface: 'hero' }) : null);
  const summary = [
    Number.isFinite(volume.minutes) && volume.minutes > 0 ? formatPlaytime(volume.minutes) : null,
    volume.gameCount > 0 ? `${volume.gameCount} game${volume.gameCount === 1 ? '' : 's'}` : null,
    volume.dominantGame?.displayName || volume.dominantGame?.name || null,
  ]
    .filter(Boolean)
    .join(' · ');

  return (
    <button
      type="button"
      className={`chronicle-spine${volume.isCurrent ? ' is-current' : ''}${volume.isComplete ? ' is-complete' : ''}`}
      onClick={onOpen}
      aria-label={`Open Volume ${toRoman(volume.volumeNumber)}, ${volume.year}`}
    >
      {bundle.artwork && (
        <LazyImage
          src={bundle.artwork}
          alt=""
          placeholder={placeholder}
          fallbackSrc={bundle.fallbackSrc}
          gameName={dominantName}
          platform={game?.platform}
          className="chronicle-spine-img"
        />
      )}
      <span className="chronicle-spine-body">
        <span className="chronicle-spine-year">{volume.year}</span>
        <span className="chronicle-spine-volume">Volume {toRoman(volume.volumeNumber)}</span>
        <span className="chronicle-spine-summary">{summary}</span>
      </span>
    </button>
  );
};

const ChronicleCard = ({ library = [], username = '' }) => {
  const sessions = useMemo(() => SessionRepository.getSessionHistory(), []);
  const [allCaptures, setAllCaptures] = useState([]);
  const [milestones, setMilestones] = useState([]);
  const [badgeEvents, setBadgeEvents] = useState([]);
  const chronicle = useMemo(() => {
    try {
      const eraHistory = CurrentEraService.getCurrentEra()?.history || [];
      const champions = {
        month: PeriodChampionService.getLockedChampions('month', { library }),
        week: PeriodChampionService.getLockedChampions('week', { library }),
      };
      const personaHistory = PersonaHistoryService.getHistory();
      return buildChronicle(sessions, library, {
        eraHistory,
        champions,
        personaHistory,
        captures: allCaptures,
        milestones,
        badgeEvents,
      });
    } catch {
      return null;
    }
  }, [sessions, library, allCaptures, milestones, badgeEvents]);
  const protagonist = useProtagonist();
  const [capturesByGame, setCapturesByGame] = useState(() => new Map());

  // Calendar-year volumes: multiple years render as a bookshelf; one year
  // keeps the flat contents list. `activeVolumeYear` scopes the open book.
  const volumes = useMemo(() => chronicle?.volumes || [], [chronicle]);
  const multiVolume = volumes.length > 1;
  const [activeVolumeYear, setActiveVolumeYear] = useState(null);
  const [dismissedVolumeYears, setDismissedVolumeYears] = useState(() => {
    try {
      const stored = StorageService.get(DISMISSED_VOLUMES_KEY, []);
      return Array.isArray(stored) ? stored : [];
    } catch {
      return [];
    }
  });
  const visibleVolume = multiVolume ? volumes.find((volume) => volume.year === activeVolumeYear) : volumes[0];
  const visibleChapters = useMemo(() => visibleVolume?.chapters || [], [visibleVolume]);

  // Book paging: null = the cover (title + contents/shelf); otherwise one leaf
  // at a time — prologue first (Volume I only), then each month's chapter.
  const pages = useMemo(() => {
    const list = [];
    const includePrologue = chronicle?.prologue?.exists && (!multiVolume || visibleVolume?.volumeNumber === 1);
    if (includePrologue) list.push({ type: 'prologue', key: 'prologue', folio: 'Prologue' });
    visibleChapters.forEach((chapter, index) =>
      list.push({ type: 'chapter', key: chapter.key, chapter, index, folio: `Chapter ${toRoman(index + 1)}` })
    );
    return list;
  }, [chronicle, multiVolume, visibleVolume, visibleChapters]);
  const [pageIndex, setPageIndex] = useState(null);
  const [turnDir, setTurnDir] = useState('next');
  const activeChapterIndex = pages.findIndex((page) => page.type === 'chapter' && page.chapter.isCurrent);
  const continuePageIndex =
    visibleChapters.length <= 1 ? 0 : activeChapterIndex >= 0 ? activeChapterIndex : pages.length - 1;

  const openBook = (index) => {
    setTurnDir('next');
    setPageIndex(typeof index === 'number' ? index : continuePageIndex);
  };
  const openVolume = (year) => {
    setActiveVolumeYear(year);
    setTurnDir('next');
    setPageIndex(0);
  };
  const turnPage = (delta) => {
    setPageIndex((current) => {
      const next = current + delta;
      if (current === null || next < 0 || next >= pages.length) return current;
      setTurnDir(delta > 0 ? 'next' : 'prev');
      return next;
    });
  };
  const closeBook = () => {
    setPageIndex(null);
    setActiveVolumeYear(null);
  };

  useEffect(() => {
    if (pageIndex === null) return undefined;
    const onKey = (event) => {
      if (event.key === 'ArrowRight') turnPage(1);
      else if (event.key === 'ArrowLeft') turnPage(-1);
      else if (event.key === 'Escape') setPageIndex(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex, pages.length]);

  useEffect(() => {
    let cancelled = false;
    GameCapturesService.getAttribution({ library })
      .then((result) => {
        if (cancelled) return;
        setCapturesByGame(result?.byGame || new Map());
        setAllCaptures(Array.isArray(result?.captures) ? result.captures : []);
      })
      .catch(() => {
        if (!cancelled) {
          setCapturesByGame(new Map());
          setAllCaptures([]);
        }
      });
    try {
      setMilestones(MilestoneService.getRecent({ games: library, limit: 500 }));
      setBadgeEvents(BadgeService.getAllEarned({ limit: 500 }));
    } catch {
      setMilestones([]);
      setBadgeEvents([]);
    }
    return () => {
      cancelled = true;
    };
  }, [library]);

  const libraryByName = useMemo(() => {
    const map = new Map();
    (Array.isArray(library) ? library : []).forEach((game) => {
      const key = String(game?.name || '')
        .trim()
        .toLowerCase();
      if (key && !map.has(key)) map.set(key, game);
    });
    return map;
  }, [library]);

  if (!chronicle) return null;

  const { facts, prologue, chapters } = chronicle;
  const isEmpty = !prologue?.exists && chapters.length === 0;
  const ProtagonistIcon = protagonist.visual?.icon || Feather;
  const protagonistAccent = protagonist.visual?.accent;
  const firstYear = facts.firstSession?.startedAt ? new Date(facts.firstSession.startedAt).getFullYear() : null;
  const lastYear = facts.lastSessionAt ? new Date(facts.lastSessionAt).getFullYear() : null;
  const volumeLabel = multiVolume
    ? `Volumes I–${toRoman(volumes.length)} · ${firstYear ?? '?'}${lastYear && lastYear !== firstYear ? `–${lastYear}` : ''}`
    : firstYear
      ? `Volume ${visibleVolume ? toRoman(visibleVolume.volumeNumber) : 'I'} · ${firstYear}${lastYear && lastYear !== firstYear ? `–${lastYear}` : ''}`
      : 'Volume I';

  // A sealed volume (any year before the current one) gets a one-time "your
  // {year} volume is complete" banner until dismissed per year.
  const bannerVolume = volumes
    .filter((volume) => volume.isComplete && !dismissedVolumeYears.includes(volume.year))
    .sort((a, b) => b.year - a.year)[0];
  const dismissVolumeBanner = (year) => {
    const next = [...dismissedVolumeYears, year];
    setDismissedVolumeYears(next);
    try {
      StorageService.set(DISMISSED_VOLUMES_KEY, next);
    } catch {
      /* dismissal is best-effort */
    }
  };

  const currentPage = pageIndex !== null ? pages[pageIndex] : null;
  const folioOf = (page) => (page?.type === 'prologue' ? 'Prologue' : page ? `Chapter ${toRoman(page.index + 1)}` : '');

  return (
    <div className="result-card identity-card chronicle-card">
      <header className="chronicle-header chronicle-title-page">
        <div className="chronicle-title-row">
          <BookOpen size={18} aria-hidden="true" />
          <span className="chronicle-kicker">Your Chronicle</span>
        </div>
        <h3 className="chronicle-book-title">The Gaming Life of {username || 'the Player'}</h3>
        <p className="chronicle-subtitle">{volumeLabel} · the story so far</p>
        <p className="chronicle-protagonist">
          <ProtagonistIcon
            size={13}
            aria-hidden="true"
            style={protagonistAccent ? { color: protagonistAccent } : undefined}
          />
          <span>
            starring <strong>{protagonist.label}</strong>
          </span>
        </p>
        {facts.totalSessions > 0 && (
          <p className="chronicle-title-evidence">
            {facts.totalSessions} recorded session{facts.totalSessions === 1 ? '' : 's'} ·{' '}
            {formatPlaytime(facts.totalMinutes)} · {facts.gameCount} game
            {facts.gameCount === 1 ? '' : 's'}
          </p>
        )}
      </header>

      {isEmpty && (
        <p className="chronicle-empty">The chronicle has not begun — play something and it will start writing.</p>
      )}

      {!isEmpty && currentPage === null && bannerVolume && (
        <div className="chronicle-volume-banner" role="status">
          <div className="chronicle-volume-banner-text">
            <strong>Your {bannerVolume.year} volume is complete.</strong>
            <span>
              {[
                Number.isFinite(bannerVolume.minutes) && bannerVolume.minutes > 0
                  ? formatPlaytime(bannerVolume.minutes)
                  : null,
                bannerVolume.gameCount > 0 ? `${bannerVolume.gameCount} games` : null,
                bannerVolume.dominantGame?.displayName || bannerVolume.dominantGame?.name || null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </div>
          <div className="chronicle-volume-banner-actions">
            <button
              type="button"
              className="chronicle-volume-banner-read"
              onClick={() => openVolume(bannerVolume.year)}
            >
              Read it
            </button>
            <button
              type="button"
              className="chronicle-volume-banner-dismiss"
              onClick={() => dismissVolumeBanner(bannerVolume.year)}
              aria-label={`Dismiss ${bannerVolume.year} volume notice`}
            >
              <X size={14} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {!isEmpty && currentPage === null && multiVolume && !activeVolumeYear && (
        <div className="chronicle-shelf" aria-label="Chronicle volumes">
          <span className="chronicle-contents-label">The bookshelf</span>
          <div className="chronicle-shelf-row">
            {volumes.map((volume) => (
              <ChronicleSpine
                key={volume.year}
                volume={volume}
                libraryByName={libraryByName}
                onOpen={() => openVolume(volume.year)}
              />
            ))}
          </div>
        </div>
      )}

      {!isEmpty && currentPage === null && !(multiVolume && !activeVolumeYear) && (
        <nav className="chronicle-contents" aria-label="Chronicle contents">
          <span className="chronicle-contents-label">
            Contents
            {visibleVolume && multiVolume
              ? ` · Volume ${toRoman(visibleVolume.volumeNumber)} · ${visibleVolume.year}`
              : ''}
          </span>
          <div className="chronicle-contents-list">
            {pages.map((page, index) => (
              <button type="button" key={page.key} onClick={() => openBook(index)}>
                {page.type === 'prologue' ? 'Prologue' : page.chapter.title}
              </button>
            ))}
          </div>
          {pages.length > 0 && (
            <button type="button" className="chronicle-open-book" onClick={() => openBook()}>
              {visibleChapters.length > 1 ? 'Continue the story' : 'Open the book'}
            </button>
          )}
        </nav>
      )}

      {currentPage && (
        <div
          className="chronicle-book"
          aria-label={`${folioOf(currentPage)} — page ${pageIndex + 1} of ${pages.length}`}
        >
          <div className="chronicle-book-topbar">
            <button type="button" className="chronicle-book-back" onClick={closeBook}>
              ‹ Contents
            </button>
            <span className="chronicle-folio">
              {multiVolume && visibleVolume ? `Vol. ${toRoman(visibleVolume.volumeNumber)} · ` : ''}
              {folioOf(currentPage)}
            </span>
            <span className="chronicle-page-num">
              {pageIndex + 1} / {pages.length}
            </span>
          </div>
          <div key={currentPage.key} className={`chronicle-book-page turn-${turnDir}`}>
            {currentPage.type === 'prologue' ? (
              <section id="chronicle-prologue" className="chronicle-prologue" aria-label="Prologue">
                <h4 className="chronicle-prologue-heading">Prologue · Before the Chronicle</h4>
                <p className="chronicle-prose">{prologue.text}</p>
                <p className="chronicle-caption">reconstructed from launcher records</p>
              </section>
            ) : (
              <ChronicleChapter
                chapter={currentPage.chapter}
                previousChapter={currentPage.index > 0 ? visibleChapters[currentPage.index - 1] : null}
                libraryByName={libraryByName}
                capturesByGame={capturesByGame}
                paged
              />
            )}
          </div>
          <div className="chronicle-book-nav">
            <button
              type="button"
              className="chronicle-turn"
              onClick={() => turnPage(-1)}
              disabled={pageIndex === 0}
              aria-label="Previous page"
            >
              <ChevronLeft size={15} aria-hidden="true" /> Previous
            </button>
            <button
              type="button"
              className="chronicle-turn"
              onClick={() => turnPage(1)}
              disabled={pageIndex >= pages.length - 1}
              aria-label="Next page"
            >
              Next <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>
        </div>
      )}

      {facts?.totalSessions > 0 && (
        <footer className="chronicle-footer">
          Written from {facts.totalSessions} session{facts.totalSessions === 1 ? '' : 's'} recorded locally
          {facts.firstSession?.startedAt && facts.lastSessionAt
            ? ` between ${formatFooterDate(facts.firstSession.startedAt)} and ${formatFooterDate(facts.lastSessionAt)}`
            : ''}
          . Imported totals are marked as reconstructions.
        </footer>
      )}
    </div>
  );
};

export default ChronicleCard;

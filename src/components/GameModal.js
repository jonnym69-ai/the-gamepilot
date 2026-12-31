import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  X,
  Star,
  Calendar,
  Play,
  ExternalLink,
  Heart,
  Pin,
  Trash2,
  Globe,
  Trophy,
  Sparkles,
  Upload,
  Wrench,
  Pencil,
  MoreHorizontal,
  Send,
  Repeat,
  Plus,
  Flag,
  Medal,
} from 'lucide-react';
import { LaunchSourceMenu } from './LaunchSourceMenu';
import { formatPrice, parseSteamPrice, storePurchasePrice, getCurrentCurrency } from '../CurrencyConverter';
import { openExternalUrl } from '../services/ElectronBridge';
import { getSteamAppId, getSteamStoreDetails } from '../services/SteamStoreService';
import { LocalShareService } from '../services/LocalShareService';
import ProfileService from '../services/ProfileService';
import { GameCurationService } from '../services/GameCurationService';
import { GameRatingService } from '../services/GameRatingService';
import { PlaytimeAutoLogger } from '../services/PlaytimeAutoLogger';
import PlaythroughService from '../services/PlaythroughService';
import MilestoneService, { getMilestoneType } from '../services/MilestoneService';
import BadgeService from '../services/BadgeService';
import HowLongToBeatService from '../services/HowLongToBeatService';
import { RecommendationEngine } from '../services/RecommendationEngine';
import { UserBehaviorProfile } from '../services/UserBehaviorProfile';
import { getGameArtworkPlaceholder, resolveGameArtwork, fileToCoverDataUri } from '../services/GameArtworkService';
import { MOODS, getMoodForGame, getResolvedMood } from '../constants/GenresMoods';
import { getLibraryRank, isTopShelfRank } from '../services/gameClassification';
import SessionRepository from '../services/SessionRepository';
import { getGameSessionContext } from '../services/GameSessionContext';
import stripHtml from '../utils/stripHtml';
import LazyImage from './LazyImage';
import { GameShareCard, buildGameShareCaption, buildGameShareData } from './GameShareCard';
import { SessionLaunchShareCard } from './SessionLaunchShareCard';
import { ShareMenu } from './ShareMenu';
import LibrariansNotes from './LibrariansNotes';
import EditGameModal from './EditGameModal';
import SaveBackupPanel from './SaveBackupPanel';
import SteamSnapshot from './SteamSnapshot';
import PatchNewsPanel from './PatchNewsPanel';
import YouTubeVideosPanel from './YouTubeVideosPanel';
import GameTrailersRow from './GameTrailersRow';
import LocalScreenshotsRow from './LocalScreenshotsRow';
import GameCapturesRow from './GameCapturesRow';
import GameCapturesService from '../services/GameCapturesService';
import PostComposerModal from './PostComposerModal';
import GameMemoirPanel from './GameMemoirPanel';
import FriendsPlayedPanel from './FriendsPlayedPanel';
import RecommendationPreferenceControl from './RecommendationPreferenceControl';
import UninstallModal from './UninstallModal';
import useInterfacePreferences from '../hooks/useInterfacePreferences';
import { useToast } from './Toast';
import './GameModal.css';

const COVER_SEARCH_LINKS = (gameName) => [
  {
    id: 'steamgriddb',
    label: 'SteamGridDB',
    url: `https://www.steamgriddb.com/search/grids/${encodeURIComponent(gameName)}`,
  },
  {
    id: 'steam',
    label: 'Steam Store',
    url: `https://store.steampowered.com/search/?term=${encodeURIComponent(gameName)}`,
  },
  {
    id: 'google',
    label: 'Google Images',
    url: `https://www.google.com/search?tbm=isch&q=${encodeURIComponent(`${gameName} game cover art`)}`,
  },
];

const REPLAY_INTENT_OPTIONS = ['none', 'soon', 'active', 'finished', 'endless'];

const RATING_PRESETS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
const RATING_TAG_SUGGESTIONS = GameRatingService.getDefaultTags();

const formatRunMinutes = (minutes) => {
  const total = Math.max(0, Number(minutes) || 0);
  if (total <= 0) return '0m';
  if (total < 60) return `${Math.round(total)}m`;
  const hours = total / 60;
  return `${hours >= 10 ? Math.round(hours) : hours.toFixed(1)}h`;
};

const hoursToMinutes = (value) => {
  const hours = Number(value);
  return Number.isFinite(hours) && hours > 0 ? Math.round(hours * 60) : 0;
};

const RUN_END_STATUSES = [
  { value: 'completed', label: 'Completed' },
  { value: 'beaten', label: 'Beaten' },
  { value: 'shelved', label: 'Shelved' },
  { value: 'abandoned', label: 'Abandoned' },
];

const RUN_PLATFORM_OPTIONS = ['PC', 'Steam', 'Epic', 'GOG', 'Xbox', 'PlayStation', 'Switch', 'Other'];

const getRatingLabel = (value) => {
  if (!value) return 'Not rated yet';
  if (value >= 9) return 'All-time favourite';
  if (value >= 8) return 'Excellent';
  if (value >= 7) return 'Great';
  if (value >= 6) return 'Good';
  if (value >= 5) return 'Mixed';
  if (value >= 3) return 'Not for me';
  return 'Avoid';
};

const GameModal = ({
  game,
  library = [],
  isOpen,
  onClose,
  onLaunch,
  onSelectGame,
  onToggleFavorite,
  isFavorite = false,
  onTogglePin,
  onUpdatePrice,
  onUpdateRating,
  onUpdateCollections,
  onToggleHidden,
  onUpdateCompletion,
  onUpdateNotes,
  onUpdateCoverArt,
  onUpdateMood,
  onAddSessionNote,
  onTogglePlayedElsewhere,
  onUpdateMetadata,
  onPlaythroughsChanged,
}) => {
  const { success: toastSuccess, error: toastError } = useToast();
  const [gameDetails, setGameDetails] = useState(null);
  const [loading, setLoading] = useState(false);
  const [detailsError, setDetailsError] = useState('');
  const [detailsRetry, setDetailsRetry] = useState(0);
  const steamAppid = getSteamAppId(game);
  const priceCallbackRef = useRef(onUpdatePrice);
  useEffect(() => {
    priceCallbackRef.current = onUpdatePrice;
  }, [onUpdatePrice]);
  const [screenshots, setScreenshots] = useState([]);
  const [currentScreenshot, setCurrentScreenshot] = useState(0);
  const [showUninstall, setShowUninstall] = useState(false);
  const [showPostComposer, setShowPostComposer] = useState(false);
  const [rating, setRating] = useState(game?.userRating || 0);
  const [replayIntent, setReplayIntent] = useState(game?.replayIntent || 'none');
  const [wouldReplay, setWouldReplay] = useState(null);
  const [tags, setTags] = useState([]);
  const [tagInput, setTagInput] = useState('');
  const [prosLines, setProsLines] = useState([]);
  const [consLines, setConsLines] = useState([]);
  const [reviewNotes, setReviewNotes] = useState('');
  const [saveState, setSaveState] = useState('idle');
  const [selectedControlIndex, setSelectedControlIndex] = useState(0);
  const [collections] = useState(() => GameCurationService.getCollections());
  const [selectedCollections, setSelectedCollections] = useState(game?.userCollections || []);
  const [completionStatus, setCompletionStatus] = useState(game?.completionStatus || 'not-started');
  const [coverArtUrl, setCoverArtUrl] = useState(game?.coverArtOverride || '');
  const [moodOverride, setMoodOverride] = useState(game?.moodOverride || '');
  const [playedElsewhere, setPlayedElsewhere] = useState(Boolean(game?.playedElsewhere));
  const [sessionNoteText, setSessionNoteText] = useState('');
  const [sessionHistory, setSessionHistory] = useState(() => SessionRepository.getSessionHistory());
  const [showEditPanels, setShowEditPanels] = useState(false);
  const [showEditDetails, setShowEditDetails] = useState(false);
  const [overflowOpen, setOverflowOpen] = useState(false);
  const overflowRef = useRef(null);

  // Field notes — the user's own notebook text (librarianNotesV1), kept as a
  // draft so typing doesn't fight the library round-trip.
  const [notesDraft, setNotesDraft] = useState(game?.userNotes || '');
  const [notesDirty, setNotesDirty] = useState(false);

  // Playthroughs — named runs. Sessions opt in via the active run; manual
  // hours/dates cover play that happened outside GamePilot.
  const [playthroughRefresh, setPlaythroughRefresh] = useState(0);
  const [newRunOpen, setNewRunOpen] = useState(false);
  const [newRunName, setNewRunName] = useState('');
  const [newRunPlatform, setNewRunPlatform] = useState('');
  const [newRunManualHours, setNewRunManualHours] = useState('');
  const [newRunStartDate, setNewRunStartDate] = useState('');
  const [newRunEndDate, setNewRunEndDate] = useState('');
  const [newRunNote, setNewRunNote] = useState('');
  const [editingRunId, setEditingRunId] = useState(null);
  const [editRunDraft, setEditRunDraft] = useState(null);
  const [confirmDeleteRunId, setConfirmDeleteRunId] = useState(null);
  const [endStatusByRun, setEndStatusByRun] = useState({});

  // Milestones — user-declared story beats (bosses, choices, endings…).
  const [milestones, setMilestones] = useState([]);
  const [milestoneType, setMilestoneType] = useState('moment');
  const [milestoneText, setMilestoneText] = useState('');
  const [confirmDeleteMilestoneId, setConfirmDeleteMilestoneId] = useState(null);

  useEffect(() => {
    if (!isOpen || !game) return undefined;
    const refresh = () => setSessionHistory(SessionRepository.getSessionHistory());
    refresh();
    const events = ['gamepilot:session-storage-ready', 'gamepilot:session-ended', 'gameSessionEnded'];
    events.forEach((eventName) => window.addEventListener(eventName, refresh));
    return () => events.forEach((eventName) => window.removeEventListener(eventName, refresh));
  }, [isOpen, game]);

  const sessionContext = useMemo(() => getGameSessionContext(game, sessionHistory), [game, sessionHistory]);

  const playthroughView = useMemo(() => {
    const empty = {
      runs: [],
      unassigned: { sessionCount: 0, trackedMinutes: 0 },
      activeRunId: null,
      manualTotalMinutes: 0,
      pendingStoreHours: [],
    };
    if (!game?.name) return empty;
    try {
      const view = PlaythroughService.getGamePlaythroughs(game.name, { sessions: sessionHistory });
      view.pendingStoreHours = PlaythroughService.listPendingStoreHours(game.name);
      return view;
    } catch {
      return empty;
    }
    // playthroughRefresh forces a re-read after local mutations.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.name, sessionHistory, playthroughRefresh]);

  // Keep the notes draft in sync with the library unless the user is editing.
  useEffect(() => {
    if (!notesDirty) setNotesDraft(game?.userNotes || '');
  }, [game?.name, game?.userNotes, notesDirty]);

  const refreshPlaythroughs = useCallback(() => {
    setPlaythroughRefresh((value) => value + 1);
    if (game?.name && typeof onPlaythroughsChanged === 'function') onPlaythroughsChanged(game.name);
  }, [game?.name, onPlaythroughsChanged]);

  const resetNewRunForm = useCallback(() => {
    setNewRunName('');
    setNewRunPlatform('');
    setNewRunManualHours('');
    setNewRunStartDate('');
    setNewRunEndDate('');
    setNewRunNote('');
    setNewRunOpen(false);
  }, []);

  const handleCreateRun = useCallback(() => {
    if (!game?.name) return;
    const name = newRunName.trim() || `Playthrough ${playthroughView.runs.length + 1}`;
    const run = PlaythroughService.createRun(game.name, {
      name,
      platform: newRunPlatform,
      note: newRunNote,
      manual: {
        minutes: hoursToMinutes(newRunManualHours),
        startDate: newRunStartDate || null,
        endDate: newRunEndDate || null,
      },
    });
    resetNewRunForm();
    refreshPlaythroughs();
    if (toastSuccess) toastSuccess(`Playthrough “${run.name}” started — new sessions join it.`);
  }, [
    game?.name,
    newRunName,
    newRunPlatform,
    newRunNote,
    newRunManualHours,
    newRunStartDate,
    newRunEndDate,
    playthroughView.runs.length,
    resetNewRunForm,
    refreshPlaythroughs,
    toastSuccess,
  ]);

  const handleSetActiveRun = useCallback(
    (runId) => {
      if (!game?.name) return;
      if (runId == null) {
        PlaythroughService.setActiveRun(game.name, null);
      } else {
        PlaythroughService.setActiveRun(game.name, runId);
      }
      refreshPlaythroughs();
    },
    [game?.name, refreshPlaythroughs]
  );

  const handleEndRun = useCallback(
    (runId) => {
      if (!game?.name) return;
      const status = endStatusByRun[runId] || 'completed';
      PlaythroughService.endRun(game.name, runId, { status });
      refreshPlaythroughs();
      if (toastSuccess) toastSuccess('Playthrough ended.');
    },
    [game?.name, endStatusByRun, refreshPlaythroughs, toastSuccess]
  );

  const handleDeleteRun = useCallback(
    (runId) => {
      if (!game?.name) return;
      if (confirmDeleteRunId !== runId) {
        setConfirmDeleteRunId(runId);
        return;
      }
      PlaythroughService.deleteRun(game.name, runId);
      setConfirmDeleteRunId(null);
      setEditingRunId(null);
      refreshPlaythroughs();
    },
    [game?.name, confirmDeleteRunId, refreshPlaythroughs]
  );

  const handleReopenRun = useCallback(
    (runId) => {
      if (!game?.name) return;
      PlaythroughService.reopenRun(game.name, runId);
      refreshPlaythroughs();
    },
    [game?.name, refreshPlaythroughs]
  );

  const startEditRun = useCallback((run) => {
    setEditingRunId(run.id);
    setEditRunDraft({
      name: run.name || '',
      platform: run.platform || '',
      manualHours: run.manual?.minutes ? String(run.manual.minutes / 60) : '',
      startDate: run.manual?.startDate || '',
      endDate: run.manual?.endDate || '',
      note: run.note || '',
    });
    setConfirmDeleteRunId(null);
  }, []);

  const saveEditRun = useCallback(() => {
    if (!game?.name || !editingRunId || !editRunDraft) return;
    PlaythroughService.updateRun(game.name, editingRunId, {
      name: editRunDraft.name,
      platform: editRunDraft.platform,
      note: editRunDraft.note,
      manual: {
        minutes: hoursToMinutes(editRunDraft.manualHours),
        startDate: editRunDraft.startDate || null,
        endDate: editRunDraft.endDate || null,
      },
    });
    setEditingRunId(null);
    setEditRunDraft(null);
    refreshPlaythroughs();
    if (toastSuccess) toastSuccess('Playthrough updated.');
  }, [game?.name, editingRunId, editRunDraft, refreshPlaythroughs, toastSuccess]);

  // Store-reported hours that lost the cross-store max() merge become their
  // own ended run — "Steam 90h + Xbox 24h" — or can be dismissed.
  const handleAddStoreHoursAsRun = useCallback(
    (entry) => {
      if (!game?.name || !entry) return;
      const run = PlaythroughService.createRun(game.name, {
        name: `${entry.platform} playthrough`,
        platform: entry.platform,
        note: `Hours reported by ${entry.platform}${entry.lastPlayed ? ` — last played ${new Date(entry.lastPlayed).toLocaleDateString()}` : ''}.`,
        manual: { minutes: entry.minutes },
        activate: false,
      });
      PlaythroughService.endRun(game.name, run.id, { status: 'completed' });
      PlaythroughService.consumeStoreHours(game.name, { platform: entry.platform, appid: entry.appid }, run.id);
      refreshPlaythroughs();
      if (toastSuccess) toastSuccess(`${entry.platform} hours saved as a playthrough.`);
    },
    [game?.name, refreshPlaythroughs, toastSuccess]
  );

  const handleDismissStoreHours = useCallback(
    (entry) => {
      if (!game?.name || !entry) return;
      PlaythroughService.consumeStoreHours(game.name, { platform: entry.platform, appid: entry.appid });
      refreshPlaythroughs();
    },
    [game?.name, refreshPlaythroughs]
  );

  const handleSaveNotes = useCallback(() => {
    if (!game?.name || typeof onUpdateNotes !== 'function') return;
    onUpdateNotes(game.name, notesDraft);
    setNotesDirty(false);
    if (toastSuccess) toastSuccess('Field notes saved.');
  }, [game?.name, onUpdateNotes, notesDraft, toastSuccess]);

  const handleFileCaptureToNotes = useCallback(
    (capture) => {
      if (!game?.name || typeof onUpdateNotes !== 'function') return;
      const label = capture?.name || 'capture';
      const stamp = capture?.capturedAt
        ? new Date(capture.capturedAt).toLocaleDateString()
        : new Date().toLocaleDateString();
      const line = `- ${label} (captured ${stamp})`;
      // notesDraft may hold unsaved edits — file on top of them so nothing is lost.
      const base = (notesDraft || game?.userNotes || '').trim();
      onUpdateNotes(game.name, base ? `${base}\n${line}` : line);
      setNotesDraft((current) => {
        const existing = (current || '').trim();
        return existing ? `${existing}\n${line}` : line;
      });
      setNotesDirty(false);
      if (toastSuccess) toastSuccess('Capture filed to field notes.');
    },
    [game?.name, game?.userNotes, notesDraft, onUpdateNotes, toastSuccess]
  );

  // Milestones reload when the game changes or after a mutation.
  useEffect(() => {
    setMilestones(game?.name ? MilestoneService.list(game.name) : []);
    setMilestoneText('');
    setConfirmDeleteMilestoneId(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [game?.name]);

  const handleAddMilestone = useCallback(() => {
    if (!game?.name || !milestoneText.trim()) return;
    const activeRun = PlaythroughService.getActiveRun(game.name);
    MilestoneService.add(game.name, {
      type: milestoneType,
      text: milestoneText,
      playthroughId: activeRun?.id || null,
      playthroughName: activeRun?.name || null,
    });
    setMilestoneText('');
    setMilestones(MilestoneService.list(game.name));
    if (toastSuccess) toastSuccess('Milestone logged.');
  }, [game?.name, milestoneType, milestoneText, toastSuccess]);

  const handleDeleteMilestone = useCallback(
    (milestoneId) => {
      if (!game?.name) return;
      if (confirmDeleteMilestoneId !== milestoneId) {
        setConfirmDeleteMilestoneId(milestoneId);
        return;
      }
      MilestoneService.remove(game.name, milestoneId);
      setConfirmDeleteMilestoneId(null);
      setMilestones(MilestoneService.list(game.name));
    },
    [game?.name, confirmDeleteMilestoneId]
  );
  const fetchedGameId = React.useRef(null);
  const modalBodyRef = useRef(null);
  const shareCardRef = useRef(null);
  const sessionLaunchCardRef = useRef(null);
  const [isCapturing, setIsCapturing] = useState(false);
  const interfacePrefs = useInterfacePreferences();

  const gameStats = useMemo(() => {
    if (!game?.name) return {};
    return PlaytimeAutoLogger.getGameStats(game.name);
  }, [game?.name]);

  const similarRecommendations = useMemo(
    () => RecommendationEngine.getSimilarToGame(Array.isArray(library) ? library : [], game, 6),
    [library, game]
  );

  const isPinned = useMemo(() => {
    const key = String(game?.appid || game?.name || '');
    return (interfacePrefs.pinnedGameIds || []).map(String).includes(key);
  }, [interfacePrefs.pinnedGameIds, game]);

  const libraryRank = useMemo(() => getLibraryRank(game, library), [game, library]);

  // HLTB completion check — if the user has played more than the HLTB main
  // story time but hasn't marked the game as beaten/completed, show a prompt.
  const hltbCompletionPrompt = useMemo(() => {
    if (!game) return null;
    const entry = HowLongToBeatService.getCached(game);
    if (!entry || !entry.found || !entry.mainHours || entry.mainHours <= 0) return null;
    const playedHours = (Number(game.time_played) || 0) / 60;
    if (playedHours < entry.mainHours) return null;
    const status = game.completionStatus || 'not-started';
    if (status === 'beaten' || status === 'completed' || status === '100%' || status === 'abandoned') return null;
    return {
      mainHours: entry.mainHours,
      playedHours: Math.round(playedHours * 10) / 10,
    };
  }, [game]);

  // Sync state when game prop changes
  useEffect(() => {
    if (game) {
      setRating(game.userRating || 0);
      setReplayIntent(game.replayIntent || 'none');
      const gameId = String(game.appid || game.name || '');
      const ratingData = gameId ? GameRatingService.getRating(gameId) : null;
      setWouldReplay(ratingData?.wouldReplay ?? null);
      setTags(ratingData?.tags || []);
      setProsLines(ratingData?.pros || []);
      setConsLines(ratingData?.cons || []);
      setReviewNotes(ratingData?.notes || '');
      setSelectedCollections(game.userCollections || []);
      setCompletionStatus(game.completionStatus || 'not-started');
      setCoverArtUrl(game.coverArtOverride || '');
      setPlayedElsewhere(Boolean(game.playedElsewhere));
      setSaveState('idle');
      setSelectedControlIndex(0);
      modalBodyRef.current?.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }, [game]);

  const handleRatingChange = useCallback((newRating) => {
    setRating(newRating);
    setSaveState('dirty');
  }, []);

  const handleRatingSave = useCallback(
    (finalRating = rating, finalReplayIntent = replayIntent) => {
      const gameId = String(game?.appid || game?.name || '');
      if (gameId) {
        GameRatingService.setRating(gameId, {
          value: finalRating,
          wouldReplay,
          tags,
          notes: reviewNotes,
          pros: prosLines,
          cons: consLines,
        });
      }
      if (onUpdateRating) {
        onUpdateRating(game.name, finalRating, finalReplayIntent, {
          wouldReplay,
          tags,
          notes: reviewNotes,
          pros: prosLines,
          cons: consLines,
        });
      }
      setSaveState('saved');
    },
    [game, onUpdateRating, rating, replayIntent, wouldReplay, tags, reviewNotes, prosLines, consLines]
  );

  const handleReplayIntentChange = useCallback((newIntent) => {
    setReplayIntent(newIntent);
    setSaveState('dirty');
  }, []);

  const updateReviewLines = useCallback((setter, index, value) => {
    setter((lines) => lines.map((line, i) => (i === index ? value : line)));
    setSaveState('dirty');
  }, []);

  const removeReviewLine = useCallback((setter, index) => {
    setter((lines) => lines.filter((_, i) => i !== index));
    setSaveState('dirty');
  }, []);

  const addReviewLine = useCallback((setter) => {
    setter((lines) => [...lines, '']);
    setSaveState('dirty');
  }, []);

  // Copies the on-screen review (including unsaved edits) as plain text.
  const handleCopyReview = useCallback(async () => {
    const gameId = String(game?.appid || game?.name || '');
    const stored = gameId ? GameRatingService.getRating(gameId) : null;
    const text = GameRatingService.buildReviewText(game, {
      ...(stored || {}),
      value: rating || stored?.value || 0,
      wouldReplay,
      tags,
      notes: reviewNotes,
      pros: prosLines.filter((line) => line.trim()),
      cons: consLines.filter((line) => line.trim()),
    });
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      if (toastSuccess) toastSuccess('Review copied to clipboard.');
    } catch {
      if (toastError) toastError('Could not copy the review.');
    }
  }, [game, rating, wouldReplay, tags, reviewNotes, prosLines, consLines, toastSuccess, toastError]);

  const hasUnsavedRatingChanges = useMemo(() => {
    const gameId = String(game?.appid || game?.name || '');
    const ratingData = gameId ? GameRatingService.getRating(gameId) : null;
    const storedWouldReplay = ratingData?.wouldReplay ?? null;
    const storedTags = ratingData?.tags || [];
    const storedPros = ratingData?.pros || [];
    const storedCons = ratingData?.cons || [];
    const storedNotes = ratingData?.notes || '';
    const tagsChanged = tags.length !== storedTags.length || tags.some((tag, index) => tag !== storedTags[index]);
    const linesChanged = (a, b) =>
      a.length !== b.length || a.some((line, index) => String(line).trim() !== String(b[index] || '').trim());
    return (
      Number(game?.userRating || 0) !== Number(rating || 0) ||
      (game?.replayIntent || 'none') !== replayIntent ||
      storedWouldReplay !== wouldReplay ||
      tagsChanged ||
      linesChanged(
        prosLines.filter((l) => l.trim()),
        storedPros
      ) ||
      linesChanged(
        consLines.filter((l) => l.trim()),
        storedCons
      ) ||
      reviewNotes !== storedNotes
    );
  }, [game, rating, replayIntent, wouldReplay, tags, prosLines, consLines, reviewNotes]);

  useEffect(() => {
    setGameDetails(null);
    setScreenshots([]);
    setCurrentScreenshot(0);
    setDetailsError('');
    setLoading(false);
    fetchedGameId.current = null;
  }, [steamAppid]);

  const handleCompletionChange = useCallback(
    (status) => {
      if (!game || !onUpdateCompletion) return;
      setCompletionStatus(status);
      onUpdateCompletion(game.name, status);
    },
    [game, onUpdateCompletion]
  );

  const handleCollectionToggle = useCallback(
    (collectionId) => {
      if (!game || !onUpdateCollections) return;
      const next = selectedCollections.includes(collectionId)
        ? selectedCollections.filter((id) => id !== collectionId)
        : [...selectedCollections, collectionId];
      setSelectedCollections(next);
      onUpdateCollections(game.name, next);
    },
    [game, onUpdateCollections, selectedCollections]
  );

  const handleCoverArtSave = useCallback(() => {
    if (!game || !onUpdateCoverArt) return;
    onUpdateCoverArt(game.name, coverArtUrl);
  }, [game, onUpdateCoverArt, coverArtUrl]);

  const handleCoverArtClear = useCallback(() => {
    if (!game || !onUpdateCoverArt) return;
    setCoverArtUrl('');
    onUpdateCoverArt(game.name, '');
  }, [game, onUpdateCoverArt]);

  const handleMoodOverrideChange = useCallback(
    (e) => {
      const value = e.target.value;
      setMoodOverride(value);
      if (!game) return;
      GameCurationService.setMoodOverride(game.name, value);
      if (onUpdateMood) onUpdateMood(game.name, value);
    },
    [game, onUpdateMood]
  );

  const handleCoverFilePicked = useCallback(
    async (event) => {
      const file = event.target.files?.[0];
      event.target.value = '';
      if (!file || !game || !onUpdateCoverArt) return;
      try {
        const dataUri = await fileToCoverDataUri(file);
        setCoverArtUrl(dataUri);
        onUpdateCoverArt(game.name, dataUri);
      } catch (error) {
        if (toastError) {
          toastError(error?.message || 'Could not use that image.');
        }
      }
    },
    [game, onUpdateCoverArt, toastError]
  );

  const handleAddSessionNoteLocal = useCallback(() => {
    if (!game || !onAddSessionNote || !sessionNoteText.trim()) return;
    onAddSessionNote(game.name, sessionNoteText.trim());
    setSessionNoteText('');
  }, [game, onAddSessionNote, sessionNoteText]);

  const fetchGameDetails = useCallback(() => {
    if (!steamAppid) return undefined;

    const controller = new AbortController();
    const currentAppid = steamAppid;
    fetchedGameId.current = currentAppid;
    setLoading(true);
    setDetailsError('');

    getSteamStoreDetails(currentAppid)
      .then((details) => {
        // Guard against stale responses — if the modal switched to a different
        // game while this fetch was in flight, discard the result.
        if (controller.signal.aborted || fetchedGameId.current !== currentAppid) return;

        setGameDetails(details);
        setScreenshots(details.screenshots || []);

        // Store purchase price for tracking
        if (details.price_overview) {
          const priceInUSD = parseSteamPrice(details.price_overview.final_formatted);
          const currentCurrency = getCurrentCurrency();
          storePurchasePrice(currentAppid, priceInUSD, currentCurrency);

          // Call onUpdatePrice with the original price data
          if (priceCallbackRef.current) {
            priceCallbackRef.current(currentAppid, details.price_overview);
          }
        }
      })
      .catch((error) => {
        if (controller.signal.aborted || fetchedGameId.current !== currentAppid) return;
        setDetailsError(error.message || 'Steam store details are temporarily unavailable.');
      })
      .finally(() => {
        if (!controller.signal.aborted && fetchedGameId.current === currentAppid) setLoading(false);
      });
    // Cleanup is handled by the effect below via controller.abort()
    return () => controller.abort();
  }, [steamAppid]);

  useEffect(() => {
    if (isOpen && steamAppid) return fetchGameDetails();
    return undefined;
  }, [isOpen, steamAppid, fetchGameDetails, detailsRetry]);

  // Session captures join the screenshot carousel ahead of store shots —
  // "where you left off" frames first, newest up to four. The library prop
  // is read through a ref: callers that omit it get a fresh `[]` default
  // each render, which would retrigger this effect forever.
  const libraryRef = useRef(library);
  libraryRef.current = library;
  const [captureSlides, setCaptureSlides] = useState([]);
  useEffect(() => {
    let active = true;
    setCaptureSlides([]);
    const name = String(game?.name || '').trim();
    if (!isOpen || !name) return undefined;
    GameCapturesService.getForGame(name, { library: libraryRef.current })
      .then(async (captures) => {
        if (!active) return;
        const latest = (Array.isArray(captures) ? captures : [])
          .filter((capture) => Number.isFinite(capture?.capturedAt))
          .sort((a, b) => b.capturedAt - a.capturedAt)
          .slice(0, 4);
        const resolved = await Promise.all(
          latest.map(async (capture) => ({
            capturedAt: capture.capturedAt,
            src:
              capture.kind === 'image'
                ? await GameCapturesService.readImageDataUrl(capture)
                : await GameCapturesService.getClipPosterFrame(capture, { maxWidth: 1400 }),
          }))
        );
        if (active) setCaptureSlides(resolved.filter((slide) => slide.src));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- library read via ref
  }, [isOpen, game?.name]);

  const handleLaunchGame = useCallback(async () => {
    if (!game) return;

    if (typeof onLaunch === 'function') {
      onLaunch(game);
      return;
    }

    if (game.appid) {
      await openExternalUrl(`steam://run/${game.appid}`);
    }
  }, [game, onLaunch]);

  const handleOpenSteamLibrary = useCallback(async () => {
    if (!steamAppid) return;
    try {
      if (!(await window.electronAPI?.openSteamLibrary?.(steamAppid))) {
        toastError('Could not open Steam. Check that the Steam desktop client is installed.');
      }
    } catch {
      toastError('Could not open Steam. Please try again.');
    }
  }, [steamAppid, toastError]);

  const handleOpenStore = useCallback(async () => {
    if (!game?.appid) {
      return;
    }

    await openExternalUrl(`https://store.steampowered.com/app/${game.appid}`);
  }, [game]);

  const generateGameShareCardBlob = useCallback(async () => {
    if (!shareCardRef.current) return null;
    setIsCapturing(true);
    try {
      const html2canvas = (await import('html2canvas')).default;
      const canvas = await html2canvas(shareCardRef.current, {
        scale: 2,
        backgroundColor: null,
        useCORS: true,
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      setIsCapturing(false);
      return blob;
    } catch (e) {
      setIsCapturing(false);
      console.error('Game share capture failed:', e);
      return null;
    }
  }, []);

  const generateSessionLaunchShareCardBlob = useCallback(async () => {
    if (!sessionLaunchCardRef.current) return null;
    setIsCapturing(true);
    try {
      const html2canvas = (await import('html2canvas')).default;
      const canvas = await html2canvas(sessionLaunchCardRef.current, {
        scale: 2,
        backgroundColor: null,
        useCORS: true,
      });
      const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
      setIsCapturing(false);
      return blob;
    } catch (e) {
      setIsCapturing(false);
      console.error('Session launch share capture failed:', e);
      return null;
    }
  }, []);

  const handleCopyGameShareCard = useCallback(async () => {
    const blob = await generateGameShareCardBlob();
    if (!blob) {
      toastSuccess('Could not generate game share card.');
      return false;
    }
    const copied = await LocalShareService.copyImageToClipboard(blob);
    toastSuccess(copied ? 'Game card copied to clipboard.' : 'Could not copy game card.');
    return copied;
  }, [generateGameShareCardBlob, toastSuccess]);

  const handleCopySessionLaunchShareCard = useCallback(async () => {
    const blob = await generateSessionLaunchShareCardBlob();
    if (!blob) {
      toastSuccess('Could not generate session launch card.');
      return false;
    }
    const copied = await LocalShareService.copyImageToClipboard(blob);
    toastSuccess(copied ? 'Session launch card copied to clipboard.' : 'Could not copy session launch card.');
    return copied;
  }, [generateSessionLaunchShareCardBlob, toastSuccess]);

  const handleDownloadGameShareCard = useCallback(async () => {
    const blob = await generateGameShareCardBlob();
    if (!blob) {
      toastSuccess('Could not generate game share card.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gamepilot-game-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toastSuccess('Game card saved.');
  }, [generateGameShareCardBlob, toastSuccess]);

  const buildGameSessionShareText = useCallback(() => {
    const name = game?.name || 'this game';
    const lines = [
      `About to drop into ${name} for a session 🎮`,
      'Might be streaming it too — come hang out if you see a link.',
      '',
      'Powered by GamePilot',
    ];
    return ProfileService.appendSocialLinksToShareText(lines.join('\n'));
  }, [game]);

  const handleDownloadSessionLaunchShareCard = useCallback(async () => {
    const blob = await generateSessionLaunchShareCardBlob();
    if (!blob) {
      toastSuccess('Could not generate session launch card.');
      return;
    }
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `gamepilot-going-live-${Date.now()}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toastSuccess('Session launch card saved.');
  }, [generateSessionLaunchShareCardBlob, toastSuccess]);

  const handleNativeShareSessionLaunch = useCallback(
    async (text = null) => {
      const blob = await generateSessionLaunchShareCardBlob();
      if (!blob) {
        toastSuccess('Could not generate session launch card.');
        return;
      }
      const file = new File([blob], `gamepilot-going-live-${Date.now()}.png`, { type: 'image/png' });
      const result = await LocalShareService.shareWithNativeShare({
        title: `Going live with ${game?.name}`,
        text: text || buildGameSessionShareText(),
        files: [file],
      });
      toastSuccess(result.success ? 'Native share opened.' : result.message || 'Could not share.');
    },
    [generateSessionLaunchShareCardBlob, buildGameSessionShareText, toastSuccess, game?.name]
  );

  const buildGameShareText = useCallback(() => {
    const shareData = buildGameShareData(game, gameStats);
    const caption = buildGameShareCaption(shareData);
    const lines = [caption];
    if (shareData.rating > 0) {
      lines.push(`Rated ${shareData.rating}/10`);
    }
    const hours = ((shareData.timePlayed || 0) / 60).toFixed(1);
    lines.push(`${hours}h played · ${shareData.sessions} sessions`);
    if (shareData.longestSession) {
      lines.push(`Longest session: ${(shareData.longestSession / 60).toFixed(1)}h`);
    }
    lines.push('Powered by GamePilot');
    return ProfileService.appendSocialLinksToShareText(lines.join('\n'));
  }, [game, gameStats]);

  const handleShareGameText = useCallback(
    async (channel, text = null) => {
      const result = await LocalShareService.openShareIntent(channel, text || buildGameShareText());
      toastSuccess(result.success ? `Opened ${result.label}.` : result.message || 'Could not share game.');
    },
    [buildGameShareText, toastSuccess]
  );

  const handleNativeShareGame = useCallback(
    async (text = null) => {
      const blob = await generateGameShareCardBlob();
      if (!blob) {
        toastSuccess('Could not generate game share card.');
        return;
      }
      const file = new File([blob], `gamepilot-game-${Date.now()}.png`, { type: 'image/png' });
      const result = await LocalShareService.shareWithNativeShare({
        title: `Check out ${game?.name}`,
        text: text || buildGameShareText(),
        files: [file],
      });
      toastSuccess(result.success ? 'Native share opened.' : result.message || 'Could not share.');
    },
    [generateGameShareCardBlob, buildGameShareText, toastSuccess, game?.name]
  );

  const favoriteKey = game?.appid || game?.app_id || game?.steamAppId || game?.name;

  const modalControls = useMemo(
    () => [
      'launch',
      'close',
      'completion',
      'rating',
      'replay',
      'saveRating',
      ...(game?.appid ? ['store'] : []),
      ...(steamAppid ? ['steamLibrary'] : []),
      ...(typeof onTogglePin === 'function' ? ['pin'] : []),
      ...(typeof onToggleFavorite === 'function' ? ['favorite'] : []),
      'share',
    ],
    [game?.appid, steamAppid, onTogglePin, onToggleFavorite]
  );

  // Footer "More" menu holds the secondary actions. Controller navigation
  // highlights controls by name, so landing on one that lives inside the
  // menu auto-opens it — the focus outline is never on a hidden button.
  const OVERFLOW_CONTROLS = ['steamLibrary', 'store', 'pin', 'favorite', 'playedElsewhere'];
  const activeModalControl = modalControls[selectedControlIndex] || modalControls[0];
  useEffect(() => {
    if (OVERFLOW_CONTROLS.includes(activeModalControl)) setOverflowOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeModalControl]);

  useEffect(() => {
    if (!overflowOpen) return undefined;
    const handleClickOutside = (event) => {
      if (overflowRef.current && !overflowRef.current.contains(event.target)) {
        setOverflowOpen(false);
      }
    };
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') setOverflowOpen(false);
    };
    document.addEventListener('click', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('click', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [overflowOpen]);

  useEffect(() => {
    if (!isOpen || !game) {
      return undefined;
    }

    const cycleReplayIntent = (direction) => {
      const currentIndex = Math.max(0, REPLAY_INTENT_OPTIONS.indexOf(replayIntent));
      const nextIndex = Math.max(0, Math.min(REPLAY_INTENT_OPTIONS.length - 1, currentIndex + direction));
      const nextIntent = REPLAY_INTENT_OPTIONS[nextIndex];
      handleReplayIntentChange(nextIntent);
    };

    const handleModalControllerInput = (event) => {
      const action = event?.detail?.action;
      const activeControl = modalControls[selectedControlIndex] || modalControls[0];

      if (!action) {
        return;
      }

      event.preventDefault();

      if (action === 'cancel') {
        onClose();
        return;
      }

      if (action === 'page_previous' || action === 'up') {
        setSelectedControlIndex((prev) => Math.max(0, prev - 1));
        return;
      }

      if (action === 'page_next' || action === 'down') {
        setSelectedControlIndex((prev) => Math.min(modalControls.length - 1, prev + 1));
        return;
      }

      if (activeControl === 'rating') {
        if (action === 'left') {
          const nextRating = Math.max(0, Number((rating - 0.5).toFixed(1)));
          handleRatingChange(nextRating);
          return;
        }

        if (action === 'right') {
          const nextRating = Math.min(10, Number((rating + 0.5).toFixed(1)));
          handleRatingChange(nextRating);
          return;
        }
      }

      if (activeControl === 'replay') {
        if (action === 'left') {
          cycleReplayIntent(-1);
          return;
        }

        if (action === 'right') {
          cycleReplayIntent(1);
          return;
        }
      }

      if (action !== 'confirm') {
        return;
      }

      switch (activeControl) {
        case 'launch':
          handleLaunchGame();
          break;
        case 'close':
          onClose();
          break;
        case 'completion':
          handleCompletionChange(completionStatus === 'completed' ? 'not-started' : 'completed');
          break;
        case 'saveRating':
          handleRatingSave();
          break;
        case 'steamLibrary':
          handleOpenSteamLibrary();
          break;
        case 'store':
          handleOpenStore();
          break;
        case 'favorite':
          onToggleFavorite?.(favoriteKey);
          break;
        case 'share': {
          const text = buildGameShareText();
          LocalShareService.copyTextToClipboard(text);
          toastSuccess('Share text copied to clipboard!');
          break;
        }
        default:
          break;
      }
    };

    window.addEventListener('controllerInput', handleModalControllerInput);
    return () => window.removeEventListener('controllerInput', handleModalControllerInput);
  }, [
    favoriteKey,
    game,
    handleLaunchGame,
    handleOpenStore,
    handleOpenSteamLibrary,
    handleRatingChange,
    handleRatingSave,
    handleReplayIntentChange,
    isOpen,
    modalControls,
    onClose,
    onToggleFavorite,
    rating,
    replayIntent,
    selectedControlIndex,
    handleCompletionChange,
    completionStatus,
    toastSuccess,
    buildGameShareText,
  ]);

  if (!isOpen || !game) {
    return <div style={{ display: 'none' }} aria-hidden="true" />;
  }

  const iconSource = game.icon || game.iconUrl || getGameArtworkPlaceholder({ game, surface: 'profile_icon' });
  const platformLabel = game.brandPlatform || game.platform || 'Unknown Platform';
  const genreLabels =
    gameDetails?.genres?.map((entry) => entry.description).filter(Boolean) ||
    (Array.isArray(game.genres) ? game.genres.filter(Boolean) : []);
  const resolvedMood = getResolvedMood(game);
  const fallbackOverview = `${game.name} is tracked in your ${platformLabel} library${resolvedMood ? ` and tagged for ${resolvedMood.toLowerCase()} sessions` : ''}.`;
  const playtimeHours = ((game.time_played || 0) / 60).toFixed(1);
  const carouselItems = [
    ...captureSlides.map((slide) => ({
      path_full: slide.src,
      path_thumbnail: slide.src,
      isCapture: true,
      capturedAt: slide.capturedAt,
    })),
    ...screenshots,
  ];
  const currentCarouselItem = carouselItems[currentScreenshot];
  const badgeProgress =
    game.badgeProgress || BadgeService.progress({ ...game, manualPlaytimeMinutes: game.manualPlaytimeMinutes });
  const earnedBadges = [
    ...(badgeProgress?.launches?.rows || [])
      .filter((row) => row.earned)
      .map((row) => ({ label: `${row.threshold} launches`, earnedAt: row.earnedAt })),
    ...(badgeProgress?.hours?.rows || [])
      .filter((row) => row.earned)
      .map((row) => ({ label: `${row.threshold}h`, earnedAt: row.earnedAt })),
  ]
    .sort((a, b) => Date.parse(a.earnedAt || 0) - Date.parse(b.earnedAt || 0))
    .slice(-8);
  const hiddenBadgeCount = Math.max(
    0,
    (badgeProgress?.launches?.rows || []).filter((row) => row.earned).length +
      (badgeProgress?.hours?.rows || []).filter((row) => row.earned).length -
      earnedBadges.length
  );
  const badgeNextParts = [
    badgeProgress?.launches?.next ? `${badgeProgress.launches.next.threshold} launches` : null,
    badgeProgress?.hours?.next ? `${badgeProgress.hours.next.threshold}h` : null,
  ].filter(Boolean);
  const ratingPercent = Math.max(0, Math.min(100, ((rating || 0) / 10) * 100));
  const formatDateValue = (value) => {
    if (!value) return null;
    const parsed = new Date(value);
    return Number.isNaN(parsed.getTime()) ? value : parsed.toLocaleDateString();
  };

  return (
    <>
      <div className="game-modal-overlay" onClick={onClose}>
        <div className="game-modal-container" onClick={(e) => e.stopPropagation()}>
          <div className="game-modal-header">
            <div className="game-modal-title">
              <img
                src={iconSource}
                alt={game.name}
                className="game-modal-icon"
                onError={(e) => {
                  e.target.src = getGameArtworkPlaceholder({ game, surface: 'profile_icon' });
                }}
              />
              <div className="game-modal-title-copy">
                <h2>{game.name}</h2>
                <p className="game-modal-subtitle">
                  {platformLabel} • {playtimeHours}h played
                  {libraryRank && libraryRank.minutes > 0
                    ? ` • #${libraryRank.rank} of ${libraryRank.total} in library`
                    : ''}
                  {resolvedMood ? ` • ${resolvedMood}` : ''}
                </p>
                {isTopShelfRank(libraryRank) && (
                  <p className="game-modal-rank">
                    <Trophy size={13} aria-hidden="true" />
                    Top shelf — one of your most played games
                  </p>
                )}
                {earnedBadges.length > 0 && (
                  <div className="game-modal-badges" aria-label="Earned badges">
                    {earnedBadges.map((badge) => (
                      <span
                        key={badge.label}
                        className="game-modal-badge"
                        title={badge.earnedAt ? `Earned ${new Date(badge.earnedAt).toLocaleDateString()}` : undefined}
                      >
                        <Medal size={11} aria-hidden="true" />
                        {badge.label}
                      </span>
                    ))}
                    {hiddenBadgeCount > 0 && <span className="game-modal-badge-more">+{hiddenBadgeCount}</span>}
                    {badgeNextParts.length > 0 && (
                      <span className="game-modal-badge-next">next: {badgeNextParts.join(' · ')}</span>
                    )}
                  </div>
                )}
              </div>
            </div>
            <div className="game-modal-header-actions">
              <button
                type="button"
                className="game-modal-close game-modal-header-edit"
                onClick={() => setShowEditDetails(true)}
                title="Edit details"
                aria-label="Edit details"
              >
                <Pencil size={20} />
              </button>
              <button className="game-modal-close" onClick={onClose} aria-label="Close">
                <X size={24} />
              </button>
            </div>
          </div>

          <div className="game-modal-body" ref={modalBodyRef}>
            {loading ? (
              <div className="game-modal-loading">
                <div className="game-modal-spinner"></div>
                <p>Loading game details...</p>
              </div>
            ) : (
              <div className="game-modal-layout">
                <div className="game-modal-primary">
                  <div className="screenshots-section">
                    {carouselItems.length > 0 ? (
                      <div className="screenshot-carousel">
                        <div className="screenshot-main">
                          <img
                            key={`main-screenshot-${currentScreenshot}`}
                            src={currentCarouselItem?.path_full}
                            alt={
                              currentCarouselItem?.isCapture
                                ? `${game.name} capture`
                                : `Screenshot ${currentScreenshot + 1}`
                            }
                            className="screenshot-main-img"
                            onError={(e) => {
                              e.target.src = getGameArtworkPlaceholder({ game, surface: 'hero' });
                            }}
                          />
                          {currentCarouselItem?.isCapture && (
                            <span className="screenshot-capture-tag">
                              Your capture
                              {currentCarouselItem.capturedAt
                                ? ` · ${new Date(currentCarouselItem.capturedAt).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
                                : ''}
                            </span>
                          )}
                        </div>
                        {carouselItems.length > 1 && (
                          <div className="screenshot-thumbnails">
                            {carouselItems.map((screenshot, index) => (
                              <img
                                key={`${screenshot.path_thumbnail}-${index}`}
                                src={screenshot.path_thumbnail}
                                alt={screenshot.isCapture ? `Capture ${index + 1}` : `Thumbnail ${index + 1}`}
                                className={`game-thumbnail ${screenshot.isCapture ? 'is-capture' : ''} ${index === currentScreenshot ? 'active' : ''}`}
                                onClick={() => setCurrentScreenshot(index)}
                                onError={(e) => {
                                  e.target.src = getGameArtworkPlaceholder({ game, surface: 'library_card' });
                                }}
                              />
                            ))}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="game-hero-fallback">
                        <img
                          src={iconSource}
                          alt={game.name}
                          className="game-hero-art"
                          onError={(e) => {
                            e.target.src = getGameArtworkPlaceholder({ game, surface: 'profile_icon' });
                          }}
                        />
                        <div className="game-hero-copy">
                          <h3>{game.name}</h3>
                          <p>{fallbackOverview}</p>
                        </div>
                      </div>
                    )}
                    <GameTrailersRow movies={gameDetails?.movies} label={`${game.name} trailers`} />
                    <LocalScreenshotsRow appid={steamAppid} gameName={game.name} />
                    <GameCapturesRow gameName={game.name} library={library} onFileCapture={handleFileCaptureToNotes} />
                  </div>

                  {detailsError && (
                    <div className="game-info-panel" role="status">
                      <p>{detailsError} Your library details are still available.</p>
                      <button type="button" onClick={() => setDetailsRetry((value) => value + 1)}>
                        Retry Steam details
                      </button>
                    </div>
                  )}
                  <div className="game-info-panel">
                    <h3>Overview</h3>
                    {gameDetails?.short_description ? (
                      <p className="game-description">{stripHtml(gameDetails.short_description)}</p>
                    ) : (
                      <p className="game-description">{fallbackOverview}</p>
                    )}
                    <div className="game-quick-summary">
                      <div className="game-quick-summary-item">
                        <span className="game-quick-summary-label">Platform</span>
                        <strong>{platformLabel}</strong>
                      </div>
                      <div className="game-quick-summary-item">
                        <span className="game-quick-summary-label">Playtime</span>
                        <strong>{playtimeHours} hours</strong>
                      </div>
                      {game.last_played && (
                        <div className="game-quick-summary-item">
                          <span className="game-quick-summary-label">Last Played</span>
                          <strong>{formatDateValue(game.last_played)}</strong>
                        </div>
                      )}
                      {typeof game.launch_count === 'number' && (
                        <div className="game-quick-summary-item">
                          <span className="game-quick-summary-label">Launches</span>
                          <strong>{game.launch_count}</strong>
                        </div>
                      )}
                    </div>
                    <div className="meta-chip-row">
                      <span className="meta-chip">{platformLabel}</span>
                      {resolvedMood && <span className="meta-chip">Mood: {resolvedMood}</span>}
                      {genreLabels.slice(0, 4).map((genre) => (
                        <span key={genre} className="meta-chip">
                          {genre}
                        </span>
                      ))}
                    </div>
                  </div>

                  <SteamSnapshot game={game} />

                  <div className="game-info-panel">
                    <FriendsPlayedPanel game={game} />
                  </div>

                  <PatchNewsPanel game={game} />

                  <YouTubeVideosPanel key={game.name || game.title} game={game} />

                  <LibrariansNotes game={game} />

                  {(Array.isArray(game.altExecutables) && game.altExecutables.length > 0) ||
                  (Array.isArray(game.attachments) && game.attachments.length > 0) ? (
                    <div className="game-info-panel">
                      {Array.isArray(game.altExecutables) && game.altExecutables.length > 0 && (
                        <>
                          <h3>Launch actions</h3>
                          <div className="game-alt-actions">
                            {game.altExecutables.map((action, i) => (
                              <button
                                key={`${action.label}-${i}`}
                                type="button"
                                className="game-action-btn"
                                onClick={() =>
                                  window.electronAPI?.launchExe?.({
                                    executablePath: action.path,
                                    args: action.args || '',
                                  })
                                }
                              >
                                {action.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                      {Array.isArray(game.attachments) && game.attachments.length > 0 && (
                        <>
                          <h3>Attachments</h3>
                          <div className="game-attachments">
                            {game.attachments.map((link, i) => (
                              <button
                                key={`${link.label}-${i}`}
                                type="button"
                                className="game-action-btn"
                                onClick={() => openExternalUrl(link.url)}
                              >
                                {link.label}
                              </button>
                            ))}
                          </div>
                        </>
                      )}
                    </div>
                  ) : null}
                </div>

                <div className="game-modal-secondary">
                  <div className="game-info-panel">
                    <GameMemoirPanel game={game} library={library} />
                  </div>
                  <div className="game-info-panel game-field-notes">
                    <h3>
                      <Pencil size={14} aria-hidden="true" /> Field notes
                    </h3>
                    <p className="game-field-notes-hint">
                      Your notebook for this game — codes, builds, boss checklists, where you left off. Separate from
                      session notes below.
                    </p>
                    <textarea
                      className="game-field-notes-input"
                      value={notesDraft}
                      onChange={(e) => {
                        setNotesDraft(e.target.value);
                        setNotesDirty(true);
                      }}
                      placeholder="e.g. Whispering Cave: buy the Rusted Key before the bridge…"
                      rows={5}
                      aria-label={`Field notes for ${game.name}`}
                    />
                    <div className="game-field-notes-actions">
                      <button
                        type="button"
                        className="export-button"
                        onClick={handleSaveNotes}
                        disabled={!notesDirty && notesDraft === (game?.userNotes || '')}
                      >
                        Save notes
                      </button>
                      {notesDirty && (
                        <button
                          type="button"
                          className="export-button game-field-notes-cancel"
                          onClick={() => {
                            setNotesDraft(game?.userNotes || '');
                            setNotesDirty(false);
                          }}
                        >
                          Discard
                        </button>
                      )}
                      {game?.userNotes ? <span className="game-field-notes-status">Saved to your library</span> : null}
                    </div>
                  </div>
                  <div className="game-info-panel">
                    <h3>Your sessions &amp; notes</h3>
                    {sessionContext.sessionCount > 0 ? (
                      <>
                        <p>
                          {sessionContext.sessionCount} recorded session
                          {sessionContext.sessionCount === 1 ? '' : 's'} · Last session{' '}
                          {new Date(sessionContext.lastSessionAt).toLocaleDateString()}
                        </p>
                        {sessionContext.medianMinutes !== null && (
                          <p>
                            Typical recorded session: {sessionContext.medianMinutes} min{' '}
                            <small>(median of your latest {sessionContext.sampleCount} sessions)</small>
                          </p>
                        )}
                        {sessionContext.activeMonths >= 2 && (
                          <p>Played across {sessionContext.activeMonths} calendar months.</p>
                        )}
                        <p className="game-session-context-note">
                          Based on GamePilot’s recorded sessions; idle time may be included. Imported lifetime hours
                          aren’t session history.
                        </p>
                      </>
                    ) : (
                      <p>No recorded sessions yet. Imported playtime does not tell us when you played.</p>
                    )}
                    <div style={{ display: 'flex', gap: '8px', marginBottom: '8px' }}>
                      <input
                        type="text"
                        placeholder="Where did you leave off? What next?"
                        value={sessionNoteText}
                        onChange={(e) => setSessionNoteText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddSessionNoteLocal();
                        }}
                        style={{
                          flex: 1,
                          padding: '6px 10px',
                          borderRadius: '6px',
                          border: '1px solid var(--border)',
                          background: 'var(--bg)',
                          color: 'var(--text)',
                        }}
                      />
                      <button
                        onClick={handleAddSessionNoteLocal}
                        className="export-button"
                        style={{ padding: '6px 12px' }}
                      >
                        Add
                      </button>
                    </div>
                    {sessionContext.notes.length > 0 && (
                      <ul style={{ listStyle: 'none', padding: 0, margin: 0, maxHeight: '120px', overflowY: 'auto' }}>
                        {sessionContext.notes.map((note) => (
                          <li
                            key={`${note.at}:${note.text}`}
                            style={{
                              padding: '4px 0',
                              borderBottom: '1px solid var(--border-subtle)',
                              fontSize: '12px',
                              color: 'var(--text-secondary)',
                            }}
                          >
                            {new Date(note.at).toLocaleDateString()} — {note.text}
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>

                  <div className="game-info-panel game-playthroughs">
                    <h3>
                      <Repeat size={14} aria-hidden="true" /> Playthroughs
                    </h3>
                    <p className="game-playthroughs-hint">
                      Named runs of this game. The active run collects every new session — hours, dates and journal
                      notes stay with it. Manual hours cover play outside GamePilot.
                    </p>

                    {playthroughView.activeRunId && (
                      <p className="game-playthroughs-active">
                        <Flag size={12} aria-hidden="true" /> Tracking:{' '}
                        {playthroughView.runs.find((run) => run.id === playthroughView.activeRunId)?.name || 'run'} —
                        the next session joins it.
                      </p>
                    )}

                    {playthroughView.runs.length === 0 ? (
                      <p className="game-playthroughs-empty">
                        No playthroughs yet — everything so far counts as unassigned.
                      </p>
                    ) : (
                      <ul className="game-playthroughs-list">
                        {playthroughView.runs.map((run) => {
                          const stats = run.stats || {};
                          const isActive = run.id === playthroughView.activeRunId && !run.endedAt;
                          const isEnded = Boolean(run.endedAt);
                          const isEditing = editingRunId === run.id;
                          return (
                            <li key={run.id} className={`game-playthrough-run ${isActive ? 'is-active' : ''}`}>
                              <div className="game-playthrough-run-head">
                                <strong>{run.name}</strong>
                                <span className="game-playthrough-run-meta">
                                  {run.platform ? `${run.platform} · ` : ''}
                                  {isActive
                                    ? 'active'
                                    : isEnded
                                      ? `${run.status || 'ended'} ${run.endedAt ? `· ${new Date(run.endedAt).toLocaleDateString()}` : ''}`
                                      : 'ended'}
                                  {' · '}
                                  {formatRunMinutes(stats.trackedMinutes)} tracked
                                  {(stats.manualMinutes || 0) > 0
                                    ? ` + ${formatRunMinutes(stats.manualMinutes)} manual`
                                    : ''}
                                </span>
                              </div>
                              {(run.manual?.startDate || run.manual?.endDate) && (
                                <p className="game-playthrough-run-dates">
                                  {run.manual.startDate || '?'} → {run.manual.endDate || '…'} (outside GamePilot)
                                </p>
                              )}
                              {run.note ? <p className="game-playthrough-run-note">{run.note}</p> : null}

                              {isEditing && editRunDraft ? (
                                <div className="game-playthrough-edit">
                                  <input
                                    type="text"
                                    value={editRunDraft.name}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, name: e.target.value })}
                                    placeholder="Run name"
                                    aria-label="Run name"
                                  />
                                  <select
                                    value={editRunDraft.platform}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, platform: e.target.value })}
                                    aria-label="Platform"
                                  >
                                    <option value="">Platform…</option>
                                    {RUN_PLATFORM_OPTIONS.map((option) => (
                                      <option key={option} value={option}>
                                        {option}
                                      </option>
                                    ))}
                                  </select>
                                  <input
                                    type="number"
                                    min="0"
                                    step="0.5"
                                    value={editRunDraft.manualHours}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, manualHours: e.target.value })}
                                    placeholder="Manual hours"
                                    aria-label="Manual hours outside GamePilot"
                                  />
                                  <input
                                    type="date"
                                    value={editRunDraft.startDate}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, startDate: e.target.value })}
                                    aria-label="Manual start date"
                                  />
                                  <input
                                    type="date"
                                    value={editRunDraft.endDate}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, endDate: e.target.value })}
                                    aria-label="Manual end date"
                                  />
                                  <input
                                    type="text"
                                    value={editRunDraft.note}
                                    onChange={(e) => setEditRunDraft({ ...editRunDraft, note: e.target.value })}
                                    placeholder="Note (e.g. played on PS5)"
                                    aria-label="Run note"
                                  />
                                  <div className="game-playthrough-edit-actions">
                                    <button type="button" className="export-button" onClick={saveEditRun}>
                                      Save
                                    </button>
                                    <button
                                      type="button"
                                      className="export-button game-field-notes-cancel"
                                      onClick={() => {
                                        setEditingRunId(null);
                                        setEditRunDraft(null);
                                      }}
                                    >
                                      Cancel
                                    </button>
                                  </div>
                                </div>
                              ) : (
                                <div className="game-playthrough-run-actions">
                                  {!isActive && !isEnded && (
                                    <button
                                      type="button"
                                      className="export-button"
                                      onClick={() => handleSetActiveRun(run.id)}
                                    >
                                      Track this run
                                    </button>
                                  )}
                                  {isActive && (
                                    <>
                                      <select
                                        value={endStatusByRun[run.id] || 'completed'}
                                        onChange={(e) =>
                                          setEndStatusByRun((current) => ({
                                            ...current,
                                            [run.id]: e.target.value,
                                          }))
                                        }
                                        aria-label={`End status for ${run.name}`}
                                      >
                                        {RUN_END_STATUSES.map((status) => (
                                          <option key={status.value} value={status.value}>
                                            {status.label}
                                          </option>
                                        ))}
                                      </select>
                                      <button
                                        type="button"
                                        className="export-button"
                                        onClick={() => handleEndRun(run.id)}
                                      >
                                        End run
                                      </button>
                                    </>
                                  )}
                                  {isEnded && (
                                    <button
                                      type="button"
                                      className="export-button"
                                      onClick={() => handleReopenRun(run.id)}
                                    >
                                      Resume
                                    </button>
                                  )}
                                  <button type="button" className="export-button" onClick={() => startEditRun(run)}>
                                    Edit
                                  </button>
                                  <button
                                    type="button"
                                    className={`export-button ${confirmDeleteRunId === run.id ? 'danger' : ''}`}
                                    onClick={() => handleDeleteRun(run.id)}
                                  >
                                    {confirmDeleteRunId === run.id ? 'Delete run?' : 'Delete'}
                                  </button>
                                </div>
                              )}
                            </li>
                          );
                        })}
                      </ul>
                    )}

                    {playthroughView.pendingStoreHours.length > 0 && (
                      <div className="game-playthrough-store-hours">
                        <p className="game-playthroughs-hint">
                          Hours another store reported for this game — kept out of the total so nothing counts twice:
                        </p>
                        <ul className="game-playthroughs-list">
                          {playthroughView.pendingStoreHours.map((entry, index) => (
                            <li key={`${entry.platform}-${entry.appid || index}`} className="game-playthrough-run">
                              <div className="game-playthrough-run-head">
                                <strong>{entry.platform}</strong>
                                <span className="game-playthrough-run-meta">
                                  {formatRunMinutes(entry.minutes)}
                                  {entry.lastPlayed
                                    ? ` · last played ${new Date(entry.lastPlayed).toLocaleDateString()}`
                                    : ''}
                                </span>
                              </div>
                              <div className="game-playthrough-run-actions">
                                <button
                                  type="button"
                                  className="export-button"
                                  onClick={() => handleAddStoreHoursAsRun(entry)}
                                >
                                  Add as playthrough
                                </button>
                                <button
                                  type="button"
                                  className="export-button game-field-notes-cancel"
                                  onClick={() => handleDismissStoreHours(entry)}
                                >
                                  Dismiss
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

                    {playthroughView.unassigned.sessionCount > 0 && (
                      <p className="game-playthroughs-unassigned">
                        {playthroughView.unassigned.sessionCount} session
                        {playthroughView.unassigned.sessionCount === 1 ? '' : 's'} (
                        {formatRunMinutes(playthroughView.unassigned.trackedMinutes)}) not in a run.
                      </p>
                    )}
                    {(playthroughView.manualTotalMinutes || 0) > 0 && (
                      <p className="game-playthroughs-unassigned">
                        {formatRunMinutes(playthroughView.manualTotalMinutes)} logged outside GamePilot count toward
                        played time.
                      </p>
                    )}

                    {newRunOpen ? (
                      <div className="game-playthrough-edit game-playthrough-new">
                        <input
                          type="text"
                          value={newRunName}
                          onChange={(e) => setNewRunName(e.target.value)}
                          placeholder="Run name — Blind, NG+, Hard mode…"
                          aria-label="New playthrough name"
                        />
                        <select
                          value={newRunPlatform}
                          onChange={(e) => setNewRunPlatform(e.target.value)}
                          aria-label="Platform"
                        >
                          <option value="">Platform…</option>
                          {RUN_PLATFORM_OPTIONS.map((option) => (
                            <option key={option} value={option}>
                              {option}
                            </option>
                          ))}
                        </select>
                        <input
                          type="number"
                          min="0"
                          step="0.5"
                          value={newRunManualHours}
                          onChange={(e) => setNewRunManualHours(e.target.value)}
                          placeholder="Hours played elsewhere"
                          aria-label="Hours played outside GamePilot"
                        />
                        <input
                          type="date"
                          value={newRunStartDate}
                          onChange={(e) => setNewRunStartDate(e.target.value)}
                          aria-label="Start date outside GamePilot"
                        />
                        <input
                          type="date"
                          value={newRunEndDate}
                          onChange={(e) => setNewRunEndDate(e.target.value)}
                          aria-label="End date outside GamePilot"
                        />
                        <input
                          type="text"
                          value={newRunNote}
                          onChange={(e) => setNewRunNote(e.target.value)}
                          placeholder="Note (optional)"
                          aria-label="Playthrough note"
                        />
                        <div className="game-playthrough-edit-actions">
                          <button type="button" className="export-button" onClick={handleCreateRun}>
                            <Plus size={13} aria-hidden="true" /> Start playthrough
                          </button>
                          <button
                            type="button"
                            className="export-button game-field-notes-cancel"
                            onClick={resetNewRunForm}
                          >
                            Cancel
                          </button>
                        </div>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="export-button game-playthrough-new-toggle"
                        onClick={() => setNewRunOpen(true)}
                      >
                        <Plus size={13} aria-hidden="true" /> New playthrough
                      </button>
                    )}
                  </div>

                  <div className="game-info-panel game-milestones">
                    <h3>
                      <Flag size={14} aria-hidden="true" /> Milestones
                    </h3>
                    <p className="game-playthroughs-hint">
                      Mark the moments that mattered — a boss, a choice, an ending. They join your diary and chronicle.
                    </p>
                    <div className="game-milestone-form">
                      <select
                        value={milestoneType}
                        onChange={(e) => setMilestoneType(e.target.value)}
                        aria-label="Milestone type"
                      >
                        {MilestoneService.types().map((type) => (
                          <option key={type.id} value={type.id}>
                            {type.label}
                          </option>
                        ))}
                      </select>
                      <input
                        type="text"
                        value={milestoneText}
                        onChange={(e) => setMilestoneText(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') handleAddMilestone();
                        }}
                        placeholder={getMilestoneType(milestoneType)?.hint || 'What happened?'}
                        aria-label="Milestone text"
                        maxLength={280}
                      />
                      <button
                        type="button"
                        className="export-button"
                        onClick={handleAddMilestone}
                        disabled={!milestoneText.trim()}
                      >
                        <Plus size={13} aria-hidden="true" /> Log it
                      </button>
                    </div>
                    {milestones.length > 0 && (
                      <ul className="game-milestones-list">
                        {[...milestones].reverse().map((milestone) => {
                          const type = getMilestoneType(milestone.type);
                          return (
                            <li key={milestone.id} className="game-milestone-item">
                              <span className="game-milestone-type">{type?.label || milestone.type}</span>
                              <span className="game-milestone-text">
                                {milestone.text}
                                {milestone.playthroughName ? (
                                  <em className="game-milestone-run"> · {milestone.playthroughName}</em>
                                ) : null}
                              </span>
                              <button
                                type="button"
                                className={`game-milestone-delete ${confirmDeleteMilestoneId === milestone.id ? 'confirm' : ''}`}
                                onClick={() => handleDeleteMilestone(milestone.id)}
                                aria-label={`Delete milestone: ${milestone.text}`}
                              >
                                {confirmDeleteMilestoneId === milestone.id ? 'Sure?' : '×'}
                              </button>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>

                  <div className="game-info-panel">
                    <h3>Game Details</h3>
                    <div className="info-grid">
                      <div className="info-item rating-control">
                        <div className="rating-control-header">
                          <div className="rating-control-label-group">
                            <Star size={16} />
                            <span className="info-label">Your Rating</span>
                          </div>
                          <div
                            className={`rating-save-status ${hasUnsavedRatingChanges ? 'dirty' : saveState === 'saved' ? 'saved' : ''}`}
                          >
                            {hasUnsavedRatingChanges
                              ? 'Unsaved changes'
                              : saveState === 'saved'
                                ? 'Saved'
                                : 'Saved to library'}
                          </div>
                        </div>
                        <div
                          className="rating-editor"
                          style={{
                            outline:
                              modalControls[selectedControlIndex] === 'rating'
                                ? '2px solid var(--accent, #ff6b35)'
                                : 'none',
                          }}
                        >
                          <div className="rating-editor-header">
                            <div>
                              <strong className="rating-value">{rating ? rating.toFixed(1) : '—'}/10</strong>
                              <span className="rating-label">{getRatingLabel(rating)}</span>
                            </div>
                            <button
                              type="button"
                              className="rating-clear-button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRatingChange(0);
                              }}
                              disabled={!rating}
                            >
                              Clear
                            </button>
                          </div>
                          <div className="rating-slider-row">
                            <input
                              type="range"
                              min="0"
                              max="10"
                              step="0.5"
                              value={rating || 0}
                              onChange={(e) => {
                                e.stopPropagation();
                                handleRatingChange(Number(e.target.value));
                              }}
                              className="rating-slider"
                              aria-label="Rating out of 10"
                              style={{
                                background: `linear-gradient(90deg, rgba(251, 191, 36, 0.95) 0%, rgba(249, 115, 22, 0.95) ${ratingPercent}%, rgba(255, 255, 255, 0.12) ${ratingPercent}%, rgba(255, 255, 255, 0.08) 100%)`,
                              }}
                            />
                            <div className="rating-slider-ticks">
                              {RATING_PRESETS.map((score) => (
                                <span key={score} className={`rating-tick ${(rating || 0) >= score ? 'active' : ''}`}>
                                  {score}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>

                      <div className="info-item intent-control">
                        <Play size={16} />
                        <span className="info-label">Replay Intent</span>
                        <select
                          value={replayIntent}
                          onChange={(e) => {
                            e.stopPropagation();
                            handleReplayIntentChange(e.target.value);
                          }}
                          className="intent-select"
                          style={{
                            outline:
                              modalControls[selectedControlIndex] === 'replay'
                                ? '2px solid var(--accent, #ff6b35)'
                                : 'none',
                          }}
                        >
                          <option value="none">Not Planned</option>
                          <option value="soon">Playing Soon</option>
                          <option value="active">Currently Playing</option>
                          <option value="finished">On hold / Shelved</option>
                          <option value="endless">Endless/Ongoing</option>
                        </select>
                      </div>

                      <div className="info-item would-replay-control">
                        <span className="info-label">Would Replay?</span>
                        <div className="would-replay-options">
                          <button
                            type="button"
                            className={`would-replay-option ${wouldReplay === true ? 'selected' : ''}`}
                            onClick={() => {
                              setWouldReplay(true);
                              setSaveState('dirty');
                            }}
                          >
                            Yes
                          </button>
                          <button
                            type="button"
                            className={`would-replay-option ${wouldReplay === false ? 'selected' : ''}`}
                            onClick={() => {
                              setWouldReplay(false);
                              setSaveState('dirty');
                            }}
                          >
                            No
                          </button>
                          <button
                            type="button"
                            className={`would-replay-option ${wouldReplay === null ? 'selected' : ''}`}
                            onClick={() => {
                              setWouldReplay(null);
                              setSaveState('dirty');
                            }}
                          >
                            Not sure
                          </button>
                        </div>
                      </div>

                      <div className="info-item rating-tags-control">
                        <span className="info-label">Tags</span>
                        <div className="rating-tags">
                          {tags.map((tag) => (
                            <span key={tag} className="rating-tag">
                              {tag}
                              <button
                                type="button"
                                className="rating-tag-remove"
                                onClick={() => {
                                  setTags(tags.filter((t) => t !== tag));
                                  setSaveState('dirty');
                                }}
                              >
                                ×
                              </button>
                            </span>
                          ))}
                        </div>
                        <div className="tag-input-row">
                          <input
                            type="text"
                            list="rating-tag-suggestions"
                            value={tagInput}
                            onChange={(e) => setTagInput(e.target.value)}
                            placeholder="Add a tag..."
                            className="tag-input"
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && tagInput.trim()) {
                                e.preventDefault();
                                const next = tagInput.trim();
                                if (!tags.includes(next)) {
                                  setTags([...tags, next]);
                                  setSaveState('dirty');
                                }
                                setTagInput('');
                              }
                            }}
                          />
                          <datalist id="rating-tag-suggestions">
                            {RATING_TAG_SUGGESTIONS.map((tag) => (
                              <option key={tag} value={tag} />
                            ))}
                          </datalist>
                          <button
                            type="button"
                            className="tag-add-button"
                            disabled={!tagInput.trim() || tags.includes(tagInput.trim())}
                            onClick={() => {
                              const next = tagInput.trim();
                              if (next) {
                                setTags([...tags, next]);
                                setSaveState('dirty');
                                setTagInput('');
                              }
                            }}
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      <div className="info-item review-control">
                        <span className="info-label">Review</span>
                        <div className="review-proscons">
                          <div className="review-column">
                            <span className="review-column-label">Liked</span>
                            {prosLines.map((line, index) => (
                              <div className="review-line" key={`pros-${index}`}>
                                <input
                                  type="text"
                                  value={line}
                                  maxLength={140}
                                  placeholder="One thing you liked…"
                                  aria-label={`Liked point ${index + 1}`}
                                  onChange={(e) => updateReviewLines(setProsLines, index, e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="review-line-remove"
                                  onClick={() => removeReviewLine(setProsLines, index)}
                                  aria-label="Remove liked point"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="tag-add-button"
                              onClick={() => addReviewLine(setProsLines)}
                            >
                              + Add
                            </button>
                          </div>
                          <div className="review-column">
                            <span className="review-column-label">Didn't like</span>
                            {consLines.map((line, index) => (
                              <div className="review-line" key={`cons-${index}`}>
                                <input
                                  type="text"
                                  value={line}
                                  maxLength={140}
                                  placeholder="One thing you didn't like…"
                                  aria-label={`Disliked point ${index + 1}`}
                                  onChange={(e) => updateReviewLines(setConsLines, index, e.target.value)}
                                />
                                <button
                                  type="button"
                                  className="review-line-remove"
                                  onClick={() => removeReviewLine(setConsLines, index)}
                                  aria-label="Remove disliked point"
                                >
                                  ×
                                </button>
                              </div>
                            ))}
                            <button
                              type="button"
                              className="tag-add-button"
                              onClick={() => addReviewLine(setConsLines)}
                            >
                              + Add
                            </button>
                          </div>
                        </div>
                        <textarea
                          className="review-notes-input"
                          value={reviewNotes}
                          onChange={(e) => {
                            setReviewNotes(e.target.value);
                            setSaveState('dirty');
                          }}
                          placeholder="Review notes (optional) — shown when you copy the review"
                          rows={2}
                          aria-label="Review notes"
                        />
                        <button type="button" className="tag-add-button review-copy" onClick={handleCopyReview}>
                          Copy review as text
                        </button>
                      </div>

                      {gameDetails?.release_date && (
                        <div className="info-item">
                          <Calendar size={16} />
                          <span className="info-label">Released</span>
                          <span>{gameDetails.release_date.date}</span>
                        </div>
                      )}

                      {gameDetails?.developers?.length > 0 && (
                        <div className="info-item">
                          <span className="info-label">Developer</span>
                          <span>{gameDetails.developers.join(', ')}</span>
                        </div>
                      )}

                      {genreLabels.length > 0 && (
                        <div className="info-item">
                          <Star size={16} />
                          <span className="info-label">Genres</span>
                          <span>{genreLabels.join(', ')}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <SaveBackupPanel game={game} />

                  {collections.some((c) => !c.locked) && (
                    <div className="game-info-panel">
                      <h3>Collections</h3>
                      <div className="collection-tags" style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        {collections
                          .filter((c) => !c.locked)
                          .map((c) => (
                            <button
                              key={c.id}
                              onClick={() => handleCollectionToggle(c.id)}
                              style={{
                                padding: '4px 10px',
                                borderRadius: '12px',
                                border: '1px solid ' + (selectedCollections.includes(c.id) ? c.color : 'var(--border)'),
                                background: selectedCollections.includes(c.id) ? c.color + '33' : 'transparent',
                                color: 'var(--text)',
                                cursor: 'pointer',
                                fontSize: '12px',
                              }}
                            >
                              {selectedCollections.includes(c.id) ? '✓ ' : ''}
                              {c.name}
                            </button>
                          ))}
                      </div>
                    </div>
                  )}

                  <div className="game-info-panel">
                    <h3>Completion Status</h3>
                    {hltbCompletionPrompt && (
                      <div className="game-modal-hltb-prompt">
                        <Trophy size={16} />
                        <div>
                          <strong>
                            You've played {hltbCompletionPrompt.playedHours}h — that's past the HLTB main story (
                            {hltbCompletionPrompt.mainHours}h).
                          </strong>
                          <p>Did you beat this game?</p>
                          <div className="game-modal-hltb-prompt-actions">
                            <button
                              type="button"
                              className="game-modal-hltb-prompt-btn beaten"
                              onClick={() => handleCompletionChange('beaten')}
                            >
                              ⚡ Yes, beaten
                            </button>
                            <button
                              type="button"
                              className="game-modal-hltb-prompt-btn completed"
                              onClick={() => handleCompletionChange('completed')}
                            >
                              ✓ Completed
                            </button>
                            <button
                              type="button"
                              className="game-modal-hltb-prompt-btn dismiss"
                              onClick={() => handleCompletionChange('playing')}
                            >
                              Still playing
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                    <select
                      value={completionStatus}
                      onChange={(e) => handleCompletionChange(e.target.value)}
                      className="filter-select"
                      style={{ width: '100%' }}
                    >
                      {GameCurationService.COMPLETION_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {s === 'not-started' && '○ Not Started'}
                          {s === 'playing' && '▶ Playing'}
                          {s === 'beaten' && '⚡ Beaten'}
                          {s === 'completed' && '✓ Completed'}
                          {s === '100%' && '★ 100%'}
                          {s === 'abandoned' && '✕ Abandoned'}
                        </option>
                      ))}
                    </select>
                    <RecommendationPreferenceControl game={game} />
                  </div>

                  <div className="game-modal-edit-toggle-wrap">
                    <button
                      type="button"
                      className="game-modal-edit-toggle"
                      onClick={() => setShowEditPanels((visible) => !visible)}
                      aria-expanded={showEditPanels}
                    >
                      <Wrench size={14} /> Artwork &amp; mood {showEditPanels ? '▴' : '▾'}
                    </button>
                    <button type="button" className="game-modal-edit-toggle" onClick={() => setShowEditDetails(true)}>
                      <Wrench size={14} /> Edit details
                    </button>
                  </div>

                  {showEditPanels && (
                    <>
                      <div className="game-info-panel">
                        <h3>Cover Art Override</h3>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'flex-start', flexWrap: 'wrap' }}>
                          <input
                            type="text"
                            placeholder="Paste image URL..."
                            value={coverArtUrl}
                            onChange={(e) => setCoverArtUrl(e.target.value)}
                            style={{
                              flex: 1,
                              minWidth: '180px',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              background: 'var(--bg)',
                              color: 'var(--text)',
                            }}
                          />
                          <button
                            onClick={handleCoverArtSave}
                            className="export-button"
                            style={{ padding: '6px 12px' }}
                          >
                            Save
                          </button>
                          {coverArtUrl && (
                            <button
                              onClick={handleCoverArtClear}
                              className="export-button"
                              style={{ padding: '6px 12px', opacity: 0.7 }}
                            >
                              Clear
                            </button>
                          )}
                          <label
                            className="export-button"
                            title="Pick a local image file — stored offline in your GamePilot data"
                            style={{
                              padding: '6px 12px',
                              cursor: 'pointer',
                              display: 'inline-flex',
                              alignItems: 'center',
                              gap: '6px',
                            }}
                          >
                            <Upload size={14} /> Upload
                            <input
                              type="file"
                              accept="image/*"
                              style={{ display: 'none' }}
                              onChange={handleCoverFilePicked}
                            />
                          </label>
                        </div>
                        {coverArtUrl && (
                          <div style={{ marginTop: '8px', display: 'flex', gap: '10px', alignItems: 'center' }}>
                            <img
                              src={coverArtUrl}
                              alt="Cover preview"
                              style={{
                                width: '48px',
                                height: '72px',
                                objectFit: 'cover',
                                borderRadius: '4px',
                                border: '1px solid var(--border)',
                              }}
                              onError={(e) => {
                                e.target.style.display = 'none';
                                e.target.nextSibling.style.display = 'inline';
                              }}
                            />
                            <span style={{ display: 'none', fontSize: '12px', color: '#ff8a6b' }}>
                              This URL can't be loaded as an image. Right-click the image in your browser and choose
                              "Copy image address".
                            </span>
                          </div>
                        )}
                        <div style={{ marginTop: '8px', display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                          {COVER_SEARCH_LINKS(game.name).map((target) => (
                            <a
                              key={target.id}
                              href={target.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="export-button"
                              style={{
                                padding: '4px 10px',
                                fontSize: '12px',
                                textDecoration: 'none',
                                display: 'inline-flex',
                                alignItems: 'center',
                                gap: '4px',
                              }}
                            >
                              <ExternalLink size={11} /> {target.label}
                            </a>
                          ))}
                        </div>
                      </div>

                      <div className="game-info-panel">
                        <h3>Mood</h3>
                        <div style={{ display: 'flex', gap: '8px', alignItems: 'center', flexWrap: 'wrap' }}>
                          <select
                            value={moodOverride}
                            onChange={handleMoodOverrideChange}
                            className="filter-select"
                            style={{
                              width: 'auto',
                              minWidth: '160px',
                              padding: '6px 10px',
                              borderRadius: '6px',
                              border: '1px solid var(--border)',
                              background: 'var(--bg)',
                              color: 'var(--text)',
                            }}
                          >
                            <option value="">Auto ({getMoodForGame(game?.genres) || 'Unknown'})</option>
                            {MOODS.map((mood) => (
                              <option key={mood} value={mood}>
                                {mood}
                              </option>
                            ))}
                          </select>
                          {moodOverride && (
                            <button
                              onClick={() => handleMoodOverrideChange({ target: { value: '' } })}
                              className="export-button"
                              style={{ padding: '6px 12px', opacity: 0.7 }}
                            >
                              Reset to Auto
                            </button>
                          )}
                        </div>
                        <p style={{ fontSize: '0.7rem', opacity: 0.5, margin: '6px 0 0' }}>
                          Override the auto-detected mood if it doesn't feel right. Used for mood filters and
                          recommendations.
                        </p>
                      </div>
                    </>
                  )}

                  {gameDetails?.price_overview && (
                    <div className="game-info-panel">
                      <h3>Price ({getCurrentCurrency()})</h3>
                      <div className="price-info">
                        {gameDetails.price_overview.discount_percent > 0 && (
                          <span className="discount-badge">-{gameDetails.price_overview.discount_percent}%</span>
                        )}
                        <span className="price">
                          {(() => {
                            const priceInUSD = parseSteamPrice(gameDetails.price_overview.final_formatted);
                            return formatPrice(priceInUSD, getCurrentCurrency());
                          })()}
                        </span>
                        {gameDetails.price_overview.discount_percent > 0 && (
                          <span className="original-price">
                            {(() => {
                              const originalPriceInUSD = parseSteamPrice(gameDetails.price_overview.initial_formatted);
                              return formatPrice(originalPriceInUSD, getCurrentCurrency());
                            })()}
                          </span>
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}

            {similarRecommendations?.entries?.length > 0 && (
              <section className="game-modal-similar-section" aria-labelledby="game-modal-similar-title">
                <div className="game-modal-similar-header">
                  <div>
                    <h3 id="game-modal-similar-title">
                      <Sparkles size={18} /> More Like This
                    </h3>
                    <p>Games from your library that match {game.name}'s genres, themes, tags, and mood.</p>
                  </div>
                </div>
                <div className="game-modal-similar-grid">
                  {similarRecommendations.entries.map((entry, index) => {
                    const recommendedGame = entry.game;
                    const reason =
                      similarRecommendations.meta?.allReasons?.[index]?.[0] ||
                      entry.reason ||
                      similarRecommendations.message;
                    return (
                      <article className="game-modal-similar-card" key={recommendedGame.appid || recommendedGame.name}>
                        <button
                          type="button"
                          className="game-modal-similar-main"
                          onClick={() => onSelectGame?.(recommendedGame)}
                          disabled={typeof onSelectGame !== 'function'}
                          aria-label={`View ${recommendedGame.name}`}
                        >
                          <LazyImage
                            src={resolveGameArtwork(recommendedGame, { surface: 'portrait' })}
                            fallbackSrc={resolveGameArtwork(recommendedGame, { surface: 'hero' })}
                            placeholder={getGameArtworkPlaceholder({ game: recommendedGame, surface: 'portrait' })}
                            alt={recommendedGame.name}
                            className="game-modal-similar-artwork"
                          />
                          <span className="game-modal-similar-copy">
                            <strong>{recommendedGame.name}</strong>
                            <small>{reason}</small>
                          </span>
                        </button>
                        {typeof onLaunch === 'function' && (
                          <button
                            type="button"
                            className="game-modal-similar-launch"
                            onClick={() => {
                              UserBehaviorProfile.trackRecommendationLaunch(
                                'similar-to-game',
                                recommendedGame.appid || recommendedGame.name,
                                {
                                  mood: getResolvedMood(recommendedGame) || null,
                                  genre: RecommendationEngine.getPrimaryGenre(recommendedGame) || null,
                                  source: 'game-modal',
                                  referenceGame: game.name,
                                }
                              );
                              onLaunch(recommendedGame);
                            }}
                            aria-label={`Launch ${recommendedGame.name}`}
                          >
                            <Play size={15} /> Play
                          </button>
                        )}
                      </article>
                    );
                  })}
                </div>
              </section>
            )}
          </div>

          <div className="game-modal-footer">
            {hasUnsavedRatingChanges && (
              <button
                className="save-rating-button dirty"
                onClick={() => handleRatingSave()}
                style={{
                  outline:
                    modalControls[selectedControlIndex] === 'saveRating' ? '2px solid var(--accent, #ff6b35)' : 'none',
                }}
              >
                <Star size={16} />
                Save Rating
              </button>
            )}
            {(typeof onLaunch === 'function' || game.appid) && (
              <LaunchSourceMenu
                game={game}
                onLaunch={(launchTarget) => {
                  if (typeof onLaunch === 'function') {
                    onLaunch(launchTarget);
                  }
                }}
                isFocused={modalControls[selectedControlIndex] === 'launch'}
                primaryLabel="Launch Game"
              />
            )}

            <div className="game-modal-overflow" ref={overflowRef}>
              <button
                type="button"
                className="game-modal-overflow-trigger"
                aria-haspopup="true"
                aria-expanded={overflowOpen}
                onClick={() => setOverflowOpen((open) => !open)}
              >
                <MoreHorizontal size={16} />
                More
              </button>
              {overflowOpen && (
                <div className="game-modal-overflow-menu" role="menu">
                  {steamAppid && (
                    <button
                      type="button"
                      role="menuitem"
                      className="game-modal-overflow-item"
                      onClick={() => {
                        handleOpenSteamLibrary();
                        setOverflowOpen(false);
                      }}
                      title="Open this game's Steam library page for Workshop, updates and settings without launching it"
                    >
                      <ExternalLink size={15} />
                      Steam Library
                    </button>
                  )}
                  {game.appid && (
                    <button
                      type="button"
                      role="menuitem"
                      className="game-modal-overflow-item"
                      onClick={() => {
                        handleOpenStore();
                        setOverflowOpen(false);
                      }}
                    >
                      <ExternalLink size={15} />
                      Steam Store
                    </button>
                  )}
                  {typeof onTogglePin === 'function' && (
                    <button
                      type="button"
                      role="menuitem"
                      className="game-modal-overflow-item"
                      onClick={() => {
                        onTogglePin(game);
                        setOverflowOpen(false);
                      }}
                    >
                      <Pin size={15} />
                      {isPinned ? 'Unpin Game' : 'Pin Game'}
                    </button>
                  )}
                  {typeof onToggleFavorite === 'function' && (
                    <button
                      type="button"
                      role="menuitem"
                      className="game-modal-overflow-item"
                      onClick={() => {
                        onToggleFavorite(favoriteKey);
                        setOverflowOpen(false);
                      }}
                    >
                      <Heart size={15} />
                      {isFavorite ? 'Remove from Favorites' : 'Add to Favorites'}
                    </button>
                  )}
                  {typeof onTogglePlayedElsewhere === 'function' && (
                    <button
                      type="button"
                      role="menuitem"
                      className="game-modal-overflow-item"
                      onClick={() => {
                        onTogglePlayedElsewhere(game.name);
                        setPlayedElsewhere((prev) => !prev);
                        setOverflowOpen(false);
                      }}
                      title="Mark this game as played on another launcher/platform so it stops counting as unplayed"
                    >
                      <Globe size={15} />
                      {playedElsewhere ? 'Played Elsewhere ✓' : 'Mark Played Elsewhere'}
                    </button>
                  )}

                  <div className="game-modal-overflow-share" onClick={() => setOverflowOpen(false)}>
                    <ShareMenu
                      onCopyText={async (text = null) => {
                        const copied = await LocalShareService.copyTextToClipboard(text || buildGameShareText());
                        toastSuccess(copied ? 'Game text copied to clipboard.' : 'Could not copy game text.');
                        return copied;
                      }}
                      onCopyImage={handleCopyGameShareCard}
                      onSaveImage={handleDownloadGameShareCard}
                      onShareText={handleShareGameText}
                      buildCaption={buildGameShareText}
                      onNativeShare={handleNativeShareGame}
                      triggerLabel="Share Game"
                      imageAvailable={true}
                      disabled={isCapturing}
                    />
                  </div>
                  <button
                    type="button"
                    role="menuitem"
                    className="game-modal-overflow-item"
                    onClick={() => {
                      setShowPostComposer(true);
                      setOverflowOpen(false);
                    }}
                    title="Build a shareable post — Game Bar captures or cover art as the card, caption drafted for you"
                  >
                    <Send size={15} />
                    Make a Post
                  </button>

                  <div className="game-modal-overflow-share" onClick={() => setOverflowOpen(false)}>
                    <ShareMenu
                      onCopyText={async (text = null) => {
                        const copied = await LocalShareService.copyTextToClipboard(text || buildGameSessionShareText());
                        toastSuccess(copied ? 'Session text copied to clipboard.' : 'Could not copy session text.');
                        return copied;
                      }}
                      onCopyImage={handleCopySessionLaunchShareCard}
                      onSaveImage={handleDownloadSessionLaunchShareCard}
                      onShareText={handleShareGameText}
                      buildCaption={buildGameSessionShareText}
                      onNativeShare={handleNativeShareSessionLaunch}
                      triggerLabel="Going Live"
                      imageAvailable={true}
                      disabled={isCapturing}
                    />
                  </div>

                  <button
                    type="button"
                    role="menuitem"
                    className="game-modal-overflow-item danger"
                    onClick={() => {
                      setShowUninstall(true);
                      setOverflowOpen(false);
                    }}
                    title="Open safe uninstall hand-off"
                  >
                    <Trash2 size={15} />
                    Uninstall…
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {showPostComposer && (
        <PostComposerModal
          game={game}
          gameStats={gameStats}
          library={library}
          onClose={() => setShowPostComposer(false)}
        />
      )}

      <UninstallModal
        isOpen={showUninstall}
        game={game}
        onClose={() => setShowUninstall(false)}
        onCompleted={() => setShowUninstall(false)}
      />

      <EditGameModal
        isOpen={showEditDetails}
        game={game}
        onClose={() => setShowEditDetails(false)}
        onSave={onUpdateMetadata}
        onUpdateCoverArt={onUpdateCoverArt}
        onToggleHidden={onToggleHidden}
      />

      <div style={{ position: 'fixed', left: 0, top: 0, opacity: 0, pointerEvents: 'none', zIndex: -1 }}>
        <div ref={shareCardRef}>
          <GameShareCard game={game} gameStats={gameStats} />
        </div>
        <div ref={sessionLaunchCardRef}>
          <SessionLaunchShareCard game={game} />
        </div>
      </div>
    </>
  );
};

export default GameModal;

import StorageService from './StorageService';

const KEY = 'gameMilestonesV1';
const MAX_TEXT = 280;
const MAX_PER_GAME = 200;

const clone = (value) => JSON.parse(JSON.stringify(value));
const isPlainObject = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

const gameKey = (gameName) => String(gameName || '').trim();

export const MILESTONE_TYPES = [
  { id: 'character', label: 'Character', hint: 'Someone who joined the story — recruit, rival, ally.' },
  { id: 'moment', label: 'Moment', hint: 'A scene that stayed with you.' },
  { id: 'choice', label: 'Choice', hint: 'A decision the story turned on.' },
  { id: 'ending', label: 'Ending', hint: 'How this run finished — credits, bad end, secrets.' },
  { id: 'boss', label: 'Boss', hint: 'A fight worth remembering — won or lost.' },
  { id: 'quest', label: 'Quest', hint: 'A mission, contract or chapter completed.' },
  { id: 'item', label: 'Item', hint: 'A weapon, card, vehicle or treasure that mattered.' },
  { id: 'area', label: 'Area', hint: 'A place worth revisiting — dungeon, city, region.' },
  { id: 'record', label: 'Record', hint: 'A personal best — speedrun, no-hit, high score.' },
];

const TYPE_IDS = new Set(MILESTONE_TYPES.map((type) => type.id));

export const getMilestoneType = (id) => MILESTONE_TYPES.find((type) => type.id === id) || null;

const readStore = () => {
  const stored = StorageService.get(KEY, {});
  return isPlainObject(stored) ? stored : {};
};

const writeStore = (store) => StorageService.set(KEY, store);

const listFor = (gameName) => {
  const key = gameKey(gameName);
  if (!key) return [];
  const record = readStore()[key];
  return Array.isArray(record) ? clone(record) : [];
};

const createId = () => `ms-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/**
 * MilestoneService — user-declared story beats per game. Distinct from
 * auto-generated diary/chronicle events: these are things the player chose
 * to mark. Local-only, keyed by game name.
 */
class MilestoneService {
  static types() {
    return MILESTONE_TYPES;
  }

  static list(gameName) {
    return listFor(gameName);
  }

  static add(gameName, { type, text, playthroughId = null, playthroughName = null, sessionId = null, at = null } = {}) {
    const key = gameKey(gameName);
    const milestoneType = getMilestoneType(type);
    const body = String(text || '')
      .trim()
      .slice(0, MAX_TEXT);
    if (!key || !milestoneType || !body) return null;

    const store = readStore();
    const list = Array.isArray(store[key]) ? store[key] : [];
    const milestone = {
      id: createId(),
      type: milestoneType.id,
      text: body,
      at: (() => {
        const ms = typeof at === 'number' ? at : Date.parse(at || '');
        return Number.isFinite(ms) && ms > 0 ? new Date(ms).toISOString() : new Date().toISOString();
      })(),
      playthroughId: typeof playthroughId === 'string' && playthroughId ? playthroughId : null,
      playthroughName: typeof playthroughName === 'string' && playthroughName ? playthroughName : null,
      sessionId: typeof sessionId === 'string' && sessionId ? sessionId : null,
    };
    store[key] = [...list, milestone].slice(-MAX_PER_GAME);
    writeStore(store);
    return milestone;
  }

  static update(gameName, milestoneId, patch = {}) {
    const key = gameKey(gameName);
    if (!key || !milestoneId) return null;
    const store = readStore();
    const list = Array.isArray(store[key]) ? store[key] : [];
    const index = list.findIndex((entry) => entry?.id === milestoneId);
    if (index === -1) return null;

    const next = { ...list[index] };
    if (typeof patch.type === 'string' && TYPE_IDS.has(patch.type)) next.type = patch.type;
    if (typeof patch.text === 'string') {
      const body = patch.text.trim().slice(0, MAX_TEXT);
      if (body) next.text = body;
    }
    store[key] = list.map((entry, i) => (i === index ? next : entry));
    writeStore(store);
    return next;
  }

  static remove(gameName, milestoneId) {
    const key = gameKey(gameName);
    if (!key || !milestoneId) return false;
    const store = readStore();
    const list = Array.isArray(store[key]) ? store[key] : [];
    const next = list.filter((entry) => entry?.id !== milestoneId);
    if (next.length === list.length) return false;
    store[key] = next;
    writeStore(store);
    return true;
  }

  /** Recent milestones across games, newest first — for feeds. */
  static getRecent({ limit = 30, games = null } = {}) {
    const store = readStore();
    const names =
      Array.isArray(games) && games.length > 0 ? games.map((g) => g?.name).filter(Boolean) : Object.keys(store);
    const events = [];
    names.forEach((name) => {
      const key = gameKey(name);
      const list = Array.isArray(store[key]) ? store[key] : [];
      list.forEach((milestone) => {
        if (!milestone?.id) return;
        events.push({ ...clone(milestone), gameName: name });
      });
    });
    return events.sort((a, b) => Date.parse(b.at || 0) - Date.parse(a.at || 0)).slice(0, limit);
  }
}

export default MilestoneService;

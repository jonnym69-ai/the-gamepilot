import MilestoneService, { MILESTONE_TYPES, getMilestoneType } from './MilestoneService';

const GAME = 'Hades';

beforeEach(() => {
  localStorage.clear();
});

describe('MilestoneService', () => {
  test('exposes the type catalog', () => {
    expect(MILESTONE_TYPES.length).toBeGreaterThanOrEqual(6);
    expect(getMilestoneType('boss').label).toBe('Boss');
    expect(getMilestoneType('nope')).toBeNull();
  });

  test('adds, lists, updates and removes milestones', () => {
    const created = MilestoneService.add(GAME, {
      type: 'boss',
      text: 'Theseus finally fell on attempt 40',
      playthroughId: 'pt-1',
      playthroughName: 'Blind',
    });
    expect(created.id).toBeTruthy();
    expect(created.type).toBe('boss');
    expect(created.playthroughName).toBe('Blind');

    expect(MilestoneService.list(GAME)).toHaveLength(1);

    MilestoneService.update(GAME, created.id, { text: 'Theseus fell — attempt 40, no heals', type: 'record' });
    const updated = MilestoneService.list(GAME)[0];
    expect(updated.text).toBe('Theseus fell — attempt 40, no heals');
    expect(updated.type).toBe('record');

    expect(MilestoneService.remove(GAME, created.id)).toBe(true);
    expect(MilestoneService.list(GAME)).toHaveLength(0);
  });

  test('rejects unknown types, empty text and unknown games', () => {
    expect(MilestoneService.add(GAME, { type: 'bogus', text: 'x' })).toBeNull();
    expect(MilestoneService.add(GAME, { type: 'boss', text: '   ' })).toBeNull();
    expect(MilestoneService.add('', { type: 'boss', text: 'x' })).toBeNull();
    expect(MilestoneService.list('')).toEqual([]);
  });

  test('truncates long text and caps the per-game list', () => {
    const long = MilestoneService.add(GAME, { type: 'moment', text: 'x'.repeat(500) });
    expect(long.text).toHaveLength(280);

    for (let i = 0; i < 210; i += 1) {
      MilestoneService.add(GAME, { type: 'item', text: `item ${i}` });
    }
    expect(MilestoneService.list(GAME)).toHaveLength(200);
  });

  test('getRecent merges games newest-first', () => {
    MilestoneService.add('Alpha', { type: 'ending', text: 'true end', at: '2025-01-01T00:00:00Z' });
    MilestoneService.add('Beta', { type: 'choice', text: 'spared the queen', at: '2025-02-01T00:00:00Z' });
    const recent = MilestoneService.getRecent({ games: [{ name: 'Alpha' }, { name: 'Beta' }] });
    expect(recent).toHaveLength(2);
    expect(recent[0].gameName).toBe('Beta');
    expect(recent[1].gameName).toBe('Alpha');
  });
});

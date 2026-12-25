import { describeContest, CONTEST_DRAMA_KINDS } from './contest';

describe('describeContest', () => {
  test('returns null without a winner', () => {
    expect(describeContest({ winnerName: '', winnerMinutes: 100 })).toBeNull();
    expect(describeContest({ winnerName: 'A', winnerMinutes: 0 })).toBeNull();
  });

  test('flags an unopposed champion', () => {
    const result = describeContest({ winnerName: 'Hades', winnerMinutes: 200 });
    expect(result.kind).toBe('uncontested');
    expect(result.text).toContain('ran unopposed');
    expect(CONTEST_DRAMA_KINDS.has(result.kind)).toBe(false);
  });

  test('flags a photo finish inside the margin', () => {
    const result = describeContest({
      winnerName: 'Rust',
      winnerMinutes: 300,
      runnerUpName: 'Project Zomboid',
      runnerUpMinutes: 250,
    });
    expect(result.kind).toBe('photo');
    expect(result.text).toContain('edged out Project Zomboid');
    expect(result.text).toContain('photo finish');
  });

  test('uses the one-hour floor for small margins', () => {
    const result = describeContest({
      winnerName: 'A',
      winnerMinutes: 100,
      runnerUpName: 'B',
      runnerUpMinutes: 30,
    });
    // margin 70 > max(60, 12) → normal win, no drama
    expect(result).toBeNull();
  });

  test('flags a runaway win', () => {
    const result = describeContest({
      winnerName: 'Elden Ring',
      winnerMinutes: 400,
      runnerUpName: 'Celeste',
      runnerUpMinutes: 60,
    });
    expect(result.kind).toBe('runaway');
    expect(result.text).toContain('ran away with it');
  });

  test('flags a dead heat', () => {
    const result = describeContest({
      winnerName: 'A',
      winnerMinutes: 100,
      runnerUpName: 'B',
      runnerUpMinutes: 120,
    });
    expect(result.kind).toBe('deadheat');
    expect(result.text).toContain('dead heat');
  });

  test('returns null for a normal contested win', () => {
    const result = describeContest({
      winnerName: 'A',
      winnerMinutes: 300,
      runnerUpName: 'B',
      runnerUpMinutes: 150,
    });
    // margin 150 > max(60, 36); 300 < 450 ratio → normal
    expect(result).toBeNull();
  });
});

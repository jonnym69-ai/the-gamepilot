const {
  pickFrames,
  frameSignature,
  signatureDiff,
  meanLuma,
  formatStamp,
  slugify,
  sanitizeFileTitle,
  MAX_SAVED_FRAMES,
  MIN_PICK_GAP_MS,
} = require('./electron/frameBuffer');

const frame = (at, lum = 128, seed = 0) => ({
  at,
  lum,
  jpeg: Buffer.from('x'),
  sig: Array.from({ length: 64 }, (_, i) => (lum + seed + i) % 256),
});

describe('frameBuffer helpers', () => {
  test('slugify strips filename-illegal characters', () => {
    expect(slugify('My Game: A/B? Test*')).toBe('My Game AB Test');
    expect(slugify('   ')).toBe('game');
    expect(slugify(null)).toBe('game');
  });

  test('sanitizeFileTitle drops trailing dots and spaces', () => {
    expect(sanitizeFileTitle('Game Name...  ')).toBe('Game Name');
  });

  test('formatStamp produces the capture-indexer filename timestamp', () => {
    const stamp = formatStamp(new Date(2026, 11, 29, 14, 30, 5).getTime());
    expect(stamp).toBe('2026-12-29 14-30-05');
  });

  test('signatureDiff and meanLuma behave', () => {
    const a = new Array(64).fill(100);
    const b = new Array(64).fill(110);
    expect(signatureDiff(a, b)).toBe(10);
    expect(meanLuma(a)).toBe(100);
    expect(signatureDiff(a, null)).toBe(Infinity);
  });

  test('frameSignature samples a BGRA bitmap into 64 luma values', () => {
    // 8x8 white bitmap (BGRA)
    const width = 8;
    const height = 8;
    const bitmap = Buffer.alloc(width * height * 4, 255);
    const sig = frameSignature(bitmap, width, height);
    expect(sig).toHaveLength(64);
    expect(sig.every((v) => v === 255)).toBe(true);
  });

  test('pickFrames takes newest frames spaced by the minimum gap', () => {
    const now = 1_000_000;
    const frames = [];
    // 20 frames, one every 5s
    for (let i = 0; i < 20; i++) frames.push(frame(now - i * 5000, 128, i));
    const picked = pickFrames(frames);
    expect(picked.length).toBeLessThanOrEqual(MAX_SAVED_FRAMES);
    expect(picked.length).toBeGreaterThan(0);
    // Picks are newest-first with >= MIN_PICK_GAP_MS between consecutive picks
    for (let i = 1; i < picked.length; i++) {
      expect(picked[i - 1].at - picked[i].at).toBeGreaterThanOrEqual(MIN_PICK_GAP_MS);
    }
  });

  test('pickFrames skips near-black frames when brighter ones exist', () => {
    const now = 1_000_000;
    const frames = [
      frame(now - 1000, 2, 1), // nearly black, newest
      frame(now - 20000, 140, 2),
      frame(now - 40000, 150, 3),
    ];
    const picked = pickFrames(frames);
    expect(picked.every((f) => f.lum >= 6)).toBe(true);
    expect(picked).toHaveLength(2);
  });

  test('pickFrames falls back to dark frames rather than returning nothing', () => {
    const now = 1_000_000;
    const frames = [frame(now - 1000, 2, 1), frame(now - 20000, 3, 2)];
    const picked = pickFrames(frames);
    expect(picked.length).toBeGreaterThan(0);
  });

  test('pickFrames dedupes near-identical consecutive frames', () => {
    const now = 1_000_000;
    const sig = new Array(64).fill(128);
    const frames = [
      { at: now - 1000, lum: 128, jpeg: Buffer.from('a'), sig },
      { at: now - 17000, lum: 128, jpeg: Buffer.from('b'), sig: sig.map((v) => v + 1) }, // ~identical
      { at: now - 34000, lum: 128, jpeg: Buffer.from('c'), sig: sig.map((v) => v + 60) }, // distinct
    ];
    const picked = pickFrames(frames);
    // The near-duplicate at -17s is skipped; -34s survives despite the gap rule
    // because dedupe ran before the gap check on the same candidate set.
    expect(picked.some((f) => f.jpeg.toString() === 'a')).toBe(true);
    expect(picked.some((f) => f.jpeg.toString() === 'b')).toBe(false);
  });
});

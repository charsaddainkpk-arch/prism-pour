// Save-system and progress tests (run with: node tests/progress.test.mjs)
import assert from 'node:assert/strict';
import { Store, migrate, defaultSave, SAVE_KEY, SAVE_VERSION, mergeDefaults } from '../js/store.js';
import { recordWin, starsFor, rewardFor, checkAchievements, spendCoins, effectiveStreak, skipCostFor, recordSkip } from '../js/progress.js';

let passed = 0;
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    console.error(`  FAIL ${name}\n${e.stack}`);
    process.exitCode = 1;
  }
}

class MemStorage {
  constructor() { this.m = new Map(); }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  get length() { return this.m.size; }
  key(i) { return [...this.m.keys()][i] ?? null; }
}

console.log('progress & save');

test('stars thresholds', () => {
  assert.equal(starsFor(10, 10), 3);
  assert.equal(starsFor(11, 10), 2);
  assert.equal(starsFor(15, 10), 2);
  assert.equal(starsFor(16, 10), 1);
});

test('rewards scale with stars, daily bonus added', () => {
  assert.equal(rewardFor(3, { kind: 'level', n: 1 }), 25);
  assert.equal(rewardFor(3, { kind: 'daily', date: '2026-01-01' }), 50);
});

test('recordWin unlocks next level and achievements, keeps best moves', () => {
  const save = defaultSave();
  const r1 = recordWin(save, { ref: { kind: 'level', n: 1 }, moves: 9, par: 8, timeMs: 30000, hints: 0, undos: 0 });
  assert.equal(r1.stars, 2);
  assert.equal(save.progress.highest, 2);
  assert.equal(save.progress.completed[1].best, 9);
  assert.ok(save.progress.achievements['first-win']);
  assert.ok(r1.unlocked.some((a) => a.id === 'first-win'));
  assert.ok(save.progress.achievements['quick-current']);
  const r2 = recordWin(save, { ref: { kind: 'level', n: 1 }, moves: 12, par: 8, timeMs: 90000, hints: 1, undos: 2 });
  assert.equal(save.progress.completed[1].best, 9, 'worse replay must not overwrite best');
  assert.equal(r2.replay, true);
  assert.equal(r2.reward, 0, 'replays pay no coins');
  assert.equal(save.progress.stats.won, 1, 'replays do not inflate win counts');
});

test('daily streak counts consecutive days and resets after a gap', () => {
  const save = defaultSave();
  const base = { kind: 'daily' };
  recordWin(save, { ref: { ...base, date: '2026-12-01' }, moves: 10, par: 10, timeMs: 1, hints: 0, undos: 0, now: new Date('2026-12-01T10:00:00') });
  recordWin(save, { ref: { ...base, date: '2026-12-02' }, moves: 10, par: 10, timeMs: 1, hints: 0, undos: 0, now: new Date('2026-12-02T10:00:00') });
  assert.equal(save.progress.stats.streak, 2);
  recordWin(save, { ref: { ...base, date: '2026-12-05' }, moves: 10, par: 10, timeMs: 1, hints: 0, undos: 0, now: new Date('2026-12-05T10:00:00') });
  assert.equal(save.progress.stats.streak, 1);
  assert.equal(save.progress.stats.bestStreak, 2);
});

test('coins can be spent only when affordable', () => {
  const save = defaultSave();
  assert.equal(spendCoins(save, 3), true);
  assert.equal(save.progress.coins, 7);
  assert.equal(spendCoins(save, 100), false);
  assert.equal(save.progress.coins, 7);
});

test('achievements unlock once', () => {
  const save = defaultSave();
  save.progress.stats.won = 10;
  const first = checkAchievements(save);
  assert.ok(first.some((a) => a.id === 'wins-10'));
  assert.equal(checkAchievements(save).length, 0);
});

test('save round-trips through Store', () => {
  const st = new MemStorage();
  const a = new Store(st);
  a.load();
  a.data.progress.coins = 42;
  a.save();
  const b = new Store(st);
  assert.equal(b.load().progress.coins, 42);
});

test('corrupt save is backed up and replaced with defaults (no crash)', () => {
  const st = new MemStorage();
  st.setItem(SAVE_KEY, '{not json');
  const s = new Store(st);
  const d = s.load();
  assert.equal(s.recovered, true);
  assert.equal(d.progress.coins, 10);
  assert.ok([...st.m.keys()].some((k) => k.startsWith(`${SAVE_KEY}:corrupt-`)), 'backup written');
});

test('v1 save migrates to current version and keeps progress', () => {
  const v1 = { v: 1, levels: { completed: { 1: { best: 9 } }, highest: 5 }, settings: { theme: 'light' } };
  const m = migrate(v1);
  assert.equal(m.v, SAVE_VERSION);
  assert.equal(m.progress.highest, 5);
  assert.equal(m.progress.completed[1].best, 9);
  assert.equal(m.settings.theme, 'light');
  assert.equal(m.settings.sfxVol, 0.7, 'new settings filled with defaults');
});

test('newer-than-supported save is rejected instead of corrupted', () => {
  assert.throws(() => migrate({ v: 99 }));
});

test('mergeDefaults keeps unknown user keys and fills missing ones', () => {
  const m = mergeDefaults({ a: 1, b: { c: 2 } }, { b: { d: 5 }, x: 9 });
  assert.deepEqual(m, { a: 1, b: { c: 2, d: 5 }, x: 9 });
});

test('effective streak drops to 0 after a missed day', () => {
  const save = defaultSave();
  recordWin(save, { ref: { kind: 'daily', date: '2026-12-01' }, moves: 10, par: 10, timeMs: 1, hints: 0, undos: 0, now: new Date('2026-12-01T10:00:00') });
  recordWin(save, { ref: { kind: 'daily', date: '2026-12-02' }, moves: 10, par: 10, timeMs: 1, hints: 0, undos: 0, now: new Date('2026-12-02T10:00:00') });
  assert.equal(effectiveStreak(save, new Date('2026-12-03T09:00:00')), 2, 'yesterday still counts');
  assert.equal(effectiveStreak(save, new Date('2026-12-04T09:00:00')), 0, 'missed a day → streak is dead');
  assert.equal(save.progress.stats.streak, 2, 'stored value kept for history');
});

test('skip costs 50 on every difficulty and daily challenges cannot be skipped', () => {
  assert.equal(skipCostFor({ kind: 'level', n: 10 }), 50, 'easy');
  assert.equal(skipCostFor({ kind: 'level', n: 500 }), 50, 'medium');
  assert.equal(skipCostFor({ kind: 'level', n: 1000 }), 50, 'hard');
  assert.equal(skipCostFor({ kind: 'level', n: 2500 }), 50, 'expert');
  assert.equal(skipCostFor({ kind: 'daily', date: '2026-12-24' }), null);
});

test('skip spends coins, advances the highest level and gives no reward', () => {
  const save = defaultSave();
  save.progress.coins = 100;
  save.progress.highest = 5;
  assert.equal(recordSkip(save, { kind: 'level', n: 5 }), true);
  assert.equal(save.progress.coins, 50, 'cost 50 from 100');
  assert.equal(save.progress.highest, 6, 'next level unlocked');
  assert.equal(save.progress.completed[5], undefined, 'no completion record');
  assert.equal(Object.keys(save.progress.completed || {}).length, 0, 'no best record added');
  assert.equal(save.progress.skipped, 1);
});

test('skip is refused without enough coins and leaves progress unchanged', () => {
  const save = defaultSave();
  save.progress.coins = 49;
  save.progress.highest = 5;
  assert.equal(recordSkip(save, { kind: 'level', n: 5 }), false);
  assert.equal(save.progress.coins, 49);
  assert.equal(save.progress.highest, 5);
});

test('skipping the last level does not pass TOTAL_LEVELS', () => {
  const save = defaultSave();
  save.progress.coins = 500;
  save.progress.highest = 3000;
  assert.equal(recordSkip(save, { kind: 'level', n: 3000 }), true);
  assert.equal(save.progress.highest, 3000);
});

console.log(`\n${passed} progress tests passed${process.exitCode ? ' (with failures)' : ''}`);

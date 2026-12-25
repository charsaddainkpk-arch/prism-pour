// Engine, solver, generator, level catalogue and game-controller tests (run with: node tests/engine.test.mjs)
import assert from 'node:assert/strict';
import {
  canPour, applyPourInPlace, isSolved, solve, generatePuzzle, replaySolution, validateStructure, legalMoves,
} from '../js/engine.js';
import { paramsForLevel, dailyParams, DIFFICULTIES, TOTAL_LEVELS, difficultyOf, localDateString } from '../js/levels.js';
import { Game, rle, easeInOut, TIMING } from '../js/game.js';
import { runTask } from '../js/tasks.js';

let passed = 0;
const failures = [];
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  ok  ${name}`);
  } catch (e) {
    failures.push(name);
    console.error(`  FAIL ${name}\n${e.stack}`);
  }
}

console.log('engine rules');

await test('pour onto matching top stacks all matching layers that fit', () => {
  const t = [[0, 1, 2, 2], [2, 2], [], []];
  // top two of tube 0 are colour 2 (run = 1 here); tube 1 has room for 2 more
  const r = canPour(t, 4, 0, 1);
  assert.equal(r.ok, true);
  assert.equal(r.count, 2, 'run of two fits into the two free slots');
  const t2 = [[0, 1, 2, 2], [2], [], []];
  assert.equal(canPour(t2, 4, 0, 1).count, 2);
});

await test('pour limited by destination capacity', () => {
  const t = [[1, 2, 2, 2], [2, 2, 2], []];
  const r = canPour(t, 4, 0, 1);
  assert.equal(r.ok, true);
  assert.equal(r.count, 1, 'only one slot free in destination');
});

await test('pour into empty glass allowed when source has mixed colours', () => {
  const t = [[1, 0], [], []];
  assert.equal(canPour(t, 4, 0, 1).ok, true);
  assert.equal(canPour(t, 4, 0, 1).count, 1);
});

await test('invalid pours are rejected with reasons', () => {
  const t = [[0, 1], [2], [], [3, 3, 3, 3]];
  assert.equal(canPour(t, 4, 2, 0).reason, 'empty-source');
  assert.equal(canPour(t, 4, 0, 1).reason, 'mismatch');
  assert.equal(canPour(t, 4, 0, 0).reason, 'same');
  assert.equal(canPour(t, 4, 3, 2).reason, 'pointless', 'single-colour tube into empty is pointless');
  assert.equal(canPour([[0, 0], [0, 0, 0, 0]], 4, 0, 1).reason, 'full');
  assert.equal(canPour([[0, 1], [1, 0]], 4, 0, 1).reason, 'mismatch');
});

await test('applyPourInPlace conserves total layer count', () => {
  const t = [[0, 1, 1], [1], [], []];
  const before = t.flat().length;
  applyPourInPlace(t, 4, 0, 1);
  assert.equal(t.flat().length, before);
  assert.deepEqual(t, [[0], [1, 1, 1], [], []]);
});

await test('solved detection requires full single-colour tubes, one per colour', () => {
  assert.equal(isSolved([[0, 0, 0, 0], [1, 1, 1, 1], [], []], 4), true);
  assert.equal(isSolved([[0, 0, 0], [1, 1, 1, 1], [0], []], 4), false);
  assert.equal(isSolved([[0, 0, 0, 0], [0, 0, 0, 0]], 4), false);
});

await test('solver finds a verified solution for a small hand-made board', () => {
  const t = [[0, 1, 0, 1], [1, 0, 1, 0], [], []];
  const r = solve(t, 4);
  assert.ok(r.solution, 'solution exists');
  assert.equal(replaySolution(t, 4, r.solution), true);
});

await test('solver reports unsolvable boards without crashing', () => {
  // Cap 4: three colours, each with 4 layers, but no empty tube and every tube mixed in a deadlock.
  const t = [[0, 1, 2, 0], [1, 2, 0, 1], [2, 0, 1, 2]];
  const r = solve(t, 4, { maxNodes: 50000 });
  assert.ok(r.solution === null || replaySolution(t, 4, r.solution));
});

console.log('generator & catalogue');

await test('generated puzzles are structurally valid and solve-verified', () => {
  for (const n of [1, 37, 150, 320, 700, 1100, 1900, 2600, 3000]) {
    const p = paramsForLevel(n);
    const g = generatePuzzle(p);
    assert.equal(validateStructure(g.tubes, g.cap, g.colors), true, `structure n=${n}`);
    assert.equal(isSolved(g.tubes, g.cap), false, `not already solved n=${n}`);
    assert.equal(replaySolution(g.tubes, g.cap, g.solution), true, `replay n=${n}`);
    assert.ok(g.par >= p.minSolution, `not trivial n=${n}`);
    assert.equal(g.tubes.length, g.colors + 2, 'two empty glasses');
  }
});

await test('all 3000 levels generate, validate and replay (solvability guarantee)', () => {
  let maxMs = 0;
  for (let n = 1; n <= TOTAL_LEVELS; n++) {
    const t0 = Date.now();
    const g = generatePuzzle(paramsForLevel(n));
    maxMs = Math.max(maxMs, Date.now() - t0);
    if (!replaySolution(g.tubes, g.cap, g.solution)) throw new Error(`level ${n} does not replay`);
  }
  console.log(`      (slowest level took ${maxMs} ms on this machine)`);
  assert.ok(maxMs < 2000);
});

await test('generation is deterministic for the same level', () => {
  const a = generatePuzzle(paramsForLevel(250));
  const b = generatePuzzle(paramsForLevel(250));
  assert.deepEqual(a.tubes, b.tubes);
  assert.deepEqual(a.solution, b.solution);
});

await test('difficulty bands and colour counts increase with level number', () => {
  assert.equal(difficultyOf(1).id, 'easy');
  assert.equal(difficultyOf(301).id, 'medium');
  assert.equal(difficultyOf(901).id, 'hard');
  assert.equal(difficultyOf(1801).id, 'expert');
  assert.equal(DIFFICULTIES.length, 4);
  let prev = 0;
  for (let n = 1; n <= TOTAL_LEVELS; n += 50) {
    const c = paramsForLevel(n).colors;
    assert.ok(c >= prev, `colours never drop (n=${n})`);
    assert.ok(c <= 12);
    prev = c;
  }
  assert.equal(paramsForLevel(1).colors, 3);
  assert.equal(paramsForLevel(TOTAL_LEVELS).colors, 12);
});

await test('daily puzzles: same date → same puzzle, different date → different', () => {
  const a = generatePuzzle(dailyParams('2026-12-24'));
  const b = generatePuzzle(dailyParams('2026-12-24'));
  const c = generatePuzzle(dailyParams('2026-12-25'));
  assert.deepEqual(a.tubes, b.tubes);
  assert.notDeepEqual(a.tubes, c.tubes);
  assert.equal(replaySolution(c.tubes, c.cap, c.solution), true);
});

await test('local date string uses local calendar fields', () => {
  assert.equal(localDateString(new Date(2026, 11, 4, 9, 0)), '2026-12-04');
});

await test('dead positions are reported as dead, not given a fake hint', () => {
  const dead = [[0, 1, 2, 3], [3, 2, 1, 0], [0, 3, 1, 2], [2, 0, 3, 1]];
  const r = runTask('solve', { tubes: dead, cap: 4 });
  assert.equal(r.dead, true);
  assert.equal(r.move, null);
});

await test('random mid-game positions: every hint is either a verified solution step or a proven dead end', () => {
  const { rng: mk } = { rng: (s) => { let a = s; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296; }; } };
  const rand = mk(7);
  let dead = 0, ok = 0;
  for (let trial = 0; trial < 60; trial++) {
    const g = generatePuzzle(paramsForLevel(200 + trial * 40));
    const t = g.tubes.map((x) => x.slice());
    for (let s = 0; s < 20; s++) {
      const moves = legalMoves(t, g.cap);
      if (!moves.length) break;
      const [i, j] = moves[Math.floor(rand() * moves.length)];
      applyPourInPlace(t, g.cap, i, j);
    }
    const r = runTask('solve', { tubes: t, cap: g.cap });
    if (r.dead) { dead++; continue; }
    assert.equal(r.fallback, undefined, 'never an unverified fallback on these boards');
    assert.equal(canPour(t, g.cap, r.move[0], r.move[1]).ok, true);
    ok++;
  }
  console.log(`      (${ok} solvable hints, ${dead} proven dead ends)`);
  assert.ok(ok > 0 && dead > 0);
});

await test('worker task dispatcher returns a legal hint', () => {
  const r = runTask('solve', { tubes: [[0, 1, 0, 1], [1, 0, 1, 0], [], []], cap: 4 });
  assert.ok(r.move);
  assert.equal(canPour([[0, 1, 0, 1], [1, 0, 1, 0], [], []], 4, r.move[0], r.move[1]).ok, true);
});

console.log('game controller');

function makeGame(tubes = [[0, 1], [1, 0], [], []], extra = {}) {
  const events = [];
  const listeners = {};
  for (const n of ['change', 'invalid', 'move', 'undo', 'restart', 'shuffle', 'select', 'tube', 'win', 'stuck', 'landed', 'guide']) {
    listeners[n] = (d) => events.push([n, d]);
  }
  const g = new Game({ ref: { kind: 'level', n: 1 }, cap: 4, tubes, par: 4, listeners, ...extra });
  return { g, events };
}

await test('tap selects, tap again deselects, invalid pour is refused', () => {
  const { g } = makeGame();
  assert.equal(g.tap(0, 0), true);
  assert.equal(g.selected, 0);
  assert.equal(g.tap(0, 0), true);
  assert.equal(g.selected, null);
  g.tap(0, 0);
  g.tap(1, 0); // mismatch: top of tube 0 is 1, top of tube 1 is 0 → invalid, selection moves to tube 1
  assert.equal(g.selected, 1);
});

await test('tapping an empty glass gives feedback and does not select', () => {
  const { g, events } = makeGame();
  g.tap(2, 0);
  assert.equal(g.selected, null);
  assert.ok(events.some(([n, d]) => n === 'invalid' && d.reason === 'empty-source'));
});

await test('pour updates authoritative state immediately and blocks input during animation', () => {
  const { g } = makeGame([[0, 0, 1], [1, 1], [], []]);
  assert.equal(g.pour(0, 1, 1000), true);
  assert.deepEqual(g.tubes[0], [0, 0]);
  assert.deepEqual(g.tubes[1], [1, 1, 1]);
  assert.equal(g.busy, true);
  assert.equal(g.pour(0, 2, 1010), false, 'second input ignored while animating');
  assert.equal(g.undo(1010), false, 'undo blocked while animating');
  g.frame(1000 + g.anim.total + 1);
  assert.equal(g.busy, false);
});

await test('a tap during an animation snaps it to the final state and is not lost', () => {
  const { g } = makeGame([[0, 0, 1], [1, 1], [0], []]);
  g.pour(0, 1, 0); // animation running, state already final
  assert.equal(g.anim !== null, true);
  assert.equal(g.tap(2, 10), true, 'tap selects the glass at once');
  assert.equal(g.anim, null, 'pending animation was finished');
  assert.equal(g.selected, 2);
});

await test('animation frames never change the logical state', () => {
  const { g } = makeGame([[0, 0, 1], [1, 1], [], []]);
  g.pour(0, 1, 0);
  const before = JSON.stringify(g.tubes);
  for (let t = 0; t < 1200; t += 16) g.frame(t);
  assert.equal(JSON.stringify(g.tubes), before, 'rendering frames do not touch logic');
  assert.deepEqual(g.tubes[1], [1, 1, 1]);
});

await test('completing a tube emits tube event; solving emits win exactly once', () => {
  const { g, events } = makeGame([[0, 1], [0, 0, 0], [1, 1, 1], []]);
  // tube0 top 1 → tube2 (colour 1) ; then 0 → tube1
  g.pour(0, 2, 0);
  g.frame(10000);
  g.pour(0, 1, 10000);
  g.frame(20000);
  assert.ok(events.some(([n]) => n === 'tube'));
  assert.ok(events.some(([n]) => n === 'win'));
  assert.equal(events.filter(([n]) => n === 'win').length, 1);
  assert.equal(g.won, true);
  assert.equal(g.busy, true, 'won game stops accepting moves');
});

await test('undo restores exact previous state, moves and history (unlimited)', () => {
  const { g } = makeGame([[0, 1, 1], [0, 0], [], []]);
  const init = JSON.stringify(g.tubes);
  g.pour(0, 2, 0); g.frame(5000); // [1,1] moves into the empty glass
  g.pour(0, 1, 5000); g.frame(10000); // 0 lands on the matching 0s
  assert.equal(g.moves, 2);
  assert.equal(g.undo(), true);
  assert.equal(g.moves, 1);
  assert.equal(g.undo(), true);
  assert.equal(JSON.stringify(g.tubes), init);
  assert.equal(g.moves, 0);
  assert.equal(g.undo(), false, 'nothing to undo');
});

await test('restart returns to the exact initial layout and clears history', () => {
  const { g } = makeGame([[0, 0, 1], [1, 1], [], []]);
  g.pour(0, 1, 0); g.frame(5000);
  g.restart();
  assert.deepEqual(g.tubes, [[0, 0, 1], [1, 1], [], []]);
  assert.equal(g.moves, 0);
  assert.equal(g.history.length, 0);
});

await test('shuffle permutes tubes without changing the puzzle and is undoable', () => {
  const { g } = makeGame([[0, 0, 0, 0], [1, 1, 1, 1], [2, 2, 2, 2], [], []]);
  const sortedBefore = JSON.stringify(g.tubes.map((t) => t.join()).sort());
  g.shuffle();
  assert.equal(JSON.stringify(g.tubes.map((t) => t.join()).sort()), sortedBefore);
  assert.equal(g.moves, 0, 'shuffle is not a move');
  g.undo();
  assert.deepEqual(g.tubes, [[0, 0, 0, 0], [1, 1, 1, 1], [2, 2, 2, 2], [], []]);
});

await test('hint returns a legal move from the solver and counts toward stats', async () => {
  const { g } = makeGame([[0, 1, 0, 1], [1, 0, 1, 0], [], []]);
  const mv = await g.hintNow(0);
  assert.ok(mv);
  assert.equal(canPour(g.tubes, 4, mv.src, mv.dst).ok, true);
  assert.equal(g.hints, 1);
});

await test('stale hint results are discarded when the state changed meanwhile', async () => {
  const { g } = makeGame([[0, 1, 0, 1], [1, 0, 1, 0], [], []]);
  const p = g.requestMove(0);
  g.tap(0, 0); // state (selection) change bumps version only via changed(); force a real version change:
  g.changed();
  assert.equal(await p, null);
});

await test('invalid pour on a board with no legal moves is refused without state change', () => {
  const board = [[0, 1, 2, 3], [3, 2, 1, 0], [0, 3, 1, 2], [2, 0, 3, 1]];
  const { g, events } = makeGame(board, { cap: 4 });
  assert.equal(g.pour(0, 1, 0), false);
  assert.deepEqual(g.tubes, board);
  assert.ok(events.some(([n, d]) => n === 'invalid' && d.reason === 'full'));
});

await test('flush finishes a running animation immediately and keeps state final', () => {
  const { g } = makeGame([[0, 0, 1], [1, 1], [], []]);
  g.pour(0, 1, 0);
  g.flush();
  assert.equal(g.anim, null);
  assert.deepEqual(g.tubes[1], [1, 1, 1]);
});

await test('rle groups consecutive colours into layers', () => {
  assert.deepEqual(rle([0, 0, 1, 1, 1, 2]), [{ c: 0, u: 2 }, { c: 1, u: 3 }, { c: 2, u: 1 }]);
});

await test('easing is bounded and monotonic enough for the pour timeline', () => {
  assert.equal(easeInOut(0), 0);
  assert.equal(easeInOut(1), 1);
  assert.ok(easeInOut(0.5) > 0.4 && easeInOut(0.5) < 0.6);
  assert.ok(TIMING.LIFT > 0);
});

await test('extra glass: adds one empty glass, survives undo and restart, only once per level', () => {
  const { g } = makeGame([[0, 1], [1, 0], [], []]);
  g.pour(0, 2, 0); g.anim = null; // one real move so there is history
  assert.equal(g.tubes.length, 4);
  assert.equal(g.addExtraGlass(), true);
  assert.equal(g.tubes.length, 5, 'glass added to the board');
  assert.deepEqual(g.tubes[4], []);
  assert.equal(g.addExtraGlass(), false, 'second extra glass refused');
  g.undo(0); g.anim = null;
  assert.equal(g.tubes.length, 5, 'undo keeps the extra glass');
  assert.equal(g.history.length, 0);
  g.pour(0, 4, 0); g.anim = null; // the new glass is usable
  assert.equal(g.tubes[4].length, 1);
  g.restart();
  assert.equal(g.tubes.length, 5, 'restart keeps the extra glass');
  assert.equal(g.extraGlass, true);
  assert.equal(g.snapshot().extraGlass, true, 'saved with the level');
});

await test('extra glass is refused mid-animation and on a finished level', () => {
  const { g } = makeGame([[0, 1], [1, 0], [], []]);
  g.pour(0, 2, 0); // animation running
  assert.equal(g.addExtraGlass(), false, 'busy');
  g.anim = null;
  assert.equal(g.addExtraGlass(), true);
  const solved = makeGame([[0, 0], [1, 1], [], []]).g;
  solved.won = true;
  assert.equal(solved.addExtraGlass(), false, 'won level');
});

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length) process.exitCode = 1;

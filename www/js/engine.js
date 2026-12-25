// Pure, DOM-free puzzle rules, solver and generator.
// Tube representation: array of tubes; each tube is an array of colour ids, index 0 = bottom.

export const DEFAULT_CAP = 4;

export function cloneTubes(tubes) {
  return tubes.map((t) => t.slice());
}

export function isMonochrome(tube) {
  for (let k = 1; k < tube.length; k++) if (tube[k] !== tube[0]) return false;
  return true;
}

/** A tube is complete when it is full and holds one colour. Solved = every non-empty tube complete, one per colour. */
export function isSolved(tubes, cap) {
  const seen = new Set();
  for (const t of tubes) {
    if (t.length === 0) continue;
    if (t.length !== cap || !isMonochrome(t)) return false;
    if (seen.has(t[0])) return false;
    seen.add(t[0]);
  }
  return true;
}

export function isComplete(tube, cap) {
  return tube.length === cap && isMonochrome(tube);
}

/** Number of layers that move from the top of i into j (all matching top layers that fit). */
export function pourCount(tubes, cap, i, j) {
  const src = tubes[i];
  const dst = tubes[j];
  const c = src[src.length - 1];
  let run = 0;
  for (let k = src.length - 1; k >= 0 && src[k] === c; k--) run++;
  return Math.min(run, cap - dst.length);
}

/** Validates a pour without mutating state. */
export function canPour(tubes, cap, i, j) {
  if (!Number.isInteger(i) || !Number.isInteger(j) || i === j) return { ok: false, reason: 'same' };
  const src = tubes[i];
  const dst = tubes[j];
  if (!src || !dst) return { ok: false, reason: 'invalid' };
  if (src.length === 0) return { ok: false, reason: 'empty-source' };
  if (dst.length >= cap) return { ok: false, reason: 'full' };
  const c = src[src.length - 1];
  if (dst.length > 0 && dst[dst.length - 1] !== c) return { ok: false, reason: 'mismatch' };
  // Moving a single-colour tube into an empty tube changes nothing useful.
  if (dst.length === 0 && isMonochrome(src)) return { ok: false, reason: 'pointless' };
  return { ok: true, reason: 'ok', color: c, count: pourCount(tubes, cap, i, j) };
}

export function applyPourInPlace(tubes, cap, i, j) {
  const n = pourCount(tubes, cap, i, j);
  const src = tubes[i];
  const dst = tubes[j];
  for (let k = 0; k < n; k++) dst.push(src.pop());
  return n;
}

export function undoPourInPlace(tubes, i, j, n) {
  for (let k = 0; k < n; k++) tubes[i].push(tubes[j].pop());
}

export function legalMoves(tubes, cap) {
  const moves = [];
  for (let i = 0; i < tubes.length; i++) {
    for (let j = 0; j < tubes.length; j++) {
      if (canPour(tubes, cap, i, j).ok) moves.push([i, j]);
    }
  }
  return moves;
}

/** Replays a list of [from, to] moves on a copy and reports whether it ends solved. */
export function replaySolution(tubes, cap, moves) {
  const t = cloneTubes(tubes);
  for (const [i, j] of moves) {
    if (!canPour(t, cap, i, j).ok) return false;
    applyPourInPlace(t, cap, i, j);
  }
  return isSolved(t, cap);
}

/** Each colour must appear exactly `cap` times and the tube count must be sane. */
export function validateStructure(tubes, cap, colors) {
  const counts = new Array(colors).fill(0);
  for (const t of tubes) {
    if (t.length > cap) return false;
    for (const c of t) {
      if (c < 0 || c >= colors) return false;
      counts[c]++;
    }
  }
  return counts.every((n) => n === cap);
}

function moveScore(tubes, cap, i, j, n) {
  const src = tubes[i];
  const dst = tubes[j];
  const c = src[src.length - 1];
  let s = dst.length > 0 ? 4 : -2;
  if (dst.every((x) => x === c) && dst.length + n === cap) s += 12; // completes a tube
  const restLen = src.length - n;
  if (restLen === 0) s += 2;
  else if (isMonochrome(src.slice(0, restLen))) s += 3;
  return s + n;
}

function orderedMoves(tubes, cap) {
  const list = [];
  for (let i = 0; i < tubes.length; i++) {
    for (let j = 0; j < tubes.length; j++) {
      const r = canPour(tubes, cap, i, j);
      if (r.ok) list.push({ i, j, s: moveScore(tubes, cap, i, j, r.count) });
    }
  }
  list.sort((a, b) => b.s - a.s);
  return list;
}

function stateKey(tubes) {
  // Tube order is irrelevant for solvability, so the key is order-independent.
  const parts = tubes.map((t) => {
    let s = '';
    for (const c of t) s += String.fromCharCode(97 + c);
    return s;
  });
  parts.sort();
  return parts.join('|');
}

/**
 * Depth-first solver with memoisation on order-independent state keys.
 * Returns { solution: [[from,to],...] | null, nodes, aborted }.
 * `solution` is a verified, legal move list that ends in a solved state.
 */
export function solve(tubes, cap, { maxNodes = 200000 } = {}) {
  const cur = cloneTubes(tubes);
  const memo = new Set();
  const path = [];
  let nodes = 0;
  let aborted = false;

  function dfs() {
    if (isSolved(cur, cap)) return true;
    if (++nodes > maxNodes) {
      aborted = true;
      return false;
    }
    const key = stateKey(cur);
    if (memo.has(key)) return false;
    memo.add(key);
    for (const { i, j } of orderedMoves(cur, cap)) {
      const n = applyPourInPlace(cur, cap, i, j);
      path.push([i, j]);
      if (dfs()) return true;
      path.pop();
      undoPourInPlace(cur, i, j, n);
      if (aborted) return false;
    }
    return false;
  }

  const found = dfs();
  if (found && !replaySolution(tubes, cap, path)) {
    // Defensive: never hand out a solution that does not replay cleanly.
    return { solution: null, nodes, aborted: false };
  }
  return { solution: found ? path.slice() : null, nodes, aborted };
}

/** Deterministic PRNG (mulberry32). Same seed → same sequence on every device. */
export function rng(seed) {
  let a = seed >>> 0;
  return function next() {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let k = 0; k < str.length; k++) {
    h ^= str.charCodeAt(k);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generates a solvable puzzle: start from the solved state, scramble with random legal
 * pours, then VERIFY with the solver (solution must replay to solved and be long enough).
 * Only verified puzzles are returned, so solvability is never left to chance.
 */
export function generatePuzzle({
  seed,
  colors,
  cap = DEFAULT_CAP,
  empties = 2,
  scramble = 40,
  minSolution = 6,
  maxNodes = 400000,
  maxAttempts = 30,
}) {
  const rand = rng(seed);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const tubes = [];
    for (let c = 0; c < colors; c++) tubes.push(new Array(cap).fill(c));
    for (let e = 0; e < empties; e++) tubes.push([]);

    // Scramble: random partial "unpours" (top k layers of any tube onto any tube with room).
    // These are not all legal forward moves, which is why every result is verified by the solver below.
    const steps = scramble + attempt * 3;
    for (let made = 0; made < steps; made++) {
      const sources = [];
      for (let i = 0; i < tubes.length; i++) if (tubes[i].length) sources.push(i);
      const i = sources[Math.floor(rand() * sources.length)];
      const targets = [];
      for (let j = 0; j < tubes.length; j++) if (j !== i && tubes[j].length < cap) targets.push(j);
      if (targets.length === 0) continue;
      const j = targets[Math.floor(rand() * targets.length)];
      const c = tubes[i][tubes[i].length - 1];
      let run = 0;
      for (let k = tubes[i].length - 1; k >= 0 && tubes[i][k] === c; k--) run++;
      const maxK = Math.min(run, cap - tubes[j].length);
      const k = 1 + Math.floor(rand() * maxK);
      for (let n = 0; n < k; n++) tubes[j].push(tubes[i].pop());
    }
    if (isSolved(tubes, cap)) continue;

    // Shuffle tube order so the solved colour layout is not recognisable.
    for (let k = tubes.length - 1; k > 0; k--) {
      const r = Math.floor(rand() * (k + 1));
      [tubes[k], tubes[r]] = [tubes[r], tubes[k]];
    }

    if (!validateStructure(tubes, cap, colors)) continue;
    const { solution } = solve(tubes, cap, { maxNodes });
    if (!solution || solution.length < minSolution) continue;
    if (!replaySolution(tubes, cap, solution)) continue;
    return { tubes, cap, colors, par: solution.length, solution, attempts: attempt + 1 };
  }
  throw new Error('Puzzle generation failed validation');
}

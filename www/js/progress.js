// Win handling, stars/rewards, daily streaks and achievement unlocking. Pure save-data logic.
import { ACHIEVEMENTS } from './achievements.js';
import { localDateString, difficultyOf, TOTAL_LEVELS, refKey } from './levels.js';

export function starsFor(moves, par) {
  if (moves <= par) return 3;
  if (moves <= Math.ceil(par * 1.5)) return 2;
  return 1;
}

export function rewardFor(stars, ref) {
  const base = 10 + stars * 5;
  return ref.kind === 'daily' ? base + 25 : base;
}

function dayDiff(a, b) {
  const A = new Date(`${a}T00:00:00`);
  const B = new Date(`${b}T00:00:00`);
  return Math.round((B - A) / 86400000);
}

/** Streak as the player should see it today: it stays alive only if the last daily was today or yesterday. */
export function effectiveStreak(save, now = new Date()) {
  const s = save.progress.stats;
  if (!s.lastDaily) return 0;
  return dayDiff(s.lastDaily, localDateString(now)) <= 1 ? s.streak : 0;
}

/**
 * Records a won level. Mutates `save`. Returns a summary used by the win screen.
 */
export function recordWin(save, { ref, moves, par, timeMs, hints, undos, now = new Date() }) {
  const p = save.progress;
  const s = p.stats;
  const stars = starsFor(moves, par);
  const key = refKey(ref);
  const isDaily = ref.kind === 'daily';
  const prev = isDaily ? p.daily[ref.date] : p.completed[ref.n];
  const firstClear = !prev;
  const improved = !prev || moves < prev.best;
  const bestMoves = prev ? Math.min(prev.best, moves) : moves;
  const bestStars = prev ? Math.max(prev.stars, stars) : stars;
  const difficulty = isDaily ? 'hard' : difficultyOf(ref.n).id;

  // Replays only improve the record. Rewards, streaks and achievements count the first clear only.
  if (isDaily) {
    p.daily[ref.date] = {
      best: bestMoves,
      stars: bestStars,
      timeMs: prev ? Math.min(prev.timeMs, timeMs) : timeMs,
    };
  } else {
    p.completed[ref.n] = {
      best: bestMoves,
      stars: bestStars,
      timeMs: prev ? Math.min(prev.timeMs, timeMs) : timeMs,
      plays: (prev ? prev.plays : 0) + 1,
    };
    if (ref.n + 1 <= TOTAL_LEVELS) p.highest = Math.max(p.highest, ref.n + 1);
  }
  if (!firstClear) {
    return { key, stars, reward: 0, improved, bestMoves, bestStars, unlocked: [], difficulty, replay: true };
  }

  const reward = rewardFor(stars, ref);
  if (isDaily) {
    s.dailiesDone += 1;
    const today = localDateString(now);
    if (s.lastDaily) {
      const gap = dayDiff(s.lastDaily, today);
      if (gap === 1) s.streak += 1;
      else if (gap !== 0) s.streak = 1;
    } else {
      s.streak = 1;
    }
    s.lastDaily = today;
    s.bestStreak = Math.max(s.bestStreak, s.streak);
  }

  s.won += 1;
  s.totalMoves += moves;
  s.totalTimeMs += timeMs;
  if (moves <= par) s.perfect += 1;
  if (undos === 0) s.cleanWins += 1;
  if (hints === 0) s.hintFreeWins += 1;
  if (timeMs < 60000) s.fastWins += 1;
  p.coins += reward;

  const unlocked = checkAchievements(save, now);
  return { key, stars, reward, improved, bestMoves, bestStars, unlocked, difficulty, replay: false };
}

export function recordPlay(save) {
  save.progress.stats.played += 1;
}

export function recordHint(save) {
  save.progress.stats.hints += 1;
}

export function recordUndo(save) {
  save.progress.stats.undos += 1;
}

/** Unlocks any achievements whose condition now holds. Returns newly unlocked definitions. */
export function checkAchievements(save, now = new Date()) {
  const newly = [];
  for (const a of ACHIEVEMENTS) {
    if (save.progress.achievements[a.id]) continue;
    if (a.test(save.progress)) {
      save.progress.achievements[a.id] = now.toISOString();
      newly.push(a);
    }
  }
  return newly;
}

/** Spends coins if the player can afford them. */
export function spendCoins(save, amount) {
  if (save.progress.coins < amount) return false;
  save.progress.coins -= amount;
  return true;
}

/** Coin price to skip a level (same for every difficulty). Skipped levels give no stars, coins or best record. */
export const SKIP_COST = { easy: 50, medium: 50, hard: 50, expert: 50 };
/** Coin price for one extra empty glass on the current level (once per level). */
export const EXTRA_GLASS_COST = 20;

/** Skip price for a level ref, or null if this ref can't be skipped (daily challenges). */
export function skipCostFor(ref) {
  if (!ref || ref.kind !== 'level') return null;
  return SKIP_COST[difficultyOf(ref.n).id];
}

/**
 * Skips a level: spends coins and moves the player on to the next level.
 * Returns false if the ref can't be skipped or the player can't afford it.
 */
export function recordSkip(save, ref) {
  const cost = skipCostFor(ref);
  if (cost === null) return false;
  if (!spendCoins(save, cost)) return false;
  if (ref.n + 1 <= TOTAL_LEVELS) save.progress.highest = Math.max(save.progress.highest, ref.n + 1);
  save.progress.skipped = (save.progress.skipped || 0) + 1;
  return true;
}

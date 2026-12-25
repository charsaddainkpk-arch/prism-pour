// Level catalogue: maps level numbers and daily dates to deterministic generation parameters.
import { DEFAULT_CAP, hashString } from './engine.js';

export const TOTAL_LEVELS = 3000;

export const DIFFICULTIES = [
  { id: 'easy', name: 'Easy', from: 1, to: 300, colorBase: 3, step: 100, scrambleBase: 16 },
  { id: 'medium', name: 'Medium', from: 301, to: 900, colorBase: 5, step: 150, scrambleBase: 36 },
  { id: 'hard', name: 'Hard', from: 901, to: 1800, colorBase: 8, step: 225, scrambleBase: 58 },
  { id: 'expert', name: 'Expert', from: 1801, to: TOTAL_LEVELS, colorBase: 11, step: 150, scrambleBase: 82 },
];

export function difficultyOf(n) {
  return DIFFICULTIES.find((d) => n >= d.from && n <= d.to) || DIFFICULTIES[DIFFICULTIES.length - 1];
}

/** Parameters for level n. Difficulty rises with the level number within each band. */
export function paramsForLevel(n) {
  const level = Math.min(TOTAL_LEVELS, Math.max(1, Math.floor(n)));
  const d = difficultyOf(level);
  const within = level - d.from;
  const colors = Math.min(12, d.colorBase + Math.floor(within / d.step));
  return {
    kind: 'level',
    n: level,
    difficulty: d.id,
    colors,
    cap: DEFAULT_CAP,
    empties: 2,
    scramble: Math.min(120, d.scrambleBase + Math.floor(within / 10)),
    minSolution: Math.max(6, colors * 2),
    seed: hashString(`prism-pour:level:${level}`),
  };
}

/** Daily challenge parameters for a local calendar date (YYYY-MM-DD). Same date → same puzzle everywhere. */
export function dailyParams(dateStr) {
  const h = hashString(`prism-pour:daily:${dateStr}`);
  return {
    kind: 'daily',
    date: dateStr,
    difficulty: 'hard',
    colors: 7 + (h % 3), // 7–9 colours
    cap: DEFAULT_CAP,
    empties: 2,
    scramble: 90,
    minSolution: 14,
    seed: h,
  };
}

export function localDateString(d = new Date()) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function refKey(ref) {
  return ref.kind === 'daily' ? `daily:${ref.date}` : `level:${ref.n}`;
}

export function paramsForRef(ref) {
  return ref.kind === 'daily' ? dailyParams(ref.date) : paramsForLevel(ref.n);
}

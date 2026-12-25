// Versioned local save system with safe migrations and corruption recovery.
export const SAVE_KEY = 'prism-pour:save';
export const SAVE_VERSION = 2;

export function defaultSave() {
  return {
    v: SAVE_VERSION,
    settings: {
      theme: 'dark', // 'dark' | 'light' | 'system'
      musicVol: 0.35,
      sfxVol: 0.7,
      vibration: true,
      timer: false,
      reduceMotion: false,
      patterns: false,
    },
    progress: {
      completed: {}, // { [n]: { best, stars, timeMs, plays } }
      highest: 1, // highest unlocked level
      coins: 10,
      achievements: {}, // { [id]: unlockedAtISO }
      daily: {}, // { [date]: { moves, stars, timeMs } }
      stats: {
        played: 0,
        won: 0,
        totalMoves: 0,
        hints: 0,
        undos: 0,
        totalTimeMs: 0,
        perfect: 0,
        cleanWins: 0,
        hintFreeWins: 0,
        fastWins: 0,
        dailiesDone: 0,
        streak: 0,
        bestStreak: 0,
        lastDaily: null,
      },
      started: {}, // level keys started at least once (honest "played" count)
    },
    tutorialDone: false,
    sessions: {}, // in-progress games keyed by level/daily key (restored after refresh / backgrounding)
    lastRef: null, // last level the player was on, used by "Continue"
  };
}

function isObj(x) {
  return x && typeof x === 'object' && !Array.isArray(x);
}

/** Recursively fills missing keys from defaults without overwriting user values. */
export function mergeDefaults(defaults, data) {
  if (!isObj(defaults)) return data === undefined ? defaults : data;
  const out = {};
  for (const k of Object.keys(defaults)) {
    out[k] = mergeDefaults(defaults[k], isObj(data) ? data[k] : undefined);
  }
  if (isObj(data)) {
    for (const k of Object.keys(data)) if (!(k in out)) out[k] = data[k];
  }
  return out;
}

// Each migration upgrades the save by exactly one version.
const MIGRATIONS = {
  // v1 (early prototype) stored progress at top level and had no stats/achievements.
  1: (d) => {
    if (isObj(d.levels) && !isObj(d.progress)) {
      d.progress = { completed: d.levels.completed || {}, highest: d.levels.highest || 1 };
      delete d.levels;
    }
    return d;
  },
};

export function migrate(raw) {
  if (!isObj(raw)) throw new Error('save is not an object');
  let d = { ...raw };
  let v = Number.isInteger(d.v) ? d.v : 1;
  if (v > SAVE_VERSION) throw new Error('save from a newer version');
  while (v < SAVE_VERSION) {
    const step = MIGRATIONS[v];
    if (step) d = step(d);
    v++;
  }
  d.v = SAVE_VERSION;
  return mergeDefaults(defaultSave(), d);
}

export class Store {
  constructor(storage = globalThis.localStorage) {
    this.storage = storage;
    this.data = defaultSave();
    this.timer = null;
    this.recovered = false;
  }

  load() {
    let raw = null;
    try {
      raw = this.storage.getItem(SAVE_KEY);
    } catch (e) {
      raw = null;
    }
    if (!raw) {
      this.data = defaultSave();
      return this.data;
    }
    try {
      this.data = migrate(JSON.parse(raw));
    } catch (e) {
      // Corrupted save: keep a copy for diagnostics and start clean instead of crashing.
      try {
        this.storage.setItem(`${SAVE_KEY}:corrupt-${Date.now()}`, raw);
      } catch (_) {
        /* ignore quota errors */
      }
      this.data = defaultSave();
      this.recovered = true;
    }
    return this.data;
  }

  save() {
    try {
      this.storage.setItem(SAVE_KEY, JSON.stringify(this.data));
      return true;
    } catch (e) {
      return false; // quota or privacy mode; gameplay continues in memory
    }
  }

  /** Coalesces rapid writes (many moves in a row) into one write. */
  scheduleSave(delay = 250) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.save();
    }, delay);
  }

  flush() {
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    return this.save();
  }

  /** Clears progress but keeps the player's settings (theme, sound, accessibility). */
  reset() {
    const settings = this.data.settings;
    this.data = defaultSave();
    this.data.settings = settings;
    this.flush();
    return this.data;
  }
}

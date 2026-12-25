// App shell: screens, input, game lifecycle, autosave/restore, rewards, settings, PWA hooks.
import { Store } from './store.js';
import { Game } from './game.js';
import { Renderer } from './renderer.js';
import * as audio from './audio.js';
import { TOTAL_LEVELS, DIFFICULTIES, difficultyOf, localDateString, refKey, paramsForRef, paramsForLevel } from './levels.js';
import { runOffThread } from './worker-client.js';
import { recordWin, recordPlay, recordHint, recordSkip, skipCostFor, spendCoins, effectiveStreak, EXTRA_GLASS_COST } from './progress.js';
import { ACHIEVEMENTS } from './achievements.js';
import { PALETTE } from './palette.js';
import { initAds, showRewardedAd } from './admob.js';

const HINT_COST_STANDARD = 10;
const HINT_COST_ADVANCED = 15;
const REWARDED_COIN_REWARD = 25;
const TUTORIAL_LEVEL = 1;

function hintCostFor(ref) {
  if (!ref || ref.kind === 'daily' || ref.n <= 50) return HINT_COST_STANDARD;
  return HINT_COST_ADVANCED;
}
const INVALID_MSG = {
  'empty-source': 'That glass is empty.',
  full: 'That glass is full.',
  mismatch: "The top colour doesn't match.",
  pointless: 'Pouring one colour into an empty glass gains nothing.',
  nothing: '',
  same: '',
  invalid: 'That move is not allowed.',
};

const store = new Store();
store.load();
const S = () => store.data;
const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));

const renderer = new Renderer($('#board'));
let game = null;
let current = 'home';
let rafId = 0;
let tickId = null;
let lastTick = 0;
let press = null;
let openSeq = 0;
let confirmCb = null;
let deferredInstall = null;
let toastTimer = 0;
let levelsDiff = 'easy';
let levelsRange = null;
const puzzleCache = new Map();

// ---------- helpers ----------

function fmtTime(ms) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = String(total % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function toast(msg, ms = 2200) {
  if (!msg) return;
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.hidden = true), ms);
}

function vibe(pattern) {
  if (S().settings.vibration) audio.vibrate(pattern);
}

function titleFor(ref) {
  return ref.kind === 'daily' ? `Daily · ${ref.date}` : `Level ${ref.n}`;
}

function diffNameFor(ref) {
  return ref.kind === 'daily' ? 'Daily challenge' : difficultyOf(ref.n).name;
}

async function getPuzzle(params) {
  const key = params.kind === 'daily' ? `daily:${params.date}` : `level:${params.n}`;
  if (puzzleCache.has(key)) return puzzleCache.get(key);
  const puzzle = await runOffThread('generate', { params });
  puzzleCache.set(key, puzzle);
  if (puzzleCache.size > 12) puzzleCache.delete(puzzleCache.keys().next().value);
  return puzzle;
}

function countUp(el, to, ms = 800) {
  const start = performance.now();
  const from = 0;
  const step = (now) => {
    const t = Math.min(1, (now - start) / ms);
    el.textContent = String(Math.round(from + (to - from) * (1 - Math.pow(1 - t, 3))));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- screens ----------

const SCREENS = ['home', 'levels', 'game', 'achievements', 'stats', 'settings', 'howto', 'about'];

function show(name) {
  current = name;
  for (const s of SCREENS) $(`#screen-${s}`).classList.toggle('active', s === name);
  if (name === 'home') renderHome();
  if (name === 'levels') renderLevels();
  if (name === 'achievements') renderAchievements();
  if (name === 'stats') renderStats();
  if (name === 'settings') syncSettings();
  if (name === 'game') {
    requestAnimationFrame(() => {
      renderer.resize();
      requestRender();
    });
  }
}

function renderHome() {
  const p = S().progress;
  $('#home-coins').textContent = p.coins;
  $('#home-level').textContent = p.highest;
  $('#home-level-2').textContent = p.highest;
  const today = localDateString();
  const done = !!p.daily[today];
  const streak = effectiveStreak(S());
  $('#daily-status').textContent = done ? `Done today ✓ · ${streak}-day streak` : streak ? `${streak}-day streak · play today` : 'Start a streak today';
  const last = S().lastRef;
  const lastSession = last && S().sessions[refKey(last)];
  $('#btn-continue').hidden = !lastSession;
  if (lastSession) {
    $('#btn-continue').textContent = `Continue ${last.kind === 'daily' ? 'daily' : `level ${last.n}`}`;
  }
  $('#btn-install').hidden = !deferredInstall;
  $('#btn-install-2') && ($('#btn-install-2').hidden = !deferredInstall);
}

function renderLevels() {
  const highest = S().progress.highest;
  const tabs = $('#diff-tabs');
  tabs.innerHTML = '';
  for (const d of DIFFICULTIES) {
    const b = document.createElement('button');
    b.setAttribute('role', 'tab');
    b.dataset.diff = d.id;
    b.textContent = d.name;
    b.setAttribute('aria-selected', String(d.id === levelsDiff));
    tabs.appendChild(b);
  }
  const d = DIFFICULTIES.find((x) => x.id === levelsDiff);
  const chunks = [];
  for (let a = d.from; a <= d.to; a += 50) chunks.push([a, Math.min(d.to, a + 49)]);
  if (!levelsRange || levelsRange < d.from || levelsRange > d.to) {
    const cur = chunks.find(([a, b]) => highest >= a && highest <= b);
    levelsRange = (cur || chunks[0])[0];
  }
  const sel = $('#range-select');
  sel.innerHTML = '';
  for (const [a, b] of chunks) {
    const o = document.createElement('option');
    o.value = a;
    o.textContent = `Levels ${a}–${b}`;
    o.selected = a === levelsRange;
    sel.appendChild(o);
  }
  const [from, to] = chunks.find(([a]) => a === levelsRange) || chunks[0];
  const grid = $('#level-grid');
  grid.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (let n = from; n <= to; n++) {
    const c = S().progress.completed[n];
    const locked = n > highest;
    const b = document.createElement('button');
    b.className = 'level-card' + (c ? ' done' : '') + (S().sessions[refKey({ kind: 'level', n })] ? ' current' : '');
    b.dataset.level = n;
    b.disabled = locked;
    b.setAttribute('aria-label', `Level ${n}${locked ? ', locked' : ''}${c ? `, best ${c.best} moves` : ''}`);
    const stars = c ? '★'.repeat(c.stars) + '☆'.repeat(3 - c.stars) : '';
    b.innerHTML = `<span class="num">${locked ? '🔒' : n}</span><span class="stars-mini">${stars}</span><span class="best">${c ? `best ${c.best}` : locked ? '' : 'new'}</span>`;
    frag.appendChild(b);
  }
  grid.appendChild(frag);
}

function renderAchievements() {
  const p = S().progress;
  const list = $('#ach-list');
  list.innerHTML = '';
  let got = 0;
  for (const a of ACHIEVEMENTS) {
    const when = p.achievements[a.id];
    if (when) got++;
    const el = document.createElement('div');
    el.className = 'ach' + (when ? '' : ' locked');
    el.innerHTML = `<div class="ico-big">${a.icon}</div><div><b>${a.name}</b><small>${a.desc}</small></div>${when ? `<span class="when">${new Date(when).toLocaleDateString()}</span>` : ''}`;
    list.appendChild(el);
  }
  $('#ach-summary').textContent = `${got} of ${ACHIEVEMENTS.length} unlocked`;
}

function renderStats() {
  const p = S().progress;
  const st = p.stats;
  const cards = [
    ['Levels cleared', st.won],
    ['Highest level', p.highest],
    ['Current streak', `${effectiveStreak(S())} day${effectiveStreak(S()) === 1 ? '' : 's'}`],
    ['Best streak', `${st.bestStreak} days`],
    ['Total moves', st.totalMoves],
    ['Perfect clears', st.perfect],
    ['Hints used', st.hints],
    ['Undos used', st.undos],
    ['Time played', fmtTime(st.totalTimeMs)],
    ['Coins', p.coins],
  ];
  $('#stat-grid').innerHTML = cards.map(([k, v]) => `<div class="stat"><b>${v}</b><small>${k}</small></div>`).join('');
  const rec = Object.keys(p.completed)
    .map(Number)
    .sort((a, b) => b - a)
    .slice(0, 20);
  const box = $('#records');
  if (!rec.length) {
    box.innerHTML = '<p class="muted small">Clear your first level to start your records.</p>';
    return;
  }
  box.innerHTML = rec
    .map((n) => {
      const c = p.completed[n];
      return `<div class="record"><span>Level ${n} · <span class="muted">${difficultyOf(n).name}</span></span><span>best <b>${c.best}</b> <span class="stars">${'★'.repeat(c.stars)}${'☆'.repeat(3 - c.stars)}</span></span></div>`;
    })
    .join('');
}

function syncSettings() {
  const s = S().settings;
  $('#set-patterns').checked = !!s.patterns;
  $('#set-reduce').checked = !!s.reduceMotion;
  $('#set-vibe').checked = !!s.vibration;
  $('#set-timer').checked = !!s.timer;
  $('#set-music').value = s.musicVol;
  $('#set-sfx').value = s.sfxVol;
  $('#out-music').textContent = `${Math.round(s.musicVol * 100)}%`;
  $('#out-sfx').textContent = `${Math.round(s.sfxVol * 100)}%`;
  for (const b of $$('#theme-seg button')) b.classList.toggle('on', b.dataset.value === s.theme);
  const off = $('#offline-status');
  off.textContent = navigator.serviceWorker && navigator.serviceWorker.controller
    ? 'Offline ready: this game works without internet.'
    : 'Loads offline after the first visit.';
}

// ---------- theme / settings ----------

function applySettings() {
  const s = S().settings;
  const eff = s.theme === 'system'
    ? (window.matchMedia && matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark')
    : s.theme;
  document.documentElement.dataset.theme = eff;
  document.documentElement.dataset.reduce = s.reduceMotion ? '1' : '0';
  document.querySelector('meta[name="theme-color"]').content = eff === 'light' ? '#d9e6f7' : '#0a0c1d';
  renderer.setTheme(eff);
  renderer.setPatterns(s.patterns);
  audio.setVolumes(s.musicVol, s.sfxVol);
  if (game) game.reduceMotion = !!s.reduceMotion;
  $('#hud-timer-wrap').hidden = !s.timer;
  requestRender();
}

function setSetting(key, value) {
  S().settings[key] = value;
  store.scheduleSave(100);
  applySettings();
}

// ---------- game lifecycle ----------

// Listeners ignore events from a game that is no longer on screen (stale async results).
function makeListeners(holder) {
  const isCurrent = () => holder.game && game === holder.game;
  return {
    change: () => {
      if (!isCurrent()) return;
      requestRender();
      updateHud();
      updateTutorial();
      saveSession(holder.game);
      if (holder.game.tutorial && !holder.game.busy) holder.game.refreshGuide();
    },
    guide: () => isCurrent() && requestRender(),
    invalid: ({ reason, silent }) => {
      if (!isCurrent()) return;
      if (!silent) {
        audio.play('invalid');
        vibe(25);
      }
      if (!silent && INVALID_MSG[reason]) toast(INVALID_MSG[reason]);
      if (reason === 'nothing-to-undo') toast('Nothing to undo yet.');
    },
    select: () => {
      if (!isCurrent()) return;
      audio.play('select');
      vibe(8);
    },
    move: ({ count }) => {
      if (!isCurrent()) return;
      audio.play('pour', { duration: 0.2 + count * 0.08 });
      vibe(10);
    },
    landed: () => {
      if (!isCurrent()) return;
      audio.play('land');

    },
    tube: () => {
      if (!isCurrent()) return;
      audio.play('tube');
      vibe(15);
    },
    undo: () => isCurrent() && audio.play('undo'),
    restart: () => isCurrent() && audio.play('click'),
    shuffle: () => isCurrent() && audio.play('click'),
    stuck: () => isCurrent() && toast('No moves left. Undo or restart to keep going.', 3000),
    win: () => isCurrent() && onWin(),
  };
}

async function openRef(ref, { tutorial = false, fresh = false } = {}) {
  const seq = ++openSeq;
  const key = refKey(ref);
  if (game) saveSession(game);
  stopTick();
  game = null;
  let session = fresh ? null : S().sessions[key];
  $('#ov-pause').hidden = true;
  $('#ov-win').hidden = true;
  $('#tutorial').hidden = true;
  $('#hud-title').textContent = titleFor(ref);
  $('#hud-sub').textContent = session ? `${diffNameFor(ref)} · resumed` : `${diffNameFor(ref)} · generating…`;
  show('game');
  if (!session) {
    setLoader(true, ref.kind === 'daily' ? 'Preparing today’s puzzle…' : 'Mixing colours…');
    let puzzle;
    try {
      puzzle = await getPuzzle(paramsForRef(ref));
    } catch (err) {
      if (seq !== openSeq) return;
      setLoader(false);
      toast('Could not prepare this level. Please try again.');
      show('home');
      return;
    }
    if (seq !== openSeq) return;
    setLoader(false);
    session = {
      ref,
      title: titleFor(ref),
      par: puzzle.par,
      cap: puzzle.cap,
      tubes: puzzle.tubes,
      initial: puzzle.tubes,
      history: [],
      moves: 0,
      elapsed: 0,
      hints: 0,
      undos: 0,
      extraGlass: false,
    };
    if (!S().progress.started[key]) {
      S().progress.started[key] = true;
      recordPlay(S());
    }
  }
  mountGame(session, tutorial);
}

function mountGame(session, forceTutorial) {
  const ref = session.ref;
  const tutorial = !!forceTutorial || (ref.kind === 'level' && ref.n === TUTORIAL_LEVEL && !S().tutorialDone);
  const holder = {};
  holder.game = new Game({
    ...session,
    reduceMotion: !!S().settings.reduceMotion,
    tutorial,
    listeners: makeListeners(holder),
  });
  game = holder.game;
  renderer.setCount(game.tubes.length, game.cap);
  S().lastRef = ref;
  $('#hud-title').textContent = titleFor(ref);
  const colours = game.tubes.length - 2;
  $('#hud-sub').textContent = `${diffNameFor(ref)} · ${colours} colours · par ${game.par}`;
  $('#hud-timer-wrap').hidden = !S().settings.timer;
  saveSession(game);
  startTick();
  updateHud();
  updateTutorial();
  show('game');
  requestAnimationFrame(() => {
    renderer.resize();
    requestRender();
  });
  if (game.tutorial) game.refreshGuide();
}

function setLoader(on, text) {
  $('#loader').hidden = !on;
  if (text) $('#loader-text').textContent = text;
}

function saveSession(g = game) {
  if (!g) return;
  const key = refKey(g.ref);
  if (g.won) {
    delete S().sessions[key];
  } else {
    S().sessions[key] = g.snapshot();
  }
  store.scheduleSave(250);
}

function stopTick() {
  if (tickId) clearInterval(tickId);
  tickId = null;
}

function startTick() {
  stopTick();
  lastTick = performance.now();
  tickId = setInterval(() => {
    const now = performance.now();
    const dt = now - lastTick;
    lastTick = now;
    if (game && !game.paused && !game.won && current === 'game' && document.visibilityState === 'visible') {
      game.elapsed += dt;
      if (S().settings.timer) $('#hud-timer').textContent = fmtTime(game.elapsed);
    }
  }, 250);
}

function updateHud() {
  if (!game) return;
  const hintCost = hintCostFor(game.ref);
  $('#hud-moves').textContent = game.moves;
  $('#hud-timer').textContent = fmtTime(game.elapsed);
  const busy = game.busy;
  $('#btn-undo').disabled = busy || game.history.length === 0;
  $('#btn-restart').disabled = busy;
  $('#btn-shuffle').disabled = busy;
  $('#btn-hint').disabled = busy;
  $('#hint-cost').textContent = `${hintCost}◉`;
  $('#btn-hint').classList.toggle('dim', S().progress.coins < hintCost);
  const skipCost = skipCostFor(game.ref);
  $('#btn-skip').disabled = busy || skipCost === null;
  $('#skip-cost').textContent = skipCost === null ? '—' : `${skipCost}◉`;
  $('#btn-extra').disabled = busy || game.extraGlass;
  $('#extra-cost').textContent = `${EXTRA_GLASS_COST}◉`;
}

function updateTutorial() {
  const box = $('#tutorial');
  if (!game || !game.tutorial || game.won) {
    box.hidden = true;
    return;
  }
  let text;
  if (game.selected !== null) text = 'Now tap a glowing glass to pour into it. The top colours must match.';
  else if (game.moves === 0) text = 'Step 1: tap a glass to pick it up. The glowing glasses show the next good move.';
  else if (!game.tubes.some((t) => t.length === game.cap && t.every((c) => c === t[0]))) text = 'Matching colours stack together. Keep going until each colour fills one glass.';
  else text = 'Nice! A full glass of one colour is complete. Fill them all to clear the level.';
  $('#tutorial-text').textContent = text;
  box.hidden = false;
}

/** Adds one empty glass to the current level, once per level. */
async function onExtra() {
  const g = game;
  if (!g || g.busy || g.won) return;
  if (g.extraGlass) {
    toast('This level already has an extra glass.');
    return;
  }
  if (S().progress.coins < EXTRA_GLASS_COST) {
    audio.play('invalid');
    if (!await showRewardedAd()) {
      toast(`Rewarded ad unavailable. An extra glass costs ${EXTRA_GLASS_COST} coins.`, 3500);
      return;
    }
    if (!g.addExtraGlass()) return;
    saveSession(g);
    audio.play('tube');
    toast('Extra glass unlocked from a rewarded ad.', 2600);
    updateHud();
    return;
  }
  spendCoins(S(), EXTRA_GLASS_COST);
  if (!g.addExtraGlass()) {
    S().progress.coins += EXTRA_GLASS_COST; // refund: the glass was not added
    updateHud();
    return;
  }
  saveSession(g);
  audio.play('tube');
  toast('Extra glass added. It stays for undo and restart.', 2600);
  updateHud();
}

/** Skips the current level for coins or two optional rewarded ads. */
async function onSkip() {
  const g = game;
  if (!g || g.busy) return;
  const cost = skipCostFor(g.ref);
  if (cost === null) {
    toast('Daily challenges can’t be skipped.');
    return;
  }
  if (S().progress.coins < cost) {
    audio.play('invalid');
    let earned = 0;
    for (let i = 0; i < 2 && earned < cost; i += 1) {
      if (await showRewardedAd()) {
        earned += 25;
        S().progress.coins += 25;
        updateHud();
      } else break;
    }
    if (S().progress.coins < cost) {
      toast(`Rewarded ad unavailable. Skipping this level costs ${cost} coins.`, 3500);
      return;
    }
  }
  confirmDialog(`Skip level ${g.ref.n}?`, `It costs ${cost} coins. You won’t get stars, coins or a best record for this level.`, 'Skip', () => {
    if (game !== g) return; // the player moved on while the dialog was open
    if (!recordSkip(S(), g.ref)) {
      toast('Not enough coins to skip this level.');
      return;
    }
    // Clear the saved session first so openRef doesn't write it back.
    delete S().sessions[refKey(g.ref)];
    game = null;
    store.scheduleSave(250);
    openRef({ kind: 'level', n: Math.min(TOTAL_LEVELS, g.ref.n + 1) });
  });
}

async function onHint() {
  const g = game;
  if (!g || g.busy) return;
  const hintCost = hintCostFor(g.ref);
  if (S().progress.coins < hintCost) {
    audio.play('invalid');
    if (await showRewardedAd()) {
      S().progress.coins += hintCost;
      updateHud();
    } else {
      toast(`A hint costs ${hintCost} coins. The rewarded ad is unavailable right now.`, 3500);
      return;
    }
  }
  spendCoins(S(), hintCost);
  updateHud();
  const mv = await g.hintNow();
  if (!mv || mv.dead) {
    S().progress.coins += hintCost; // refund: no hint was shown
    updateHud();
    toast(mv && mv.dead
      ? 'This position can’t be solved any more. Undo or restart to continue.'
      : 'No hint available right now.', 3500);
    return;
  }
  recordHint(S());
  audio.play('hint');
  if (!mv.solved) toast('Full solution not found in time. This move is legal but may not lead to a win.', 3500);
  saveSession(g);
}

async function onEarnCoins() {
  if (!await showRewardedAd()) {
    toast('Rewarded ad unavailable. Please try again later.', 3500);
    return;
  }
  S().progress.coins += REWARDED_COIN_REWARD;
  store.scheduleSave(100);
  renderHome();
  if (game) updateHud();
  toast(`+${REWARDED_COIN_REWARD} coins earned.`, 2600);
}

function onUndo() {
  if (game) game.undo();
}

function onRestart() {
  if (!game) return;
  if (game.moves === 0) {
    game.restart();
    return;
  }
  confirmDialog('Restart this level?', 'Your current moves will be cleared. Your best record is kept.', 'Restart', () => {
    closePause(true);
    game && game.restart();
  });
}

function onShuffle() {
  if (game) game.shuffle();
}

// ---------- pause / win ----------

function openPause() {
  if (!game || game.won || current !== 'game') return;
  game.flush();
  game.paused = true;
  $('#ov-pause').hidden = false;
  saveSession(game);
  requestRender();
}

function closePause(silent = false) {
  $('#ov-pause').hidden = true;
  if (game) {
    game.paused = false;
    lastTick = performance.now();
    if (!silent) requestRender();
  }
}

function goHome() {
  if (game) {
    game.flush();
    saveSession(game);
  }
  game = null;
  stopTick();
  $('#ov-pause').hidden = true;
  $('#ov-win').hidden = true;
  $('#ov-confirm').hidden = true;
  store.flush();
  show('home');
}

function onWin() {
  const g = game;
  if (!g) return;
  const isDaily = g.ref.kind === 'daily';
  const res = recordWin(S(), {
    ref: g.ref,
    moves: g.moves,
    par: g.par,
    timeMs: g.elapsed,
    hints: g.hints,
    undos: g.undos,
  });
  if (!isDaily && g.ref.n === TUTORIAL_LEVEL) S().tutorialDone = true;
  delete S().sessions[refKey(g.ref)];
  S().lastRef = null;
  store.flush();
  audio.play('win');
  vibe([40, 60, 40, 60, 120]);
  setTimeout(() => showWin(g, res), 450);
}

function showWin(g, res) {
  const isDaily = g.ref.kind === 'daily';
  $('#win-title').textContent = res.replay ? 'Cleared again' : isDaily ? 'Daily complete!' : 'Level cleared!';
  $('#win-moves').textContent = g.moves;
  $('#win-par').textContent = g.par;
  $('#win-time').textContent = fmtTime(g.elapsed);
  const spans = $$('#win-stars span');
  spans.forEach((s) => s.classList.remove('on'));
  for (let i = 0; i < res.stars; i++) {
    setTimeout(() => {
      spans[i].classList.add('on');
      audio.play('star');
    }, 250 + i * 260);
  }
  $('#win-reward').hidden = res.replay;
  countUp($('#win-coins'), res.reward, 900);
  const ach = $('#win-ach');
  ach.innerHTML = '';
  for (const a of res.unlocked) {
    const el = document.createElement('div');
    el.className = 'ach';
    el.innerHTML = `<div class="ico-big">${a.icon}</div><div><b>${a.name}</b><small>${a.desc}</small></div>`;
    ach.appendChild(el);
  }
  const hasNext = !isDaily && g.ref.n < TOTAL_LEVELS;
  $('#btn-next').hidden = !hasNext;
  $('#btn-next').textContent = hasNext ? `Next level (${g.ref.n + 1})` : 'Next';
  $('#ov-win').hidden = false;
  confetti();
}

// ---------- confirm dialog ----------

function confirmDialog(title, text, yes, cb) {
  $('#confirm-title').textContent = title;
  $('#confirm-text').textContent = text;
  $('#confirm-yes').textContent = yes;
  confirmCb = cb;
  $('#ov-confirm').hidden = false;
}

// ---------- rendering loop ----------

function requestRender() {
  if (!rafId) rafId = requestAnimationFrame(tick);
}

function tick(now) {
  rafId = 0;
  if (!game || current !== 'game') return;
  const scene = game.frame(now);
  renderer.draw(scene);
  if (game.needsFrame()) requestRender();
}

// ---------- confetti (short, capped, skipped in reduced motion) ----------

const fx = $('#fx');
const fctx = fx.getContext('2d');
function confetti() {
  if (S().settings.reduceMotion) return;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  fx.width = Math.round(innerWidth * dpr);
  fx.height = Math.round(innerHeight * dpr);
  fctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const parts = [];
  for (let i = 0; i < 90; i++) {
    parts.push({
      x: innerWidth / 2 + (Math.random() - 0.5) * 120,
      y: innerHeight * 0.38,
      vx: (Math.random() - 0.5) * 9,
      vy: -Math.random() * 10 - 4,
      r: Math.random() * 4 + 2,
      c: PALETTE[Math.floor(Math.random() * PALETTE.length)].base,
      a: Math.random() * Math.PI,
    });
  }
  const start = performance.now();
  const step = (t) => {
    const age = t - start;
    fctx.clearRect(0, 0, innerWidth, innerHeight);
    if (age > 2200) return;
    for (const p of parts) {
      p.vy += 0.32;
      p.vx *= 0.99;
      p.x += p.vx;
      p.y += p.vy;
      p.a += 0.2;
      fctx.fillStyle = p.c;
      fctx.globalAlpha = Math.max(0, 1 - age / 2200);
      fctx.fillRect(p.x, p.y, p.r, p.r * 0.5 + Math.abs(Math.sin(p.a)) * p.r);
    }
    fctx.globalAlpha = 1;
    requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- pointer input on the board ----------

function boardPos(e) {
  const r = $('#board').getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

function setupBoardInput() {
  const canvas = $('#board');
  canvas.addEventListener('pointerdown', (e) => {
    if (!game) return;
    if (press && performance.now() - press.t > 3000) press = null; // stale press (lost pointerup)
    if (press) return; // second finger / duplicate events are ignored
    ensureAudioGesture();
    const { x, y } = boardPos(e);
    const i = renderer.hitTest(x, y);
    press = { id: e.pointerId, i, x0: x, y0: y, moved: false, t: performance.now() };
    try {
      canvas.setPointerCapture(e.pointerId);
    } catch (err) {
      /* ignore */
    }
    if (i < 0) return;
    if (game.busy) return;
    if (game.selected === null && game.tubes[i].length > 0) game.startDrag(i, x, y);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!press || press.id !== e.pointerId || !game) return;
    const { x, y } = boardPos(e);
    if (!press.moved && Math.hypot(x - press.x0, y - press.y0) > 8) press.moved = true;
    if (press.moved && game.drag) game.moveDrag(x, y);
  });
  const finish = (e, cancelled) => {
    if (!press || press.id !== e.pointerId) return;
    const p = press;
    press = null;
    if (!game) return;
    if (cancelled) {
      game.cancelDrag();
      return;
    }
    const { x, y } = boardPos(e);
    if (game.drag && game.drag.active) {
      const j = renderer.hitTest(x, y);
      game.drop(game.drag.i, j);
      return;
    }
    game.cancelDrag();
    if (!p.moved) {
      game.tap(p.i >= 0 ? p.i : -1);
    }
  };
  canvas.addEventListener('pointerup', (e) => finish(e, false));
  canvas.addEventListener('pointercancel', (e) => finish(e, true));
  canvas.addEventListener('lostpointercapture', (e) => {
    if (press && press.id === e.pointerId) finish(e, true);
  });
  if (window.ResizeObserver) {
    new ResizeObserver(() => {
      renderer.resize();
      requestRender();
    }).observe($('#board-wrap'));
  }
  window.addEventListener('resize', () => {
    renderer.resize();
    requestRender();
  });
}

let audioUnlocked = false;
function ensureAudioGesture() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  audio.ensureContext();
  if (S().settings.musicVol > 0) audio.startMusic();
}

// ---------- actions (event delegation: every [data-action] is wired) ----------

let lastActionAt = 0;
function handleAction(action, el) {
  const now = performance.now();
  // Debounce rapid repeat taps on the same control (accidental double input).
  if (now - lastActionAt < 160 && !['confirm-no', 'resume', 'theme', 'confirm-yes'].includes(action)) return;
  lastActionAt = now;
  audio.play('click');
  switch (action) {
    case 'continue': {
      const ref = S().lastRef;
      if (ref && S().sessions[refKey(ref)]) openRef(ref);
      break;
    }
    case 'play':
      openRef({ kind: 'level', n: Math.min(S().progress.highest, TOTAL_LEVELS) });
      break;
    case 'levels':
      show('levels');
      break;
    case 'daily':
      openRef({ kind: 'daily', date: localDateString() });
      break;
    case 'achievements':
      show('achievements');
      break;
    case 'stats':
      show('stats');
      break;
    case 'earn-coins':
      onEarnCoins();
      break;
    case 'settings':
      show('settings');
      break;
    case 'howto':
      show('howto');
      break;
    case 'about':
      show('about');
      break;
    case 'home':
      goHome();
      break;
    case 'pause':
      openPause();
      break;
    case 'resume':
      closePause();
      break;
    case 'quit':
      goHome();
      break;
    case 'restart-confirm':
      closePause(true); // unpause first so the restart is accepted
      onRestart();
      break;
    case 'restart':
      onRestart();
      break;
    case 'undo':
      onUndo();
      break;
    case 'hint':
      onHint();
      break;
    case 'shuffle':
      onShuffle();
      break;
    case 'extra':
      onExtra();
      break;
    case 'skip':
      onSkip();
      break;
    case 'next':
      $('#ov-win').hidden = true;
      openRef({ kind: 'level', n: Math.min(TOTAL_LEVELS, (game ? game.ref.n : S().progress.highest - 1) + 1) });
      break;
    case 'replay': {
      $('#ov-win').hidden = true;
      if (game) openRef(game.ref, { fresh: true });
      break;
    }
    case 'skip-tutorial':
      if (game) game.tutorial = false;
      S().tutorialDone = true;
      updateTutorial();
      store.scheduleSave(100);
      break;
    case 'replay-tutorial':
      openRef({ kind: 'level', n: TUTORIAL_LEVEL }, { tutorial: true });
      break;
    case 'theme':
      setSetting('theme', el.dataset.value);
      syncSettings();
      break;
    case 'install':
      promptInstall();
      break;
    case 'reset':
      confirmDialog('Reset all progress?', 'Levels, coins, achievements and statistics will be erased. Settings are kept. This cannot be undone.', 'Erase progress', () => {
        const settings = S().settings;
        store.reset();
        S().settings = settings;
        game = null;
        stopTick();
        puzzleCache.clear();
        store.flush();
        applySettings();
        show('home');
        toast('Progress reset.');
      });
      break;
    case 'confirm-yes': {
      $('#ov-confirm').hidden = true;
      const cb = confirmCb;
      confirmCb = null;
      if (cb) cb();
      break;
    }
    case 'confirm-no':
      $('#ov-confirm').hidden = true;
      confirmCb = null;
      break;
    default:
      break;
  }
}

function setupUi() {
  document.addEventListener('click', (e) => {
    const lv = e.target.closest('[data-level]');
    if (lv && !lv.disabled) {
      openRef({ kind: 'level', n: Number(lv.dataset.level) });
      return;
    }
    const tab = e.target.closest('[data-diff]');
    if (tab) {
      levelsDiff = tab.dataset.diff;
      levelsRange = null;
      renderLevels();
      return;
    }
    const el = e.target.closest('[data-action]');
    if (!el || el.disabled) return;
    handleAction(el.dataset.action, el);
  });
  $('#range-select').addEventListener('change', (e) => {
    levelsRange = Number(e.target.value);
    renderLevels();
  });
  $('#set-patterns').addEventListener('change', (e) => setSetting('patterns', e.target.checked));
  $('#set-reduce').addEventListener('change', (e) => setSetting('reduceMotion', e.target.checked));
  $('#set-vibe').addEventListener('change', (e) => setSetting('vibration', e.target.checked));
  $('#set-timer').addEventListener('change', (e) => setSetting('timer', e.target.checked));
  $('#set-music').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('#out-music').textContent = `${Math.round(v * 100)}%`;
    setSetting('musicVol', v);
    ensureAudioGesture();
    if (v > 0) audio.startMusic();
    else audio.stopMusic();
  });
  $('#set-sfx').addEventListener('input', (e) => {
    const v = Number(e.target.value);
    $('#out-sfx').textContent = `${Math.round(v * 100)}%`;
    setSetting('sfxVol', v);
    audio.play('click');
  });
  document.addEventListener('pointerdown', ensureAudioGesture, { passive: true });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!$('#ov-confirm').hidden) {
        $('#ov-confirm').hidden = true;
        confirmCb = null;
      } else if (!$('#ov-pause').hidden) closePause();
      else if (current === 'game' && $('#ov-win').hidden) openPause();
    } else if ((e.key === 'z' || e.key === 'Z' || e.key === 'Backspace') && current === 'game' && !e.target.closest('input')) {
      onUndo();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      if (game) {
        game.flush(); // never leave an animation half-applied in the background
        if (!game.won && current === 'game') game.paused = true;
        saveSession(game);
      }
      store.flush();
      audio.suspendAudio();
    } else {
      audio.resumeAudio();
      lastTick = performance.now();
      if (game && !game.won && current === 'game') openPause(); // resume only when the player chooses
    }
  });
  window.addEventListener('pagehide', () => {
    if (game) saveSession(game);
    store.flush();
  });
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstall = e;
    renderHome();
  });
  window.addEventListener('appinstalled', () => {
    deferredInstall = null;
    renderHome();
    toast('Prism Pour installed. Find it on your home screen.');
  });
  setupBoardInput();
}

async function promptInstall() {
  if (!deferredInstall) {
    toast('Use your browser menu and choose “Install app” or “Add to Home screen”.', 3500);
    return;
  }
  deferredInstall.prompt();
  try {
    await deferredInstall.userChoice;
  } catch (e) {
    /* ignore */
  }
  deferredInstall = null;
  renderHome();
}

function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  if (location.protocol !== 'https:' && location.hostname !== 'localhost' && location.hostname !== '127.0.0.1') return;
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// ---------- boot ----------

function boot() {
  if (store.recovered) setTimeout(() => toast('Saved data was damaged and has been reset safely.', 3500), 600);
  applySettings();
  setupUi();
  renderHome();
  show('home');
  registerServiceWorker();
  // Native Android initializes AdMob; browsers and the PWA safely no-op.
  initAds();
  // Catch unexpected errors so one failure never freezes the board.
  window.addEventListener('error', (e) => {
    console.error('[prism-pour]', e.error || e.message);
  });
  window.addEventListener('unhandledrejection', (e) => {
    console.error('[prism-pour] async error', e.reason);
    setLoader(false);
  });
}

boot();

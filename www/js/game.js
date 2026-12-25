// Game session controller. Owns the ONE authoritative puzzle state. Animations are a
// presentation layer built from that state (see frame()); they never mutate puzzle logic.
import { canPour, applyPourInPlace, isSolved, isComplete, legalMoves, cloneTubes } from './engine.js';
import { runOffThread } from './worker-client.js';

export const TIMING = { LIFT: 170, POUR_BASE: 160, POUR_PER: 110, POUR_MAX: 820, SETTLE: 150 };
const REDUCED = { LIFT: 60, POUR_BASE: 80, POUR_PER: 30, POUR_MAX: 240, SETTLE: 60 };
const SHAKE_MS = 320;
const HINT_MS = 3200;

/** Run-length layers: [{c, u}] bottom → top, u = units (1 per layer). */
export function rle(tube) {
  const out = [];
  for (const c of tube) {
    const last = out[out.length - 1];
    if (last && last.c === c) last.u += 1;
    else out.push({ c, u: 1 });
  }
  return out;
}

/** Adds (+) or removes (-) `units` of colour `c` from the top of a layer list (display only). */
function adjustTop(layers, c, units, sign) {
  const out = layers.map((l) => ({ ...l }));
  if (sign > 0) {
    if (units <= 1e-6) return out;
    const top = out[out.length - 1];
    if (top && top.c === c) top.u += units;
    else out.push({ c, u: units });
  } else {
    let rem = units;
    while (rem > 1e-6 && out.length) {
      const top = out[out.length - 1];
      if (top.u > rem + 1e-6) {
        top.u -= rem;
        rem = 0;
      } else {
        rem -= top.u;
        out.pop();
      }
    }
  }
  return out;
}

export function easeInOut(t) {
  return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
}

export class Game {
  constructor(opts) {
    this.ref = opts.ref;
    this.title = opts.title || '';
    this.par = opts.par || 0;
    this.cap = opts.cap;
    this.tubes = cloneTubes(opts.tubes);
    this.initial = cloneTubes(opts.initial || opts.tubes);
    this.history = (opts.history || []).map((h) => ({ tubes: cloneTubes(h.tubes), moves: h.moves }));
    this.moves = opts.moves || 0;
    this.elapsed = opts.elapsed || 0;
    this.hints = opts.hints || 0;
    this.undos = opts.undos || 0;
    this.extraGlass = !!opts.extraGlass; // one bonus empty glass per level, bought with coins
    this.reduceMotion = !!opts.reduceMotion;
    this.tutorial = !!opts.tutorial;
    this.listeners = opts.listeners || {};
    this.version = 0;
    this.selected = null;
    this.drag = null; // { i, x, y, active }
    this.anim = null;
    this.shakes = new Map();
    this.hint = null; // { src, dst, until }
    this.guide = null; // { src, dst } tutorial guidance
    this.paused = false;
    this.won = false;
  }

  get busy() {
    return !!this.anim || this.paused || this.won;
  }

  emit(name, data) {
    const fn = this.listeners[name];
    if (fn) fn(data);
  }

  changed() {
    this.version++;
    this.emit('change', this);
  }

  timing() {
    return this.reduceMotion ? REDUCED : TIMING;
  }

  // ---------- input ----------

  /** Tap logic: select, deselect, or pour into the target. */
  tap(i, now = performance.now()) {
    // State is already final while a pour animates, so a new tap snaps the visuals to the end first.
    this.flush();
    if (this.busy) return false;
    if (i < 0 || i >= this.tubes.length) {
      if (this.selected !== null) {
        this.selected = null;
        this.changed();
      }
      return false;
    }
    if (this.selected === null) {
      if (this.tubes[i].length === 0) {
        this.flash(i, 'empty-source', now);
        return false;
      }
      this.selected = i;
      this.emit('select');
      this.changed();
      return true;
    }
    if (this.selected === i) {
      this.selected = null;
      this.changed();
      return true;
    }
    const from = this.selected;
    const check = canPour(this.tubes, this.cap, from, i);
    if (check.ok) return this.pour(from, i, now);
    // Invalid target: if it holds liquid, move the selection to it; otherwise flash feedback.
    if (this.tubes[i].length > 0) {
      this.selected = i;
      this.changed();
      this.flash(i, check.reason, now, { silent: true });
    } else {
      this.flash(i, check.reason, now);
    }
    return false;
  }

  /** Drag/drop: release over another tube to pour. */
  drop(from, to, now = performance.now()) {
    this.drag = null;
    this.flush();
    if (this.busy) return false;
    if (to < 0) {
      this.selected = null;
      this.changed();
      return false;
    }
    if (to === from) {
      this.selected = null;
      this.changed();
      return false;
    }
    this.selected = null;
    return this.pour(from, to, now);
  }

  startDrag(i, x, y) {
    if (this.busy || this.tubes[i].length === 0) return false;
    this.drag = { i, x, y, active: false };
    return true;
  }

  moveDrag(x, y) {
    if (!this.drag) return;
    this.drag.x = x;
    this.drag.y = y;
    if (!this.drag.active) {
      this.drag.active = true;
      this.selected = this.drag.i;
    }
    this.changed();
  }

  cancelDrag() {
    if (this.drag) {
      this.drag = null;
      this.changed();
    }
  }

  // ---------- actions ----------

  flash(i, reason, now, opts = {}) {
    this.shakes.set(i, now);
    this.emit('invalid', { i, reason, silent: !!opts.silent });
    this.changed();
  }

  /**
   * Adds one empty glass. It is added to the start state and every history entry,
   * so undo and restart keep the same glass count. An empty glass never removes a solution.
   */
  addExtraGlass() {
    if (this.busy || this.won || this.extraGlass) return false;
    this.tubes.push([]);
    this.initial.push([]);
    for (const h of this.history) h.tubes.push([]);
    this.extraGlass = true;
    this.selected = null;
    this.hint = null;
    this.guide = null;
    this.emit('extra');
    this.changed();
    return true;
  }

  /** Validated pour. Updates the state immediately and starts the presentation animation. */
  pour(i, j, now = performance.now()) {
    if (this.busy) return false;
    const r = canPour(this.tubes, this.cap, i, j);
    if (!r.ok) {
      this.flash(j, r.reason, now);
      return false;
    }
    this.history.push({ tubes: cloneTubes(this.tubes), moves: this.moves });
    applyPourInPlace(this.tubes, this.cap, i, j);
    this.moves += 1;
    this.selected = null;
    this.hint = null;
    this.guide = null;
    const t = this.timing();
    const pourDur = Math.min(t.POUR_MAX, t.POUR_BASE + t.POUR_PER * r.count);
    this.anim = {
      src: i,
      dst: j,
      k: r.count,
      color: r.color,
      start: now,
      lift: t.LIFT,
      pour: pourDur,
      settle: t.SETTLE,
      total: t.LIFT + pourDur + t.SETTLE,
    };
    this.emit('move', { count: r.count, color: r.color });
    this.changed();
    return true;
  }

  undo(now = performance.now()) {
    if (this.busy) return false;
    const last = this.history.pop();
    if (!last) {
      this.emit('invalid', { reason: 'nothing-to-undo' });
      this.changed();
      return false;
    }
    this.tubes = cloneTubes(last.tubes);
    this.moves = last.moves;
    this.selected = null;
    this.hint = null;
    this.guide = null;
    this.undos += 1;
    this.emit('undo');
    this.changed();
    return true;
  }

  restart() {
    if (this.busy && !this.won) return false;
    this.tubes = cloneTubes(this.initial);
    this.history = [];
    this.moves = 0;
    this.selected = null;
    this.hint = null;
    this.guide = null;
    this.anim = null;
    this.drag = null;
    this.won = false;
    this.emit('restart');
    this.changed();
    return true;
  }

  /** Reorders tube positions. Does not change the puzzle; recorded in history so undo restores order. */
  shuffle() {
    if (this.busy) return false;
    const before = this.tubes.map((t) => t.join(','));
    const next = cloneTubes(this.tubes);
    for (let attempt = 0; attempt < 8; attempt++) {
      for (let k = next.length - 1; k > 0; k--) {
        const r = Math.floor(Math.random() * (k + 1));
        [next[k], next[r]] = [next[r], next[k]];
      }
      if (next.map((t) => t.join(',')).join('|') !== before.join('|')) break;
    }
    this.history.push({ tubes: cloneTubes(this.tubes), moves: this.moves });
    this.tubes = next;
    this.selected = null;
    this.hint = null;
    this.guide = null;
    this.emit('shuffle');
    this.changed();
    return true;
  }

  /** Asks the solver (off the main thread) for the next correct move. Resolves to {src,dst} or null. */
  async requestMove(now = performance.now()) {
    const version = this.version;
    const res = await runOffThread('solve', { tubes: this.tubes, cap: this.cap, maxNodes: 200000 });
    if (version !== this.version) return null; // state changed while solving: discard
    if (!res.move) return null;
    return { src: res.move[0], dst: res.move[1], solved: res.solved, now };
  }

  /** Returns { dead: true } when the position is proven unsolvable, a move object, or null if the state changed. */
  async hintNow(now = performance.now()) {
    if (this.busy) return null;
    const version = this.version;
    const res = await runOffThread('solve', { tubes: this.tubes, cap: this.cap, maxNodes: 200000 });
    if (version !== this.version) return null;
    if (res.dead) return { dead: true };
    if (!res.move) return null;
    const mv = { src: res.move[0], dst: res.move[1], solved: res.solved, now };
    this.hint = { src: mv.src, dst: mv.dst, until: now + HINT_MS };
    this.hints += 1;
    this.changed();
    return mv;
  }

  /** Tutorial guidance: highlights the next correct move. Runs at most once per state version. */
  async refreshGuide() {
    if (!this.tutorial || this.busy || isSolved(this.tubes, this.cap)) return;
    if (this.guideVersion === this.version) return;
    this.guideVersion = this.version;
    const mv = await this.requestMove();
    if (mv) {
      this.guide = { src: mv.src, dst: mv.dst };
      this.emit('guide');
    }
  }

  // ---------- timeline ----------

  finishAnim() {
    const a = this.anim;
    if (!a) return;
    this.anim = null;
    if (isComplete(this.tubes[a.dst], this.cap)) this.emit('tube', { index: a.dst });
    if (isSolved(this.tubes, this.cap)) {
      this.won = true;
      this.emit('win', { moves: this.moves });
    } else if (legalMoves(this.tubes, this.cap).length === 0) {
      this.emit('stuck');
    }
    this.emit('landed');
    this.changed();
  }

  /** Immediately completes any running animation (pause, backgrounding, restart). State is already final. */
  flush() {
    if (this.anim) this.finishAnim();
  }

  needsFrame() {
    return !!(this.anim || this.shakes.size || this.hint || (this.tutorial && this.guide));
  }

  /** Builds the presentation scene for `now`. Pure function of state + timers. */
  frame(now = performance.now()) {
    // Expire timed effects.
    for (const [i, t0] of this.shakes) if (now - t0 > SHAKE_MS) this.shakes.delete(i);
    if (this.hint && now > this.hint.until) this.hint = null;
    if (this.anim && now - this.anim.start >= this.anim.total) this.finishAnim();

    const tubes = this.tubes.map((t) => ({
      layers: rle(t),
      lift: 0,
      tilt: 0,
      side: 1,
      shake: 0,
      wobble: 0,
      highlight: null,
      pulse: 0,
    }));
    const scene = { tubes, pour: null, drag: null };

    if (this.anim) {
      const a = this.anim;
      const t = now - a.start;
      let angle = 0;
      let lift = 0;
      let p = 0;
      const maxTilt = 1.05;
      if (t < a.lift) {
        const e = easeInOut(Math.max(0, t / a.lift));
        lift = e;
        angle = e * maxTilt;
      } else if (t < a.lift + a.pour) {
        p = (t - a.lift) / a.pour;
        lift = 1;
        angle = maxTilt;
      } else {
        const e = easeInOut(Math.min(1, (t - a.lift - a.pour) / a.settle));
        lift = 1 - e;
        angle = maxTilt * (1 - e);
        p = 1;
      }
      const src = tubes[a.src];
      const dst = tubes[a.dst];
      // Presentation: the source still shows the liquid it is pouring; the destination shows it arriving.
      src.layers = adjustTop(src.layers, a.color, a.k * (1 - Math.min(1, p)), +1);
      dst.layers = adjustTop(dst.layers, a.color, a.k * (1 - Math.min(1, p)), -1);
      src.tilt = angle;
      src.lift = lift;
      if (t >= a.lift) {
        const after = Math.max(0, t - a.lift);
        dst.wobble = Math.sin(after / 45) * Math.max(0, 1 - after / 420) * 0.025;
      }
      scene.pour = { src: a.src, dst: a.dst, color: a.color, flow: Math.min(1, Math.max(0, p)), show: t >= a.lift * 0.5 && t < a.lift + a.pour + a.settle * 0.4 };
    }

    for (const [i, t0] of this.shakes) {
      const age = now - t0;
      const amp = 0.05 * (1 - age / SHAKE_MS);
      tubes[i].shake = Math.sin((age / SHAKE_MS) * Math.PI * 6) * amp;
    }

    if (this.selected !== null && tubes[this.selected]) {
      tubes[this.selected].highlight = 'select';
      if (!this.anim || this.anim.src !== this.selected) tubes[this.selected].lift = Math.max(tubes[this.selected].lift, 0.55);
    }
    if (this.hint) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 130);
      for (const i of [this.hint.src, this.hint.dst]) {
        tubes[i].highlight = 'hint';
        tubes[i].pulse = pulse;
      }
    } else if (this.tutorial && this.guide && !this.anim) {
      const pulse = 0.5 + 0.5 * Math.sin(now / 240);
      for (const i of [this.guide.src, this.guide.dst]) {
        tubes[i].highlight = 'guide';
        tubes[i].pulse = pulse;
      }
    }

    if (this.drag && this.drag.active) {
      scene.drag = { i: this.drag.i, x: this.drag.x, y: this.drag.y };
      tubes[this.drag.i].highlight = 'select';
      tubes[this.drag.i].lift = 1;
    }
    return scene;
  }

  // ---------- persistence ----------

  snapshot() {
    return {
      ref: this.ref,
      title: this.title,
      par: this.par,
      cap: this.cap,
      tubes: cloneTubes(this.tubes),
      initial: cloneTubes(this.initial),
      history: this.history.map((h) => ({ tubes: h.tubes, moves: h.moves })),
      moves: this.moves,
      elapsed: Math.round(this.elapsed),
      hints: this.hints,
      undos: this.undos,
      extraGlass: this.extraGlass,
    };
  }
}

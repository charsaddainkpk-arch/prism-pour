// Canvas renderer: pseudo-3D glass tubes (rim ellipse, cylinder shading, specular highlights,
// cast shadow), liquid layers with meniscus surfaces, pour streams and colour patterns.
// The renderer is stateless with respect to game logic: it draws a "scene" built by game.js.
import { colorInfo, THEMES } from './palette.js';

const ROW_GAP = 0.36; // in tube-width units
const COL_GAP = 0.42;

export class Renderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.dpr = 1;
    this.w = 0;
    this.h = 0;
    this.n = 0;
    this.cap = 4;
    this.layout = null;
    this.theme = THEMES.dark;
    this.patterns = false;
    this.gradCache = new Map();
    this.resize();
  }

  setTheme(name) {
    this.theme = THEMES[name] || THEMES.dark;
    this.gradCache.clear();
  }

  setPatterns(on) {
    this.patterns = !!on;
  }

  setCount(n, cap) {
    this.n = n;
    this.cap = cap;
    this.layout = null;
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = Math.max(1, rect.width);
    this.h = Math.max(1, rect.height);
    this.canvas.width = Math.round(this.w * this.dpr);
    this.canvas.height = Math.round(this.h * this.dpr);
    this.layout = null;
  }

  computeLayout() {
    const n = this.n;
    if (!n) return null;
    const rows = n <= 5 ? 1 : 2;
    const cols = Math.ceil(n / rows);
    const hr = 0.75 * this.cap + 0.4; // tube height / width
    const availW = this.w - 24;
    const availH = this.h - 24;
    const wByW = availW / ((cols - 1) * (1 + COL_GAP) + 1);
    const wByH = availH / (rows * hr + (rows - 1) * ROW_GAP + 0.3);
    const W = Math.max(20, Math.min(wByW, wByH, 118));
    const H = W * hr;
    const colStep = W * (1 + COL_GAP);
    const rowStep = H + W * ROW_GAP;
    const gridH = rows * H + (rows - 1) * W * ROW_GAP;
    const top0 = (this.h - gridH) / 2 + W * 0.1;
    const pos = [];
    for (let i = 0; i < n; i++) {
      const r = Math.floor(i / cols);
      const rowCount = Math.min(cols, n - r * cols);
      const c = i - r * cols;
      const x = this.w / 2 + (c - (rowCount - 1) / 2) * colStep;
      const y = top0 + r * rowStep;
      pos.push({ x, y });
    }
    this.layout = { W, H, pad: W * 0.085, pos, rowCount: rows };
    return this.layout;
  }

  /** Returns tube index under a point (CSS px) or -1. */
  hitTest(px, py) {
    const L = this.layout || this.computeLayout();
    if (!L) return -1;
    let best = -1;
    let bestD = Infinity;
    for (let i = 0; i < L.pos.length; i++) {
      const p = L.pos[i];
      const dx = Math.abs(px - p.x);
      const inX = dx <= L.W * 0.62;
      const inY = py >= p.y - L.H * 0.22 && py <= p.y + L.H + 6;
      if (inX && inY && dx < bestD) {
        best = i;
        bestD = dx;
      }
    }
    return best;
  }

  gradient(key, make) {
    let g = this.gradCache.get(key);
    if (!g) {
      g = make();
      this.gradCache.set(key, g);
      if (this.gradCache.size > 200) this.gradCache.clear();
    }
    return g;
  }

  draw(scene) {
    const ctx = this.ctx;
    // The glass count can change mid-level (extra glass), so re-layout when it does.
    if (scene.tubes.length !== this.n) this.setCount(scene.tubes.length, this.cap);
    const L = this.layout || this.computeLayout();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const bg = ctx.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, this.theme.bg1);
    bg.addColorStop(1, this.theme.bg2);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, this.w, this.h);
    if (!scene || !L) return;

    const tubes = scene.tubes;
    if (scene.pour) {
      // Tilt towards the destination side; the spout is the rim corner facing it.
      const a = L.pos[scene.pour.src];
      const b = L.pos[scene.pour.dst];
      tubes[scene.pour.src].side = b.x >= a.x ? 1 : -1;
    }
    const dragIdx = scene.drag ? scene.drag.i : -1;
    // Shadows first so they never overlap glass from neighbours.
    for (let i = 0; i < L.pos.length; i++) {
      if (i === dragIdx) continue;
      this.drawShadow(L.pos[i], L, tubes[i]);
    }
    for (let i = 0; i < L.pos.length; i++) {
      if (i === dragIdx) continue;
      this.drawTube(L, L.pos[i].x, L.pos[i].y, tubes[i], i);
      if (scene.pour && scene.pour.src === i && scene.pour.show) this.drawStream(L, scene, i);
    }
    if (dragIdx >= 0) {
      const d = scene.drag;
      this.drawShadow({ x: d.x, y: d.y + L.H * 0.35 }, L, { lift: 1 });
      this.drawTube(L, d.x, d.y - L.H * 0.35, tubes[dragIdx], dragIdx);
    }
  }

  drawShadow(p, L, tube) {
    const ctx = this.ctx;
    const lift = tube && tube.lift ? tube.lift : 0;
    const a = Math.max(0.12, 0.7 - lift * 0.4);
    ctx.save();
    ctx.globalAlpha = a;
    ctx.fillStyle = this.theme.shadow;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y + L.H + L.W * 0.1, L.W * 0.56, L.W * 0.11, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  glassPath(l, t, w, h, r) {
    const ctx = this.ctx;
    ctx.beginPath();
    ctx.moveTo(l, t);
    ctx.lineTo(l, t + h - r);
    ctx.arcTo(l, t + h, l + r, t + h, r);
    ctx.lineTo(l + w - r, t + h);
    ctx.arcTo(l + w, t + h, l + w, t + h - r, r);
    ctx.lineTo(l + w, t);
  }

  drawTube(L, x, y, tube, index) {
    const ctx = this.ctx;
    const { W, H, pad } = L;
    const th = this.theme;
    const shake = tube && tube.shake ? tube.shake * W : 0;
    const ox = x + shake;
    const oy = y - (tube && tube.lift ? tube.lift * H * 0.16 : 0);

    ctx.save();
    if (tube && tube.tilt) {
      const side = tube.side || 1;
      const px = ox + side * (W / 2);
      ctx.translate(px, oy);
      ctx.rotate(side * tube.tilt);
      ctx.translate(-px, -oy);
    }

    const left = ox - W / 2;
    const r = W * 0.34;
    const glassW = W;

    // 1. Back of glass: faint tint and interior light.
    this.glassPath(left, oy, glassW, H, r);
    ctx.fillStyle = th.glassFill;
    ctx.fill();

    // 2. Liquid, clipped to the inner glass.
    const innerL = left + pad;
    const innerW = W - pad * 2;
    const innerTop = oy + pad * 1.1;
    const innerBottom = oy + H - pad;
    const uh = (innerBottom - innerTop) / this.cap;
    const layers = tube ? tube.layers : [];
    let surfaceY = innerBottom;
    if (layers.length) {
      ctx.save();
      this.glassPath(innerL, innerTop - pad * 0.2, innerW, innerBottom - innerTop + pad * 0.2, Math.max(2, r - pad * 0.7));
      ctx.clip();
      let yBottom = innerBottom;
      for (let k = 0; k < layers.length; k++) {
        const layer = layers[k];
        const hgt = layer.u * uh;
        if (hgt <= 0.01) continue;
        const yTop = yBottom - hgt;
        const ci = colorInfo(layer.c);
        const grad = this.gradient(`L${layer.c}|${Math.round(innerL)}|${Math.round(innerW)}`, () => {
          const g = ctx.createLinearGradient(innerL, 0, innerL + innerW, 0);
          g.addColorStop(0, ci.lo);
          g.addColorStop(0.22, ci.base);
          g.addColorStop(0.42, ci.hi);
          g.addColorStop(0.6, ci.base);
          g.addColorStop(1, ci.lo);
          return g;
        });
        ctx.fillStyle = grad;
        ctx.fillRect(innerL, yTop, innerW, hgt + 0.6);
        // Subtle vertical depth: darker bottom of each layer.
        const depth = ctx.createLinearGradient(0, yTop, 0, yTop + hgt);
        depth.addColorStop(0, 'rgba(255,255,255,0.10)');
        depth.addColorStop(1, 'rgba(0,0,0,0.16)');
        ctx.fillStyle = depth;
        ctx.fillRect(innerL, yTop, innerW, hgt + 0.6);
        if (this.patterns) this.drawPattern(ci, innerL, yTop, innerW, hgt, W);
        if (k > 0 && hgt > 2) {
          ctx.fillStyle = 'rgba(255,255,255,0.22)';
          ctx.fillRect(innerL, yTop, innerW, 1);
        }
        yBottom = yTop;
      }
      surfaceY = yBottom;
      ctx.restore();

      // Meniscus / top surface of the top layer (ellipse for depth).
      const top = layers[layers.length - 1];
      if (top) {
        const ci = colorInfo(top.c);
        const wob = tube.wobble ? tube.wobble * W : 0;
        const ry = Math.max(1.6, W * 0.06);
        ctx.beginPath();
        ctx.ellipse(ox, surfaceY + wob, innerW / 2, ry, 0, 0, Math.PI * 2);
        ctx.fillStyle = ci.hi;
        ctx.globalAlpha = 0.9;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = 'rgba(255,255,255,0.45)';
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    }

    // 3. Glass reflections and body.
    ctx.save();
    this.glassPath(left, oy, glassW, H, r);
    ctx.clip();
    const body = this.gradient(`B|${Math.round(W)}|${Math.round(oy)}`, () => {
      const g = ctx.createLinearGradient(0, oy, 0, oy + H);
      g.addColorStop(0, 'rgba(255,255,255,0.14)');
      g.addColorStop(0.5, 'rgba(255,255,255,0.02)');
      g.addColorStop(1, 'rgba(255,255,255,0.12)');
      return g;
    });
    ctx.fillStyle = body;
    ctx.fillRect(left, oy, glassW, H);
    // Specular highlight stripes (left strong, right thin, bottom reflection).
    const hl = ctx.createLinearGradient(left, 0, left + W * 0.2, 0);
    hl.addColorStop(0, 'rgba(255,255,255,0)');
    hl.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    hl.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = hl;
    ctx.fillRect(left + W * 0.1, oy + H * 0.08, W * 0.1, H * 0.78);
    ctx.fillStyle = 'rgba(255,255,255,0.22)';
    ctx.fillRect(left + W * 0.84, oy + H * 0.14, W * 0.035, H * 0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.beginPath();
    ctx.ellipse(ox, oy + H - W * 0.12, W * 0.28, W * 0.05, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    // 4. Outline.
    this.glassPath(left, oy, glassW, H, r);
    ctx.strokeStyle = th.glassStroke;
    ctx.lineWidth = Math.max(1.2, W * 0.028);
    ctx.stroke();

    // 5. Rim: back half faint, front half bright (gives the opening a 3D look).
    const rimRy = W * 0.085;
    ctx.beginPath();
    ctx.ellipse(ox, oy, W / 2, rimRy, 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fill();
    ctx.strokeStyle = th.glassStroke;
    ctx.lineWidth = Math.max(1, W * 0.02);
    ctx.stroke();
    ctx.beginPath();
    ctx.ellipse(ox, oy, W / 2, rimRy, 0, 0, Math.PI);
    ctx.strokeStyle = 'rgba(255,255,255,0.7)';
    ctx.lineWidth = Math.max(1.4, W * 0.03);
    ctx.stroke();

    // 6. Selection and hint rings.
    if (tube && tube.highlight) {
      const color = tube.highlight === 'guide' ? th.guide : th.accent;
      const pulse = tube.pulse != null ? tube.pulse : 1;
      ctx.beginPath();
      this.glassPath(left - W * 0.07, oy - W * 0.07, W * 1.14, H + W * 0.12, r + W * 0.06);
      ctx.strokeStyle = color;
      ctx.globalAlpha = 0.55 + 0.45 * pulse;
      ctx.lineWidth = Math.max(2.5, W * 0.05);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.restore();
    void index;
  }

  drawPattern(ci, l, t, w, h, W) {
    const ctx = this.ctx;
    const s = Math.max(5, W * 0.13);
    ctx.save();
    ctx.beginPath();
    ctx.rect(l, t, w, h);
    ctx.clip();
    ctx.strokeStyle = this.theme.patternInk;
    ctx.fillStyle = this.theme.patternLight;
    ctx.lineWidth = Math.max(1, W * 0.02);
    switch (ci.pattern) {
      case 'dots':
        for (let y = t + s / 2; y < t + h; y += s)
          for (let x = l + s / 2; x < l + w; x += s) {
            ctx.beginPath();
            ctx.arc(x, y, W * 0.028, 0, Math.PI * 2);
            ctx.fill();
          }
        break;
      case 'stripes':
        for (let x = l - h; x < l + w; x += s) {
          ctx.beginPath();
          ctx.moveTo(x, t + h);
          ctx.lineTo(x + h, t);
          ctx.stroke();
        }
        break;
      case 'rings':
        for (let y = t + s / 2; y < t + h; y += s)
          for (let x = l + s / 2; x < l + w; x += s) {
            ctx.beginPath();
            ctx.arc(x, y, W * 0.03, 0, Math.PI * 2);
            ctx.stroke();
          }
        break;
      case 'diamonds':
        for (let y = t + s / 2; y < t + h + s; y += s)
          for (let x = l + s / 2; x < l + w + s; x += s) {
            ctx.beginPath();
            ctx.moveTo(x, y - s * 0.3);
            ctx.lineTo(x + s * 0.3, y);
            ctx.lineTo(x, y + s * 0.3);
            ctx.lineTo(x - s * 0.3, y);
            ctx.closePath();
            ctx.fill();
          }
        break;
      case 'cross':
        for (let y = t + s / 2; y < t + h; y += s)
          for (let x = l + s / 2; x < l + w; x += s) {
            ctx.beginPath();
            ctx.moveTo(x - s * 0.2, y);
            ctx.lineTo(x + s * 0.2, y);
            ctx.moveTo(x, y - s * 0.2);
            ctx.lineTo(x, y + s * 0.2);
            ctx.stroke();
          }
        break;
      case 'chevron':
        for (let y = t + s / 2; y < t + h + s; y += s) {
          ctx.beginPath();
          for (let x = l; x <= l + w + s; x += s) {
            ctx.lineTo(x, y);
            ctx.lineTo(x + s / 2, y - s / 2);
          }
          ctx.stroke();
        }
        break;
      default:
        // waves
        for (let y = t + s / 2; y < t + h; y += s) {
          ctx.beginPath();
          for (let x = l; x <= l + w; x += 2) {
            const yy = y + Math.sin((x - l) / (s * 0.9)) * s * 0.18;
            if (x === l) ctx.moveTo(x, yy);
            else ctx.lineTo(x, yy);
          }
          ctx.stroke();
        }
    }
    ctx.restore();
  }

  drawStream(L, scene, src) {
    const ctx = this.ctx;
    const { pour } = scene;
    const from = L.pos[src];
    const to = L.pos[pour.dst];
    const side = to.x >= from.x ? 1 : -1;
    const sx = from.x + side * (L.W / 2) * 0.92;
    const sy = from.y + L.H * 0.02;
    const dstTube = scene.tubes[pour.dst];
    const units = dstTube.layers.reduce((s, l) => s + l.u, 0);
    const innerTop = to.y + L.pad * 1.1;
    const innerBottom = to.y + L.H - L.pad;
    const uh = (innerBottom - innerTop) / this.cap;
    const ty = innerBottom - units * uh;
    const tx = to.x;
    const col = colorInfo(pour.color);
    const midX = (sx + tx) / 2 + side * L.W * 0.05;
    const midY = (sy + ty) / 2;
    const alpha = Math.min(1, pour.flow * 4);

    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.quadraticCurveTo(midX, midY, tx, ty);
    ctx.strokeStyle = col.base;
    ctx.lineWidth = Math.max(2.5, L.W * 0.075);
    ctx.stroke();
    ctx.strokeStyle = col.hi;
    ctx.lineWidth = Math.max(1, L.W * 0.02);
    ctx.stroke();
    // Splash ring where the stream meets the liquid.
    ctx.beginPath();
    ctx.ellipse(tx, ty, L.W * 0.2 * (0.6 + 0.4 * pour.flow), L.W * 0.05, 0, 0, Math.PI * 2);
    ctx.strokeStyle = col.hi;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }
}

// Iscrtavanje gramofona na <canvas>. Statični dijelovi se crtaju jednom u slojeve,
// a pokretni (tanjur, ploča, ručka, LED-ice, klizač) u svakom kadru.

import { G, BRAND, TAU, ARM_REST, clamp } from './geometry.js';
import { BODY_GRID } from './bodygrid.js';

const C = G.C;

function mk(w, h) {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h));
  return c;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
function rr(c, x, y, w, h, r) {
  c.beginPath();
  c.moveTo(x + r, y); c.lineTo(x + w - r, y); c.arcTo(x + w, y, x + w, y + r, r);
  c.lineTo(x + w, y + h - r); c.arcTo(x + w, y + h, x + w - r, y + h, r);
  c.lineTo(x + r, y + h); c.arcTo(x, y + h, x, y + h - r, r);
  c.lineTo(x, y + r); c.arcTo(x, y, x + r, y, r); c.closePath();
}
function circle(c, x, y, r) { c.beginPath(); c.arc(x, y, r, 0, TAU); }
function ring(c, x, y, r1, r2) { c.beginPath(); c.arc(x, y, r2, 0, TAU); c.arc(x, y, r1, 0, TAU, true); }
function hsl(h, s, l, a = 1) { return `hsla(${h},${s}%,${l}%,${a})`; }

const F_BRAND = 'SvBrand, "Rockwell", Georgia, serif';
const F_COND = 'SvCond, "Arial Narrow", "Segoe UI", Arial, sans-serif';
const F_SCRIPT = 'SvScript, "Brush Script MT", cursive';

// boja zlatnog cilindra (gradijent preko širine)
function goldStops(g) {
  g.addColorStop(0, '#4f3a12');
  g.addColorStop(0.18, '#9c7a33');
  g.addColorStop(0.36, '#e7cf8c');
  g.addColorStop(0.46, '#fff1c4');
  g.addColorStop(0.6, '#c9a457');
  g.addColorStop(0.85, '#8a6a2a');
  g.addColorStop(1, '#3e2d0d');
  return g;
}
function blackCylStops(g) {
  g.addColorStop(0, '#050505');
  g.addColorStop(0.25, '#2a2a2c');
  g.addColorStop(0.42, '#55565a');
  g.addColorStop(0.55, '#2b2b2e');
  g.addColorStop(1, '#070707');
  return g;
}

export class Renderer {
  constructor(canvas) {
    this.cv = canvas;
    this.ctx = canvas.getContext('2d');
    this.k = 1;
    this.L = {};
    this.record = null;      // sloj ploče
    this.strobeHz = 100;
    this.showRecord = true;
  }

  // ---------- slojevi ----------
  layer(x, y, w, h, draw) {
    const k = this.k;
    const c = mk(w * k, h * k);
    const g = c.getContext('2d');
    g.scale(k, k); g.translate(-x, -y);
    draw(g, k);
    return { c, x, y, w, h };
  }
  put(l, ctx = this.ctx) { ctx.drawImage(l.c, l.x, l.y, l.w, l.h); }
  putRot(l, cx, cy, a, ctx = this.ctx) {
    ctx.save(); ctx.translate(cx, cy); ctx.rotate(a); ctx.translate(-cx, -cy);
    ctx.drawImage(l.c, l.x, l.y, l.w, l.h); ctx.restore();
  }

  resize(pxW, pxH) {
    this.cv.width = pxW; this.cv.height = pxH;
    this.k = pxW / G.view.w;
    this.build();
  }

  build() {
    const v = G.view;
    this.L.base = this.layer(v.x, v.y, v.w, v.h, (c) => this.drawBase(c));
    this.L.rows = G.strobeRows.map((row, i) => {
      const R = row.r + row.dot + 2;
      return this.layer(C.x - R, C.y - R, 2 * R, 2 * R, (c) => this.drawDotRow(c, row, i));
    });
    this.L.dotLight = this.layer(C.x - G.dotsOut, C.y - G.dotsOut, 2 * G.dotsOut, 2 * G.dotsOut, (c) => {
      ring(c, C.x, C.y, G.dotsIn, G.dotsOut); c.clip('evenodd');
      const g = c.createLinearGradient(C.x + 300, C.y - 600, C.x - 300, C.y + 600);
      g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.45, 'rgba(0,0,0,0.05)'); g.addColorStop(1, 'rgba(0,0,0,0.5)');
      c.fillStyle = g; c.fillRect(C.x - G.dotsOut, C.y - G.dotsOut, 2 * G.dotsOut, 2 * G.dotsOut);
    });
    const m = G.matR + 1;
    this.L.mat = this.layer(C.x - m, C.y - m, 2 * m, 2 * m, (c, k) => this.drawMat(c, k));
    const a = { x: 1250, y: 150, w: 360, h: 1180 };
    this.L.arm = this.layer(a.x, a.y, a.w, a.h, (c) => this.drawArm(c));
    this.L.armShadow = this.layer(a.x - 40, a.y - 40, a.w + 80, a.h + 80, (c, k) => {
      c.filter = `brightness(0) blur(${(5 * k).toFixed(2)}px)`;
      c.drawImage(this.L.arm.c, a.x, a.y, a.w, a.h);
      c.filter = 'none';
    });
    this.L.powerKnob = this.layer(G.power.x - 60, G.power.y - 60, 120, 120, (c) => this.drawPowerKnob(c));
    this.L.fader = this.layer(G.pitch.cx - 45, -50, 90, 100, (c) => this.drawFaderKnob(c, G.pitch.cx, 0));
    const A = G.adapter45;
    this.L.adapter = this.layer(A.x - A.r - 8, A.y - A.r - 8, 2 * A.r + 16, 2 * A.r + 16, (c) => this.drawAdapter45(c));
    if (this.recordInfo) this.setRecord(this.recordInfo);
  }

  // ---------- kućište i statični dijelovi ----------
  drawBase(c) {
    const b = G.body;
    // sjena ispod kućišta
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.45)'; c.shadowBlur = 10; c.shadowOffsetY = 3;
    rr(c, b.x, b.y, b.w, b.h, b.r); c.fillStyle = '#9a0a20'; c.fill();
    c.restore();

    // osvjetljenje crvenog laka
    c.save();
    rr(c, b.x, b.y, b.w, b.h, b.r); c.clip();
    const g = BODY_GRID, tiny = mk(g.w, g.h), tg = tiny.getContext('2d');
    const id = tg.createImageData(g.w, g.h);
    for (let i = 0; i < g.w * g.h; i++) {
      id.data[i * 4] = g.data[i * 3]; id.data[i * 4 + 1] = g.data[i * 3 + 1];
      id.data[i * 4 + 2] = g.data[i * 3 + 2]; id.data[i * 4 + 3] = 255;
    }
    tg.putImageData(id, 0, 0);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    c.drawImage(tiny, g.x0, g.y0, g.w * g.cell, g.h * g.cell);
    // fina metalik zrnatost
    c.globalAlpha = 0.05; c.fillStyle = this.noisePattern(c, 1); c.fillRect(b.x, b.y, b.w, b.h); c.globalAlpha = 1;
    // gornji brid (kosina)
    let lg = c.createLinearGradient(0, b.y, 0, b.y + 15);
    lg.addColorStop(0, 'rgba(255,225,230,0.75)'); lg.addColorStop(0.35, 'rgba(255,170,180,0.35)'); lg.addColorStop(1, 'rgba(255,120,140,0)');
    c.fillStyle = lg; c.fillRect(b.x, b.y, b.w, 15);
    lg = c.createLinearGradient(b.x, 0, b.x + 5, 0);
    lg.addColorStop(0, 'rgba(60,0,10,0.55)'); lg.addColorStop(1, 'rgba(60,0,10,0)');
    c.fillStyle = lg; c.fillRect(b.x, b.y, 5, b.h);
    lg = c.createLinearGradient(b.x + b.w, 0, b.x + b.w - 5, 0);
    lg.addColorStop(0, 'rgba(60,0,10,0.5)'); lg.addColorStop(1, 'rgba(60,0,10,0)');
    c.fillStyle = lg; c.fillRect(b.x + b.w - 5, b.y, 5, b.h);
    c.fillStyle = 'rgba(255,190,190,0.55)'; c.fillRect(b.x, b.y + b.h - 1.5, b.w, 1.5);
    c.restore();

    this.drawPlatterBase(c);
    this.drawAdapter45(c);
    this.drawTopHole(c);
    this.drawArmBase(c);
    this.drawControls(c);
    this.drawPitchSection(c);
    this.drawLabels(c);
  }

  noisePattern(c, scale) {
    if (!this._noise) {
      const n = mk(128, 128), g = n.getContext('2d'), id = g.createImageData(128, 128), r = rng(7);
      for (let i = 0; i < 128 * 128; i++) { const v = r() * 255; id.data.set([v, v, v, 255], i * 4); }
      g.putImageData(id, 0, 0); this._noise = n;
    }
    const p = c.createPattern(this._noise, 'repeat');
    if (scale !== 1) p.setTransform(new DOMMatrix().scale(scale));
    return p;
  }

  drawPlatterBase(c) {
    // utor/sjena oko tanjura
    let g = c.createRadialGradient(C.x, C.y, G.platterR - 2, C.x, C.y, G.platterR + 10);
    g.addColorStop(0, 'rgba(40,0,6,0.85)'); g.addColorStop(0.45, 'rgba(70,0,12,0.35)'); g.addColorStop(1, 'rgba(90,0,15,0)');
    ring(c, C.x, C.y, G.platterR - 2, G.platterR + 10); c.fillStyle = g; c.fill('evenodd');
    // svjetlija refleksija tanjura na laku (dolje lijevo)
    c.save();
    ring(c, C.x, C.y, G.platterR + 2, G.platterR + 26); c.clip('evenodd');
    g = c.createLinearGradient(C.x - 600, C.y + 400, C.x + 200, C.y - 500);
    g.addColorStop(0, 'rgba(255,80,100,0.25)'); g.addColorStop(0.5, 'rgba(255,80,100,0)');
    c.fillStyle = g; c.fillRect(C.x - 700, C.y - 700, 1400, 1400);
    c.restore();

    // tamni vanjski rub tanjura
    circle(c, C.x, C.y, G.platterR); c.fillStyle = '#171718'; c.fill();
    // srebrna kosina
    g = c.createLinearGradient(C.x, C.y - G.platterR, C.x, C.y + G.platterR);
    g.addColorStop(0, '#f2f2f4'); g.addColorStop(0.2, '#a9a9ac'); g.addColorStop(0.5, '#77777b');
    g.addColorStop(0.8, '#a3a3a6'); g.addColorStop(1, '#e4e4e6');
    ring(c, C.x, C.y, G.bevelIn, G.platterR - 2.5); c.fillStyle = g; c.fill('evenodd');
    // lijevo/desno: tamnije
    g = c.createLinearGradient(C.x - G.platterR, 0, C.x + G.platterR, 0);
    g.addColorStop(0, 'rgba(0,0,0,0.25)'); g.addColorStop(0.15, 'rgba(0,0,0,0)'); g.addColorStop(0.85, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.25)');
    ring(c, C.x, C.y, G.bevelIn, G.platterR - 2.5); c.fillStyle = g; c.fill('evenodd');
    // traka s točkicama
    g = c.createRadialGradient(C.x, C.y, G.dotsIn, C.x, C.y, G.dotsOut);
    g.addColorStop(0, '#202022'); g.addColorStop(0.5, '#323133'); g.addColorStop(1, '#232325');
    ring(c, C.x, C.y, G.dotsIn, G.dotsOut); c.fillStyle = g; c.fill('evenodd');
    c.lineWidth = 1; c.strokeStyle = 'rgba(0,0,0,0.8)';
    circle(c, C.x, C.y, G.dotsOut); c.stroke(); circle(c, C.x, C.y, G.dotsIn); c.stroke();
    // unutarnji srebrni prsten
    g = c.createLinearGradient(C.x, C.y - G.dotsIn, C.x, C.y + G.dotsIn);
    g.addColorStop(0, '#e8e8ea'); g.addColorStop(0.3, '#9c9ca0'); g.addColorStop(0.55, '#6f6f73'); g.addColorStop(0.85, '#bdbdbf'); g.addColorStop(1, '#f4f4f5');
    ring(c, C.x, C.y, G.ringIn, G.dotsIn - 0.5); c.fillStyle = g; c.fill('evenodd');
  }

  drawDotRow(c, row, idx) {
    const N = this.rowCount(row);
    const off = (idx % 2) * 0.5;
    for (let j = 0; j < N; j++) {
      const a = (j + off) / N * TAU;
      const x = C.x + Math.cos(a) * row.r, y = C.y + Math.sin(a) * row.r;
      const g = c.createRadialGradient(x - row.dot * 0.35, y - row.dot * 0.35, 0, x, y, row.dot);
      g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#dcdcde'); g.addColorStop(0.9, '#a2a2a6'); g.addColorStop(1, '#5a5a5e');
      circle(c, x, y, row.dot); c.fillStyle = g; c.fill();
    }
  }
  rowCount(row) {
    // broj točkica da red "stoji" pod stroboskopom pri 33 1/3 okr/min + pct
    return Math.round(this.strobeHz * 60 / (100 / 3 * (1 + row.pct / 100)));
  }

  drawMat(c, k) {
    const R = G.matR;
    c.save(); circle(c, C.x, C.y, R); c.clip();
    // filc
    const px = Math.ceil(2 * R * k), felt = mk(px, px), fg = felt.getContext('2d');
    const id = fg.createImageData(px, px), r = rng(99);
    for (let i = 0; i < px * px; i++) {
      const v = 14 + r() * 16 + (r() < 0.04 ? 18 : 0);
      id.data[i * 4] = v; id.data[i * 4 + 1] = v * 0.98; id.data[i * 4 + 2] = v * 1.02; id.data[i * 4 + 3] = 255;
    }
    fg.putImageData(id, 0, 0);
    c.filter = `blur(${(0.55).toFixed(2)}px)`;
    c.drawImage(felt, C.x - R, C.y - R, 2 * R, 2 * R);
    c.filter = 'none';
    // zlatni prsten
    const glitter = this.glitter(c, k);
    c.lineWidth = 5.5; c.strokeStyle = glitter; circle(c, C.x, C.y, G.goldRingR); c.stroke();
    // logotip
    const text = BRAND.name;
    let size = 200;
    c.font = `800 ${size}px ${F_BRAND}`;
    let m = c.measureText(text);
    const cap = m.actualBoundingBoxAscent || size * 0.7;
    size = size * 127 / cap;
    c.font = `800 ${size}px ${F_BRAND}`;
    m = c.measureText(text);
    if (m.width > 900) { size *= 900 / m.width; c.font = `800 ${size}px ${F_BRAND}`; }
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillStyle = glitter;
    c.fillText(text, C.x, 705);
    c.save();
    c.translate(C.x, C.y); c.rotate(Math.PI); c.translate(-C.x, -C.y);
    c.fillStyle = this.speckle(c, k, [92, 94, 99], 0.35, 11); c.fillText(text, C.x, 705);
    c.restore();
    // rub filca
    const g = c.createRadialGradient(C.x, C.y, R - 14, C.x, C.y, R);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.6)');
    c.fillStyle = g; c.fillRect(C.x - R, C.y - R, 2 * R, 2 * R);
    c.restore();
  }

  glitter(c, k) { return this.speckle(c, k, [205, 165, 96], 0.6, 3, true); }
  speckle(c, k, [R0, G0, B0], amount, seed, sparkle) {
    const s = 96, n = mk(s, s), g = n.getContext('2d'), id = g.createImageData(s, s), r = rng(seed);
    for (let i = 0; i < s * s; i++) {
      const t = 1 - amount / 2 + r() * amount, sp = sparkle && r() < 0.05 ? 1.45 : 1;
      id.data[i * 4] = Math.min(255, R0 * t * sp); id.data[i * 4 + 1] = Math.min(255, G0 * t * sp);
      id.data[i * 4 + 2] = Math.min(255, B0 * t * sp * (sp > 1 ? 1.4 : 1)); id.data[i * 4 + 3] = 255;
    }
    g.putImageData(id, 0, 0);
    const p = c.createPattern(n, 'repeat');
    p.setTransform(new DOMMatrix().scale(1.1 / k));
    return p;
  }

  drawAdapter45(c) {
    const a = G.adapter45;
    c.save(); c.shadowColor = 'rgba(60,0,0,0.5)'; c.shadowBlur = 6; c.shadowOffsetY = 2;
    circle(c, a.x, a.y, a.r); c.fillStyle = '#0d0d0e'; c.fill(); c.restore();
    let g = c.createLinearGradient(a.x - a.r, a.y - a.r, a.x + a.r, a.y + a.r);
    g.addColorStop(0, '#3a3a3d'); g.addColorStop(0.5, '#101011'); g.addColorStop(1, '#2a2a2c');
    ring(c, a.x, a.y, a.r - 6, a.r - 1); c.fillStyle = g; c.fill('evenodd');
    // brušeni metal (konusni gradijent)
    const r2 = a.r - 9;
    g = c.createConicGradient(-Math.PI / 4, a.x, a.y);
    const st = ['#1b1b1d', '#6c6c70', '#1e1e20', '#8a8a8e', '#1b1b1d', '#5e5e62', '#1e1e20', '#88888c', '#1b1b1d'];
    st.forEach((s, i) => g.addColorStop(i / (st.length - 1), s));
    circle(c, a.x, a.y, r2); c.fillStyle = g; c.fill();
    c.globalAlpha = 0.06; c.fillStyle = this.noisePattern(c, 0.5); circle(c, a.x, a.y, r2); c.fill(); c.globalAlpha = 1;
    circle(c, a.x, a.y, 15); c.fillStyle = '#0c0c0c'; c.fill();
    g = c.createRadialGradient(a.x, a.y, 2, a.x, a.y, 15);
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(90,90,95,0.6)');
    c.fillStyle = g; c.fill();
    circle(c, a.x, a.y, 5.5); c.fillStyle = '#c8102e'; c.fill();
  }

  drawTopHole(c) {
    const h = G.topHole;
    circle(c, h.x, h.y, h.r); c.fillStyle = '#7a0718'; c.fill();
    circle(c, h.x, h.y, h.r - 3); c.fillStyle = '#0b0b0c'; c.fill();
    const g = c.createRadialGradient(h.x - 5, h.y - 6, 2, h.x, h.y, h.r - 3);
    g.addColorStop(0, '#2e2e31'); g.addColorStop(1, '#060606');
    circle(c, h.x, h.y, h.r - 8); c.fillStyle = g; c.fill();
    c.lineWidth = 1.5; c.strokeStyle = '#3c3c40'; c.stroke();
  }

  drawArmBase(c) {
    const B = G.armBase;
    c.save(); c.shadowColor = 'rgba(40,0,5,0.6)'; c.shadowBlur = 8; c.shadowOffsetY = 2;
    circle(c, B.x, B.y, B.r); c.fillStyle = '#0c0c0d'; c.fill(); c.restore();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.12)'; circle(c, B.x, B.y, B.r - 1); c.stroke();
    // oblikovani prsten
    let g = c.createRadialGradient(B.x - 30, B.y - 40, 60, B.x, B.y, 205);
    g.addColorStop(0, '#26262a'); g.addColorStop(1, '#121214');
    ring(c, B.x, B.y, 150, 198); c.fillStyle = g; c.fill('evenodd');
    c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 1.5; circle(c, B.x, B.y, 198); c.stroke();
    // udubljenje u obliku slova C (lijevo dolje)
    c.beginPath(); c.arc(B.x, B.y, 176, Math.PI * 0.62, Math.PI * 1.15); c.lineWidth = 34; c.strokeStyle = '#0a0a0b'; c.stroke();
    // unutarnja ploča
    g = c.createRadialGradient(B.x + 20, B.y - 30, 10, B.x, B.y, 150);
    g.addColorStop(0, '#2a2a2d'); g.addColorStop(1, '#0f0f11');
    circle(c, B.x, B.y, 150); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(0,0,0,0.9)'; c.lineWidth = 2; c.stroke();
    circle(c, B.x + 4, B.y + 4, 118); c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 2; c.stroke();
    // lijevi nosač (C)
    c.beginPath(); c.arc(B.x - 10, B.y + 25, 112, Math.PI * 0.86, Math.PI * 1.08);
    c.lineWidth = 12; c.strokeStyle = '#3a3a3e'; c.stroke();
    c.lineWidth = 3; c.strokeStyle = '#5c5c61'; c.stroke();
    // vijak dolje lijevo
    circle(c, 1445, 473, 13); c.fillStyle = '#1e1e21'; c.fill(); c.strokeStyle = '#46464b'; c.lineWidth = 1.5; c.stroke();
    // zlatni klin (dizalo ručke)
    g = c.createLinearGradient(0, 495, 0, 512); goldStops(g);
    c.lineCap = 'round'; c.lineWidth = 9; c.strokeStyle = g;
    c.beginPath(); c.moveTo(1412, 500); c.lineTo(1462, 508); c.stroke();
    circle(c, 1410, 500, 8); c.fillStyle = g; c.fill();
    // naslon ručke
    rr(c, 1452, 568, 58, 26, 6); c.fillStyle = '#141416'; c.fill(); c.strokeStyle = '#38383c'; c.lineWidth = 1.5; c.stroke();
    // LOCK
    const lk = G.lockKnob;
    circle(c, lk.x, lk.y, lk.r + 4); c.fillStyle = '#08080a'; c.fill();
    g = c.createRadialGradient(lk.x - 5, lk.y - 6, 1, lk.x, lk.y, lk.r);
    g.addColorStop(0, '#5a5a5f'); g.addColorStop(0.5, '#222225'); g.addColorStop(1, '#0c0c0d');
    circle(c, lk.x, lk.y, lk.r); c.fillStyle = g; c.fill();
    this.arcText(c, 'LOCK', lk.x, lk.y, lk.r + 9, -Math.PI / 2 - 0.15, `600 9px ${F_COND}`, '#e8e8e8');
    // anti-skating
    this.drawAntiSkate(c, 0);
  }

  drawAntiSkate(c, value) {
    const a = G.antiSkate;
    c.save(); c.shadowColor = 'rgba(0,0,0,0.8)'; c.shadowBlur = 6;
    circle(c, a.x, a.y, a.r); c.fillStyle = '#0b0b0c'; c.fill(); c.restore();
    // nazubljeni rub
    for (let i = 0; i < 90; i++) {
      const t = i / 90 * TAU;
      c.beginPath(); c.moveTo(a.x + Math.cos(t) * (a.r - 1), a.y + Math.sin(t) * (a.r - 1));
      c.lineTo(a.x + Math.cos(t) * (a.r - 5), a.y + Math.sin(t) * (a.r - 5));
      c.strokeStyle = i % 2 ? '#2a2a2d' : '#151517'; c.lineWidth = 1.6; c.stroke();
    }
    circle(c, a.x, a.y, a.r - 6); c.fillStyle = '#121214'; c.fill();
    this.arcText(c, 'ANTI-SKATING', a.x, a.y, a.r - 13, -Math.PI / 2 - 0.05, `600 8.5px ${F_COND}`, '#f2f2f2');
    // skala 0..3
    c.strokeStyle = '#e9e9e9'; c.fillStyle = '#e9e9e9'; c.lineWidth = 1;
    const a0 = Math.PI * 1.0, a1 = -Math.PI * 0.3;
    for (let i = 0; i <= 30; i++) {
      const t = a0 + (a1 - a0) * i / 30, L = i % 10 === 0 ? 7 : 4;
      c.beginPath(); c.moveTo(a.x + Math.cos(t) * (a.r - 8), a.y + Math.sin(t) * (a.r - 8));
      c.lineTo(a.x + Math.cos(t) * (a.r - 8 - L), a.y + Math.sin(t) * (a.r - 8 - L)); c.stroke();
    }
    c.font = `600 10px ${F_COND}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    ['0', '1', '2', '3'].forEach((s, i) => {
      const t = a0 + (a1 - a0) * i / 3;
      c.fillText(s, a.x + Math.cos(t) * (a.r - 24), a.y + Math.sin(t) * (a.r - 24));
    });
    // središnji gumb s oznakom
    const g = c.createRadialGradient(a.x - 4, a.y - 5, 1, a.x, a.y, 15);
    g.addColorStop(0, '#6a6a70'); g.addColorStop(0.6, '#2a2a2d'); g.addColorStop(1, '#0e0e10');
    circle(c, a.x, a.y, 15); c.fillStyle = g; c.fill();
    const t = a0 + (a1 - a0) * clamp(value, 0, 3) / 3;
    c.beginPath(); c.moveTo(a.x, a.y); c.lineTo(a.x + Math.cos(t) * 14, a.y + Math.sin(t) * 14);
    c.strokeStyle = '#f5f5f5'; c.lineWidth = 2; c.stroke();
  }

  arcText(c, text, cx, cy, r, center, font, color) {
    c.save(); c.font = font; c.fillStyle = color; c.textAlign = 'center'; c.textBaseline = 'middle';
    const widths = [...text].map((ch) => c.measureText(ch).width);
    const total = widths.reduce((s, w) => s + w, 0) * 1.08;
    let ang = center - total / r / 2;
    [...text].forEach((ch, i) => {
      const w = widths[i] * 1.08, t = ang + w / r / 2;
      c.save(); c.translate(cx + Math.cos(t) * r, cy + Math.sin(t) * r); c.rotate(t + Math.PI / 2);
      c.fillText(ch, 0, 0); c.restore();
      ang += w / r;
    });
    c.restore();
  }

  drawControls(c) {
    // START·STOP
    const s = G.startStop;
    c.save(); c.shadowColor = 'rgba(40,0,5,0.6)'; c.shadowBlur = 6; c.shadowOffsetY = 2;
    rr(c, s.x, s.y, s.w, s.h, 7); c.fillStyle = '#060606'; c.fill(); c.restore();
    let g = c.createLinearGradient(s.x, s.y, s.x, s.y + s.h);
    g.addColorStop(0, '#2b2b2e'); g.addColorStop(0.07, '#151517'); g.addColorStop(1, '#0a0a0b');
    rr(c, s.x + 4, s.y + 4, s.w - 8, s.h - 8, 5); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.10)'; c.lineWidth = 1; c.stroke();
    c.fillStyle = '#f3f3f3'; c.font = `500 15.5px ${F_COND}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText('START · STOP', s.x + s.w / 2, s.y + s.h / 2 + 2);

    // 33 / 45
    const sp = G.speed;
    rr(c, sp.x, sp.y, sp.w, sp.h, 4); c.fillStyle = '#070708'; c.fill();
    c.strokeStyle = 'rgba(255,150,160,0.35)'; c.lineWidth = 1; c.stroke();
    [[sp.x + 4, '33'], [sp.x + 95, '45']].forEach(([x, t]) => {
      g = c.createLinearGradient(0, sp.y + 3, 0, sp.y + sp.h - 3);
      g.addColorStop(0, '#2a2a2d'); g.addColorStop(0.15, '#18181a'); g.addColorStop(1, '#0d0d0e');
      rr(c, x, sp.y + 3, 86, sp.h - 6, 3); c.fillStyle = g; c.fill();
      c.fillStyle = '#ededed'; c.font = `500 13.5px ${F_COND}`; c.textAlign = 'left'; c.textBaseline = 'middle';
      c.fillText(t, x + 10, sp.y + sp.h / 2 + 1);
      rr(c, x + 50, sp.y + 14, 26, 6, 2); c.fillStyle = '#2a1416'; c.fill();
    });

    // legenda stroboskopa
    c.fillStyle = '#f0e6e8'; c.font = `500 10.5px ${F_COND}`; c.textAlign = 'left'; c.textBaseline = 'middle';
    const lx = 193, ly = 1163;
    [['+6.4', 1.6], ['3.3', 1.6], ['0', 3.2], ['−3.3', 1.6]].forEach(([t, d], i) => {
      circle(c, lx, ly + i * 11.5, d); c.fill();
      c.fillText(t, lx + (i === 0 || i === 3 ? 5 : 10), ly + i * 11.5 + 0.5);
    });
    c.fillText('%', lx + 38, ly + 2 * 11.5);
    c.strokeStyle = '#f0e6e8'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(lx + 27, ly); c.lineTo(lx + 35, ly); c.lineTo(lx + 35, ly + 3 * 11.5); c.lineTo(lx + 27, ly + 3 * 11.5); c.stroke();

    // podnožje ciljnog svjetla
    const t = G.targetLight;
    circle(c, t.x, t.y, t.r + 5); c.fillStyle = 'rgba(60,0,10,0.45)'; c.fill();

    // sjena gumba za napajanje
    const p = G.power;
    g = c.createRadialGradient(p.x - 6, p.y + 14, 20, p.x - 6, p.y + 14, 95);
    g.addColorStop(0, 'rgba(30,0,5,0.55)'); g.addColorStop(1, 'rgba(30,0,5,0)');
    c.fillStyle = g; circle(c, p.x - 6, p.y + 14, 95); c.fill();
    circle(c, p.x, p.y, p.r + 3); c.fillStyle = '#120406'; c.fill();
  }

  drawPowerKnob(c) {
    const p = G.power;
    // nazubljeni vanjski prsten
    circle(c, p.x, p.y, p.r); c.fillStyle = '#0d0d0e'; c.fill();
    for (let i = 0; i < 120; i++) {
      const t = i / 120 * TAU;
      c.beginPath(); c.moveTo(p.x + Math.cos(t) * (p.r - 1), p.y + Math.sin(t) * (p.r - 1));
      c.lineTo(p.x + Math.cos(t) * (p.r - 9), p.y + Math.sin(t) * (p.r - 9));
      c.strokeStyle = i % 2 ? '#2d2d30' : '#121214'; c.lineWidth = 1.4; c.stroke();
    }
    // brušeni konusni vrh
    const r = p.r - 12;
    const g = c.createConicGradient(-Math.PI / 3, p.x, p.y);
    const st = ['#0f0f10', '#5c5c60', '#161618', '#7d7d82', '#121213', '#4f4f53', '#141415', '#76767a', '#0f0f10'];
    st.forEach((s, i) => g.addColorStop(i / (st.length - 1), s));
    circle(c, p.x, p.y, r); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.15)'; c.lineWidth = 1; c.stroke();
    c.globalAlpha = 0.07; c.fillStyle = this.noisePattern(c, 0.5); circle(c, p.x, p.y, r); c.fill(); c.globalAlpha = 1;
    // natpisi OFF / ON i strelica
    this.arcText(c, 'OFF', p.x, p.y, r - 7, -Math.PI * 0.62, `500 9px ${F_COND}`, '#d8d8d8');
    this.arcText(c, 'ON', p.x, p.y, r - 7, Math.PI * 0.02, `500 9px ${F_COND}`, '#d8d8d8');
    c.beginPath(); c.arc(p.x, p.y, r - 7, -Math.PI * 0.43, -Math.PI * 0.12);
    c.strokeStyle = '#cfcfcf'; c.lineWidth = 1; c.stroke();
    const ta = -Math.PI * 0.12, ax = p.x + Math.cos(ta) * (r - 7), ay = p.y + Math.sin(ta) * (r - 7);
    c.beginPath(); c.moveTo(ax - 3, ay - 4); c.lineTo(ax + 1, ay + 1); c.lineTo(ax + 4, ay - 4); c.fillStyle = '#cfcfcf'; c.fill();
  }

  drawPitchSection(c) {
    const P = G.pitch, f = P.frame;
    // okvir klizača (udubljenje u laku)
    let g = c.createLinearGradient(f.x, 0, f.x + f.w, 0);
    g.addColorStop(0, '#8d0a1f'); g.addColorStop(0.5, '#b0102a'); g.addColorStop(1, '#8e0a20');
    rr(c, f.x, f.y, f.w, f.h, 3); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(40,0,6,0.7)'; c.lineWidth = 1.5; c.stroke();
    c.strokeStyle = 'rgba(255,170,180,0.6)'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(f.x + 2, f.y + f.h - 0.5); c.lineTo(f.x + f.w - 2, f.y + f.h - 0.5); c.stroke();
    c.beginPath(); c.moveTo(f.x + f.w - 0.5, f.y + 3); c.lineTo(f.x + f.w - 0.5, f.y + f.h - 3); c.stroke();
    // utor
    const s = P.slot;
    rr(c, s.x, s.y, s.w, s.h, s.w / 2); c.fillStyle = '#050505'; c.fill();
    g = c.createLinearGradient(s.x, 0, s.x + s.w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.0)'); g.addColorStop(0.8, 'rgba(255,255,255,0.06)'); g.addColorStop(1, 'rgba(255,255,255,0.18)');
    c.fillStyle = g; c.fill();
    // skala
    c.fillStyle = '#f2e9ea'; c.strokeStyle = '#f2e9ea'; c.lineWidth = 1;
    c.font = `500 10.5px ${F_COND}`; c.textAlign = 'right'; c.textBaseline = 'middle';
    const step = P.travel / 8;
    c.beginPath(); c.moveTo(P.scaleX + 3, P.zeroY - P.travel); c.lineTo(P.scaleX + 3, P.zeroY + P.travel); c.stroke();
    for (let i = -8; i <= 8; i++) {
      const y = P.zeroY + i * step;
      if (i === 0) continue;
      if (i % 2 === 0) {
        c.fillRect(P.scaleX - 2.5, y - 3, 6, 6);
        const lab = i === -8 ? '-8' : i === 8 ? '+8' : String(Math.abs(i));
        c.fillText(lab, P.scaleX - 6, y + 0.5);
      } else { c.beginPath(); c.moveTo(P.scaleX, y); c.lineTo(P.scaleX + 3, y); c.stroke(); }
    }
    // LED 0 i linija do RESET
    rr(c, P.ledX - 8, P.zeroY - 4, 16, 8, 2.5); c.fillStyle = '#3a0f13'; c.fill();
    c.strokeStyle = '#f2e9ea'; c.lineWidth = 1;
    c.beginPath(); c.moveTo(P.ledX - 14, P.zeroY); c.lineTo(G.reset.x + 2, P.zeroY); c.lineTo(G.reset.x + 2, G.reset.y - G.reset.r - 6); c.stroke();
    // RESET gumb
    const R = G.reset;
    c.save(); c.shadowColor = 'rgba(30,0,5,0.7)'; c.shadowBlur = 8; c.shadowOffsetY = 3;
    circle(c, R.x, R.y, R.r); c.fillStyle = '#050505'; c.fill(); c.restore();
    g = c.createRadialGradient(R.x - 8, R.y - 10, 2, R.x, R.y, R.r);
    g.addColorStop(0, '#4c4c50'); g.addColorStop(0.35, '#1b1b1d'); g.addColorStop(1, '#050505');
    circle(c, R.x, R.y, R.r - 2); c.fillStyle = g; c.fill();
    c.fillStyle = '#f2e9ea'; c.font = `500 10.5px ${F_COND}`; c.textAlign = 'center';
    c.fillText('RESET', R.x - 1, R.y + R.r + 24);
    c.fillText('PITCH ADJ', f.x + f.w / 2, f.y + f.h + 20);
    // ×2
    const x = G.x2;
    rr(c, x.x, x.y, x.w, x.h, 3); c.fillStyle = '#080809'; c.fill();
    c.strokeStyle = 'rgba(255,150,160,0.35)'; c.lineWidth = 1; c.stroke();
    rr(c, x.x + 3, x.y + 3, x.w - 6, x.h - 6, 2); c.fillStyle = '#18181a'; c.fill();
    c.fillStyle = '#ededed'; c.font = `500 12.5px ${F_COND}`; c.textAlign = 'left'; c.textBaseline = 'middle';
    c.fillText('×2', x.x + 13, x.y + x.h / 2 + 1);
    rr(c, x.x + 46, x.y + 10, 21, 6, 2); c.fillStyle = '#2a1416'; c.fill();
  }

  drawFaderKnob(c, cx, cy) {
    const P = G.pitch, w = P.knobW, h = P.knobH, x = cx - w / 2, y = cy - h / 2;
    c.save(); c.shadowColor = 'rgba(20,0,0,0.7)'; c.shadowBlur = 8; c.shadowOffsetY = 4;
    rr(c, x, y, w, h, 5); c.fillStyle = '#0b0b0c'; c.fill(); c.restore();
    let g = c.createLinearGradient(0, y, 0, y + h);
    g.addColorStop(0, '#2a2a2d'); g.addColorStop(0.12, '#141416'); g.addColorStop(0.42, '#1d1d20');
    g.addColorStop(0.47, '#5e5e63'); g.addColorStop(0.5, '#c8c8cc'); g.addColorStop(0.53, '#3a3a3e');
    g.addColorStop(0.6, '#101012'); g.addColorStop(1, '#060607');
    rr(c, x + 2, y + 2, w - 4, h - 4, 4); c.fillStyle = g; c.fill();
    g = c.createLinearGradient(x, 0, x + w, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.08)'); g.addColorStop(0.5, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(0,0,0,0.35)');
    c.fillStyle = g; c.fill();
  }

  drawLabels(c) {
    const n = G.nameplate;
    c.textAlign = 'left'; c.textBaseline = 'alphabetic';
    const g = c.createLinearGradient(0, n.y, 0, n.y + 26);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.6, '#e6dcdc'); g.addColorStop(1, '#c9bcbc');
    c.fillStyle = g; c.font = `800 27px ${F_BRAND}`;
    c.fillText(BRAND.name, n.x, n.y + 22);
    c.font = `500 10.5px ${F_COND}`;
    c.fillStyle = '#f4ecec'; c.fillText('DIRECT DRIVE TURNTABLE', n.x, n.y + 42);
    let w = c.measureText('DIRECT DRIVE TURNTABLE ').width;
    c.fillStyle = 'rgba(244,236,236,0.7)'; c.fillText('SYSTEM', n.x + w, n.y + 42);
    w += c.measureText('SYSTEM  ').width;
    c.fillStyle = '#f4ecec'; c.font = `500 11.5px ${F_COND}`; c.fillText(BRAND.model, n.x + w + 4, n.y + 42);

    // pločica "limited edition"
    const p = G.plaque;
    c.save(); c.shadowColor = 'rgba(30,0,5,0.5)'; c.shadowBlur = 4; c.shadowOffsetY = 1;
    let gg = c.createLinearGradient(p.x, p.y, p.x + p.w, p.y + p.h);
    gg.addColorStop(0, '#f3dfa5'); gg.addColorStop(0.5, '#b58f45'); gg.addColorStop(1, '#efd79a');
    rr(c, p.x, p.y, p.w, p.h, 2); c.fillStyle = gg; c.fill(); c.restore();
    rr(c, p.x + 2.5, p.y + 2.5, p.w - 5, 30, 1); c.fillStyle = '#0c0b0a'; c.fill();
    gg = c.createLinearGradient(0, p.y + 34, 0, p.y + p.h - 3);
    gg.addColorStop(0, '#f6e7bd'); gg.addColorStop(1, '#d8bb78');
    c.fillStyle = gg; c.fillRect(p.x + 2.5, p.y + 34, p.w - 5, p.h - 37);
    gg = c.createLinearGradient(p.x, 0, p.x + p.w, 0);
    gg.addColorStop(0, '#e9cf8c'); gg.addColorStop(0.5, '#fff0c6'); gg.addColorStop(1, '#d7b56b');
    c.fillStyle = gg; c.font = `400 24px ${F_SCRIPT}`; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.fillText(BRAND.edition, p.x + p.w / 2, p.y + 26);
    c.fillStyle = '#1b140a'; c.font = `500 10.5px ${F_COND}`; c.textAlign = 'left';
    c.fillText(BRAND.limited, p.x + 9, p.y + p.h - 6);
  }

  // ---------- ručka ----------
  armTubePath() {
    const p = new Path2D();
    p.moveTo(1497, 318);
    p.bezierCurveTo(1496, 420, 1478, 520, 1475, 590);
    p.bezierCurveTo(1472, 660, 1492, 740, 1508, 820);
    p.bezierCurveTo(1520, 880, 1518, 940, 1496, 990);
    p.bezierCurveTo(1482, 1020, 1468, 1038, 1450, 1058);
    return p;
  }

  armTubePoints() {
    const segs = [
      [[1497, 318], [1496, 420], [1478, 520], [1475, 590]],
      [[1475, 590], [1472, 660], [1492, 740], [1508, 820]],
      [[1508, 820], [1520, 880], [1518, 940], [1496, 990]],
      [[1496, 990], [1482, 1020], [1468, 1038], [1450, 1058]],
    ];
    const widths = [38, 34, 30, 29, 28];
    const out = [];
    segs.forEach((sg, si) => {
      for (let i = si ? 1 : 0; i <= 40; i++) {
        const t = i / 40, u = 1 - t;
        const x = u * u * u * sg[0][0] + 3 * u * u * t * sg[1][0] + 3 * u * t * t * sg[2][0] + t * t * t * sg[3][0];
        const y = u * u * u * sg[0][1] + 3 * u * u * t * sg[1][1] + 3 * u * t * t * sg[2][1] + t * t * t * sg[3][1];
        out.push({ x, y, w: widths[si] + (widths[si + 1] - widths[si]) * t });
      }
    });
    return out;
  }

  drawArm(c) {
    // stražnji zlatni čep
    let g = c.createLinearGradient(1471, 0, 1523, 0); goldStops(g);
    rr(c, 1471, 168, 52, 46, 6); c.fillStyle = g; c.fill();
    g = c.createLinearGradient(0, 168, 0, 180);
    g.addColorStop(0, 'rgba(255,255,255,0.45)'); g.addColorStop(1, 'rgba(255,255,255,0)');
    c.fillStyle = g; c.fill();
    // protuuteg
    g = c.createLinearGradient(1440, 0, 1556, 0); blackCylStops(g);
    rr(c, 1440, 203, 116, 72, 7); c.fillStyle = g; c.fill();
    // nazubljeni prsten protuutega
    rr(c, 1437, 272, 122, 30, 4); c.fillStyle = '#0a0a0b'; c.fill();
    for (let x = 1440; x < 1557; x += 2.6) {
      const t = (x - 1440) / 117, b = Math.sin(t * Math.PI);
      c.fillStyle = `rgba(${90 + 60 * b},${90 + 60 * b},${96 + 60 * b},${0.25 + 0.5 * b})`;
      c.fillRect(x, 274, 1.1, 26);
    }
    // zlatni prsten ispod protuutega
    g = c.createLinearGradient(1468, 0, 1526, 0); goldStops(g);
    rr(c, 1468, 302, 58, 26, 4); c.fillStyle = g; c.fill();
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(1468, 312, 58, 2);

    // cijev ručke (zlatna), lagano se sužava prema glavi
    const pts = this.armTubePoints();
    c.lineCap = 'round'; c.lineJoin = 'round';
    const strokes = [[1, '#4a360f', 0], [0.87, '#8d6c2b', 0], [0.64, '#b8954a', -0.07], [0.4, '#d9bd76', -0.12], [0.2, '#f7e8b6', -0.19], [0.075, 'rgba(255,255,255,0.75)', -0.21]];
    for (const [wk, col, dk] of strokes) {
      c.strokeStyle = col;
      for (let i = 1; i < pts.length; i++) {
        const a = pts[i - 1], b = pts[i], w = (a.w + b.w) / 2;
        c.lineWidth = w * wk;
        c.beginPath(); c.moveTo(a.x + dk * w, a.y); c.lineTo(b.x + dk * w, b.y); c.stroke();
      }
    }
    c.strokeStyle = 'rgba(60,40,10,0.45)';
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1], b = pts[i], w = (a.w + b.w) / 2;
      c.lineWidth = w * 0.16; c.beginPath(); c.moveTo(a.x + w * 0.3, a.y); c.lineTo(b.x + w * 0.3, b.y); c.stroke();
    }

    // spona/jaram preko cijevi
    c.save();
    c.translate(1395, 333); c.rotate(Math.atan2(440 - 333, 1572 - 1395));
    const len = Math.hypot(1572 - 1395, 440 - 333);
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 8; c.shadowOffsetY = 4;
    rr(c, -18, -27, len + 18, 54, 12); c.fillStyle = '#121214'; c.fill();
    c.shadowColor = 'transparent';
    g = c.createLinearGradient(0, -27, 0, 27);
    g.addColorStop(0, '#3a3a3e'); g.addColorStop(0.18, '#1d1d20'); g.addColorStop(1, '#0b0b0c');
    rr(c, -16, -25, len + 14, 50, 11); c.fillStyle = g; c.fill();
    c.restore();
    // srebrni vijak
    circle(c, 1491, 397, 11); c.fillStyle = '#0c0c0d'; c.fill();
    g = c.createRadialGradient(1488, 394, 1, 1491, 397, 9);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.5, '#bfbfc4'); g.addColorStop(1, '#55555a');
    circle(c, 1491, 397, 8.5); c.fillStyle = g; c.fill();
    circle(c, 1491, 397, 3); c.fillStyle = '#4a4a4f'; c.fill();

    // zlatna spojnica glave
    c.save();
    c.translate(1452, 1054); c.rotate(Math.atan2(1097 - 1054, 1420 - 1452));
    const cl = Math.hypot(1420 - 1452, 1097 - 1054) + 8;
    g = c.createLinearGradient(0, -17, 0, 17); goldStops(g);
    rr(c, -4, -17, cl, 34, 4); c.fillStyle = g; c.fill();
    c.fillStyle = 'rgba(60,40,10,0.55)';
    for (let i = 0; i < 6; i++) c.fillRect(cl * 0.35 + i * 4, -17, 1.6, 34);
    c.fillStyle = '#1a1a1c'; c.fillRect(cl - 6, -17, 7, 34);
    c.restore();

    this.drawHeadshell(c);
  }

  drawHeadshell(c) {
    const N = { x: 1424, y: 1100 };
    const ang = Math.atan2(0.872, -0.489);
    c.save();
    c.translate(N.x, N.y); c.rotate(ang - Math.PI / 2); // lokalno: +y prema naprijed, +x desno (gledano od ručke)
    // u lokalnom sustavu: t = y, w = -x (zbog rotacije), crtamo simetrično
    const shell = new Path2D();
    shell.moveTo(-20, 0); shell.lineTo(20, 0);
    shell.lineTo(28, 16); shell.lineTo(30, 122); shell.lineTo(39, 140); shell.lineTo(39, 192);
    shell.quadraticCurveTo(39, 204, 27, 204); shell.lineTo(-27, 204); shell.quadraticCurveTo(-39, 204, -39, 192);
    shell.lineTo(-39, 140); shell.lineTo(-30, 122); shell.lineTo(-28, 16); shell.closePath();
    // podizač za prst
    const lift = new Path2D();
    lift.moveTo(28, 90); lift.lineTo(92, 112); lift.lineTo(89, 117); lift.lineTo(29, 114); lift.closePath();
    c.fillStyle = '#121214'; c.fill(lift);
    c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1; c.stroke(lift);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.5)'; c.shadowBlur = 4;
    let g = c.createLinearGradient(-34, 0, 34, 0);
    g.addColorStop(0, '#08080a'); g.addColorStop(0.3, '#232326'); g.addColorStop(0.55, '#1a1a1d'); g.addColorStop(1, '#0a0a0b');
    c.fillStyle = g; c.fill(shell);
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.13)'; c.lineWidth = 1.2; c.stroke(shell);
    // rupe (prozirne – vidi se lak/ploča ispod)
    c.save(); c.globalCompositeOperation = 'destination-out';
    circle(c, 1, 36, 14); c.fill(); circle(c, 4, 74, 12.5); c.fill(); circle(c, 3, 109, 12.5); c.fill();
    rr(c, -27, 148, 12, 40, 6); c.fill(); rr(c, 15, 148, 12, 40, 6); c.fill();
    c.restore();
    c.strokeStyle = 'rgba(255,255,255,0.18)'; c.lineWidth = 1.2;
    circle(c, 1, 36, 14); c.stroke(); circle(c, 4, 74, 12.5); c.stroke(); circle(c, 3, 109, 12.5); c.stroke();
    rr(c, -27, 148, 12, 40, 6); c.stroke(); rr(c, 15, 148, 12, 40, 6); c.stroke();
    // natpis
    c.save(); c.translate(0, 194); c.rotate(Math.PI);
    c.fillStyle = '#e8e8e8'; c.font = `800 9.5px ${F_BRAND}`; c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(BRAND.name, 0, 0); c.restore();
    // crni prsten na vratu
    rr(c, -21, -4, 42, 10, 2); c.fillStyle = '#0d0d0f'; c.fill();
    c.restore();
  }

  // ---------- ploča ----------
  // info: { type: 'lp'|'single', geo, side, tracks:[{title,artist}], gaps:[polumjeri], cover, seed, hue, bpm }
  setRecord(info) {
    this.recordInfo = info;
    if (!info) { this.record = null; this.sheen = null; return; }
    const R = info.geo.r;
    this.record = this.layer(C.x - R, C.y - R, 2 * R, 2 * R, (c) => this.drawRecord(c, info));
    this.sheen = this.layer(C.x - R, C.y - R, 2 * R, 2 * R, (c) => this.drawSheen(c, info.geo));
  }

  drawRecord(c, info) {
    const R = info.geo, single = info.type === 'single';
    const r = rng(info.seed || 1);
    c.save();
    c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 10;
    circle(c, C.x, C.y, R.r); c.fillStyle = '#0b0b0c'; c.fill();
    c.restore();
    // rub ploče
    c.lineWidth = 2; c.strokeStyle = '#2a2a2c'; circle(c, C.x, C.y, R.r - 1); c.stroke();
    // brazde
    for (let rad = R.leadIn; rad > R.grooveEnd; rad -= 1.15) {
      const v = 10 + r() * 14;
      c.strokeStyle = `rgb(${v},${v},${v + 1})`; c.lineWidth = 0.8;
      circle(c, C.x, C.y, rad); c.stroke();
    }
    // razmaci između pjesama (glatki, sjajniji prstenovi)
    for (const rad of info.gaps || []) {
      ring(c, C.x, C.y, rad - 2.6, rad + 2.6); c.fillStyle = '#060606'; c.fill('evenodd');
      c.strokeStyle = 'rgba(255,255,255,0.07)'; c.lineWidth = 0.8; circle(c, C.x, C.y, rad + 2.6); c.stroke();
    }
    // uvodni i izlazni dio
    ring(c, C.x, C.y, R.leadIn, R.r - 2); c.fillStyle = '#121213'; c.fill('evenodd');
    ring(c, C.x, C.y, R.label, R.grooveEnd); c.fillStyle = '#0f0f10'; c.fill('evenodd');
    // naljepnica
    const hue = info.hue ?? 350;
    const lg = c.createRadialGradient(C.x - 40, C.y - 50, 10, C.x, C.y, R.label);
    lg.addColorStop(0, hsl(hue, 70, 52)); lg.addColorStop(1, hsl(hue, 75, 32));
    circle(c, C.x, C.y, R.label); c.fillStyle = lg; c.fill();
    if (single && info.cover) {
      c.save(); circle(c, C.x, C.y, R.label); c.clip();
      const im = info.cover, sc = Math.max(2 * R.label / im.width, 2 * R.label / im.height);
      c.drawImage(im, C.x - im.width * sc / 2, C.y - im.height * sc / 2, im.width * sc, im.height * sc);
      c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(C.x - R.label, C.y - R.label, 2 * R.label, 2 * R.label);
      c.restore();
    }
    c.strokeStyle = 'rgba(255,255,255,0.25)'; c.lineWidth = 1.5; circle(c, C.x, C.y, R.label - 6); c.stroke();
    c.fillStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    const tracks = info.tracks || [];
    if (single) {
      // singlica: veliki natpis gore, pjesma dolje (rupa u sredini je velika)
      c.font = `800 20px ${F_BRAND}`; c.fillText(BRAND.name, C.x, C.y - 136);
      c.font = `600 11px ${F_COND}`; c.fillText('45 RPM · 7" SINGLE · STRANA A', C.x, C.y - 113);
      const t = tracks[0] || {};
      c.font = `600 17px ${F_COND}`;
      const lines = this.wrap(c, t.title || '', 220).slice(0, 2);
      lines.forEach((ln, i) => c.fillText(ln, C.x, C.y + 96 + i * 19));
      c.font = `400 13px ${F_COND}`;
      if (t.artist) c.fillText(this.wrap(c, t.artist, 200)[0], C.x, C.y + 100 + lines.length * 19);
      if (info.bpm) { c.font = `500 11px ${F_COND}`; c.fillText(`${info.bpm} BPM`, C.x + 118, C.y + 2); }
    } else {
      c.font = `800 26px ${F_BRAND}`; c.fillText(BRAND.name, C.x, C.y - 122);
      c.font = `600 13px ${F_COND}`; c.fillText('33⅓ RPM · STEREO · LP', C.x, C.y - 94);
      c.font = `800 30px ${F_BRAND}`; c.fillText(`STRANA ${info.side || 'A'}`, C.x, C.y - 52);
      c.font = `500 13.5px ${F_COND}`; c.textAlign = 'left';
      tracks.slice(0, 6).forEach((t, i) => {
        const y = C.y + 32 + i * 18;
        const half = Math.sqrt(Math.max(0, (R.label - 14) ** 2 - (y - C.y + 6) ** 2));
        const txt = `${info.side || 'A'}${i + 1}  ${t.title || ''}`;
        c.fillText(this.wrap(c, txt, Math.max(60, 2 * half - 20))[0], C.x - half + 10, y);
      });
      c.textAlign = 'center';
    }
    // rupa: mala za LP, velika za singlicu (vidi se slipmat / adapter)
    if (single) {
      c.save(); c.globalCompositeOperation = 'destination-out'; circle(c, C.x, C.y, R.hole); c.fill(); c.restore();
      c.strokeStyle = 'rgba(0,0,0,0.6)'; c.lineWidth = 2; circle(c, C.x, C.y, R.hole + 1); c.stroke();
    } else {
      circle(c, C.x, C.y, R.hole + 3); c.fillStyle = 'rgba(0,0,0,0.35)'; c.fill();
    }
  }

  wrap(c, text, maxW) {
    const words = String(text).split(/\s+/); const out = []; let cur = '';
    for (const w of words) {
      const t = cur ? cur + ' ' + w : w;
      if (c.measureText(t).width > maxW && cur) { out.push(cur); cur = w; } else cur = t;
    }
    if (cur) out.push(cur);
    return out.map((l) => { while (c.measureText(l).width > maxW && l.length > 3) l = l.slice(0, -2) + '…'; return l; });
  }

  drawSheen(c, R) {
    c.save();
    ring(c, C.x, C.y, Math.max(R.hole + 2, R.grooveEnd - 34), R.r - 2); c.clip('evenodd');
    const g = c.createConicGradient(-0.35, C.x, C.y);
    const stops = [0, 0, 0.06, 0.16, 0.10, 0.0, 0, 0, 0.05, 0.13, 0.08, 0];
    stops.forEach((a, i) => g.addColorStop(i / (stops.length - 1), `rgba(235,235,245,${a})`));
    c.fillStyle = g; c.fillRect(C.x - R.r, C.y - R.r, 2 * R.r, 2 * R.r);
    c.restore();
  }

  // prazan držač adaptera 45 (kad je adapter na osovini)
  drawEmptyAdapterWell(c) {
    const a = G.adapter45;
    const g = c.createRadialGradient(a.x + 10, a.y + 14, 10, a.x, a.y, a.r);
    g.addColorStop(0, '#1a1a1c'); g.addColorStop(0.85, '#0a0a0b'); g.addColorStop(1, '#2a2a2d');
    circle(c, a.x, a.y, a.r - 4); c.fillStyle = g; c.fill();
    c.strokeStyle = 'rgba(255,255,255,0.12)'; c.lineWidth = 1.5; circle(c, a.x, a.y, a.r - 4); c.stroke();
    const p = c.createRadialGradient(a.x - 2, a.y - 3, 0.5, a.x, a.y, 9);
    p.addColorStop(0, '#d0d0d4'); p.addColorStop(1, '#3a3a3e');
    circle(c, a.x, a.y, 8); c.fillStyle = p; c.fill();
  }

  // ---------- kadar ----------
  frame(s) {
    const c = this.ctx, k = this.k, v = G.view;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, this.cv.width, this.cv.height);
    c.setTransform(k, 0, 0, k, -v.x * k, -v.y * k);
    c.imageSmoothingEnabled = true; c.imageSmoothingQuality = 'high';
    this.put(this.L.base);

    // stroboskopske točkice
    this.L.rows.forEach((l, i) => this.putRot(l, C.x, C.y, s.rowAngles[i]));
    this.put(this.L.dotLight);
    if (s.power) {
      // stroboskopsko svjetlo (crveno), dolje lijevo
      const a = G.strobeLamp.angle, lx = C.x + Math.cos(a) * 596, ly = C.y + Math.sin(a) * 596;
      c.save();
      ring(c, C.x, C.y, G.dotsIn, G.dotsOut); c.clip('evenodd');
      c.globalCompositeOperation = 'multiply';
      let g = c.createRadialGradient(lx, ly, 0, lx, ly, 150);
      g.addColorStop(0, 'rgb(255,70,60)'); g.addColorStop(0.5, 'rgb(255,140,140)'); g.addColorStop(1, 'rgb(255,255,255)');
      c.fillStyle = g; c.fillRect(lx - 150, ly - 150, 300, 300);
      c.globalCompositeOperation = 'screen';
      g = c.createRadialGradient(lx, ly, 0, lx, ly, 90);
      g.addColorStop(0, 'rgba(255,40,40,0.45)'); g.addColorStop(1, 'rgba(255,0,0,0)');
      c.fillStyle = g; c.fillRect(lx - 90, ly - 90, 180, 180);
      c.restore();
      c.save(); c.globalCompositeOperation = 'screen';
      g = c.createRadialGradient(lx - 8, ly + 6, 0, lx - 8, ly + 6, 60);
      g.addColorStop(0, 'rgba(255,60,60,0.35)'); g.addColorStop(1, 'rgba(255,0,0,0)');
      c.fillStyle = g; c.fillRect(lx - 70, ly - 60, 130, 130);
      c.restore();
    }

    // slipmat / ploča
    const showRec = this.record && this.showRecord && s.recordIn > 0;
    const single = showRec && this.recordInfo.type === 'single';
    if (!showRec || s.recordIn < 1 || single) this.putRot(this.L.mat, C.x, C.y, s.recAngle);
    if (showRec) {
      const t = s.recordIn, sc = 1 + (1 - t) * 0.06;
      c.save(); c.globalAlpha = Math.min(1, t * 1.4);
      c.translate(C.x, C.y); c.scale(sc, sc); c.translate(-C.x, -C.y);
      this.putRot(this.record, C.x, C.y, s.recAngle);
      this.put(this.sheen);
      c.restore();
    }
    if (single) {
      // adapter 45 prelazi s držača na osovinu
      this.drawEmptyAdapterWell(c);
      const A = G.adapter45, l = this.L.adapter;
      c.save();
      c.translate(C.x, C.y); c.rotate(s.recAngle); c.translate(-A.x, -A.y);
      c.drawImage(l.c, l.x, l.y, l.w, l.h);
      c.restore();
    }
    // ciljno svjetlo (bijelo) na rubu
    if (s.power && s.targetLight) {
      const a = G.targetGlow.angle, lx = C.x + Math.cos(a) * 585, ly = C.y + Math.sin(a) * 585;
      c.save(); c.globalCompositeOperation = 'screen';
      let g = c.createRadialGradient(lx, ly, 0, lx, ly, 70);
      g.addColorStop(0, 'rgba(235,240,255,0.95)'); g.addColorStop(0.2, 'rgba(200,210,255,0.45)'); g.addColorStop(1, 'rgba(180,190,255,0)');
      c.fillStyle = g; c.fillRect(lx - 70, ly - 70, 140, 140);
      g = c.createRadialGradient(lx, ly, 0, lx, ly, 200);
      g.addColorStop(0, 'rgba(210,220,255,0.12)'); g.addColorStop(1, 'rgba(210,220,255,0)');
      c.fillStyle = g; c.fillRect(lx - 200, ly - 200, 400, 400);
      c.restore();
    }
    // osovina
    this.drawSpindle(c);

    this.drawDynamicControls(c, s);

    // ručka
    const da = s.armPhi - ARM_REST;
    const lift = s.armLift; // 0..1
    const P = G.arm.pivot;
    c.save();
    c.globalAlpha = 0.55 - lift * 0.15;
    c.translate(-6 - lift * 12, 9 + lift * 16);
    this.putRot(this.L.armShadow, P.x, P.y, da);
    c.restore();
    this.drawCueLever(c, s.cueUp);
    this.putRot(this.L.arm, P.x, P.y, da);
    if (Math.abs(da) < 0.01 && lift < 0.5) {
      // remen naslona preko cijevi
      rr(c, 1450, 579, 60, 11, 3); c.fillStyle = '#0d0d0f'; c.fill();
      c.fillStyle = 'rgba(255,255,255,0.15)'; c.fillRect(1452, 580, 56, 1.5);
    }
  }

  drawSpindle(c) {
    c.save(); c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = 5; c.shadowOffsetX = -2; c.shadowOffsetY = 3;
    circle(c, C.x, C.y, 11); c.fillStyle = '#777'; c.fill(); c.restore();
    const g = c.createRadialGradient(C.x - 3, C.y - 4, 0.5, C.x, C.y, 11);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.25, '#e9e9ec'); g.addColorStop(0.6, '#8a8a90'); g.addColorStop(0.9, '#3c3c40'); g.addColorStop(1, '#202022');
    circle(c, C.x, C.y, 11); c.fillStyle = g; c.fill();
  }

  led(c, x, y, w, h, on, color = [255, 70, 85]) {
    if (!on) return;
    const [r, g, b] = color;
    c.save();
    c.shadowColor = `rgba(${r},${g},${b},0.9)`; c.shadowBlur = 8;
    rr(c, x, y, w, h, Math.min(w, h) / 2.5);
    const gr = c.createLinearGradient(0, y, 0, y + h);
    gr.addColorStop(0, `rgb(255,${Math.min(255, g + 120)},${Math.min(255, b + 120)})`); gr.addColorStop(1, `rgb(${r},${g},${b})`);
    c.fillStyle = gr; c.fill();
    c.restore();
  }

  drawDynamicControls(c, s) {
    const sp = G.speed;
    this.led(c, sp.x + 54, sp.y + 14, 26, 6, s.power && (s.rpm === 33 || s.rpm === 78));
    this.led(c, sp.x + 145, sp.y + 14, 26, 6, s.power && (s.rpm === 45 || s.rpm === 78));
    this.led(c, G.x2.x + 46, G.x2.y + 10, 21, 6, s.power && s.x2);
    this.led(c, G.pitch.ledX - 8, G.pitch.zeroY - 4, 16, 8, s.power && s.pitchZero);
    // START·STOP pritisnut
    if (s.startPressed) {
      const b = G.startStop;
      rr(c, b.x + 4, b.y + 4, b.w - 8, b.h - 8, 5); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill();
    }
    if (s.resetPressed) { circle(c, G.reset.x, G.reset.y, G.reset.r - 2); c.fillStyle = 'rgba(0,0,0,0.45)'; c.fill(); }
    if (s.reverse && s.power) {
      const b = G.startStop;
      c.fillStyle = 'rgba(255,90,100,0.95)'; c.font = `600 11px ${F_COND}`; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText('◀ REV', b.x + b.w / 2, b.y + b.h - 22);
    }
    // napajanje
    const p = G.power;
    this.putRot(this.L.powerKnob, p.x, p.y, s.power ? 0 : -1.05);
    if (s.power) {
      c.save(); c.shadowColor = 'rgba(255,80,100,1)'; c.shadowBlur = 10;
      c.beginPath(); c.arc(p.x, p.y, p.r + 5.5, -0.62, 0.55); c.lineWidth = 3.5; c.lineCap = 'round';
      c.strokeStyle = '#ffb3bd'; c.stroke(); c.restore();
    }
    // ciljno svjetlo (gumb)
    const t = G.targetLight;
    c.save(); c.shadowColor = 'rgba(0,0,0,0.7)'; c.shadowBlur = 6; c.shadowOffsetY = 3;
    circle(c, t.x, t.y, t.r); c.fillStyle = '#080809'; c.fill(); c.restore();
    let g = c.createRadialGradient(t.x - 5, t.y - 7, 1, t.x, t.y, t.r);
    g.addColorStop(0, s.targetLight ? '#8a8a92' : '#555559'); g.addColorStop(0.5, '#1b1b1d'); g.addColorStop(1, '#050505');
    circle(c, t.x, t.y, t.r - 2); c.fillStyle = g; c.fill();
    if (s.targetLight && s.power) {
      circle(c, t.x - 2, t.y - 6, 5); c.fillStyle = 'rgba(235,240,255,0.9)'; c.fill();
      c.save(); c.globalCompositeOperation = 'screen';
      g = c.createRadialGradient(t.x - 2, t.y - 8, 0, t.x - 2, t.y - 8, 26);
      g.addColorStop(0, 'rgba(220,230,255,0.6)'); g.addColorStop(1, 'rgba(220,230,255,0)');
      c.fillStyle = g; circle(c, t.x - 2, t.y - 8, 26); c.fill(); c.restore();
    }
    // pitch klizač
    const P = G.pitch;
    c.save(); c.translate(0, P.zeroY + s.fader * P.travel); this.put(this.L.fader); c.restore();
    // anti-skating vrijednost (ako se mijenja)
    if (s.antiSkate !== this._as) { this._asLayer = null; this._as = s.antiSkate; }
    if (s.antiSkate) {
      if (!this._asLayer) this._asLayer = this.layer(G.antiSkate.x - 50, G.antiSkate.y - 50, 100, 100, (cc) => this.drawAntiSkate(cc, s.antiSkate));
      this.put(this._asLayer);
    }
  }

  drawCueLever(c, up) {
    const L = G.cueLever;
    c.save();
    c.translate(L.x, L.y); c.rotate(up ? -0.14 : 0); c.translate(-L.x, -L.y);
    c.save(); c.shadowColor = 'rgba(0,0,0,0.6)'; c.shadowBlur = 6; c.shadowOffsetX = -4; c.shadowOffsetY = 6;
    c.lineCap = 'round'; c.lineWidth = L.w; c.strokeStyle = '#0c0c0d';
    c.beginPath(); c.moveTo(L.x, L.y); c.lineTo(L.x2, L.y2); c.stroke();
    c.lineWidth = L.w + 9; c.beginPath(); c.moveTo(L.x2 - (L.x2 - L.x) * 0.22, L.y2 - (L.y2 - L.y) * 0.22); c.lineTo(L.x2, L.y2); c.stroke();
    c.restore();
    c.lineWidth = L.w - 6; c.strokeStyle = '#232326';
    c.beginPath(); c.moveTo(L.x - 1.5, L.y); c.lineTo(L.x2 - 1.5, L.y2); c.stroke();
    c.lineWidth = 2; c.strokeStyle = 'rgba(255,255,255,0.22)';
    c.beginPath(); c.moveTo(L.x - 4, L.y + 4); c.lineTo(L.x2 - 5, L.y2 - 4); c.stroke();
    circle(c, L.x, L.y, 9); c.fillStyle = '#18181a'; c.fill(); c.strokeStyle = '#3c3c40'; c.lineWidth = 1.2; c.stroke();
    c.restore();
  }
}

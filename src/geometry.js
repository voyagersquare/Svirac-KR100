// Sve mjere su u "svjetskim" pikselima referentne fotografije (1800 x 1440).
// Platformu, ručku i kontrole iscrtavamo u tim koordinatama i skaliramo na prozor.

export const BRAND = {
  name: 'Svirac',
  model: 'KR-100',
  system: 'DIRECT DRIVE TURNTABLE SYSTEM',
  edition: 'Svirac Edition',
  limited: 'PRODUCT LIMITED No.',
};

export const G = {
  // vidljivi dio (kućište + malo margine za sjenu)
  view: { x: 37, y: 59, w: 1723, h: 1352 },
  body: { x: 49, y: 71, w: 1699, h: 1325, r: 9 },

  C: { x: 722, y: 727 },          // središte tanjura (osovina)
  platterR: 630,                  // vanjski rub tanjura
  bevelIn: 621,                   // unutarnji rub srebrnog ruba
  dotsOut: 621, dotsIn: 571,      // traka sa stroboskopskim točkicama
  ringIn: 565,                    // unutarnji srebrni prsten
  matR: 565,                      // slipmat
  goldRingR: 537,
  // redovi stroboskopskih točkica (od vana prema unutra)
  strobeRows: [
    { r: 609, dot: 3.4, pct: -3.3 },
    { r: 599, dot: 5.3, pct: 0 },
    { r: 588.5, dot: 4.0, pct: 3.3 },
    { r: 578.5, dot: 3.8, pct: 6.4 },
  ],

  // gramofonska ploča (12")
  record: { r: 573, leadIn: 560, grooveEnd: 228, label: 190, hole: 7 },

  // ručka (tonearm)
  arm: {
    pivot: { x: 1494, y: 398 },
    stylusRest: { x: 1334, y: 1258 },
  },

  adapter45: { x: 188, y: 198, r: 73 },
  topHole: { x: 1262, y: 187, r: 26 },
  armBase: { x: 1468, y: 407, r: 222 },
  antiSkate: { x: 1625, y: 416, r: 45 },
  lockKnob: { x: 1546, y: 352, r: 18 },
  cueLever: { x: 1556, y: 486, x2: 1614, y2: 650, w: 15 },
  counterweight: { x: 1497, y: 250, w: 116, h: 100 },

  startStop: { x: 93, y: 1223, w: 158, h: 128 },
  speed: { x: 268, y: 1319, w: 185, h: 34 },
  power: { x: 136, y: 1121, r: 52 },
  targetLight: { x: 1026, y: 1326, r: 22 },
  x2: { x: 1589, y: 692, w: 77, h: 26 },
  reset: { x: 1503, y: 1131, r: 27 },
  pitch: {
    frame: { x: 1590, y: 773, w: 73, h: 455 },
    slot: { x: 1619, y: 796, w: 16, h: 410 },
    cx: 1630, zeroY: 999, travel: 188, knobW: 66, knobH: 80,
    scaleX: 1580, ledX: 1566,
  },
  nameplate: { x: 1172, y: 1300 },
  plaque: { x: 1483, y: 1296, w: 180, h: 50 },
  strobeLamp: { angle: Math.atan2(323, -487) },   // dolje lijevo
  targetGlow: { angle: Math.atan2(513, 268) },    // dolje, kod ciljnog svjetla
};

// vrste ploča: LP 12" (33 1/3) i singlica 7" (45, velika rupa za adapter)
export const RECORDS = {
  lp: { type: 'lp', r: 573, leadIn: 560, grooveEnd: 228, label: 190, hole: 7, rpm: 100 / 3 },
  single: { type: 'single', r: 332, leadIn: 322, grooveEnd: 182, label: 168, hole: 72, rpm: 45 },
};

export const TAU = Math.PI * 2;
export const RPM_BASE = 100 / 3; // 33 1/3

// Geometrija ručke: efektivna duljina i kut mirovanja
const P = G.arm.pivot, S = G.arm.stylusRest;
export const ARM_L = Math.hypot(S.x - P.x, S.y - P.y);
export const ARM_REST = Math.atan2(S.y - P.y, S.x - P.x);
const DX = G.C.x - P.x, DY = G.C.y - P.y;
const ARM_D = Math.hypot(DX, DY);
const ARM_PSI = Math.atan2(DY, DX);

// kut ručke (apsolutni) -> udaljenost igle od osovine
export function stylusAt(phi) {
  return { x: P.x + ARM_L * Math.cos(phi), y: P.y + ARM_L * Math.sin(phi) };
}
export function radiusAt(phi) {
  const s = stylusAt(phi);
  return Math.hypot(s.x - G.C.x, s.y - G.C.y);
}
// udaljenost od osovine -> kut ručke (grana koja odgovara ručki desno od tanjura)
export function phiForRadius(r) {
  const k = (ARM_L * ARM_L + ARM_D * ARM_D - r * r) / (2 * ARM_L * ARM_D);
  const c = Math.max(-1, Math.min(1, k));
  return ARM_PSI - Math.acos(c);
}
export const PHI_MIN = ARM_REST;                       // mirovanje
export const PHI_MAX = phiForRadius(170);              // najdalje prema sredini

export function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }

// Gornja traka: timer pjesme, uvećani valni oblik oko igle i pregled cijele pjesme.

const ZOOM_SECONDS = 6; // širina uvećanog prikaza

function colorFor(lo, hi, amp) {
  // bas = crveno/narančasto, visoki = plavo-bijelo
  const t = hi / (lo + hi + 1e-9);
  const r = 255 * (1 - t) + 110 * t, g = 70 * (1 - t) + 205 * t, b = 80 * (1 - t) + 255 * t;
  const k = 0.55 + 0.45 * Math.min(1, amp * 1.3);
  return `rgb(${r * k | 0},${g * k | 0},${b * k | 0})`;
}

export class WaveView {
  constructor({ zoom, overview, onSeek, onScrub }) {
    this.zc = zoom; this.oc = overview;
    this.zx = zoom.getContext('2d'); this.ox = overview.getContext('2d');
    this.peaks = null; this.len = 0; this.sr = 48000; this.segs = [];
    this.overImg = null;
    this.onSeek = onSeek; this.onScrub = onScrub;
    this.bind();
  }

  resize() {
    const dpr = window.devicePixelRatio || 1;
    for (const c of [this.zc, this.oc]) {
      const w = Math.max(1, Math.round(c.clientWidth * dpr)), h = Math.max(1, Math.round(c.clientHeight * dpr));
      if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    }
    this.renderOverview();
  }

  setTrack(peaks, lenSamples, sr) {
    this.peaks = peaks; this.len = lenSamples; this.sr = sr; this.segs = [];
    this.renderOverview();
  }
  // pjesme na ploči: [{t0, t1, bpm, offset}] u sekundama (offset od početka pjesme)
  setSegments(segs) { this.segs = segs || []; this.renderOverview(); }
  clear() { this.peaks = null; this.len = 0; this.segs = []; this.renderOverview(); }

  renderOverview() {
    const c = this.oc, w = c.width, h = c.height;
    const img = document.createElement('canvas'); img.width = w; img.height = h;
    const g = img.getContext('2d');
    const p = this.peaks;
    if (p) {
      const mid = h / 2, norm = 1 / p.top;
      for (let x = 0; x < w; x++) {
        const b0 = Math.floor(x / w * p.count), b1 = Math.max(b0 + 1, Math.floor((x + 1) / w * p.count));
        let pk = 0, lo = 0, hi = 0;
        for (let b = b0; b < b1 && b < p.count; b++) { if (p.peak[b] > pk) pk = p.peak[b]; lo += p.lo[b]; hi += p.hi[b]; }
        const a = pk * norm;
        g.fillStyle = colorFor(lo, hi, a);
        const hh = Math.max(1, a * (h - 2) / 2);
        g.fillRect(x, mid - hh, 1, hh * 2);
      }
      // granice pjesama
      if (this.segs.length > 1 && this.len) {
        g.fillStyle = 'rgba(255,255,255,0.85)';
        const tot = this.len / this.sr;
        this.segs.slice(1).forEach((sg) => g.fillRect(Math.round((sg.t0 - 1.25) / tot * w), 0, Math.max(1, w / 600), h));
      }
    }
    this.overImg = img;
  }

  draw(posSamples, speed) {
    this.drawZoom(posSamples, speed);
    this.drawOverview(posSamples);
  }

  drawOverview(pos) {
    const c = this.ox, w = this.oc.width, h = this.oc.height;
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,0.04)'; c.fillRect(0, 0, w, h);
    if (this.overImg) c.drawImage(this.overImg, 0, 0);
    if (!this.peaks || !this.len) return;
    const x = Math.max(0, Math.min(1, pos / this.len)) * w;
    c.fillStyle = 'rgba(10,10,12,0.55)'; c.fillRect(0, 0, x, h);
    c.fillStyle = '#fff'; c.fillRect(Math.round(x) - 1, 0, 2, h);
  }

  drawZoom(pos) {
    const c = this.zx, w = this.zc.width, h = this.zc.height, mid = h / 2;
    c.clearRect(0, 0, w, h);
    c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(0, 0, w, h);
    c.fillStyle = 'rgba(255,255,255,0.06)'; c.fillRect(0, mid, w, 1);
    const p = this.peaks;
    if (!p) {
      c.fillStyle = 'rgba(255,255,255,0.45)'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.font = `${Math.round(h * 0.3)}px SvCond, "Segoe UI", sans-serif`;
      c.fillText('Nema ploče – povuci glazbu na gramofon ili otvori datoteke', w / 2, mid);
      return;
    }
    const t0 = pos / this.sr - ZOOM_SECONDS / 2, spp = ZOOM_SECONDS / w; // sekundi po pikselu
    // mreža udaraca (za svaku pjesmu na ploči posebno)
    for (const sg of this.segs) {
      if (!sg.bpm || sg.t1 < t0 || sg.t0 > t0 + ZOOM_SECONDS) continue;
      const beat = 60 / sg.bpm, first = sg.t0 + sg.offset;
      let k = Math.max(0, Math.ceil((t0 - first) / beat));
      for (let t = first + k * beat; t < Math.min(sg.t1, t0 + ZOOM_SECONDS); t += beat, k++) {
        const x = (t - t0) / spp;
        c.fillStyle = k % 4 === 0 ? 'rgba(255,255,255,0.28)' : 'rgba(255,255,255,0.11)';
        c.fillRect(Math.round(x), 0, 1, h);
      }
    }
    const norm = 1 / p.top;
    for (let x = 0; x < w; x++) {
      const ta = t0 + x * spp, tb = ta + spp;
      if (tb < 0) continue;
      const b0 = Math.max(0, Math.floor(ta * p.rate)), b1 = Math.max(b0 + 1, Math.floor(tb * p.rate));
      if (b0 >= p.count) break;
      let pk = 0, lo = 0, hi = 0;
      for (let b = b0; b < b1 && b < p.count; b++) { if (p.peak[b] > pk) pk = p.peak[b]; lo += p.lo[b]; hi += p.hi[b]; }
      const a = pk * norm, hh = Math.max(0.5, a * (h - 4) / 2);
      c.fillStyle = colorFor(lo, hi, a);
      c.globalAlpha = ta < pos / this.sr ? 0.6 : 1;
      c.fillRect(x, mid - hh, 1, hh * 2);
    }
    c.globalAlpha = 1;
    // igla
    c.fillStyle = 'rgba(255,255,255,0.95)'; c.fillRect(Math.round(w / 2) - 1, 0, 2, h);
    c.fillStyle = '#ff3b50';
    c.beginPath(); c.moveTo(w / 2 - 6, 0); c.lineTo(w / 2 + 6, 0); c.lineTo(w / 2, 7); c.fill();
    c.beginPath(); c.moveTo(w / 2 - 6, h); c.lineTo(w / 2 + 6, h); c.lineTo(w / 2, h - 7); c.fill();
  }

  bind() {
    // pregled: klik/povuci = premotavanje
    const seekAt = (e) => {
      if (!this.len) return;
      const r = this.oc.getBoundingClientRect();
      this.onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * this.len);
    };
    this.oc.addEventListener('pointerdown', (e) => { this.oc.setPointerCapture(e.pointerId); this.seeking = true; seekAt(e); });
    this.oc.addEventListener('pointermove', (e) => { if (this.seeking) seekAt(e); });
    const stop = () => { this.seeking = false; };
    this.oc.addEventListener('pointerup', stop); this.oc.addEventListener('pointercancel', stop);

    // uvećani prikaz: povlačenje = ruka na ploči (scratch)
    this.zc.addEventListener('pointerdown', (e) => {
      if (!this.peaks) return;
      this.zc.setPointerCapture(e.pointerId);
      this.scrubX = e.clientX; this.onScrub('start');
    });
    this.zc.addEventListener('pointermove', (e) => {
      if (this.scrubX == null) return;
      const r = this.zc.getBoundingClientRect();
      const sec = -(e.clientX - this.scrubX) / r.width * ZOOM_SECONDS;
      this.scrubX = e.clientX; this.onScrub('move', sec);
    });
    const end = () => { if (this.scrubX != null) { this.scrubX = null; this.onScrub('end'); } };
    this.zc.addEventListener('pointerup', end); this.zc.addEventListener('pointercancel', end);
  }
}

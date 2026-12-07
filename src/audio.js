// Audio motor: AudioContext + AudioWorklet "deck", dekodiranje, BPM, ID3 oznake.

export class DeckAudio {
  constructor() {
    this.ctx = null; this.node = null; this.out = null;
    this.stat = { pos: 0, len: 0, recRev: 0, platRev: 0, recVel: 0, motorVel: 0, needle: false, t: 0 };
    this.statAt = performance.now();
    this.onEnd = null;
    this.revSeconds = 1.8;
    this.ready = this.init();
  }

  async init() {
    this.ctx = new AudioContext({ latencyHint: 'interactive' });
    await this.ctx.audioWorklet.addModule(new URL('./deck-worklet.js', import.meta.url));
    this.node = new AudioWorkletNode(this.ctx, 'deck', { numberOfInputs: 0, numberOfOutputs: 1, outputChannelCount: [2] });
    // blagi "phono" karakter: lagani niskopropusni filtar koji se može uključiti
    this.tone = this.ctx.createBiquadFilter();
    this.tone.type = 'lowpass'; this.tone.frequency.value = 20000; this.tone.Q.value = 0.5;
    this.out = this.ctx.createGain();
    this.node.connect(this.tone).connect(this.out).connect(this.ctx.destination);
    this.node.port.onmessage = (e) => {
      const m = e.data;
      if (m.type === 'stat') { this.stat = m; this.statAt = performance.now(); }
      else if (m.type === 'end' && this.onEnd) this.onEnd();
    };
  }

  get sampleRate() { return this.ctx ? this.ctx.sampleRate : 48000; }
  send(m) { if (this.node) this.node.port.postMessage(m); }
  resume() { if (this.ctx && this.ctx.state !== 'running') this.ctx.resume(); }

  // ekstrapolirano stanje za glatko crtanje
  now() {
    const s = this.stat, dt = (performance.now() - this.statAt) / 1000;
    const k = Math.min(dt, 0.05) / this.revSeconds;
    return {
      ...s,
      recRev: s.recRev + s.recVel * k,
      platRev: s.platRev + s.motorVel * k,
      pos: s.needle ? s.pos + s.recVel * this.sampleRate * Math.min(dt, 0.05) : s.pos,
    };
  }

  async decode(arrayBuffer) {
    await this.ready;
    return await this.ctx.decodeAudioData(arrayBuffer);
  }

  load(buffer, pos) {
    const L = new Float32Array(buffer.getChannelData(0));
    const R = buffer.numberOfChannels > 1 ? new Float32Array(buffer.getChannelData(1)) : null;
    const tr = R ? [L.buffer, R.buffer] : [L.buffer];
    this.node.port.postMessage({ type: 'load', L, R, pos }, tr);
    this.stat = { ...this.stat, len: L.length, pos: pos ?? 0 };
  }

  // ploča izravno iz polja uzoraka (vlasništvo se prenosi workletu, bez kopiranja)
  loadArrays(L, R, pos) {
    const len = L.length;
    this.node.port.postMessage({ type: 'load', L, R, pos }, R && R !== L ? [L.buffer, R.buffer] : [L.buffer]);
    this.stat = { ...this.stat, len, pos: pos ?? 0 };
  }

  setRevSeconds(sec) { this.revSeconds = sec; this.send({ type: 'rev', seconds: sec }); }

  async setSink(id) {
    if (this.ctx && this.ctx.setSinkId) {
      try { await this.ctx.setSinkId(id || ''); return true; } catch (e) { console.warn(e); }
    }
    return false;
  }
}

// ---------------- BPM ----------------
// Jednostavna detekcija: ovojnica niskih frekvencija -> autokorelacija (70–180 BPM).
export function detectBPM(buffer) {
  try {
    const sr = buffer.sampleRate;
    const ch0 = buffer.getChannelData(0);
    const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : ch0;
    const total = ch0.length;
    const segLen = Math.min(total, Math.floor(sr * 90));
    const start = Math.max(0, Math.floor((total - segLen) / 2));
    const hop = Math.round(sr / 200); // 200 Hz ovojnica
    const frames = Math.floor(segLen / hop);
    if (frames < 400) return null;
    const env = new Float32Array(frames);
    let lp = 0, lp2 = 0;
    const a = 1 - Math.exp(-2 * Math.PI * 180 / sr);
    for (let f = 0; f < frames; f++) {
      let e = 0, eHi = 0;
      const o = start + f * hop;
      for (let i = 0; i < hop; i++) {
        const x = (ch0[o + i] + ch1[o + i]) * 0.5;
        lp += a * (x - lp); lp2 += a * (lp - lp2);
        e += lp2 * lp2;
        const h = x - lp; eHi += h * h;
      }
      env[f] = Math.log(1e-9 + e) * 0.7 + Math.log(1e-9 + eHi) * 0.3;
    }
    // onset = pozitivna razlika
    const on = new Float32Array(frames);
    for (let f = 1; f < frames; f++) on[f] = Math.max(0, env[f] - env[f - 1]);
    let mean = 0; for (let f = 0; f < frames; f++) mean += on[f]; mean /= frames;
    for (let f = 0; f < frames; f++) on[f] -= mean;
    const fps = sr / hop;
    const minLag = Math.floor(fps * 60 / 180), maxLag = Math.ceil(fps * 60 / 70);
    let best = -Infinity, bestLag = 0;
    const ac = new Float32Array(maxLag + 2);
    for (let lag = minLag - 1; lag <= maxLag + 1; lag++) {
      let s = 0;
      for (let f = lag; f < frames; f++) s += on[f] * on[f - lag];
      ac[lag] = s / (frames - lag);
    }
    for (let lag = minLag; lag <= maxLag; lag++) {
      const bpm = 60 * fps / lag;
      const w = Math.exp(-0.5 * Math.pow(Math.log2(bpm / 122) / 0.9, 2));
      // pomoć od dvostrukog perioda (takt)
      const l2 = lag * 2 <= maxLag + 1 ? ac[lag * 2] || 0 : 0;
      const sc = (ac[lag] + 0.5 * l2) * w;
      if (sc > best) { best = sc; bestLag = lag; }
    }
    if (!bestLag) return null;
    const y0 = ac[bestLag - 1], y1 = ac[bestLag], y2 = ac[bestLag + 1];
    const den = y0 - 2 * y1 + y2;
    const off = den !== 0 ? 0.5 * (y0 - y2) / den : 0;
    const lagF = bestLag + Math.max(-0.5, Math.min(0.5, off));
    const bpm = 60 * fps / lagF;
    // faza udaraca: pomak s najvećim zbrojem onseta
    let bestPh = 0, bestSum = -Infinity;
    for (let ph = 0; ph < lagF; ph += 0.5) {
      let sum = 0;
      for (let f = ph; f < frames; f += lagF) sum += on[Math.round(f)] || 0;
      if (sum > bestSum) { bestSum = sum; bestPh = ph; }
    }
    const beat = 60 / bpm;
    const offset = (((start + bestPh * hop) / sr) % beat + beat) % beat;
    return { bpm: Math.round(bpm * 10) / 10, offset };
  } catch (e) { return null; }
}

// ---------------- valni oblik ----------------
// Za svaki odsječak (1/rate s): vršna amplituda te energija niskih i visokih frekvencija (za boju).
export function computePeaks(buffer, rate = 150) {
  const sr = buffer.sampleRate, n = buffer.length;
  const L = buffer.getChannelData(0), R = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : L;
  const hop = sr / rate, count = Math.ceil(n / hop);
  const peak = new Float32Array(count), lo = new Float32Array(count), hi = new Float32Array(count);
  const a = 1 - Math.exp(-2 * Math.PI * 220 / sr);
  let lp = 0, top = 1e-6;
  for (let b = 0; b < count; b++) {
    const s0 = Math.floor(b * hop), s1 = Math.min(n, Math.floor((b + 1) * hop));
    let pk = 0, el = 0, eh = 0;
    for (let i = s0; i < s1; i++) {
      const x = (L[i] + R[i]) * 0.5;
      lp += a * (x - lp);
      const h = x - lp, ax = x < 0 ? -x : x;
      if (ax > pk) pk = ax;
      el += lp * lp; eh += h * h;
    }
    const m = Math.max(1, s1 - s0);
    peak[b] = pk; lo[b] = Math.sqrt(el / m); hi[b] = Math.sqrt(eh / m);
    if (pk > top) top = pk;
  }
  return { rate, count, peak, lo, hi, top };
}

// ---------------- ID3v2 (naslov, izvođač, omot) ----------------
export function readTags(ab, fileName) {
  const tags = { title: null, artist: null, picture: null };
  try {
    const u = new Uint8Array(ab);
    if (u.length > 10 && u[0] === 0x49 && u[1] === 0x44 && u[2] === 0x33) {
      const ver = u[3];
      const size = ((u[6] & 0x7f) << 21) | ((u[7] & 0x7f) << 14) | ((u[8] & 0x7f) << 7) | (u[9] & 0x7f);
      let p = 10;
      if (u[5] & 0x40) { // extended header
        const es = ver === 4 ? (((u[10] & 0x7f) << 21) | ((u[11] & 0x7f) << 14) | ((u[12] & 0x7f) << 7) | (u[13] & 0x7f)) : ((u[10] << 24) | (u[11] << 16) | (u[12] << 8) | u[13]) + 4;
        p += es;
      }
      const end = Math.min(u.length, 10 + size);
      while (p + 10 < end) {
        const id = String.fromCharCode(u[p], u[p + 1], u[p + 2], u[p + 3]);
        if (!/^[A-Z0-9]{4}$/.test(id)) break;
        const fs = ver === 4
          ? ((u[p + 4] & 0x7f) << 21) | ((u[p + 5] & 0x7f) << 14) | ((u[p + 6] & 0x7f) << 7) | (u[p + 7] & 0x7f)
          : (u[p + 4] << 24) | (u[p + 5] << 16) | (u[p + 6] << 8) | u[p + 7];
        const d = u.subarray(p + 10, p + 10 + fs);
        if (id === 'TIT2') tags.title = decodeText(d);
        else if (id === 'TPE1') tags.artist = decodeText(d);
        else if (id === 'APIC' && !tags.picture) {
          const enc = d[0]; let i = 1;
          let mime = ''; while (i < d.length && d[i] !== 0) mime += String.fromCharCode(d[i++]);
          i++; i++; // null + picture type
          if (enc === 1 || enc === 2) { while (i + 1 < d.length && !(d[i] === 0 && d[i + 1] === 0)) i += 2; i += 2; }
          else { while (i < d.length && d[i] !== 0) i++; i++; }
          tags.picture = new Blob([d.slice(i)], { type: mime || 'image/jpeg' });
        }
        p += 10 + fs;
      }
    }
  } catch (e) { /* zanemari loše oznake */ }
  const base = (fileName || '').replace(/^.*[\\/]/, '').replace(/\.[^.]+$/, '');
  if (!tags.title) {
    const m = base.match(/^\s*(?:\d+[\s.\-_]+)?(.+?)\s+-\s+(.+)$/);
    if (m) { tags.artist = tags.artist || m[1]; tags.title = m[2]; }
    else tags.title = base;
  }
  return tags;
}

function decodeText(d) {
  const enc = d[0];
  const body = d.subarray(1);
  let s;
  if (enc === 0) s = new TextDecoder('latin1').decode(body);
  else if (enc === 1) s = new TextDecoder('utf-16').decode(body);
  else if (enc === 2) s = new TextDecoder('utf-16be').decode(body);
  else s = new TextDecoder('utf-8').decode(body);
  return s.replace(/\u0000+$/g, '').split('\u0000')[0].trim() || null;
}

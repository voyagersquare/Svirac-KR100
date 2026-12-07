// Svirac KR-100 – glavna logika: stanje gramofona, interakcija, popis pjesama.

import { G, TAU, RECORDS, ARM_REST, PHI_MAX, phiForRadius, radiusAt, stylusAt, clamp } from './geometry.js';
import { Renderer } from './render.js';
import { DeckAudio, detectBPM, readTags, computePeaks } from './audio.js';
import { WaveView } from './waveform.js';

const api = window.svirac || null;          // Electron most (preload)
const params = new URLSearchParams(location.search);
const DECK = params.get('deck') || '1';
const KEY = (k) => `svirac.${DECK}.${k}`;
if (!api) document.body.classList.add('browser');

// ---------------- postavke ----------------
const DEFAULTS = {
  volume: 0.9, startTime: 0.25, brakeTime: 0.35, releaseTime: 0.09, crackle: 0, tone: 20000,
  autoplay: true, autonext: true, repeat: false, showRecord: true, hud: false, onTop: false,
  mains: 100, sink: '', antiSkate: 0,
};
const cfg = { ...DEFAULTS, ...safeJSON(localStorage.getItem(KEY('cfg'))) };
function saveCfg() { localStorage.setItem(KEY('cfg'), JSON.stringify(cfg)); }
function safeJSON(s) { try { return JSON.parse(s) || {}; } catch { return {}; } }

// ---------------- stanje ----------------
const S = {
  power: true, motorOn: false, rpm: 33, x2: true, fader: 0, resetOn: false, reverse: false,
  targetLight: true, cueUp: false,
  armPhi: ARM_REST, armLift: 0, armLiftTarget: 0, armAnim: null, needle: false,
  recordIn: 0, hasTrack: false,
  rowRev: [0, 0, 0, 0], rowAngles: [0, 0, 0, 0], recAngle: 0,
  startPressed: false, resetPressed: false, antiSkate: cfg.antiSkate,
  drag: null,
};
// trenutna ploča na tanjuru: LP strana (do 6 pjesama) ili singlica (1 pjesma)
const track = { type: null, side: 'A', len: 0, segs: [], cur: -1, slot: -1, title: '', artist: '', bpm: null };
let lastFrame = performance.now();

const canvas = document.getElementById('tt');
const R = new Renderer(canvas);
R.strobeHz = cfg.mains;
R.showRecord = cfg.showRecord;
const audio = new DeckAudio();
let scrub = null;
const wave = new WaveView({
  zoom: document.getElementById('waveZoom'), overview: document.getElementById('waveAll'),
  onSeek: (pos) => { if (S.hasTrack) seekTo(pos); },
  onScrub: (phase, sec) => {
    if (!S.hasTrack) return;
    if (phase === 'start') { scrub = { target: audio.now().recRev }; audio.send({ type: 'hold', on: true }); }
    else if (phase === 'move' && scrub) { scrub.target += sec / audio.revSeconds; audio.send({ type: 'scratch', rev: scrub.target }); }
    else if (phase === 'end' && scrub) { scrub = null; audio.send({ type: 'hold', on: false }); }
  },
});

// ---------------- pomoćne ----------------
const $ = (id) => document.getElementById(id);
function fmt(sec) {
  if (!isFinite(sec)) return '0:00';
  const s = Math.max(0, Math.round(sec)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
let toastT = 0, toastLock = 0;
const toastLog = [];
function toast(msg, ms = 1400, important = false) {
  toastLog.push(msg); if (toastLog.length > 40) toastLog.shift();
  if (!important && performance.now() < toastLock) return;
  if (important) toastLock = performance.now() + ms;
  const t = $('toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
function pitchRange() { return S.x2 ? 16 : 8; }
function pitchPct() { return S.resetOn ? 0 : S.fader * pitchRange(); }
// ploča svira izvornom brzinom kad je brzina tanjura jednaka brzini ploče (LP 33⅓, singlica 45)
function platterRpm() { return S.rpm === 78 ? 78 : S.rpm === 45 ? 45 : 100 / 3; }
function speedFactor() { return platterRpm() / REC.rpm * (1 + pitchPct() / 100); }
function pitchString() { const p = pitchPct(); return `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(2)} %`; }

function pushMotor() {
  audio.send({
    type: 'motor', on: S.motorOn, power: S.power,
    target: speedFactor() * (S.reverse ? -1 : 1),
    startTime: cfg.startTime, brakeTime: cfg.brakeTime, releaseTime: cfg.releaseTime,
  });
}

// ---------------- položaj igle <-> polumjer ----------------
let REC = RECORDS.lp;
function leadInSamples() { return 2 * audio.sampleRate; }
function radiusForPos(pos) {
  if (!S.hasTrack || !track.len) return REC.leadIn;
  if (pos < 0) return REC.leadIn + (-pos / leadInSamples()) * (REC.r - 1 - REC.leadIn);
  return REC.leadIn - clamp(pos / track.len, 0, 1) * (REC.leadIn - REC.grooveEnd);
}
function posForRadius(r) {
  if (r > REC.leadIn) return -clamp((r - REC.leadIn) / (REC.r - 1 - REC.leadIn), 0, 1) * leadInSamples();
  return clamp((REC.leadIn - r) / (REC.leadIn - REC.grooveEnd), 0, 1) * track.len;
}
function playableRadius() { return S.hasTrack && R.showRecord ? REC.r : G.matR; }

// ---------------- ručka ----------------
function setNeedle(down, opts = {}) {
  if (down === S.needle && !opts.force) return;
  S.needle = down;
  if (down) {
    const r = radiusAt(S.armPhi);
    const pos = S.hasTrack ? posForRadius(r) : 0;
    audio.send({ type: 'needle', down: true, pos, thump: opts.thump ?? 0.12 });
  } else audio.send({ type: 'needle', down: false });
}
function moveArmTo(phi, dur = 0.8, then) {
  S.armAnim = { from: S.armPhi, to: phi, t0: performance.now(), dur: dur * 1000, then };
}
function cueTo(up) {
  S.cueUp = up;
  toast(up ? 'Igla podignuta' : 'Igla se spušta');
}

function updateArm(dt, st) {
  // animacija pomicanja
  if (S.armAnim) {
    const a = S.armAnim, t = clamp((performance.now() - a.t0) / a.dur, 0, 1);
    const e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
    S.armPhi = a.from + (a.to - a.from) * e;
    if (t >= 1) { S.armAnim = null; a.then && a.then(); }
  }
  const dragging = S.drag && S.drag.kind === 'arm';
  const r = radiusAt(S.armPhi);
  const overRecord = r <= playableRadius() && r > 14;
  const atRest = Math.abs(S.armPhi - ARM_REST) < 0.004;
  S.armLiftTarget = (dragging || S.cueUp || S.armAnim) ? 1 : (overRecord ? 0 : (atRest ? 0 : 0.35));
  const speed = dragging ? 12 : (S.armLiftTarget > S.armLift ? 6 : (S.cueUp === false && S._manualDrop ? 9 : 1.8));
  S.armLift += clamp(S.armLiftTarget - S.armLift, -speed * dt, speed * dt);
  if (S.armLift <= 0.001) S._manualDrop = false;

  const contact = overRecord && S.armLift <= 0.001 && !dragging;
  if (contact && !S.needle) setNeedle(true);
  else if (!contact && S.needle) setNeedle(false);

  // igla prati brazdu
  if (S.needle && S.hasTrack) {
    const rr = radiusForPos(st.pos);
    S.armPhi = phiForRadius(rr);
  }
}

// ---------------- ploča: 12 mjesta (A1–A6 i B1–B6) ----------------
const SLOTS = 12, PER_SIDE = 6, GAP_SEC = 2.5;
let slots = new Array(SLOTS).fill(null);
const AUDIO_EXT = /\.(mp3|wav|flac|ogg|oga|m4a|aac|opus|webm|wma|aif|aiff)$/i;
const slotName = (i) => (i < PER_SIDE ? 'A' : 'B') + (i % PER_SIDE + 1);
const sideOf = (i) => (i < PER_SIDE ? 'A' : 'B');
function sideSlots(side) {
  const o = side === 'A' ? 0 : PER_SIDE;
  return [0, 1, 2, 3, 4, 5].map((k) => o + k).filter((i) => slots[i]);
}

async function getBytes(entry) {
  if (entry.file) return await entry.file.arrayBuffer();
  if (entry.path && api) { const u8 = await api.readFile(entry.path); return u8.buffer.slice(u8.byteOffset, u8.byteOffset + u8.byteLength); }
  throw new Error('Datoteka nije dostupna');
}

let loadSeq = 0;
// spec: { type: 'lp', side: 'A'|'B' } ili { type: 'single', slot }
async function loadRecord(spec, opts = {}) {
  const idxs = spec.type === 'single' ? [spec.slot] : sideSlots(spec.side);
  if (!idxs.length || !slots[idxs[0]]) { toast(spec.type === 'lp' ? `Strana ${spec.side} je prazna` : 'Nema pjesme na tom mjestu', 1800, true); return; }
  const seq = ++loadSeq;
  try {
    await audio.ready; audio.resume();
    const parts = [], failed = [];
    for (let n = 0; n < idxs.length; n++) {
      const e = slots[idxs[n]];
      toast(spec.type === 'single' ? `Stavljam singlicu: ${e.title || e.name}` : `Prešam stranu ${spec.side}: pjesma ${n + 1}/${idxs.length}`, 4000);
      let bytes, tags, buf;
      try {
        bytes = await getBytes(e);
        tags = readTags(bytes, e.name);
        buf = await audio.decode(bytes);
      } catch (err) {
        console.error('Ne mogu pročitati', e.name, err);
        failed.push(`${e.name} (${err && err.message ? err.message : err})`);
        continue;
      }
      if (seq !== loadSeq) return;
      e.title = tags.title || e.name; e.artist = tags.artist || ''; e.duration = buf.duration;
      const beat = detectBPM(buf);
      e.bpm = beat ? beat.bpm : null;
      let cover = null;
      if (spec.type === 'single' && tags.picture) { try { cover = await createImageBitmap(tags.picture); } catch { cover = null; } }
      parts.push({ buf, slot: idxs[n], e, beat, cover });
    }
    // pjesme se "prešaju" na jednu ploču s razmakom između njih
    const sr = audio.sampleRate, gap = spec.type === 'lp' ? Math.round(GAP_SEC * sr) : 0;
    const total = parts.reduce((t, p, k) => t + p.buf.length + (k ? gap : 0), 0);
    const L = new Float32Array(total), Rc = new Float32Array(total), segs = [];
    let o = 0;
    parts.forEach((p, k) => {
      if (k) o += gap;
      L.set(p.buf.getChannelData(0), o);
      Rc.set(p.buf.getChannelData(p.buf.numberOfChannels > 1 ? 1 : 0), o);
      segs.push({ start: o, end: o + p.buf.length, slot: p.slot, title: p.e.title, artist: p.e.artist, bpm: p.beat ? p.beat.bpm : null, offset: p.beat ? p.beat.offset : 0 });
      o += p.buf.length;
    });
    const peaks = computePeaks({ sampleRate: sr, length: total, numberOfChannels: 2, getChannelData: (ch) => (ch ? Rc : L) });

    if (!parts.length) throw new Error(failed.length ? `ne mogu pročitati ${failed.join(', ')}` : 'nema pjesama');
        // zamijeni ploču na tanjuru
    if (S.needle) setNeedle(false);
    S.cueUp = false;
    REC = RECORDS[spec.type];
    Object.assign(track, { type: spec.type, side: spec.type === 'lp' ? spec.side : 'A', len: total, segs, cur: -1, slot: -1 });
    audio.setRevSeconds(60 / REC.rpm);
    audio.loadArrays(L, Rc, -leadInSamples());
    S.hasTrack = true; S.recordIn = 0;
    S.rpm = spec.type === 'single' ? 45 : 33; pushMotor();
    wave.setTrack(peaks, total, sr);
    wave.setSegments(segs.map((sg) => ({ t0: sg.start / sr, t1: sg.end / sr, bpm: sg.bpm, offset: sg.offset })));
    const seedStr = segs.map((sg) => sg.title).join('|') + spec.type + (spec.side || '');
    const seed = [...seedStr].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
    R.setRecord({
      type: spec.type, geo: REC, side: track.side, seed, hue: seed % 360,
      tracks: segs.map((sg) => ({ title: sg.title, artist: sg.artist })),
      gaps: segs.slice(1).map((sg) => radiusForPos(sg.start - gap / 2)),
      cover: parts[0].cover, bpm: spec.type === 'single' ? segs[0].bpm : null,
    });
    updateCurrent(0);
    if (failed.length) toast(`Preskočeno (ne mogu pročitati): ${failed.join(', ')}`, 5000, true);
    else toast(spec.type === 'single' ? `Singlica · 45 okr/min` : `LP · strana ${spec.side} · ${segs.length} ${segs.length === 1 ? 'pjesma' : segs.length < 5 ? 'pjesme' : 'pjesama'}`, 1800, true);
    renderPlaylist();
    if (opts.autoplay ?? cfg.autoplay) {
      S.motorOn = true; pushMotor();
      S.cueUp = true;
      // igla na početak strane ili na prvu odabranu pjesmu
      const k = opts.startSlot != null ? segs.findIndex((sg) => sg.slot === opts.startSlot) : -1;
      const r0 = k > 0 ? radiusForPos(segs[k].start - 0.5 * sr) : REC.r - 4;
      moveArmTo(phiForRadius(r0), opts.fast ? 0.5 : 0.9, () => { S.cueUp = false; });
    } else if (Math.abs(S.armPhi - ARM_REST) > 0.01) moveArmTo(ARM_REST, 0.7);
  } catch (e) {
    console.error(e);
    toast(`Ne mogu učitati ploču: ${e.message || e}`, 2500, true);
  }
}

// koja pjesma je trenutno pod iglom (granica je na sredini razmaka)
function updateCurrent(pos) {
  if (!track.segs.length) return;
  let k = 0;
  for (let i = 1; i < track.segs.length; i++) if (pos >= (track.segs[i - 1].end + track.segs[i].start) / 2) k = i;
  if (k === track.cur) return;
  const sg = track.segs[k];
  Object.assign(track, { cur: k, slot: sg.slot, title: sg.title, artist: sg.artist, bpm: sg.bpm });
  updateNow();
  document.querySelectorAll('#playlist li[data-slot]').forEach((li) => li.classList.toggle('cur', +li.dataset.slot === sg.slot));
}

// ista datoteka: ista putanja (Windows ne razlikuje velika i mala slova) ili isto ime i veličina
function sameEntry(x, y) {
  if (!x || !y) return false;
  if (x.path && y.path) return x.path.toLowerCase() === y.path.toLowerCase();
  const sx = x.file ? x.file.size : x.size, sy = y.file ? y.file.size : y.size;
  return x.name === y.name && sx != null && sx === sy;
}
// dodavanje na ploču: pjesma koja je već na ploči se ne dodaje ponovno, nove popunjavaju
// prazna mjesta (najviše 12). Ako na ploči nema nijednog mjesta, stavlja se nova ploča.
// Vraća mjesta odabranih pjesama redom kojim su odabrane.
function addEntries(list) {
  // redoslijed kao u Exploreru (po imenu, brojevi prirodno: 2 prije 10), pa prvih 12 ide na ploču
  const sorted = [...list].sort((x, y) => (x.path || x.name).localeCompare(y.path || y.name, 'hr', { numeric: true, sensitivity: 'base' }));
  const uniq = [];
  for (const e of sorted) if (!uniq.some((u) => sameEntry(u, e))) uniq.push(e);
  const found = uniq.map((e) => slots.findIndex((sl) => sameEntry(sl, e)));
  const fresh = uniq.filter((_, k) => found[k] < 0);
  const free = [];
  slots.forEach((sl, i) => { if (!sl) free.push(i); });

  if (fresh.length && !free.length) {
    // ploča je puna: skini je i stavi novu s odabranim pjesmama
    slots = new Array(SLOTS).fill(null);
    const placed = uniq.slice(0, SLOTS).map((e, i) => { slots[i] = e; return i; });
    placed.newRecord = true;
    const rejected = uniq.length - placed.length;
    toast(rejected ? `Nova ploča: ${placed.length} pjesama, ${rejected} nije stalo (najviše 12)` : 'Ploča je bila puna – stavljena je nova ploča', 3000, true);
    renderPlaylist();
    return placed;
  }
  const placed = [];
  let f = 0, rejected = 0;
  uniq.forEach((e, k) => {
    if (found[k] >= 0) { placed.push(found[k]); return; }
    if (f < free.length) { slots[free[f]] = e; placed.push(free[f]); f++; } else rejected++;
  });
  if (rejected) toast(`Ploča prima 12 pjesama (6 + 6): dodano ${f}, ${rejected} nije stalo`, 3500, true);
  renderPlaylist();
  return placed;
}
// otvaranje: jedna pjesma = singlica, više pjesama = LP strana na kojoj je prva
function playPlaced(placed) {
  if (!placed.length) return;
  if (placed.length === 1) loadRecord({ type: 'single', slot: placed[0] });
  else loadRecord({ type: 'lp', side: sideOf(placed[0]) }, { startSlot: placed[0] });
}
function openAndPlay(list) { playPlaced(addEntries(list)); }
// Explorer: pjesme koje stignu nekoliko sekundi nakon prethodnih (Windows pokreće program
// za svaku označenu pjesmu posebno) idu na istu ploču, kao da su odabrane zajedno.
let lastOpen = { t: -1e9, slots: [] };
function openFromExplorer(paths) {
  const list = pathsToEntries(paths);
  if (!list.length) return;
  const placed = addEntries(list);
  const now = performance.now();
  let all = placed;
  if (!placed.newRecord && now - lastOpen.t < 6000) all = [...new Set([...lastOpen.slots.filter((i) => slots[i]), ...placed])].sort((a, b) => a - b);
  lastOpen = { t: now, slots: all };
  playPlaced(all);
}
function filesToEntries(files) {
  return [...files].filter((f) => AUDIO_EXT.test(f.name) || (f.type || '').startsWith('audio/')).map((f) => {
    let path = null;
    try { path = api && api.pathForFile ? api.pathForFile(f) : null; } catch { path = null; }
    return { name: f.name, file: f, path };
  });
}
function pathsToEntries(paths) {
  return paths.filter((p) => AUDIO_EXT.test(p)).map((p) => ({ name: p.replace(/^.*[\\/]/, ''), path: p }));
}
function addFiles(files) {
  const list = filesToEntries(files);
  if (!list.length) { toast('Nema glazbenih datoteka', 1800, true); return; }
  openAndPlay(list);
}
function addPaths(paths) { const list = pathsToEntries(paths); if (list.length) openAndPlay(list); }

async function openFiles() {
  if (api) { const p = await api.openFiles(); if (p && p.length) addPaths(p); }
  else $('fileInput').click();
}
async function openFolder() {
  if (api) { const p = await api.openFolder(); if (p && p.length) addPaths(p); else if (p) toast('U mapi nema glazbe', 1800, true); }
  else $('fileInput').click();
}

function flipRecord() {
  if (!S.hasTrack) { toast('Na tanjuru nema ploče', 1500, true); return; }
  if (track.type === 'single') { toast('Singlica ima samo jednu pjesmu', 1500, true); return; }
  const other = track.side === 'A' ? 'B' : 'A';
  if (!sideSlots(other).length) { toast(`Strana ${other} je prazna`, 1500, true); return; }
  loadRecord({ type: 'lp', side: other }, { autoplay: S.motorOn || cfg.autoplay, fast: true });
}
function playSide(side) { loadRecord({ type: 'lp', side }); }

function next(dir = 1, autoplay) {
  const sr = audio.sampleRate;
  if (!S.hasTrack) { const f = slots.findIndex(Boolean); if (f >= 0) loadRecord({ type: 'lp', side: sideOf(f) }); return; }
  if (track.type === 'lp') {
    const pos = audio.now().pos;
    let k = track.cur + dir;
    // "prethodna" usred pjesme vraća na njen početak
    if (dir < 0 && track.cur >= 0 && pos - track.segs[track.cur].start > 3 * sr) k = track.cur;
    if (k >= 0 && k < track.segs.length) { seekTo(track.segs[k].start - (k ? 0.5 * sr : 0)); toast(`${track.side}${k + 1} · ${track.segs[k].title}`); return; }
    if (dir > 0) flipRecord(); else seekTo(0);
    return;
  }
  // singlice: sljedeća/prethodna pjesma s ploče kao nova singlica
  let i = track.segs[0].slot;
  do { i += dir; } while (i >= 0 && i < SLOTS && !slots[i]);
  if (i < 0 || i >= SLOTS) {
    if (!cfg.repeat) return;
    const filled = slots.map((e, j) => (e ? j : -1)).filter((j) => j >= 0);
    i = dir > 0 ? filled[0] : filled[filled.length - 1];
  }
  loadRecord({ type: 'single', slot: i }, { autoplay, fast: true });
}
audio.onEnd = () => {
  if (track.type === 'lp' && cfg.autonext) {
    const other = track.side === 'A' ? 'B' : 'A';
    if (sideSlots(other).length && (track.side === 'A' || cfg.repeat)) { flipRecord(); return; }
  }
  if (track.type === 'single' && cfg.autonext) {
    const later = slots.some((e, j) => e && j > track.segs[0].slot);
    if (later || cfg.repeat) { next(1, true); return; }
  }
  // kraj: ručka se vraća na naslon (kao "auto-return"), motor staje
  setTimeout(() => {
    if (!S.needle || S.drag) return;
    S.cueUp = true;
    moveArmTo(ARM_REST, 1.2, () => { S.cueUp = false; S.motorOn = false; pushMotor(); });
  }, 1500);
};

// ---------------- popis (ladica) ----------------
function renderPlaylist() {
  const ol = $('playlist');
  ol.innerHTML = '';
  for (const side of ['A', 'B']) {
    const o = side === 'A' ? 0 : PER_SIDE;
    const dur = slots.slice(o, o + PER_SIDE).reduce((t, e) => t + (e && e.duration ? e.duration : 0), 0);
    const h = document.createElement('li'); h.className = 'side';
    const ht = document.createElement('span'); ht.className = 'tt';
    ht.textContent = `STRANA ${side}`;
    const hd = document.createElement('span'); hd.className = 'd';
    hd.textContent = `${sideSlots(side).length}/6${dur ? ' · ' + fmt(dur) : ''}`;
    const hb = document.createElement('button'); hb.className = 'play'; hb.textContent = `▶ Sviraj stranu ${side}`;
    hb.onclick = () => playSide(side);
    if (S.hasTrack && track.type === 'lp' && track.side === side) h.classList.add('on');
    h.append(ht, hd, hb);
    ol.appendChild(h);
    for (let i = o; i < o + PER_SIDE; i++) {
      const e = slots[i];
      const li = document.createElement('li');
      li.dataset.slot = i;
      const n = document.createElement('span'); n.className = 'n'; n.textContent = slotName(i);
      if (!e) {
        li.className = 'emptyslot';
        const tt = document.createElement('span'); tt.className = 'tt'; tt.textContent = 'prazno';
        li.append(n, tt); ol.appendChild(li); continue;
      }
      if (S.hasTrack && i === track.slot) li.classList.add('cur');
      const tt = document.createElement('span'); tt.className = 'tt';
      tt.textContent = e.title || e.name.replace(/\.[^.]+$/, '');
      if (e.artist) { const sm = document.createElement('small'); sm.textContent = ` — ${e.artist}`; tt.appendChild(sm); }
      const d = document.createElement('span'); d.className = 'd';
      d.textContent = (e.bpm ? `${e.bpm} · ` : '') + (e.duration ? fmt(e.duration) : '');
      const mk = (txt, title, fn) => { const b = document.createElement('button'); b.className = 'act'; b.textContent = txt; b.title = title; b.onclick = (ev) => { ev.stopPropagation(); fn(); }; return b; };
      const swap = (j) => { if (j < 0 || j >= SLOTS) return; [slots[i], slots[j]] = [slots[j], slots[i]]; renderPlaylist(); };
      li.append(n, tt, d,
        mk('45', 'Sviraj kao singlicu (dvoklik)', () => loadRecord({ type: 'single', slot: i })),
        mk('▲', 'Pomakni gore', () => swap(i - 1)),
        mk('▼', 'Pomakni dolje', () => swap(i + 1)),
        mk('✕', 'Ukloni s ploče', () => { slots[i] = null; renderPlaylist(); }));
      li.ondblclick = () => loadRecord({ type: 'single', slot: i });
      ol.appendChild(li);
    }
  }
}
function updateNow() {
  const label = S.hasTrack ? (track.type === 'single' ? 'Singlica' : `${track.side}${track.cur + 1}`) : '';
  $('nowTitle').textContent = S.hasTrack ? track.title : 'Nema ploče';
  $('nowArtist').textContent = S.hasTrack ? `${label}${track.artist ? ' · ' + track.artist : ''}` : 'Povuci glazbu na gramofon ili otvori datoteke';
  const tt = $('trkTitle'); tt.textContent = S.hasTrack ? `${label} · ${track.title}` : 'Nema ploče';
  if (S.hasTrack && track.artist) { const sm = document.createElement('small'); sm.textContent = ` — ${track.artist}`; tt.appendChild(sm); }
}
function toggleDrawer(force) {
  const d = $('drawer');
  const open = force ?? !d.classList.contains('open');
  d.classList.toggle('open', open);
  if (sideEls.length) updateSide();
  d.setAttribute('aria-hidden', String(!open));
}

// ---------------- postavke UI ----------------
function bindRange(id, key, fmtv, apply) {
  const el = $(id), out = $('v' + id.slice(1));
  el.value = cfg[key]; out.textContent = fmtv(cfg[key]);
  el.oninput = () => { cfg[key] = parseFloat(el.value); out.textContent = fmtv(cfg[key]); apply && apply(); saveCfg(); };
}
function bindCheck(id, key, apply) {
  const el = $(id); el.checked = !!cfg[key];
  el.onchange = () => { cfg[key] = el.checked; apply && apply(); saveCfg(); };
}
function syncSettingsUI() {
  ['sVol:volume', 'sCrackle:crackle'].forEach((p) => { const [id, k] = p.split(':'); $(id).value = cfg[k]; });
  $('vVol').textContent = Math.round(cfg.volume * 100) + '%';
  $('vCrackle').textContent = Math.round(cfg.crackle * 100) + '%';
}
function applyVolume() { audio.send({ type: 'gain', value: cfg.volume }); }
function applyCrackle() { audio.send({ type: 'crackle', value: cfg.crackle }); S.antiSkate = cfg.crackle * 3; }
function applyTone() { if (audio.tone) audio.tone.frequency.value = cfg.tone; }

bindRange('sVol', 'volume', (v) => Math.round(v * 100) + '%', applyVolume);
bindRange('sStart', 'startTime', (v) => v.toFixed(2) + ' s', pushMotor);
bindRange('sBrake', 'brakeTime', (v) => v.toFixed(2) + ' s', pushMotor);
bindRange('sRelease', 'releaseTime', (v) => Math.round(v * 1000) + ' ms', pushMotor);
bindRange('sCrackle', 'crackle', (v) => Math.round(v * 100) + '%', applyCrackle);
bindRange('sTone', 'tone', (v) => (v >= 20000 ? 'off' : (v / 1000).toFixed(1) + 'k'), applyTone);
bindCheck('cAutoplay', 'autoplay');
bindCheck('cAutonext', 'autonext');
bindCheck('cRepeat', 'repeat');
bindCheck('cRecord', 'showRecord', () => { R.showRecord = cfg.showRecord; });
bindCheck('cTop', 'onTop', () => api && api.win('top', cfg.onTop));
$('sMains').value = String(cfg.mains);
$('sMains').onchange = () => { cfg.mains = +$('sMains').value; R.strobeHz = cfg.mains; R.build(); saveCfg(); };
$('sSink').onchange = async () => { cfg.sink = $('sSink').value; await audio.setSink(cfg.sink); saveCfg(); };
async function listSinks() {
  try {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
    const sel = $('sSink'); sel.innerHTML = '<option value="">Zadani uređaj</option>';
    devs.forEach((d) => { if (d.deviceId === 'default') return; const o = document.createElement('option'); o.value = d.deviceId; o.textContent = d.label || `Izlaz ${sel.length}`; sel.appendChild(o); });
    sel.value = cfg.sink || '';
  } catch { /* nema popisa */ }
}
$('bOpen').onclick = openFiles;
$('bFolder').onclick = openFolder;
$('bPrev').onclick = () => next(-1);
$('bNext').onclick = () => next(1);
$('bNewDeck').onclick = () => api ? api.win('new-deck') : window.open(`index.html?deck=${+DECK + 1}`, '_blank');
$('drawerClose').onclick = () => toggleDrawer(false);
$('fileInput').onchange = (e) => { addFiles(e.target.files); e.target.value = ''; };
document.querySelector('.meter .bar').onclick = (e) => {
  if (!S.hasTrack || track.cur < 0) return;
  const f = e.offsetX / e.currentTarget.clientWidth, sg = track.segs[track.cur];
  seekTo(sg.start + f * (sg.end - sg.start));
};
document.querySelectorAll('#winctl button').forEach((b) => (b.onclick = () => api && api.win(b.dataset.win)));
if (api) $('winctl').hidden = false;

function seekTo(pos) {
  pos = clamp(pos, -leadInSamples(), track.len);
  if (S.needle) audio.send({ type: 'seek', pos });
  else S.armPhi = phiForRadius(radiusForPos(pos));
  audio.stat = { ...audio.stat, pos };
}

// ---------------- kontrole ----------------
function pressStart(shift) {
  audio.resume();
  if (!S.power) { toast('Uključi napajanje (gumb dolje lijevo)'); return; }
  if (shift) { S.reverse = !S.reverse; if (!S.motorOn) S.motorOn = true; toast(S.reverse ? 'Sviranje unatrag' : 'Sviranje naprijed'); }
  else S.motorOn = !S.motorOn;
  pushMotor();
}
function setRpm(r) { S.rpm = r; pushMotor(); toast(`${r === 33 ? '33⅓' : r} okr/min${S.hasTrack && Math.abs(speedFactor() / (1 + pitchPct() / 100) - 1) > 0.01 ? ' – ploča nije na svojoj brzini' : ''}`); }
function setFader(f, silent) {
  S.fader = clamp(f, -1, 1);
  if (Math.abs(S.fader) < 0.006) S.fader = 0;
  pushMotor();
  if (!silent) toast(`Pitch ${pitchString()}${track.bpm ? ` · ${(track.bpm * speedFactor()).toFixed(1)} BPM` : ''}`);
}
function togglePower() {
  S.power = !S.power;
  if (!S.power) S.motorOn = false;
  pushMotor(); toast(S.power ? 'Uključeno' : 'Isključeno');
}
function setVolume(v) { cfg.volume = clamp(v, 0, 1.2); applyVolume(); syncSettingsUI(); saveCfg(); toast(`Glasnoća ${Math.round(cfg.volume * 100)}%`); }

// ---------------- crtanje / petlja ----------------
// raspored: lijevi izbornik (0.2) + gramofon (1.0) u širini, gornja traka (0.095) + gramofon u visini
const SIDE_K = 0.2, TOP_K = 0.095, TT_H = G.view.h / G.view.w;
function layout() {
  const st = $('stage'), W = st.clientWidth, H = st.clientHeight;
  const tw = Math.floor(Math.min(W / (1 + SIDE_K), H / (TOP_K + TT_H)));
  document.documentElement.style.setProperty('--tw', `${tw}px`);
  const dpr = window.devicePixelRatio || 1;
  R.resize(Math.round(tw * dpr), Math.round(tw * TT_H * dpr));
  wave.resize();
}

function strobe(dt, st) {
  if (!S.power) { for (let i = 0; i < 4; i++) S.rowAngles[i] = st.platRev * TAU; return; }
  const f = cfg.mains;
  G.strobeRows.forEach((row, i) => {
    const N = R.rowCount(row), sp = 1 / N;
    const adv = (st.motorVel / audio.revSeconds) / f;            // okretaja po bljesku
    let w = adv / sp; w = (w - Math.round(w)) * sp;   // aliasing
    S.rowRev[i] += w * f * dt;
    S.rowAngles[i] = (S.rowRev[i] % 1) * TAU;
  });
}

let scratchKeys = 0;
function loop(now) {
  const dt = Math.min(0.05, (now - lastFrame) / 1000); lastFrame = now;
  const st = audio.now();
  // tipkovnički scratch
  if (S.drag && S.drag.kind === 'keys') {
    S.drag.target += scratchKeys * dt * 0.9;
    audio.send({ type: 'scratch', rev: S.drag.target });
  }
  S.recAngle = (st.recRev % 1) * TAU;
  strobe(dt, st);
  updateArm(dt, st);
  if (S.hasTrack && S.recordIn < 1) S.recordIn = Math.min(1, S.recordIn + dt * 2.2);
  R.frame({
    ...S, rowAngles: S.rowAngles, recAngle: S.recAngle, armPhi: S.armPhi, armLift: S.armLift,
    pitchZero: S.resetOn || S.fader === 0, rpm: S.rpm, antiSkate: S.antiSkate,
  });
  // gornja traka
  if (S.hasTrack) updateCurrent(st.pos);
  wave.draw(S.hasTrack ? st.pos : 0);
  if (frameCount++ % 3 === 0) updateTopbar(st);
  if (frameCount % 15 === 0) updateSide();
  requestAnimationFrame(loop);
}
let frameCount = 0;
let timerRemain = false;
function fmtT(sec) {
  if (!isFinite(sec)) return '-:--.-';
  const neg = sec < 0; sec = Math.abs(sec);
  const m = Math.floor(sec / 60), s = Math.floor(sec % 60), d = Math.floor((sec * 10) % 10);
  return `${neg ? '-' : ''}${m}:${String(s).padStart(2, '0')}.${d}`;
}
function setText(id, t) { const el = $(id); if (el.textContent !== t) el.textContent = t; }
function updateTopbar(st) {
  const sr = audio.sampleRate;
  const bpmNow = track.bpm ? (track.bpm * speedFactor()).toFixed(1) : '—';
  const rpm = S.rpm === 33 ? '33⅓' : String(S.rpm);
  const info = `<b>${bpmNow}</b> BPM · ${pitchString()} · ${rpm} okr/min${S.reverse ? ' · ◀ UNATRAG' : ''}`;
  if ($('trkInfo').innerHTML !== info) $('trkInfo').innerHTML = info;
  if (!S.hasTrack || track.cur < 0) { setText('tBig', '-:--.-'); setText('tSmall', '-:--.-'); setText('tTotal', '/ -:--'); return; }
  const sg = track.segs[track.cur];
  const tot = (sg.end - sg.start) / sr, el = clamp((st.pos - sg.start) / sr, -3, tot), rem = tot - Math.max(0, el);
  const where = track.type === 'single' ? 'SINGLICA' : `${track.side}${track.cur + 1}`;
  setText('tLabel', `${timerRemain ? 'PREOSTALO' : 'PROTEKLO'} · ${where}`);
  setText('tBig', timerRemain ? fmtT(-rem) : fmtT(el));
  setText('tSmall', timerRemain ? fmtT(Math.max(0, el)) : fmtT(-rem));
  setText('tTotal', `/ ${fmt(tot)}`);
  if (frameCount % 6 === 0) {
    $('progress').style.width = `${clamp(el / tot, 0, 1) * 100}%`;
    $('tElapsed').textContent = fmt(Math.max(0, el)); $('tRemain').textContent = '-' + fmt(rem);
    $('tBpm').textContent = `${bpmNow} BPM · ${pitchString()}`;
  }
}
$('timer').onclick = () => { timerRemain = !timerRemain; updateTopbar(audio.now()); };

// ---------------- hit test ----------------
const hitCtx = document.createElement('canvas').getContext('2d');
const tubePath = R.armTubePath();
function toWorld(e) {
  const r = canvas.getBoundingClientRect();
  return { x: G.view.x + (e.clientX - r.left) / r.width * G.view.w, y: G.view.y + (e.clientY - r.top) / r.height * G.view.h };
}
function inRect(p, b, pad = 0) { return p.x >= b.x - pad && p.x <= b.x + b.w + pad && p.y >= b.y - pad && p.y <= b.y + b.h + pad; }
function inCirc(p, c, r) { return Math.hypot(p.x - c.x, p.y - c.y) <= r; }
function distSeg(p, a, b) {
  const dx = b.x - a.x, dy = b.y - a.y, t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy), 0, 1);
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
}
function armLocal(p) {
  const P = G.arm.pivot, a = -(S.armPhi - ARM_REST), c = Math.cos(a), s = Math.sin(a);
  const dx = p.x - P.x, dy = p.y - P.y;
  return { x: P.x + dx * c - dy * s, y: P.y + dx * s + dy * c };
}
function hit(p) {
  const q = armLocal(p);
  // glava zvučnice / podizač
  if (distSeg(q, { x: 1424, y: 1100 }, { x: 1325, y: 1276 }) < 40 || distSeg(q, { x: 1395, y: 1200 }, { x: 1458, y: 1243 }) < 12) return 'head';
  if (inRect(q, { x: 1437, y: 165, w: 122, h: 140 })) return 'counterweight';
  hitCtx.lineWidth = 30;
  if (hitCtx.isPointInStroke(tubePath, q.x, q.y)) return 'tube';
  if (distSeg(p, G.cueLever, { x: G.cueLever.x2, y: G.cueLever.y2 }) < 14) return 'cue';
  if (inCirc(p, G.antiSkate, G.antiSkate.r)) return 'antiskate';
  if (inCirc(p, G.lockKnob, G.lockKnob.r + 4)) return 'lock';
  if (inRect(p, G.startStop)) return 'start';
  const sp = G.speed;
  if (inRect(p, { x: sp.x, y: sp.y, w: sp.w / 2, h: sp.h })) return 'rpm33';
  if (inRect(p, { x: sp.x + sp.w / 2, y: sp.y, w: sp.w / 2, h: sp.h })) return 'rpm45';
  if (inCirc(p, G.power, G.power.r + 4)) return 'power';
  if (inCirc(p, G.targetLight, G.targetLight.r + 5)) return 'target';
  if (inRect(p, G.x2)) return 'x2';
  if (inCirc(p, G.reset, G.reset.r + 3)) return 'reset';
  const P = G.pitch;
  if (inRect(p, P.frame, 6) || inRect(p, { x: P.cx - P.knobW / 2, y: P.zeroY + S.fader * P.travel - P.knobH / 2, w: P.knobW, h: P.knobH })) return 'pitch';
  if (inCirc(p, G.adapter45, G.adapter45.r)) return 'adapter';
  if (inRect(p, G.plaque) || inRect(p, { x: G.nameplate.x, y: G.nameplate.y, w: 280, h: 48 })) return 'plaque';
  const d = Math.hypot(p.x - G.C.x, p.y - G.C.y);
  if (d < 16) return 'spindle';
  if (d <= playableRadius()) return 'record';
  if (d <= G.platterR) return 'rim';
  if (inCirc(p, G.armBase, G.armBase.r)) return 'armbase';
  return 'body';
}
const TIPS = {
  head: '<b>Glava zvučnice</b><br>Povuci da postaviš iglu na ploču',
  tube: '<b>Ručka (S-oblik)</b><br>Povuci da pomakneš iglu',
  counterweight: '<b>Protuuteg</b><br>Kotačić – glasnoća',
  cue: '<b>Ručica za podizanje (cue)</b><br>Klik – podigni / spusti iglu (Q)',
  antiskate: '<b>Anti-skating</b><br>Kotačić – pucketanje vinila',
  lock: '<b>Zaključavanje visine</b>',
  start: '<b>START · STOP</b><br>Shift+klik – unatrag (R)',
  rpm33: '<b>33⅓ okr/min</b> (3)', rpm45: '<b>45 okr/min</b> (4)<br>Shift+klik – 78 okr/min',
  power: '<b>Napajanje</b> OFF / ON', target: '<b>Ciljno svjetlo</b> (L)',
  x2: '<b>×2</b> – pitch raspon ±8% / ±16% (X)', reset: '<b>RESET</b> – pitch na 0% (quartz lock)',
  pitch: '<b>Pitch</b><br>Povuci · kotačić fino · dvoklik = 0',
  adapter: '<b>Adapter 45</b><br>Klik – otvori glazbu (O)', plaque: '<b>Popis i postavke</b> (P)',
  record: '<b>Ploča</b><br>Povuci – scratch · kotačić – nudge', rim: '<b>Rub tanjura</b><br>Drži – koči prstom',
};

// ---------------- pokazivač ----------------
let tipTimer = 0, lastHover = '';
function showTip(kind, e) {
  const t = $('tip');
  if (!TIPS[kind]) { t.classList.remove('on'); return; }
  t.innerHTML = TIPS[kind];
  t.style.left = `${Math.min(window.innerWidth - 270, e.clientX + 14)}px`;
  t.style.top = `${Math.min(window.innerHeight - 60, e.clientY + 16)}px`;
  t.classList.add('on');
}
const CURSORS = { head: 'grab', tube: 'grab', record: 'grab', body: 'default', armbase: 'default', spindle: 'default', rim: 'pointer', pitch: 'ns-resize' };

canvas.addEventListener('pointermove', (e) => {
  const p = toWorld(e);
  if (S.drag) { dragMove(p, e); return; }
  const k = hit(p);
  canvas.style.cursor = CURSORS[k] || 'pointer';
  if (k !== lastHover) { lastHover = k; $('tip').classList.remove('on'); clearTimeout(tipTimer); tipTimer = setTimeout(() => showTip(k, e), 650); }
});
canvas.addEventListener('pointerleave', () => { clearTimeout(tipTimer); $('tip').classList.remove('on'); lastHover = ''; });

canvas.addEventListener('pointerdown', (e) => {
  if (e.button === 2) return;
  audio.resume();
  clearTimeout(tipTimer); $('tip').classList.remove('on');
  const p = toWorld(e), k = hit(p);
  canvas.setPointerCapture(e.pointerId);
  const st = audio.now();
  switch (k) {
    case 'head': case 'tube': {
      const P = G.arm.pivot;
      S.armAnim = null;
      S.drag = { kind: 'arm', off: Math.atan2(p.y - P.y, p.x - P.x) - S.armPhi };
      canvas.style.cursor = 'grabbing';
      break;
    }
    case 'record': {
      const a = Math.atan2(p.y - G.C.y, p.x - G.C.x);
      S.drag = { kind: 'record', last: a, target: st.recRev };
      audio.send({ type: 'hold', on: true });
      canvas.style.cursor = 'grabbing';
      break;
    }
    case 'rim': S.drag = { kind: 'rim' }; audio.send({ type: 'rim', amount: 0.6 }); break;
    case 'pitch': {
      const ky = G.pitch.zeroY + S.fader * G.pitch.travel;
      const onKnob = Math.abs(p.y - ky) < G.pitch.knobH / 2;
      S.drag = { kind: 'pitch', off: onKnob ? p.y - ky : 0 };
      if (!onKnob) setFader((p.y - G.pitch.zeroY) / G.pitch.travel);
      break;
    }
    case 'start': S.startPressed = true; pressStart(e.shiftKey); S.drag = { kind: 'btn' }; break;
    case 'rpm33': if (S.power) setRpm(33); break;
    case 'rpm45': if (S.power) setRpm(e.shiftKey ? 78 : 45); break;
    case 'power': togglePower(); break;
    case 'target': S.targetLight = !S.targetLight; break;
    case 'x2': if (S.power) { S.x2 = !S.x2; pushMotor(); toast(`Pitch raspon ±${pitchRange()}%`); } break;
    case 'reset': if (S.power) { S.resetPressed = true; S.resetOn = !S.resetOn; pushMotor(); toast(S.resetOn ? 'Pitch reset – 0% (quartz lock)' : `Pitch ${pitchString()}`); S.drag = { kind: 'btn' }; } break;
    case 'cue': cueTo(!S.cueUp); break;
    case 'adapter': openFiles(); break;
    case 'plaque': toggleDrawer(); break;
    case 'body': case 'armbase': case 'lock': case 'spindle':
      if (api) { S.drag = { kind: 'window' }; api.dragStart(); }
      break;
  }
});

function dragMove(p, e) {
  const d = S.drag;
  if (d.kind === 'arm') {
    const P = G.arm.pivot;
    let phi = Math.atan2(p.y - P.y, p.x - P.x) - d.off;
    S.armPhi = clamp(phi, ARM_REST, PHI_MAX);
  } else if (d.kind === 'record') {
    const a = Math.atan2(p.y - G.C.y, p.x - G.C.x);
    let da = a - d.last; if (da > Math.PI) da -= TAU; if (da < -Math.PI) da += TAU;
    d.last = a; d.target += da / TAU;
    audio.send({ type: 'scratch', rev: d.target });
  } else if (d.kind === 'pitch') {
    setFader((p.y - d.off - G.pitch.zeroY) / G.pitch.travel);
  }
}
function endDrag() {
  const d = S.drag; if (!d) return;
  S.drag = null;
  if (d.kind === 'record' || d.kind === 'keys') audio.send({ type: 'hold', on: false });
  if (d.kind === 'rim') audio.send({ type: 'rim', amount: 0 });
  if (d.kind === 'window' && api) api.dragEnd();
  if (d.kind === 'arm') {
    const r = radiusAt(S.armPhi);
    if (r > playableRadius()) {
      // izvan ploče: natrag na naslon
      if (r < G.platterR + 40) moveArmTo(ARM_REST, 0.5);
    } else { S.cueUp = false; S._manualDrop = true; }
  }
  S.startPressed = false; S.resetPressed = false;
}
canvas.addEventListener('pointerup', endDrag);
canvas.addEventListener('pointercancel', endDrag);
canvas.addEventListener('dblclick', (e) => { if (hit(toWorld(e)) === 'pitch') setFader(0); });

canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const p = toWorld(e), k = hit(p), dir = e.deltaY < 0 ? 1 : -1;
  if (k === 'record' || k === 'rim') { audio.send({ type: 'bend', amount: dir * 0.04 }); }
  else if (k === 'pitch') setFader(S.fader - dir * (e.shiftKey ? 0.01 : 0.05 / pitchRange()) * (e.shiftKey ? 1 : 1));
  else if (k === 'counterweight' || k === 'armbase') setVolume(cfg.volume + dir * 0.03);
  else if (k === 'antiskate') { cfg.crackle = clamp(cfg.crackle + dir * 0.05, 0, 1); applyCrackle(); syncSettingsUI(); saveCfg(); toast(`Pucketanje vinila ${Math.round(cfg.crackle * 100)}%`); }
}, { passive: false });

// ---------------- lijevi izbornik (stalno vidljiv) ----------------
function sideItems() {
  return [
    'Glazba',
    { l: 'Otvori datoteke…', k: 'O', f: openFiles }, { l: 'Otvori mapu…', k: '', f: openFolder },
    { l: 'Sljedeća', k: 'N', f: () => next(1) }, { l: 'Prethodna', k: 'B', f: () => next(-1) },
    'Ploča (12 pjesama)',
    { l: 'LP – strana A', k: '', f: () => playSide('A'), on: () => S.hasTrack && track.type === 'lp' && track.side === 'A' },
    { l: 'LP – strana B', k: '', f: () => playSide('B'), on: () => S.hasTrack && track.type === 'lp' && track.side === 'B' },
    { l: 'Okreni ploču', k: 'F', f: flipRecord },
    { l: 'Singlica (ova pjesma)', k: 'G', f: () => { if (S.hasTrack && track.slot >= 0) loadRecord({ type: 'single', slot: track.slot }); }, on: () => S.hasTrack && track.type === 'single' },
    'Gramofon',
    { l: () => (S.motorOn ? 'Zaustavi' : 'Pokreni'), k: 'Razmak', f: () => pressStart(false), on: () => S.motorOn },
    { l: () => (S.reverse ? 'Sviraj naprijed' : 'Sviraj unatrag'), k: 'R', f: () => pressStart(true), on: () => S.reverse },
    { l: () => (S.cueUp ? 'Spusti iglu' : 'Podigni iglu'), k: 'Q', f: () => cueTo(!S.cueUp), on: () => S.cueUp },
    { l: 'Ručka na naslon', k: '', f: () => { S.cueUp = false; moveArmTo(ARM_REST, 0.6); } },
    { l: 'Popis i postavke', k: 'P', f: () => toggleDrawer(), on: () => $('drawer').classList.contains('open') },
    'Brzina i pitch',
    { l: '33⅓ okr/min', k: '3', f: () => setRpm(33), on: () => S.rpm === 33 },
    { l: '45 okr/min', k: '4', f: () => setRpm(45), on: () => S.rpm === 45 },
    { l: '78 okr/min', k: '7', f: () => setRpm(78), on: () => S.rpm === 78 },
    { l: () => `Raspon ±${pitchRange()} %`, k: 'X', f: () => { S.x2 = !S.x2; pushMotor(); toast(`Pitch raspon ±${pitchRange()}%`); }, on: () => S.x2 },
    { l: 'Pitch reset (0 %)', k: '0', f: () => { S.resetOn = !S.resetOn; pushMotor(); toast(S.resetOn ? 'Pitch reset – 0%' : `Pitch ${pitchString()}`); }, on: () => S.resetOn },
    ...(api ? ['Prozor',
      { l: 'Veličina: mala', k: '', f: () => api.win('size', 900) }, { l: 'Veličina: srednja', k: '', f: () => api.win('size', 1250) },
      { l: 'Veličina: velika', k: '', f: () => api.win('size', 1650) }, { l: 'Puni zaslon', k: 'F11', f: () => api.win('fullscreen') },
      { l: 'Novi gramofon', k: 'Ctrl+N', f: () => api.win('new-deck') }, { l: 'Zatvori', k: 'Alt+F4', f: () => api.win('close') }] : []),
  ];
}
const sideEls = [];
function buildSide() {
  const list = document.createElement('div'); list.className = 'list';
  for (const it of sideItems()) {
    if (typeof it === 'string') { const h = document.createElement('div'); h.className = 'h'; h.textContent = it; list.appendChild(h); continue; }
    const d = document.createElement('div'); d.className = 'i';
    const b = document.createElement('b'); b.style.fontWeight = '400';
    const k = document.createElement('span'); k.textContent = it.k;
    d.append(b, k);
    d.onclick = () => { audio.resume(); it.f(); updateSide(); };
    list.appendChild(d);
    sideEls.push({ it, d, b });
  }
  $('side').replaceChildren(list);
  updateSide();
}
function updateSide() {
  for (const { it, d, b } of sideEls) {
    const l = typeof it.l === 'function' ? it.l() : it.l;
    if (b.textContent !== l) b.textContent = l;
    d.classList.toggle('on', !!(it.on && it.on()));
  }
}
window.addEventListener('contextmenu', (e) => { if (!e.target.closest('#drawer')) e.preventDefault(); });

// ---------------- tipkovnica ----------------
window.addEventListener('keydown', (e) => {
  if (e.target.closest && e.target.closest('input, select, textarea')) return;
  audio.resume();
  const k = e.key;
  if (e.ctrlKey && (k === 'n' || k === 'N')) { e.preventDefault(); $('bNewDeck').click(); return; }
  if (e.ctrlKey && (k === 'o' || k === 'O')) { e.preventDefault(); openFiles(); return; }
  if (e.repeat && !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', '+', '-', '='].includes(k)) return;
  switch (k) {
    case ' ': e.preventDefault(); pressStart(false); break;
    case 'r': case 'R': pressStart(true); break;
    case '3': setRpm(33); break;
    case '4': setRpm(45); break;
    case '7': setRpm(78); break;
    case 'ArrowUp': e.preventDefault(); setFader(S.fader + (e.shiftKey ? 1 : 0.1) / pitchRange()); break;
    case 'ArrowDown': e.preventDefault(); setFader(S.fader - (e.shiftKey ? 1 : 0.1) / pitchRange()); break;
    case 'ArrowLeft': case 'ArrowRight': {
      e.preventDefault();
      const dir = k === 'ArrowRight' ? 1 : -1;
      if (e.shiftKey && S.hasTrack) seekTo(audio.now().pos + dir * 10 * audio.sampleRate);
      else audio.send({ type: 'bend', amount: dir * 0.03 });
      break;
    }
    case '0': S.resetOn = !S.resetOn; pushMotor(); toast(S.resetOn ? 'Pitch reset – 0%' : `Pitch ${pitchString()}`); break;
    case 'x': case 'X': S.x2 = !S.x2; pushMotor(); toast(`Pitch raspon ±${pitchRange()}%`); break;
    case 'q': case 'Q': cueTo(!S.cueUp); break;
    case 'l': case 'L': S.targetLight = !S.targetLight; break;
    case 'o': case 'O': openFiles(); break;
    case 'n': case 'N': next(1); break;
    case 'f': case 'F': flipRecord(); break;
    case 'g': case 'G': if (S.hasTrack && track.slot >= 0) loadRecord({ type: 'single', slot: track.slot }); break;
    case 'b': case 'B': next(-1); break;
    case 'p': case 'P': toggleDrawer(); break;
    case '+': case '=': setVolume(cfg.volume + 0.05); break;
    case '-': setVolume(cfg.volume - 0.05); break;
    case 'z': case 'Z': case 'c': case 'C': {
      const dir = (k === 'c' || k === 'C') ? 1 : -1;
      if (!S.drag) { S.drag = { kind: 'keys', target: audio.now().recRev }; audio.send({ type: 'hold', on: true }); }
      scratchKeys = dir;
      break;
    }
    case 'F11': if (api) { e.preventDefault(); api.win('fullscreen'); } break;
    case 'Escape': toggleDrawer(false); break;
  }
});
window.addEventListener('keyup', (e) => {
  if (['z', 'Z', 'c', 'C'].includes(e.key) && S.drag && S.drag.kind === 'keys') { scratchKeys = 0; endDrag(); }
});

// ---------------- povuci i ispusti ----------------
window.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; });
window.addEventListener('drop', (e) => {
  e.preventDefault();
  const files = [...(e.dataTransfer.files || [])];
  if (files.length) addFiles(files);
});

// ---------------- start ----------------
// Explorer pokreće program po jednom za svaku odabranu datoteku: datoteke koje stignu
// u kratkom razmaku skupljaju se i otvaraju zajedno.
let openBatch = [], openBatchT = 0, booted = false;
function queueOpen(paths) {
  openBatch.push(...paths);
  clearTimeout(openBatchT);
  openBatchT = setTimeout(flushOpen, 1000);
}
function flushOpen() {
  if (!booted) { openBatchT = setTimeout(flushOpen, 200); return; }
  const p = openBatch; openBatch = [];
  if (p.length) openFromExplorer(p);
}
if (api) api.onOpenPaths(queueOpen);

async function boot() {
  try { await document.fonts.load('800 40px SvBrand'); await document.fonts.load('400 20px SvScript'); await document.fonts.load('500 12px SvCond'); await document.fonts.load('600 12px SvCond'); } catch { /* fallback */ }
  buildSide();
  layout();
  window.addEventListener('resize', layout);
  await audio.ready;
  if (cfg.sink) audio.setSink(cfg.sink);
  pushMotor(); applyVolume(); applyCrackle(); applyTone();
  listSinks();
  if (navigator.mediaDevices) navigator.mediaDevices.addEventListener?.('devicechange', listSinks);
  renderPlaylist();
  if (api) {
    // program se uvijek pokreće prazan: ploča iz prošlog sviranja se ne pamti
    localStorage.removeItem(KEY('playlist'));
    if (cfg.onTop) api.win('top', true);
    // datoteke s kojima je program pokrenut iz Explorera
    const initial = await api.initialPaths().catch(() => []);
    booted = true;
    requestAnimationFrame(loop);
    if (initial.length) queueOpen(initial);
    return;
  }
  booted = true;
  requestAnimationFrame(loop);
}
boot();

// za testiranje iz konzole
window.__svirac = { S, cfg, track, audio, R, toasts: toastLog, loadRecord, addEntries, openAndPlay, flipRecord, next, get slots() { return slots; }, pressStart, setFader, cueTo, moveArmTo, seekTo, phiForRadius, stylusAt };

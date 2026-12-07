// AudioWorklet: "motor" gramofona + igla.
// Brzine su normirane: 1.0 = ploča se vrti 33 1/3 okr/min i glazba svira izvornom brzinom.
// Jedan okretaj ploče = 1.8 s zvuka (60 / 33.333).


class DeckProcessor extends AudioWorkletProcessor {
  constructor() {
    super();
    this.L = null; this.R = null; this.len = 0;
    this.revSeconds = 1.8;        // sekundi zvuka po okretaju (LP 1.8, singlica 1.333)
    this.pos = 0;                 // položaj igle u uzorcima (može biti < 0 = uvodni žlijeb)
    this.leadIn = 2 * sampleRate;
    this.recRev = 0;              // kut ploče (okretaji)
    this.platRev = 0;             // kut tanjura (okretaji)
    this.motorVel = 0;            // brzina tanjura
    this.recVel = 0;              // brzina ploče
    this.motorOn = false;
    this.powerOn = true;
    this.target = 1;              // ciljna brzina motora (s pitchom, smjerom)
    this.startTime = 0.25;        // s do 33 okr/min
    this.brakeTime = 0.35;
    this.coastTime = 9;           // bez struje
    this.releaseTime = 0.09;      // ploča hvata tanjur nakon puštanja (slipmat)
    this.held = false;
    this.holdTarget = 0;          // ciljani kut ploče dok je DJ drži (okretaji)
    this.holdVel = 0;
    this.bend = 0;                // nudge / pitch bend
    this.rimDrag = 0;             // prst na rubu tanjura
    this.needleDown = false;
    this.needleGain = 0;
    this.gain = 0.9;
    this.crackle = 0;             // 0..1
    this.lpState = [0, 0];
    this.crackleEnv = 0; this.crackleSign = 1;
    this.hissState = 0;
    this.thump = 0; this.thumpPhase = 0;
    this.ended = false;
    this.blockCount = 0;
    this.seed = 12345;
    this.port.onmessage = (e) => this.onMsg(e.data);
  }

  rand() { // xorshift
    let x = this.seed; x ^= x << 13; x ^= x >>> 17; x ^= x << 5; this.seed = x;
    return ((x >>> 0) / 4294967296);
  }

  onMsg(m) {
    switch (m.type) {
      case 'load':
        this.L = m.L; this.R = m.R || m.L; this.len = m.L.length;
        this.pos = m.pos ?? -this.leadIn; this.ended = false;
        break;
      case 'unload':
        this.L = this.R = null; this.len = 0; this.pos = 0; break;
      case 'motor':
        if ('on' in m) this.motorOn = m.on;
        if ('power' in m) this.powerOn = m.power;
        if ('target' in m) this.target = m.target;
        if ('startTime' in m) this.startTime = Math.max(0.03, m.startTime);
        if ('brakeTime' in m) this.brakeTime = Math.max(0.03, m.brakeTime);
        if ('releaseTime' in m) this.releaseTime = Math.max(0.02, m.releaseTime);
        break;
      case 'hold':
        this.held = m.on;
        if (m.on) { this.holdTarget = this.recRev; this.holdVel = this.recVel; }
        break;
      case 'scratch':
        this.holdTarget = m.rev; break;
      case 'bend':
        this.bend = Math.max(-0.5, Math.min(0.5, this.bend + m.amount)); break;
      case 'rim':
        this.rimDrag = m.amount; break;
      case 'needle':
        if (m.down && !this.needleDown && m.thump) { this.thump = m.thump; this.thumpPhase = 0; }
        this.needleDown = m.down;
        if ('pos' in m) { this.pos = m.pos; this.ended = false; }
        break;
      case 'seek':
        this.pos = m.pos; this.ended = false; break;
      case 'rev': this.revSeconds = m.seconds; break;
      case 'gain': this.gain = m.value; break;
      case 'crackle': this.crackle = m.value; break;
    }
  }

  sample(buf, p) {
    // kubna (Hermite) interpolacija
    const i = Math.floor(p), f = p - i;
    const n = this.len;
    const xm1 = i - 1 >= 0 && i - 1 < n ? buf[i - 1] : 0;
    const x0 = i >= 0 && i < n ? buf[i] : 0;
    const x1 = i + 1 >= 0 && i + 1 < n ? buf[i + 1] : 0;
    const x2 = i + 2 >= 0 && i + 2 < n ? buf[i + 2] : 0;
    const c = (x1 - xm1) * 0.5;
    const v = x0 - x1;
    const w = c + v;
    const a = w + v + (x2 - x0) * 0.5;
    const b = w + a;
    return ((a * f - b) * f + c) * f + x0;
  }

  process(inputs, outputs) {
    const out = outputs[0];
    const oL = out[0], oR = out[1] || out[0];
    const n = oL.length;
    const dt = 1 / sampleRate;
    const REV_SECONDS = this.revSeconds;
    const samplesPerRevInv = 1 / (REV_SECONDS * sampleRate);
    const holdAlpha = 1 - Math.exp(-dt / 0.006);
    const needleAlpha = 1 - Math.exp(-dt / 0.004);
    const bendDecay = Math.exp(-dt / 0.35);
    const hasTrack = this.len > 0;

    for (let s = 0; s < n; s++) {
      // --- motor (izravni pogon) ---
      const tgt = (this.motorOn && this.powerOn) ? this.target : 0;
      const mv = this.motorVel;
      let rate;
      if (!this.powerOn) rate = 1 / this.coastTime;
      else if (Math.abs(tgt) > Math.abs(mv) && Math.sign(tgt || 1) === Math.sign(mv || tgt || 1)) rate = 1 / this.startTime;
      else rate = (this.motorOn ? 1 / this.startTime : 1 / this.brakeTime);
      const d = tgt - mv, step = rate * dt;
      this.motorVel = Math.abs(d) <= step ? tgt : mv + Math.sign(d) * step;
      if (this.rimDrag) this.motorVel *= (1 - this.rimDrag * dt * 6);

      // --- ploča ---
      if (this.held) {
        const err = this.holdTarget - this.recRev;           // okretaji
        let want = err * REV_SECONDS / 0.012;                 // zatvori razliku u ~12 ms
        if (want > 30) want = 30; else if (want < -30) want = -30;
        this.holdVel += (want - this.holdVel) * holdAlpha;
        this.recVel = this.holdVel;
      } else {
        const want = this.motorVel * (1 + this.bend);
        const dv = want - this.recVel, st = dt / this.releaseTime * Math.max(1, Math.abs(want));
        this.recVel = Math.abs(dv) <= st ? want : this.recVel + Math.sign(dv) * st;
        this.bend *= bendDecay;
      }
      const revStep = this.recVel * samplesPerRevInv;
      this.recRev += revStep;
      this.platRev += this.motorVel * samplesPerRevInv;

      // --- igla ---
      this.needleGain += ((this.needleDown ? 1 : 0) - this.needleGain) * needleAlpha;
      let l = 0, r = 0;
      if (this.needleDown) {
        this.pos += this.recVel;
        if (this.pos < -this.leadIn) this.pos = -this.leadIn;
        if (hasTrack && this.pos >= this.len) {
          this.pos = this.len;
          if (!this.ended && this.recVel > 0) { this.ended = true; this.port.postMessage({ type: 'end' }); }
        }
      }
      if (this.needleGain > 1e-4) {
        if (hasTrack && this.pos > -2 && this.pos < this.len + 2) {
          l = this.sample(this.L, this.pos);
          r = this.sample(this.R, this.pos);
          // vinil nema "beskonačnu" visinu tona – pri jako sporom kretanju zvuk se gubi
          const av = Math.abs(this.recVel);
          if (av < 0.05) { const g = av / 0.05; l *= g; r *= g; }
        }
        // pucketanje / šum vinila (ovisi o brzini ploče)
        if (this.crackle > 0) {
          const av = Math.min(2, Math.abs(this.recVel));
          if (this.rand() < this.crackle * 0.0009 * av) {
            this.crackleEnv = (0.05 + this.rand() * 0.25) * this.crackle;
            this.crackleSign = this.rand() < 0.5 ? -1 : 1;
          }
          const c = this.crackleEnv * this.crackleSign;
          this.crackleEnv *= 0.82;
          this.hissState = this.hissState * 0.6 + (this.rand() - 0.5) * 0.4;
          const hiss = this.hissState * 0.012 * this.crackle * av;
          l += c + hiss; r += c * 0.9 + hiss;
        }
        l *= this.needleGain; r *= this.needleGain;
      }
      // udarac pri spuštanju igle
      if (this.thump > 0.0005) {
        this.thumpPhase += 2 * Math.PI * 55 * dt;
        const t = Math.sin(this.thumpPhase) * this.thump;
        l += t; r += t;
        this.thump *= 0.9993;
      }
      oL[s] = l * this.gain;
      oR[s] = r * this.gain;
    }

    if (++this.blockCount % 3 === 0) {
      this.port.postMessage({
        type: 'stat', t: currentTime, pos: this.pos, len: this.len,
        recRev: this.recRev, platRev: this.platRev, recVel: this.recVel, motorVel: this.motorVel,
        needle: this.needleDown, held: this.held,
      });
    }
    return true;
  }
}

registerProcessor('deck', DeckProcessor);

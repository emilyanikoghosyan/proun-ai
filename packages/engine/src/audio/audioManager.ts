import { VoiceOptions } from './types';
import { modeFreq } from './utils';
import { DRIVE, OCT, ROOT, VOWELS, MODES } from '../world/constants';
import { levelRegistry } from '../levels/levelRegistry';

const curveCache: Record<string, Float32Array> = {};

function driveCurve(k: number): Float32Array {
  const key = k.toFixed(1);
  if (curveCache[key]) return curveCache[key];
  const n = 1024, c = new Float32Array(n);
  const norm = Math.tanh(k);
  for (let i = 0; i < n; i++) {
    const x = i / (n - 1) * 2 - 1;
    c[i] = Math.tanh(k * x) / norm;
  }
  return (curveCache[key] = c);
}

function makeReverb(ac: AudioContext, seconds: number): ConvolverNode {
  const rate = ac.sampleRate, len = (rate * seconds) | 0;
  const buf = ac.createBuffer(2, len, rate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    for (let i = 0; i < len; i++)
      d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.1) * 0.4;
  }
  const conv = ac.createConvolver();
  conv.buffer = buf;
  return conv;
}

export class AudioManager {
  ac: AudioContext | null = null;
  bus: GainNode | null = null;
  masterMute: GainNode | null = null;
  objGain: GainNode | null = null;
  plrGain: GainNode | null = null;
  masterVol: GainNode | null = null;
  sfxOut: GainNode | null = null;
  delayIn: GainNode | null = null;
  reverbIn: ConvolverNode | null = null;
  windGain: GainNode | null = null;
  thrust: any = null;
  sus: Array<{ g: GainNode, o1: OscillatorNode, def: any }> = [];
  noiseBuf: AudioBuffer | null = null;

  muted = false;
  uiObjVol = 1.0;
  uiPlrVol = 1.0;
  uiMaster = 0.85;

  init() {
    if (this.ac) return;
    this.ac = new (window.AudioContext || (window as any).webkitAudioContext)();

    const comp = this.ac.createDynamicsCompressor();
    comp.threshold.value = -16; comp.ratio.value = 5; comp.attack.value = 0.004;
    comp.connect(this.ac.destination);

    this.masterMute = this.ac.createGain(); this.masterMute.gain.value = this.muted ? 0 : 1;
    this.masterMute.connect(comp);

    this.masterVol = this.ac.createGain(); this.masterVol.gain.value = this.uiMaster;
    this.masterVol.connect(this.masterMute);

    // 2-Band Equalizer Chain optimized for 10" Subwoofer & 8" Main Woofers
    const subEq = this.ac.createBiquadFilter();
    subEq.type = 'lowshelf';
    subEq.frequency.value = 95; // 95 Hz cutoff for 10" subwoofer
    subEq.gain.value = 5.2;     // +5.2 dB deep sub-bass boost

    const lowMidEq = this.ac.createBiquadFilter();
    lowMidEq.type = 'peaking';
    lowMidEq.frequency.value = 220; // 220 Hz low-mids for 8" main woofers
    lowMidEq.Q.value = 1.1;
    lowMidEq.gain.value = 3.6;      // +3.6 dB warm body boost

    this.bus = this.ac.createGain(); this.bus.gain.value = 1;
    this.bus.connect(subEq);
    subEq.connect(lowMidEq);
    lowMidEq.connect(this.masterVol);

    this.objGain = this.ac.createGain(); this.objGain.gain.value = this.uiObjVol; this.objGain.connect(this.bus);
    this.plrGain = this.ac.createGain(); this.plrGain.gain.value = this.uiPlrVol; this.plrGain.connect(this.bus);
    this.sfxOut = this.objGain;

    this.reverbIn = makeReverb(this.ac, 1.35);
    const revOut = this.ac.createGain(); revOut.gain.value = 0.32;
    this.reverbIn.connect(revOut); revOut.connect(this.bus);

    const dly = this.ac.createDelay(1.0); dly.delayTime.value = 0.34;
    const fbLp = this.ac.createBiquadFilter(); fbLp.type = 'lowpass'; fbLp.frequency.value = 1850;
    const fbHp = this.ac.createBiquadFilter(); fbHp.type = 'highpass'; fbHp.frequency.value = 240;
    const fb = this.ac.createGain(); fb.gain.value = 0.42;
    dly.connect(fbLp); fbLp.connect(fbHp); fbHp.connect(fb); fb.connect(dly);
    this.delayIn = this.ac.createGain(); this.delayIn.gain.value = 1;
    this.delayIn.connect(dly);
    const dlyOut = this.ac.createGain(); dlyOut.gain.value = 0.7;
    dly.connect(dlyOut); dlyOut.connect(this.bus);
    dly.connect(this.reverbIn);

    const nLen = this.ac.sampleRate * 2;
    this.noiseBuf = this.ac.createBuffer(1, nLen, this.ac.sampleRate);
    const nd = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < nLen; i++) nd[i] = Math.random() * 2 - 1;

    // Sub-bass drone tuned to D1 fundamental (36.7 Hz)
    const b1 = this.ac.createOscillator(); b1.type = 'sine'; b1.frequency.value = ROOT;
    const b1g = this.ac.createGain(); b1g.gain.value = 0;
    b1g.gain.setTargetAtTime(0.045, this.ac.currentTime, 4);
    b1.connect(b1g); b1g.connect(this.objGain); b1.start();

    const bn = this.ac.createBufferSource(); bn.buffer = this.noiseBuf; bn.loop = true;
    const bnf = this.ac.createBiquadFilter(); bnf.type = 'bandpass'; bnf.frequency.value = 110; bnf.Q.value = 1.8;
    const bng = this.ac.createGain(); bng.gain.value = 0.011;
    bn.connect(bnf); bnf.connect(bng); bng.connect(this.objGain); bn.start();

    const wn = this.ac.createBufferSource(); wn.buffer = this.noiseBuf; wn.loop = true;
    const wlp = this.ac.createBiquadFilter(); wlp.type = 'lowpass'; wlp.frequency.value = 420;
    this.windGain = this.ac.createGain(); this.windGain.gain.value = 0;
    wn.connect(wlp); wlp.connect(this.windGain); this.windGain.connect(this.plrGain); wn.start();

    // Engine Thrust Synthesis with 10" Subwoofer LFE Layer
    const mvLp = this.ac.createBiquadFilter(); mvLp.type = 'lowpass'; mvLp.frequency.value = 320; mvLp.Q.value = 0.8;
    const mvAmp = this.ac.createGain(); mvAmp.gain.value = 0;
    mvLp.connect(mvAmp); mvAmp.connect(this.plrGain);
    const mvSend = this.ac.createGain(); mvSend.gain.value = 0.12; mvAmp.connect(mvSend); mvSend.connect(this.reverbIn);
    const ped1 = this.ac.createOscillator(); ped1.type = 'sawtooth'; ped1.frequency.value = ROOT * 2;
    const ped2 = this.ac.createOscillator(); ped2.type = 'sawtooth'; ped2.frequency.value = ROOT * 2; ped2.detune.value = -8;
    const pedG = this.ac.createGain(); pedG.gain.value = 0.55;
    ped1.connect(pedG); ped2.connect(pedG); pedG.connect(mvLp);
    ped1.start(); ped2.start();
    const glide = this.ac.createOscillator(); glide.type = 'triangle'; glide.frequency.value = ROOT * 3;
    const glideG = this.ac.createGain(); glideG.gain.value = 0;
    glide.connect(glideG); glideG.connect(mvLp); glide.start();
    const trem = this.ac.createOscillator(); trem.type = 'sine'; trem.frequency.value = 4;
    const tremD = this.ac.createGain(); tremD.gain.value = 0;
    trem.connect(tremD); tremD.connect(mvAmp.gain); trem.start();

    // Dedicated Sub-Bass Fundamental Layer for 10" Subwoofer (D1 = 36.7Hz, A1 = 55Hz)
    const pedSub1 = this.ac.createOscillator(); pedSub1.type = 'sine'; pedSub1.frequency.value = ROOT;
    const pedSub2 = this.ac.createOscillator(); pedSub2.type = 'triangle'; pedSub2.frequency.value = ROOT * 1.5;
    const subLp = this.ac.createBiquadFilter(); subLp.type = 'lowpass'; subLp.frequency.value = 110;
    const subAmp = this.ac.createGain(); subAmp.gain.value = 0;
    pedSub1.connect(subLp); pedSub2.connect(subLp); subLp.connect(subAmp); subAmp.connect(this.plrGain);
    pedSub1.start(); pedSub2.start();

    this.thrust = { lp: mvLp, amp: mvAmp, glide, glideG, trem, tremD, subAmp, subLp };

    const susDef = [
      { g: 0.075, type: 'triangle' as OscillatorType },
      { g: 0.120, type: 'sine' as OscillatorType },
      { g: 0.055, type: 'triangle' as OscillatorType },
      { g: 0.035, type: 'sine' as OscillatorType }
    ];
    this.sus = susDef.map((def, i) => {
      const vg = this.ac!.createGain(); vg.gain.value = 0;
      const o1 = this.ac!.createOscillator(); o1.type = def.type;
      o1.frequency.value = modeFreq(i, 0, OCT[i]);
      const bp = this.ac!.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = VOWELS[i][0]; bp.Q.value = 2.6;
      const direct = this.ac!.createGain(); direct.gain.value = 0.5;
      o1.connect(bp); bp.connect(vg); o1.connect(direct); direct.connect(vg);
      vg.connect(this.plrGain!);
      const rs = this.ac!.createGain(); rs.gain.value = 0.2; vg.connect(rs); rs.connect(this.reverbIn!);
      o1.start();
      return { g: vg, o1, def };
    });
  }

  resume() {
    if (this.ac && this.ac.state === 'suspended') {
      this.ac.resume().catch(() => {});
    }
  }

  isAudioOn() {
    return !!this.ac && this.ac.state === 'running' && !this.muted;
  }

  clockNow() {
    return this.ac ? this.ac.currentTime : performance.now() / 1000;
  }

  playPata() {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = this.ac.currentTime;
    // Energy 0 (Red Suprematist Percussive Voice)
    this.voice({
      f: modeFreq(0, 0, 2),
      when: t0,
      dur: 0.35,
      e: 0,
      g: 0.35,
      gliss: -4,
      send: 0.25
    });
  }

  playPon() {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = this.ac.currentTime;
    // Energy 2 (Ochre/Gold Resonant Voice)
    this.voice({
      f: modeFreq(2, 4, 3),
      when: t0,
      dur: 0.45,
      e: 2,
      g: 0.4,
      gliss: 3,
      vib: 0.8,
      send: 0.35
    });
  }

  playComboFanfare() {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = this.ac.currentTime;
    // 4-voice Suprematist Phrase sweep across all 4 energies (0, 1, 2, 3)
    const phrase = [
      { e: 0, deg: 0, oct: 2, dur: 0.5, g: 0.32, gliss: 2 },
      { e: 1, deg: 2, oct: 2, dur: 0.55, g: 0.35, gliss: 3 },
      { e: 2, deg: 4, oct: 3, dur: 0.6, g: 0.38, gliss: 4 },
      { e: 3, deg: 7, oct: 3, dur: 0.8, g: 0.45, gliss: 6 }
    ];

    phrase.forEach((note, idx) => {
      this.voice({
        f: modeFreq(note.e, note.deg, note.oct),
        when: t0 + idx * 0.09,
        dur: note.dur,
        e: note.e,
        g: note.g,
        gliss: note.gliss,
        send: 0.4
      });
    });
  }

  voice(opt: VoiceOptions) {
    if (!this.isAudioOn() || !this.ac) return;
    const { f, when, dur, e } = opt;
    const g = opt.g, gliss = opt.gliss || 0, vib = opt.vib || 0, send = opt.send || 0.1;
    const t0 = Math.max(when, this.ac.currentTime + 0.003);
    const t1 = t0 + dur;

    const activeLevel = levelRegistry.getActiveConfig();
    const activeAudio = activeLevel?.audio;
    const driveAmount = activeAudio?.drive ? activeAudio.drive[e % activeAudio.drive.length] : DRIVE[e];

    let waveType: OscillatorType = 'sawtooth';
    let reverbWet = 0.16;
    let delayWet = send;

    if (activeLevel.id === 2) { // Neon Night Club (Synthwave Pulse Bass & Arp Leads)
      waveType = 'square';
      reverbWet = 0.30;
      delayWet = send * 1.3;
    } else if (activeLevel.id === 3) { // Enchanted Pastel Forest (Organic Soft Woodchimes & Marimba)
      waveType = e % 2 === 0 ? 'sine' : 'triangle';
      reverbWet = 0.45; // Lush Forest Echo
      delayWet = send * 0.8;
    } else if (activeLevel.id === 4) { // ASCII Aquarium Tank (Submerged Underwater Liquid Chiptune)
      waveType = e === 1 ? 'sine' : 'square';
      reverbWet = 0.50; // Deep Ocean Reverb
      delayWet = send * 1.6; // Liquid Delay Echo
    }

    const o1 = this.ac.createOscillator(); o1.type = waveType;
    o1.frequency.setValueAtTime(Math.max(f * 0.972, 20), t0);
    o1.frequency.exponentialRampToValueAtTime(f, t0 + Math.min(0.04, dur * 0.3));
    if (gliss) o1.frequency.exponentialRampToValueAtTime(Math.max(f * Math.pow(2, gliss / 12), 20), t1);

    if (vib) {
      const lfo = this.ac.createOscillator(); lfo.type = 'sine';
      lfo.frequency.setValueAtTime(3.4, t0);
      lfo.frequency.linearRampToValueAtTime(6.8, t1);
      const vd = this.ac.createGain();
      vd.gain.setValueAtTime(0, t0);
      vd.gain.linearRampToValueAtTime(9 * vib, t0 + dur * 0.5);
      lfo.connect(vd); vd.connect(o1.detune);
      lfo.start(t0); lfo.stop(t1 + 0.1);
    }

    const sh = this.ac.createWaveShaper(); sh.curve = driveCurve(driveAmount) as any;
    const F = VOWELS[e];
    const f1 = this.ac.createBiquadFilter(); f1.type = 'bandpass'; f1.Q.value = activeLevel.id === 3 ? 4 : 8;
    const f2 = this.ac.createBiquadFilter(); f2.type = 'bandpass'; f2.Q.value = activeLevel.id === 3 ? 5 : 11;
    f1.frequency.setValueAtTime(F[0], t0);
    f1.frequency.exponentialRampToValueAtTime(F[0] * 1.35, t1);
    f2.frequency.setValueAtTime(F[1] * 1.12, t0);
    f2.frequency.exponentialRampToValueAtTime(F[1] * 0.82, t1);
    const g2 = this.ac.createGain(); g2.gain.value = 0.7;

    // Sub-Bass fundamental bypass path (preserves 30-180 Hz for 10" subwoofer)
    const subLp = this.ac.createBiquadFilter(); subLp.type = 'lowpass'; subLp.frequency.value = 180;
    const subG = this.ac.createGain(); subG.gain.value = 0.65;

    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.007);
    amp.gain.exponentialRampToValueAtTime(0.0006, t1);

    o1.connect(sh);
    sh.connect(f1); f1.connect(amp);
    sh.connect(g2); g2.connect(f2); f2.connect(amp);
    sh.connect(subLp); subLp.connect(subG); subG.connect(amp);
    amp.connect(opt.out || this.sfxOut!);
    if (delayWet > 0.01) { const s = this.ac.createGain(); s.gain.value = delayWet; amp.connect(s); s.connect(this.delayIn!); }
    const rs = this.ac.createGain(); rs.gain.value = reverbWet; amp.connect(rs); rs.connect(this.reverbIn!);
    o1.start(t0); o1.stop(t1 + 0.12);
  }

  click(f: number, when: number, g: number) {
    if (!this.isAudioOn() || !this.ac || !this.noiseBuf) return;
    const t0 = Math.max(when, this.ac.currentTime + 0.003);
    const src = this.ac.createBufferSource(); src.buffer = this.noiseBuf;
    const bp = this.ac.createBiquadFilter(); bp.type = 'bandpass';
    bp.frequency.value = Math.min(f * 2.5, 5200); bp.Q.value = 13;
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.003);
    amp.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.06);
    src.connect(bp); bp.connect(amp); amp.connect(this.sfxOut!);
    src.start(t0, Math.random() * 1.5); src.stop(t0 + 0.08);
    const th = this.ac.createOscillator(); th.type = 'sine';
    th.frequency.setValueAtTime(Math.max(f * 0.5, 28), t0);
    th.frequency.exponentialRampToValueAtTime(Math.max(f * 0.25, 24), t0 + 0.07);
    const tg2 = this.ac.createGain();
    tg2.gain.setValueAtTime(0, t0);
    tg2.gain.linearRampToValueAtTime(g * 0.8, t0 + 0.004);
    tg2.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.09);
    th.connect(tg2); tg2.connect(this.sfxOut!);
    th.start(t0); th.stop(t0 + 0.1);
  }

  birdBurst(fBase: number, when: number, g: number) {
    if (!this.isAudioOn() || !this.ac) return;
    let t = Math.max(when, this.ac.currentTime + 0.003);
    const n = 3 + ((Math.random() * 4) | 0);
    let deg = 0;
    const m = MODES[3];
    for (let i = 0; i < n; i++) {
      const last = i === n - 1;
      deg += ((Math.random() * 5) | 0) - 2 + (last ? -3 : 1);
      const semis = m[((deg % m.length) + m.length) % m.length];
      const f = Math.min(fBase * Math.pow(2, semis / 12) * (1 + (i % 2) * 0.5), 6000);
      const dur = last ? 0.12 : 0.035 + Math.random() * 0.05;
      const o = this.ac.createOscillator(); o.type = 'triangle';
      o.frequency.setValueAtTime(f * 1.06, t);
      o.frequency.exponentialRampToValueAtTime(last ? f * 0.84 : f, t + dur);
      const bp = this.ac.createBiquadFilter(); bp.type = 'bandpass';
      bp.frequency.value = 2600; bp.Q.value = 1.6;
      const amp = this.ac.createGain();
      amp.gain.setValueAtTime(0, t);
      amp.gain.linearRampToValueAtTime(g, t + 0.005);
      amp.gain.exponentialRampToValueAtTime(0.0005, t + dur + 0.02);
      o.connect(bp); bp.connect(amp); amp.connect(this.sfxOut!);
      const s = this.ac.createGain(); s.gain.value = 0.25; amp.connect(s); s.connect(this.delayIn!);
      o.start(t); o.stop(t + dur + 0.05);
      t += dur + 0.02 + Math.random() * 0.05;
    }
  }

  playSubImpact(fBase: number = 73.4, dur: number = 0.35, g: number = 0.28) {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = this.ac.currentTime + 0.003;
    const t1 = t0 + dur;

    // Dual sub-bass drop oscillator tailored for 10" subwoofer room rumble (73Hz -> 36.7Hz)
    const sub1 = this.ac.createOscillator(); sub1.type = 'sine';
    sub1.frequency.setValueAtTime(fBase, t0);
    sub1.frequency.exponentialRampToValueAtTime(36.708, t1);

    const sub2 = this.ac.createOscillator(); sub2.type = 'triangle';
    sub2.frequency.setValueAtTime(fBase * 0.75, t0);
    sub2.frequency.exponentialRampToValueAtTime(27.5, t1);

    const lp = this.ac.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 140;

    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.01);
    amp.gain.exponentialRampToValueAtTime(0.0003, t1);

    sub1.connect(lp); sub2.connect(lp); lp.connect(amp); amp.connect(this.plrGain || this.bus!);
    sub1.start(t0); sub2.start(t0);
    sub1.stop(t1 + 0.05); sub2.stop(t1 + 0.05);
  }

  noiseBurst(when: number, g: number) {
    if (!this.isAudioOn() || !this.ac || !this.noiseBuf) return;
    const t0 = Math.max(when, this.ac.currentTime + 0.003);
    const src = this.ac.createBufferSource(); src.buffer = this.noiseBuf;
    const hp = this.ac.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 900;
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0005, t0 + 0.13);
    src.connect(hp); hp.connect(amp); amp.connect(this.sfxOut!);
    src.start(t0, Math.random()); src.stop(t0 + 0.16);

    // Complement noise burst with deep sub-bass impact for 10" subwoofer
    this.playSubImpact(90, 0.22, g * 1.1);
  }

  private _lastPickupTime = 0;

  playParticlePickup(e: number = 0, fill: number = 0.5) {
    if (!this.isAudioOn() || !this.ac) return;
    const now = this.ac.currentTime;
    // Rate-limit pickup sound triggers to max ~21 sounds/sec to protect Web Audio buffer from overload cutout
    if (now - this._lastPickupTime < 0.046) return;
    this._lastPickupTime = now;

    const t0 = now + 0.003;
    const f = Math.min(modeFreq(e % 4, ((fill * 7) | 0) % 7, OCT[e % 4] + 2), 4800);

    // Soft velvety sine core with gentle frequency modulation
    const osc = this.ac.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(f * 0.96, t0);
    osc.frequency.exponentialRampToValueAtTime(f * 1.04, t0 + 0.08);

    // Soft attack (12ms) - removes sharp transients/clicks and limits gain to 0.05
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(0.05, t0 + 0.012);
    amp.gain.exponentialRampToValueAtTime(0.0003, t0 + 0.22);

    // Airy bandpass filter for breathing spatial texture
    const filter = this.ac.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(2100, t0);
    filter.Q.value = 2.2;

    osc.connect(filter);
    filter.connect(amp);
    amp.connect(this.plrGain || this.bus!);

    // Warm Sub-Bass Sine Thud for 10" Subwoofer on Particle Pickup
    const subOsc = this.ac.createOscillator();
    subOsc.type = 'sine';
    subOsc.frequency.setValueAtTime(Math.max(45, f * 0.25), t0);
    subOsc.frequency.exponentialRampToValueAtTime(36.7, t0 + 0.12);
    const subAmp = this.ac.createGain();
    subAmp.gain.setValueAtTime(0, t0);
    subAmp.gain.linearRampToValueAtTime(0.07, t0 + 0.008);
    subAmp.gain.exponentialRampToValueAtTime(0.0002, t0 + 0.15);
    subOsc.connect(subAmp); subAmp.connect(this.plrGain || this.bus!);
    subOsc.start(t0); subOsc.stop(t0 + 0.16);

    // Soft spatial reverb send
    if (this.reverbIn) {
      const revSend = this.ac.createGain();
      revSend.gain.value = 0.18;
      amp.connect(revSend);
      revSend.connect(this.reverbIn);
    }

    osc.start(t0);
    osc.stop(t0 + 0.24);
  }

  chirp(e: number, fill: number) {
    this.playParticlePickup(e, fill);
  }

  bell(f: number, when: number, g: number, decay: number) {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = Math.max(when, this.ac.currentTime + 0.003);
    const dur = decay || 1.0;
    const o1 = this.ac.createOscillator(); o1.type = 'sine'; o1.frequency.value = f;
    const o2 = this.ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 2.76;
    const g2 = this.ac.createGain(); g2.gain.value = 0.2;
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.004);
    amp.gain.exponentialRampToValueAtTime(0.0004, t0 + dur);
    o1.connect(amp); o2.connect(g2); g2.connect(amp); amp.connect(this.sfxOut!);
    const rs = this.ac.createGain(); rs.gain.value = 0.22; amp.connect(rs); rs.connect(this.reverbIn!);
    const sd = this.ac.createGain(); sd.gain.value = 0.14; amp.connect(sd); sd.connect(this.delayIn!);
    o1.start(t0); o2.start(t0); o1.stop(t0 + dur + 0.1); o2.stop(t0 + dur + 0.1);
  }

  pluck(f: number, when: number, g: number) {
    if (!this.isAudioOn() || !this.ac) return;
    const t0 = Math.max(when, this.ac.currentTime + 0.003);
    const o1 = this.ac.createOscillator(); o1.type = 'triangle';
    o1.frequency.setValueAtTime(f * 1.012, t0);
    o1.frequency.exponentialRampToValueAtTime(f, t0 + 0.03);
    const o2 = this.ac.createOscillator(); o2.type = 'sine'; o2.frequency.value = f * 3.01;
    const g2 = this.ac.createGain(); g2.gain.value = 0.28;
    const amp = this.ac.createGain();
    amp.gain.setValueAtTime(0, t0);
    amp.gain.linearRampToValueAtTime(g, t0 + 0.002);
    amp.gain.exponentialRampToValueAtTime(0.0004, t0 + 0.26);
    o1.connect(amp); o2.connect(g2); g2.connect(amp); amp.connect(this.sfxOut!);
    const rs = this.ac.createGain(); rs.gain.value = 0.12; amp.connect(rs); rs.connect(this.reverbIn!);
    o1.start(t0); o2.start(t0); o1.stop(t0 + 0.32); o2.stop(t0 + 0.32);
  }

  duck(depth: number, hold: number) {
    if (!this.isAudioOn() || !this.ac || !this.bus) return;
    const t = this.ac.currentTime;
    this.bus.gain.cancelScheduledValues(t);
    this.bus.gain.setValueAtTime(this.bus.gain.value, t);
    this.bus.gain.linearRampToValueAtTime(depth, t + 0.015);
    this.bus.gain.setTargetAtTime(1, t + hold, 0.13);
  }

  toggleMute() {
    this.muted = !this.muted;
    if (this.masterMute && this.ac) {
      this.masterMute.gain.setTargetAtTime(this.muted ? 0 : 1, this.ac.currentTime, 0.05);
    }
  }

  setMasterVol(v: number) {
    this.uiMaster = v;
    if (this.masterVol && this.ac) this.masterVol.gain.setTargetAtTime(v, this.ac.currentTime, 0.03);
  }
  setObjVol(v: number) {
    this.uiObjVol = v;
    if (this.objGain && this.ac) this.objGain.gain.setTargetAtTime(v, this.ac.currentTime, 0.03);
  }
  setPlrVol(v: number) {
    this.uiPlrVol = v;
    if (this.plrGain && this.ac) this.plrGain.gain.setTargetAtTime(v, this.ac.currentTime, 0.03);
  }

  // освобождает AudioContext при размонтировании (иначе он продолжает жить
  // в фоне после ухода со страницы игры — и StrictMode-ремаунт, и обычная
  // навигация Меню↔Игра иначе оставляют висящий контекст)
  updatePlayerAudio(slots: any[], dt: number, t: number) {
    if (!this.isAudioOn() || !this.ac) return;

    const activeSlots = slots.filter(s => s && s.active);
    if (activeSlots.length === 0) return;

    const isAnyCoop = activeSlots.length > 1;

    // 32-step polyrhythmic scale matrices per player slot (Red, Black, Gold, Blue)
    // Transposed down to octaves 0 (D1 = 36.7Hz sub-bass) and 1 (D2 = 73.4Hz low-bass) for 10" subwoofer + 8" monitors
    const scaleMatrices: Record<number, { degrees: number[]; octaves: number[]; accents: number[] }> = {
      1: { // Red (Energy 0 - Sub-Bass Anchor & Low-Mid Pulse)
        degrees: [0, 2, 4, 7, 0, 5, 9, 12,  2, 4, 7, 11, 4, 7, 12, 14,  0, 3, 5, 8, 3, 7, 10, 12,  5, 7, 12, 15, 7, 10, 14, 12],
        octaves: [0, 1, 0, 2, 1, 0, 2, 3,  0, 1, 2, 1, 0, 2, 1, 3,  0, 1, 0, 2, 1, 1, 2, 3,  1, 2, 1, 3, 2, 1, 2, 3],
        accents: [1, 0, 0, 1, 0, 1, 0, 1,  0, 1, 0, 1, 1, 0, 1, 0,  1, 0, 0, 1, 0, 1, 0, 1,  1, 1, 0, 1, 0, 1, 1, 0]
      },
      2: { // Black (Energy 1 - Heavy Sub-Percussion & Metallic Click)
        degrees: [0, 5, 2, 7, 0, 9, 5, 12,  0, 4, 7, 11, 2, 5, 9, 14,  0, 7, 4, 9, 2, 11, 7, 12,  0, 5, 9, 12, 4, 7, 11, 14],
        octaves: [0, 1, 1, 2, 0, 2, 1, 3,  0, 1, 2, 2, 1, 2, 3, 3,  0, 1, 2, 1, 1, 2, 2, 3,  1, 2, 2, 3, 2, 3, 3, 4],
        accents: [1, 0, 1, 0, 1, 0, 1, 1,  0, 1, 0, 1, 0, 1, 1, 0,  1, 0, 1, 0, 1, 0, 1, 1,  1, 0, 1, 1, 0, 1, 0, 1]
      },
      3: { // Gold (Energy 2 - Resonant Low-Mid Body & Chime)
        degrees: [0, 4, 7, 11, 14, 11, 7, 4,  2, 5, 9, 12, 16, 12, 9, 5,  0, 3, 7, 10, 14, 10, 7, 3,  2, 7, 11, 14, 17, 14, 11, 7],
        octaves: [1, 1, 2, 2, 3, 2, 2, 1,  1, 2, 2, 3, 3, 3, 2, 2,  1, 1, 2, 2, 3, 2, 2, 1,  2, 2, 3, 3, 4, 3, 3, 2],
        accents: [1, 0, 0, 1, 1, 0, 0, 1,  0, 1, 1, 0, 1, 0, 1, 0,  1, 0, 0, 1, 1, 0, 0, 1,  1, 1, 0, 1, 1, 0, 1, 0]
      },
      4: { // Blue (Energy 3 - Full Spectrum Plucked Synth)
        degrees: [0, 2, 5, 7, 9, 12, 14, 16,  5, 7, 9, 12, 14, 16, 19, 16,  0, 4, 7, 9, 12, 14, 17, 14,  2, 5, 9, 12, 16, 14, 12, 7],
        octaves: [1, 2, 2, 3, 3, 4, 4, 5,  2, 3, 3, 4, 4, 5, 5, 4,  1, 2, 3, 3, 4, 4, 5, 4,  2, 3, 4, 4, 5, 4, 3, 2],
        accents: [0, 1, 0, 1, 0, 1, 1, 0,  1, 0, 1, 0, 1, 1, 0, 1,  0, 1, 0, 1, 0, 1, 1, 0,  1, 0, 1, 1, 1, 0, 1, 0]
      }
    };

    for (const slot of activeSlots) {
      const speed = Math.hypot(slot.player?.vx || 0, slot.player?.vy || 0);
      const isBoosting = slot.boostTimer > 0;
      const isMoving = speed > 25 || isBoosting;

      // Pulse interval: modulated by breathing rhythm ("замедляясь и ускоряясь")
      const breathFactor = 1.0 + 0.38 * Math.cos(t * 0.35 + slot.num * 0.8);
      const baseStep = isMoving ? (isBoosting ? 0.08 : Math.max(0.10, 0.24 - (speed / 520) * 0.14)) : 0.42;
      const stepDur = Math.max(0.07, baseStep * breathFactor);

      if (!slot._audioNextStep) slot._audioNextStep = t + 0.05 * slot.num;

      if (t >= slot._audioNextStep) {
        slot._audioNextStep = t + stepDur;
        // Expanded to 32-step polyrhythmic cycle!
        slot._audioStepIdx = ((slot._audioStepIdx || 0) + 1) % 32;
        slot._seqStep = slot._audioStepIdx; // Sequencer active step for orbit renderer
        const step = slot._audioStepIdx;

        const pNum = ((slot.num - 1) % 4) + 1;
        const matrix = scaleMatrices[pNum] || scaleMatrices[1];
        const deg = matrix.degrees[step % 32];
        const oct = isMoving ? matrix.octaves[step % 32] : (matrix.octaves[step % 32] - 1);
        const isAccent = matrix.accents[step % 32] === 1;

        const baseEnergy = (slot.num - 1) % 4;
        const freq = modeFreq(baseEnergy, deg, Math.max(0, oct));

        const gain = isBoosting ? 0.095 : (0.025 + Math.min(speed / 520, 1.0) * 0.045);

        if (isMoving) {
          // Dynamic active 32-step rhythm per player slot!
          if (pNum === 1) {
            // Player 1 (Red): Resonant FM sub-bass pulse + glissando & bird accents
            this.voice({
              f: freq * 0.75,
              when: this.ac.currentTime,
              dur: isBoosting ? 0.22 : (isAccent ? 0.18 : 0.12),
              e: 0,
              g: gain * (isAccent ? 1.4 : 1.1),
              gliss: isBoosting ? 4 : (isAccent ? 2 : -2),
              vib: isAccent ? 0.8 : 0.4,
              send: 0.2
            });
            if (step === 0 || step === 16) {
              this.birdBurst(freq * 1.5, this.ac.currentTime + 0.03, gain * 0.9);
            }
          } else if (pNum === 2) {
            // Player 2 (Black): Metallic percussive click + bird burst on accents
            this.click(freq * 1.8, this.ac.currentTime, gain * (isAccent ? 1.5 : 1.1));
            if (isAccent || step % 8 === 0) {
              this.birdBurst(freq * 1.2, this.ac.currentTime + 0.02, gain * 0.85);
            }
          } else if (pNum === 3) {
            // Player 3 (Gold): Shimmering FM bell & harmonic overtone chime
            this.bell(freq * 1.25, this.ac.currentTime, gain * (isAccent ? 1.3 : 1.0), isBoosting ? 0.5 : (isAccent ? 0.38 : 0.22));
          } else {
            // Player 4 (Blue): Plucked liquid synth & noise chirp
            this.pluck(freq, this.ac.currentTime, gain * (isAccent ? 1.3 : 1.0));
            if (step % 2 === 1) {
              this.chirp(3, step / 32);
            }
          }
        } else {
          // Calm, breathing, non-intrusive ambient idle rhythm on 16/32 steps
          if (step % 8 === 0) {
            const idleGain = 0.015;
            if (pNum === 1) {
              this.pluck(freq * 0.5, this.ac.currentTime, idleGain);
            } else if (pNum === 2) {
              this.click(freq * 0.8, this.ac.currentTime, idleGain * 0.8);
            } else if (pNum === 3) {
              this.bell(freq, this.ac.currentTime, idleGain * 0.9, 0.3);
            } else {
              this.chirp(baseEnergy, 0.2);
            }
          }
        }

        // Tether Fusion Harmonic Chord (when 2+ players are connected)
        if (isAnyCoop && step % 16 === 0) {
          const fusionFreq = modeFreq(0, 7, 3);
          this.bell(fusionFreq, this.ac.currentTime + 0.05, 0.018, 0.6);
        }
      }
    }
  }

  dispose() {
    if (this.ac) {
      this.ac.close().catch(() => {});
      this.ac = null;
    }
  }
}

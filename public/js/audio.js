// Sound for J2ME games: a small MIDI synthesizer, sampled audio (WAV/MP3/OGG),
// MIDP tone sequences and Nokia OTA ringtones, all on top of WebAudio.

const OTT_TEMPO = [25, 28, 31, 35, 40, 45, 50, 56, 63, 70, 80, 90, 100, 112, 125, 140, 160, 180, 200, 225, 250, 285, 320, 355, 400, 450, 500, 565, 635, 715, 800, 900];
const noteFreq = n => 440 * Math.pow(2, (n - 69) / 12);

function str(b, i, n) { let s = ''; for (let k = 0; k < n && i + k < b.length; k++) s += String.fromCharCode(b[i + k]); return s; }

function sniff(b, type) {
  const t = (type || '').toLowerCase();
  if (!b) return 'tone';
  if (t.includes('x-freq-tone')) return 'freq';
  if (t.includes('nokia-ott')) return 'ott';
  if (str(b, 0, 4) === 'MThd') return 'midi';
  if (str(b, 0, 4) === 'RIFF' || str(b, 0, 3) === 'ID3' || str(b, 0, 4) === 'OggS' || (b[0] === 0xff && (b[1] & 0xe0) === 0xe0)) return 'sampled';
  if (str(b, 0, 5) === '#!AMR') return 'none';
  if (t.includes('tone') || (b[0] === 0xfe && b[1] === 1)) return 'tone';
  if (t.includes('midi') || t.includes('mid')) return 'midi';
  if (t.includes('wav') || t.includes('mpeg') || t.includes('mp3') || t.includes('ogg') || t.includes('aac')) return 'sampled';
  return 'none';
}

// ------------------------------------------------------------------ MIDI
export function parseMidi(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (str(b, 0, 4) !== 'MThd') throw new Error('not midi');
  const ntracks = dv.getUint16(10);
  const division = dv.getUint16(12);
  let p = 8 + dv.getUint32(4);
  const events = [];
  for (let tr = 0; tr < ntracks && p + 8 <= b.length; tr++) {
    if (str(b, p, 4) !== 'MTrk') break;
    const len = dv.getUint32(p + 4);
    let q = p + 8;
    const end = Math.min(b.length, q + len);
    let tick = 0, status = 0, order = 0;
    const vlq = () => { let v = 0, c; do { c = b[q++]; v = (v << 7) | (c & 0x7f); } while (c & 0x80 && q < end); return v; };
    while (q < end) {
      tick += vlq();
      let s = b[q];
      if (s & 0x80) { q++; if (s < 0xf0) status = s; } else s = status;
      if (s === 0xff) {
        const type = b[q++]; const l = vlq();
        if (type === 0x51 && l === 3) events.push({ tick, order: order++, type: 'tempo', v: (b[q] << 16) | (b[q + 1] << 8) | b[q + 2] });
        if (type === 0x2f) { q += l; break; }
        q += l;
      } else if (s === 0xf0 || s === 0xf7) {
        q += vlq();
      } else {
        const hi = s & 0xf0, ch = s & 15;
        const d1 = b[q++];
        const d2 = (hi === 0xc0 || hi === 0xd0) ? 0 : b[q++];
        if (hi === 0x90 && d2 > 0) events.push({ tick, order: order++, type: 'on', ch, n: d1, v: d2 });
        else if (hi === 0x80 || hi === 0x90) events.push({ tick, order: order++, type: 'off', ch, n: d1 });
        else if (hi === 0xc0) events.push({ tick, order: order++, type: 'prog', ch, v: d1 });
        else if (hi === 0xb0 && d1 === 7) events.push({ tick, order: order++, type: 'vol', ch, v: d2 });
      }
    }
    p = end;
  }
  events.sort((a, b2) => a.tick - b2.tick || (a.type === 'off' ? -1 : 0) - (b2.type === 'off' ? -1 : 0));
  const tpq = division & 0x8000 ? 96 : division || 96;
  let tempo = 500000, lastTick = 0, time = 0;
  const prog = new Array(16).fill(0), vol = new Array(16).fill(100);
  const open = new Map();
  const notes = [];
  for (const e of events) {
    time += (e.tick - lastTick) * tempo / tpq / 1e6;
    lastTick = e.tick;
    switch (e.type) {
      case 'tempo': tempo = e.v || 500000; break;
      case 'prog': prog[e.ch] = e.v; break;
      case 'vol': vol[e.ch] = e.v; break;
      case 'on': {
        const k = e.ch * 128 + e.n;
        if (open.has(k)) { const o = open.get(k); o.d = Math.max(0.02, time - o.t); }
        const note = { t: time, d: 0.3, n: e.n, v: (e.v / 127) * (vol[e.ch] / 127), ch: e.ch, prog: prog[e.ch] };
        open.set(k, note);
        notes.push(note);
        break;
      }
      case 'off': {
        const k = e.ch * 128 + e.n;
        const o = open.get(k);
        if (o) { o.d = Math.max(0.02, time - o.t); open.delete(k); }
        break;
      }
    }
  }
  for (const o of open.values()) o.d = Math.max(0.05, time - o.t);
  let duration = 0;
  for (const nt of notes) duration = Math.max(duration, nt.t + nt.d);
  return { notes, duration: Math.max(duration, time) };
}

// ------------------------------------------------------- MIDP tone sequence
export function parseToneSequence(b) {
  const s = Int8Array.from(b);
  let i = 0, tempo = 30, res = 64;
  const blocks = new Map();
  const notes = [];
  let time = 0, volume = 1;
  if (s[i] === -2) i += 2; // VERSION
  if (s[i] === -3) { tempo = s[i + 1] & 0xff; i += 2; }
  if (s[i] === -4) { res = s[i + 1] & 0xff; i += 2; }
  const unit = () => 240 / (tempo * 4) / res;
  while (s[i] === -5) { // BLOCK_START
    const id = s[i + 1]; i += 2;
    const start = i;
    while (i < s.length && !(s[i] === -6 && s[i + 1] === id)) i += 2;
    blocks.set(id, [start, i]);
    i += 2;
  }
  const play = (from, to, depth) => {
    for (let k = from; k < to; k += 2) {
      const a = s[k], d = s[k + 1] & 0xff;
      if (a >= 0) { const dur = d * unit(); notes.push({ t: time, d: dur, n: a, v: volume, ch: 0, prog: 80 }); time += dur; }
      else if (a === -1) time += d * unit();
      else if (a === -7) { const bl = blocks.get(s[k + 1]); if (bl && depth < 8) play(bl[0], bl[1], depth + 1); }
      else if (a === -8) volume = Math.min(1, d / 100);
      else if (a === -9) { const cnt = d; const nn = s[k + 2], dd = s[k + 3] & 0xff; k += 2;
        for (let r = 0; r < cnt; r++) { const dur = dd * unit(); if (nn >= 0) notes.push({ t: time, d: dur, n: nn, v: volume, ch: 0, prog: 80 }); time += dur; } }
      else if (a === -3) tempo = d;
    }
  };
  play(i, s.length, 0);
  return { notes, duration: time };
}

// ------------------------------------------------------ Nokia OTA ringtone
export function parseOtt(b) {
  let bit = 0;
  const read = (n) => { let v = 0; for (let k = 0; k < n; k++) { const byte = b[bit >> 3] || 0; v = (v << 1) | ((byte >> (7 - (bit & 7))) & 1); bit++; } return v; };
  const align = () => { bit = (bit + 7) & ~7; };
  const notes = [];
  let time = 0;
  const cmds = read(8);
  for (let c = 0; c < cmds && (bit >> 3) < b.length; c++) {
    const cmd = read(7);
    if (cmd === 0x25 || cmd === 0x22) { align(); continue; }
    if (cmd !== 0x1d) break;
    const songType = read(3);
    if (songType === 1) { const len = read(4); for (let k = 0; k < len; k++) read(8); }
    const patterns = read(8);
    let scale = 1, tempo = 63, vol = 1;
    for (let pt = 0; pt < patterns && (bit >> 3) < b.length; pt++) {
      read(3); read(2);
      const loop = read(4);
      const count = read(8);
      const instr = [];
      for (let k = 0; k < count && (bit >> 3) < b.length; k++) {
        const id = read(3);
        if (id === 1) instr.push({ type: 'n', note: read(4), dur: read(3), spec: read(2) });
        else if (id === 2) instr.push({ type: 's', v: read(2) });
        else if (id === 3) read(2);
        else if (id === 4) instr.push({ type: 't', v: read(5) });
        else if (id === 5) instr.push({ type: 'v', v: read(4) });
        else break;
      }
      const reps = Math.min(loop === 15 ? 1 : loop + 1, 4);
      for (let r = 0; r < reps; r++) {
        for (const ins of instr) {
          if (ins.type === 's') scale = ins.v;
          else if (ins.type === 't') tempo = OTT_TEMPO[ins.v];
          else if (ins.type === 'v') vol = ins.v / 15;
          else {
            let d = (4 / Math.pow(2, ins.dur)) * 60 / tempo;
            d *= [1, 1.5, 1.75, 2 / 3][ins.spec];
            if (ins.note > 0 && ins.note <= 12) {
              const midi = 57 + 12 * scale + (ins.note - 10);
              notes.push({ t: time, d: d * 0.95, n: midi, v: vol || 0.7, ch: 0, prog: 80 });
            }
            time += d;
          }
        }
      }
    }
    break;
  }
  return { notes, duration: time };
}

// --------------------------------------------------------------- engine
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.players = new Map();
    this.nextId = 1;
    this.muted = false;
    this.noise = null;
  }

  ensure() {
    if (!this.ctx) {
      const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.8;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    return this.ctx;
  }
  unlock() { this.ensure(); }
  suspend() { if (this.ctx && this.ctx.state === 'running') this.ctx.suspend().catch(() => {}); }
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); }
  setMuted(m) {
    this.muted = m;
    if (this.master) this.master.gain.value = m ? 0 : 0.8;
  }

  create(bytes, type) {
    const id = this.nextId++;
    const kind = sniff(bytes, type);
    const p = { id, kind, bytes, volume: 1, playing: false, song: null, buffer: null, decoding: null, gain: null, nodes: [], timer: null, startedAt: 0, onEnd: null };
    try {
      if (kind === 'midi') p.song = parseMidi(bytes);
      else if (kind === 'tone' && bytes) p.song = parseToneSequence(bytes);
      else if (kind === 'ott') p.song = parseOtt(bytes);
      else if (kind === 'freq') {
        const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const f = dv.getInt32(4), d = dv.getInt32(8) / 1000;
        p.song = { notes: [{ t: 0, d, f, v: 0.8, ch: 0, prog: 80 }], duration: d };
      }
    } catch (e) {
      console.warn('audio: cannot parse', kind, e);
      p.kind = 'none';
    }
    this.players.set(id, p);
    return id;
  }

  setToneSequence(id, bytes) {
    const p = this.players.get(id);
    if (!p) return;
    try { p.song = parseToneSequence(bytes); p.kind = 'tone'; } catch (e) { p.song = null; }
  }

  duration(id) {
    const p = this.players.get(id);
    if (!p) return -1;
    if (p.song) return p.song.duration;
    if (p.buffer) return p.buffer.duration;
    return -1;
  }

  time(id) {
    const p = this.players.get(id);
    if (!p || !p.playing || !this.ctx) return 0;
    const d = this.duration(id);
    const t = Math.max(0, this.ctx.currentTime - p.startedAt);
    return d > 0 ? t % d : t;
  }

  volume(id, v) {
    const p = this.players.get(id);
    if (!p) return;
    p.volume = v / 100;
    if (p.gain) p.gain.gain.value = p.volume;
  }

  start(id, loops, onEnd) {
    const p = this.players.get(id);
    if (!p) return;
    this.stop(id);
    const ctx = this.ensure();
    p.onEnd = onEnd;
    p.loopsLeft = loops === -1 ? Infinity : Math.max(1, loops);
    p.playing = true;
    if (!ctx || p.kind === 'none' || (p.kind !== 'sampled' && !p.song)) {
      p.timer = setTimeout(() => this.finish(p), 300);
      return;
    }
    p.gain = ctx.createGain();
    p.gain.gain.value = p.volume;
    p.gain.connect(this.master);
    if (p.kind === 'sampled') this.startSampled(p);
    else this.startSong(p, ctx.currentTime + 0.03);
  }

  finish(p) {
    p.playing = false;
    this.cleanup(p);
    if (p.onEnd) p.onEnd();
  }

  cleanup(p) {
    if (p.timer) { clearTimeout(p.timer); clearInterval(p.timer); p.timer = null; }
    for (const n of p.nodes) { try { n.stop(); } catch (e) { /* already stopped */ } try { n.disconnect(); } catch (e) { /* ignore */ } }
    p.nodes = [];
    if (p.gain) { try { p.gain.disconnect(); } catch (e) { /* ignore */ } p.gain = null; }
  }

  stop(id) {
    const p = this.players.get(id);
    if (!p) return;
    p.playing = false;
    this.cleanup(p);
  }

  close(id) { this.stop(id); this.players.delete(id); }

  startSampled(p) {
    const ctx = this.ctx;
    const go = () => {
      if (!p.playing) return;
      if (!p.buffer) { this.finish(p); return; }
      const src = ctx.createBufferSource();
      src.buffer = p.buffer;
      src.connect(p.gain);
      if (p.loopsLeft === Infinity) src.loop = true;
      src.onended = () => {
        if (!p.playing) return;
        p.nodes = p.nodes.filter(n => n !== src);
        if (--p.loopsLeft > 0) go(); else this.finish(p);
      };
      p.startedAt = ctx.currentTime;
      src.start();
      p.nodes.push(src);
    };
    if (p.buffer) go();
    else {
      if (!p.decoding) {
        const copy = p.bytes.slice().buffer;
        p.decoding = new Promise(res => ctx.decodeAudioData(copy, b => res(b), () => res(null))).then(b => { p.buffer = b; });
      }
      p.decoding.then(go);
    }
  }

  startSong(p, at) {
    const ctx = this.ctx;
    const song = p.song;
    let idx = 0, base = at;
    p.startedAt = at;
    const schedule = () => {
      if (!p.playing) return;
      const horizon = ctx.currentTime + 0.4;
      while (idx < song.notes.length && base + song.notes[idx].t < horizon) {
        this.voice(p, song.notes[idx], base + song.notes[idx].t);
        idx++;
      }
      if (idx >= song.notes.length) {
        const end = base + song.duration;
        if (ctx.currentTime >= end - 0.05) {
          if (--p.loopsLeft > 0 && song.duration > 0.05) { base = end; idx = 0; }
          else { clearInterval(p.timer); p.timer = null; this.finish(p); return; }
        }
      }
      if (p.nodes.length > 64) p.nodes = p.nodes.slice(-64);
    };
    schedule();
    p.timer = setInterval(schedule, 60);
  }

  voice(p, nt, when) {
    const ctx = this.ctx;
    const dur = Math.max(0.03, nt.d);
    const g = ctx.createGain();
    g.connect(p.gain);
    if (nt.ch === 9) {
      if (!this.noise) {
        const len = ctx.sampleRate * 0.3;
        this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
        const d = this.noise.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      }
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const isKick = nt.n <= 36;
      const f = ctx.createBiquadFilter();
      f.type = isKick ? 'lowpass' : 'highpass';
      f.frequency.value = isKick ? 200 : 3000 + (nt.n - 35) * 60;
      src.connect(f); f.connect(g);
      const len = isKick ? 0.15 : 0.07;
      g.gain.setValueAtTime(0.25 * nt.v, when);
      g.gain.exponentialRampToValueAtTime(0.001, when + len);
      src.start(when);
      src.stop(when + len + 0.02);
      p.nodes.push(src);
      return;
    }
    const osc = ctx.createOscillator();
    const pr = nt.prog | 0;
    osc.type = (pr >= 32 && pr < 40) ? 'triangle' : (pr >= 40 && pr < 56) ? 'sawtooth' : (pr < 8) ? 'triangle' : 'square';
    osc.frequency.value = nt.f || noteFreq(nt.n);
    osc.connect(g);
    const peak = (osc.type === 'square' || osc.type === 'sawtooth' ? 0.07 : 0.14) * nt.v;
    g.gain.setValueAtTime(0, when);
    g.gain.linearRampToValueAtTime(peak, when + 0.006);
    g.gain.setValueAtTime(peak, when + Math.max(0.006, dur - 0.025));
    g.gain.linearRampToValueAtTime(0, when + dur);
    osc.start(when);
    osc.stop(when + dur + 0.01);
    p.nodes.push(osc);
  }

  playTone(note, durMs, vol) {
    const ctx = this.ensure();
    if (!ctx) return;
    const tmp = { gain: ctx.createGain(), nodes: [] };
    tmp.gain.gain.value = Math.max(0, Math.min(100, vol)) / 100;
    tmp.gain.connect(this.master);
    this.voice(tmp, { n: note, d: durMs / 1000, v: 1, ch: 0, prog: 80 }, ctx.currentTime + 0.01);
    setTimeout(() => { try { tmp.gain.disconnect(); } catch (e) { /* ignore */ } }, durMs + 200);
  }

  stopAll() { for (const id of [...this.players.keys()]) this.close(id); }
}

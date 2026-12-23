// Finds out, while the game runs, what it really answers: touches, arrow keys or only the number keys.
// Many games made for key phones contain touch code that does nothing. A touch is first given to the game;
// when the picture does not react, the same touch is repeated as a key. After a few such cases the
// whole game is played with gestures (touch -> keys), or, when touches do work, the keys are left alone.
const DIGIT = { [-1]: 50, [-2]: 56, [-3]: 52, [-4]: 54, [-5]: 53 }; // arrows and OK as 2 8 4 6 5
const W = 24, H = 32;
const MIN = 0.004;    // smallest change of the picture that counts
const WAIT = 500, STEP = 100; // ms a game gets to react

// canvas: the visible screen; sendKey(code): press and release a key; screen(): what the game shows now (Canvas, List...)
export class InputJudge {
  constructor(canvas, sendKey, screen) {
    this.canvas = canvas;
    this.screen = screen;
    this.sendKey = sendKey;
    this.score = 0;       // > 0: touches work, < 0: only keys work
    this.idleTaps = 0;    // touches in a row without any reaction
    this.digits = false;  // true: the game knows only the number keys
    this.deadKeys = 0;    // arrow/OK presses in a row without any reaction
    this.digitHits = 0;   // ... that worked as a number
    this.arrowHits = 0;   // presses that did work: after a few of them there is nothing left to find out
    this.diffs = [];      // how much the picture changed by itself lately
    this.own = [];        // pictures that came and went without a touch
    this.stopped = false;
    const c = document.createElement('canvas');
    c.width = W; c.height = H;
    this.ctx = c.getContext('2d', { willReadFrequently: true });
    this.last = null;
    this.busy = 0;
    this.timer = setInterval(() => this.watch(), 300);
  }

  stop() { this.stopped = true; clearInterval(this.timer); }
  get keysOnly() { return this.score <= -2; }
  get trusted() { return this.score >= 2; }

  sample() {
    this.ctx.drawImage(this.canvas, 0, 0, W, H);
    return this.ctx.getImageData(0, 0, W, H).data;
  }
  // part of the picture (0..1) that differs
  static diff(a, b) {
    let n = 0;
    for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) + Math.abs(a[i + 2] - b[i + 2]) > 24) n++;
    return n / (W * H);
  }

  // Usual change of an untouched picture (blinking text, moving background). The largest value is left out:
  // that is one switch to another screen, not an animation.
  get motion() { return [...this.diffs].sort((a, b) => b - a)[1] || 0; }

  watch() {
    if (this.busy || document.hidden) { this.last = null; return; }
    const s = this.sample();
    if (this.last) {
      const d = InputJudge.diff(this.last, s);
      this.diffs.push(d);
      if (this.diffs.length > 10) this.diffs.shift();
      if (d > MIN) { this.own.push(this.last, s); if (this.own.length > 12) this.own.splice(0, 2); }
    }
    this.last = s;
  }

  // resolves to true as soon as the picture changes more than it does by itself
  async reacts(before) {
    const limit = Math.max(MIN, this.motion * 1.5), screen = this.screen();
    for (let t = 0; t < WAIT; t += STEP) {
      await new Promise(r => setTimeout(r, STEP));
      if (this.stopped) return true;
      if (this.screen() !== screen) return true;
      const s = this.sample();
      // a blinking text also changes the picture, but into one that was already there
      if (InputJudge.diff(before, s) > limit && !this.own.some(o => InputJudge.diff(o, s) <= MIN / 2)) return true;
    }
    return false;
  }

  begin() { return this.sample(); }

  // the key to send to the game for a pressed key
  map(code) { return this.digits ? DIGIT[code] || code : code; }

  // A key was pressed and released. Some games ignore the arrows and want 2 4 6 8 5 instead: when the
  // arrows keep doing nothing, try the number; when that works twice, use numbers from then on.
  async keyDone(before, code) {
    if (this.busy || this.digits || this.arrowHits >= 4 || !DIGIT[code] || this.motion > 0.1) return;
    const turn = ++this.busy;
    try {
      if (await this.reacts(before)) { this.arrowHits++; this.deadKeys = this.digitHits = 0; return; }
      if (turn !== this.busy || ++this.deadKeys < 2) return;
      const s = this.sample();
      this.sendKey(DIGIT[code]);
      if (await this.reacts(s) && !this.stopped && ++this.digitHits >= 2) this.digits = true;
    } finally { if (turn === this.busy) { this.busy = 0; this.last = null; } }
  }

  // The game got a whole touch. `before` = begin() at its start, `key` = the same touch as a key (0 = none).
  async end(before, key) {
    const turn = ++this.busy;
    try {
      if (await this.reacts(before)) {
        this.idleTaps = 0;
        this.score = Math.min(2, this.score + 1);
        return;
      }
      if (turn !== this.busy) return; // another touch followed: judge that one
      if (!key || this.stopped) return;
      // in a moving 3D scene a reaction cannot be seen: do not press keys in a game that did answer touches
      if (this.score > 0 && this.motion > 0.1) return;
      // a game that answered before may simply have nothing at this place; doubt it only when that repeats
      if (this.trusted && ++this.idleTaps < 2) return;
      const s = this.sample();
      this.sendKey(key);
      if (await this.reacts(s) && !this.stopped) this.score = this.score > 0 ? 0 : this.score - 1;
    } finally { if (turn === this.busy) { this.busy = 0; this.last = null; } }
  }
}

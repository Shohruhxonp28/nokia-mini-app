// How the phone is held, for games that steer with the accelerometer.
// Sources, best first: the browser's motion events, Telegram's own accelerometer, held arrow keys.
const G = 9.81;
const IOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

export class Tilt {
  // keys(): [x, y] of the held arrow keys, each -1, 0 or 1
  constructor(keys) {
    this.keys = keys;
    this.real = null;    // last measured [x, y, z]
    this.time = 0;
    this.lean = [0, 0];  // smoothed key steering
    this.stops = [];
  }

  start() {
    if (this.stops.length) return;
    const onMotion = (e) => {
      const a = e.accelerationIncludingGravity;
      if (!a || a.x === null || a.y === null) return;
      const k = IOS ? -1 : 1; // iPhones report the opposite sign
      this.set(a.x * k, a.y * k, a.z * k);
    };
    window.addEventListener('devicemotion', onMotion);
    this.stops.push(() => window.removeEventListener('devicemotion', onMotion));
    // iPhones ask for permission, and only in answer to a touch
    const D = window.DeviceMotionEvent;
    if (D && D.requestPermission) {
      const ask = () => { window.removeEventListener('touchend', ask, true); D.requestPermission().catch(() => {}); };
      window.addEventListener('touchend', ask, true);
      this.stops.push(() => window.removeEventListener('touchend', ask, true));
    }
    const tg = window.Telegram && window.Telegram.WebApp;
    if (tg && tg.Accelerometer && tg.initData && tg.isVersionAtLeast('8.0')) {
      const timer = setTimeout(() => {
        if (this.real) return;
        const on = () => { const a = tg.Accelerometer; this.set(a.x, a.y, a.z); };
        try {
          tg.onEvent('accelerometerChanged', on);
          tg.Accelerometer.start({ refresh_rate: 40 });
          this.stops.push(() => { tg.offEvent('accelerometerChanged', on); try { tg.Accelerometer.stop(); } catch (e) { /* ignore */ } });
        } catch (e) { /* not on this device */ }
      }, 1500);
      this.stops.push(() => clearTimeout(timer));
    }
  }

  stop() { for (const f of this.stops) f(); this.stops = []; }

  set(x, y, z) { this.real = [x, y, z]; this.time = performance.now(); }

  read() {
    const [kx, ky] = this.keys();
    const base = this.real && performance.now() - this.time < 1000 ? this.real : [0, G * 0.7, G * 0.7];
    this.lean[0] += (kx - this.lean[0]) * 0.35;
    this.lean[1] += (ky - this.lean[1]) * 0.35;
    return [base[0] - this.lean[0] * 5, base[1] + this.lean[1] * 4, base[2]];
  }
}

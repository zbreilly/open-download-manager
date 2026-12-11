// Cherry blossom petals drifting over the window (a colour profile's `sakuraPetals`).
//
// A fixed canvas over the window's content and under its menus and dialogs;
// it never takes the pointer. Petals in three depths fall and sway in a
// slow breeze and tumble as they go. It runs at ~24 frames a second, stops
// while the window is hidden, and draws one still frame when the system
// asks for reduced motion.

const PALETTE: [string, string][] = [
  ['#FCE8F0', '#E89BB5'],
  ['#F7D6E3', '#DF8AA8'],
  ['#F3C7D8', '#CC7696'],
  ['#FAE2EB', '#E6A4BC'],
];
const FRAME_MS = 42;

interface Petal {
  x: number; y: number; size: number; tier: 0 | 1 | 2;
  vx: number; vy: number; swayAmp: number; swayFreq: number; phase: number;
  rot: number; rotSpeed: number; flutter: number; flutterSpeed: number;
  alpha: number; light: string; dark: string;
}

function spawn(w: number, h: number, anywhere: boolean): Petal {
  const roll = Math.random();
  const tier = roll < 0.38 ? 0 : roll < 0.8 ? 1 : 2;
  const pick = <T,>(a: T, b: T, c: T) => (tier === 0 ? a : tier === 1 ? b : c);
  const [light, dark] = PALETTE[(Math.random() * PALETTE.length) | 0];
  return {
    x: anywhere ? Math.random() * (w + 140) - 70 : Math.random() * (w + 220) - 160,
    y: anywhere ? Math.random() * h : -20 - Math.random() * 90,
    size: pick(5.2 + Math.random() * 2.2, 7.6 + Math.random() * 2.8, 10.2 + Math.random() * 3.4),
    tier,
    vx: 0.22 + Math.random() * 0.36 + tier * 0.08,
    vy: pick(0.34 + Math.random() * 0.22, 0.56 + Math.random() * 0.34, 0.78 + Math.random() * 0.42),
    swayAmp: 0.28 + Math.random() * 0.55,
    swayFreq: 0.008 + Math.random() * 0.012,
    phase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.022,
    flutter: Math.random() * Math.PI * 2,
    flutterSpeed: 0.018 + Math.random() * 0.026,
    alpha: pick(0.22 + Math.random() * 0.14, 0.32 + Math.random() * 0.18, 0.38 + Math.random() * 0.2),
    light, dark,
  };
}

class SakuraPetals {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private active = false;
  private strength = 0;
  private raf = 0;
  private last = 0;
  private petals: Petal[] = [];
  private reduced = false;

  private ensureCanvas() {
    if (this.canvas) return;
    const cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    // over the content, under dialogs (900), toasts (950) and menus (1000)
    Object.assign(cv.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '800', pointerEvents: 'none',
      opacity: '0', transition: 'opacity .45s ease',
    });
    document.body.appendChild(cv);
    this.canvas = cv;
    this.ctx = cv.getContext('2d');
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = mq.matches;
    mq.addEventListener('change', (e) => {
      this.reduced = e.matches;
      if (!this.active) return;
      if (this.reduced) { this.halt(); this.drawFrame(0); } else this.start();
    });
    addEventListener('resize', () => { if (this.active) this.resize(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.active && !this.reduced) this.start(); });
  }

  private target(w: number) {
    const base = Math.max(18, Math.min(44, Math.round(w / 38)));
    return Math.max(8, Math.round(base * (0.4 + 0.6 * this.strength)));
  }

  private resize() {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = this.target(w);
    while (this.petals.length < want) this.petals.push(spawn(w, h, true));
    this.petals.length = want;
    if (this.reduced && this.active) this.drawFrame(0);
  }

  private drawPetal(p: Petal) {
    const ctx = this.ctx!, s = p.size;
    ctx.save();
    ctx.translate(p.x, p.y);
    ctx.rotate(p.rot);
    // tumbling: the petal turns edge-on and back
    ctx.scale(1, 0.36 + 0.64 * Math.abs(Math.cos(p.flutter)));
    ctx.globalAlpha = p.alpha;
    const grad = ctx.createLinearGradient(0, -s * 0.85, 0, s * 0.85);
    grad.addColorStop(0, p.light);
    grad.addColorStop(1, p.dark);
    ctx.fillStyle = grad;
    if (p.tier === 2) { ctx.shadowColor = 'rgba(244,178,204,0.32)'; ctx.shadowBlur = 5; }
    // a cherry petal: rounded, with the small notch at its tip
    ctx.beginPath();
    ctx.moveTo(0, s * 0.78);
    ctx.bezierCurveTo(-s * 0.68, s * 0.34, -s * 0.76, -s * 0.44, -s * 0.24, -s * 0.78);
    ctx.quadraticCurveTo(-s * 0.08, -s * 0.84, 0, -s * 0.52);
    ctx.quadraticCurveTo(s * 0.08, -s * 0.84, s * 0.24, -s * 0.78);
    ctx.bezierCurveTo(s * 0.76, -s * 0.44, s * 0.68, s * 0.34, 0, s * 0.78);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  /** Move every petal `step` frames on (0: just draw) and draw them. */
  private drawFrame(step: number) {
    if (!this.ctx) return;
    const w = innerWidth, h = innerHeight;
    this.ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < this.petals.length; i++) {
      const p = this.petals[i];
      if (step > 0) {
        p.phase += p.swayFreq * step;
        p.x += (p.vx + Math.sin(p.phase) * p.swayAmp) * step;
        p.y += p.vy * step;
        p.rot += p.rotSpeed * step;
        p.flutter += p.flutterSpeed * step;
        if (p.y > h + 28 || p.x > w + 64 || p.x < -90) { this.petals[i] = spawn(w, h, false); continue; }
      }
      this.drawPetal(p);
    }
  }

  private start() {
    if (this.raf || document.hidden) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame((t) => this.loop(t));
  }
  private halt() {
    if (this.raf) cancelAnimationFrame(this.raf);
    this.raf = 0;
  }

  private loop(now: number) {
    this.raf = 0;
    if (!this.active || document.hidden) return;
    this.raf = requestAnimationFrame((t) => this.loop(t));
    const dt = now - this.last;
    if (dt < FRAME_MS) return;
    this.last = now;
    // a window that wakes from the background does not jump
    this.drawFrame(Math.min(2.2, dt / FRAME_MS));
  }

  configure(strength: number) {
    this.strength = Math.max(0, Math.min(1, Number(strength) || 0));
    if (this.strength <= 0.001) return this.stop();
    this.ensureCanvas();
    this.resize();
    this.canvas!.style.opacity = String(Math.min(1, 0.35 + this.strength * 0.65));
    this.active = true;
    if (this.reduced) { this.halt(); this.drawFrame(0); return; }
    this.start();
  }

  stop() {
    this.active = false;
    this.halt();
    if (this.canvas) {
      this.canvas.style.opacity = '0';
      this.ctx?.clearRect(0, 0, innerWidth, innerHeight);
    }
  }
}

let petals: SakuraPetals | null = null;

/** Start, change or stop the falling petals in this window. */
export function setSakuraPetals(o: { strength: number }) {
  if (!petals && !(o.strength > 0.001)) return; // never started: nothing to stop
  (petals ??= new SakuraPetals()).configure(o.strength);
}

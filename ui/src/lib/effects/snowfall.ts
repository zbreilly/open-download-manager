// Snow drifting down over the window (a colour profile's `snowfall`).
//
// A fixed canvas over the window's content and under its menus and dialogs;
// it never takes the pointer. Soft flakes in three depths fall and sway in a
// slow breeze, twinkling faintly; some of the nearest are six-armed ice
// crystals that turn as they fall. It runs at ~24 frames a second, stops
// while the window is hidden, and draws one still frame when the system
// asks for reduced motion.

const PALETTE: [string, string][] = [
  ['#F4FAFF', '#BBDDF7'], // frost white, pale ice blue
  ['#EAF5FF', '#A7D0F2'], // cool snow, glacier mist
  ['#E2F0FC', '#98C4EB'], // twilight snow, soft winter blue
  ['#F7FBFF', '#C8E4FA'], // moonlight snow, frosted silver-blue
];
const FRAME_MS = 42;

interface Flake {
  x: number; y: number; radius: number; tier: 0 | 1 | 2; crystal: boolean;
  vx: number; vy: number; swayAmp: number; swayFreq: number; phase: number;
  rot: number; rotSpeed: number; twinkle: number; twinkleSpeed: number;
  alpha: number; core: string; rim: string;
}

// tier 0: distant fine snow, 1: soft mid-distance flakes, 2: near flakes and crystals
function spawn(w: number, h: number, anywhere: boolean): Flake {
  const roll = Math.random();
  const tier = roll < 0.46 ? 0 : roll < 0.84 ? 1 : 2;
  const pick = <T,>(a: T, b: T, c: T) => (tier === 0 ? a : tier === 1 ? b : c);
  const [core, rim] = PALETTE[(Math.random() * PALETTE.length) | 0];
  return {
    x: anywhere ? Math.random() * (w + 120) - 60 : Math.random() * (w + 180) - 90,
    y: anywhere ? Math.random() * h : -14 - Math.random() * 80,
    radius: pick(1.1 + Math.random() * 1.1, 2.1 + Math.random() * 1.5, 3.4 + Math.random() * 2.1),
    tier,
    crystal: tier === 2 && Math.random() < 0.36,
    vx: -0.08 + Math.random() * 0.26 + tier * 0.04,
    vy: pick(0.24 + Math.random() * 0.22, 0.44 + Math.random() * 0.3, 0.66 + Math.random() * 0.38),
    swayAmp: 0.18 + Math.random() * 0.42,
    swayFreq: 0.007 + Math.random() * 0.011,
    phase: Math.random() * Math.PI * 2,
    rot: Math.random() * Math.PI * 2,
    rotSpeed: (Math.random() - 0.5) * 0.014,
    twinkle: Math.random() * Math.PI * 2,
    twinkleSpeed: 0.012 + Math.random() * 0.018,
    alpha: pick(0.22 + Math.random() * 0.16, 0.32 + Math.random() * 0.2, 0.36 + Math.random() * 0.22),
    core, rim,
  };
}

class Snowfall {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private active = false;
  private strength = 0;
  private raf = 0;
  private last = 0;
  private flakes: Flake[] = [];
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
    const base = Math.max(36, Math.min(88, Math.round(w / 19)));
    return Math.max(14, Math.round(base * (0.35 + 0.65 * this.strength)));
  }

  private resize() {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const want = this.target(w);
    while (this.flakes.length < want) this.flakes.push(spawn(w, h, true));
    this.flakes.length = want;
    if (this.reduced && this.active) this.drawFrame(0);
  }

  /** A six-armed ice crystal, each arm with a small chevron near its tip. */
  private drawCrystal(f: Flake, alpha: number) {
    const ctx = this.ctx!, r = f.radius * 1.18, arm = r * 0.28;
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot);
    ctx.globalAlpha = alpha * 0.88;
    ctx.strokeStyle = f.core;
    ctx.lineWidth = 0.85;
    ctx.lineCap = 'round';
    ctx.shadowColor = 'rgba(170,215,250,0.34)';
    ctx.shadowBlur = 4;
    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3, ca = Math.cos(a), sa = Math.sin(a);
      ctx.moveTo(0, 0);
      ctx.lineTo(ca * r, sa * r);
      const bx = ca * r * 0.62, by = sa * r * 0.62;
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a + 0.55) * arm, by + Math.sin(a + 0.55) * arm);
      ctx.moveTo(bx, by);
      ctx.lineTo(bx + Math.cos(a - 0.55) * arm, by + Math.sin(a - 0.55) * arm);
    }
    ctx.stroke();
    ctx.restore();
  }

  private drawFlake(f: Flake) {
    const alpha = f.alpha * (0.84 + 0.16 * Math.sin(f.twinkle));
    if (f.crystal) return this.drawCrystal(f, alpha);
    const ctx = this.ctx!, r = f.radius;
    ctx.save();
    ctx.globalAlpha = alpha;
    if (f.tier === 0) {
      ctx.fillStyle = f.core;
    } else {
      // a soft flake: bright core fading out at the rim
      const grad = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, r);
      grad.addColorStop(0, f.core);
      grad.addColorStop(0.55, f.rim);
      grad.addColorStop(1, 'rgba(180,218,250,0)');
      ctx.fillStyle = grad;
    }
    ctx.beginPath();
    ctx.arc(f.x, f.y, r, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  /** Move every flake `step` frames on (0: just draw) and draw them. */
  private drawFrame(step: number) {
    if (!this.ctx) return;
    const w = innerWidth, h = innerHeight;
    this.ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < this.flakes.length; i++) {
      const f = this.flakes[i];
      if (step > 0) {
        f.phase += f.swayFreq * step;
        f.twinkle += f.twinkleSpeed * step;
        f.x += (f.vx + Math.sin(f.phase) * f.swayAmp) * step;
        f.y += f.vy * step;
        f.rot += f.rotSpeed * step;
        if (f.y > h + 20 || f.x > w + 54 || f.x < -70) { this.flakes[i] = spawn(w, h, false); continue; }
      }
      this.drawFlake(f);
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
    this.canvas!.style.opacity = String(Math.min(0.95, 0.34 + this.strength * 0.61));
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

let snow: Snowfall | null = null;

/** Start, change or stop the falling snow in this window. */
export function setSnowfall(o: { strength: number }) {
  if (!snow && !(o.strength > 0.001)) return; // never started: nothing to stop
  (snow ??= new Snowfall()).configure(o.strength);
}

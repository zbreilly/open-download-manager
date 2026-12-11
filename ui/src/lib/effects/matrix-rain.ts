// Falling code behind the panels (a colour profile's `matrixRain`).
//
// A fixed canvas under the window's content: half-width katakana, digits and
// a little punctuation fall in columns, drawn mirrored, in the profile's
// accent colour with a brighter leading glyph. It runs at ~18 frames a
// second, stops while the window is hidden, and draws one still frame when
// the system asks for reduced motion.

const GLYPHS = 'ｱｲｳｴｵｶｷｸｹｺｻｼｽｾｿﾀﾁﾂﾃﾄﾅﾆﾇﾈﾉﾊﾋﾌﾍﾎﾏﾐﾑﾒﾓﾔﾕﾖﾗﾘﾙﾚﾛﾜﾝ012345789:・."=*+-<>¦|_';
const glyph = () => GLYPHS[(Math.random() * GLYPHS.length) | 0];
const FRAME_MS = 54;
const FONT_PX = 15;
const COL_W = 20;

export interface RainOptions {
  /** 0 (off) .. 0.65: how strongly the rain shows. */
  strength: number;
  color?: string;
  /** The leading glyph of each column. */
  headColor?: string;
  /** The window colour the trails fade into. */
  background?: string;
  /** Font family the glyphs are drawn in (a validated profile font name). */
  font?: string;
}

interface Column { x: number; y: number; speed: number; resetChance: number; active: boolean }

const fadeOf = (hex: string) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return 'rgba(0,4,1,0.072)';
  const n = parseInt(m[1], 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},0.072)`;
};

class MatrixRain {
  private canvas: HTMLCanvasElement | null = null;
  private ctx: CanvasRenderingContext2D | null = null;
  private active = false;
  private raf = 0;
  private last = 0;
  private columns: Column[] = [];
  private reduced = false;
  private color = '#00FF41';
  private head = '#E6FFEE';
  private fade = 'rgba(0,4,1,0.072)';
  private font = 'JetBrains Mono';

  private ensureCanvas() {
    if (this.canvas) return;
    const cv = document.createElement('canvas');
    cv.setAttribute('aria-hidden', 'true');
    // under the window's content (#app is positioned, and comes after it), over the body's own background
    Object.assign(cv.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%', zIndex: '0', pointerEvents: 'none',
      opacity: '0', transition: 'opacity .35s ease', background: 'var(--bg)',
    });
    document.body.prepend(cv);
    this.canvas = cv;
    this.ctx = cv.getContext('2d');
    const mq = matchMedia('(prefers-reduced-motion: reduce)');
    this.reduced = mq.matches;
    mq.addEventListener('change', (e) => {
      this.reduced = e.matches;
      if (!this.active) return;
      if (this.reduced) { this.halt(); this.drawStill(); } else this.start();
    });
    addEventListener('resize', () => { if (this.active) this.resize(); });
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.active && !this.reduced) this.start(); });
  }

  private resize() {
    if (!this.canvas || !this.ctx) return;
    const dpr = Math.min(1.5, devicePixelRatio || 1);
    const w = innerWidth, h = innerHeight;
    this.canvas.width = Math.max(1, Math.round(w * dpr));
    this.canvas.height = Math.max(1, Math.round(h * dpr));
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const rows = Math.ceil(h / FONT_PX);
    // seeded across the window so the rain is already falling when it appears
    this.columns = Array.from({ length: Math.ceil(w / COL_W) }, (_, i) => ({
      x: i * COL_W + 4,
      y: (Math.random() * 1.45 - 0.55) * rows,
      speed: 0.34 + Math.random() * 0.44,
      resetChance: 0.972 + Math.random() * 0.02,
      active: Math.random() > 0.18,
    }));
    if (this.reduced && this.active) this.drawStill();
  }

  private fontSpec() {
    return `${FONT_PX}px "${this.font}", "JetBrains Mono", monospace`;
  }

  /** A glyph drawn mirrored, the way the film shows them. */
  private draw(g: string, x: number, y: number, fill: string, glow = 0) {
    const ctx = this.ctx!;
    ctx.save();
    ctx.translate(x + FONT_PX / 2, y);
    ctx.scale(-1, 1);
    ctx.fillStyle = fill;
    if (glow > 0) { ctx.shadowColor = this.color; ctx.shadowBlur = glow; }
    ctx.fillText(g, -FONT_PX / 2, 0);
    ctx.restore();
  }

  private drawStill() {
    const ctx = this.ctx;
    if (!ctx) return;
    ctx.clearRect(0, 0, innerWidth, innerHeight);
    ctx.font = this.fontSpec();
    ctx.textBaseline = 'top';
    for (const col of this.columns) {
      if (!col.active) continue;
      const headRow = Math.max(2, Math.floor(Math.abs(col.y)));
      for (let t = 0; t < 7 && headRow - t >= 0; t++) {
        ctx.globalAlpha = Math.max(0.16, 1 - t * 0.14);
        this.draw(glyph(), col.x, (headRow - t) * FONT_PX, t === 0 ? this.head : this.color);
      }
    }
    ctx.globalAlpha = 1;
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
    if (!this.active || document.hidden || !this.ctx) return;
    this.raf = requestAnimationFrame((t) => this.loop(t));
    if (now - this.last < FRAME_MS) return;
    this.last = now;
    const ctx = this.ctx, h = innerHeight;
    // trails fade into the window colour
    ctx.fillStyle = this.fade;
    ctx.fillRect(0, 0, innerWidth, h);
    ctx.font = this.fontSpec();
    ctx.textBaseline = 'top';
    for (const col of this.columns) {
      if (!col.active) {
        if (Math.random() > 0.992) { col.active = true; col.y = -2; }
        continue;
      }
      const prev = Math.floor(col.y);
      col.y += col.speed;
      const row = Math.floor(col.y);
      if (row === prev || row < 0) continue;
      const y = row * FONT_PX;
      if (y > h + FONT_PX) {
        if (Math.random() > col.resetChance) { col.y = -Math.random() * 14; col.active = Math.random() > 0.22; }
        continue;
      }
      // the old head settles into the trail colour
      if (prev >= 0) this.draw(glyph(), col.x, prev * FONT_PX, this.color);
      // now and then a glyph further up the trail changes
      if (row > 4 && Math.random() < 0.14) this.draw(glyph(), col.x, Math.max(0, row - 2 - ((Math.random() * 6) | 0)) * FONT_PX, this.color, 2);
      this.draw(glyph(), col.x, y, this.head, 9);
    }
  }

  configure(o: RainOptions) {
    const strength = Math.max(0, Math.min(0.65, Number(o.strength) || 0));
    if (strength <= 0.001) return this.stop();
    this.color = o.color || '#00FF41';
    this.head = o.headColor || '#E6FFEE';
    this.fade = fadeOf(o.background || '');
    this.font = o.font || 'JetBrains Mono';
    this.ensureCanvas();
    if (!this.active || !this.columns.length) this.resize();
    this.canvas!.style.opacity = String(strength);
    const wasActive = this.active;
    this.active = true;
    if (this.reduced) { this.halt(); this.drawStill(); return; }
    if (!wasActive) this.ctx?.clearRect(0, 0, innerWidth, innerHeight);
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

let rain: MatrixRain | null = null;

/** Start, restyle or stop the code rain in this window. */
export function setMatrixRain(o: RainOptions) {
  if (!rain && !(o.strength > 0.001)) return; // never started: nothing to stop
  (rain ??= new MatrixRain()).configure(o);
}

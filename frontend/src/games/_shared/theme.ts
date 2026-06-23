/**
 * Shared visual toolkit for the mini-games — a cohesive "neon arcade" look.
 *
 * Every game draws against the same palette and helper set so the whole
 * platform feels like one polished product: deep gradient backdrops, soft
 * glow, rounded shapes, subtle grid/vignette, and a tiny particle system for
 * juicy feedback. All helpers are null-safe — when there is no 2D context
 * (e.g. jsdom under test) they simply no-op, so game logic keeps running
 * headless and the existing smoke tests are unaffected.
 */

export type Ctx2D = CanvasRenderingContext2D | null;

/**
 * The shared neon palette. Games pick an accent (or two) from here so colours
 * stay harmonious across the catalog.
 */
export const PALETTE = {
  /** Deep background stops for the vertical gradient. */
  bgTop: '#0b1020',
  bgBottom: '#161a35',
  /** Foreground accents (neon). */
  cyan: '#22d3ee',
  blue: '#3b82f6',
  indigo: '#6366f1',
  violet: '#a855f7',
  pink: '#ec4899',
  rose: '#fb7185',
  amber: '#fbbf24',
  lime: '#a3e635',
  green: '#34d399',
  red: '#f43f5e',
  white: '#f8fafc',
  /** Muted ink for secondary text / grid lines. */
  ink: 'rgba(148,163,184,0.65)',
  faintLine: 'rgba(148,163,184,0.12)',
} as const;

export type AccentName = keyof typeof PALETTE;

/** A pleasant accent rotation games can index into for variety. */
export const ACCENTS: readonly string[] = [
  PALETTE.cyan,
  PALETTE.violet,
  PALETTE.pink,
  PALETTE.amber,
  PALETTE.lime,
  PALETTE.blue,
  PALETTE.rose,
  PALETTE.green,
];

/** Linear-interpolate two hex colours (`#rrggbb`) by t in [0,1]. */
export function mixHex(a: string, b: string, t: number): string {
  const pa = parseHex(a);
  const pb = parseHex(b);
  const r = Math.round(pa.r + (pb.r - pa.r) * t);
  const g = Math.round(pa.g + (pb.g - pa.g) * t);
  const bl = Math.round(pa.b + (pb.b - pa.b) * t);
  return `rgb(${r},${g},${bl})`;
}

function parseHex(hex: string): { r: number; g: number; b: number } {
  const h = hex.replace('#', '');
  const v = h.length === 3 ? h.split('').map((c) => c + c).join('') : h;
  const n = parseInt(v, 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
}

/** Convert a hex colour to an `rgba()` string at the given alpha. */
export function withAlpha(hex: string, alpha: number): string {
  const { r, g, b } = parseHex(hex);
  return `rgba(${r},${g},${b},${alpha})`;
}

/**
 * Paint the signature gradient backdrop with an optional accent "aurora" glow
 * and a faint vignette. Call once per frame before drawing the scene.
 */
export function drawBackdrop(
  g: Ctx2D,
  w: number,
  h: number,
  accent: string = PALETTE.indigo,
): void {
  if (!g) return;
  const grad = g.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, PALETTE.bgTop);
  grad.addColorStop(1, PALETTE.bgBottom);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);

  // Soft accent aurora near the top.
  const aur = g.createRadialGradient(w * 0.5, h * 0.12, 0, w * 0.5, h * 0.12, h * 0.6);
  aur.addColorStop(0, withAlpha(accent, 0.22));
  aur.addColorStop(1, withAlpha(accent, 0));
  g.fillStyle = aur;
  g.fillRect(0, 0, w, h);

  // Edge vignette for depth.
  const vig = g.createRadialGradient(
    w * 0.5,
    h * 0.5,
    Math.min(w, h) * 0.35,
    w * 0.5,
    h * 0.5,
    Math.max(w, h) * 0.75,
  );
  vig.addColorStop(0, 'rgba(0,0,0,0)');
  vig.addColorStop(1, 'rgba(0,0,0,0.45)');
  g.fillStyle = vig;
  g.fillRect(0, 0, w, h);
}

/** Draw a faint dotted/line grid for an arcade-board feel. */
export function drawGrid(g: Ctx2D, w: number, h: number, cell = 32): void {
  if (!g) return;
  g.save();
  g.strokeStyle = PALETTE.faintLine;
  g.lineWidth = 1;
  g.beginPath();
  for (let x = cell; x < w; x += cell) {
    g.moveTo(x + 0.5, 0);
    g.lineTo(x + 0.5, h);
  }
  for (let y = cell; y < h; y += cell) {
    g.moveTo(0, y + 0.5);
    g.lineTo(w, y + 0.5);
  }
  g.stroke();
  g.restore();
}

/** Trace a rounded rectangle path (does not fill/stroke). */
export function roundedRectPath(
  g: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  if (!g) return;
  const rad = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + rad, y);
  g.arcTo(x + w, y, x + w, y + h, rad);
  g.arcTo(x + w, y + h, x, y + h, rad);
  g.arcTo(x, y + h, x, y, rad);
  g.arcTo(x, y, x + w, y, rad);
  g.closePath();
}

/** A canvas fill style — a solid colour, gradient, or pattern. */
export type FillStyle = string | CanvasGradient | CanvasPattern;

/** Fill a rounded rectangle, optionally with a neon glow. */
export function fillRoundedRect(
  g: Ctx2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: FillStyle,
  glow?: string,
): void {
  if (!g) return;
  g.save();
  if (glow) {
    g.shadowColor = glow;
    g.shadowBlur = 18;
  }
  roundedRectPath(g, x, y, w, h, r);
  g.fillStyle = fill;
  g.fill();
  g.restore();
}

/** Fill a glowing circle (neon orb). */
export function fillGlowCircle(
  g: Ctx2D,
  x: number,
  y: number,
  radius: number,
  color: string,
  glowStrength = 22,
): void {
  if (!g) return;
  g.save();
  g.shadowColor = color;
  g.shadowBlur = glowStrength;
  // Bright core via a small radial highlight.
  const grad = g.createRadialGradient(
    x - radius * 0.3,
    y - radius * 0.3,
    radius * 0.1,
    x,
    y,
    radius,
  );
  grad.addColorStop(0, mixHex('#ffffff', color, 0.35));
  grad.addColorStop(1, color);
  g.fillStyle = grad;
  g.beginPath();
  g.arc(x, y, radius, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

/** Draw centred glowing text. */
export function drawText(
  g: Ctx2D,
  text: string,
  x: number,
  y: number,
  opts: {
    size?: number;
    color?: string;
    glow?: string;
    align?: CanvasTextAlign;
    weight?: number | string;
    font?: string;
  } = {},
): void {
  if (!g) return;
  const {
    size = 24,
    color = PALETTE.white,
    glow,
    align = 'center',
    weight = 800,
    font = "'Segoe UI', system-ui, sans-serif",
  } = opts;
  g.save();
  g.font = `${weight} ${size}px ${font}`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  if (glow) {
    g.shadowColor = glow;
    g.shadowBlur = 16;
  }
  g.fillStyle = color;
  g.fillText(text, x, y);
  g.restore();
}

/** A single particle in the lightweight burst system. */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
}

/**
 * A tiny particle system for juicy feedback (hits, pops, merges). Spawn a
 * burst at a point, then `update(dt)` and `render(g)` each frame. Fully
 * null-safe and allocation-light.
 */
export class Particles {
  private readonly items: Particle[] = [];

  /** Spawn `count` particles fanning out from (x, y) in the given colour. */
  burst(x: number, y: number, color: string, count = 14, speed = 0.35): void {
    for (let i = 0; i < count; i += 1) {
      const angle = (Math.PI * 2 * i) / count + Math.random() * 0.5;
      const v = speed * (0.5 + Math.random());
      this.items.push({
        x,
        y,
        vx: Math.cos(angle) * v,
        vy: Math.sin(angle) * v,
        life: 0,
        maxLife: 380 + Math.random() * 320,
        size: 2 + Math.random() * 3,
        color,
      });
    }
  }

  /** Advance particles by `dtMs`, retiring expired ones. */
  update(dtMs: number): void {
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const p = this.items[i];
      p.life += dtMs;
      if (p.life >= p.maxLife) {
        this.items.splice(i, 1);
        continue;
      }
      p.x += p.vx * dtMs;
      p.y += p.vy * dtMs;
      p.vy += 0.0009 * dtMs; // gentle gravity
      p.vx *= 0.98;
    }
  }

  /** Draw all live particles with additive-style glow. */
  render(g: Ctx2D): void {
    if (!g) return;
    g.save();
    for (const p of this.items) {
      const t = 1 - p.life / p.maxLife;
      g.globalAlpha = Math.max(0, t);
      g.shadowColor = p.color;
      g.shadowBlur = 12;
      g.fillStyle = p.color;
      g.beginPath();
      g.arc(p.x, p.y, p.size * t + 0.5, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }

  /** Number of live particles (handy for tests/diagnostics). */
  get count(): number {
    return this.items.length;
  }
}

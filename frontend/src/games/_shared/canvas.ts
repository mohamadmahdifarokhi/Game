/**
 * Shared helpers for the lightweight Canvas-based reflex games.
 *
 * Rendering is fully null-safe: in environments without a 2D canvas
 * implementation (e.g. jsdom under test) `getContext('2d')` returns `null`,
 * so every game guards its draw calls and the logic keeps running headless.
 */

export interface Stage {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D | null;
  width: number;
  height: number;
}

/** Create a canvas sized to the container (with sensible fallbacks for tests). */
export function createStage(container: HTMLElement): Stage {
  const width = container.clientWidth || 360;
  const height = container.clientHeight || 640;
  const canvas = container.ownerDocument.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  canvas.style.width = '100%';
  canvas.style.height = '100%';
  canvas.style.display = 'block';
  canvas.style.touchAction = 'none';
  container.appendChild(canvas);

  let ctx: CanvasRenderingContext2D | null = null;
  try {
    ctx = canvas.getContext('2d');
  } catch {
    ctx = null;
  }

  return { canvas, ctx, width, height };
}

/** Clamp a value into [min, max]. */
export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Pick an index in [0, length) from a [0,1) rng value. */
export function pickIndex(rng: () => number, length: number): number {
  return Math.min(length - 1, Math.floor(rng() * length));
}

/** Resolve a pointer/click event to canvas-local coordinates. */
export function pointerPos(
  canvas: HTMLCanvasElement,
  ev: { clientX: number; clientY: number },
): { x: number; y: number } {
  const rect = canvas.getBoundingClientRect();
  const scaleX = rect.width > 0 ? canvas.width / rect.width : 1;
  const scaleY = rect.height > 0 ? canvas.height / rect.height : 1;
  return {
    x: (ev.clientX - rect.left) * scaleX,
    y: (ev.clientY - rect.top) * scaleY,
  };
}

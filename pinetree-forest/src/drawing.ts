export const WIDTH = 1440;
export const HEIGHT = 720;
export const TAU = 2 * Math.PI;

export type Surface = CanvasImageSource & {getContext(type: "2d"): CanvasRenderingContext2D | null};
export type MakeSurface = (width: number, height: number) => Surface;
export type Brush = CanvasRenderingContext2D;
export type Stop = readonly [offset: number, color: string];

export const browserSurface: MakeSurface = (width, height) => {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
};

export function random(seed: number) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

export function oval(ctx: Brush, x: number, y: number, rx: number, ry: number, fill: string | CanvasGradient, rotation = 0) {
  ctx.beginPath();
  ctx.ellipse(x, y, rx, ry, rotation, 0, TAU);
  ctx.fillStyle = fill;
  ctx.fill();
}

export function haze(ctx: Brush, x: number, y: number, rx: number, ry: number, stops: readonly Stop[]) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(rx, ry);
  const gradient = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
  for (const [offset, color] of stops) gradient.addColorStop(offset, color);
  oval(ctx, 0, 0, 1, 1, gradient);
  ctx.restore();
}

export function layerContext(layer: Surface) {
  const context = layer.getContext("2d");
  if (!context) throw new Error("Canvas 2D is unavailable");
  return context;
}

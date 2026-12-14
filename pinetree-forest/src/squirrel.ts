import {oval} from "./drawing";
import type {Brush} from "./drawing";

function ease(time: number, from: number, to: number) {
  const progress = Math.max(0, Math.min(1, (time - from) / (to - from)));
  return progress * progress * (3 - 2 * progress);
}

export function squirrelOnLog(ctx: Brush, sprite: CanvasImageSource, time: number, phase: number) {
  const outward = ease(time, 0.19, 0.27);
  const inward = ease(time, 0.77, 0.84);
  const distance = outward - inward;
  const hop = 19 * (Math.sin(outward * Math.PI) + Math.sin(inward * Math.PI));
  const pivot = ease(time, 0.72, 0.76) - ease(time, 0.86, 0.9);
  const facing = Math.cos(pivot * Math.PI);
  const x = 325 - distance * 48;
  const ground = 645 - distance * 12;

  ctx.save();
  oval(ctx, x + 1, ground + 1, 24 - hop * 0.4, 4.6, "#030e17a5", 0.22);
  ctx.translate(x, ground - hop);
  const scale = 0.236;
  ctx.scale(scale * (facing < 0 ? Math.min(-0.14, facing) : Math.max(0.14, facing)), scale * (1 + hop * 0.003));
  ctx.rotate(0.027 * Math.sin(phase * 3) + hop * 0.009 - distance * 0.045);
  ctx.globalAlpha = 0.98;
  for (let row = 0; row < 347; row += 4) {
    const drift = (6.1 * Math.sin(phase * 2 + row * 0.013) + 2.9 * Math.cos(phase * 4 + row * 0.024)) * (1 - row / 347) ** 1.7;
    const strip = Math.min(4, 347 - row);
    ctx.drawImage(sprite, 0, row, 520, strip, -184 + drift, row - 328, 520, strip);
  }
  ctx.restore();
}

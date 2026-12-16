import {HEIGHT, TAU, WIDTH, haze, layerContext, oval, random} from "./drawing";
import type {Brush, MakeSurface, Surface} from "./drawing";

const canopies = [
  {x: 0, y: 0, w: 193, h: 109, strength: 5.8, offset: 0.53},
  {x: 661, y: 0, w: 404, h: 170, strength: 6.3, offset: 1.76},
  {x: 945, y: 41, w: 275, h: 184, strength: 3.9, offset: 2.39},
  {x: 0, y: 197, w: 275, h: 186, strength: 4.3, offset: 2.9},
  {x: 0, y: 472, w: 246, h: 222, strength: 5.6, offset: 1.18},
  {x: 1160, y: 523, w: 280, h: 197, strength: 7.1, offset: 0.41},
];

export function windsweptLeaves(makeSurface: MakeSurface, landscape: Surface) {
  const foliage = canopies.map((patch) => {
    const {w, h} = patch;
    const warped = makeSurface(w, h);
    const ctx = layerContext(warped);
    const mask = makeSurface(w, h);
    const stencil = layerContext(mask);
    haze(stencil, w * 0.5, h * 0.43, w * 0.57, h * 0.68, [[0, "#ffffffed"], [0.45, "#ffffffba"], [0.78, "#ffffff3c"], [1, "#ffffff00"]]);
    return {patch, warped, ctx, mask};
  });
  return (ctx: Brush, phase: number) => {
    for (const {patch, warped, ctx: buffer, mask} of foliage) {
      const {x, y, w, h, strength, offset} = patch;
      buffer.clearRect(0, 0, w, h);
      for (let row = 0; row < h; row += 4) {
        const weight = 0.2 + row / h * 0.8;
        const shift = strength * weight * (0.79 * Math.sin(phase * 2 + offset + row * 0.018) +
          0.21 * Math.cos(phase * 5 + offset));
        buffer.drawImage(landscape, x, y + row, w, 4, shift, row, w, 4);
      }
      buffer.globalCompositeOperation = "destination-in";
      buffer.drawImage(mask, 0, 0);
      buffer.globalCompositeOperation = "source-over";
      ctx.drawImage(warped, x, y);
    }
  };
}

const rand = random(7831);
const rain = Array.from({length: 214}, (_, i) => ({
  x: rand() * (WIDTH + 57),
  offset: rand(),
  speed: 2 + i % 4,
  length: 3 + rand() ** 2 * 18,
  opacity: 0.1 + rand() ** 2 * 0.27,
}));
const leaves = Array.from({length: 17}, (_, i) => ({
  x: i % 3 ? 49 + rand() * 510 : 761 + rand() * 264,
  y: 75 + rand() * 400,
  offset: rand(),
  length: 2 + rand() * 3.1,
  spin: (i % 2 ? 1 : -1) * (1 + rand()),
}));
const fireflyClusters = [
  {x: 176, y: 463, spread: 95, height: 67, count: 15},
  {x: 494, y: 465, spread: 155, height: 57, count: 17},
  {x: 794, y: 418, spread: 139, height: 81, count: 18},
  {x: 1130, y: 431, spread: 236, height: 100, count: 22},
  {x: 225, y: 612, spread: 157, height: 58, count: 14},
  {x: 1255, y: 628, spread: 141, height: 47, count: 11},
];
const fireflies = fireflyClusters.flatMap(({x, y, spread, height, count}) =>
  Array.from({length: count}, (_, i) => ({
    x: x + (rand() + rand() - 1) * spread,
    y: y + (rand() + rand() - 1) * height,
    extent: 9 + rand() * 27,
    offset: rand() * TAU,
    speed: 2 + i % 3,
    radius: 0.48 + rand() ** 2 * 1.56,
  })),
);

export function rainfall(ctx: Brush, time: number, phase: number) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const drop of rain) {
    const age = (time * drop.speed + drop.offset) % 1;
    const x = drop.x - 67 * age + 3 * Math.sin(phase * 2 + drop.offset * TAU);
    const y = age * (HEIGHT + 35) - 20;
    const alpha = drop.opacity * Math.sin(age * Math.PI) ** 2;
    const forestAttenuation = x < 250 || x > 830 ? 0.52 : 0.96;
    const opacity = alpha * forestAttenuation * (y < 470 ? 1 : 0.62);
    ctx.beginPath();
    ctx.moveTo(x + drop.length * 0.19, y - drop.length);
    ctx.lineTo(x, y);
    ctx.lineWidth = 0.49 + drop.opacity;
    ctx.strokeStyle = `rgba(154,194,224,${opacity})`;
    ctx.stroke();
  }
  ctx.restore();
}

export function leavesInWind(ctx: Brush, time: number) {
  for (const leaf of leaves) {
    const age = (time + leaf.offset) % 1;
    const x = leaf.x + 90 * age + 17 * Math.sin(age * TAU * 2);
    const y = leaf.y + 114 * age + 10 * Math.cos(age * TAU * 3 + leaf.offset);
    const mask = Math.sin(age * Math.PI) ** 2;
    oval(ctx, x, y, leaf.length, Math.max(0.34, leaf.length * 0.38 * Math.abs(Math.sin(age * TAU * 5))),
      `rgba(137,151,93,${mask * 0.63})`, age * TAU * leaf.spin + leaf.offset);
  }
}

function firefly(ctx: Brush, x: number, y: number, radius: number, glow: number) {
  ctx.globalAlpha = glow;
  haze(ctx, x, y, radius * 9.2, radius * 8, [[0, "#ffe19c88"], [0.23, "#f8c4545b"], [0.62, "#e8ac4617"], [1, "#e3a00d00"]]);
  oval(ctx, x, y, radius, radius * 0.77, "#ffe3a0");
  oval(ctx, x, y, radius * 0.45, radius * 0.44, "#fff6cf");
}

export function swarm(ctx: Brush, phase: number) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const fly of fireflies) {
    const x = fly.x + fly.extent * Math.sin(phase + fly.offset) + 7 * Math.sin(phase * 3 + fly.offset);
    const y = fly.y + 0.65 * fly.extent * Math.cos(phase * 2 + fly.offset);
    const pulse = (0.05 + 0.95 * ((1 + Math.sin(phase * fly.speed + fly.offset * 2)) / 2) ** 2.3);
    firefly(ctx, x, y, fly.radius, pulse);
  }
  firefly(ctx, 252 + 29 * Math.cos(phase + 0.4), 595 + 12 * Math.sin(phase * 2 + 0.8), 1.83,
    0.33 + 0.67 * ((1 + Math.cos(phase * 3)) / 2) ** 2);
  ctx.restore();
}

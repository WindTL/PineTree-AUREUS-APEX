import {HEIGHT, TAU, WIDTH, layerContext, oval, random} from "./drawing";
import type {Brush, MakeSurface, Surface} from "./drawing";

const WATER_TOP = 485;
const waterOutline = "M99 499 Q155 492 223 502 L330 500 Q441 491 539 495 L810 496 Q994 495 1155 508 Q1265 517 1392 543 L1378 581 1291 608 1166 610 1088 653 1014 671 986 720 H605 L559 693 468 679 429 656 379 638 347 608 257 591 187 563 136 544 Z";
const rand = random(4017);
const waterline = Array.from({length: 230}, () => ({
  x: 103 + rand() * 1296,
  y: 494 + rand() ** 1.7 * 226,
  length: 0.1 + rand() ** 2,
  offset: rand() * TAU,
  opacity: rand(),
}));
const warmLights = [493, 576, 637, 675, 766, 972, 1104, 1332];
const lightStreaks = warmLights.flatMap((x) => Array.from({length: 11}, () => ({
  x: x + (rand() - 0.5) * 18,
  y: 501 + rand() ** 1.3 * 97,
  offset: rand() * TAU,
  length: 2 + rand() * 11,
})));
const rings = Array.from({length: 37}, () => ({
  x: 135 + rand() * 1240,
  y: 504 + rand() * 216,
  offset: rand(),
  size: 1 + rand() * 8,
}));
const foam = Array.from({length: 70}, () => ({
  x: 89 + rand() * 74,
  y: 480 + rand() * 18,
  opacity: rand(),
  offset: rand(),
}));
const streams = Array.from({length: 79}, () => ({
  x: 95 + rand() * 48,
  offset: rand(),
  speed: 9 + Math.floor(rand() * 7),
  length: 3 + rand() * 18,
}));

function lakeSurface(makeSurface: MakeSurface, landscape: Surface) {
  const height = HEIGHT - WATER_TOP;
  const rippled = makeSurface(WIDTH, height);
  const displacement = layerContext(rippled);
  const mask = makeSurface(WIDTH, height);
  const stencil = layerContext(mask);
  const gradient = stencil.createLinearGradient(0, 4, 0, height);
  gradient.addColorStop(0, "transparent");
  gradient.addColorStop(0.12, "#ffffffae");
  gradient.addColorStop(0.63, "#fffffff5");
  gradient.addColorStop(1, "#ffffff9e");
  // Leave the emerging rock and the foreground vegetation in the original plate.
  stencil.translate(0, -WATER_TOP);
  stencil.fillStyle = gradient;
  const exposedWater = new Path2D(waterOutline +
    " M495 601 Q519 589 548 579 Q591 580 623 596 Q674 593 702 614 L754 641 683 651 607 644 544 647 505 630 Z");
  stencil.fill(exposedWater, "evenodd");

  return (ctx: Brush, phase: number) => {
    displacement.clearRect(0, 0, WIDTH, height);
    for (let row = 0; row < height; row += 3) {
      const depth = row / height;
      const y = WATER_TOP + row;
      const shifts = Math.sin(0.095 * row - 3 * phase) * 0.71 + Math.cos(0.19 * row + 7 * phase) * 0.29;
      const dx = (2.4 + depth * 9.5) * shifts;
      const dy = 1.1 * depth * Math.cos(row * 0.17 - phase * 4);
      displacement.drawImage(landscape, 0, Math.min(HEIGHT - 5, y + dy), WIDTH, 4, dx, row, WIDTH, 3.15);
    }
    displacement.globalCompositeOperation = "destination-in";
    displacement.drawImage(mask, 0, 0);
    displacement.globalCompositeOperation = "source-over";
    ctx.drawImage(rippled, 0, WATER_TOP);
  };
}

function waterfall(ctx: Brush, time: number, phase: number) {
  ctx.save();
  ctx.globalCompositeOperation = "screen";
  for (const flow of streams) {
    const age = (time * flow.speed + flow.offset) % 1;
    const y = 381 + age * 111;
    const x = flow.x + age * (12 + flow.x * 0.046) + 2.5 * Math.sin(phase * 2 + flow.offset * TAU);
    const opacity = Math.sin(age * Math.PI) * (0.08 + flow.offset * 0.22);
    const descent = 0.92 + age * 0.31;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + 1.2, y + flow.length * 0.64 * descent, x + 2.7, y + flow.length * descent);
    ctx.lineWidth = 0.46 + flow.offset * 0.99;
    ctx.strokeStyle = `rgba(146,186,241,${opacity})`;
    ctx.stroke();
  }
  for (const fleck of foam) {
    const age = (time * 5 + fleck.offset) % 1;
    const width = (fleck.x - 125) * age * 0.48;
    const fade = Math.sin(age * Math.PI);
    oval(ctx, fleck.x + width, fleck.y - 12 * fade + 1.5 * Math.sin(phase + fleck.x), 0.6 + fleck.opacity, 0.38 + fleck.opacity * 0.48,
      `rgba(156,198,255,${0.37 * fade * fleck.opacity})`);
  }
  ctx.restore();
}

export function waterEffects(makeSurface: MakeSurface, landscape: Surface) {
  const waves = lakeSurface(makeSurface, landscape);
  const water = new Path2D(waterOutline);
  return (ctx: Brush, time: number, phase: number) => {
    waves(ctx, phase);
    ctx.save();
    ctx.clip(water);
    ctx.globalCompositeOperation = "screen";
    for (const wave of waterline) {
      const depth = (wave.y - WATER_TOP) / (HEIGHT - WATER_TOP);
      const y = wave.y + 1.3 * Math.sin(phase * 2 + wave.offset);
      const x = wave.x + (3 + depth * 15) * Math.sin(phase + wave.offset);
      if (y > 583 && x > 502 && x < 754 && y < 645) continue;
      const amount = (0.012 + wave.opacity * 0.145) * (0.28 + 0.72 * Math.sin(phase * 3 + wave.offset) ** 2);
      const moonlit = x > 430 && x < 600;
      const color = moonlit ? "126,178,244" : "116,161,179";
      oval(ctx, x, y, (8 + depth * 57) * wave.length, 0.27 + depth * 0.3, `rgba(${color},${amount})`);
    }
    for (const reflection of lightStreaks) {
      const flicker = 0.2 + 0.8 * Math.sin(phase * 2 + reflection.offset) ** 2;
      const y = reflection.y + 2 * Math.cos(phase * 2 + reflection.offset);
      const x = reflection.x + 5 * Math.sin(phase * 4 + reflection.offset);
      oval(ctx, x, y, reflection.length * flicker, 0.45, `rgba(248,198,102,${flicker * (605 - y) / 850})`);
    }
    for (const drop of rings) {
      const age = (time * 6 + drop.offset) % 1;
      if (drop.y > 581 && drop.x > 501 && drop.x < 749 && drop.y < 645) continue;
      ctx.beginPath();
      ctx.ellipse(drop.x, drop.y, 0.45 + drop.size * age, 0.2 + drop.size * age * 0.24, 0, 0, TAU);
      ctx.lineWidth = 0.53;
      ctx.strokeStyle = `rgba(168,201,222,${Math.sin(age * Math.PI) * (1 - age) * 0.24})`;
      ctx.stroke();
    }
    ctx.restore();
    waterfall(ctx, time, phase);
  };
}

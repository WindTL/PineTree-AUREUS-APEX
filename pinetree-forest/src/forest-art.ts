import {HEIGHT, TAU, WIDTH, browserSurface, layerContext} from "./drawing";
import type {Brush, MakeSurface} from "./drawing";
import {leavesInWind, rainfall, swarm, windsweptLeaves} from "./forest-motion";
import type {SceneAssets} from "./scene-assets";
import {squirrelOnLog} from "./squirrel";
import {waterEffects} from "./water";

export function createForest(ctx: Brush, assets: SceneAssets, makeSurface: MakeSurface = browserSurface) {
  const plate = makeSurface(WIDTH, HEIGHT);
  layerContext(plate).drawImage(assets.landscape, 0, 0, WIDTH, HEIGHT);
  const water = waterEffects(makeSurface, plate);
  const branches = windsweptLeaves(makeSurface, plate);

  return (progress: number) => {
    const time = ((progress % 1) + 1) % 1;
    const phase = time * TAU;
    ctx.save();
    ctx.setTransform(ctx.canvas.width / WIDTH, 0, 0, ctx.canvas.height / HEIGHT, 0, 0);
    ctx.drawImage(assets.landscape, 0, 0, WIDTH, HEIGHT);
    water(ctx, time, phase);
    branches(ctx, phase);
    squirrelOnLog(ctx, assets.squirrel, time, phase);
    leavesInWind(ctx, time);
    rainfall(ctx, time, phase);
    swarm(ctx, phase);
    ctx.restore();
  };
}

import {useEffect, useLayoutEffect, useRef, useState} from "react";
import {AbsoluteFill, staticFile, useCurrentFrame, useDelayRender, useVideoConfig} from "remotion";
import {createForest} from "./forest-art";
import {loadScene} from "./scene-assets";
import type {SceneAssets} from "./scene-assets";

export const Forest = () => {
  const canvas = useRef<HTMLCanvasElement>(null);
  const paint = useRef<ReturnType<typeof createForest> | null>(null);
  const frame = useCurrentFrame();
  const {width, height, durationInFrames} = useVideoConfig();
  const {delayRender, continueRender, cancelRender} = useDelayRender();
  const [handle] = useState(() => delayRender("Loading the PineTree forest artwork"));
  const [assets, setAssets] = useState<SceneAssets | null>(null);

  useEffect(() => {
    let active = true;
    loadScene(staticFile("moonlit-forest.webp"), staticFile("red-squirrel.webp"))
      .then((scene) => {
        if (active) setAssets(scene);
      })
      .catch((error: unknown) => {
        if (active) cancelRender(error instanceof Error ? error : String(error));
      });
    return () => { active = false; };
  }, [cancelRender]);

  useLayoutEffect(() => {
    if (!assets) return;
    const ctx = canvas.current?.getContext("2d", {alpha: false});
    if (!ctx) return;
    paint.current ??= createForest(ctx, assets);
    paint.current(frame / durationInFrames);
    continueRender(handle);
  }, [assets, continueRender, durationInFrames, frame, handle, height, width]);

  return (
    <AbsoluteFill style={{backgroundColor: "#071020"}}>
      <canvas ref={canvas} width={width} height={height} aria-label="月光下的森林、瀑布、螢火蟲與小松鼠" />
    </AbsoluteFill>
  );
};

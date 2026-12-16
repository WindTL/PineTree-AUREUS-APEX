import {Composition} from "remotion";
import {Forest} from "./Forest";

export const RemotionRoot = () => (
  <Composition
    id="PineTreeForest"
    component={Forest}
    durationInFrames={360}
    fps={30}
    width={1920}
    height={960}
  />
);

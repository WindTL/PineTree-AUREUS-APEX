export type SceneAssets = {
  landscape: CanvasImageSource;
  squirrel: CanvasImageSource;
};

async function loadImage(src: string) {
  const image = new Image();
  image.src = src;
  await image.decode();
  return image;
}

export async function loadScene(landscapeUrl: string, squirrelUrl: string): Promise<SceneAssets> {
  const [landscape, squirrel] = await Promise.all([loadImage(landscapeUrl), loadImage(squirrelUrl)]);
  return {landscape, squirrel};
}

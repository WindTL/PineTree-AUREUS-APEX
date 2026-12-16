import {readFile, writeFile} from "node:fs/promises";
import {fileURLToPath} from "node:url";
import {build} from "esbuild";

const entry = fileURLToPath(new URL("./player.ts", import.meta.url));
const [landscape, squirrel] = await Promise.all([
  readFile(new URL("../public/moonlit-forest.webp", import.meta.url)),
  readFile(new URL("../public/red-squirrel.webp", import.meta.url)),
]);
const webpData = (buffer) => JSON.stringify("data:image/webp;base64," + buffer.toString("base64"));
const {outputFiles: [bundle]} = await build({
  entryPoints: [entry],
  bundle: true,
  write: false,
  minify: true,
  format: "esm",
  target: "es2022",
  define: {LANDSCAPE_URL: webpData(landscape), SQUIRREL_URL: webpData(squirrel)},
});

const page = `<!doctype html>
<html lang="zh-Hant">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>PineTree 動態森林</title>
<style>
  :root {
    color-scheme: dark;
    font-family: "Segoe UI", "Microsoft JhengHei", system-ui, sans-serif;
    background: #0a171e;
    color: #e9e6d7;
  }
  * { box-sizing: border-box; }
  body { margin: 0; padding: clamp(16px, 4vw, 48px) 16px; }
  main { width: min(100%, 1450px, max(680px, calc((100svh - 154px) * 2))); margin: 0 auto; }
  h1 { margin: 0 0 15px; font-size: clamp(19px, 2.4vw, 29px); font-weight: 500; letter-spacing: .07em; }
  .player { overflow: hidden; border: 1px solid #39504c; border-radius: 10px; background: #101f25; box-shadow: 0 18px 70px #0005; }
  canvas { display: block; width: 100%; height: auto; aspect-ratio: 2; }
  #status { padding: 0 10px; color: #edb9a0; }
  .controls { display: flex; align-items: center; gap: clamp(8px, 2vw, 18px); padding: 10px; border-top: 1px solid #304541; }
  button { border: 1px solid #476058; border-radius: 6px; background: #1b3135; padding: 8px 11px; color: inherit; font: inherit; font-size: 14px; white-space: nowrap; cursor: pointer; }
  button:hover { background: #294145; }
  :focus-visible { outline: 2px solid #e4cb90; outline-offset: 3px; }
  input { flex: 1; width: 0; accent-color: #e4cb90; }
  output { color: #c3cabe; white-space: nowrap; font-size: 13px; font-variant-numeric: tabular-nums; }
  .player:fullscreen { display: flex; flex-direction: column; justify-content: center; background: #071017; }
  .player:fullscreen canvas { max-height: calc(100% - 60px); object-fit: contain; }
</style>
<main>
  <h1>PineTree 動態森林</h1>
  <section class="player" aria-label="森林動畫播放器">
    <canvas width="1440" height="720" role="img" aria-label="細雨落在月光下的湖面。瀑布落入湖中，螢火蟲在森林裡飛舞，小松鼠停在岸邊。"></canvas>
    <p id="status" role="status" hidden>無法載入森林畫面。</p>
    <div class="controls">
      <button id="play" type="button" disabled>播放</button>
      <input id="position" type="range" min="0" max="359" value="0" aria-label="播放進度" disabled>
      <output for="position">0:00 / 0:12</output>
      <button id="fullscreen" type="button">全螢幕</button>
    </div>
  </section>
</main>
<script type="module">${bundle.text}</script>
</html>
`;

await writeFile(new URL("../preview.html", import.meta.url), page, "utf8");

import {createForest} from "../src/forest-art";
import {loadScene} from "../src/scene-assets";

declare const LANDSCAPE_URL: string;
declare const SQUIRREL_URL: string;

const canvas = document.querySelector("canvas")!;
const position = document.querySelector<HTMLInputElement>("#position")!;
const play = document.querySelector<HTMLButtonElement>("#play")!;
const fullscreen = document.querySelector<HTMLButtonElement>("#fullscreen")!;
const timecode = document.querySelector<HTMLOutputElement>("output")!;
const player = document.querySelector<HTMLElement>(".player")!;
const ctx = canvas.getContext("2d", {alpha: false});
const status = document.querySelector<HTMLElement>("#status")!;

if (!ctx) throw new Error("Canvas 2D is unavailable");

const assets = await loadScene(LANDSCAPE_URL, SQUIRREL_URL).catch((error: unknown) => {
  status.hidden = false;
  throw error;
});
const paint = createForest(ctx, assets);
const frames = 360;
const fps = 30;
let frame = 0;
let playing = false;
let started = 0;
let request = 0;

function show(next: number) {
  frame = next;
  paint(frame / frames);
  position.value = String(frame);
  const elapsed = String(Math.floor(frame / fps)).padStart(2, "0");
  timecode.value = "0:" + elapsed + " / 0:12";
  position.setAttribute("aria-valuetext", elapsed + " 秒");
}

function tick(now: number) {
  const next = Math.floor((now - started) * fps / 1000) % frames;
  if (next !== frame) show(next);
  request = requestAnimationFrame(tick);
}

function setPlaying(next: boolean) {
  cancelAnimationFrame(request);
  playing = next;
  play.textContent = playing ? "暫停" : "播放";
  if (playing) {
    started = performance.now() - frame * 1000 / fps;
    request = requestAnimationFrame(tick);
  }
}

play.addEventListener("click", () => setPlaying(!playing));
position.addEventListener("input", () => {
  show(position.valueAsNumber);
  if (playing) started = performance.now() - frame * 1000 / fps;
});
fullscreen.hidden = !document.fullscreenEnabled;
fullscreen.addEventListener("click", async () => {
  if (document.fullscreenElement) await document.exitFullscreen();
  else await player.requestFullscreen();
});
document.addEventListener("fullscreenchange", () => {
  fullscreen.textContent = document.fullscreenElement ? "退出全螢幕" : "全螢幕";
});

play.disabled = false;
position.disabled = false;
show(0);
setPlaying(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);

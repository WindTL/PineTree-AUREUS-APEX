# PineTree 動態森林

12 秒的湖畔夜景循環，以提供的森林圖為背景。樹葉隨風擺動，細雨與瀑布落向湖面，水波擾動月光倒影，螢火蟲在小松鼠身邊明滅。

用瀏覽器開啟 `preview.html` 即可離線播放、暫停、拖曳進度或切換全螢幕。

Remotion 合成的 ID 是 `PineTreeForest`，解析度是 1920 × 960，影格率是 30 fps。採用原圖的 2:1 比例。

```powershell
npm ci
npm run dev
```

修改動畫後，執行 `npm run preview:offline` 以更新離線預覽。

## 素材

- `public/moonlit-forest.webp` 來自使用者提供的森林圖。
- `public/red-squirrel.webp` 由內建 ImageGen 生成，並以 WebP 保存透明背景。

<details>
<summary>松鼠的生成提示詞</summary>

> Generate a single asset, a transparent PNG cutout for animation over a detailed painterly realistic midnight forest. One anatomically realistic, small Eurasian red squirrel (Sciurus vulgaris), side profile facing LEFT, alert on all four paws with forequarters slightly lifted, seated compactly on hind paws, with a large distinct bushy tail arcing up behind it to the RIGHT, ear tufts, and visible paws. Isolated subject, precisely edged and in full view including tail and feet, with generous clear space all around. Ground plane is implied only; no cast shadow, log, plants, scene, text or other visible background, true alpha. Dim cool blue-silver moonlight coming from upper left with subtle warm rust and chestnut detail deep in the fur, muted highlights, dark detailed fur, realistically integrated into a nocturnal environment. Natural proportions and high quality fur texture, visually readable in a small sprite. No collar, clothes, cartoon exaggeration, or pose sheet.

</details>

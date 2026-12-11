# Watchlist 板塊與主題分類審計

- 審計日期 2026-12-06
- 適用範圍為 `index.html` 內建的 90 個 Watchlist 代號
- 分類結構版本 2

## 結論

- 內建代號：90
- 至少有一個分類：90
- 未分類：0
- 重複代號：0
- 分類方式：允許一個代號同時屬於多個投資主題，不以單一 GICS 板塊強制互斥。

網站會在板塊篩選列顯示 `分類覆蓋 90/90 · 未分類 0`。新加入或匯入但尚未分類的自訂代號，不會被程式臆測分類，而會出現在「其他／未分類」篩選中，讓使用者在「管理分類」內確認後再加入適當群組。

## 分類覆蓋

| 分類 | 代號數 |
|---|---:|
| Core Index & ETFs | 10 |
| Semiconductors & AI Hardware | 20 |
| AI Infrastructure & Power | 9 |
| Quantum Computing | 4 |
| Core Technology | 9 |
| AI Software & Platforms | 12 |
| Healthcare & Medtech | 8 |
| Space & Emerging Technology | 5 |
| Consumer, Media & Commerce | 6 |
| Industrials & Automation | 16 |
| Robotics, EV & Autonomy | 4 |
| Materials & Mining | 3 |
| Financials & Market Data | 2 |
| Cash & Income | 4 |
| Macro / Index / FX / Crypto | 5 |

分類數量相加會大於 90，因為跨主題公司會保留多重歸屬。例如：

- `TSLA`、`TSLA.TO`：AI Software & Platforms、Consumer, Media & Commerce、Robotics, EV & Autonomy。
- `PLTR`、`PLTR.TO`：Core Technology、AI Software & Platforms。
- `VRT`、`VRT.TO`：AI Infrastructure & Power、Industrials & Automation。
- `AVAV`：Space & Emerging Technology、Industrials & Automation、Robotics, EV & Autonomy。

## 特殊代號查核

下列較容易因名稱、上市狀態或業務變動而誤判的代號，已另行核對：

- `QNT`：Quantinuum，歸入 Quantum Computing。依據：[Quantinuum IPO 公告](https://www.quantinuum.com/press-releases/quantinuum-announces-closing-of-upsized-initial-public-offering)。
- `CEV`：Eaton Vance California Municipal Income Trust，歸入 Cash & Income。依據：[基金資料](https://www.argusfa.com/en/funds/cev/)。
- `CBRS`：Cerebras Systems，歸入 Semiconductors & AI Hardware。依據：[Cerebras 公司資料](https://www.cerebras.ai/cbrs)。
- `SPCX`：SpaceX，歸入 AI Software & Platforms、Space & Emerging Technology。依據：[SpaceX 投資者 FAQ](https://ir.spacex.com/faqs-and-contact/)。

分類只是 Watchlist 導航和比較工具，不構成投資建議，也不取代發行人、交易所或指數供應商的正式行業分類。

## 可重複審計

在 Repository 目錄執行：

```powershell
npm.cmd run audit:groups
```

審計器會從 `index.html` 讀取內建 Watchlist，再和 `web/terminal-settings.mjs` 的分類定義比對。以下任一情況會回傳非零結束碼，讓本機測試或 CI 阻止錯誤通過：

- 內建代號不是 90 個。
- 任一內建代號沒有分類。
- 任一分類內出現重複代號。

完整回歸測試：

```powershell
npm.cmd test
python scripts\test_terminal_ui.py --base http://127.0.0.1:8787/
```

其中瀏覽器測試涵蓋多選分類、分類狀態保存、未分類篩選、分類管理入口及表格列數。

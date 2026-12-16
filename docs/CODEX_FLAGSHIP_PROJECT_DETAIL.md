# AUREUS APEX v3.0 帝金旗艦指揮中心 · Project Detail

## 專案資料

| 欄位 | 填寫內容 |
| --- | --- |
| 專案名稱 | **AUREUS APEX v3.0 帝金旗艦指揮中心** |
| 專案描述 | 維護 Windows 本機行情指揮中心，涵蓋 Market overview、Watchlist、板塊與催化劑、郵件提醒及 V10.1 行情匯出。用小步變更、回歸測試與 GitHub Actions 交付 VIP 升級。 |
| 類型 | Codex Local Project |
| Primary folder | 本機 `PineTree-AUREUS-APEX` 儲存庫根目錄，可用 `git rev-parse --show-toplevel` 確認 |
| GitHub | [WindTL/PineTree-AUREUS-APEX](https://github.com/WindTL/PineTree-AUREUS-APEX) |
| 目前維護分支 | [feature/v3.0-sovereign-flagship](https://github.com/WindTL/PineTree-AUREUS-APEX/tree/feature/v3.0-sovereign-flagship) |
| 本機入口 | Windows、Node.js 22 以上、`npm.cmd start`、`http://127.0.0.1:8787/` |
| 時間基準 | America/Toronto。行情資料另外保留實際交易時段及原始報價時間。 |
| 專案指令 | 根目錄 [AGENTS.md](../AGENTS.md) 連到 [Flagship Instructions](CODEX_FLAGSHIP_INSTRUCTIONS.md) |

## 維護地圖

| 功能 | 入口與相關程式 |
| --- | --- |
| Windows 啟動與本機服務 | `OPEN_AUREUS_APEX.bat`、`server.mjs` |
| Market overview、Watchlist、分組、篩選及主題 | `index.html`、`web/terminal.mjs`、`web/terminal-settings.mjs`、`web/terminal.css` |
| 報價、交易日期與時段、百分比基準 | `lib/unified-price-engine.mjs`、`lib/market-time.mjs`、`lib/terminal-session.mjs`、`lib/yahoo-provider.mjs`、`lib/alpaca-provider.mjs` |
| 板塊、市場廣度、優先排行、催化劑 | `lib/market-intelligence.mjs`、`lib/market-catalysts.mjs`、`lib/catalyst-bulletin.mjs`、`lib/sec-catalyst-feed.mjs` |
| 行情快照與 V10.1 匯出 | `lib/market-snapshot.mjs`、`server.mjs`。以目前的 `aureus_apex_market_snapshot` schema 為相容性基準。 |
| 郵件價格提醒 | `lib/price-alerts.mjs`、`lib/alert-mail.mjs`、`scripts/price-alerts.mjs`。本機規則、SMTP 設定與實際投遞分別檢查。 |
| 測試與版控 | `test/`、`scripts/test_terminal_ui.py`、`.github/workflows/flagship-tests.yml` |

## 日常維護

1. 核對分支、工作區差異和最新的相關 CI 結果。對照使用者提供的錯誤、時間和代號重現問題。
2. 依症狀檢查相關路徑。行情比對查看交易日、時段、時間戳、來源與有效覆蓋率。介面問題查看瀏覽器設定及重現步驟。發信問題查看提醒狀態和條件是否達標。
3. 能在本機可逆修復的問題直接處理。已知供應商延遲、資料缺值、無法連線或超出授權的操作要明確說明。
4. 驗證相關路徑，回報變更、結果與待補驗證。有授權發布時再提交、推送，並檢查遠端執行結果。

```powershell
git status --short --branch
npm.cmd test
npm.cmd run audit:groups
```

網站啟動後可用 `python scripts/test_terminal_ui.py --base http://127.0.0.1:8787/` 執行本機 Edge 介面測試。該功能分支每次 push 的 Windows CI 執行 `npm ci`、`npm test` 與 `npm run audit:groups`。實盤時段覆蓋仍依 [發布門檻](V3_FLAGSHIP.md#release-gates) 留存實際證據。 [GitHub Actions](https://github.com/WindTL/PineTree-AUREUS-APEX/actions/workflows/flagship-tests.yml)

## VIP 升級優先項目

1. **報價品質與監控。** 讓使用者容易辨認過期或不可比較的價格、交易時段差異、來源中斷與影響範圍。
2. **指揮中心操作效率。** 提高關鍵卡片、Watchlist、事件與分組的可讀性。維持手機操作、鍵盤導覽及外觀偏好。
3. **告警操作。** 改善使用者設定、送達追蹤及故障診斷。保留條件一致性與同日去重，使用測試傳輸驗證流程。
4. **可靠發布。** 以有明確驗收標準的小批次交付，維持匯出相容性、可信的執行結果及可逆的回退路徑。

## 可直接開新聊天的起始提示

**日常維護**

> 讀取這個儲存庫的 AGENTS.md 和旗艦專案文件。檢查目前分支、測試、Watchlist 分類與該分支最近的 Actions。針對我提供的問題重現並修正，回報實際驗證結果與待補驗證。

**VIP 升級**

> 為 AUREUS APEX v3.0 改善【功能】。使用情境是【誰在什麼時候使用】。驗收標準是【可觀察的結果】。保留既有設定、報價語義及 V10.1 匯出相容性。完成後回報測試、風險和回退方式。

## Codex 本機專案設定

在 Codex 左側選擇 **Projects → + → Local**，用上表的名稱與 Primary folder 建立。從專案開始新的聊天時，Codex 以主資料夾的 `AGENTS.md` 取得旗艦指令入口。若沿用同一個工作目錄的既有本機專案，依維護或投資研究目標各開獨立聊天。 [Codex 本機專案](https://learn.chatgpt.com/docs/projects) · [AGENTS.md 專案指令](https://learn.chatgpt.com/docs/agent-configuration/agents-md)

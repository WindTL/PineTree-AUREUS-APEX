# AUREUS APEX v3.0 候選版交付紀錄

## 基準與上線範圍

- 開發分支 `feature/v3.0-sovereign-flagship`。
- 審計基準為 GitHub `main` 的 `7fa85c6d4b2636b0a0a35b5ba3e4c8e3a2d6a90a`，標籤 `v3.0-baseline-v2.0.1`。當時 README、介面與伺服器均標示 v2.0.1，npm 套件仍標為 2.0.0。
- 基準工作區的 38 項 Node 測試通過。預設觀察清單為 90 個唯一代號，原順序和 13 欄排序可用。舊版已有 CSV 匯入、自動刷新、按需日圖、診斷、手動 Yahoo 隔夜觀察和 V10.1 下載。舊版刷新會在 100 檔上限截去補充市場代號。
- 維持獨立候選分支。正式 `main` 的升級以實盤門檻為準。

## 模組與資料流

| 檔案 | 職責 |
| --- | --- |
| `server.mjs` | 迴路主機、既有行情收集和防限流流程、固定靜態資源路由、按需歷史圖、完整終端請求範圍 |
| `lib/terminal-session.mjs` | 重用既有東岸交易日曆、下一時段倒數、比較窗口及參考代號 |
| `lib/market-intelligence.mjs` | 廣度、方向、VIX、摘要、事件、相對回報、優先分數、行情健康 |
| `lib/terminal-alerts.mjs` | 警報門檻、事件去重、解除及匯出完整度檢查 |
| `index.html`、`web/terminal.mjs` | 共用一個刷新結果的桌面／手機介面、原有 watchlist 與匯出、詳情和設定 |
| `web/terminal.css`、`web/apex.svg` | 曜石帝金設計、四套替代主題、原創標誌和響應式排版 |
| `web/terminal-settings.mjs`、`web/market-memory.mjs` | 設定遷移和白名單匯入、IndexedDB 行情觀察及警報／匯出歷史 |
| `scripts/live-validation.mjs`、`scripts/test_terminal_ui.py`、`test/market-intelligence.test.mjs` | 實盤一致性、Edge 操作回歸、純模組回歸 |

瀏覽器和 API 端點共用原有 `lib/market-snapshot.mjs`。報價正規化、參考價選取、盤後來源、Yahoo Chart 修復、連續 FX／加密資產、既有快取及限流仍由原模組處理。UI 排序、搜尋、篩選、主題和視圖選擇都在本機運算。詳情圖針對個別代號按需請求，既有批次日圖功能保留。

廣度與排行榜依已選時段、交易日、有效報價、基準日期與基準類型建立可比較集合。同時出現多個基準日期時採用同一最大集合。歷史榜只採指定時段結束前後 30 分鐘內的有效觀察，並標示日期。相對表現是回報差，單位為百分點。配對須同一窗口、比較基準日、相容的時間語義，報價相距最多 15 分鐘。跨幣種結果標示各自本幣回報。5、15、60 分鐘動量使用相同時段、幣種、來源及基準的實際觀察，至少有前段、區間內和末端三個樣本。

## Attention Score

分數表示情報優先度。每項按比重取整，合計上限 100，缺失項顯示 N/A。價格異動與相對表現採較高的已加權分數為共同預算。範例為價格項 15、相對項 20 時，只加總 20 分。

| 分項 | 預設上限 | 計算 |
| --- | ---: | --- |
| 正常盤異動 | 25 | 絕對回報線性計至 8% |
| Extended 異動 | 15 | 絕對回報線性計至 5%，與正常盤項互斥 |
| 相對表現 | 15 | 絕對差值線性計至 5 個百分點，扣除價格項已計的分數 |
| 財報 | 15 | 7 天內已確認滿分，估計或未確認半分 |
| 52 週範圍 | 10 | 距離已驗證高低點愈近分數愈高，達設定距離後為 0 |
| Core Watch | 10 | 使用者明確標記 |
| 股息事件 | 5 | 7 天內已確認的除息、記錄或付款事件 |
| 短期加速 | 5 | 5 分鐘回報與先前 10 分鐘同期速度之差，絕對差線性計至 2 個百分點 |

獨立 Data Attention 對缺最新價、缺正常盤價、缺基準、過期、供應商異常、漲跌幅不一致或無效時間分別加分。Core Watch 若已有資料問題再加 10 分，上限 100。具體原因可在 Priority Queue 的 Data Issues 或個股詳情查看。

## Alert Rules

- 市場。VIX 預設嚴格大於 25。有效指數變動絕對值達 2%，可比較廣度跌家較漲家多至少 30 個百分點，至少兩個 Core Watch 觸及跌幅門檻，或有效覆蓋率低於 60%。
- 個股。正常盤漲跌幅達 ±5%，Extended 絕對值達 3%，距驗證後的 52 週高低點 3%／5% 內，或 7 天內的財報與已確認股息事件。
- 數據。最新、正常盤或參考價缺失、過期、時間錯誤、漲跌不一致、供應商異常、限流或匯出缺值。
- 同一規則、代號和事件日期／時段組成識別碼。條件解除後記錄 Resolved，15 分鐘內再次成立延續原事件。可確認、延後一小時或隱藏。同一條件仍成立時保留原狀態。可清除已解除紀錄。瀏覽器開啟時才執行，通知需瀏覽器許可。

## 事件與 52 週資料

Yahoo 的 quote 欄位可在雷達顯示財報候選日期、範圍與付款日期。付款日期維持 Unverified，未能證實的下一次除息日、記錄日及年度股息率維持 N/A。歷史圖中的最後一次實際派息獨立顯示。交易所或供應商的歷史行情會受日曆、來源延遲及可用區間限制。

在設定下載證據模板。使用者可填入券商公告或發行人公開公告所載日期與來源，並核對當日價格尺度後匯入 52 週高低點。

| 項目 | 欄位 |
| --- | --- |
| 檔案 | `version: 1`、`events` 陣列、`ranges` 物件 |
| 事件 | `symbol`、`kind`（`earnings`、`ex-dividend`、`record` 或 `payment`）、`date`、可選 `end`、`confidence`、HTTPS `source` |
| 額外事件資訊 | 可選 `amount`、`currency`；財報只在來源確認時填 `timing: "BMO"` 或 `"AMC"` |
| 52 週範圍 | 以代號為鍵，填 `low`、`high`、`currency`、`basis: "split-adjusted"`、`asOf`（比較觀察的交易日）及 HTTPS `source` |

來源日期與確認等級由匯入者核對。系統審查格式、時段、幣別、交易日期和資料齊備度。原 Watchlist 的 Yahoo 52 週區間照常顯示。只在已取得公司行動可比基準的範圍上啟動距離評分或警報。

## 驗證與操作

- `npm.cmd test` 在 Node 26.13.1 及 22.23.5 各通過 51 項，含工作區原有的一項研究工作流測試。
- `node --test workflow\test\aureus-workflow.test.mjs` 可驗證工作區既有研究工作流。候選分支只提交網站升級。
- `python scripts\test_terminal_ui.py --live --screenshots artifacts` 驗證 Edge 介面和本地篩選、排序、匯出、欄位、主題、時段、版面、CSV 及警報。固定測試行情與實盤瀏覽器分開執行。
- 2026-12-03 的正常盤實測，NVDA、VOO、QQQ、^VIX 的 Yahoo Quote 與 Chart 均在匹配時間及價格容差內。實盤 UI 下載含 93 個代號。100 個自訂代號的瀏覽器測試產生 109 列，維持 watchlist 順序。
- Windows Edge 介面在 3840、2560、1920、1440、1024、768、390 px 寬度檢查。手機表格可橫向捲動，詳情滿版。
- 90 檔瀏覽器固定樣本中，一次文字篩選為 3 ms、排序為 16 ms。12 次情報模組與表格更新的中位數為 33 ms，最長 47 ms。瀏覽器 UI 時間與外部行情等待時間分開。長時間記憶體、資源上限及不同機器上的延遲仍需量測。
- 本機固定迴路、資源白名單、CSP、外來 Host 與非 GET 請求拒絕、匯入內容跳脫、JSON 來源驗證及檔案大小限制均有針對性驗證。執行成本維持 0 CAD／月。

### Windows 啟動與回退

在現有安裝資料夾停止舊服務後，檢出候選分支。首次切換後可照常雙擊 `OPEN_AUREUS_APEX.bat`，或執行 `npm.cmd start`。瀏覽器重新載入 `http://127.0.0.1:8787/`，必要時以 Ctrl+F5 更新介面。

```powershell
git fetch origin
git switch --track origin/feature/v3.0-sovereign-flagship
npm.cmd start
```

回退時在服務視窗按 Ctrl+C。切回主分支後啟動即可。若要精確重現審計基準，用 `git switch --detach v3.0-baseline-v2.0.1` 後執行 `npm.cmd start`。分離標籤的測試用 `npm.cmd start`，因為 BAT 會先快轉更新所在分支。原有瀏覽器 watchlist、報價與手動匯入使用既有鍵，新增設定和觀察歷史使用獨立儲存。

## Release gates

| 門檻 | 狀態 | 證據／缺口 |
| --- | --- | --- |
| REPOSITORY_AUDIT_PASS | PASS | GitHub `main` SHA 和本地基準一致 |
| DATA_INTEGRITY_REGRESSION_PASS | PASS | 原有時間、回退、限流、歷史、基準、FX／幣價及缺值回歸 |
| INTELLIGENCE_ENGINE_PASS | PASS | 時段分組、價格基準、權重、日期、警報與缺值測試 |
| UI_FUNCTIONAL_PASS | PASS | 實際 Windows Edge，含固定行情與實盤下載 |
| RESPONSIVE_LAYOUT_PASS | PASS | 七種視窗尺寸及手機全寬詳細面板 |
| EXPORT_SCHEMA_PASS | PASS | 現行 v1.0 schema、保留原始順序、缺值、報價語義及匯率方向 |
| SECURITY_CHECK_PASS | PASS | 本次本機 HTTP 與匯入邊界檢查 |
| PERFORMANCE_CHECK_PASS | PENDING | 短測通過。長時間資源使用與實盤效能分佈尚未量測 |
| WINDOWS_RUNTIME_PASS | PASS | Node 26、8787、服務重啟、原 BAT 冷啟動及 Edge 下載。Node 22 通過測試套件 |
| LIVE_REGULAR_DATA_PASS | PASS | 2026-12-03 四個代號達 Yahoo 端點一致性條件 |
| LIVE_EXTENDED_DATA_PASS | PENDING | 正常盤驗證期間尚未到盤前／盤後 |
| LIVE_OVERNIGHT_DATA_PASS | PENDING | 正常盤驗證期間尚未到真正隔夜時段 |
| RELEASE_READY | PENDING | 候選分支交付。保留發布門檻 |

尚待補驗的其他情境包括不同券商或獨立交易所報價交叉比對、特殊臨時休市，以及免費供應商的區間／隔夜覆蓋。發行人已確認的財報、股息和企業行動調整資料依可取得來源或本地匯入。此候選版點擊路徑和更新時間已實測，3／10／30／60 秒的日常掃描目標尚未進行使用者時限測試。

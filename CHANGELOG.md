# Changelog

## 3.3.0 · 懸浮窗波動分析

- 在 Market overview 或自選股代號停留，直接查看美加股票及 ETF 的五分鐘漲跌、同時段指數、相對差距和大額成交狀態。切換時間後按「完整分析」會沿用所選時段。
- 僅在缺少資料時補讀日內圖。懸浮不會自動查詢逐筆成交。已連接 Alpaca 的美股可按「查大單」，其他情況可在完整分析匯入 CSV。

## 3.3.0 · 個股波動分析

- 點選美加股票或 ETF 代號，查看同一正常盤五分鐘的個股與指數漲跌。預設選已取得的完整區間中開收漲跌幅絕對值最大的一段，可改選時間。美股用 S&P 500、Nasdaq Composite，加股用 TSX。指數同向只能表示共同變動。未滿 0.05% 視為持平，同向且個股漲跌幅絕對值超過各指數至少 0.5 個百分點時另標示。
- 單筆大額成交門檻可選 10 萬、50 萬、100 萬掛牌幣別。美股可按需讀取 [Alpaca SIP 歷史行情](https://docs.alpaca.markets/us/docs/market-data-faq)，僅查結束至少 16 分鐘的時段。需要本機環境的 APCA_API_KEY_ID 及 APCA_API_SECRET_KEY，沿用現有 Alpaca 設定。沒有金鑰時不查詢。加股與美股均可匯入本機市場逐筆 CSV。欄位及時間格式見「判讀方法與資料格式」，請勿使用私人帳戶交易紀錄。
- 以成交前兩秒內買賣一檔推估主動方向，單一方向金額佔達門檻成交金額至少 60% 才標為偏買或偏賣。可展開三筆最大成交前後 30 秒的價格變動。未分類金額保留在分母。成交方向、機構身分及因果關係均不可由同時段漲跌確證。
- 功能不改動報價、提醒或研究匯出。重啟本機服務並重新整理後生效。

## 3.3.0 · 雷達參考、預覽與量價異動更新

- 調整首頁、導覽、淺色主題及手機排版。桌面懸浮預覽依螢幕空間移至股票側邊，加寬至最多 820 像素，寬度足夠時並排顯示兩張走勢圖。可按 Esc 或右上角關閉。
- 雷達當前分類沒有訊號時，最多列出五檔正常盤參考，保留資料日期、延遲標示及 52 週區間基準。僅作瀏覽，不計入訊號、簡報或提醒。可按「前往日線掃描」檢查自選股日線。
- 點擊美加股票或 ETF 代號查看「量價異動」。沿用 5 分鐘同期量比及一年日線。最近五個完整交易日以正常盤報價日的前一交易日為止，逐日與之前 20 個交易日的均量比較。達兩倍標記突增，最近至少連續兩日達 1.5 倍且收盤同向漲跌標記持續放量。遇缺漏、拆股、代號、前收或幣別不符時停算。
- 美股另附 Nasdaq 機構持倉及 SEC 申報連結，僅在點擊後開啟。量價異動不能判定交易者身分或波動原因。更新需要重啟本機服務並重新整理網頁。

## 3.3.0 · 每日市場簡報與基本面分析

- 首頁摘要顯示當前方向、VIX 相對前收變化、板塊強弱、雷達及當日已收錄日程。按「每日簡報」開啟完整版。自選股廣度採目前行情窗口，板塊依所選比較時段計算，每組至少兩檔可比。沿用既有市場方向規則和樣本檢查。
- 財報及美國經濟日程涵蓋美東今日至七天後。經濟日程選列[紐約聯儲經濟日曆](https://www.newyorkfed.org/research/calendars/nationalecon_cal)的上午發布項目，按月讀取，快取一小時。日曆請求不包含股票代號。按日期列出近期 SEC 申報、已收錄公告及附來源的本機消息，保留確認狀態。來源未啟用、月份缺漏及暫時無法連線會另行標示。
- 點選個股，在「基本面與估值」按「載入分析」。Yahoo Finance 基本面快取 30 分鐘，與多股比較共用。列出近 12 月及預估本益比、倍數差距、股價營收比、股價淨值比、EV/EBITDA、盈利與營收增長、利潤率、ROE、現金、借款及自由現金流。
- 估值試算以近 12 月每股盈餘乘以假設本益比，僅在報表日期可核實、報表及報價幣別相同且每股盈餘為正值時提供。試算不會寫入提醒、個股覆核或 V10.1 匯出。
- 測試使用固定樣本。安裝後重新啟動本機服務並重新載入。舊版本的版面設定仍可使用，隱藏摘要或關閉視窗即可收起新增內容。

## 3.2.0 · 異常行情雷達與多股比較

- 在 Market overview 下方查看自選清單異動。雷達只採用當前時段、通過驗證、未標示延遲且 5 分鐘內的美加股票及 ETF 報價。「—」代表樣本不足。可在版面設定中移除雷達。
- 約 5 分鐘漲跌達 3% 或約 15 分鐘達 4% 時標示急升或急跌。瀏覽器須先累積同時段、同幣別、同來源及同基準的有效觀察，且期間至少有一次中間觀察。
- 正常盤另檢查突破前 52 週高點、距該高點回調至少 20%，以及相對前收由跌 3% 轉升 1% 或相反的日內反轉。52 週高點沿用 Watchlist 日線掃描，略過拆股、缺漏或前收不符的歷史。
- 異常放量以已完成的 5 分鐘成交量達過去 5 至 10 個可用交易日同時段均量 3 倍為準。先取可見圖表，按「補掃量能」可分批檢查其他自選股。受省電模式、快取和供應商限流影響。
- 在雷達或 Watchlist 按「＋」選股票，再開啟「多股比較」。也可從詳情、固定比較進入或直接貼上 2 至 5 個代號。支援 1M、3M、YTD、1Y、3Y 和 5Y，可用滑鼠、觸控或鍵盤檢視每日數值。
- 走勢以 100 為起點，採今天以前美加市場共同交易日起訖。股票與 ETF 使用原幣調整收盤，S&P 500 使用價格指數。僅美元標的顯示對指數的報酬差。比較表另列最大回撤、年化波動、供應商提供的本益比與季度盈利增長。缺值顯示 N/A。
- 重新啟動本機服務後重新載入頁面即可使用。比較清單只保留在當前分頁，不修改 Watchlist、提醒規則或 V10.1 匯出。

## 3.1.0 · Market overview and Watchlist

- Arrange up to 18 overview cards by dragging or using the arrow controls in 自訂卡片. 還原預設 restores the nine original cards. Additional symbols stay outside Watchlist statistics and V10.1 exports.
- View the existing market tone, extended and regular prices, and intraday charts. Visible charts load in batches of up to three and respect provider backoff and power saving.
- Switch hover charts between 1D, 5D, 1M, 3M, YTD, 1Y, 5Y, and the original dual view. 固定比較 keeps up to two previews open in the current tab. On touch screens, use the detail drawer.
- Preview regular-session cumulative volume against the three-month average daily volume. The ratio can include a partial day. Provider 52-week ranges are indicative and do not change alert or ranking thresholds.
- Pin Watchlist rows with the diamond control. 異動前 10 ranks the current filtered list by absolute comparable percentage change in the selected session. 上次開啟 uses the first validated quotes from the previous page load in this browser, matching session and currency.
- The local service rereads allowed dashboard files when the browser reloads. Backend and provider changes still require a service restart.

## 3.0.0 · Sovereign Flagship Command Center candidate

- Added the session-aware market overview, bilingual rule summary, watchlist breadth, priority queue, benchmark-relative moves, heatmap, events, and data-quality alerts.
- Added the quick-detail drawer, lazy multi-range charts, five themes, four layouts, focus controls, grouping, saved filters, and column management.
- Added local IndexedDB observations, notification preferences, alert history, settings import and export, and history export.
- Extended V10.1 browser exports to all 100 watchlist symbols plus supplemental references with a backward-compatible readiness and intelligence object.
- Kept the v2.0.1 quote selection, validation, fallback, cache, and regular-reference rules. See [verification and release gates](docs/V3_FLAGSHIP.md#release-gates).

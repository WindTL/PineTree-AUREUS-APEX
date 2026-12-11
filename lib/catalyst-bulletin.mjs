// Dated public disclosures and reporting. These records expire from the radar automatically.
export const CATALYST_BULLETIN = [
  {
    symbol:'MOD', date:'2026-12-04', phase:'recent', kind:'acquisition', status:'reported',
    title:'傳三星就約 150 億美元現金收購進入後期談判',
    summary:'彭博引述知情人士稱，三星電子正就收購 Modexus Solutions 進行後期談判。',
    sourceName:'Bloomberg News', sourceUrl:'https://news.bloomberglaw.com/mergers-and-acquisitions/samsung-is-said-to-near-15-billion-deal-for-modexus-solutions',
    material:true,
    followUp:'留意雙方公布正式協議、修改條款或談判中止。若簽約，再核對每股對價、付款方式及交割條件。彭博稱最早可能在 12 月 7 日當週公布，日期仍待確認。',
    followUpUrl:'https://investors.modexussolutions.com/financials/sec-filings/default.aspx'
  },
  {
    symbol:'MOD', date:'2026-12-06', phase:'recent', kind:'acquisition', status:'reported',
    title:'三星受訪稱無法確認 MOD 收購報導',
    summary:'12 月 6 日，《韓國先驅報》引述三星方面回覆，表示無法確認相關消息。',
    sourceName:'The Korea Herald', sourceUrl:'https://www.koreaherald.com/article/10960428',
    material:false
  },
  {
    symbol:'MOD', date:'2026-12-04', phase:'recent', kind:'other', status:'reported',
    title:'媒體報導股價盤後一度升逾 50%',
    summary:'Barron’s 報導收購消息傳出後的盤後價格反應。百分比是報導時點的歷史觀察。',
    sourceName:'Barron’s', sourceUrl:'https://www.barrons.com/articles/samsung-modexus-ai-cooling-5a50ca8c',
    material:false
  },
  {
    symbol:'MOD', date:'2026-11-12', phase:'recent', kind:'acquisition', status:'reported',
    title:'傳三星正與當時的 Modine 討論收購',
    summary:'彭博在 11 月已報導初步收購接觸；這是 12 月後續報導之前的公開訊號。',
    sourceName:'Bloomberg News', sourceUrl:'https://www.bloomberg.com/news/articles/2026-11-12/samsung-is-in-talks-to-acquire-data-center-cooling-firm-modine',
    material:true
  },
  {
    symbol:'SPCX', date:'2026-12-04', phase:'recent', kind:'contract', status:'confirmed',
    title:'披露資料中心 GPU 設備融資租賃',
    summary:'SpaceX 在 12 月 4 日申報，已於 12 月 1 日簽署設備租賃協議。出租方擬分批採購並出租設備，總採購價最高約 513 億美元。',
    sourceName:'SpaceX Form 8-K', sourceUrl:'https://www.sec.gov/Archives/edgar/data/1181412/000162828026077444/spcx-20261201.htm',
    material:true
  },
  {
    symbol:'QNT', date:'2026-12-04', phase:'recent', kind:'filing', status:'confirmed',
    title:'提交最多約 1.27 億股轉售註冊',
    summary:'初步招股文件涵蓋特定股東的持股及可交換單位。須待登記生效方可按此轉售。若日後出現大量轉售，可能增加賣壓。',
    sourceName:'Quantinuum Form S-1', sourceUrl:'https://www.sec.gov/Archives/edgar/data/2110105/000162828026077513/qnt-20261204.htm',
    material:true, scenario:'downside', scenarioCondition:'轉售登記生效後，若股東實際大量出售，可能增加市場供給與賣壓。',
    followUp:'追蹤 SEC 登記生效通知及股東其後的持股變動披露。'
  },
  {
    symbol:'CBRS', date:'2026-12-01', phase:'recent', kind:'product', status:'confirmed',
    title:'與 NVIDIA 公布多年期 AI 推論合作',
    summary:'合作涵蓋推論軟件和機架整合，將 NVIDIA 系統與 Cerebras 晶圓級系統結合。公司稱客戶資料中心已開始部署。',
    sourceName:'Cerebras 公司公告', sourceUrl:'https://www.cerebras.ai/press-release/cerebras-and-nvidia-collaborate-to-accelerate-agentic-inference',
    material:true, scenario:'upside', scenarioCondition:'若後續部署形成具金額訂單或推高已公布的營收指引，才有額外的上行依據。',
    followUp:'追蹤合作部署的商業訂單、可披露的合約金額，以及下次財報對營收指引的更新。'
  },
  {
    symbol:'NVDA', date:'2026-12-01', phase:'recent', kind:'other', status:'confirmed',
    title:'公布與供應鏈夥伴擴大美國製造',
    summary:'NVIDIA 列出 Amkor、Corning、Lumentum、Micron 和 TSMC 等供應鏈夥伴及美國製造計畫。',
    sourceName:'NVIDIA 投資人關係', sourceUrl:'https://investor.nvidia.com/news/press-release-details/2026/NVIDIA-and-Partners-Expand-US-Manufacturing-Create-Jobs-and-Invest-in-American-Workers/default.aspx',
    material:false
  },
  {
    symbol:'AVGO', date:'2026-12-09', phase:'upcoming', kind:'earnings', status:'confirmed',
    title:'Broadcom 季度及全年財報',
    summary:'美股正常交易時段收市後公布，管理層電話會議為 17:00 ET。留意公司更新的業務展望。',
    sourceName:'Broadcom 投資人關係', sourceUrl:'https://investors.broadcom.com/news-releases/news-release-details/broadcom-inc-announce-fourth-quarter-and-fiscal-year-2026',
    material:true
  },
  {
    symbol:'COST', date:'2026-12-10', phase:'upcoming', kind:'earnings', status:'confirmed',
    title:'Costco 第一季財報',
    summary:'公司投資人日曆列出 FY2027 第一季財報發布日。',
    sourceName:'Costco 投資人日曆', sourceUrl:'https://investor.costco.com/events-and-presentations/default.aspx',
    material:true
  },
  {
    symbol:'MU', date:'2026-12-17', phase:'upcoming', kind:'earnings', status:'confirmed',
    title:'Micron 第一季財報',
    summary:'公司公布財報日期，電話會議定於 16:30 ET。',
    sourceName:'Micron 投資人關係', sourceUrl:'https://investors.micron.com/news/press-release/2026/Micron-Technology-to-Report-Fiscal-First-Quarter-Results-on-December-17-2026/default.aspx',
    material:true
  }
];

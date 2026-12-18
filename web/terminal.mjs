import {previewStats,volumeRatio} from './dashboard-view.mjs';
import {currentVolumeRatio} from '../lib/anomaly-radar.mjs';
import {dailyActivity,supportsPullbacks} from '../lib/watchlist-pullbacks.mjs';
import {buildIntelligence, COMPONENTS, EVENT_KINDS, freshness, quoteChange, validPoint} from '../lib/market-intelligence.mjs';
import {collectAlerts, exportReadiness, reconcileAlerts} from '../lib/terminal-alerts.mjs';
import {marketClock, TERMINAL_REFERENCES, terminalSymbols} from '../lib/terminal-session.mjs';
import {buildMarketSnapshot} from '../lib/market-snapshot.mjs';
import {LEADERSHIP_LABELS, profileFor, riskAssessment} from '../lib/security-profiles.mjs';
import {buildCatalystRadar, CATALYST_KINDS, normalizeCatalyst, selectCatalystCard} from '../lib/market-catalysts.mjs';
import {CATALYST_BULLETIN} from '../lib/catalyst-bulletin.mjs';
import {addDays, dateKey} from '../lib/market-time.mjs';
import {EXTRA_COLUMNS, LAYOUTS, MAX_IMPORT_BYTES, MODES, PRESETS, SESSIONS, SYMBOL, THEMES, WIDGETS,
  comparisonSymbol, importSettings, loadSettings, normalizeEvents, normalizeSettings, saveSettings, sourceLink} from './terminal-settings.mjs';
import {clearMemory, exportMemory, openMarketMemory, readSamples, readState, recordObservations,
  recordState, writeState} from './market-memory.mjs';

export {EXTRA_COLUMNS, MAX_IMPORT_BYTES, terminalSymbols};
const $ = id => document.getElementById(id);
export const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const number = x => typeof x === 'number' && Number.isFinite(x);
const decimal = (x,digits=2) => number(x) ? x.toFixed(digits) : '—';
const percent = x => number(x) ? (x > 0 ? '+' : '')+x.toFixed(2)+'%' : '—';
const points = x => number(x) ? (x > 0 ? '+' : '')+x.toFixed(2)+' pp' : 'N/A';
const price = (x,currency) => number(x) ? x.toLocaleString('en-US',{minimumFractionDigits:2,maximumFractionDigits:currency==='FX'?5:2}) : '—';
const color = x => x>0?'up':x<0?'down':'muted';
const FRESH = ['REALTIME','RECENT','DELAYED'];
const timeFormat = new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'});
const cardTime=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',month:'short',day:'numeric',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const clockFormat = new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
const time = x => Number.isFinite(Date.parse(x)) ? timeFormat.format(new Date(x))+' ET' : '—';
const options = (entries,value) => entries.map(([key,label])=>'<option value="'+esc(key)+'"'+(String(key)===String(value)?' selected':'')+'>'+esc(label)+'</option>').join('');
const empty = label => '<p class="empty">'+esc(label)+'</p>';
const symbolButton = (symbol,label=symbol) => '<button class="symbol-button" data-symbol="'+esc(symbol)+'">'+esc(label)+'</button>';
const PROFILE_TRIGGER = '.symbol-button[data-symbol], #cards .card[data-symbol]';
const formatMove = n => '<span class="number '+color(n)+'">'+percent(n)+'</span>';
const PREVIEW_TRENDS = {
  '5D':{title:'5D 近 5 日走勢',caption:'30 分鐘線 · 當日可能尚未收盤',image:'供應商 5D 30 分鐘價格走勢',bar:'30 分鐘線'},
  YTD:{title:'YTD 年初至今走勢',caption:'每日收盤 · 當日可能尚未收盤',image:'供應商 YTD 日線價格走勢',bar:'日線'},
  '5Y':{title:'5 年價格走勢',caption:'每週收盤 · 本週可能尚未收盤',image:'供應商週線價格走勢',bar:'週線'}
};
const CARD_NAMES = {'^GSPC':'S&P 500','^IXIC':'Nasdaq Composite','^VIX':'VIX','^VXN':'VXN','VOO':'VOO','TEC.TO':'TEC.TO','NVDA':'NVDA','USDCAD=X':'USD/CAD','BTC-USD':'Bitcoin'};
const LABELS = {up:'Large gain %',down:'Large loss %',extended:'Extended move %',high:'Near 52W high %',low:'Near 52W low %',
  earnings:'Earnings lead days',dividends:'Dividend lead days',index:'Index move %',breadth:'Breadth spread pp',coverage:'Minimum coverage %',vix:'VIX warning threshold'};
const GROUP_ZH = {funds:'核心指數與 ETF',semiconductors:'半導體與 AI 硬件',infrastructure:'AI 基建與電力',quantum:'量子計算',
  technology:'核心科技', 'ai-platforms':'AI 軟件與平台',health:'醫藥與醫療科技',space:'太空與新興科技',
  consumer:'消費、媒體與電商',industrials:'工業與自動化',autonomy:'機器人、電動車與自動駕駛',materials:'材料與礦業',
  financials:'金融與市場數據',income:'現金與收益',macro:'宏觀／指數／外匯／加密',ungrouped:'其他／未分類'};
const CATALYST_STATUS = {confirmed:'已公告',reported:'媒體報導 · 未確認',estimated:'日期估計',unverified:'待核實',observed:'已觀察'};
const CATALYST_DIRECTIONS = {upside:['上行留意','up'],downside:['下行留意','down'],'two-sided':['雙向波動','warn']};
const SEC_STATUS = {disabled:'SEC 自動公告尚未啟用',partial:'SEC 申報分批更新中',ready:'SEC 申報已更新',
  backoff:'SEC 暫停查詢，稍後重試',unavailable:'SEC 暫時無法連線',loading:'正在確認 SEC 申報狀態'};
const catalystKey = row => JSON.stringify([row.symbol,row.phase,row.kind,row.date,row.title]);

function catalystMarkup(row,{showSymbol=false,links=false,summary=true}={}) {
  const observed=row.kind==='price-move';
  const title=observed ? formatMove(row.change)+' <span>'+esc(row.title)+'</span>' : esc(row.title);
  const source=links && row.sourceUrl
    ? '<a href="'+esc(row.sourceUrl)+'" target="_blank" rel="noopener noreferrer">'+esc(row.sourceName)+'</a>'
    : esc(row.sourceName);
  const when=observed ? [row.date,row.session.replaceAll('_',' '),row.freshness,time(row.quoteTimestamp)].join(' · ')
    : row.date+(row.end?' 至 '+row.end:'')+' · '+CATALYST_KINDS[row.kind];
  return '<article class="catalyst-row"><div class="catalyst-meta">'+(showSymbol?symbolButton(row.symbol):'')+
    '<span class="catalyst-badge '+(row.status==='reported'?'warn':row.status==='confirmed'?'up':'')+'">'+
    esc(CATALYST_STATUS[row.status])+'</span><small>'+esc(when)+'</small></div>'+
    '<div class="catalyst-title">'+title+'</div>'+(summary&&row.summary?'<p>'+esc(row.summary)+'</p>':'')+
    '<small class="catalyst-source">'+source+'</small></article>';
}

function latestPriceDisplay(item) {
  const {p,q,status} = item || {};
  if (!p || status==='NO_QUOTE') return {text:'—',detail:'Latest price unavailable'};
  const unit = q?.currency==='PTS' ? 'PTS' : p.currency || q?.currency;
  const prefix = unit==='USD' ? 'US$' : unit==='CAD' ? 'C$' : '';
  const suffix = unit && !prefix && unit!=='FX' && unit!=='PTS' ? ' '+unit : '';
  const text = prefix+price(p.price,q?.currency)+suffix;
  return {text,detail:['Latest '+text,status,p.session,time(p.quoteTimestamp),p.source].filter(Boolean).join(' · ')};
}

export function saveDownload(value, filename) {
  const url = URL.createObjectURL(new Blob([JSON.stringify(value,null,2)],{type:'application/json;charset=utf-8'}));
  const anchor = document.createElement('a');
  anchor.href=url;
  anchor.download=filename;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function timingLabel(window) {
  return window.session.replaceAll('_',' ')+' · '+(window.date || '—')+(window.historical?' · historical':'');
}

function matches(item,quick,model) {
  const window = model.breadth.observations[item.symbol];
  switch (quick) {
    case 'priority': return item.score.score > 0;
    case 'core': return item.core;
    case 'gainers': return window?.change > 0;
    case 'losers': return window?.change < 0;
    case 'overnight': return Boolean(model.overnight.observations[item.symbol]);
    case 'earnings': return item.events.some(x=>x.kind==='earnings');
    case 'dividends': return item.events.some(x=>x.kind!=='earnings');
    case 'high': return item.distance?.high <= model.thresholds.high;
    case 'low': return item.distance?.low <= model.thresholds.low;
    case 'issues': return item.dataScore > 0;
    default: return true;
  }
}

function alignClock(now, next) {
  const sec = Math.max(0,Math.ceil((Date.parse(next)-now)/1000));
  return next ? [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(x=>String(x).padStart(2,'0')).join(':') : '—';
}

function quoteFields(p, currency) {
  const shown = p ? price(p.price,currency)+' · '+percent(quoteChange(p))+' · '+time(p.quoteTimestamp)+' · '+(p.freshnessStatus || 'UNVERIFIED') : '—';
  return esc(shown);
}

function chartMarkup(chart,{compact=false,range,quote}={}) {
  const display=range==='5D' && !compact ? null : PREVIEW_TRENDS[range];
  const points = chart?.points;
  if (!Array.isArray(points) || points.length<2 || !points.every(x=>number(x) && x>0)) {
    return empty(display?'N/A · 可用的'+display.bar+'資料不足。':'Chart unavailable for this range.');
  }
  const min=Math.min(...points),max=Math.max(...points);
  const line=points.map((p,i)=>(8+344*i/(points.length-1)).toFixed(2)+','+(max===min?72:132-116*(p-min)/(max-min)).toFixed(2)).join(' ');
  const trend=chart.trend;
  const graphic='<svg class="'+(compact?'security-trend-chart':'drawer-chart')+' '+color(trend)+
    '" viewBox="0 0 360 148" preserveAspectRatio="none" role="img" aria-label="'+
    (display?.image || 'Observed provider chart closes')+
    '"><path d="M8 16H352 M8 74H352 M8 132H352" stroke="var(--line)" stroke-dasharray="4 4"/><polyline fill="none" stroke="currentColor" stroke-width="1.8" vector-effect="non-scaling-stroke" points="'+line+'"/></svg>';
  if (display) {
    const endpoint=(date,value)=>'<span><small>'+esc(dateKey(date || '',quote?.profile?.zone) || '日期 N/A')+
      '</small><b>'+esc(price(value,quote?.currency))+'</b></span>';
    const title=range==='YTD'?'YTD 漲跌':'期間漲跌';
    const reason=range==='YTD' && (chart.trendReason==='MISSING_YEAR_BASE'?'去年最後交易日收盤價待核對。':
      chart.trendReason==='SPLIT_IN_PERIOD'?'今年有拆股，漲跌基準待核對。':'');
    return graphic+'<div class="security-trend-values" role="group" aria-label="首末'+display.bar+'日期及價格">'+endpoint(chart.start,points[0])+
      '<span><small>'+title+(chart.currency?' · '+esc(chart.currency):'')+'</small><b class="'+color(trend)+'">'+
      (number(trend)?percent(trend):'N/A')+'</b></span>'+endpoint(chart.end,points.at(-1))+'</div>'+
      (reason?'<p class="micro">'+reason+'</p>':'')+(compact?'':'<p class="micro">'+display.caption+'</p>');
  }
  return graphic+
    '<p class="micro">'+esc(time(chart.start))+' → '+esc(time(chart.end))+' · Provider bar closes · '+percent(chart.trend)+'</p>';
}

function eventMarkup(event) {
  const source=sourceLink(event.source);
  return esc(EVENT_KINDS[event.kind]+' · '+event.date+(event.end?' to '+event.end:'')+' · '+event.confidence+
    (event.timing?' · '+event.timing:'')+(number(event.amount)?' · '+event.amount+' '+(event.currency || ''):''))
    +' · '+(source?'<a href="'+esc(source)+'" target="_blank" rel="noopener noreferrer">Source</a>':esc(event.source));
}

export function createTerminal(bridge) {
  let settings = loadSettings(localStorage);
  let quotes={}, symbols=[], metadata={}, model, items={}, samples={}, observed=false;
  let alertRecords={}, readiness=null, provider=null, previousState=null, previousExport=null, memoryStatus='';
  let drawerSymbol=null, chartRange='1D', drawerChart=null, chartError='', chartLoading=false, chartToken=0, showExplanation=false;
  let drag=null, audio=null, cachedClock=null, clockMinute=-1, lastRefreshModel=0, settingsSection='all';
  let profileAnchor=null, profileTimer=null, profileCloseTimer=null, switchTimer=null;
  let radar=null, secFeed={status:'loading',events:[]}, secInFlight=false, secScope='', nextSecCheck=0;
  let persistQueue=Promise.resolve(), memoryEpoch=0;
  const memory = openMarketMemory(globalThis.indexedDB).catch(error=>{memoryStatus=error.message;return null});
  const visible = key => !$(key).hidden && !settings.collapsed.includes(key);
  const layout = () => settings.focus ? ['watchlist'] : settings.layouts[settings.mode];
  const activeCore = () => settings.core.filter(symbol=>symbols.includes(symbol));
  const selectedSession = () => settings.sessions[settings.mode];

  function positionSecurityPopover(anchor) {
    const popover=$('securityPopover');
    if (!anchor?.isConnected || popover.hidden) return;
    const rect=anchor.getBoundingClientRect(), margin=12, gap=8;
    const roomLeft=rect.left-margin-gap, roomRight=innerWidth-rect.right-margin-gap;
    const room=Math.max(roomLeft,roomRight);
    // Keep the next overview symbol reachable when there is space to cross it.
    const neighbor=anchor.classList.contains('card') && room-rect.width>536?rect.width+12:0;
    const side=room>=450;
    const width=Math.min(820,side?room-neighbor:innerWidth-2*margin);
    popover.style.width=width+'px';
    const above=rect.top-gap-margin, below=innerHeight-rect.bottom-gap-margin;
    popover.style.maxHeight=(side?innerHeight-2*margin:Math.max(above,below))+'px';
    const height=popover.offsetHeight;
    const x=side?(roomRight>=roomLeft?rect.right+gap+neighbor:rect.left-gap-width-neighbor):rect.left+(rect.width-width)/2;
    const left=Math.max(margin,Math.min(x,innerWidth-width-margin));
    const y=side?rect.top+(rect.height-height)/2:below>=above?rect.bottom+gap:rect.top-height-gap;
    const top=Math.max(margin,Math.min(y,innerHeight-height-margin));
    popover.style.left=Math.round(left)+'px';
    popover.style.top=Math.round(top)+'px';
  }

  function securityProfileMarkup(symbol,{drawer=false}={}) {
    const context=!drawer && bridge.moves && supportsPullbacks(quotes[symbol])?
      '<section id="movePreview" data-preview-symbol="'+esc(symbol)+'" aria-label="波動分析">'+
      '<div class="move-preview-head"><h4>波動分析</h4><small class="move-asof"></small>'+
      '<select hidden aria-label="預覽五分鐘時段"></select>'+
      '<button type="button" class="tiny" data-symbol="'+esc(symbol)+'">完整分析 ↗</button></div>'+
      '<div class="move-summary"></div><div class="move-preview-tape"><b>大額成交</b>'+
      '<span class="move-tape-info"></span><button class="tiny" type="button" data-preview-tape hidden>查大單</button></div></section>':'';
    const item=items[symbol], tags=item?.tags || settings.groups.filter(group=>group.symbols.includes(symbol));
    const profile=profileFor(symbol,tags), q=quotes[symbol], p=q?.latest;
    const status=item?.status ?? freshness(q,p,Date.now());
    const risk=riskAssessment(profile,{move:item?.move,status:model?.live.observations[symbol]?.status});
    const groupNames=tags.map(group=>GROUP_ZH[group.id] || group.name).join(' · ') || '未分類';
    const scopes=profile.leaderGroups.map(id=>GROUP_ZH[id] || id).join(' · ');
    const riskClass=risk.level==='LOW'?'risk-low':risk.level==='MEDIUM'?'risk-medium':risk.level==='HIGH'?'risk-high':'risk-very-high';
    const level=({'LOW':'低','MEDIUM':'中等','HIGH':'高','VERY HIGH':'很高'})[risk.level];
    const riskSummary=risk.score===null?'N/A':risk.score+'<small>/100 · '+level+'</small>';
    const scoreDetails=risk.score===null?'基礎風險待評估。':'基礎 '+risk.base+' · 時段波動 '+(risk.movePoints===null?'未計入':('+'+risk.movePoints));
    const source=profile.source
      ? (drawer?'<a href="'+esc(profile.source[1])+'" target="_blank" rel="noopener noreferrer">'+esc(profile.source[0])+'</a>':esc(profile.source[0]))
      : (profile.hasProfile?'本地研究初稿 · 一手來源待補':'基本資料待核實');
    const leadership=profile.hasProfile&&!profile.source&&profile.leadership!=='ASSET'?'初評 · '+LEADERSHIP_LABELS[profile.leadership]:LEADERSHIP_LABELS[profile.leadership];
    return '<header class="security-popover-head"><div><span class="security-symbol">'+esc(symbol)+'</span><small>'+esc(profile.type)+
      (profile.alias?' · 參考標的 '+esc(profile.canonical):'')+'</small><h3>'+esc(profile.name)+'</h3></div>'+
      '<span class="leadership-badge '+profile.leadership.toLowerCase()+'">'+esc(leadership)+'</span>'+
      (drawer?'':'<button class="tiny" data-dismiss-preview aria-label="關閉預覽">×</button>')+'</header>'+
      '<div class="preview-summary">'+pinButton(symbol)+'<small>'+esc(p?[p.session,status,time(p.quoteTimestamp)].join(' · '):'N/A')+'</small></div>'+
      previewStats(q,symbol,settings,Date.now())+context+(drawer?'':previewControls(symbol,'both'))+
      well('基本資料',profile.business)+profileCatalysts(symbol,drawer)+'<div class="security-columns">'+well('護城河',profile.moat)+well('獨特優勢',profile.edge)+'</div>'+
      well('板塊地位 · 本地研究判斷',profile.leaderReason+(scopes?' · '+scopes:''))+
      '<section class="security-risk '+riskClass+'"><div class="security-risk-head"><span>風險指數 <small>本地觀察分</small></span><strong>'+riskSummary+'</strong></div>'+
      (risk.score===null?'':'<div class="security-risk-track" aria-hidden="true"><i style="width:'+risk.score+'%"></i></div>')+
      '<p>'+esc(scoreDetails)+'</p>'+(risk.drivers.length?'<p>'+esc(risk.drivers.join(' · '))+'</p>':'')+'</section>'+
      '<footer><span>自選分類 · '+esc(groupNames)+'</span><span>行情 · '+esc(p?[status,p.session,time(p.quoteTimestamp)].filter(Boolean).join(' · '):'暫無行情')+'</span>'+
      '<span>資料依據 · '+source+'</span>'+(drawer?'<small>基礎分為本地研究評估。已驗證且新鮮的時段漲跌絕對值達 3%／5%／10% 時增加 4／8／14 分，上限 100。'+
      (profile.alias?' 基礎分沿用參考標的，未計入掛牌幣別、對沖或憑證結構風險。':'')+'</small>':'<small>點擊代號查看資料來源及計分方式</small>')+'</footer>';
  }

  const comparisons=new Map();
  const ranges=['1D','5D','1M','3M','YTD','1Y','5Y'];
  function pinButton(symbol) {
    const active=comparisons.has(symbol), full=!active && comparisons.size>=2;
    return '<button class="tiny compare-pin" data-compare="'+esc(symbol)+'" aria-pressed="'+active+'"'+(full?' disabled':'')+'>'+
      (active?'取消固定':full?'已固定兩檔':'固定比較')+'</button>';
  }
  function trendSections(selected){
    return (selected==='both'?['5D','5Y']:[selected]).map(range=>{
      const display=PREVIEW_TRENDS[range];
      return '<section class="security-trend" data-preview="'+range+'">'+(display?'<h4>'+display.title+' <small>'+display.caption+'</small></h4>':'')+
        '<div class="security-trend-data" role="status">'+empty('讀取歷史行情…')+'</div></section>';
    }).join('');
  }
  function previewControls(symbol,selected){
    if(settings.power)return empty('省電模式 · 點擊代號，在歷史行情選擇走勢。');
    return '<div class="preview-control" data-security="'+esc(symbol)+'"><div class="range-switch" role="group" aria-label="走勢期間">'+
      [...ranges,'both'].map(range=>'<button type="button" data-period="'+range+'" aria-pressed="'+(range===selected)+'">'+(range==='both'?'雙圖':range)+'</button>').join('')+
      '</div><div class="preview-plots">'+trendSections(selected)+'</div></div>';
  }
  function renderComparisons(){
    const dock=$('compareDock');
    dock.hidden=!comparisons.size;
    dock.innerHTML='<button class="dock-study" data-open-study="pins">多股比較 ↗</button>'+[...comparisons].map(([symbol,selected])=>{
      const q=quotes[symbol], p=q?.latest;
      return '<article class="security-profile"><header><b>'+esc(symbol)+'</b><span>'+price(p?.price,q?.currency)+' '+formatMove(quoteChange(p))+'</span>'+
        '<button class="tiny" data-compare="'+esc(symbol)+'" aria-label="取消固定 '+esc(symbol)+'">×</button></header>'+
        '<small>'+esc(p?[p.session,freshness(q,p,Date.now()),time(p.quoteTimestamp)].join(' · '):'N/A')+'</small>'+
        previewStats(q,symbol,settings,Date.now())+previewControls(symbol,selected)+'</article>';
    }).join('');
    for(const section of dock.querySelectorAll('[data-preview]'))loadSecurityTrend(section);
    for(const button of document.querySelectorAll('.compare-pin')){
      const pinned=comparisons.has(button.dataset.compare);
      button.setAttribute('aria-pressed',String(pinned));
      button.textContent=pinned?'取消固定':'固定比較';
      button.disabled=!pinned && comparisons.size>=2;
      if(button.disabled)button.textContent='已固定兩檔';
    }
  }
  function previewClick(event){
    if(event.target.closest('[data-dismiss-preview]')){
      profileAnchor?.focus({preventScroll:true});
      hideSecurityPopover();
      return;
    }
    const pin=event.target.closest('[data-compare]');
    if(pin){
      const symbol=pin.dataset.compare;
      if(comparisons.has(symbol))comparisons.delete(symbol);
      else if(comparisons.size<2){
        const period=pin.closest('#drawer')?(ranges.includes(chartRange)?chartRange:'YTD'):$('securityPopover').querySelector('[data-period][aria-pressed=true]')?.dataset.period;
        comparisons.set(symbol,period && period!=='both'?period:'5D');
      }
      hideSecurityPopover();
      if($('drawer').open)$('drawer').close();
      renderComparisons();
      return;
    }
    const button=event.target.closest('[data-period]');
    if(!button)return;
    const panel=button.closest('.preview-control'), range=button.dataset.period;
    if(panel.closest('#compareDock'))comparisons.set(panel.dataset.security,range);
    for(const b of panel.querySelectorAll('[data-period]'))b.setAttribute('aria-pressed',String(b===button));
    panel.querySelector('.preview-plots').innerHTML=trendSections(range);
    for(const section of panel.querySelectorAll('[data-preview]'))loadSecurityTrend(section);
  }
  for(const id of ['securityPopover','compareDock','drawer'])$(id).addEventListener('click',previewClick);

  function renderSecurityPopover(symbol,anchor) {
    if (!anchor.isConnected || document.querySelector('dialog[open]') || draggingCard) return;
    const popover=$('securityPopover');
    popover.innerHTML=securityProfileMarkup(symbol);
    popover.hidden=false;
    popover.scrollTop=0;
    anchor.setAttribute('aria-describedby','securityPopover');
    bridge.moves?.preview(symbol);
    positionSecurityPopover(anchor);
    for (const section of popover.querySelectorAll('[data-preview]')) loadSecurityTrend(section);
  }

  async function loadSecurityTrend(section) {
    const symbol=section.closest('[data-security]').dataset.security;
    const range=section.dataset.preview, trend=section.querySelector('.security-trend-data');
    const current=()=>trend.isConnected && !trend.closest('[hidden]');
    try {
      const cached=range==='1D'?bridge.dayCharts.chart(symbol):null;
      const chart=cached || await bridge.chart(symbol,range,current);
      if (current()) trend.innerHTML=chartMarkup(chart,{compact:true,range,quote:quotes[symbol]});
    } catch {
      if (current()) trend.innerHTML=empty('N/A · 歷史行情暫時無法取得。');
    }
  }

  function well(label,value) {
    return '<section class="security-well"><h4>'+esc(label)+'</h4><p>'+esc(value)+'</p></section>';
  }

  function profileCatalysts(symbol,drawer) {
    const {news,moves,upcoming,followUp}=selectCatalystCard(radar?.bySymbol[symbol]);
    const render=rows=>rows.slice(0,drawer?8:1).map(row=>catalystMarkup(row,{links:drawer})).join('');
    const followUpSource=drawer && followUp?.followUpUrl
      ? '<small><a href="'+esc(followUp.followUpUrl)+'" target="_blank" rel="noopener noreferrer">查看公司申報</a></small>' : '';
    const followUpMarkup=followUp
      ? '<div class="security-catalyst-followup"><h5>下一步觀察 <span class="catalyst-badge warn">日期未定</span></h5>'+
        '<p>'+esc(followUp.followUp)+'</p>'+followUpSource+'</div>' : '';
    const movesMarkup=moves.length?'<section class="security-catalyst-move"><h4>行情異動</h4>'+
      moves.slice(0,drawer?4:1).map(row=>'<p>'+formatMove(row.change)+' <span>'+esc(row.title)+'</span></p>'+
        '<small>'+esc([row.session.replaceAll('_',' '),row.freshness,time(row.quoteTimestamp),row.sourceName].join(' · '))+'</small>').join('')+'</section>' : '';
    let markup='<div class="security-catalysts"><section class="security-catalyst-news"><h4>近期發生</h4>'+
      (news.length?render(news):'<p class="micro">近 14 天暫未收錄公司消息。</p>')+'</section>'+
      '<section><h4>即將發生</h4>'+(upcoming.length?render(upcoming):followUp?'':'<p class="micro">未來 14 天暫未收錄日程。</p>')+
      followUpMarkup+'</section>'+movesMarkup+'</div>';
    if (drawer && news.some(row=>row.kind==='acquisition')) {
      const cutoff=addDays(dateKey(Date.now()),-13);
      const previous=CATALYST_BULLETIN.map(normalizeCatalyst).filter(row=>row?.symbol===symbol && row.kind==='acquisition' && row.date<cutoff);
      if (previous.length) markup+='<section class="security-catalysts"><h4>較早相關消息</h4>'+
        previous.map(row=>catalystMarkup(row,{links:true})).join('')+'</section>';
    }
    return markup;
  }

  function showSecurityPopover(anchor,delay=350) {
    const symbol=anchor?.dataset.symbol;
    if (!symbol) return;
    if (draggingCard)return;
    if (profileAnchor===anchor) {
      clearTimeout(profileCloseTimer);
      return;
    }
    hideSecurityPopover();
    profileAnchor=anchor;
    profileTimer=setTimeout(()=>renderSecurityPopover(symbol,anchor),delay);
  }

  function hideSecurityPopover() {
    clearTimeout(switchTimer);
    clearTimeout(profileTimer);
    clearTimeout(profileCloseTimer);
    profileAnchor?.removeAttribute('aria-describedby');
    profileAnchor=null;
    $('securityPopover').hidden=true;
  }

  function deferSecurityPopoverClose() {
    clearTimeout(profileTimer);
    if ($('securityPopover').hidden) return hideSecurityPopover();
    clearTimeout(profileCloseTimer);
    profileCloseTimer=setTimeout(()=>{
      if (!profileAnchor?.matches(':hover,:focus-visible') && !$('securityPopover').matches(':hover') && !$('securityPopover').querySelector(':focus-visible')) hideSecurityPopover();
    },220);
  }

  function updateClock() {
    const now=Date.now(), minute=Math.floor(now/60000);
    if (clockMinute!==minute) {
      cachedClock=marketClock(now);
      clockMinute=minute;
      $('session').textContent=cachedClock.session.replaceAll('_',' ')+' · Toronto / New York';
    }
    const clock=cachedClock;
    $('clock').textContent=clockFormat.format(now)+' ET';
    const signature=[clock.session,clock.day,clock.next?.session].join(':');
    const status=$('marketClock');
    if (status.dataset.now!==signature) {
      status.dataset.now=signature;
      status.innerHTML='<b class="session-chip" data-market="'+esc(clock.session)+'">'+esc(clock.session.replaceAll('_',' '))+'</b><span title="US equity calendar">US · '+esc(clock.day)+'</span>'+
        '<span class="calendar-state'+(clock.earlyClose||!clock.tradingDay?' special':'')+'">'+(clock.tradingDay?(clock.earlyClose?'Early close':'Trading day'):'Market holiday / weekend')+'</span>'+
        '<span>Next <b>'+esc(clock.next?.session.replaceAll('_',' ') || '—')+'</b> in <b id="countdown" class="number"></b></span>'+
        '<span id="quickExport" class="version" title="V10.1 export readiness">Export · awaiting refresh</span><a href="#watchlist">Jump to watchlist</a>';
    }
    $('countdown').textContent=alignClock(now,clock.next?.time);
    if (model && now-lastRefreshModel>60000 && !document.hidden) updateModel(observed);
  }

  function applyAppearance() {
    const root=document.documentElement;
    root.dataset.theme=settings.theme;
    root.dataset.font=settings.font;
    root.dataset.density=settings.density;
    root.classList.toggle('reduce-motion',settings.motion);
    root.classList.toggle('low-power',settings.power);
  }

  function applyLayout() {
    const keys=layout();
    for (const key of Object.keys(WIDGETS)) {
      const el=$(key);
      el.hidden=!keys.includes(key);
      const control=el.querySelector('[data-collapse]');
      if (!control) continue;
      const open=!settings.collapsed.includes(key);
      control.setAttribute('aria-expanded',String(open));
      control.textContent=open?'−':'+';
      for (const body of el.querySelectorAll('.module-body')) body.hidden=!open;
    }
    for (const key of keys) $('dashboard').append($(key));
    $('dashboardMode').value=settings.mode;
    $('comparisonSession').value=selectedSession();
    $('focusMode').setAttribute('aria-pressed',String(settings.focus));
    $('focusMode').textContent=settings.focus?'Exit Focus':'Focus';
  }

  function save(patch,{derive=false,table=true,layout:changeLayout=false}={}) {
    settings=normalizeSettings({...settings,...patch});
    const written=saveSettings(localStorage,settings);
    if (changeLayout) applyLayout();
    applyAppearance();
    if (derive) updateModel(observed);
    else if (table) bridge.render();
    if (!written) $('settingsStatus').textContent='Browser storage unavailable. Settings apply to this tab.';
    return written;
  }

  function syncControls() {
    syncCatalystNotes();
    $('dashboardMode').innerHTML=options(Object.entries(MODES),settings.mode);
    $('comparisonSession').innerHTML=options(Object.entries(SESSIONS),selectedSession());
    $('search').value=settings.search;
    $('interval').value=String(settings.interval);
    $('quickFilter').value=settings.quick;
    const groupOptions=[['all','All groups'],['ungrouped','Ungrouped'],...settings.groups.map(g=>[g.id,g.name])];
    const heatOptions=[['all','All groups'],...settings.groups.map(g=>[g.id,g.name])];
    const heat=$('heatGroup').value || 'all';
    $('groupFilter').innerHTML=options(groupOptions,settings.group);
    $('heatGroup').innerHTML=options(heatOptions,heatOptions.some(([key])=>key===heat)?heat:'all');
    $('savedView').innerHTML=options([['','選擇已存檢視'],...settings.savedViews.map(view=>[view.id,view.name])],settings.activeView || '');
    $('deleteView').disabled=!settings.activeView;
    if (settings.activeView) $('viewName').value=settings.savedViews.find(view=>view.id===settings.activeView)?.name || '';
    renderSectorFilters();
  }

  function viewSnapshot(id,name) {
    const sort=bridge.sortState();
    return {id,name,search:settings.search,quick:settings.quick,activeGroups:settings.activeGroups,
      columns:settings.columns,pinned:settings.pinned,session:selectedSession(),sortKey:sort.key,sortDirection:sort.direction};
  }

  function saveCurrentView() {
    const selected=settings.savedViews.find(view=>view.id===settings.activeView);
    const name=$('viewName').value.trim() || selected?.name || '檢視 '+(settings.savedViews.length+1);
    const id=selected?.id || 'view-'+Date.now().toString(36);
    const next=viewSnapshot(id,name);
    save({savedViews:[...settings.savedViews.filter(view=>view.id!==id),next],activeView:id},{table:false});
    syncControls();
    $('viewStatus').textContent='已儲存：'+name;
  }

  function applySavedView(id) {
    const view=settings.savedViews.find(entry=>entry.id===id);
    if (!view) {
      save({activeView:null},{table:false});
      $('viewName').value='';
      syncControls();
      return;
    }
    save({search:view.search,quick:view.quick,activeGroups:view.activeGroups,columns:view.columns,pinned:view.pinned,
      sessions:{...settings.sessions,[settings.mode]:view.session},activeView:view.id},{derive:true,layout:false});
    bridge.applySort(view.sortKey,view.sortDirection);
    syncControls();
    $('viewName').value=view.name;
    $('viewStatus').textContent='已套用：'+view.name;
  }

  function deleteSavedView() {
    const view=settings.savedViews.find(entry=>entry.id===settings.activeView);
    if (!view || !confirm('刪除已存檢視「'+view.name+'」？')) return;
    save({savedViews:settings.savedViews.filter(entry=>entry.id!==view.id),activeView:null},{table:false});
    $('viewName').value='';
    syncControls();
    $('viewStatus').textContent='已刪除：'+view.name;
  }

  function renderSectorFilters() {
    const active=new Set(settings.activeGroups);
    const classified=new Set(settings.groups.flatMap(group=>group.symbols.filter(symbol=>symbols.includes(symbol))));
    const ungrouped=symbols.filter(symbol=>!classified.has(symbol));
    const stats=new Map((model?.groups || []).map(group=>[group.id,group]));
    const buttons=[{id:'all',name:'全部',detail:'All',count:symbols.length},...settings.groups.map(group=>{
      const members=group.symbols.filter(symbol=>symbols.includes(symbol)).length,stat=stats.get(group.id);
      const market=stat?.count ? ' · '+stat.count+'/'+members+' 有效 · '+percent(stat.average) : ' · 行情 N/A';
      return {id:group.id,name:GROUP_ZH[group.id] || group.name,detail:(GROUP_ZH[group.id]?group.name:'自訂群組')+market,count:members};
    }),{id:'ungrouped',name:GROUP_ZH.ungrouped,detail:'Unclassified',count:ungrouped.length}];
    $('sectorChips').innerHTML=buttons.map(group=>{
      const pressed=group.id==='all'?!active.size:active.has(group.id);
      return '<button type="button" class="sector-chip" data-sector="'+esc(group.id)+'" aria-pressed="'+pressed+'">'+
        '<span>'+esc(group.name)+'</span><small>'+esc(group.detail)+' · '+group.count+'</small></button>';
    }).join('');
    const selected=buttons.filter(group=>group.id!=='all'&&active.has(group.id));
    const matched=active.size?symbols.filter(symbol=>[...active].some(id=>id==='ungrouped'
      ? !classified.has(symbol):settings.groups.find(group=>group.id===id)?.symbols.includes(symbol))):symbols;
    $('sectorFilterSummary').textContent=selected.length
      ? selected.length+' 個已選 · '+matched.length+' 個代號 · 符合任一板塊'
      : '分類覆蓋 '+classified.size+'/'+symbols.length+' · 未分類 '+ungrouped.length;
  }

  function updateModel(evaluateAlerts) {
    const now=Date.now();
    lastRefreshModel=now;
    hideSecurityPopover();
    model=buildIntelligence({quotes,symbols,settings,session:selectedSession(),samples,now});
    items=Object.fromEntries(model.items.map(item=>[item.symbol,item]));
    updateCatalysts(now);
    renderSectorFilters();
    const requested=terminalSymbols(symbols);
    readiness=metadata.quotes ? exportReadiness(buildMarketSnapshot(requested,{...metadata,quotes},{now}),activeCore()) : null;
    $('quickExport').textContent=readiness?'Export · '+readiness.status+' · '+readiness.latest+'/'+readiness.requested:'Export · awaiting refresh';
    if (evaluateAlerts && metadata.quotes) {
      const next=reconcileAlerts(alertRecords,collectAlerts(model,{warning:metadata.warning,readiness,provider}),now);
      if (JSON.stringify(next)!==JSON.stringify(alertRecords)) {
        const newly=Object.values(next).filter(x=>x.action==='unread' && x.severity==='high' && x.first===now);
        alertRecords=next;
        persistAlerts();
        if (newly.length) announce(newly[0],newly.length);
      }
    }
    renderWidgets();
    if(comparisons.size)renderComparisons();
    bridge.render();
  }

  async function persistAlerts() {
    const value=alertRecords, epoch=memoryEpoch, db=await memory;
    if (db && epoch===memoryEpoch) writeState(db,'alerts',value).catch(error=>{memoryStatus=error.message});
  }

  function announce(alert,count) {
    if (settings.notifications && globalThis.Notification?.permission==='granted') {
      try { new Notification('AUREUS APEX · '+(alert.symbol || 'Market'),{body:alert.message+(count>1?' · '+count+' high alerts':''),tag:alert.id}); }
      catch { /* In-app alerts remain available. */ }
    }
    if (settings.sound && audio?.state==='running') {
      const tone=audio.createOscillator(), volume=audio.createGain();
      tone.frequency.value=520;
      volume.gain.setValueAtTime(.045,audio.currentTime);
      volume.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.25);
      tone.connect(volume).connect(audio.destination);
      tone.start();
      tone.stop(audio.currentTime+.25);
    }
  }

  function updateMarket(data, list, body, {record=false}={}) {
    const listChanged=list.join(',')!==symbols.join(',');
    quotes=data;
    symbols=list.slice();
    if (listChanged) syncCatalystNotes();
    if (body) metadata=body;
    else if (metadata.quotes && !record) metadata={};
    provider=metadata.provider ?? null;
    const wasObserved=observed;
    observed=observed || record;
    updateModel(record && wasObserved);
    if (!record) return;
    refreshExtras();
    refreshSecCatalysts();
    const epoch=memoryEpoch, now=Date.now(), savedSymbols=symbols, savedQuotes=quotes;
    persistQueue=persistQueue.catch(()=>{}).then(async()=>{
      const db=await memory;
      if (epoch!==memoryEpoch) return;
      if (db) {
        // Load alert state before the first live evaluation so a reload retains acknowledgements.
        if (!wasObserved) alertRecords=(await readState(db,'alerts')) || alertRecords;
        await recordObservations(db,savedQuotes,savedSymbols,now,settings.retention);
        if (!previousState) previousState=(await readState(db,'snapshots'))?.at(-1) || null;
        if (!previousExport) previousExport=(await readState(db,'exports'))?.at(-1) || null;
        const current={time:now,tone:model.tone,session:model.currentWindow.session,valid:model.live.valid,latest:model.quality.latest};
        if (epoch!==memoryEpoch) return;
        const previous=(await readState(db,'snapshots'))?.at(-1);
        previousState=previous || previousState;
        await recordState(db,'snapshots',current,settings.retention);
        samples=await readSamples(db,quotes,symbols);
      }
      if (epoch===memoryEpoch) updateModel(true);
    }).catch(error=>{memoryStatus=error.message;updateModel(true)});
  }

  let draft=[], draggingCard=null, extraGeneration=0;
  const editor=$('cardEditor');
  function drawEditor() {
    $('cardHint').textContent=draft.length+' / 18 · 拖曳或按箭頭排序。只影響概覽。';
    $('cardOrder').innerHTML=draft.map((s,i)=>'<div draggable="true" data-card-key="'+esc(s)+'"><span aria-hidden="true">⠿</span><b>'+esc(CARD_NAMES[s]||s)+'</b>'+
      [['up','↑','上移',!i],['down','↓','下移',i===draft.length-1],['remove','×','移除',draft.length===1]].map(([cmd,label,verb,disabled])=>
        '<button class="tiny" data-move="'+cmd+'" aria-label="'+verb+' '+esc(s)+'"'+(disabled?' disabled':'')+'>'+label+'</button>').join('')+'</div>').join('');
  }
  $('editCards').onclick=()=>{
    hideSecurityPopover();
    draft=settings.overview.slice();
    $('newCard').value='';
    $('cardOptions').innerHTML=[...new Set([...TERMINAL_REFERENCES,...symbols,'GLD','TLT','^TNX'])].map(s=>'<option value="'+esc(s)+'"></option>').join('');
    drawEditor();
    editor.showModal();
  };
  $('cancelCards').onclick=()=>editor.close();
  $('defaultCards').onclick=()=>{draft=TERMINAL_REFERENCES.slice();drawEditor();};
  $('addCard').onsubmit=event=>{
    event.preventDefault();
    const input=$('newCard'), s=input.value.trim().toUpperCase();
    const error=!SYMBOL.test(s)?'請輸入有效代號':draft.includes(s)?'已加入 '+s:draft.length>=18?'最多 18 張卡片':'';
    if(error){$('cardHint').textContent=error;return;}
    draft.push(s); input.value=''; drawEditor(); input.focus();
    $('cardOrder').lastElementChild.scrollIntoView({block:'nearest'});
  };
  $('cardOrder').onclick=event=>{
    const button=event.target.closest('[data-move]');
    if(!button)return;
    const s=button.parentElement.dataset.cardKey, i=draft.indexOf(s), cmd=button.dataset.move;
    draft=cmd==='remove'?draft.filter(x=>x!==s):orderedMove(draft,s,draft[i+(cmd==='up'?-1:1)]);
    drawEditor();
    const row=$('cardOrder').children[Math.max(0,Math.min(cmd==='remove'?i:draft.indexOf(s),draft.length-1))];
    (row?.querySelector('[data-move="'+cmd+'"]:enabled')||row?.querySelector('button:enabled'))?.focus();
  };
  function saveCards(next) {
    save({overview:next},{table:false});
    renderCards();
    refreshExtras();
  }
  $('saveCards').onclick=()=>{editor.close();saveCards(draft);};
  for(const box of [$('cardOrder'),$('cards')]){
    box.ondragstart=event=>{
      const key=event.target.closest('[data-card-key]')?.dataset.cardKey;
      if(!key)return;
      hideSecurityPopover();draggingCard=key;
      event.dataTransfer.setData('text/plain',key);
    };
    box.ondragover=event=>{if(draggingCard)event.preventDefault();};
    box.ondrop=event=>{
      event.preventDefault();
      const to=event.target.closest('[data-card-key]')?.dataset.cardKey;
      if(!draggingCard || !to)return;
      if(box===$('cards')) saveCards(orderedMove(settings.overview,draggingCard,to));
      else {draft=orderedMove(draft,draggingCard,to);drawEditor();}
      draggingCard=null;
    };
    box.ondragend=()=>{draggingCard=null;};
  }

  // Extra cards are fetched separately so watchlist coverage and V10.1 exports stay unchanged.
  async function refreshExtras(){
    const id=++extraGeneration, scope=new Set(terminalSymbols(symbols));
    const list=[...new Set([...settings.overview,...comparisons.keys()])].filter(s=>!scope.has(s));
    if(!list.length || !metadata.quotes || provider?.paused)return;
    const result=await bridge.extraQuotes(list).catch(()=>null);
    if(id!==extraGeneration)return;
    for(const s of list)quotes[s]=result?.quotes?.[s]??null;
    if(visible('overview')){if(profileAnchor?.closest('#cards'))hideSecurityPopover();renderCards();}
    if(comparisons.size)renderComparisons();
  }
  function sessionPrices(q,last){
    if(!q?.profile?.supportsExtended || !last)return '';
    const regular=q.regular;
    const extended=last.session==='REGULAR'?null:last;
    if(!extended || !['PRE_MARKET','AFTER_HOURS','OVERNIGHT'].includes(extended.session))return '';
    const ok=validPoint(regular,Date.now()) && regular.currency===last.currency && regular.validationStatus==='VALID' && regular.session==='REGULAR';
    return '<small class="regular-ref" title="'+esc(ok?time(regular.quoteTimestamp):'')+'">正常盤 '+(ok?price(regular.price,q.currency)+' '+formatMove(quoteChange(regular)):'N/A')+'</small>';
  }
  function renderSentiment(){
    const state={'Elevated Risk':['高風險',0],'Negative':['偏弱',1],'Mixed':['分歧',2],'Positive':['偏強',3]}[model.tone];
    const node=$('sentiment');
    node.title='VIX '+(model.risk.value??'N/A')+' · 可比指數 '+model.indices.filter(number).length+'/3 · 廣度 '+model.live.valid+'/'+model.live.requested;
    node.innerHTML='<span class="mood-bars" aria-hidden="true">'+[0,1,2,3].map(i=>'<i class="'+(state?.[1]===i?'lit':'')+'"></i>').join('')+'</span>市場情緒 · '+(state?.[0]??'資料不足');
  }

  function renderCards() {
    renderSentiment();
    const cards=$('cards'), scroll=cards.scrollLeft;
    cards.style.setProperty('--card-count',Math.min(9,settings.overview.length));
    cards.innerHTML=settings.overview.map(symbol=>{
      const now=Date.now(), direct=quotes[symbol], reciprocal=symbol==='USDCAD=X' && !validPoint(direct?.latest,now)
        && validPoint(quotes['CADUSD=X']?.latest,now), actual=reciprocal?'CADUSD=X':symbol,
        q=quotes[actual], p=q?.latest, r=model.risk;
      const last=validPoint(p,now)?p:null;
      const status=freshness(q,last,now), rawChange=quoteChange(last);
      const shown=reciprocal?1/last.price:last?.price;
      const change=reciprocal?(rawChange===null||rawChange<=-100?null:(1/(1+rawChange/100)-1)*100):rawChange;
      const priceLabel=(last?.currency==='CAD' && q?.currency!=='FX'?'C$':'')+price(shown,q?.currency);
      const name=symbol==='^IXIC'?'Nasdaq<span class="index-suffix"> Composite</span>':esc(CARD_NAMES[symbol]||symbol);
      const state=status==='DELAYED'?'delayed':status==='STALE'?'stale':'';
      return '<button draggable="true" data-card-key="'+esc(symbol)+'" class="card" data-symbol="'+esc(actual)+'"><span class="card-name">'+name+'</span><strong>'+
        (last?priceLabel:'N/A')+'</strong>'+formatMove(change)+
        (!settings.power && last?'<span data-spark="'+esc(actual)+'"'+(reciprocal?' data-inverse':'')+'></span>':'')+
        sessionPrices(q,last)+
        '<small class="card-status" data-state="'+state+'">'+esc(last?status+' · '+last.session.replaceAll('_',' '):status)+'</small>'+
        '<small class="card-time" title="'+esc(time(last?.quoteTimestamp))+'">'+(last?esc(cardTime.format(Date.parse(last.quoteTimestamp)))+' ET':'—')+'</small>'+
        (reciprocal?'<small>Reciprocal of CAD/USD</small>':'')+
        (symbol==='^VIX'?'<span class="risk" title="VIX '+esc(r.label)+'"><meter min="0" max="45" low="15" high="25" optimum="10" value="'+(r.value ?? 0)+'" aria-label="VIX risk gauge"'+(r.value===null?' hidden':'')+'></meter><span class="'+(r.alert?'warn':'muted')+'">'+esc(r.label)+'</span></span>':'')+'</button>';
    }).join('');
    cards.scrollLeft=scroll;
    bridge.dayCharts.observe(cards);
  }

  function renderBreadth() {
    const x=model.breadth, n=x.valid || 1;
    $('breadthBody').innerHTML='<p class="micro">'+esc(timingLabel(x.window))+' · '+x.valid+'/'+x.requested+' comparable</p>'+
      '<div class="coverage-track" aria-hidden="true"><span class="coverage-up" style="width:'+100*x.advancing/n+'%"></span><span class="coverage-down" style="width:'+100*x.declining/n+'%"></span><span class="coverage-flat" style="width:'+100*x.unchanged/n+'%"></span></div>'+
      '<div class="breadth-labels"><span class="up">↑ '+x.advancing+' up</span><span class="down">↓ '+x.declining+' down</span><span>→ '+x.unchanged+' flat</span><span>'+x.missing+' missing · '+x.stale+' stale</span></div>'+
      '<p class="micro">Avg '+percent(x.average)+' · Median '+percent(x.median)+' · A/D '+decimal(x.ratio)+' · Base '+esc(x.referenceDay || '—')+'</p>';
  }

  function renderPriority() {
    const kind=$('priorityFilter').value;
    const rows=model.items.filter(item=>({top:item.score.score>0,up:item.move>0,down:item.move<0,
      events:item.events.length>0,core:item.core,data:item.dataScore>0})[kind])
      .sort((a,b)=>kind==='data'?b.dataScore-a.dataScore:b.score.score-a.score.score || Math.abs(b.move ?? 0)-Math.abs(a.move ?? 0)).slice(0,5);
    $('priorityBody').innerHTML=rows.length ? '<div class="compact-list">'+rows.map(item=>{
      const reason=kind==='data'?item.reasons.map(([label])=>label).join(' · '):
        item.score.parts.filter(p=>p.value>0).map(p=>p.label).join(' · ') || 'Comparable session move';
      const context=(item.tags[0]?.name || 'Ungrouped')+' · '+item.status+' · '+time(item.p?.quoteTimestamp);
      return '<div class="list-line priority-line"><div>'+symbolButton(item.symbol)+' <small title="'+esc(context+' · '+reason)+'">'+esc(reason+' · '+context)+'</small></div>'+
        '<div class="number">'+price(item.p?.price,item.q?.currency)+' '+formatMove(quoteChange(item.p))+
        '<small><button class="tiny" data-symbol="'+esc(item.symbol)+'" data-explain="1" title="Why am I seeing this?">'+
        (kind==='data'?item.dataScore:item.score.score)+'/100 · Why?</button></small></div></div>';
    }).join('')+'</div>' : empty(kind==='data'?'No data issues to display.':'No items meet this filter.');
  }

  function renderMovers() {
    const x=model.breadth, o=model.overnight, count=Number($('moverCount').value);
    const row=entry=>{
      const latest=latestPriceDisplay(items[entry.symbol]);
      return '<div class="list-line mover-line">'+symbolButton(entry.symbol)+
        '<div class="mover-values"><span class="number latest-price" title="'+esc(latest.detail)+'">'+esc(latest.text)+'</span>'+
        formatMove(entry.change)+'</div></div>';
    };
    const missing=activeCore().filter(symbol=>quotes[symbol]?.usOvernightEligible && !o.observations[symbol]);
    const delayed=Object.values(o.observations).filter(x=>x.status==='DELAYED').length;
    const realtime=Object.values(o.observations).filter(x=>x.status==='REALTIME').length;
    const wasOpen=$('overnightList')?.open;
    $('moversBody').innerHTML='<p class="block-note">'+esc(timingLabel(x.window))+' · '+x.valid+'/'+x.requested+' comparable</p>'+
      '<p class="block-note quote-legend">Latest price · selected-session change</p>'+
      '<div class="mover-grid"><div><h3 class="up">↑ Gainers</h3>'+(x.gainers.slice(0,count).map(row).join('') || empty('—'))+
      '</div><div><h3 class="down">↓ Losers</h3>'+(x.losers.slice(0,count).map(row).join('') || empty('—'))+'</div></div>'+
      '<p class="block-note">Overnight '+o.valid+'/'+o.requested+' '+(o.window.historical?'historical':'· '+realtime+' realtime · '+delayed+' delayed')+
      (o.referenceDay?' · vs '+esc(o.referenceDay)+' regular close':'')+(missing.length?' · Core missing '+esc(missing.join(', ')):'')+'</p>'+
      (x.window.session!=='OVERNIGHT' && o.valid?'<details id="overnightList"'+(wasOpen?' open':'')+'><summary>Overnight leaders</summary><div class="mover-grid"><div>'+
        (o.gainers.slice(0,count).map(row).join('')||empty('No gainers'))+'</div><div>'+
        (o.losers.slice(0,count).map(row).join('')||empty('No losers'))+'</div></div></details>':'');
  }

  function renderHeatmap() {
    if (settings.power) {
      $('heatmapBody').innerHTML=empty('Heatmap paused in Low Power Mode.');
      return;
    }
    const group=$('heatGroup').value, mode=$('heatMode').value, rank=$('groupRank').value, observation=model.breadth.observations;
    const scroll=$('heatmapBody').querySelector('.tiles')?.scrollTop || 0;
    let rows=model.items.filter(x=>(group==='all'||x.tags.some(g=>g.id===group))&&(mode!=='core'||x.core));
    if (mode==='size') rows=rows.filter(x=>observation[x.symbol]).sort((a,b)=>Math.abs(observation[b.symbol].change)-Math.abs(observation[a.symbol].change));
    const tiles=rows.map(item=>{
      const match=observation[item.symbol], p=match?.p, q=item.q;
      const direction=match ? color(match.change) : 'na';
      const latest=latestPriceDisplay(item);
      const change=match?percent(match.change):'N/A';
      const comparison=[(p?.session || model.breadth.window.session)+' change '+change];
      if (p && p.quoteTimestamp!==item.p?.quoteTimestamp) comparison.push(time(p.quoteTimestamp),match.status,p.source);
      const title=[item.symbol,latest.detail,'Regular '+price(q?.regular?.price,q?.currency),
        ...comparison,item.tags.map(x=>x.name).join(', ')].filter(Boolean).join(' · ');
      return '<button class="tile '+direction+'" data-symbol="'+esc(item.symbol)+'" title="'+esc(title)+'" aria-label="'+esc(title)+
        '"><span>'+esc(item.symbol)+'</span><span class="number latest-price">'+esc(latest.text)+'</span><span>'+change+'</span></button>';
    }).join('');
    const groupValue=entry=>rank==='average'?entry.average:rank==='health'?entry.availability:entry.relative;
    const ranked=[...model.groups].filter(entry=>entry.members>0).sort((a,b)=>{
      const av=groupValue(a),bv=groupValue(b),am=!number(av),bm=!number(bv);
      return am||bm ? am===bm?a.name.localeCompare(b.name):am?1:-1 : bv-av || a.issues-b.issues || a.name.localeCompare(b.name);
    });
    const strength='<div class="group-strength" role="table" aria-label="板塊相對強弱與數據健康度">'+
      '<div class="group-strength-head" role="row"><span># · 板塊</span><span>平均／中位</span><span>相對基準</span><span>市場廣度</span><span>數據健康度</span></div>'+
      ranked.map((entry,index)=>{
        const healthClass=entry.health==='HEALTHY'?'up':entry.health==='DEGRADED'?'down':'warn';
        const detail=[entry.name,'平均 '+percent(entry.average),'中位 '+percent(entry.median),entry.benchmark?'相對 '+entry.benchmark+' '+points(entry.relative):'無適用基準',
          entry.count+'/'+entry.members+' 可比較',entry.latest+'/'+entry.members+' 有最新行情',entry.issues+' 個異常'].join(' · ');
        return '<button type="button" class="group-strength-row" data-sector="'+esc(entry.id)+'" role="row" title="'+esc(detail)+'" aria-label="'+esc(detail)+'">'+
          '<span><b>'+String(index+1)+'</b> '+esc(GROUP_ZH[entry.id] || entry.name)+'</span><span class="number '+color(entry.average)+'">'+percent(entry.average)+'<small>'+percent(entry.median)+'</small></span>'+
          '<span class="number '+color(entry.relative)+'">'+points(entry.relative)+'<small>'+(entry.benchmark?'vs '+esc(entry.benchmark):'N/A')+'</small></span>'+
          '<span>↑ '+entry.advancing+' · ↓ '+entry.declining+'<small>'+entry.count+'/'+entry.members+' comparable</small></span>'+
          '<span class="'+healthClass+'">'+esc(entry.health)+'<small>'+entry.latest+'/'+entry.members+' latest · '+entry.issues+' issues</small></span></button>';
      }).join('')+'</div>';
    $('heatmapBody').innerHTML='<p class="block-note">'+esc(timingLabel(model.breadth.window))+'</p>'+
      '<p class="block-note quote-legend">Validated selected-session change · relative strength uses the stated comparable benchmark</p>'+strength+
      '<p class="block-note quote-legend">Latest price · selected-session change</p>'+
      (tiles?'<div class="tiles" tabindex="0" aria-label="Scrollable watchlist heatmap">'+tiles+'</div>':empty('No symbols in this scope.'));
    if (tiles) $('heatmapBody').querySelector('.tiles').scrollTop=scroll;
  }

  function renderEvents() {
    const horizon=Number($('eventHorizon').value), type=$('eventType').value;
    const events=model.events.filter(x=>x.days<=horizon && (type==='all'||(type==='earnings')===(x.kind==='earnings')));
    $('eventsBody').innerHTML=events.length?'<div class="event-scroll">'+events.map(x=>{
      const item=items[x.symbol];
      return '<div class="event-card">'+symbolButton(x.symbol)+(item?.core?' ★':'')+' · '+(x.days?x.days+'d':'Today')+' · '+
        price(item?.p?.price,item?.q?.currency)+' '+formatMove(quoteChange(item?.p))+'<p class="micro">'+eventMarkup(x)+'</p></div>';
    }).join('')+'</div>':empty('No sourced future events match this window.');
  }

  function updateCatalysts(now=Date.now()) {
    const notes=settings.catalystNotes.map(row=>({...row,sourceName:'本機筆記／'+row.sourceName}));
    radar=buildCatalystRadar({
      symbols,quotes,events:model?.events,
      localEvents:[...secFeed.events,...CATALYST_BULLETIN,...notes],now
    });
  }

  async function refreshSecCatalysts() {
    const scope=symbols.join(','), now=Date.now();
    if (!scope || secInFlight || scope===secScope && now<nextSecCheck) return;
    secScope=scope;
    nextSecCheck=now+45000;
    secInFlight=true;
    try {
      const response=await fetch('/api/catalysts?'+new URLSearchParams({symbols:scope}),{
        cache:'no-store',signal:AbortSignal.timeout(22000)
      });
      if (!response.ok) throw Error('SEC feed unavailable');
      const result=await response.json();
      if (symbols.join(',')!==scope) return;
      secFeed={
        status:Object.hasOwn(SEC_STATUS,result.status)?result.status:'unavailable',
        events:Array.isArray(result.events)?result.events.slice(0,500).map(normalizeCatalyst).filter(Boolean):[],
        coverage:result.coverage,checkedAt:result.checkedAt
      };
      if (secFeed.status==='disabled') nextSecCheck=now+600000;
    } catch {
      secFeed={...secFeed,status:'unavailable'};
    } finally {
      secInFlight=false;
      updateCatalysts();
      if (visible('catalysts')) renderCatalysts();
      bridge.renderPullbacks();
    }
  }

  function renderCatalysts() {
    if (!radar) return;
    const direction=$('catalystDirection').value;
    const candidates=radar.signals.filter(row=>direction==='all'||direction===row.direction);
    const renderRows=rows=>rows.map(row=>catalystMarkup(row,{showSymbol:true,links:true})).join('');
    const renderSignal=row=>{
      const [label,tone]=CATALYST_DIRECTIONS[row.direction];
      const detail=row.basis==='observed' && row.session
        ? '<small>'+esc(row.session.replaceAll('_',' ')+' · '+row.freshness+' · '+time(row.quoteTimestamp))+'</small>' : '';
      const basis={observed:'行情已觀察',conditional:'條件式',event:'事件觀察'}[row.basis];
      const source=row.catalyst?.sourceUrl
        ? '<small class="catalyst-source"><a href="'+esc(row.catalyst.sourceUrl)+'" target="_blank" rel="noopener noreferrer">'+
          esc(row.catalyst.sourceName)+'</a></small>' : '';
      return '<article class="catalyst-row"><div class="catalyst-meta">'+symbolButton(row.symbol)+
        '<span class="catalyst-badge '+tone+'">'+label+'</span><span class="catalyst-badge">'+basis+'</span>'+
        (row.catalyst?'<span class="catalyst-badge">'+esc(CATALYST_STATUS[row.catalyst.status])+'</span>':'')+
        '</div><p>'+row.reasons.map(esc).join(' · ')+'</p>'+detail+
        (row.basis!=='conditional' && row.catalyst?.summary?'<p class="micro">'+esc(row.catalyst.summary)+'</p>':'')+
        source+'</article>';
    };
    const column=(label,period,rows,render,fallback)=>
      '<section class="catalyst-column"><h3>'+label+' <small>'+period+' · '+rows.length+'</small></h3>'+
      '<div class="catalyst-list">'+(rows.length?render(rows.slice(0,20)):empty(fallback))+'</div>'+
      (rows.length>20?'<small class="catalyst-limit">顯示前 20 筆</small>':'')+'</section>';
    $('catalystBody').innerHTML=
      column('近期焦點','近 14 天',radar.recent,renderRows,'暫無已收錄消息或達門檻異動。')+
      column('即將發生','未來 14 天',radar.upcoming,renderRows,'暫無已收錄事件。')+
      column('波動候選','目前訊號',candidates,rows=>rows.map(renderSignal).join(''),'目前沒有符合此篩選的代號。');
    const coverage=secFeed.coverage;
    const readyCoverage=number(coverage?.checked) && number(coverage.matched) && secFeed.status!=='disabled'
      ? ' · '+coverage.checked+'/'+coverage.matched+' 個可對應 SEC 代號已查詢' : '';
    $('catalystFeedStatus').textContent='來源：行情日曆、已收錄消息、本機筆記。'+
      SEC_STATUS[secFeed.status]+readyCoverage+(secFeed.checkedAt?' · '+time(secFeed.checkedAt):'')+'。';
  }

  function syncCatalystNotes() {
    $('catalystSymbols').innerHTML=options(symbols.map(symbol=>[symbol,symbol]));
    const notes=settings.catalystNotes;
    $('catalystLocalList').innerHTML=notes.length?'<ul class="catalyst-notes">'+notes.map((row,index)=>
      '<li><span>'+esc(row.symbol+' · '+row.date+' · '+row.title)+'</span><button type="button" class="tiny" data-remove-catalyst="'+index+
      '" aria-label="移除 '+esc(row.symbol+' '+row.title)+'">移除</button></li>').join('')+'</ul>':'';
  }

  function addCatalystNote(event) {
    event.preventDefault();
    const form=event.currentTarget, fields=new FormData(form), status=$('catalystFormStatus');
    const row=normalizeCatalyst({...Object.fromEntries(fields),symbol:String(fields.get('symbol')).trim().toUpperCase(),material:fields.has('material')});
    const today=dateKey(Date.now());
    if (!row || !symbols.includes(row.symbol)) {
      status.textContent='請選擇自選清單代號，並填寫日期、標題和有效的 HTTPS 來源。';
      return;
    }
    if (fields.get('scenario') && !row.scenario) {
      status.textContent='請填寫觸發該方向前需要符合的條件。';
      return;
    }
    if (row.scenario && row.status!=='confirmed') {
      status.textContent='條件式方向需要有公司或監管公告作為事件依據。';
      return;
    }
    if (String(fields.get('followUp') ?? '').trim() && !row.followUp) {
      status.textContent='未定日期的觀察事項須附於已公告或已有媒體報導的近期事件。';
      return;
    }
    if (row.phase==='recent' ? row.date>today : row.date<today) {
      status.textContent='日期與所選時間分類不符。';
      return;
    }
    const notes=settings.catalystNotes.filter(note=>catalystKey(note)!==catalystKey(row));
    if (notes.length>=100) {
      status.textContent='已達 100 筆本機消息上限，請先移除舊消息。';
      return;
    }
    save({catalystNotes:[row,...notes]},{derive:true});
    syncCatalystNotes();
    form.reset();
    form.elements.date.value=today;
    status.textContent='已儲存 '+row.symbol+' 的消息。';
  }

  function renderAlerts() {
    const delivery = metadata.priceAlerts;
    const labels = {MAIL_NOT_CONFIGURED:'SMTP setup needed', MAIL_CONFIG_INVALID:'Check local SMTP setup',
      WAITING:'Starting', NO_RULES:'No rules', MARKET_CLOSED:'Outside regular session', WATCHING:'Watching',
      QUOTES_UNAVAILABLE:'Quotes unavailable', STORAGE_ERROR:'Check local rule storage'};
    $('priceEmailStatus').textContent=(labels[delivery?.state] || 'Waiting for service')+
      (delivery?.needsReview?' · Delivery unconfirmed':delivery?.lastSent?' · Last accepted '+time(new Date(delivery.lastSent).toISOString()):'');
    const now=Date.now(), filter=$('alertView').value, severity=$('alertSeverity').value, term=$('alertSymbol').value.toUpperCase().trim();
    const all=Object.values(alertRecords);
    const unread=x=>x.resolved==null && (x.action==='unread' || (x.action==='snoozed' && x.snoozeUntil<=now));
    $('alertCount').textContent=all.filter(unread).length+' unread';
    const rows=all.filter(x=>(filter==='history'||(filter==='unread'?unread(x):x.resolved==null && x.action!=='dismissed' && !(x.snoozeUntil>now))) &&
      (severity==='all'||x.severity===severity)&&(!term||x.symbol?.includes(term)))
      .sort((a,b)=>Number(b.severity==='high')-Number(a.severity==='high') || b.first-a.first);
    const actions=(record)=>['acknowledge','snooze','dismiss'].map(action=>
      '<button class="tiny" data-alert-action="'+action+'" data-alert-id="'+esc(record.id)+'">'+
      ({acknowledge:'Acknowledge',snooze:'Snooze 1h',dismiss:'Dismiss'})[action]+'</button>').join('');
    $('alertsBody').innerHTML=rows.length?'<div class="alert-scroll">'+rows.map(x=>'<div class="alert-card">'+
      (x.symbol?symbolButton(x.symbol):'<b>Market</b>')+' <span class="tag '+(x.severity==='high'?'warn':'')+'">'+esc(x.severity)+'</span> '+
      '<small>'+esc(x.resolved==null?x.action:'Resolved')+' · '+esc(time(new Date(x.resolved ?? x.first).toISOString()))+'</small>'+
      '<p>'+esc(x.message)+'</p>'+(x.resolved==null && x.action!=='dismissed'?'<div class="alert-actions">'+actions(x)+'</div>':'')+'</div>').join('')+'</div>':
      empty(observed?'No alerts match this view.':'Waiting for the first service snapshot.');
  }

  function renderQuality() {
    const q=model.quality, r=readiness;
    const availability=q.requested?q.latest/q.requested:null;
    const referenceIntegrity=q.latest?(q.latest-q.referenceIssues)/q.latest:null;
    const comparable=model.breadth.requested?model.breadth.valid/model.breadth.requested:null;
    const health=availability!==null&&availability>=.98&&!q.referenceIssues&&!q.STALE&&!q.UNVERIFIED&&!q.PROVIDER_UNAVAILABLE
      ? 'HEALTHY':availability!==null&&availability>=.85?'WATCH':'DEGRADED';
    $('dataHealthTone').textContent=health;
    $('dataHealthTone').className='tag '+(health==='HEALTHY'?'up':health==='DEGRADED'?'down':'warn');
    const metrics=[['Requested (watchlist)',q.requested],['Rows returned',q.returned],['Latest prices',q.latest],['Regular prices',q.regular],
      ['Current session',q.current],['Reference issues',q.referenceIssues],['Realtime',q.REALTIME],['Recent',q.RECENT],['Delayed',q.DELAYED],
      ['Historical',q.HISTORICAL],['Stale',q.STALE],['Missing',q.NO_QUOTE],['Unverified',q.UNVERIFIED],['Unsupported session',q.SESSION_NOT_SUPPORTED],
      ['Provider unavailable',q.PROVIDER_UNAVAILABLE],['API time',number(metadata.responseMs)?Math.round(metadata.responseMs)+' ms':'—'],
      ['Yahoo avg. request',number(provider?.averageResponseTimeMs)?provider.averageResponseTimeMs+' ms':'—'],
      ['Yahoo provider',provider?.status || '—'],['Rate limit',provider?.paused?'PAUSED':provider?.status?'Normal':'—'],
      ['Chart backoff',provider?.chartPaused?'PAUSED':provider?.status?'Normal':'—']];
    const ratio=value=>number(value)?(value*100).toFixed(1)+'%':'N/A';
    $('qualityBody').innerHTML='<div class="health-overview"><div><small>最新行情覆蓋</small><strong>'+ratio(availability)+'</strong><span>'+q.latest+'/'+q.requested+'</span></div>'+
      '<div><small>目前比較窗口</small><strong>'+ratio(comparable)+'</strong><span>'+model.breadth.valid+'/'+model.breadth.requested+' comparable</span></div>'+
      '<div><small>基準價格完整</small><strong>'+ratio(referenceIntegrity)+'</strong><span>'+q.referenceIssues+' reference issues</span></div></div>'+
      '<p class="block-note">健康狀態不把歷史行情冒充即時行情；覆蓋、比較窗口及基準異常分開計算。</p>'+
      '<div class="quality-grid">'+metrics.map(([label,value])=>'<div><small>'+esc(label)+'</small><strong>'+esc(value)+'</strong></div>').join('')+'</div>'+
      (r?'<p class="block-note">'+esc(readinessText(r))+'</p>':'')+
      (previousState?'<p class="micro">Previous refresh · '+esc(time(new Date(previousState.time).toISOString())+' · '+previousState.tone+' · '+previousState.latest+' valid prices')+'</p>':'')+
      (previousExport?'<p class="micro">Previous export · '+esc(time(new Date(previousExport.time).toISOString())+' · '+previousExport.latest+'/'+previousExport.requested+' valid prices')+'</p>':'')+
      (memoryStatus?'<p class="warn">'+esc(memoryStatus)+'</p>':'');
  }

  function renderWidgets() {
    if($('drawer').open)renderActivity();
    if (visible('overview')) renderCards();
    bridge.onRadar?.();
    if (visible('summary')) {
      $('tone').textContent=model.tone;
      $('tone').className='tag '+(model.risk.alert?'warn':model.tone==='Positive'?'up':model.tone==='Negative'?'down':'');
      if(!bridge.funds)$('summaryBody').textContent=model.summary;
    }
    if (visible('breadth')) renderBreadth();
    if (visible('priority')) renderPriority();
    if (visible('movers')) renderMovers();
    if (visible('catalysts')) renderCatalysts();
    if (visible('heatmap')) renderHeatmap();
    if (visible('events')) renderEvents();
    if (visible('alerts')) renderAlerts();
    if (visible('quality')) renderQuality();
  }

  function readinessText(r) {
    return r.status+' · '+r.latest+'/'+r.requested+' latest · '+r.missing+' missing · '+r.regular+'/'+r.regularRequested+
      ' regular · '+r.fresh+' current · FX '+(r.usableFx?'available':'unverified')+
      (r.missingCore.length?' · core missing '+r.missingCore.join(', '):'')+(r.warning?' · provider warning':'');
  }

  function extendExport(snapshot) {
    // Derive exported intelligence from the exact response backing the downloaded file.
    const r=exportReadiness(snapshot,activeCore());
    const q=Object.fromEntries(snapshot.quotes.map(x=>[x.symbol,quotes[x.symbol]]));
    const same=Boolean(metadata.quotes) && snapshot.request_completed_at===metadata.fetchedAt &&
      snapshot.quotes.every(row=>(row.latest?.quote_timestamp ?? null)===(q[row.symbol]?.latest?.quoteTimestamp ?? null)
        && (row.latest?.price ?? null)===(q[row.symbol]?.latest?.price ?? null));
    const intel={version:'3.0',kind:'rule_derived',readiness:r};
    if (same && model) {
      const {window,valid,requested,advancing,declining,unchanged,missing,stale,coverage,referenceDay}=model.breadth;
      Object.assign(intel,{market_summary:model.summary,market_tone:model.tone,watchlist_breadth:{window,valid,requested,
        advancing,declining,unchanged,missing,stale,coverage,referenceDay},
        priority_symbols:model.items.filter(x=>x.score.score>0).sort((a,b)=>b.score.score-a.score.score).slice(0,8)
          .map(x=>({symbol:x.symbol,attention_score:x.score.score,components_available:x.score.completeness})),
        group_strength:model.groups.map(x=>({id:x.id,name:x.name,members:x.members,comparable:x.count,average_change_percent:x.average,
          median_change_percent:x.median,benchmark:x.benchmark,benchmark_change_percent:x.benchmarkChange,
          relative_strength_percentage_points:x.relative,latest_quotes:x.latest,data_issues:x.issues,health:x.health})),
        active_alerts:Object.values(alertRecords).filter(x=>x.resolved==null).map(x=>({rule:x.rule,symbol:x.symbol,severity:x.severity})),
        upcoming_events:model.events.map(x=>({symbol:x.symbol,kind:x.kind,date:x.date,end:x.end,confidence:x.confidence})),
        data_quality_summary:model.quality});
    }
    return {snapshot:{...snapshot,intelligence:intel},readiness:r,message:readinessText(r)};
  }

  async function rememberExport(r) {
    const value={time:Date.now(),latest:r.latest,requested:r.requested,status:r.status};
    const previous=previousExport;
    previousExport=value;
    const db=await memory;
    if (db) {
      try { await recordState(db,'exports',value,settings.retention); } catch(error) { memoryStatus=error.message; }
    }
    return previous ? ' · previous '+previous.latest+'/'+previous.requested+' latest' : '';
  }

  let activityRequest=null;
  function activityMarkup(symbol,q) {
    if(!supportsPullbacks(q) || q.symbol!==symbol)return '';
    const us=q.profile.kind==='US_EQUITY' && q.quoteType==='EQUITY' && /^[A-Z][A-Z0-9.-]*$/.test(symbol);
    const links=us?'<p><a target="_blank" rel="noopener noreferrer" href="https://www.nasdaq.com/market-activity/stocks/'+
      symbol.toLowerCase()+'/institutional-holdings">Nasdaq 機構持倉 ↗</a> · '+
      '<a target="_blank" rel="noopener noreferrer" href="https://www.sec.gov/edgar/browse/?CIK='+symbol+
      '">SEC 大股東申報 ↗</a></p>':'';
    return (bridge.moves?'<section class="drawer-sect" id="movePanel"></section>':'')+
      '<details class="drawer-sect" id="activityPanel"><summary>量價異動'+(us?'與機構申報':'')+'</summary>'+
      '<p id="activityNow"></p><div id="activityDays" aria-live="polite"></div>'+
      '<p class="micro">量價只能顯示交易活躍程度，無法辨認買賣方或證實波動原因。</p>'+links+
      (us?'<small class="micro">比對 13F 季末股數可看增減持，申報通常可晚至季末後 45 天。持股超過 5% 的重大變化可查 13D／13G。</small>':'')+'</details>';
  }

  function renderActivity() {
    const symbol=drawerSymbol, q=quotes[symbol], node=$('activityDays');
    if(!$('drawer').open || !node || !supportsPullbacks(q) || q.symbol!==symbol)return;
    const now=Date.now(), flow=bridge.dayCharts.chart(symbol)?.volumeWindow || bridge.details(symbol)?.chart?.volumeWindow;
    const ratio=currentVolumeRatio(q,flow,now), cumulative=volumeRatio(q,now);
    const status=freshness(q,q.regular,now);
    $('activityNow').textContent=ratio!==null?
      (ratio>=3?'突然放量 · ':'')+'5 分鐘量為過去 '+flow.count+' 日同期的 '+decimal(ratio)+'× · 截至 '+time(new Date(flow.end).toISOString()):
      cumulative!==null && FRESH.includes(status)?'正常盤累計量 / 3 個月全日均量 '+decimal(cumulative)+'× · '+status+' · '+time(q.regular.quoteTimestamp):
      '暫無可比的盤中成交量。';
    const chart=bridge.cachedAnnual(symbol);
    if(!chart){
      const waiting=activityRequest?.symbol===symbol;
      node.innerHTML='<button class="tiny" id="loadActivity"'+(waiting?' disabled':'')+'>'+(waiting?'載入中…':'查看近 5 日放量漲跌')+'</button>';
      return;
    }
    const result=dailyActivity(q,chart,now);
    if(!result.rows){node.textContent='近 5 日量價缺資料 · '+result.reason;return;}
    const streak=result.streak>=2?'連續 '+result.streak+' 日放量'+(result.direction>0?'上漲':'下跌'):'近 5 個交易日';
    node.innerHTML='<strong>'+streak+'</strong><div class="activity-days">'+result.rows.map(r=>
      '<div><small>'+esc(r.date.slice(5))+'</small><b class="'+color(r.move)+'">'+percent(r.move)+'</b>'+
      '<span class="'+(r.spike?'warn':'')+'">'+decimal(r.ratio)+'×</span>'+(r.spike?'<small class="warn">突增</small>':'')+'</div>').join('')+
      '</div><small class="micro">Yahoo Finance · 截至 '+esc(result.rows.at(-1).date)+' · 每日量比為當日量除以前 20 日均量。達 2 倍標示突增，連續至少兩天達 1.5 倍且同向漲跌標示持續放量。</small>';
  }

  async function loadActivity(){
    const request={symbol:drawerSymbol};
    activityRequest=request;
    const current=()=>activityRequest===request && $('drawer').open && drawerSymbol===request.symbol;
    renderActivity();
    let chart;
    try {chart=await bridge.chart(request.symbol,'1Y',current);}
    catch {chart=null;}
    if(!current())return;
    activityRequest=null;
    renderActivity();
    if(!chart && $('activityDays'))$('activityDays').append(' 日線暫時無法取得，請稍後重試。');
  }

  function renderDrawer() {
    const symbol=drawerSymbol, item=items[symbol], q=quotes[symbol], p=q?.latest, d=bridge.details(symbol);
    const core=settings.core.includes(symbol);
    const parts=item?.score.parts.map(x=>'<div class="list-line"><div>'+esc(x.label)+'<small>'+esc(x.rule)+'</small></div><span class="number">'+
      (x.value===null?'N/A':x.value)+'/'+x.limit+'</span></div>').join('') || '';
    const sessionRows=[['Regular',q?.regular],['Pre-market',q?.pre],['After-hours',q?.post],['Overnight',q?.overnight]];
    const range=(low,high)=>number(low)&&number(high)?price(low,q?.currency)+' – '+price(high,q?.currency):'—';
    const bounds=(low,high)=>number(low)&&number(high)&&number(p?.price)&&high>=low?
      '<div class="track" aria-hidden="true"><i style="left:'+Math.max(0,Math.min(100,high===low?50:100*(p.price-low)/(high-low)))+'%"></i></div>':'';
    const active=Object.values(alertRecords).filter(x=>x.symbol===symbol && x.resolved==null);
    $('drawerTitle').textContent=symbol;
    $('drawerBody').innerHTML='<section class="drawer-sect"><div class="drawer-grid"><div><small>Latest '+esc(q?.currency || '')+'</small><b>'+price(p?.price,q?.currency)+' '+formatMove(quoteChange(p))+'</b></div>'+
      '<div><small>Regular</small><b>'+price(q?.regular?.price,q?.currency)+' '+formatMove(quoteChange(q?.regular))+'</b></div></div>'+
      '<p>'+esc([time(p?.quoteTimestamp),p?.source,p?.session,item?.status || p?.freshnessStatus].filter(Boolean).join(' · '))+'</p>'+
      (comparisonSymbol(symbol)?'<button class="tiny" data-open-study="'+esc(symbol)+'">多股比較</button> ':'')+
      '<button class="tiny" id="toggleCore" aria-pressed="'+core+'"'+(symbols.includes(symbol)?'':' disabled')+'>'+(core?'★ Core Watch':'☆ Mark Core Watch')+'</button></section>'+
      activityMarkup(symbol,q)+
      (bridge.funds && comparisonSymbol(symbol) && q?.quoteType!=='ETF'?'<section id="fundPanel" class="drawer-sect"></section>':'')+
      '<section class="security-profile" aria-label="標的基本資料">'+securityProfileMarkup(symbol,{drawer:true})+'</section>'+
      '<section class="drawer-sect"><h3>Session breakdown</h3>'+sessionRows.map(([label,point])=>'<div class="list-line"><span>'+label+'</span><small>'+quoteFields(point,q?.currency)+'</small></div>').join('')+'</section>'+
      '<section class="drawer-sect" id="drawerExplain"><h3>Attention score '+(item?item.score.score+'/100 · '+item.score.completeness+'/8 inputs':'—')+'</h3>'+
      '<p class="micro">Information priority. Relative '+(item?.relative?decimal(item.relative.value)+' pp vs '+esc(item.benchmark)+' · '+esc(item.relative.basis.replaceAll('_',' ')):'N/A')+'</p>'+
      (parts?'<details id="drawerParts"'+(showExplanation?' open':'')+'><summary>Scoring details</summary>'+parts+'</details>':'')+
      '<p class="micro">5m '+percent(item?.moves[5])+' · 15m '+percent(item?.moves[15])+' · 60m '+percent(item?.moves[60])+
      (item?.moves[5]==null?' · Collecting Data':'')+'</p>'+
      (active.length?'<p class="warn">'+esc(active.map(x=>x.message).join(' · '))+'</p>':'')+
      (item?.reasons.length?'<p class="warn">Data attention '+item.dataScore+'/100 · '+esc(item.reasons.map(([label])=>label).join(' · '))+'</p>':'')+
      '</section><section class="drawer-sect"><h3>Price range</h3><p>Day '+range(q?.dayLow,q?.dayHigh)+'</p>'+bounds(q?.dayLow,q?.dayHigh)+
      '<p>52 weeks '+range(q?.weekLow,q?.weekHigh)+' · Verified distance high '+percent(item?.distance?.high)+' / low '+percent(item?.distance?.low)+'</p>'+
      bounds(q?.weekLow,q?.weekHigh)+'</section><section class="drawer-sect"><h3>History</h3><div class="module-controls">'+
      Object.entries({'1D':'1D','5D':'5D','1M':'1M','3M':'3M','6M':'6M',YTD:'YTD','1Y':'52 週','5Y':'5 年'}).map(([r,label])=>
        '<button class="tiny" data-chart="'+r+'" aria-pressed="'+(r===chartRange)+'">'+label+'</button>').join('')+'</div><div id="drawerChart">'+
      (chartLoading?empty('Loading chart…'):chartError?empty(chartError):chartMarkup(drawerChart,{range:chartRange,quote:q}))+'</div></section>'+
      '<section class="drawer-sect"><h3>Events &amp; data</h3>'+(item?.events.map(x=>'<p>'+eventMarkup(x)+'</p>').join('') || '<p>Upcoming events N/A</p>')+
      '<p id="drawerDistribution">Last historical distribution '+price(d?.divShare,q?.currency)+' · Ex-date '+esc(time(d?.divExDate))+'</p>'+
      '<p>Annual dividend rate '+(number(q?.annualDividendRate)?price(q.annualDividendRate,q.currency):'N/A')+'</p>'+
      '<p>Reference '+price(p?.referencePrice,q?.currency)+' · '+esc([p?.referenceType,time(p?.referenceTimestamp),p?.referenceTimestampStatus].filter(Boolean).join(' · '))+'</p>'+
      '<p>'+esc([p?.sourceField,p?.quoteType,p?.timestampMeaning,p?.validationStatus,metadata.warning].filter(Boolean).join(' · '))+'</p>'+
      (q?.manualOvernight?'<p>Manually imported reference '+price(q.manualOvernight.price,q?.currency)+' · '+esc(time(q.manualOvernight.time))+'</p>':'')+
      '<button class="tiny" id="drawerDiagnostic">Quote diagnostics</button> <a href="https://finance.yahoo.com/quote/'+encodeURIComponent(symbol)+'/" target="_blank" rel="noopener noreferrer">Yahoo Finance</a></section>';
    renderActivity();
    bridge.moves?.render();
    bridge.funds?.render();
    $('drawerParts')?.addEventListener('toggle',event=>{showExplanation=event.target.open});
  }

  async function fetchChart(range) {
    const symbol=drawerSymbol, token=++chartToken;
    chartRange=range;
    chartError='';
    chartLoading=true;
    renderDrawer();
    try {
      drawerChart=null;
      const chart=await bridge.chart(symbol,range,()=>token===chartToken && $('drawer').open);
      if (token===chartToken) drawerChart=chart;
    } catch(error) {
      if (token===chartToken) chartError=error.message;
    } finally {
      if (token===chartToken && $('drawer').open) {
        chartLoading=false;
        if(range==='1D'||range==='1Y')renderActivity();
        if(range==='1D')bridge.moves?.queue();
        const target=$('drawerChart');
        target.innerHTML=chartError?empty(chartError):chartMarkup(drawerChart,{range,quote:quotes[symbol]});
        if (range==='1D' && drawerSymbol) {
          const current=bridge.details(drawerSymbol);
          const historic=$('drawerDistribution');
          if (historic && current?.divShare!=null) historic.textContent='Last historical distribution '+price(current.divShare,quotes[drawerSymbol]?.currency)+' · Ex-date '+time(current.divExDate);
        }
      }
    }
  }

  function openDrawer(symbol, explain) {
    if (!terminalSymbols(symbols).includes(symbol) && !settings.overview.includes(symbol)) return;
    hideSecurityPopover();
    drawerSymbol=symbol;
    bridge.moves?.reset(symbol);
    if(!settings.power)bridge.moves?.fillIndices();
    bridge.funds?.reset(symbol);
    chartRange='1D';
    drawerChart=null;
    chartError='';
    chartLoading=false;
    showExplanation=Boolean(explain);
    if (!$('drawer').open) $('drawer').showModal();
    const scroll=$('drawerBody');
    scroll.scrollTop=0;
    if (!settings.power) fetchChart('1D');
    else renderDrawer();
    if (explain) $('drawerExplain').scrollIntoView({block:'start'});
  }

  function setCore(symbol) {
    if (!symbols.includes(symbol)) return;
    save({core:settings.core.includes(symbol)?settings.core.filter(s=>s!==symbol):[...settings.core,symbol]},{derive:true});
  }

  function orderedMove(list,key,newKey) {
    if (!list.includes(key) || !list.includes(newKey) || key===newKey) return list;
    const out=list.filter(x=>x!==key);
    out.splice(list.indexOf(newKey),0,key);
    return out;
  }

  function moveSetting(type,key,target) {
    if (type==='column') save({columns:orderedMove(settings.columns,key,target)});
    if (type==='widget') save({layouts:{...settings.layouts,[settings.mode]:orderedMove(settings.layouts[settings.mode],key,target)}},{layout:true});
    if (type==='group') {
      const order=orderedMove(settings.groups.map(g=>g.id),key,target);
      save({groups:order.map(id=>settings.groups.find(g=>g.id===id))},{derive:true});
    }
    renderSettings();
  }

  const selectField=(name,label,entries)=>'<label>'+esc(label)+'<select data-setting="'+name+'">'+options(entries,settings[name])+'</select></label>';
  const checkField=(name,label)=>'<label class="checkline"><input type="checkbox" data-setting="'+name+'"'+(settings[name]?' checked':'')+'> '+esc(label)+'</label>';
  const arrows=(type,id)=>'<button data-shift="'+type+'" data-key="'+esc(id)+'" data-step="-1" aria-label="Move up">↑</button>'+
    '<button data-shift="'+type+'" data-key="'+esc(id)+'" data-step="1" aria-label="Move down">Lower</button>';
  const orderFeature=(type,key)=>' data-order-type="'+type+'" data-key="'+esc(key)+'" draggable="true"';

  function renderSettings() {
    const columns=bridge.columns(), mode=settings.mode;
    const columnKeys=[...settings.columns,...columns.map(([key])=>key).filter(key=>!settings.columns.includes(key))];
    const widgetKeys=[...settings.layouts[mode],...Object.keys(WIDGETS).filter(k=>!settings.layouts[mode].includes(k))];
    const toolbox=$('settingsBody');
    const offset=toolbox.scrollTop;
    const appearance='<fieldset><legend>Appearance &amp; refresh</legend><div class="settings-grid">'+
      selectField('theme','Theme',Object.entries(THEMES))+selectField('language','Summary language',[['zh-Hant','繁體中文'],['en','English']])+
      selectField('font','Font size',[['small','Small'],['standard','Standard'],['large','Large']])+
      selectField('density','Table density',[['compact','Compact'],['comfortable','Comfortable']])+
      selectField('mode','Dashboard mode',Object.entries(MODES))+selectField('interval','Auto refresh',[[0,'Off'],[30,'30 seconds'],[60,'60 seconds'],[120,'120 seconds']])+
      checkField('power','Low Power Mode')+checkField('motion','Reduce motion')+'</div></fieldset>';
    const dashboard='<fieldset><legend>'+esc(MODES[mode])+' layout</legend>'+
      widgetKeys.map(key=>'<div class="settings-row"'+orderFeature('widget',key)+'><label class="checkline"><input type="checkbox" data-widget-toggle="'+key+'"'+
        (settings.layouts[mode].includes(key)?' checked':'')+(key==='watchlist'?' disabled':'')+'> '+esc(WIDGETS[key])+'</label>'+arrows('widget',key)+'</div>').join('')+
      '<button class="tiny" data-cmd="reset-layout">Reset dashboard</button></fieldset>';
    const columnPanel='<fieldset><legend>Column manager</legend><div class="module-controls">'+
      [['scan','Quick Scan'],['overnight','Extended Hours'],['full','Professional Full'],['default','Restore default columns']].map(([k,l])=>'<button class="tiny" data-preset="'+k+'">'+l+'</button>').join('')+'</div>'+
      columnKeys.map(key=>{
        const label=columns.find(([k])=>key===k)?.[1] || key;
        return '<div class="settings-row"'+orderFeature('column',key)+'><label class="checkline"><input type="checkbox" data-column-toggle="'+key+'"'+
          (settings.columns.includes(key)?' checked':'')+(key==='symbol'?' disabled':'')+'> '+esc(label)+'</label>'+
          (key!=='symbol' && settings.columns.includes(key)?'<button data-pin="'+key+'" aria-pressed="'+settings.pinned.includes(key)+'">'+(settings.pinned.includes(key)?'Unpin':'Pin')+'</button>':'')+
          arrows('column',key)+'</div>';
      }).join('')+'</fieldset>';
    const groups='<fieldset><legend>Watchlist groups &amp; Core Watch</legend><p class="block-note">A symbol can appear in several groups. Edit the group’s ticker list to move or tag symbols.</p>'+
      settings.groups.map(g=>'<div'+orderFeature('group',g.id)+'><details><summary>'+esc(g.name)+' · '+g.symbols.filter(s=>symbols.includes(s)).length+'</summary>'+
        '<div class="settings-row"><input aria-label="Group name" value="'+esc(g.name)+'" maxlength="50" data-group-name="'+g.id+'">'+arrows('group',g.id)+
        '<button class="tiny" data-remove-group="'+g.id+'">Delete group</button></div><textarea rows="2" maxlength="2100" aria-label="Group symbols" data-group-members="'+g.id+'">'+
        esc(g.symbols.filter(s=>symbols.includes(s)).join(' '))+'</textarea></details></div>').join('')+
      '<div class="settings-row"><input id="newGroup" aria-label="New group name" placeholder="New group name" maxlength="50"><button data-cmd="add-group">Add group</button></div>'+
      '<label for="coreSymbols">Core Watch symbols</label><textarea id="coreSymbols" maxlength="2100" rows="2">'+esc(activeCore().join(' '))+'</textarea></fieldset>';
    const scoring='<fieldset><legend>Alert thresholds &amp; priority weights</legend><div class="settings-grid">'+
      Object.entries(settings.thresholds).map(([key,value])=>'<label>'+LABELS[key]+'<input type="number" min="0" max="100" step=".1" data-threshold="'+key+'" value="'+value+'"></label>').join('')+
      COMPONENTS.map(([key,label,,rule])=>'<label title="'+esc(rule)+'">'+esc(label)+' weight<input type="number" min="0" max="100" step="1" data-weight="'+key+'" value="'+settings.weights[key]+'"></label>').join('')+
      '</div><p class="micro">Total weight limit: 100. Default VIX warning: strictly greater than 25.</p><div class="settings-row">'+
      checkField('sound','High-alert sound')+checkField('notifications','Browser notifications')+'</div></fieldset>';
    const events='<fieldset><legend>Sourced events &amp; verified ranges</legend>'+
      '<p class="block-note">Add issuer-sourced dates or same-currency, split-adjusted 52-week ranges using the JSON template. Provider ranges remain visible in the watchlist.</p>'+
      '<div class="settings-row"><button class="tiny" data-cmd="event-template">Download template</button><label class="tiny">Import evidence JSON <input type="file" id="eventImport" accept=".json,application/json"></label></div>'+
      '<p class="micro">'+settings.events.length+' locally supplied event(s) · '+Object.keys(settings.ranges).length+' verified range(s)</p></fieldset>';
    const storage='<fieldset><legend>Local storage</legend><div class="settings-grid">'+selectField('retention','Market history retention',[[1,'1 day'],[3,'3 days'],[7,'7 days'],[14,'14 days']])+
      '</div><div class="settings-row"><button class="tiny" data-cmd="export-memory">Export market history</button><button class="tiny" data-cmd="clear-memory">Clear market history</button></div>'+
      '<p class="micro">Up to 50,000 timestamped observations and 200 entries per snapshot history. Alert history retains up to 1,000 entries.</p>'+
      '<div class="settings-row"><button class="tiny" data-cmd="export-settings">Export settings</button><label class="tiny">Import settings <input type="file" id="settingImport" accept=".json,application/json"></label>'+
      '<button class="tiny" data-cmd="restore-settings">Restore defaults</button></div></fieldset>';
    toolbox.innerHTML=settingsSection==='columns'?columnPanel:settingsSection==='groups'?groups:appearance+dashboard+columnPanel+groups+scoring+events+storage;
    toolbox.scrollTop=offset;
  }

  function showSettings(section='all') {
    settingsSection=section;
    $('settingsTitle').textContent=section==='columns'?'Column manager':section==='groups'?'板塊與主題分類':'Terminal settings';
    $('settingsStatus').textContent='';
    renderSettings();
    $('settingsBody').scrollTop=0;
    $('settingsDialog').showModal();
  }

  function parseSymbols(text) {
    return [...new Set(text.toUpperCase().split(/[\s,;]+/).filter(s=>SYMBOL.test(s) && symbols.includes(s)))];
  }

  async function chooseSettings(event) {
    const control=event.target;
    const {setting,threshold,weight,widgetToggle,columnToggle,groupName,groupMembers}=control.dataset;
    const status=$('settingsStatus');
    try {
      if (setting) {
        let value=control.type==='checkbox'?control.checked:control.value;
        if (['interval','retention'].includes(setting)) value=Number(value);
        if (setting==='notifications' && value) {
          value=Boolean(globalThis.Notification) && await Notification.requestPermission()==='granted';
          if (!value) status.textContent='Browser notifications were not granted.';
        }
        if (setting==='sound' && value && globalThis.AudioContext) {
          audio ??= new AudioContext();
          await audio.resume();
        }
        save({[setting]:value},{derive:['language','mode'].includes(setting),table:!['theme','font','motion'].includes(setting),layout:setting==='mode'});
        if (setting==='interval') { $('interval').value=String(settings.interval); bridge.schedule(); }
        if (setting==='power') {renderWidgets();renderComparisons();}
        if (setting==='mode' || setting==='notifications') renderSettings();
      } else if (threshold || weight) {
        const key=threshold || weight, field=threshold?'thresholds':'weights', n=control.valueAsNumber;
        const values={...settings[field],[key]:n};
        if (!number(n) || n<0 || n>100 || weight && Object.values(values).reduce((sum,x)=>sum+x,0)>100) {
          control.value=settings[field][key];
          throw Error('Enter a valid value. Priority weights must total 100 or less.');
        }
        save({[field]:values},{derive:true});
        if (settings[field][key]!==n) control.value=settings[field][key];
      } else if (widgetToggle) {
        const keys=settings.layouts[settings.mode];
        save({layouts:{...settings.layouts,[settings.mode]:control.checked?[...keys,widgetToggle]:keys.filter(k=>k!==widgetToggle)}},{layout:true});
        renderWidgets(); renderSettings();
      } else if (columnToggle) {
        save({columns:control.checked?[...settings.columns,columnToggle]:settings.columns.filter(k=>k!==columnToggle)});
        renderSettings();
      } else if (groupName || groupMembers) {
        if (groupName && !control.value.trim()) throw Error('Group name is required.');
        save({groups:settings.groups.map(g=>g.id===(groupName||groupMembers)?
          {...g,...(groupName?{name:control.value}:{symbols:parseSymbols(control.value)})}:g)},{derive:true});
        syncControls();
        if (groupMembers) control.value=parseSymbols(control.value).join(' ');
      } else if (control.id==='coreSymbols') {
        save({core:parseSymbols(control.value)},{derive:true});
        control.value=activeCore().join(' ');
      } else if (['settingImport','eventImport'].includes(control.id)) {
        const [file]=control.files;
        if (!file) return;
        if (file.size>MAX_IMPORT_BYTES) throw Error('Maximum import size is 256 KB.');
        const content=await file.text();
        if (control.id==='settingImport') {save(importSettings(content),{derive:true,layout:true});refreshExtras();}
        else {
          const found=JSON.parse(content);
          if (found?.version!==1 || !Array.isArray(found.events) || !found.ranges || typeof found.ranges!=='object' || Array.isArray(found.ranges)) throw Error('Use the version 1 evidence template.');
          const events=normalizeEvents(found.events);
          const ranges=normalizeSettings({ranges:found.ranges}).ranges;
          if (events.length!==found.events.length || Object.keys(ranges).length!==Object.keys(found.ranges).length) throw Error('Some events or ranges are invalid. Check symbols, dates, scope and HTTPS sources.');
          save({events,ranges},{derive:true});
        }
        syncControls(); bridge.schedule(); renderSettings();
        status.textContent='Import saved.';
      }
    } catch(error) { status.textContent=error.message; }
  }

  async function settingsClick(event) {
    const button=event.target.closest('button');
    if (!button) return;
    const {cmd,preset,pin,shift,key,step,removeGroup}=button.dataset;
    try {
      if (preset) {
        const columns=preset==='default'?normalizeSettings().columns:PRESETS[preset];
        save({columns,pinned:[]});
      } else if (pin) save({pinned:settings.pinned.includes(pin)?settings.pinned.filter(x=>x!==pin):[...settings.pinned,pin].slice(-2)});
      else if (shift) {
        const list=shift==='column'?settings.columns:shift==='widget'?settings.layouts[settings.mode]:settings.groups.map(g=>g.id);
        const index=list.indexOf(key), target=list[index+Number(step)];
        if (index>=0 && target) moveSetting(shift,key,target);
        return;
      } else if (removeGroup) {
        save({groups:settings.groups.filter(g=>g.id!==removeGroup)},{derive:true});
        syncControls();
      } else if (cmd==='add-group') {
        const name=$('newGroup').value.trim();
        if (!name || settings.groups.length>=30) throw Error('Enter a group name. The limit is 30 groups.');
        save({groups:[...settings.groups,{id:'group-'+Date.now(),name,symbols:[]}]},{derive:true});
        syncControls();
      } else if (cmd==='reset-layout') {
        save({layouts:{...settings.layouts,[settings.mode]:LAYOUTS[settings.mode]},collapsed:[],focus:false},{layout:true});
        renderWidgets();
      } else if (cmd==='restore-settings') {
        save({...normalizeSettings(),events:settings.events,ranges:settings.ranges,catalystNotes:settings.catalystNotes,
          pullbackReviews:settings.pullbackReviews},{derive:true,layout:true});
        syncControls(); bridge.schedule();
      } else if (cmd==='export-settings') return saveDownload(settings,'AUREUS_APEX_Settings.json');
      else if (cmd==='event-template') {
        return saveDownload({version:1,events:settings.events,ranges:settings.ranges},'AUREUS_APEX_Event_Evidence.json');
      } else if (cmd==='export-memory' || cmd==='clear-memory') {
        const db=await memory;
        if (!db) throw Error('Market history storage is unavailable.');
        if (cmd==='export-memory') return saveDownload(await exportMemory(db),'AUREUS_APEX_Market_History.json');
        if (!confirm('Clear local observations, alerts and export history?')) return;
        memoryEpoch++;
        bridge.clearPullbackHistory();
        await persistQueue;
        await clearMemory(db);
        samples={}; alertRecords={}; previousExport=null; previousState=null;
        updateModel(false);
        $('settingsStatus').textContent='Market history cleared.';
        return;
      }
      renderSettings();
    } catch(error) { $('settingsStatus').textContent=error.message; }
  }

  document.addEventListener('click',event=>{
    const control=event.target.closest('button, a[data-nav-widget]');
    if (!control) return;
    const {collapse,symbol,chart,heat,alertAction,alertId,navWidget,sector}=control.dataset;
    if (sector) {
      const active=sector==='all'?[]:settings.activeGroups.includes(sector)
        ? settings.activeGroups.filter(id=>id!==sector):[...settings.activeGroups,sector];
      save({activeGroups:active,group:active.length===1?active[0]:'all'});
      syncControls();
    } else if (collapse) {
      save({collapsed:settings.collapsed.includes(collapse)?settings.collapsed.filter(x=>x!==collapse):[...settings.collapsed,collapse]},{layout:true,table:false});
      renderWidgets();
      $(collapse).querySelector('[data-collapse]').focus({preventScroll:true});
    } else if (symbol) openDrawer(symbol,control.dataset.explain);
    else if (chart) {
      fetchChart(chart);
      $('drawerBody').querySelector('[data-chart="'+chart+'"]')?.focus({preventScroll:true});
    } else if (heat) { $('heatGroup').value=heat; renderHeatmap(); }
    else if (navWidget && !visible(navWidget)) {
      save({focus:false,layouts:{...settings.layouts,[settings.mode]:[...new Set([...settings.layouts[settings.mode],navWidget])]},
        collapsed:settings.collapsed.filter(key=>key!==navWidget)},{layout:true,table:false});
      renderWidgets();
    } else if (alertAction && alertRecords[alertId]) {
      const action={acknowledge:'acknowledged',snooze:'snoozed',dismiss:'dismissed'}[alertAction];
      alertRecords[alertId]={...alertRecords[alertId],action,snoozeUntil:action==='snoozed'?Date.now()+3600000:null};
      persistAlerts(); renderAlerts();
    }
    if (control.id==='loadActivity') loadActivity();
    if (control.id==='toggleCore') { setCore(drawerSymbol); renderDrawer(); $('toggleCore').focus(); }
    if (control.id==='drawerDiagnostic') { $('drawer').close(); bridge.diagnostics([drawerSymbol]); }
  });
  document.addEventListener('pointerover',event=>{
    if (event.pointerType && event.pointerType!=='mouse' && event.pointerType!=='pen') return;
    const anchor=event.target.closest(PROFILE_TRIGGER);
    if (!anchor || anchor.contains(event.relatedTarget)) return;
    if (anchor.closest('#cards') && profileAnchor?.closest('#cards') && !$('securityPopover').hidden) {
      clearTimeout(profileCloseTimer);
      clearTimeout(switchTimer);
      switchTimer=setTimeout(()=>{if(anchor.matches(':hover'))showSecurityPopover(anchor,0);},300);
    } else showSecurityPopover(anchor);
  });
  document.addEventListener('pointerout',event=>{
    const anchor=event.target.closest(PROFILE_TRIGGER);
    if (anchor && !anchor.contains(event.relatedTarget) && (anchor===profileAnchor ||
        (anchor.closest('#cards') && profileAnchor?.closest('#cards')))) deferSecurityPopoverClose();
  });
  $('securityPopover').addEventListener('pointerenter',()=>clearTimeout(profileCloseTimer));
  $('securityPopover').addEventListener('pointerleave',deferSecurityPopoverClose);
  document.addEventListener('focusin',event=>{
    const anchor=event.target.closest(PROFILE_TRIGGER);
    if (anchor?.matches(':focus-visible')) showSecurityPopover(anchor,0);
  });
  document.addEventListener('focusout',event=>{
    const popover=$('securityPopover');
    if(event.target===profileAnchor && !popover.contains(event.relatedTarget))hideSecurityPopover();
    if(popover.contains(event.target) && !popover.contains(event.relatedTarget) && event.relatedTarget!==profileAnchor)hideSecurityPopover();
  });
  document.addEventListener('keydown',event=>{
    if(!profileAnchor)return;
    const popover=$('securityPopover');
    if(event.key==='Tab' && !event.shiftKey && event.target===profileAnchor && !popover.hidden){
      event.preventDefault();popover.querySelector('button:enabled')?.focus();
    }else if(event.key==='Escape'){
      if(popover.contains(event.target))profileAnchor.focus({preventScroll:true});
      hideSecurityPopover();
    }
  });
  document.addEventListener('scroll',event=>{
    if (event.target===$('securityPopover') || !profileAnchor) return;
    if (profileAnchor.isConnected && profileAnchor.matches(':hover,:focus-visible')) positionSecurityPopover(profileAnchor);
    else if (!$('securityPopover').matches(':hover,:focus-within')) hideSecurityPopover();
  },true);
  addEventListener('resize',hideSecurityPopover);
  $('closeDrawer').onclick=()=>$('drawer').close();
  $('drawer').addEventListener('close',()=>{
    // Returning keyboard focus to the source symbol must not reopen its preview.
    hideSecurityPopover();
    chartToken++;activityRequest=null;bridge.funds?.reset(null);
    bridge.moves?.reset(null);
  });
  $('settingsOpen').onclick=()=>showSettings();
  $('railSettings').onclick=()=>showSettings();
  $('columnsOpen').onclick=()=>showSettings('columns');
  $('manageGroups').onclick=()=>showSettings('groups');
  $('catalystDirection').onchange=renderCatalysts;
  $('catalystForm').onsubmit=addCatalystNote;
  $('catalystForm').elements.date.value=dateKey(Date.now());
  $('catalystLocalList').onclick=event=>{
    const button=event.target.closest('button[data-remove-catalyst]');
    if (!button) return;
    const index=Number(button.dataset.removeCatalyst);
    const note=settings.catalystNotes[index];
    if (!note) return;
    save({catalystNotes:settings.catalystNotes.filter((_,i)=>i!==index)},{derive:true});
    syncCatalystNotes();
    $('catalystFormStatus').textContent='已移除 '+note.symbol+' 的本機消息。';
  };
  $('closeSettings').onclick=$('doneSettings').onclick=()=>$('settingsDialog').close();
  $('settingsBody').onchange=chooseSettings;
  $('settingsBody').onclick=settingsClick;
  $('settingsBody').ondragstart=event=>{
    const el=event.target.closest('[data-order-type]');
    if (!el) return;
    drag={type:el.dataset.orderType,key:el.dataset.key};
    event.dataTransfer.setData('text/plain',drag.key);
  };
  $('settingsBody').ondragover=event=>{
    if (event.target.closest('[data-order-type]')?.dataset.orderType===drag?.type) event.preventDefault();
  };
  $('settingsBody').ondrop=event=>{
    const el=event.target.closest('[data-order-type]');
    if (el && drag?.type===el.dataset.orderType) { event.preventDefault(); moveSetting(drag.type,drag.key,el.dataset.key); }
    drag=null;
  };
  $('settingsBody').ondragend=()=>{drag=null;};
  $('dashboardMode').onchange=()=>save({mode:$('dashboardMode').value},{derive:true,layout:true});
  $('focusMode').onclick=()=>{save({focus:!settings.focus},{layout:true,table:false});renderWidgets();};
  $('quickFilter').onchange=()=>save({quick:$('quickFilter').value});
  $('groupFilter').onchange=()=>{
    const group=$('groupFilter').value;
    save({group,activeGroups:group==='all'?[]:[group]});
    syncControls();
  };
  $('search').oninput=()=>save({search:$('search').value});
  $('savedView').onchange=()=>applySavedView($('savedView').value);
  $('saveView').onclick=saveCurrentView;
  $('deleteView').onclick=deleteSavedView;
  $('viewName').onkeydown=event=>{if(event.key==='Enter'){event.preventDefault();saveCurrentView();}};
  $('comparisonSession').onchange=()=>save({sessions:{...settings.sessions,[settings.mode]:$('comparisonSession').value}},{derive:true});
  for (const [id,render] of [['priorityFilter',renderPriority],['moverCount',renderMovers],['heatGroup',renderHeatmap],['heatMode',renderHeatmap],['groupRank',renderHeatmap],
    ['eventType',renderEvents],['eventHorizon',renderEvents],['alertView',renderAlerts],['alertSeverity',renderAlerts]]) $(id).onchange=render;
  $('alertSymbol').oninput=renderAlerts;
  $('clearResolved').onclick=()=>{alertRecords=Object.fromEntries(Object.entries(alertRecords).filter(([,x])=>x.resolved==null));persistAlerts();renderAlerts();};
  applyAppearance(); syncControls(); applyLayout(); updateClock();
  setInterval(()=>{if (!document.hidden) updateClock();},1000);
  return {updateMarket, extendExport, rememberExport, syncControls, hideSecurityPopover, settings:()=>settings, item:s=>items[s], readiness:()=>readiness,
    filter:(s,{ignoreQuick=false}={})=>s.includes(settings.search.toUpperCase()) && (!settings.activeGroups.length || settings.activeGroups.some(id=>id==='ungrouped'
      ? !items[s]?.tags.length:items[s]?.tags.some(g=>g.id===id)))
      && (ignoreQuick || !model || matches(items[s] || {},settings.quick,model)),
    briefState:()=>({model,radar,vix:quotes['^VIX'],fetchedAt:metadata.fetchedAt,
      language:settings.language,power:settings.power,groupName:g=>GROUP_ZH[g.id]||g.name,
      sourceStatus:SEC_STATUS[secFeed.status],eventStatus:key=>CATALYST_STATUS[key]||'待核實'}),
    radarState:()=>({samples,observed:observed && Boolean(metadata.quotes),pinned:[...comparisons.keys()]}),
    chartsEnabled:()=>observed && !settings.power && !provider?.paused && !provider?.chartPaused,
    pinRow:s=>save({pinnedSymbols:settings.pinnedSymbols.includes(s)?settings.pinnedSymbols.filter(x=>x!==s):[s,...settings.pinnedSymbols].slice(0,100)}),
    topMoves:list=>list.filter(s=>model.breadth.observations[s]?.change)
      .sort((a,b)=>Math.abs(model.breadth.observations[b].change)-Math.abs(model.breadth.observations[a].change)).slice(0,10),
    materialUpdate:s=>radar?.bySymbol[s]?.recent.find(row=>row.material && row.status==='confirmed'),
    savePullbackReview:(symbol,review)=>save({pullbackReviews:{...settings.pullbackReviews,[symbol]:review}}),
    saveAutoPullbacks:value=>save({autoPullbacks:value}),
    readPullbackHistory:async()=>{const db=await memory;return db?readState(db,'pullback-history-v1'):null;},
    savePullbackHistory:value=>{
      // Order cache writes with the other browser history operations.
      const epoch=memoryEpoch;
      persistQueue=persistQueue.catch(()=>{}).then(async()=>{
        const db=await memory;
        if (db && epoch===memoryEpoch) await writeState(db,'pullback-history-v1',value);
      });
      return persistQueue;
    },
    saveInterval:value=>save({interval:value},{table:false}), openDrawer, renderWidgets};
}

import {COMPONENTS, DEFAULT_THRESHOLDS, EVENT_KINDS, finite, validDate} from '../lib/market-intelligence.mjs';
import {normalizeCatalyst} from '../lib/market-catalysts.mjs';
import {TERMINAL_REFERENCES} from '../lib/terminal-session.mjs';

export const MODES = {command:'Command', scan:'Quick Scan', overnight:'Overnight', terminal:'Data Terminal'};
export const THEMES = {obsidian:'Sovereign Obsidian Gold', emerald:'Emerald Intelligence', midnight:'Midnight Terminal', oled:'Pure Black OLED', platinum:'Platinum Light'};
export const SESSIONS = {LATEST:'Latest Session',REGULAR:'Regular',PRE_MARKET:'Pre-Market',AFTER_HOURS:'After-Hours',OVERNIGHT:'Overnight'};
export const WIDGETS = {overview:'Market overview', anomalies:'異常行情雷達', summary:'每日市場簡報', breadth:'Watchlist breadth', priority:'Priority queue',
  movers:'Market movers', catalysts:'催化劑雷達', heatmap:'Group heatmap', watchlist:'Smart watchlist', events:'Event radar', alerts:'Alert center', quality:'Data quality'};
export const LAYOUTS = {
  command:Object.keys(WIDGETS),
  scan:['anomalies','summary','movers','alerts','catalysts','watchlist'],
  overnight:['overview','anomalies','movers','priority','quality','summary','catalysts','watchlist'],
  terminal:['summary','watchlist']
};
export const DEFAULT_GROUPS = [
  ['funds','Core Index & ETFs','VFV.TO VOO XEQT.TO QQQ TEC.TO XMTM.TO SPMO SMH SPY SPYG'],
  ['semiconductors','Semiconductors & AI Hardware','NVDA NVDA.TO AMD AMD.TO TSM ASML ASML.TO AVGO AVGO.TO MU MU.TO MRVL AMKR COHR FORM LITE AAOI ENTG PLAB CBRS'],
  ['infrastructure','AI Infrastructure & Power','VRT VRT.TO CEG ETN PWR NVT MOD STRL GLW'],
  ['quantum','Quantum Computing','IONQ QNT QBTS RGTI'],
  ['technology','Core Technology','MSFT MSFT.TO GOOGL GOOG.TO AMZN AMZN.TO AAPL PLTR PLTR.TO'],
  ['ai-platforms','AI Software & Platforms','MSFT MSFT.TO GOOGL GOOG.TO AMZN AMZN.TO AAPL PLTR PLTR.TO TSLA TSLA.TO SPCX'],
  ['health','Healthcare & Medtech','LLY LLY.TO WST ISRG ISRG.TO COO MMSI DHR'],
  ['space','Space & Emerging Technology','RKLB LUNR SPCX AVAV SYM'],
  ['consumer','Consumer, Media & Commerce','DIS COST COST.TO BABA TSLA TSLA.TO'],
  ['industrials','Industrials & Automation','CP CP.TO CRS LIN ROP TDG TDY ETN PWR NVT MOD STRL VRT VRT.TO AVAV SYM'],
  ['autonomy','Robotics, EV & Autonomy','TSLA TSLA.TO AVAV SYM'],
  ['materials','Materials & Mining','NEM LIN GLW'],
  ['financials','Financials & Market Data','RY.TO SPGI'],
  ['income','Cash & Income','ZMMK.TO SGOV SPYI CEV'],
  ['macro','Macro / Index / FX / Crypto','^VIX ^VXN ^GSPC ^IXIC CADUSD=X USDCAD=X BTC-USD TAO22974-USD']
].map(([id,name,symbols]) => ({id,name,symbols:symbols.split(' ')}));
export const GROUP_SCHEMA_VERSION = 2;
export const EXTRA_COLUMNS = [['attention','Attention'],['group','Group'],['relative','Relative (pp)'],
  ['highDistance','52W High Distance'],['lowDistance','52W Low Distance'],['quality','Data Status'],['tags','Watch Tags'],['session','Session']];
export const PRESETS = {
  scan:['symbol','latestPrice','latestPct','quality','attention'],
  overnight:['symbol','latestPrice','latestPct','regular','dayPct','session','source'],
  full:['symbol','latestPrice','latestPct','regular','dayPct','range','chart','weekLow','weekHigh','divShare','divPayment',
    'earnings','source',...EXTRA_COLUMNS.map(([key])=>key)]
};
const TRADITIONAL_COLUMNS = PRESETS.full.slice(0,13);
const ID = /^[a-z0-9-]{1,45}$/;
export const SYMBOL = /^[A-Z0-9^=.-]{1,20}$/;
export const comparisonSymbol = s=>SYMBOL.test(s) && !s.includes('^') && !s.includes('=') && !s.endsWith('-USD');
const SETTINGS_KEY = 'apex-terminal-settings';
export const MAX_IMPORT_BYTES = 256 * 1024;
export const MOAT_REVIEW = {pending:'未核實', stable:'維持', improving:'改善', weakening:'轉弱'};
const text = (v,n) => typeof v === 'string' ? v.trim().slice(0,n) : '';
const option = (v,set,fallback) => set.includes(v) ? v : fallback;
const list = (v,max) => Array.isArray(v) ? v.slice(0,max) : [];
const unique = v => [...new Set(v)];
const symbols = v => unique(list(v,100).filter(x=>typeof x==='string' && SYMBOL.test(x)));
const bound = (v,min,max,other) => finite(v) && v >= min && v <= max ? v : other;
const ordered = (v, keys, fallback) => Array.isArray(v) ? unique(list(v,keys.length).filter(k=>keys.includes(k))) : [...fallback];

function migrateGroups(value) {
  if (!Array.isArray(value.groups) || value.groupSchema === GROUP_SCHEMA_VERSION) return value;
  const defaults=new Map(DEFAULT_GROUPS.map(group=>[group.id,group]));
  const seen=new Set();
  const groups=value.groups.map(group=>{
    const current=defaults.get(group?.id);
    if (!current) return group;
    seen.add(current.id);
    return {...group,symbols:current.symbols};
  });
  for (const group of DEFAULT_GROUPS) if (!seen.has(group.id)) groups.push(group);
  return {...value,groups,groupSchema:GROUP_SCHEMA_VERSION};
}

export function sourceLink(value) {
  if (typeof value !== 'string' || value.length > 400) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.search = '';
    url.hash = '';
    return url.href;
  }
  catch { return null; }
}

export function normalizeEvents(value) {
  return list(value,200).flatMap(event => {
    if (!event || typeof event.symbol !== 'string' || !SYMBOL.test(event.symbol) || !Object.hasOwn(EVENT_KINDS,event.kind)
      || !validDate(event.date)) return [];
    const source = sourceLink(event.source);
    if (!source || (event.end != null && (!validDate(event.end) || event.end < event.date))) return [];
    const end = event.end === event.date ? null : event.end ?? null;
    return [{symbol:event.symbol,kind:event.kind,date:event.date,end,source,
      confidence:end ? 'Estimated' : option(event.confidence,['Confirmed','Estimated','Unverified'],'Unverified'),
      timing:event.kind === 'earnings' ? option(event.timing,['BMO','AMC'],null) : null,
      amount:bound(event.amount,0,100000,null),currency:typeof event.currency==='string' && /^[A-Z]{3}$/.test(event.currency)?event.currency:null}];
  });
}

function normalizeRanges(value) {
  return Object.fromEntries(Object.entries(value || {}).slice(0,100).filter(([symbol,r]) => SYMBOL.test(symbol)
    && r && finite(r.low) && finite(r.high) && r.low > 0 && r.high >= r.low && typeof r.currency === 'string'
    && /^[A-Z]{3}$/.test(r.currency) && r.basis === 'split-adjusted' && validDate(r.asOf) && sourceLink(r.source))
    .map(([symbol,r])=>[symbol,{low:r.low,high:r.high,currency:r.currency,basis:r.basis,asOf:r.asOf,source:sourceLink(r.source)}]));
}

export function normalizePullbackReview(review) {
  const note = text(review?.note, 600), source = sourceLink(review?.source);
  if (!note || !source || !validDate(review?.date)) return null;
  const moat = option(review.moat,Object.keys(MOAT_REVIEW),'pending');
  const {low,high,currency} = review.range || {};
  if (review.range != null && (!finite(low) || !finite(high) || low<=0 || high<low ||
      typeof currency!=='string' || !/^[A-Z]{3}$/.test(currency))) return null;
  return {date:review.date,moat,note,source,range:review.range ? {low,high,currency} : null};
}

export function normalizeSettings(value = {}) {
  const raw = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
  const v = migrateGroups(raw), overview=symbols(v.overview);
  const thresholds = Object.fromEntries(Object.entries(DEFAULT_THRESHOLDS).map(([key,def]) =>
    [key,bound(v.thresholds?.[key],key === 'earnings' || key === 'dividends' ? 0 : .1,100,def)]));
  const weights = Object.fromEntries(COMPONENTS.map(([key,,weight])=>[key,bound(v.weights?.[key],0,100,weight)]));
  if (Object.values(weights).reduce((sum,n)=>sum+n,0) > 100) {
    for (const [key,,weight] of COMPONENTS) weights[key] = weight;
  }
  const groupIds = new Set();
  const groups = list(v.groups ?? DEFAULT_GROUPS,30).flatMap(g => {
    const name = text(g?.name,50);
    if (!g || typeof g.id !== 'string' || !ID.test(g.id) || !name || groupIds.has(g.id)) return [];
    groupIds.add(g.id);
    return [{id:g.id,name,symbols:symbols(g.symbols)}];
  });
  const columns = ['symbol',...ordered(v.columns,PRESETS.full,TRADITIONAL_COLUMNS).filter(k=>k!=='symbol')];
  const layouts = Object.fromEntries(Object.entries(LAYOUTS).map(([mode,keys])=>{
    const selected = ordered(v.layouts?.[mode],Object.keys(WIDGETS),keys);
    const widgets = selected.includes('watchlist') ? selected : [...selected,'watchlist'];
    if (v.catalystSchema!==1 && keys.includes('catalysts') && !widgets.includes('catalysts')) {
      const before=widgets.includes('heatmap')?'heatmap':'watchlist';
      widgets.splice(widgets.indexOf(before),0,'catalysts');
    }
    if (v.radarSchema!==1 && keys.includes('anomalies') && !widgets.includes('anomalies')) {
      widgets.splice(widgets.indexOf('overview')+1,0,'anomalies');
    }
    return [mode,widgets];
  }));
  const sessions = Object.fromEntries(Object.keys(MODES).map(mode=>[mode,
    option(v.sessions?.[mode],Object.keys(SESSIONS),mode==='overnight'?'OVERNIGHT':'LATEST')]));
  const selectableGroups=[...groupIds,'ungrouped'];
  const legacyGroup = selectableGroups.includes(v.group) ? v.group : 'all';
  const activeGroups = ordered(v.activeGroups,selectableGroups,legacyGroup==='all'?[]:[legacyGroup]);
  const viewIds=new Set();
  const savedViews=list(v.savedViews,20).flatMap(view=>{
    const id=text(view?.id,45),name=text(view?.name,40);
    if (!view || !ID.test(id) || !name || viewIds.has(id)) return [];
    viewIds.add(id);
    const viewGroups=ordered(view.activeGroups,selectableGroups,[]);
    const viewColumns=['symbol',...ordered(view.columns,PRESETS.full,TRADITIONAL_COLUMNS).filter(key=>key!=='symbol')];
    return [{id,name,search:text(view.search,100),quick:option(view.quick,
      ['all','priority','core','gainers','losers','overnight','earnings','dividends','high','low','issues'],'all'),
      activeGroups:viewGroups,columns:viewColumns,pinned:ordered(view.pinned,viewColumns,[]).filter(key=>key!=='symbol').slice(0,2),
      session:option(view.session,Object.keys(SESSIONS),'LATEST'),sortKey:option(view.sortKey,['watch',...PRESETS.full],'watch'),
      sortDirection:view.sortDirection===-1?-1:1}];
  });
  return {version:1, groupSchema:GROUP_SCHEMA_VERSION, catalystSchema:1, radarSchema:1, theme:option(v.theme,Object.keys(THEMES),'obsidian'), language:option(v.language,['zh-Hant','en'],'zh-Hant'),
    mode:option(v.mode,Object.keys(MODES),'command'), font:option(v.font,['small','standard','large'],'standard'),
    density:option(v.density,['compact','comfortable'],'compact'), interval:option(v.interval,[0,30,60,120],60),
    power:v.power === true, motion:v.motion === true, sound:v.sound === true, notifications:v.notifications === true,
    overview:overview.length ? overview.slice(0,18) : [...TERMINAL_REFERENCES],
    pinnedSymbols:symbols(v.pinnedSymbols),
    focus:v.focus === true, layouts, sessions, collapsed:ordered(v.collapsed,Object.keys(WIDGETS),[]), columns,
    pinned:ordered(v.pinned,columns,[]).filter(k=>k!=='symbol').slice(0,2), core:symbols(v.core), groups, weights, thresholds,
    retention:option(v.retention,[1,3,7,14],7), search:text(v.search,100),
    quick:option(v.quick,['all','priority','core','gainers','losers','overnight','earnings','dividends','high','low','issues'],'all'),
    group:activeGroups.length===1?activeGroups[0]:'all', activeGroups,
    savedViews,activeView:viewIds.has(v.activeView)?v.activeView:null,
    events:normalizeEvents(v.events), ranges:normalizeRanges(v.ranges),
    autoPullbacks:v.autoPullbacks!==false,
    pullbackReviews:Object.fromEntries(Object.entries(v.pullbackReviews || {}).slice(0,100).flatMap(([symbol,value])=>{
      const review=SYMBOL.test(symbol) && normalizePullbackReview(value);
      return review?[[symbol,review]]:[];
    })),
    catalystNotes:list(v.catalystNotes,100).map(normalizeCatalyst).filter(Boolean)};
}

export function loadSettings(storage) {
  try {
    const existing = JSON.parse(storage.getItem(SETTINGS_KEY));
    if (existing?.version === 1) return normalizeSettings(existing);
    return normalizeSettings({interval:JSON.parse(storage.getItem('apex-refresh-v20'))});
  } catch { return normalizeSettings(); }
}

export function saveSettings(storage, settings) {
  try { storage.setItem(SETTINGS_KEY,JSON.stringify(settings)); return true; }
  catch { return false; }
}

export function importSettings(text) {
  const value = JSON.parse(text);
  if (value?.version !== 1 || Array.isArray(value)) throw Error('Settings must use schema version 1.');
  return normalizeSettings(value);
}

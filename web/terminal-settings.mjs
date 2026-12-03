import {COMPONENTS, DEFAULT_THRESHOLDS, EVENT_KINDS, finite, validDate} from '../lib/market-intelligence.mjs';

export const MODES = {command:'Command', scan:'Quick Scan', overnight:'Overnight', terminal:'Data Terminal'};
export const THEMES = {obsidian:'Sovereign Obsidian Gold', emerald:'Emerald Intelligence', midnight:'Midnight Terminal', oled:'Pure Black OLED', platinum:'Platinum Light'};
export const SESSIONS = {LATEST:'Latest Session',REGULAR:'Regular',PRE_MARKET:'Pre-Market',AFTER_HOURS:'After-Hours',OVERNIGHT:'Overnight'};
export const WIDGETS = {overview:'Market overview', summary:'Smart summary', breadth:'Watchlist breadth', priority:'Priority queue',
  movers:'Market movers', heatmap:'Group heatmap', watchlist:'Smart watchlist', events:'Event radar', alerts:'Alert center', quality:'Data quality'};
export const LAYOUTS = {
  command:Object.keys(WIDGETS),
  scan:['summary','movers','alerts','watchlist'],
  overnight:['overview','movers','priority','quality','summary','watchlist'],
  terminal:['summary','watchlist']
};
export const DEFAULT_GROUPS = [
  ['funds','Core Index & ETFs','VFV.TO VOO XEQT.TO QQQ TEC.TO XMTM.TO SPMO SMH'],
  ['semiconductors','Semiconductor & AI','NVDA AMD TSM ASML AVGO MU MRVL AMKR COHR FORM LITE AAOI ENTG PLAB'],
  ['infrastructure','AI Infrastructure & Power','VRT CEG ETN PWR NVT MOD STRL'],
  ['quantum','Quantum Computing','IONQ QNT QBTS RGTI'],
  ['technology','Core Technology','MSFT GOOGL AMZN AAPL PLTR'],
  ['health','Healthcare & Medtech','LLY WST ISRG COO MMSI DHR'],
  ['space','Space & Emerging Technology','RKLB LUNR SPCX AVAV SYM CBRS'],
  ['income','Cash & Income','ZMMK.TO SGOV SPYI'],
  ['macro','Macro / Index / FX / Crypto','^VIX ^VXN ^GSPC ^IXIC CADUSD=X USDCAD=X BTC-USD TAO22974-USD']
].map(([id,name,symbols]) => ({id,name,symbols:symbols.split(' ')}));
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
const SETTINGS_KEY = 'apex-terminal-settings';
export const MAX_IMPORT_BYTES = 256 * 1024;
const text = (v,n) => typeof v === 'string' ? v.trim().slice(0,n) : '';
const option = (v,set,fallback) => set.includes(v) ? v : fallback;
const list = (v,max) => Array.isArray(v) ? v.slice(0,max) : [];
const unique = v => [...new Set(v)];
const symbols = v => unique(list(v,100).filter(x=>typeof x==='string' && SYMBOL.test(x)));
const bound = (v,min,max,other) => finite(v) && v >= min && v <= max ? v : other;
const ordered = (v, keys, fallback) => Array.isArray(v) ? unique(list(v,keys.length).filter(k=>keys.includes(k))) : [...fallback];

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

export function normalizeSettings(value = {}) {
  const v = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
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
    return [mode,selected.includes('watchlist') ? selected : [...selected,'watchlist']];
  }));
  const sessions = Object.fromEntries(Object.keys(MODES).map(mode=>[mode,
    option(v.sessions?.[mode],Object.keys(SESSIONS),mode==='overnight'?'OVERNIGHT':'LATEST')]));
  return {version:1, theme:option(v.theme,Object.keys(THEMES),'obsidian'), language:option(v.language,['zh-Hant','en'],'zh-Hant'),
    mode:option(v.mode,Object.keys(MODES),'command'), font:option(v.font,['small','standard','large'],'standard'),
    density:option(v.density,['compact','comfortable'],'compact'), interval:option(v.interval,[0,30,60,120],60),
    power:v.power === true, motion:v.motion === true, sound:v.sound === true, notifications:v.notifications === true,
    focus:v.focus === true, layouts, sessions, collapsed:ordered(v.collapsed,Object.keys(WIDGETS),[]), columns,
    pinned:ordered(v.pinned,columns,[]).filter(k=>k!=='symbol').slice(0,2), core:symbols(v.core), groups, weights, thresholds,
    retention:option(v.retention,[1,3,7,14],7), search:text(v.search,100),
    quick:option(v.quick,['all','priority','core','gainers','losers','overnight','earnings','dividends','high','low','issues'],'all'),
    group:groupIds.has(v.group)?v.group:'all', events:normalizeEvents(v.events), ranges:normalizeRanges(v.ranges)};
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

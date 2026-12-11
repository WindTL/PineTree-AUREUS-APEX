import {addDays, dateKey} from './market-time.mjs';
import {validDate, watchlistBreadth} from './market-intelligence.mjs';
import {comparisonWindow, EQUITY_SESSIONS} from './terminal-session.mjs';

export const CATALYST_KINDS = {
  earnings:'財報', acquisition:'併購', guidance:'營運展望', product:'產品與發表',
  contract:'合約', regulatory:'監管', filing:'公告與申報', other:'其他', 'price-move':'已觀測異動'
};

const SYMBOL = /^[A-Z0-9^=.-]{1,20}$/;
const STATUSES = new Set(['confirmed','reported','estimated','unverified']);
const MATERIAL_KINDS = new Set(['earnings','acquisition','guidance','regulatory']);
const DIRECTIONAL_FRESHNESS = new Set(['REALTIME','RECENT']);
const HIGHLIGHT_MOVE = 8;
const MOVE_WITH_CATALYST = 3;
const RECENT_DAYS = 14;
const UPCOMING_DAYS = 14;
const UPCOMING_SIGNAL_DAYS = 7;
const RECENT_SIGNAL_DAYS = 3;
const boundedText = (value, max) => typeof value === 'string' ? value.trim().slice(0,max) : '';

function httpsSource(value) {
  if (typeof value !== 'string' || value.length > 400) return null;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    url.search = '';
    url.hash = '';
    return url.href;
  } catch {
    return null;
  }
}

/** An evidence row is a dated assertion with an explicit source and confirmation status. */
export function normalizeCatalyst(value) {
  if (!value || !['recent','upcoming'].includes(value.phase) || !STATUSES.has(value.status)) return null;
  const {symbol, phase, kind, date, status} = value;
  const title = boundedText(value.title,140);
  const sourceName = boundedText(value.sourceName,80);
  const sourceUrl = httpsSource(value.sourceUrl);
  const end = value.end === date ? null : value.end ?? null;
  if (typeof symbol !== 'string' || !SYMBOL.test(symbol) || typeof kind !== 'string' || !Object.hasOwn(CATALYST_KINDS,kind) || kind === 'price-move'
      || !validDate(date) || !title || !sourceName || !sourceUrl) return null;
  if (end !== null && (phase !== 'upcoming' || !validDate(end) || end < date)) return null;
  const condition = boundedText(value.scenarioCondition,220);
  const scenario = ['upside','downside'].includes(value.scenario) && condition ? value.scenario : null;
  const followUp = phase === 'recent' && ['confirmed','reported'].includes(status) ? boundedText(value.followUp,300) : '';
  const followUpUrl = followUp ? httpsSource(value.followUpUrl) : null;
  return {
    symbol, phase, kind, date, end, title, status: end && status === 'confirmed' ? 'estimated' : status, sourceName, sourceUrl,
    summary:boundedText(value.summary,500),
    material:typeof value.material === 'boolean' ? value.material : MATERIAL_KINDS.has(kind),
    ...(scenario ? {scenario,scenarioCondition:condition} : {}),
    ...(followUp ? {followUp,followUpUrl} : {})
  };
}

export function selectCatalystCard(profile) {
  const recent = profile?.recent ?? [];
  const news = recent.filter(row=>row.kind!=='price-move');
  const relevant = row => row.material && ['confirmed','reported'].includes(row.status);
  // Preserve provenance and date order within each category, reserving the first slot for material news.
  news.sort((a,b)=>Number(relevant(b))-Number(relevant(a)) || b.date.localeCompare(a.date));
  const moves = recent.filter(row=>row.kind==='price-move')
    .sort((a,b)=>Date.parse(b.quoteTimestamp)-Date.parse(a.quoteTimestamp));
  return {
    news,
    moves,
    upcoming:profile?.upcoming ?? [],
    followUp:news.find(row=>row.followUp && ['confirmed','reported'].includes(row.status)) ?? null
  };
}

function calendarEntry(event) {
  if (event?.kind !== 'earnings' || !validDate(event.date)) return null;
  const end = validDate(event.end) && event.end > event.date ? event.end : null;
  const status = event.confidence === 'Confirmed' && !end ? 'confirmed'
    : end || event.confidence === 'Estimated' ? 'estimated' : 'unverified';
  const sourceUrl = httpsSource(event.source);
  const sourceName = sourceUrl ? new URL(sourceUrl).hostname : boundedText(event.source,80) || '行情供應商';
  const summary = event.timing === 'BMO' ? '開盤前' : event.timing === 'AMC' ? '收盤後' : '';
  return {symbol:event.symbol, phase:'upcoming', kind:'earnings', date:event.date, end,
    title:'財報公布', status, sourceName, sourceUrl, summary, material:true};
}

function collectEvents(events, localEvents, members, from, today, through) {
  const local = localEvents.map(normalizeCatalyst).filter(Boolean);
  const calendar = events.map(calendarEntry).filter(Boolean);
  const known = new Map();
  for (const row of [...calendar,...local]) {
    if (!members.has(row.symbol)) continue;
    if (row.phase === 'recent' && (row.date < from || row.date > today)) continue;
    if (row.phase === 'upcoming' && (row.date < today || row.date > through)) continue;
    const key = [row.symbol,row.phase,row.kind,row.date,row.kind === 'earnings' ? '' : row.title].join(':');
    // Local evidence takes priority over the provider calendar for the same event.
    if (row.kind === 'earnings' && row.phase === 'upcoming' && row.status === 'confirmed') {
      for (const [existing, existingRow] of known) {
        if (existingRow.symbol === row.symbol && existingRow.phase === 'upcoming' && existingRow.kind === 'earnings'
          && existingRow.status !== 'confirmed' && row.date >= existingRow.date && row.date <= (existingRow.end || existingRow.date)) {
          known.delete(existing);
        }
      }
    }
    if (known.get(key)?.status === 'confirmed' && row.status !== 'confirmed') continue;
    known.set(key,row);
  }
  return [...known.values()];
}

function collectObservations(quotes, symbols, now) {
  const highlights = [];
  const current = new Map();
  for (const session of EQUITY_SESSIONS) {
    const window = comparisonWindow(session,now);
    const {observations} = watchlistBreadth(quotes,symbols,window,now);
    for (const [symbol, observation] of Object.entries(observations)) {
      const {p, change, status} = observation;
      const date = dateKey(p.quoteTimestamp);
      if (!date) continue;
      const freshness = window.historical ? 'HISTORICAL' : status;
      const quote = {symbol,change,session,freshness,quoteTimestamp:p.quoteTimestamp,tradingDate:p.tradingDate,
        timestampMeaning:p.timestampMeaning ?? null,delaySeconds:p.delaySeconds ?? null};
      if (!window.historical && DIRECTIONAL_FRESHNESS.has(freshness) && p.timestampMeaning !== 'BAR_START') current.set(symbol,quote);
      if (Math.abs(change) + 1e-9 < HIGHLIGHT_MOVE) continue;
      highlights.push({
        ...quote, phase:'recent', kind:'price-move', date, end:null, title:'時段價格異動',
        summary:p.timestampMeaning === 'BAR_START' ? '以已完成的價格棒收盤值計算，時間為價格棒起點。' : '依該交易時段基準價計算。', status:'observed',
        sourceName:boundedText(p.source,80) || '行情供應商', sourceUrl:null, material:false
      });
    }
  }
  return {highlights, current};
}

function signalFor(symbol, observed, catalyst) {
  const change = observed?.change;
  const limit = catalyst ? MOVE_WITH_CATALYST : HIGHLIGHT_MOVE;
  const observedDirection = Number.isFinite(change) && Math.abs(change) + 1e-9 >= limit
    ? (change > 0 ? 'upside' : 'downside') : null;
  const scenarioDirection = catalyst?.status === 'confirmed' ? catalyst.scenario ?? null : null;
  const direction = observedDirection ?? scenarioDirection ?? 'two-sided';
  if (direction === 'two-sided' && !catalyst) return null;
  const reasons = [];
  if (observedDirection) reasons.push('當前時段已觀測到 '+(change > 0 ? '+' : '')+change.toFixed(2)+'%');
  if (catalyst) reasons.push((catalyst.phase === 'upcoming' ? '即將發生：' : '近期事件：')+catalyst.title);
  if (scenarioDirection) reasons.push((scenarioDirection==='upside'?'潛在上行條件：':'潛在下行條件：')+catalyst.scenarioCondition);
  if (direction === 'two-sided') reasons.push('目前無達門檻的方向訊號');
  return {
    symbol,direction,reasons,basis:observedDirection?'observed':scenarioDirection?'conditional':'event',
    change:change ?? null,session:observed?.session ?? null,
    freshness:observed?.freshness ?? null,quoteTimestamp:observed?.quoteTimestamp ?? null,catalyst:catalyst ?? null
  };
}

/** Separate dated information from independently validated moves and preserve provenance. */
export function buildCatalystRadar({symbols=[], quotes={}, events=[], localEvents=[], now=Date.now()} = {}) {
  const today = dateKey(now);
  if (!today) return {recent:[],upcoming:[],signals:[],bySymbol:{}};
  const from = addDays(today,1-RECENT_DAYS);
  const through = addDays(today,UPCOMING_DAYS-1);
  const members = new Set(symbols.filter(symbol=>typeof symbol==='string' && SYMBOL.test(symbol)));
  const entries = collectEvents(events,localEvents,members,from,today,through);
  const {highlights,current} = collectObservations(quotes,[...members],now);
  const recent = [...entries.filter(row=>row.phase==='recent'),...highlights.filter(row=>row.date>=from && row.date<=today)]
    .sort((a,b)=>b.date.localeCompare(a.date) || Number(b.material)-Number(a.material)
      || Math.abs(b.change ?? 0)-Math.abs(a.change ?? 0) || a.symbol.localeCompare(b.symbol) || a.title.localeCompare(b.title));
  const upcoming = entries.filter(row=>row.phase==='upcoming')
    .sort((a,b)=>a.date.localeCompare(b.date) || Number(b.material)-Number(a.material) || a.symbol.localeCompare(b.symbol) || a.title.localeCompare(b.title));
  const bySymbol = Object.fromEntries([...members].map(symbol=>[symbol,{recent:[],upcoming:[],signal:null}]));
  for (const row of recent) bySymbol[row.symbol].recent.push(row);
  for (const row of upcoming) bySymbol[row.symbol].upcoming.push(row);
  const recentSignalStart = addDays(today,1-RECENT_SIGNAL_DAYS);
  const recentScenarioStart = addDays(today,-6);
  const upcomingSignalEnd = addDays(today,UPCOMING_SIGNAL_DAYS);
  const signals = [...members].flatMap(symbol=>{
    const card = bySymbol[symbol];
    const eligible = [
      ...card.upcoming.filter(row=>row.material && row.date<=upcomingSignalEnd && (row.status === 'confirmed'
        || row.kind === 'earnings' && row.status === 'estimated')),
      ...card.recent.filter(row=>row.material && ((row.date>=recentSignalStart && ['confirmed','reported'].includes(row.status))
        || (row.date>=recentScenarioStart && row.status==='confirmed' && row.scenario)))
    ];
    const candidate = eligible.find(row=>row.status==='confirmed' && row.scenario) ?? eligible[0];
    card.signal = signalFor(symbol,current.get(symbol),candidate);
    return card.signal ? [card.signal] : [];
  }).sort((a,b)=>Number(a.direction==='two-sided')-Number(b.direction==='two-sided')
    || Math.abs(b.change ?? 0)-Math.abs(a.change ?? 0) || (a.catalyst?.date ?? '').localeCompare(b.catalyst?.date ?? '')
    || a.symbol.localeCompare(b.symbol));
  return {recent,upcoming,signals,bySymbol};
}

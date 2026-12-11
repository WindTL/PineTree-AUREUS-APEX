import {dateKey, expectedReferenceDay, sessionAtNow, tradingDate} from './market-time.mjs';
import {comparisonWindow} from './terminal-session.mjs';

const FRESH = ['REALTIME','DELAYED','RECENT'];
const FIELDS = {REGULAR:'regular', PRE_MARKET:'pre', AFTER_HOURS:'post', OVERNIGHT:'overnight'};
const REFERENCE = {REGULAR:'PREVIOUS_REGULAR_CLOSE_PROVIDER', PRE_MARKET:'MOST_RECENT_REGULAR_CLOSE',
  AFTER_HOURS:'SAME_DAY_REGULAR_CLOSE', OVERNIGHT:'MOST_RECENT_REGULAR_CLOSE'};
const MINUTE = 60000, DAY = 86400000;
export const DEFAULT_THRESHOLDS = {up:5, down:5, extended:3, high:3, low:5, earnings:7,
  dividends:7, index:2, breadth:30, coverage:60, vix:25};
const scale = (value, full) => Math.max(0, Math.min(1, value / full));
export const finite = value => typeof value === 'number' && Number.isFinite(value);
const positive = value => finite(value) && value > 0;
const pointTime = point => typeof point?.quoteTimestamp === 'string' ? Date.parse(point.quoteTimestamp) : NaN;
export const validPoint = (p, now) => positive(p?.price) && pointTime(p) >= 0 && pointTime(p) <= now + MINUTE;
export const quoteChange = p => finite(p?.changePercent) && positive(p.referencePrice) ? p.changePercent : null;

export function freshness(q, p, now) {
  if (!validPoint(p, now)) return 'NO_QUOTE';
  if (now - pointTime(p) > 7 * DAY) return 'STALE';
  if (!q?.profile) return 'UNVERIFIED';
  const session = sessionAtNow(q.profile, now);
  if (session !== p.session || tradingDate(now, q.profile, session) !== p.tradingDate) return 'HISTORICAL';
  if (now - pointTime(p) > (10 + Math.min(30, Math.max(0, (p.delaySeconds || 0) / 60))) * MINUTE) return 'STALE';
  return FRESH.includes(p.freshnessStatus) ? p.freshnessStatus : p.freshnessStatus || 'UNVERIFIED';
}

function comparable(q, window, now, {indexes = false} = {}) {
  if (!['US_EQUITY','CA_EQUITY', ...(indexes ? ['INDEX'] : [])].includes(q?.profile?.kind)) return null;
  const p = q[FIELDS[window.session]];
  if (!validPoint(p, now) || p.session !== window.session || p.tradingDate !== window.date) return null;
  if (p.validationStatus !== 'VALID' || p.referenceType !== REFERENCE[p.session] || quoteChange(p) === null) return null;
  const referenceDay = dateKey(p.referenceTimestamp, q.profile.zone);
  if (!referenceDay || referenceDay !== expectedReferenceDay(pointTime(p), q.profile, p.session)) return null;
  const status = freshness(q, p, now);
  if (window.historical) {
    if (status === 'STALE' || status === 'UNVERIFIED' || !window.endTime ||
      Math.abs(Date.parse(window.endTime)-pointTime(p)) > 30*MINUTE) return null;
  } else if (!FRESH.includes(status)) return null;
  return {p, referenceDay, status, change:p.changePercent};
}

function coherentRows(quotes, symbols, window, now) {
  const valid = symbols.flatMap(symbol => {
    const entry = comparable(quotes[symbol], window, now);
    return entry ? [{...entry, symbol}] : [];
  });
  const counts = new Map();
  for (const entry of valid) counts.set(entry.referenceDay, (counts.get(entry.referenceDay) || 0) + 1);
  const referenceDay = [...counts].sort((a,b) => b[1] - a[1] || b[0].localeCompare(a[0]))[0]?.[0] ?? null;
  return {referenceDay, valid:valid.filter(entry => entry.referenceDay === referenceDay)};
}

export function watchlistBreadth(quotes, symbols, window, now) {
  const candidates = symbols.filter(symbol => {
    const q = quotes[symbol];
    if (!q?.quoteType) return !symbol.startsWith('^') && !symbol.endsWith('=X') && !symbol.endsWith('-USD')
      && (window.session === 'REGULAR' || !symbol.endsWith('.TO'));
    return ['US_EQUITY','CA_EQUITY'].includes(q.profile?.kind)
      && (window.session === 'REGULAR' || q.profile.supportsExtended);
  });
  const {referenceDay, valid} = coherentRows(quotes, candidates, window, now);
  const advancing = valid.filter(x => x.change > 0).sort((a,b) => b.change - a.change);
  const declining = valid.filter(x => x.change < 0).sort((a,b) => a.change - b.change);
  const unchanged = valid.length - advancing.length - declining.length;
  const changes = valid.map(x => x.change).sort((a,b) => a-b);
  const middle = Math.floor(changes.length / 2);
  const unavailable = candidates.filter(symbol => !valid.some(x => x.symbol === symbol));
  const stale = unavailable.filter(symbol => freshness(quotes[symbol], quotes[symbol]?.[FIELDS[window.session]], now) === 'STALE').length;
  return {window, referenceDay, requested:candidates.length, valid:valid.length, advancing:advancing.length,
    declining:declining.length, unchanged, stale, missing:unavailable.length - stale,
    coverage:candidates.length ? valid.length / candidates.length : null,
    average:changes.length ? changes.reduce((sum,x) => sum + x, 0) / changes.length : null,
    median:changes.length ? (changes[middle] + changes[Math.floor((changes.length - 1) / 2)]) / 2 : null,
    ratio:declining.length ? advancing.length / declining.length : null,
    gainers:advancing, losers:declining, observations:Object.fromEntries(valid.map(x => [x.symbol,x]))};
}

export function relativePerformance(q, benchmark, window, now) {
  const a = comparable(q,window,now), b = comparable(benchmark,window,now);
  if (!a || !b || !a.p.currency || !b.p.currency || a.referenceDay !== b.referenceDay
    || a.p.timestampMeaning !== b.p.timestampMeaning || Math.abs(pointTime(a.p) - pointTime(b.p)) > 15 * MINUTE) return null;
  return {value:a.change - b.change, basis:a.p.currency === b.p.currency ? a.p.currency : 'LOCAL_CURRENCY_RETURNS'};
}

export function vixRisk(q, now, threshold = 25) {
  const p = q?.latest;
  if (!validPoint(p,now)) return {label:'Risk Unknown', value:null, alert:false, threshold};
  const value = p.price;
  if (!FRESH.includes(freshness(q,p,now))) return {label:'Historical Risk Reference', value, alert:false, threshold};
  const label = value >= 40 ? 'Extreme Stress' : value >= 30 ? 'High Stress' : value > threshold ? 'Alert'
    : value >= 20 ? 'Elevated Watch' : value >= 15 ? 'Normal' : 'Low Volatility';
  return {label, value, alert:value > threshold, threshold};
}

function calendarDate(timestamp) {
  if (typeof timestamp !== 'string') return null;
  // Midnight UTC date-only provider fields represent a calendar day.
  if (/^\d{4}-\d{2}-\d{2}(?:T00:00:00(?:\.000)?Z)?$/.test(timestamp)) return timestamp.slice(0,10);
  return dateKey(timestamp);
}
export const EVENT_KINDS = {'earnings':'Earnings','ex-dividend':'Ex-dividend','record':'Record date','payment':'Dividend payment'};
export const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10) === value;

export function upcomingEvents(quotes, symbols, localEvents, now, horizon = 30) {
  const today = dateKey(now), events = new Map(), members = new Set(symbols);
  function add(event) {
    if (!members.has(event.symbol) || !Object.hasOwn(EVENT_KINDS,event.kind) || !validDate(event.date)) return;
    const end = validDate(event.end) && event.end > event.date ? event.end : null;
    if (end && event.date < today) return;
    const days = (Date.parse(event.date) - Date.parse(today)) / DAY;
    if (days < 0 || days > horizon) return;
    const key = [event.symbol,event.kind,event.date].join(':');
    const previous = events.get(key);
    if (!previous || event.confidence === 'Confirmed' || previous.confidence === 'Unverified') {
      events.set(key,{...event,end,days,confidence:end && event.confidence === 'Confirmed' ? 'Estimated' : event.confidence});
    }
  }
  for (const symbol of symbols) {
    const q = quotes[symbol];
    const start = calendarDate(q?.diagnostics?.rawFields?.earningsTimestampStart) || calendarDate(q?.earnings);
    const end = calendarDate(q?.earningsEnd);
    add({symbol, kind:'earnings', date:start, end, confidence:q?.earningsEstimated || end > start ? 'Estimated' : 'Unverified', source:'Yahoo Finance quote calendar'});
    add({symbol, kind:'payment', date:calendarDate(q?.divPayment), confidence:'Unverified', source:'Yahoo Finance dividendDate field'});
  }
  // A sourced local event replaces overlapping provider estimates for the same event type.
  for (const event of localEvents) {
    if (event.confidence === 'Confirmed' && !event.end && validDate(event.date) && event.date >= today) {
      for (const [key, previous] of events) {
        if (previous.confidence !== 'Confirmed' && previous.symbol === event.symbol && previous.kind === event.kind
          && event.date >= previous.date && event.date <= (previous.end || previous.date)) events.delete(key);
      }
    }
    add(event);
  }
  return [...events.values()].sort((a,b) => a.date.localeCompare(b.date) ||
    Number(b.confidence === 'Confirmed') - Number(a.confidence === 'Confirmed') || a.symbol.localeCompare(b.symbol));
}

export function rangeDistance(p, range, now) {
  if (!range || !validPoint(p,now) || !p.currency || range.currency !== p.currency || range.basis !== 'split-adjusted'
    || !validDate(range.asOf) || range.asOf !== p.tradingDate
    || !positive(range.low) || !positive(range.high) || range.low > range.high || !FRESH.includes(p.freshnessStatus)) return null;
  return {high:Math.abs(p.price / range.high - 1) * 100, low:Math.abs(p.price / range.low - 1) * 100};
}

export function momentum(samples, p, now) {
  const time = pointTime(p), result = {};
  for (const minutes of [5,15,60]) {
    const target = time - minutes * MINUTE;
    const allowance = Math.min(5, minutes * .25) * MINUTE;
    const compatible = samples.filter(x => x.time < time && x.time >= target - allowance && positive(x.price)
      && x.session === p?.session && x.date === p?.tradingDate && x.currency === p?.currency
      && x.source === p?.source && x.meaning === p?.timestampMeaning && x.reference === p?.referencePrice);
    const sample = compatible.filter(x => Math.abs(x.time - target) <= allowance)
      .sort((a,b) => Math.abs(a.time-target)-Math.abs(b.time-target))[0];
    const intermediate = sample && compatible.some(x => x.time >= sample.time + minutes * MINUTE * .2 && x.time <= time - minutes * MINUTE * .2);
    result[minutes] = validPoint(p,now) && p.timestampMeaning !== 'BAR_START' && intermediate ? (p.price / sample.price - 1) * 100 : null;
  }
  return result;
}

export function dataReasons(q, now) {
  const p = q?.latest, reasons = [];
  if (!validPoint(p,now)) reasons.push(['Missing latest price',40]);
  if (['US_EQUITY','CA_EQUITY','INDEX'].includes(q?.profile?.kind) && !validPoint(q.regular,now)) reasons.push(['Missing regular price',20]);
  if (validPoint(p,now) && !positive(p.referencePrice)) reasons.push(['Missing reference price',15]);
  if (freshness(q,p,now) === 'STALE') reasons.push(['Stale quote',25]);
  if (q?.currentSessionStatus === 'PROVIDER_UNAVAILABLE') reasons.push(['Provider unavailable',20]);
  if (p?.validationStatus === 'CHANGE_MISMATCH' || q?.diagnostics?.anomalies?.some(x => x.includes('MISMATCH'))) reasons.push(['Change mismatch',20]);
  if ((p && !validPoint(p,now)) || q?.diagnostics?.rejectedCandidates?.some(x => /QUOTE_TIMESTAMP|FUTURE_TIMESTAMP/.test(x.rejectionReason))) reasons.push(['Invalid or missing timestamp',15]);
  return reasons;
}

export function qualitySummary(quotes,symbols,now) {
  const total = {requested:symbols.length, returned:0, latest:0, regular:0, current:0, referenceIssues:0,
    REALTIME:0, DELAYED:0, RECENT:0, HISTORICAL:0, STALE:0, NO_QUOTE:0, UNVERIFIED:0,
    SESSION_NOT_SUPPORTED:0, PROVIDER_UNAVAILABLE:0};
  for (const symbol of symbols) {
    const q = quotes[symbol], p = q?.latest;
    if (q) total.returned++;
    if (validPoint(p,now)) total.latest++;
    if (validPoint(q?.regular,now)) total.regular++;
    const state = freshness(q,p,now);
    total[Object.hasOwn(total,state) ? state : 'UNVERIFIED']++;
    if (FRESH.includes(state)) total.current++;
    if (validPoint(p,now) && (!positive(p.referencePrice) || p.validationStatus === 'CHANGE_MISMATCH')) total.referenceIssues++;
    for (const status of ['SESSION_NOT_SUPPORTED','PROVIDER_UNAVAILABLE']) if (q?.currentSessionStatus === status) total[status]++;
  }
  return total;
}

export const COMPONENTS = [
  ['move','Session move',25,'Absolute validated regular move reaches full points at 8%.'],
  ['extended','Extended-hours move',15,'Absolute validated extended move reaches full points at 5%. Mutually exclusive with regular move.'],
  ['relative','Benchmark residual',15,'Absolute excess move reaches full points at 5 pp. Price and residual contributions share one budget equal to the larger of their weighted scores.'],
  ['earnings','Upcoming earnings',15,'Sourced earnings within seven days; estimated dates and ranges receive half weight.'],
  ['range','52-week range',10,'Validated same-currency level proximity. Full weight at the level, tapering to zero at the configured distance.'],
  ['core','Core Watch',10,'Full weight for an explicitly starred symbol.'],
  ['dividend','Announced distribution',5,'Full weight for a confirmed future distribution milestone within seven days.'],
  ['momentum','Short-term acceleration',5,'Incremental 5-minute move versus preceding 10-minute pace; full points at 2 pp.']
];

export function attentionScore(values, weights = {}) {
  const parts = COMPONENTS.map(([key,label,weight,rule]) => {
    const limit = weights[key] ?? weight;
    const value = finite(values[key]) ? Math.round(scale(values[key],1) * limit) : null;
    return {key,label,limit,rule,value};
  });
  const price = parts.slice(0,2).reduce((sum,x) => sum + (x.value ?? 0),0);
  const relative = parts[2];
  if (relative.value !== null) relative.value = Math.max(0,relative.value - price);
  return {score:Math.min(100,parts.reduce((sum,x) => sum + (x.value ?? 0),0)),
    completeness:parts.filter(x => x.value !== null).length, parts};
}

function benchmarkFor(symbol, groups) {
  if (['TEC.TO','VFV.TO'].includes(symbol)) return symbol === 'TEC.TO' ? 'QQQ' : 'VOO';
  if (groups.includes('semiconductors') && symbol !== 'SMH') return 'SMH';
  if (groups.includes('technology') && symbol !== 'QQQ') return 'QQQ';
  return symbol === 'VOO' ? null : 'VOO';
}

const GROUP_BENCHMARKS = {funds:'VOO',semiconductors:'SMH',infrastructure:'SPY',quantum:'QQQ',technology:'QQQ',
  'ai-platforms':'QQQ',health:'SPY',space:'SPY',consumer:'SPY',industrials:'SPY',autonomy:'QQQ',materials:'SPY',
  financials:'SPY',income:'SGOV',macro:null};

function groupBenchmark(id) {
  return Object.hasOwn(GROUP_BENCHMARKS,id) ? GROUP_BENCHMARKS[id] : 'SPY';
}

export function buildIntelligence({quotes, symbols, settings, session = 'LATEST', samples = {}, now = Date.now()}) {
  const thresholds = {...DEFAULT_THRESHOLDS,...settings.thresholds};
  const core = new Set(settings.core);
  const window = comparisonWindow(session,now);
  const currentWindow = comparisonWindow('LATEST',now);
  const overnightWindow = comparisonWindow('OVERNIGHT',now);
  const breadth = watchlistBreadth(quotes,symbols,window,now);
  const overnight = session === 'OVERNIGHT' ? breadth : watchlistBreadth(quotes,symbols,overnightWindow,now);
  const live = session === 'LATEST' ? breadth : watchlistBreadth(quotes,symbols,currentWindow,now);
  const risk = vixRisk(quotes['^VIX'],now,thresholds.vix);
  const events = upcomingEvents(quotes,symbols,settings.events,now);
  const groups = settings.groups.map(group => {
    const members=group.symbols.filter(symbol=>symbols.includes(symbol));
    const values = members.map(s => breadth.observations[s]?.change).filter(finite);
    const advancing=values.filter(value=>value>0).length,declining=values.filter(value=>value<0).length;
    const orderedValues=[...values].sort((a,b)=>a-b),middle=Math.floor(orderedValues.length/2);
    const statuses=members.map(symbol=>freshness(quotes[symbol],quotes[symbol]?.latest,now));
    const statusCounts=Object.fromEntries([...new Set(statuses)].map(status=>[status,statuses.filter(value=>value===status).length]));
    const latest=members.filter(symbol=>validPoint(quotes[symbol]?.latest,now)).length;
    const issues=members.filter(symbol=>dataReasons(quotes[symbol],now).length).length;
    const benchmark=groupBenchmark(group.id),benchmarkChange=benchmark?breadth.observations[benchmark]?.change ?? null:null;
    const average=values.length ? values.reduce((sum,x) => sum+x,0) / values.length : null;
    const availability=members.length?latest/members.length:null;
    return {...group,members:members.length,count:values.length,advancing,declining,missing:members.length-values.length,
      coverage:members.length?values.length/members.length:null,
      average,median:orderedValues.length?(orderedValues[middle]+orderedValues[Math.floor((orderedValues.length-1)/2)])/2:null,
      benchmark,benchmarkChange,relative:finite(average)&&finite(benchmarkChange)?average-benchmarkChange:null,
      latest,availability,issues,statusCounts,health:!members.length?'NO_MEMBERS':latest===members.length&&!issues?'HEALTHY':availability>=.8?'WATCH':'DEGRADED'};
  });
  const items = symbols.map(symbol => {
    const q = quotes[symbol], p = q?.latest, observation = live.observations[symbol];
    const move = currentWindow.historical ? null : observation?.change ?? null;
    const tags = groups.filter(g => g.symbols.includes(symbol));
    const benchmark = benchmarkFor(symbol,tags.map(g => g.id));
    const relative = currentWindow.historical || !benchmark ? null : relativePerformance(q,quotes[benchmark],currentWindow,now);
    const upcoming = events.filter(event => event.symbol === symbol);
    const earnings = upcoming.find(event => event.kind === 'earnings' && event.days <= 7);
    const dividend = upcoming.find(event => event.kind !== 'earnings' && event.days <= 7 && event.confidence === 'Confirmed');
    const distance = FRESH.includes(freshness(q,p,now)) ? rangeDistance(p,settings.ranges[symbol],now) : null;
    const moves = momentum(samples[symbol] || [],p,now);
    const reasons = dataReasons(q,now);
    const extended = currentWindow.session !== 'REGULAR';
    const score = attentionScore({move:move === null || extended ? null : scale(Math.abs(move),8),
      extended:move === null || !extended ? null : scale(Math.abs(move),5), relative:relative && scale(Math.abs(relative.value),5),
      earnings:earnings ? earnings.confidence === 'Confirmed' ? 1 : .5 : null,
      dividend:dividend ? 1 : null, range:distance && 1 - Math.min(1,distance.high/thresholds.high,distance.low/thresholds.low),
      core:core.has(symbol) ? 1 : 0, momentum:!observation || currentWindow.historical || moves[5] === null || moves[15] === null
        ? null : scale(Math.abs(moves[5]-(moves[15]-moves[5])/2),2)},settings.weights);
    return {symbol,q,p,score,move,tags,relative,benchmark,events:upcoming,distance,moves,reasons,regularStatus:freshness(q,q?.regular,now),
      status:freshness(q,p,now),core:core.has(symbol),dataScore:Math.min(100,reasons.reduce((n,[,points]) => n+points,0)+(reasons.length && core.has(symbol) ? 10 : 0))};
  });
  const indices = ['^GSPC','^IXIC','VOO'].map(symbol => comparable(quotes[symbol],currentWindow,now,{indexes:true})?.change ?? null);
  const vote = live.valid ? (live.advancing-live.declining)/live.valid : null;
  const tone = risk.alert ? 'Elevated Risk' : currentWindow.historical || (live.coverage ?? 0) < thresholds.coverage / 100
    || live.valid < 3 || indices.filter(finite).length < 2 ? 'Insufficient Data'
    : vote > .15 && indices.filter(x => x > 0).length >= 2 ? 'Positive'
    : vote < -.15 && indices.filter(x => x < 0).length >= 2 ? 'Negative' : 'Mixed';
  const quality = qualitySummary(quotes,symbols,now);
  const result = {breadth,live,overnight,risk,events,groups,items,tone,quality,indices,currentWindow,thresholds};
  return {...result, summary:smartSummary(result,settings.language)};
}

export function smartSummary({tone,breadth,groups,risk,items}, language) {
  const {window,valid,requested} = breadth;
  const up = [...groups].filter(g => g.count >= 2).sort((a,b) => b.average-a.average);
  const movers = [...breadth.gainers,...breadth.losers].sort((a,b) => Math.abs(b.change)-Math.abs(a.change)).slice(0,2)
    .map(x => x.symbol+' '+(x.change>0?'+':'')+x.change.toFixed(2)+'%');
  const issues = items.filter(x => x.dataScore > 0).length;
  const riskText = risk.alert ? 'VIX > '+risk.threshold : risk.label;
  const coverage = window.session.replaceAll('_',' ')+' · '+(window.date || '—')+' · '+valid+'/'+requested;
  if (language === 'en') return [
    tone+'. '+coverage+(window.historical ? ' (historical).' : '.'),
    up.length > 1 ? 'Leading group: '+up[0].name+' · trailing: '+up.at(-1).name+'.' : 'Comparable group coverage is limited.',
    movers.length ? 'Largest watchlist moves: '+movers.join(', ')+'.' : '',
    riskText+'. '+issues+' watchlist symbols with data issues.'
  ].filter(Boolean).join(' ');
  const translated = {'Positive':'偏強','Mixed':'走勢分化','Negative':'偏弱','Elevated Risk':'風險升高','Insufficient Data':'資料不足'};
  return [
    '市場方向'+translated[tone]+'。'+coverage+(window.historical?'（歷史）':'')+'。',
    up.length > 1 ? '相對最強組別為 '+up[0].name+'，最弱為 '+up.at(-1).name+'。' : '可比較的組別數據有限。',
    movers.length ? '自選股主要異動為 '+movers.join('、')+'。' : '',
    riskText+'。'+issues+' 個自選代號有數據問題。'
  ].filter(Boolean).join('');
}

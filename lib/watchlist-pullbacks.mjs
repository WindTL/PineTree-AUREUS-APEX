import {addDays, closeTimestamp, dateKey, isTradingDay, previousTradingDay, sessionAtNow, zonedDateTimeToUtc} from './market-time.mjs';
import {finite, freshness, validPoint} from './market-intelligence.mjs';

export const PULLBACK_DROP = 10;
export const NEAR_PERIOD_LOW = 5;
export const PULLBACK_SESSIONS = 5;
const WEEK_52_DAYS = 52 * 7;
const positive = value => finite(value) && value > 0;
const change = (price, base) => (price / base - 1) * 100;
const calendars = new Map();

export function supportsPullbacks(quote) {
  return ['US_EQUITY','CA_EQUITY'].includes(quote?.profile?.kind);
}

export function closedDailyHistory(rows, splitTimes, zone, now) {
  const today = dateKey(now,zone), daily = new Map();
  for (const row of rows) {
    const date = dateKey(row.time,zone);
    // A daily bar fetched intraday must never be reused as a completed bar the next morning.
    if (date && date<today) daily.set(date,{date,close:row.price,low:row.low,high:row.high,
      volume:Number.isSafeInteger(row.volume) && row.volume>=0?row.volume:null});
  }
  const splits = splitTimes.map(time=>dateKey(time,zone)).filter(Boolean);
  return {daily:[...daily.values()],splits};
}

// End at the session before the regular quote being compared.
function tradingWindow(date, profile) {
  const key = profile.calendar + ':' + date;
  if (!calendars.has(key)) {
    const dates = [];
    for (let day = addDays(date,-WEEK_52_DAYS); day < date; day = addDays(day,1)) {
      if (isTradingDay(day,profile)) dates.push(day);
    }
    calendars.set(key,dates);
    if (calendars.size > 12) calendars.delete(calendars.keys().next().value);
  }
  return calendars.get(key);
}

function regularPrices(quote, now) {
  if (!supportsPullbacks(quote)) return null;
  const p = quote.regular, profile = quote.profile, today = dateKey(now,profile.zone);
  const opened = isTradingDay(today,profile) && now >= Date.parse(zonedDateTimeToUtc(today,9,30,0,profile.zone));
  const date = opened ? today : previousTradingDay(today,profile);
  if (!validPoint(p,now) || p.session !== 'REGULAR' || p.tradingDate !== date ||
      p.validationStatus !== 'VALID' || !p.currency || dateKey(p.quoteTimestamp,profile.zone) !== date) return null;
  const status = freshness(quote,p,now);
  if (sessionAtNow(profile,now) === 'REGULAR') {
    if (!['REALTIME','RECENT','DELAYED'].includes(status)) return null;
  } else if (status !== 'HISTORICAL' || Math.abs(Date.parse(closeTimestamp(date,profile))-Date.parse(p.quoteTimestamp)) > 30*60_000) {
    return null;
  }
  const previousDate = previousTradingDay(date,profile);
  const previous = p.referenceType === 'PREVIOUS_REGULAR_CLOSE_PROVIDER' && positive(p.referencePrice) &&
    p.referenceTimestamp && dateKey(p.referenceTimestamp,profile.zone) === previousDate ? p.referencePrice : null;
  const dayRange = quote.regularRange;
  const rangeTime = Date.parse(dayRange?.quoteTimestamp);
  const range = dayRange?.tradingDate===date && dayRange.currency===p.currency &&
    positive(dayRange.low) && positive(dayRange.high) && dayRange.high>=dayRange.low &&
    Number.isFinite(rangeTime) && rangeTime<=now && dateKey(rangeTime,profile.zone)===date ? dayRange : null;
  return {price:p.price,currency:p.currency,date,year:today.slice(0,4),previousDate,previous,timestamp:p.quoteTimestamp,status,range};
}

function findPullback(recent, splits) {
  let strongest = null;
  // Up to two adjacent sessions per drop, with the endpoint in the five-session window.
  for (let i=recent.length-1; i>=Math.max(1,recent.length-PULLBACK_SESSIONS); i--) {
    for (const anchor of recent.slice(Math.max(0,i-2),i)) {
      const end = recent[i];
      const loss = change(end.close,anchor.close);
      if (loss > -PULLBACK_DROP + 1e-8 || (strongest && loss >= strongest.loss) ||
          splits.some(date=>date>anchor.date && date<=recent.at(-1).date)) continue;
      strongest = {anchor,loss,start:recent.indexOf(anchor)};
    }
  }
  if (!strongest) return null;
  const latest = recent.at(-1);
  const trough = recent.slice(strongest.start+1).reduce((low,day)=>day.close<low.close?day:low);
  return {date:strongest.anchor.date, price:strongest.anchor.close, troughDate:trough.date, trough:trough.close,
    drop:change(trough.close,strongest.anchor.close), gap:change(latest.close,strongest.anchor.close),
    recovered:(latest.close-trough.close)/(strongest.anchor.close-trough.close)*100};
}

function historicalExtreme(side, start, date, previousDates, rows, splits) {
  const required = previousDates.filter(date=>date>=start);
  if (splits.some(split=>split>=start && split<=date)) return {price:null,reason:'區間內有拆股，須核對價格基準'};
  if (!required.length) return {price:null,reason:'區間內尚無較早的交易日'};
  const values = required.map(day=>rows.get(day)?.[side]);
  if (values.some(value=>!positive(value))) return {price:null,reason:'日線'+(side==='low'?'低價':'高價')+'覆蓋不足'};
  return {price:side==='low'?Math.min(...values):Math.max(...values),reason:null};
}

function compareToExtreme(value, extreme) {
  return {...extreme,value:extreme.price===null?null:change(value,extreme.price)};
}

function yearRecord(side, regular, dates, rows, splits) {
  const start = regular.year+'-01-01';
  if (regular.date<start) return {value:null,hit:null,reason:'今年尚無正常盤行情'};
  const extreme = historicalExtreme(side,start,regular.date,dates,rows,splits);
  const observed = side==='low'?Math.min(regular.price,regular.range?.low ?? regular.price):
    Math.max(regular.price,regular.range?.high ?? regular.price);
  const hit = extreme.price===null?null:side==='low'?observed<extreme.price:observed>extreme.price;
  return {...compareToExtreme(observed,extreme),observed,hit,date:regular.date,basis:regular.range?.[side]===observed?'日內'+(side==='low'?'低':'高')+'價':'正常盤已觀察價'};
}

function pullbackLow(anchor,regular,profile,rows,splits) {
  if (!anchor) return {value:null,reason:'近期未有可比的急跌'};
  const date = anchor.troughDate;
  const low = date===regular.date?regular.range?.low:rows.get(date)?.low;
  const observed = positive(low)?Math.min(low,anchor.trough):anchor.trough;
  const extreme = historicalExtreme('low',addDays(date,-WEEK_52_DAYS),date,tradingWindow(date,profile),rows,splits);
  return {...compareToExtreme(observed,extreme),observed,date};
}

export function analyzePullback(quote, chart, now = Date.now()) {
  const regular = regularPrices(quote,now);
  const today = regular?.previous ? change(regular.price,regular.previous) : null;
  const base = {regular,today,anchor:null,rebounds:false,comparable:false};
  const unavailable = reason => ({...base,reason,high52:{value:null,reason},low180:{value:null,reason},low52:{value:null,reason},
    pullback52:{value:null,reason},yearLow:{hit:null,value:null,reason},yearHigh:{hit:null,value:null,reason}});
  if (!regular) return unavailable('正常盤報價缺失或已過期');
  if (!regular.previous) return unavailable('前一交易日收盤基準待核對');
  if (!Array.isArray(chart?.daily) || !Array.isArray(chart.splits)) return unavailable('等待日線歷史');
  if (chart.currency !== regular.currency) return unavailable('日線幣別與正常盤報價不一致');
  const dates = tradingWindow(regular.date,quote.profile);
  const rows = new Map(chart.daily.map(row=>[row.date,row]));
  const previous = rows.get(regular.previousDate)?.close;
  if (!positive(previous) || Math.abs(change(previous,regular.previous)) > .10) {
    return unavailable('日線與前一交易日收盤基準不一致');
  }
  const recent = dates.slice(-(PULLBACK_SESSIONS+1)).map(date=>({date,close:rows.get(date)?.close}));
  recent[recent.length-1].close = regular.previous;
  recent.push({date:regular.date,close:regular.price});
  // A gap in history must not connect two nonconsecutive sessions.
  const contiguous = recent.slice(recent.findLastIndex(day=>!positive(day.close))+1);
  const anchor = findPullback(contiguous,chart.splits);
  return {...base,anchor,comparable:true,rebounds:Boolean(anchor && today>0 && regular.price>anchor.trough),
    low180:compareToExtreme(regular.price,historicalExtreme('low',addDays(regular.date,-180),regular.date,dates,rows,chart.splits)),
    high52:compareToExtreme(regular.price,historicalExtreme('high',addDays(regular.date,-WEEK_52_DAYS),regular.date,dates,rows,chart.splits)),
    low52:compareToExtreme(regular.price,historicalExtreme('low',addDays(regular.date,-WEEK_52_DAYS),regular.date,dates,rows,chart.splits)),
    pullback52:pullbackLow(anchor,regular,quote.profile,rows,chart.splits),
    yearLow:yearRecord('low',regular,dates,rows,chart.splits),yearHigh:yearRecord('high',regular,dates,rows,chart.splits),
    reason:chart.splits.some(date=>date>=recent[0].date && date<=regular.date)
      ? '近期有拆股，跨拆股的跌幅已排除'
      : contiguous.length<recent.length?'近期日線覆蓋不足':null};
}

// Five completed sessions, each with its own trailing 20-session baseline.
// Exclude the regular quote day even after hours so partial bars cannot enter.
export function dailyActivity(quote,chart,now) {
  const missing=reason=>({rows:null,reason});
  const regular=regularPrices(quote,now);
  if (!regular?.previous || quote.regular.symbol!==quote.symbol ||
      Date.parse(regular.timestamp)>now) return missing('正常盤或前收基準待核對');
  if (!chart?.volumeHistoryVerified || !quote.symbol || chart.symbol!==quote.symbol ||
      chart.currency!==regular.currency || !Array.isArray(chart.daily) || !Array.isArray(chart.splits))
    return missing('日線量價、代號或幣別尚未核實');
  const dates=tradingWindow(regular.date,quote.profile).slice(-25);
  if (chart.splits.some(date=>date>=dates[0] && date<=regular.date)) return missing('比較期間有拆股');
  const byDate=new Map(chart.daily.map(row=>[row.date,row]));
  const bars=dates.map(d=>byDate.get(d));
  if (byDate.size!==chart.daily.length || bars.length!==25 ||
      bars.some(b=>!positive(b?.close) || !Number.isSafeInteger(b.volume) || b.volume<=0))
    return missing('需有連續 25 個交易日的收盤價與有效成交量');
  if (Math.abs(change(bars.at(-1).close,regular.previous))>.1) return missing('日線與前收基準不一致');
  const rows=bars.slice(20).map((bar,i)=>{
    const mean=bars.slice(i,i+20).reduce((sum,b)=>sum+b.volume,0)/20;
    const move=change(bar.close,bars[i+19].close), ratio=bar.volume/mean;
    return {date:bar.date,move,ratio,spike:ratio>=2,direction:ratio>=1.5?Math.sign(move):0};
  });
  const direction=rows.at(-1).direction;
  let streak=0;
  for (let i=rows.length-1;direction && i>=0 && rows[i].direction===direction;i--) streak++;
  return {rows,streak,direction,reason:null};
}

export function isNearPeriodLow(low) {
  return finite(low.value) && low.value <= NEAR_PERIOD_LOW + 1e-8;
}

import {addDays, dateKey, isTradingDay} from './market-time.mjs';
import {validDate} from './market-intelligence.mjs';

export const PERIODS = ['1M','3M','YTD','1Y','3Y','5Y'];
export const BENCHMARK = '^GSPC';
const positive = n => Number.isFinite(n) && n>0;
const pct = (price,base) => (price/base-1)*100;

export function comparisonSeries(symbol, result, now) {
  const meta=result?.meta, benchmark=symbol===BENCHMARK;
  if (meta?.symbol!==symbol || !['USD','CAD'].includes(meta.currency) ||
      (benchmark ? meta.currency!=='USD' || meta.instrumentType!=='INDEX' :
        !['EQUITY','ETF'].includes(meta.instrumentType))) throw Error('Unsupported comparison security');
  const today=dateKey(now), closes=new Map();
  for (const bar of result.quotes || []) {
    if (!bar?.date) continue;
    const day=dateKey(bar.date);
    // Use only the provider's adjusted observations, never splice in raw stock closes.
    const value=benchmark?bar.close:bar.adjclose;
    if (!day || day>=today || !positive(value)) continue;
    if (closes.has(day) && closes.get(day)!==value) throw Error('Conflicting daily observations');
    closes.set(day,value);
  }
  const canadian=/\.(TO|V|NE|CN)$/.test(symbol) || meta.exchangeTimezoneName==='America/Toronto';
  return {symbol,currency:meta.currency,calendar:canadian?'CA':'US',
    basis:benchmark?'PRICE_INDEX':'ADJUSTED', fetchedAt:new Date(now).toISOString(),
    daily:[...closes].sort(([a],[b])=>a.localeCompare(b))};
}

function targetDate(end, period, today) {
  if (period==='YTD') return (Number(today.slice(0,4))-1)+'-12-31';
  const [year,month,day]=end.split('-').map(Number);
  const months=parseInt(period,10)*(period.endsWith('Y')?12:1);
  const first=new Date(Date.UTC(year,month-1-months,1));
  const last=new Date(Date.UTC(first.getUTCFullYear(),first.getUTCMonth()+1,0));
  first.setUTCDate(Math.min(day,last.getUTCDate()));
  return first.toISOString().slice(0,10);
}

export function riskMetrics(values) {
  if (values.length<2 || !values.every(positive)) return {drawdown:null,volatility:null};
  let peak=values[0], drawdown=0, mean=0, sum=0;
  for(let i=1;i<values.length;i++){
    peak=Math.max(peak,values[i]);
    drawdown=Math.min(drawdown,pct(values[i],peak));
    const r=values[i]/values[i-1]-1, delta=r-mean;
    mean+=delta/i;
    sum+=delta*(r-mean);
  }
  return {drawdown,volatility:values.length>=21?100*Math.sqrt(252*sum/(values.length-2)):null};
}

// Exact common endpoints prevent comparing a short IPO history to a full benchmark year.
export function compareStocks(symbols, histories, period, now) {
  const today=dateKey(now);
  const list=[...new Set([...symbols,BENCHMARK])];
  const assets=list.map(symbol=>{
    const h=histories.get(symbol);
    const ok=h?.symbol===symbol && Array.isArray(h.daily) && ['USD','CAD'].includes(h.currency) &&
      h.basis===(symbol===BENCHMARK?'PRICE_INDEX':'ADJUSTED');
    const closes=new Map(ok?h.daily.filter(([day,x])=>validDate(day) && day<today && positive(x)):[]);
    return {symbol,closes,calendar:h?.calendar==='CA'?'CA':'US',currency:ok?h.currency:null,
      drawdown:null,volatility:null,fundamentals:ok?h.fundamentals:null,
      reason:closes.size?null:h?.reason || (symbol===BENCHMARK?'缺少指數收盤資料':'缺少調整收盤資料')};
  });
  const calendars=[...new Set(['US',...assets.filter(a=>!a.reason).map(a=>a.calendar)])];
  const commonDay=day=>calendars.every(calendar=>isTradingDay(day,{calendar}));
  function onOrBefore(day) {
    for(let i=0;i<10;i++,day=addDays(day,-1)) if(commonDay(day))return day;
    return null;
  }
  const end=onOrBefore(addDays(today,-1));
  const starts=Object.fromEntries(PERIODS.map(key=>[key,onOrBefore(targetDate(end,key,today))]));
  const start=starts[period];
  const dates=new Set();
  for(const a of assets){
    const last=a.closes.get(end);
    a.returns={};
    for(const [key,day] of Object.entries(starts)){
      const first=a.closes.get(day);
      a.returns[key]=last && first && day<end?pct(last,first):null;
    }
    a.reason ||= !last?'缺少 '+end+' 收盤':a.returns[period]===null?'期間起點不足':null;
    a.points=[];
    if(!a.reason){
      const entries=[...a.closes].filter(([d])=>d>=start && d<=end).sort(([x],[y])=>x.localeCompare(y));
      const values=entries.map(([,v])=>v);
      // Do not compute daily risk statistics over a sparse or interrupted history.
      const days=(Date.parse(end)-Date.parse(start))/86400000;
      const gap=entries.some(([day],i)=>i && day>addDays(entries[i-1][0],7));
      if(values.length<days*.6 || gap){
        a.reason='日線覆蓋不足';
      }else{
        Object.assign(a,riskMetrics(values));
        a.points=entries.map(([day,v])=>{dates.add(day);return [day,100*v/values[0]];});
      }
    }
  }
  const benchmark=assets.find(a=>a.symbol===BENCHMARK);
  for(const a of assets){
    a.excess=!a.reason && !benchmark.reason && a.currency==='USD' && benchmark.currency==='USD' &&
      a!==benchmark ? a.returns[period]-benchmark.returns[period] : null;
  }
  return {start,end,starts,period,assets,dates:[...dates].sort()};
}

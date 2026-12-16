import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';
import {addDays,isTradingDay} from '../lib/market-time.mjs';
import {analyzePullback} from '../lib/watchlist-pullbacks.mjs';
import {scanAnomaly,volumeWindow} from '../lib/anomaly-radar.mjs';
import {compareStocks,comparisonSeries,riskMetrics,BENCHMARK} from '../lib/stock-comparison.mjs';
import {YahooProvider} from '../lib/yahoo-provider.mjs';
import {normalizeSettings} from '../web/terminal-settings.mjs';

const now=Date.parse('2026-12-03T19:30:00Z'), minute=60000;
function stock(price=105){
  return normalizeYahooQuote({symbol:'NVDA',quoteType:'EQUITY',market:'us_market',currency:'USD',
    regularMarketTime:'2026-12-03T19:29:30Z',regularMarketPrice:price,regularMarketPreviousClose:100,
    regularMarketDayLow:Math.min(96,price),regularMarketDayHigh:Math.max(106,price),
    regularMarketChangePercent:price-100,exchangeDataDelayedBy:0},{now});
}

function observations(q){
  const p=q.latest;
  return [15,8,5,2].map(n=>({time:Date.parse(p.quoteTimestamp)-n*minute,price:100,session:p.session,
    date:p.tradingDate,currency:p.currency,source:p.source,meaning:p.timestampMeaning,reference:p.referencePrice,validated:true}));
}
const close=(value,expected)=>assert.ok(Math.abs(value-expected)<1e-8, value+' != '+expected);
const scan=(q,history,volume,samples=observations(q),instant=now)=>scanAnomaly(q.symbol,q,samples,history,volume,instant);
const types=check=>check.signals.map(s=>s.type);

test('radar requires a matching interim observation and the actual current session',()=>{
  const up=stock(104), down=stock(96);
  assert.deepEqual(types(scan(up)),['surge','surge','reversal']);
  assert.deepEqual(types(scan(down)),['drop','drop','reversal']);
  assert.deepEqual(types(scan(stock(103))),['surge','reversal']);
  assert.deepEqual(types(scan(stock(100))),[]);
  assert.deepEqual(types(scan(up,null,null,observations(up).slice(0,1))),['reversal']);
  for(const incompatible of [{validated:false},{source:'other'},{session:'PRE_MARKET'},{currency:'CAD'},
    {reference:90},{date:'2026-12-02'},{meaning:'BAR_START'}]){
    const samples=observations(up).map(p=>({...p,...incompatible}));
    assert.equal(scan(up,null,null,samples).coverage.move,undefined);
  }
});

test('stale, future, delayed, unverified or mismatched quotes cannot trigger radar',()=>{
  const q=stock();
  for(const mismatch of [{delaySeconds:900},{validationStatus:'CHANGE_MISMATCH'},{freshnessStatus:'DELAYED'},
    {tradingDate:'2026-12-02'},{referenceTimestamp:'2026-12-01T21:00:00Z'},{timestampMeaning:'BAR_START'}]){
    const p={...q.regular,...mismatch};
    assert.deepEqual(types(scan({...q,regular:p,latest:p})),[]);
  }
  for(const instant of [now-minute,now+5*minute,now+3*60*minute])
    assert.deepEqual(types(scan(q,null,null,observations(q),instant)),[]);
  assert.deepEqual(types(scan({...q,regularRange:{...q.regularRange,currency:'CAD'}})),['surge','surge']);
});

test('volume uses five matching completed bars, skipping the holiday, early close and partial bar',()=>{
  const q=stock();
  const day='2026-12-03';
  const quotes=['11-24','11-25','11-26','11-27','11-30','12-01','12-02','12-03'].map(d=>({
    date:new Date('2026-'+d+'T19:20:00Z'),volume:d==='12-03'?300:['11-26','11-27'].includes(d)?9999:100}));
  quotes.push({date:new Date(day+'T19:25:00Z'),volume:8888});
  const result={meta:{symbol:'NVDA',currency:'USD'},quotes};
  const volume=volumeWindow(result,q,now);
  assert.deepEqual(volume,{day,slot:860,end:now-5*minute,volume:300,mean:100,count:5,ratio:3});
  assert.ok(types(scan(q,null,volume)).includes('volume'));
  for(const overrides of [{day:'2026-12-02'},{count:4},{end:now},{end:now-15*minute},{ratio:2.999}]){
    assert.ok(!types(scan(q,null,{...volume,...overrides})).includes('volume'));
  }
  for(const change of [{quotes:quotes.slice(1)},{quotes:quotes.slice(0,-2)},{meta:{symbol:'NVDA',currency:'CAD'}},
      {events:{splits:[{date:new Date('2026-12-02T14:30:00Z')}]}},{quotes:[...quotes,quotes[0]]}])
    assert.equal(volumeWindow({...result,...change},q,now),null);
});

test('52-week signals exclude today and require a complete unsplit history matching previous close',()=>{
  const q=stock(),daily=[];
  for(let date='2025-12-04';date<'2026-12-03';date=addDays(date,1)){
    if(isTradingDay(date,q.profile))daily.push({date,close:100,low:98,high:104});
  }
  daily.push({date:'2026-12-03',close:105,high:106,low:96});
  const run=(daily,splits=[])=>scan(q,analyzePullback(q,{daily,splits,currency:'USD'},now));
  assert.ok(types(run(daily)).includes('high'));
  assert.ok(types(run([{...daily[0],high:131.25},...daily.slice(1)])).includes('pullback'));
  assert.equal(run(daily.slice(1)).coverage.year,undefined);
  assert.equal(run(daily,['2026-06-03']).coverage.year,undefined);
  assert.equal(run([...daily,{...daily.at(-2),close:99}]).coverage.year,undefined);
});

test('comparison uses dated adjusted closes for stocks and price closes for the index',()=>{
  const result={meta:{symbol:'NVDA',instrumentType:'EQUITY',currency:'USD'},
    quotes:[{date:new Date('2026-12-02T14:30:00Z'),adjclose:80,close:95},
      {date:'2026-12-01T14:30:00Z',close:90},{date:'2026-12-03T14:30:00Z',adjclose:85}]};
  assert.deepEqual(comparisonSeries('NVDA',result,now).daily,[['2026-12-02',80]]);
  assert.throws(()=>comparisonSeries('VOO',result,now));
  assert.throws(()=>comparisonSeries('NVDA',{...result,quotes:[...result.quotes,{...result.quotes[0],adjclose:10}]},now));
  result.meta={symbol:BENCHMARK,currency:'USD',instrumentType:'INDEX'};
  assert.deepEqual(comparisonSeries(BENCHMARK,result,now).daily,[['2026-12-01',90],['2026-12-02',95]]);
});

test('maximum drawdown is peak to trough and volatility uses annualized daily sample deviation',()=>{
  close(riskMetrics([100,120,90,115,118]).drawdown,-25);
  assert.equal(riskMetrics(Array(20).fill(100)).volatility,null);
  const values=[100];
  for(let i=0;i<20;i++)values.push(values.at(-1)*(i%2?1.01:.99));
  close(riskMetrics(values).volatility,Math.sqrt(252*20/19));
  assert.deepEqual(riskMetrics([100,0,90]),{volatility:null,drawdown:null});
});

function daily(symbol,last,calendar='US'){
  const daily=[];
  for(let d='2025-12-02';d<='2026-12-02';d=addDays(d,1)){
    if(isTradingDay(d,{calendar}))daily.push([d,d==='2026-12-02'?last:100]);
  }
  return {symbol,calendar,currency:calendar==='CA'?'CAD':'USD',daily,basis:symbol===BENCHMARK?'PRICE_INDEX':'ADJUSTED'};
}

test('comparison aligns time, reports percentage points only for USD, and flags thin histories',()=>{
  const histories=new Map([['NVDA',daily('NVDA',115)],['TEC.TO',daily('TEC.TO',105,'CA')],
    [BENCHMARK,daily(BENCHMARK,108)]]);
  const build=()=>compareStocks(['NVDA','TEC.TO','NOQUOTE'],histories,'1Y',now);
  const {start,end,starts,assets:[a,b,c,index]}=build();
  assert.equal(start,'2025-12-02');assert.equal(end,'2026-12-02');assert.equal(starts.YTD,'2025-12-31');
  close(a.points[0][1],100);close(a.points.at(-1)[1],115);
  close(a.returns.YTD,15);close(a.excess,7);close(index.returns['1Y'],8);
  assert.equal(b.excess,null);assert.equal(index.excess,null);
  assert.equal(a.returns['3Y'],null);assert.equal(c.returns['1Y'],null);assert.ok(c.reason);
  histories.get('NVDA').daily.splice(80,10);
  assert.equal(build().assets[0].reason,'日線覆蓋不足');
  assert.equal(build().assets[0].points.length,0);
  histories.get('NVDA').daily.shift();
  assert.equal(build().assets[0].returns['1Y'],null);
  histories.get(BENCHMARK).daily.pop();
  assert.equal(build().assets.at(-1).returns['1Y'],null);
});

test('optional fundamentals preserve zero growth but reject unknown dates and wrong identities',async()=>{
  const provider=Object.create(YahooProvider.prototype);
  const data={price:{symbol:'NVDA',quoteType:'EQUITY'},summaryDetail:{trailingPE:{raw:32}},
    defaultKeyStatistics:{mostRecentQuarter:new Date('2025-09-30'),earningsQuarterlyGrowth:{raw:0}}};
  provider.yahoo={quoteSummary:async()=>data};
  const selected=({pe,growth,quarter})=>({pe,growth,quarter});
  assert.deepEqual(selected(await provider.comparisonFundamentals('NVDA')),{pe:32,growth:0,quarter:'2025-09-30'});
  data.defaultKeyStatistics.mostRecentQuarter=null;
  data.summaryDetail.trailingPE=-2;
  assert.deepEqual(selected(await provider.comparisonFundamentals('NVDA')),{pe:null,growth:null,quarter:null});
  assert.equal(await provider.comparisonFundamentals('OTHER'),null);
});

test('radar is added once to saved layouts and can be removed without returning',()=>{
  const settings=normalizeSettings({version:1,catalystSchema:1,layouts:{command:['overview','alerts','watchlist']}});
  assert.deepEqual(settings.layouts.command,['overview','anomalies','alerts','watchlist']);
  settings.layouts.command.splice(1,1);
  assert.deepEqual(normalizeSettings(settings).layouts.command,['overview','alerts','watchlist']);
  assert.ok(!settings.layouts.terminal.includes('anomalies'));
});

import {test} from 'node:test';
import assert from 'node:assert/strict';
import {addDays,isTradingDay,marketProfile} from '../lib/market-time.mjs';
import {analyzePullback,closedDailyHistory,dailyActivity,isNearPeriodLow} from '../lib/watchlist-pullbacks.mjs';
import {normalizeSettings} from '../web/terminal-settings.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';

const date = '2026-12-03', previous = '2026-12-02', now = Date.parse(date+'T19:30:00Z');
const profile = marketProfile({symbol:'NVDA',quoteType:'EQUITY',currency:'USD'});
const quote = {profile,regular:{price:88,currency:'USD',tradingDate:date,session:'REGULAR',
  quoteTimestamp:date+'T19:29:30Z',freshnessStatus:'REALTIME',validationStatus:'VALID',
  referencePrice:80,referenceTimestamp:previous+'T21:00:00Z',referenceType:'PREVIOUS_REGULAR_CLOSE_PROVIDER'}};
const baseChart = {currency:'USD',daily:[],splits:[]};
for (let day=addDays(date,-378); day<date; day=addDays(day,1)) {
  if (!isTradingDay(day,profile)) continue;
  const close = ['2026-12-01',previous].includes(day) ? 80 : 100;
  baseChart.daily.push({date:day,close,low:day==='2026-02-03'?50:day==='2026-08-05'?85:close,high:110});
}
const approx = (actual,expected)=>assert.ok(Math.abs(actual-expected)<1e-7,actual+' ≈ '+expected);

test('the watchlist calculates the bounce and compares both historical lows as separate windows',()=>{
  const result = analyzePullback(quote,baseChart,now);
  assert.equal(result.anchor.date,'2026-11-30');
  assert.equal(result.anchor.price,100);
  assert.equal(result.anchor.trough,80);
  approx(result.today,10);
  approx(result.anchor.drop,-20);
  approx(result.anchor.gap,-12);
  approx(result.anchor.recovered,40);
  assert.equal(result.rebounds,true);
  assert.equal(result.low180.price,80);
  assert.equal(result.low52.price,50);
  assert.equal(isNearPeriodLow(result.low52),false);
  const atLow = analyzePullback({...quote,regular:{...quote.regular,price:83}},baseChart,now);
  assert.equal(isNearPeriodLow(atLow.low180),true);
});

test('a two-day decline is detected when neither individual day falls 10%',()=>{
  const chart = {...baseChart,daily:baseChart.daily.map(row=>row.date==='2026-12-01'?{...row,close:94}:
    row.date===previous?{...row,close:88}:row)};
  const result = analyzePullback({...quote,regular:{...quote.regular,price:96.8,referencePrice:88}},chart,now);
  approx(result.anchor.drop,-12);
  approx(result.anchor.gap,-3.2);
  approx(result.anchor.recovered,100*(96.8-88)/12);
});

test('splits, missing days and mismatched quotes prevent unsupported comparisons',()=>{
  const split = analyzePullback(quote,{...baseChart,splits:['2026-12-01']},now);
  assert.equal(split.anchor,null);
  assert.equal(split.low52.value,null);
  const gapped = analyzePullback(quote,{...baseChart,daily:baseChart.daily.filter(row=>row.date!=='2026-12-01')},now);
  assert.equal(gapped.anchor,null);
  assert.equal(gapped.low180.value,null);
  const short = analyzePullback(quote,{...baseChart,daily:baseChart.daily.filter(row=>row.date>='2026-10-01')},now);
  assert.equal(short.rebounds,true);
  assert.equal(short.low52.value,null);
  const wrongCurrency = analyzePullback(quote,{...baseChart,currency:'CAD'},now);
  assert.equal(wrongCurrency.anchor,null);
  assert.equal(wrongCurrency.low180.value,null);
  const mismatched = analyzePullback({...quote,regular:{...quote.regular,referencePrice:82}},baseChart,now);
  assert.equal(mismatched.comparable,false);
  assert.equal(analyzePullback(quote,baseChart,now+20*60_000).regular,null);
});

test('a recently completed regular close remains usable before the next open',()=>{
  const closed = {...quote,regular:{...quote.regular,quoteTimestamp:date+'T21:00:00Z'}};
  const nextMorning = Date.parse('2026-12-04T12:00:00Z');
  assert.equal(analyzePullback(closed,baseChart,nextMorning).regular.status,'HISTORICAL');
});

test('an acute fall can qualify at the trough even after the regular price rebounds',()=>{
  const chart = {...baseChart,daily:baseChart.daily.map(row=>row.date==='2026-02-03'?{...row,low:84}:row)};
  const result = analyzePullback(quote,chart,now);
  assert.equal(isNearPeriodLow(result.low52),false);
  assert.equal(isNearPeriodLow(result.pullback52),true);
  assert.equal(result.pullback52.date,'2026-12-01');
  assert.equal(result.pullback52.price,84);
});

test('new yearly records require a strict break and an independently dated normal-session range',()=>{
  const range={low:49,high:111,currency:'USD',tradingDate:date,quoteTimestamp:quote.regular.quoteTimestamp};
  const result=analyzePullback({...quote,regularRange:range,latest:{session:'AFTER_HOURS',price:130}},baseChart,now);
  assert.equal(result.yearLow.hit,true);
  assert.equal(result.yearHigh.hit,true);
  assert.equal(result.yearLow.observed,49);
  assert.equal(result.yearHigh.price,110);
  const equal=analyzePullback({...quote,regularRange:{...range,low:50,high:110}},baseChart,now);
  assert.equal(equal.yearLow.hit,false);
  assert.equal(equal.yearHigh.hit,false);
  const mismatched=analyzePullback({...quote,regularRange:{...range,tradingDate:previous}},baseChart,now);
  assert.equal(mismatched.yearLow.hit,false);
  assert.equal(mismatched.yearHigh.hit,false);
  const currentPrint=analyzePullback({...quote,regular:{...quote.regular,price:112}},baseChart,now);
  assert.equal(currentPrint.yearHigh.hit,true);
  assert.equal(currentPrint.yearHigh.basis,'正常盤已觀察價');
  const split=analyzePullback({...quote,regularRange:range},{...baseChart,splits:['2026-07-01']},now);
  assert.equal(split.yearHigh.hit,null);
  assert.equal(split.yearLow.hit,null);
});

test('the provider high and low retain the normal-session date independently of extended quotes',()=>{
  const raw={symbol:'NVDA',quoteType:'EQUITY',currency:'USD',regularMarketPrice:88,
    regularMarketTime:date+'T21:00:00Z',regularMarketPreviousClose:80,
    regularMarketDayLow:87,regularMarketDayHigh:100,postMarketPrice:115,postMarketTime:date+'T22:00:00Z'};
  const regular=normalizeYahooQuote(raw,{now:Date.parse(date+'T22:01:00Z')});
  assert.equal(regular.latest.session,'AFTER_HOURS');
  assert.deepEqual(regular.regularRange,{low:87,high:100,currency:'USD',tradingDate:date,
    quoteTimestamp:date+'T21:00:00.000Z',source:'Yahoo Finance'});
  const unverified=normalizeYahooQuote({...raw,regularMarketDayHigh:85},{now:Date.parse(date+'T22:01:00Z')});
  assert.equal(unverified.regularRange,null);
});

test('the previous December session cannot create a new record for the current year',()=>{
  const date='2026-12-31', previousDate='2026-12-30';
  const regular={...quote.regular,tradingDate:date,quoteTimestamp:date+'T21:00:00Z',referenceTimestamp:previousDate+'T21:00:00Z',price:120};
  const chart={...baseChart,daily:[...baseChart.daily,{date:previousDate,close:80,low:75,high:110}]};
  const result=analyzePullback({profile,regular},chart,Date.parse('2027-01-01T16:00:00Z'));
  assert.equal(result.regular.date,date);
  assert.equal(result.yearHigh.hit,null);
  assert.equal(result.yearHigh.reason,'今年尚無正常盤行情');
});

test('a provisional daily bar is excluded from the scanner history while preserving split dates',()=>{
  const rows = [{time:previous+'T14:30:00Z',price:80,low:75,high:90},{time:date+'T14:30:00Z',price:88,low:70,high:99}];
  const result = closedDailyHistory(rows,[date+'T14:30:00Z'],profile.zone,now);
  assert.deepEqual(result,{daily:[{date:previous,close:80,low:75,high:90,volume:null}],splits:[date]});
});

test('volume spikes and same-direction runs use completed consecutive sessions and prior volume only',()=>{
  const q={...quote,symbol:'TEST',regular:{...quote.regular,symbol:'TEST'}};
  const daily=baseChart.daily.slice(-25).map((row,i)=>({...row,volume:i<22?100:200,close:104-i}));
  const chart={daily,volumeHistoryVerified:true,currency:'USD',symbol:'TEST',splits:[]};
  const read=(fields={})=>dailyActivity(q,{...chart,...fields},now);
  const result=read();
  assert.equal(result.streak,3);
  assert.equal(result.direction,-1);
  assert.deepEqual(result.rows.map(r=>r.spike),[false,false,true,false,false]);
  approx(result.rows.at(-1).ratio,200/110);
  assert.equal(read({daily:daily.map((r,i)=>({...r,close:56+i}))}).direction,1);
  assert.equal(read({daily:daily.map((r,i)=>i===23?{...r,volume:100}:r)}).streak,1);
  for(const fields of [{daily:daily.slice(1)},{daily:[...daily,daily[0]]},{symbol:'OTHER'},{currency:'CAD'},
    {splits:[previous]},{volumeHistoryVerified:false},{daily:daily.map(r=>({...r,volume:null}))},
    {daily:daily.map(r=>({...r,close:300}))}]){
    assert.equal(read(fields).rows,null);
    assert.ok(read(fields).reason);
  }
});

test('settings keep evidence-backed review inputs and drop invalid sources or ranges',()=>{
  const input = {date,moat:'weakening',note:'Margin assumptions revised.',source:'https://example.com/earnings?tracking=x',
    range:{low:85,high:95,currency:'USD'}};
  const {pullbackReviews} = normalizeSettings({pullbackReviews:{NVDA:input,
    VOO:{...input,source:'javascript:alert(1)'}, AMD:{...input,range:{low:110,high:99,currency:'USD'}}}});
  assert.deepEqual(pullbackReviews,{NVDA:{...input,source:'https://example.com/earnings'}});
});

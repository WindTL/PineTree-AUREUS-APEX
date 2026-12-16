import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeFundamentals,valuationScenario} from '../lib/fundamentals.mjs';
import {createEconomicCalendar,parseCalendar} from '../lib/economic-calendar.mjs';
import {dailyBrief} from '../lib/daily-brief.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';

const now=Date.parse('2026-12-03T19:30:00Z');
const report=()=>({
  price:{symbol:'NVDA',quoteType:'EQUITY',currency:'USD',marketCap:{raw:11e9}},
  summaryDetail:{trailingPE:{raw:25},forwardPE:20,priceToSalesTrailing12Months:5},
  defaultKeyStatistics:{mostRecentQuarter:{raw:Date.parse('2026-09-30')/1000},trailingEps:4,priceToBook:8,
    earningsQuarterlyGrowth:{raw:.125},enterpriseToEbitda:15},
  financialData:{financialCurrency:'USD',returnOnEquity:0,profitMargins:.22,totalCash:0,
    totalDebt:450e6,freeCashflow:-5000,revenueGrowth:-.125}
});

test('corporate ratios retain reported zero, negative cash flow and currencies',()=>{
  const data=normalizeFundamentals('NVDA',report(),now);
  assert.equal(data.marketCap,11e9);
  assert.equal(data.quarter,'2026-09-30');
  assert.equal(data.growth,12.5);
  assert.equal(data.revenueGrowth,-12.5);
  assert.equal(data.roe,0);assert.equal(data.cash,0);
  assert.equal(data.fcf,-5000);assert.equal(data.operating,null);
  assert.equal(data.earningsYield,4);
  assert.ok(Math.abs(data.multipleChange+20)<1e-8);
  assert.equal(valuationScenario(data,22.5),90);
  for(const bad of [-2,0,null,Infinity,'25'])assert.equal(valuationScenario(data,bad),null);
});

test('invalid fiscal dates, non-positive EPS or differing currencies block valuation',()=>{
  for(const date of [null,0,'bad','2027-09-30']){
    const r=report();r.defaultKeyStatistics.mostRecentQuarter=date;
    const data=normalizeFundamentals('NVDA',r,now);
    assert.equal(data.growth,null);assert.equal(data.cash,null);assert.equal(data.eps,null);
    assert.equal(valuationScenario(data,15),null);assert.ok(data.scenarioReason);
  }
  const r=report();
  for(const currency of ['CAD',undefined]){
    r.financialData.financialCurrency=currency;
    const data=normalizeFundamentals('NVDA',r,now);
    assert.equal(data.currency,'USD');
    assert.equal(data.reporting,currency??null);
    assert.equal(valuationScenario(data,15),null);
    assert.ok(data.scenarioReason);
  }
  r.financialData.financialCurrency='USD';
  r.defaultKeyStatistics.trailingEps=-2;
  r.summaryDetail.trailingPE=-3;
  const loss=normalizeFundamentals('NVDA',r,now);
  assert.equal(loss.eps,-2);assert.equal(loss.pe,null);
  assert.equal(loss.earningsYield,null);assert.equal(loss.multipleChange,null);
  assert.equal(valuationScenario(loss,10),null);
  assert.equal(normalizeFundamentals('DIS',r,now),null);
  r.price.quoteType='ETF';
  assert.equal(normalizeFundamentals('NVDA',r,now),null);
});

const cell=(day,name,time)=>'<td class="somatdR"><div>'+day+'<br/><br/><span class="ts-accordion-content">'+
  '<a href="https://invalid.example/">'+name+'</a><br/>('+time+')<br/><br/></span></div></td>';
const html='<td><div>December 2026</div></td>'+cell('03','Initial Claims','08:30')+
  cell('03','Initial Claims','08:30')+cell('04','Employment Situation','08:30')+
  cell('08','Producer Price Index (PPI)','02:30')+cell('09','Other survey','10:00')+
  cell('32','Employment Situation','08:30')+cell('23','Gross Domestic Product 3rd Release','08:30');

test('calendar rejects the wrong month, ambiguous times and markup outside the curated list',()=>{
  const rows=parseCalendar(html,'2026-12');
  assert.equal(rows.length,3);
  assert.equal(rows[0].date,'2026-12-03');assert.equal(rows[1].title,'就業報告');
  assert.equal(rows[2].title,'GDP 第三次估計');
  assert.equal(rows[0].source,'https://www.newyorkfed.org/research/calendars/i-dec26.html');
  assert.throws(()=>parseCalendar(html,'2026-11'));
  assert.throws(()=>parseCalendar('<html>error</html>','2026-12'));
});

test('calendar caches by month and marks inaccessible periods without leaking symbols',async()=>{
  const calls=[];
  const calendar=createEconomicCalendar(async(url,opts)=>{
    calls.push(url);assert.equal(opts.redirect,'error');
    return url.endsWith('dec26.html')?new Response(html):new Response('',{status:503});
  });
  const today=await calendar(now);
  assert.equal(today.status,'ready');assert.equal(today.events.length,2);
  assert.deepEqual(await calendar(now+10000),today);assert.equal(calls.length,1);
  const next=await calendar(Date.parse('2026-12-29T14:00:00Z'));
  assert.equal(next.status,'partial');assert.deepEqual(next.missing,['2027-01']);
  assert.ok(calls.every(url=>!url.includes('?')));
  const unavailable=await calendar(Date.parse('2027-01-04T14:00:00Z'));
  assert.equal(unavailable.status,'unavailable');
});

function sample(){
  const vix=normalizeYahooQuote({symbol:'^VIX',quoteType:'INDEX',currency:'USD',regularMarketPrice:22,
    regularMarketPreviousClose:20,regularMarketTime:'2026-12-03T19:29:00Z',exchangeDataDelayedBy:0},{now});
  return {model:{tone:'Positive',live:{valid:4},breadth:{window:{date:'2026-12-03',session:'REGULAR'}},
      groups:[{name:'small',count:1,average:20},{name:'funds',count:3,average:2},{name:'tech',count:4,average:-3}]},
    signals:[{symbol:'NVDA'},{symbol:'NVDA'},{symbol:'DIS'}],counts:{reversal:2},observed:true,now,vix,
    radar:{upcoming:[{kind:'earnings',date:'2026-12-10'},{kind:'earnings',date:'2026-12-11'}],
      recent:[{date:'2026-12-02',sourceUrl:'https://example.com',kind:'filing'},
        {date:'2026-12-01',kind:'price-move'},{date:'2026-11-10',sourceUrl:'https://example.com'}]},
    calendar:{date:'2026-12-02',status:'ready',events:[{date:'2026-12-03'}]}};
}

test('brief separates previous-close VIX, eligible groups, symbol highlights and sourced news',()=>{
  const input=sample(),b=dailyBrief(input);
  assert.ok(Math.abs(b.risk.change-10)<1e-8);
  assert.equal(b.leading.name,'funds');assert.equal(b.trailing.name,'tech');
  assert.equal(b.signalCount,3);assert.equal(b.highlights.length,2);
  assert.equal(b.news.length,1);assert.equal(b.earnings.length,1);
  assert.equal(b.calendarStatus,'pending');assert.deepEqual(b.macro,[]);
  input.model.groups[1].average=-3;
  assert.equal(dailyBrief(input).leading,null);
  input.vix.latest.referenceTimestamp='2026-12-01T21:00:00Z';
  assert.equal(dailyBrief(input).risk,null);
});

test('expired and saved quotes cannot give a fresh risk direction or a false zero signal count',()=>{
  const input=sample();
  assert.equal(dailyBrief({...input,now:now+900000}).risk,null);
  const before=dailyBrief({...input,observed:false});
  assert.equal(before.risk,null);assert.equal(before.live,null);assert.equal(before.tone,'Insufficient Data');
  assert.equal(before.signalCount,null);assert.equal(before.leading,null);
  assert.equal(dailyBrief({...input,signals:[],counts:{}}).signalCount,null);
  assert.equal(dailyBrief({...input,signals:[]}).signalCount,0);
});

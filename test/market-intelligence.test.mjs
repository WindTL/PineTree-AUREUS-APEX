import test from 'node:test';
import assert from 'node:assert/strict';
import {attentionScore, buildIntelligence, dataReasons, freshness, momentum, rangeDistance,
  relativePerformance, upcomingEvents, vixRisk, watchlistBreadth} from '../lib/market-intelligence.mjs';
import {collectAlerts, exportReadiness, reconcileAlerts} from '../lib/terminal-alerts.mjs';
import {comparisonWindow, marketClock, terminalSymbols} from '../lib/terminal-session.mjs';
import {buildMarketSnapshot} from '../lib/market-snapshot.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';
import {importSettings, loadSettings, normalizeSettings} from '../web/terminal-settings.mjs';

const now=Date.parse('2026-12-03T19:30:00Z');
const raw=(symbol,price=105,time='2026-12-03T19:29:30Z',extra={})=>({
  symbol,quoteType:symbol.startsWith('^')?'INDEX':'EQUITY',exchange:symbol.endsWith('.TO')?'TOR':'NMS',
  currency:symbol.endsWith('.TO')?'CAD':'USD',regularMarketTime:time,regularMarketPrice:price,regularMarketPreviousClose:100,
  ...extra
});
const regular=(symbol,price,time,extra)=>normalizeYahooQuote(raw(symbol,price,time,extra),{now});

test('session clock uses holiday, early close and Sunday market calendar transitions',()=>{
  const holiday=marketClock(Date.parse('2026-11-26T17:00:00Z'));
  assert.equal(holiday.session,'CLOSED');
  assert.equal(holiday.tradingDay,false);
  assert.equal(holiday.next.time,'2026-11-27T01:00:00.000Z');
  assert.equal(holiday.next.session,'OVERNIGHT');
  const early=marketClock(Date.parse('2026-11-27T17:30:00Z'));
  assert.equal(early.earlyClose,true);
  assert.equal(early.next.session,'AFTER_HOURS');
  assert.equal(early.next.time,'2026-11-27T18:01:00.000Z');
  const sunday=marketClock(Date.parse('2026-11-30T00:50:00Z'));
  assert.equal(sunday.next.session,'OVERNIGHT');
  assert.equal(sunday.next.time,'2026-11-30T01:00:00.000Z');
});

test('breadth excludes stale, missing baselines, incompatible sessions and continuous assets',()=>{
  const quotes={UP:regular('UP'),DOWN:regular('DOWN',98),FLAT:regular('FLAT',100),
    OLD:regular('OLD',110,'2026-12-03T18:00:00Z',{exchangeDataDelayedBy:15}),
    REF:regular('REF',112,undefined,{regularMarketPreviousClose:null}),
    DIFF:regular('DIFF',120,undefined,{regularMarketChangePercent:90}),
    'BTC-USD':normalizeYahooQuote({...raw('BTC-USD'),quoteType:'CRYPTOCURRENCY'},{now})};
  const breadth=watchlistBreadth(quotes,[...Object.keys(quotes),'MISSING'],comparisonWindow('LATEST',now),now);
  assert.deepEqual([breadth.requested,breadth.valid,breadth.advancing,breadth.declining,breadth.unchanged,breadth.stale,breadth.missing],
    [7,3,1,1,1,1,3]);
  assert.equal(breadth.median,0);
  assert.equal(breadth.ratio,1);
  assert.equal(breadth.gainers[0].symbol,'UP');
  assert.equal(watchlistBreadth(quotes,Object.keys(quotes),comparisonWindow('OVERNIGHT',now),now).valid,0);
});

test('current Sunday overnight never ranks Friday after-hours or a prior overnight observation',()=>{
  const sunday=Date.parse('2026-11-30T01:05:00Z');
  const close='2026-11-27T18:00:00Z';
  const quotes={
    OLD:normalizeYahooQuote(raw('OLD',100,close,{postMarketPrice:120,postMarketTime:'2026-11-27T20:00:00Z'}),{now:sunday}),
    NEW:normalizeYahooQuote(raw('NEW',100,close,{overnightMarketPrice:103,overnightMarketTime:'2026-11-30T01:04:00Z'}),{now:sunday})
  };
  const breadth=watchlistBreadth(quotes,Object.keys(quotes),comparisonWindow('OVERNIGHT',sunday),sunday);
  assert.equal(breadth.window.historical,false);
  assert.equal(breadth.window.date,'2026-11-30');
  assert.deepEqual(breadth.gainers.map(x=>x.symbol),['NEW']);
});

test('historical rankings require the expected date and observations close to the session end',()=>{
  const after=Date.parse('2026-12-03T22:00:00Z');
  const normalize=(symbol,time)=>normalizeYahooQuote(raw(symbol,103,time),{now:after});
  const quotes={CLOSE:normalize('CLOSE','2026-12-03T20:55:00Z'),EARLY:normalize('EARLY','2026-12-03T18:00:00Z')};
  const breadth=watchlistBreadth(quotes,Object.keys(quotes),comparisonWindow('REGULAR',after),after);
  assert.equal(breadth.window.historical,true);
  assert.deepEqual(breadth.gainers.map(x=>x.symbol),['CLOSE']);
});

test('relative comparisons require aligned timestamps, trading date and baseline; identify local returns',()=>{
  const window=comparisonWindow('LATEST',now);
  const q=regular('TEC.TO',103), b=regular('QQQ',101);
  const relative=relativePerformance(q,b,window,now);
  assert.ok(Math.abs(relative.value-2)<1e-9);
  assert.equal(relative.basis,'LOCAL_CURRENCY_RETURNS');
  assert.equal(relativePerformance(q,regular('QQQ',101,'2026-12-02T21:00:00Z'),window,now),null);
  assert.equal(relativePerformance(q,regular('QQQ',101,'2026-12-03T19:05:00Z',{exchangeDataDelayedBy:15}),window,now),null);
  assert.equal(relativePerformance({...q,regular:{...q.regular,referenceType:'SAME_DAY_REGULAR_CLOSE'}},b,window,now),null);
});

test('25 is below the VIX warning boundary and missing/old observations do not trigger',()=>{
  assert.equal(vixRisk(regular('^VIX',25),now).alert,false);
  assert.equal(vixRisk(regular('^VIX',25.01),now).alert,true);
  assert.deepEqual(vixRisk(undefined,now),{label:'Risk Unknown',value:null,alert:false,threshold:25});
  const old=regular('^VIX',45,'2026-12-02T21:15:00Z');
  assert.equal(vixRisk(old,now).label,'Historical Risk Reference');
  assert.equal(vixRisk(old,now).alert,false);
  assert.notEqual(freshness(regular('^VIX',45),regular('^VIX',45).latest,now+3600000),'REALTIME');
});

test('earnings ranges, event dates, confidence and dividend dates stay distinct',()=>{
  const quotes={NVDA:{earnings:'2026-12-04T00:00:00.000Z',earningsEnd:'2026-12-07T00:00:00.000Z',
    divPayment:'2026-12-02T00:00:00.000Z'}};
  const event=(kind,date)=>({symbol:'NVDA',kind,date,source:'https://example.com/press',confidence:'Confirmed'});
  const events=upcomingEvents(quotes,['NVDA'],[event('payment','2026-12-09'),event('ex-dividend','2026-12-04'),
    event('ex-dividend','2026-12-04'),event('record','2026-12-05'),event('record','2026-12-02')],now);
  assert.deepEqual(events.map(x=>[x.kind,x.days]),[['ex-dividend',1],['earnings',1],['record',2],['payment',6]]);
  assert.equal(events.find(x=>x.kind==='earnings').confidence,'Estimated');
  assert.equal(upcomingEvents(quotes,['NVDA'],[event('earnings','2026-12-05')],now).length,1);
});

test('attention weights are bounded, visible and do not duplicate a price shock',()=>{
  const a=attentionScore({move:.6,relative:1,core:1});
  assert.equal(a.score,25);
  assert.equal(a.parts[2].value,0);
  assert.equal(a.parts[1].value,null);
  assert.equal(a.completeness,3);
  assert.equal(a.parts.length,8);
  const model=buildIntelligence({quotes:{},symbols:['NVDA'],settings:normalizeSettings(),now});
  assert.equal(model.tone,'Insufficient Data');
  assert.equal(model.items[0].score.score,0);
  assert.ok(model.items[0].dataScore>0);
  assert.match(model.summary,/資料不足/);
  assert.match(model.summary,/Risk Unknown/);
  assert.doesNotMatch(model.summary,/NVDA|Positive|%/);
});

test('group strength uses a comparable benchmark and reports transparent data health',()=>{
  const settings=normalizeSettings();
  const quotes={NVDA:regular('NVDA',106),AMD:regular('AMD',104),SMH:regular('SMH',102),SPY:regular('SPY',101)};
  const model=buildIntelligence({quotes,symbols:Object.keys(quotes),settings,session:'REGULAR',now});
  const semis=model.groups.find(group=>group.id==='semiconductors');
  assert.equal(semis.members,2);
  assert.equal(semis.count,2);
  assert.ok(Math.abs(semis.average-5)<1e-9);
  assert.ok(Math.abs(semis.median-5)<1e-9);
  assert.equal(semis.benchmark,'SMH');
  assert.ok(Math.abs(semis.benchmarkChange-2)<1e-9);
  assert.ok(Math.abs(semis.relative-3)<1e-9);
  assert.equal(semis.latest,2);
  assert.equal(semis.issues,0);
  assert.equal(semis.health,'HEALTHY');
  const missing=buildIntelligence({quotes:{...quotes,AMD:undefined},symbols:Object.keys(quotes),settings,session:'REGULAR',now})
    .groups.find(group=>group.id==='semiconductors');
  assert.equal(missing.latest,1);
  assert.equal(missing.issues,1);
  assert.equal(missing.health,'DEGRADED');
});

test('momentum requires actual observations within the same basis and near target sample time',()=>{
  const p=regular('NVDA').latest, t=Date.parse(p.quoteTimestamp);
  const sample=(minutes,price,session='REGULAR')=>({time:t-minutes*60000,price,session,date:p.tradingDate,
    currency:p.currency,source:p.source,meaning:p.timestampMeaning,reference:p.referencePrice});
  assert.equal(momentum([sample(5,100)],p,now)[5],null);
  assert.equal(momentum([sample(5,100,'PRE_MARKET'),sample(2,101)],p,now)[5],null);
  assert.ok(Math.abs(momentum([sample(5,100),sample(2,101)],p,now)[5]-5)<1e-9);
  assert.equal(momentum([sample(5,100),sample(2,101)],p,now)[60],null);
});

test('verified 52-week distances require aligned currency, trade date and split adjustment',()=>{
  const p=regular('NVDA').latest, range={asOf:'2026-12-03',currency:'USD',low:55,high:107,basis:'split-adjusted'};
  assert.ok(rangeDistance(p,range,now).high<3);
  assert.equal(rangeDistance(p,{...range,currency:'CAD'},now),null);
  assert.equal(rangeDistance(p,{...range,asOf:'2026-12-02'},now),null);
  assert.equal(rangeDistance(p,{...range,basis:'unknown'},now),null);
});

test('alerts deduplicate across observations, preserve acknowledgement and resolve with cooldown',()=>{
  const model=buildIntelligence({quotes:{NVDA:regular('NVDA',106),'^VIX':regular('^VIX',25.01)},
    symbols:['NVDA'],settings:normalizeSettings({core:['NVDA']}),now});
  const conditions=collectAlerts(model);
  assert.ok(conditions.some(x=>x.rule==='vix'));
  assert.ok(conditions.some(x=>x.rule==='move-up'));
  assert.ok(collectAlerts(model,{provider:{chartPaused:true}}).some(x=>x.rule==='chart-rate-limit'));
  const record=reconcileAlerts({},conditions,now), id=conditions[0].id;
  record[id].action='acknowledged';
  const unchanged=reconcileAlerts(record,conditions,now+60000);
  assert.equal(unchanged[id].action,'acknowledged');
  assert.equal(unchanged[id].first,now);
  assert.equal(Object.keys(unchanged).length,conditions.length);
  const resolved=reconcileAlerts(unchanged,[],now+120000);
  assert.equal(resolved[id].resolved,now+120000);
  assert.equal(reconcileAlerts(resolved,conditions,now+180000)[id].action,'acknowledged');
  assert.equal(reconcileAlerts(resolved,conditions,now+30*60000)[id].action,'unread');
  assert.deepEqual(dataReasons(undefined,now),[['Missing latest price',40]]);
});

test('V10.1 scope allows 100 Watchlist symbols plus all reference symbols and missing rows',()=>{
  const watchlist=Array.from({length:100},(_,i)=>'TEST'+i);
  const scope=terminalSymbols(watchlist);
  assert.equal(scope.length,110);
  assert.ok(scope.includes('TEC.TO'));
  assert.equal(terminalSymbols(['TEC.TO']).filter(symbol=>symbol==='TEC.TO').length,1);
  assert.deepEqual(scope.slice(0,100),watchlist);
  const snapshot=buildMarketSnapshot(scope,{version:'3.0.0',quotes:{VOO:regular('VOO')}},{now,requestStarted:now});
  assert.equal(snapshot.schema,'aureus_apex_market_snapshot');
  assert.equal(snapshot.schema_version,'1.0');
  assert.equal(snapshot.quotes.length,110);
  assert.equal(snapshot.quotes[0].latest,null);
  const check=exportReadiness(snapshot,['TEST0']);
  assert.equal(check.status,'INCOMPLETE');
  assert.deepEqual(check.missingCore,['TEST0']);
  assert.equal(check.usableFx,false);
});

test('settings migration keeps old refresh, whitelists import and rejects unsafe sources',()=>{
  assert.equal(loadSettings({getItem:key=>key==='apex-refresh-v20'?'120':null}).interval,120);
  assert.deepEqual(normalizeSettings({group:'semiconductors'}).activeGroups,['semiconductors']);
  assert.deepEqual(normalizeSettings({activeGroups:['health','technology','invalid','health']}).activeGroups,['health','technology']);
  assert.equal(normalizeSettings({activeGroups:['health','technology']}).group,'all');
  assert.deepEqual(normalizeSettings({activeGroups:['ungrouped']}).activeGroups,['ungrouped']);
  const migrated=normalizeSettings({version:1,groups:[{id:'technology',name:'Old technology',symbols:['MSFT']},{id:'local',name:'Local',symbols:['DIS']}]});
  assert.equal(migrated.groupSchema,2);
  assert.ok(migrated.groups.find(group=>group.id==='technology').symbols.includes('TSLA')===false);
  assert.ok(migrated.groups.find(group=>group.id==='technology').symbols.includes('MSFT.TO'));
  assert.deepEqual(migrated.groups.find(group=>group.id==='local').symbols,['DIS']);
  const views=normalizeSettings({savedViews:[{id:'view-ai',name:'AI leaders',search:'NV',quick:'gainers',
    activeGroups:['semiconductors','invalid'],columns:['symbol','latestPrice','quality'],pinned:['latestPrice','invalid'],
    session:'REGULAR',sortKey:'latestPct',sortDirection:-1},{id:'../bad',name:'Unsafe'}],activeView:'view-ai'});
  assert.equal(views.savedViews.length,1);
  assert.deepEqual(views.savedViews[0].activeGroups,['semiconductors']);
  assert.deepEqual(views.savedViews[0].columns,['symbol','latestPrice','quality']);
  assert.deepEqual(views.savedViews[0].pinned,['latestPrice']);
  assert.equal(views.savedViews[0].sortDirection,-1);
  assert.equal(views.activeView,'view-ai');
  const imported=importSettings(JSON.stringify({version:1,token:'secret',theme:'platinum',weights:{move:100},
    events:[{symbol:'NVDA',kind:'earnings',date:'2026-12-05',source:'javascript:alert(1)'},
      {symbol:'NVDA',kind:'payment',date:'2026-12-05',source:'https://example.com/release?crumb=secret'}]}));
  assert.equal(imported.theme,'platinum');
  assert.equal(imported.weights.move,25);
  assert.equal(imported.events.length,1);
  assert.equal(imported.events[0].source,'https://example.com/release');
  assert.doesNotMatch(JSON.stringify(imported),/crumb|secret/);
  assert.throws(()=>importSettings('{"version":99}'));
});

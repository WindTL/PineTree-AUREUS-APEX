import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';
import {QUOTE_FIELDS} from '../lib/yahoo-provider.mjs';
import {normalizeSettings} from '../web/terminal-settings.mjs';
import {TERMINAL_REFERENCES,terminalSymbols} from '../lib/terminal-session.mjs';
import {createDayCharts, previewStats, radarReference, referenceLeaders, sinceOpen, sparkGraphic, volumeRatio, yearPosition} from '../web/dashboard-view.mjs';
import {analyzePullback} from '../lib/watchlist-pullbacks.mjs';
import {scanAnomaly} from '../lib/anomaly-radar.mjs';

const now=Date.parse('2026-12-03T19:31:00Z');
const sample=(fields={})=>normalizeYahooQuote({symbol:'TEST',currency:'USD',quoteType:'EQUITY',
  regularMarketPrice:150,regularMarketPreviousClose:145,regularMarketTime:(now-60000)/1000,
  regularMarketVolume:15000,averageDailyVolume3Month:10000,fiftyTwoWeekHigh:200,fiftyTwoWeekLow:100,
  ...fields},{now});

test('v3.1 card and pin settings keep defaults, validation, unique ordering and export scope',()=>{
  assert.deepEqual(normalizeSettings({version:1}).overview,TERMINAL_REFERENCES);
  const prefs=normalizeSettings({overview:['GLD','NVDA','GLD','<x>'],pinnedSymbols:['NVDA','NVDA']});
  assert.deepEqual(prefs.overview,['GLD','NVDA']);
  assert.deepEqual(prefs.pinnedSymbols,['NVDA']);
  assert.deepEqual(normalizeSettings(prefs).overview,prefs.overview);
  assert.equal(terminalSymbols(['NVDA']).includes('GLD'),false);
  assert.equal(normalizeSettings({overview:Array.from({length:22},(_,i)=>'T'+i)}).overview.length,18);
});

test('regular cumulative volume is paired with its own observation and a positive 3-month daily average',()=>{
  assert.ok(QUOTE_FIELDS.includes('regularMarketVolume') && QUOTE_FIELDS.includes('averageDailyVolume3Month'));
  assert.equal(volumeRatio(sample(),now),1.5);
  assert.equal(volumeRatio(sample({regularMarketVolume:0}),now),0);
  for(const fields of [{regularMarketVolume:null},{regularMarketVolume:-1},{averageDailyVolume3Month:0}]){
    assert.equal(volumeRatio(sample(fields),now),null);
  }
  const q=sample();
  q.diagnostics.rawFields.regularMarketTime-=3600;
  assert.equal(volumeRatio(q,now),null);
  assert.equal(yearPosition(q,null,now),null);
});

test('delayed references remain separate from alerts, with valid session, identity, range and age',()=>{
  const q=sample({exchangeDataDelayedBy:15,regularMarketTime:(now-900000)/1000});
  const read=(t=now)=>radarReference('TEST',q,analyzePullback(q,null,t),t);
  const ref=read();
  assert.equal(ref.status,'延遲');
  assert.equal(ref.distance,-25);
  assert.equal(ref.daily,false);
  assert.equal(ref.volume,1.5);
  assert.equal(read(now+26*60000),null);
  assert.deepEqual(scanAnomaly('TEST',q,[],analyzePullback(q,null,now),null,now).signals,[]);
  assert.deepEqual(referenceLeaders([ref],'drop'),[]);
  assert.deepEqual(referenceLeaders([{...ref,date:'2026-12-02',distance:-50},ref],'pullback').map(x=>x.value),[-25]);
  assert.deepEqual(referenceLeaders([{...ref,distance:null}],'high'),[]);
  q.regular.symbol='OTHER';
  assert.equal(read(),null);
});

test('range positions use regular prices, distinguish unverified provider ranges and reject contradictions',()=>{
  const q=sample();
  q.latest={...q.regular,price:180,session:'AFTER_HOURS'};
  const band=yearPosition(q,null,now);
  assert.deepEqual([band.position,band.fromHigh,band.fromLow,band.verified],[50,-25,50,false]);
  const evidence={low:90,high:170,basis:'split-adjusted',asOf:'2026-12-03',currency:'USD'};
  assert.equal(yearPosition(q,evidence,now).verified,true);
  assert.equal(yearPosition(sample({fiftyTwoWeekLow:160}),null,now),null);
  assert.equal(yearPosition(sample({fiftyTwoWeekHigh:null}),null,now),null);
});

test('previous open respects session, chronology, currency and validation',()=>{
  const p=sample().latest;
  assert.equal(sinceOpen(p,{...p,price:100},now),50);
  for(const prev of [null,{currency:'CAD'},{session:'AFTER_HOURS'},{validationStatus:'UNVERIFIED'},
    {quoteTimestamp:'2026-12-03T19:30:50Z'}]){
    assert.equal(sinceOpen(p,prev?{...p,...prev}:null,now),null);
  }
});

test('mini charts reject invalid data and invert CAD/USD point by point',()=>{
  assert.equal(sparkGraphic({points:[0,1]}),'');
  assert.equal(sparkGraphic({points:[1]}),'');
  assert.match(sparkGraphic({points:[1,2]}),/\+100\.00%/);
  assert.match(sparkGraphic({points:[1,2]},true),/-50\.00%/);
  assert.match(sparkGraphic({points:[1,1]}),/muted/);
});

test('earnings countdown preserves estimates and missing quotes stay unavailable',()=>{
  const q=sample({earningsTimestamp:'2026-12-10',isEarningsDateEstimate:true});
  assert.match(previewStats(q,'TEST',normalizeSettings(),now),/7 天 · 預估/);
  assert.equal(previewStats(null,'TEST',normalizeSettings(),now).match(/N\/A/g).length,4);
});

test('a returned sparkline reaches replacement cards before the next intersection callback',async t=>{
  const saved={document:globalThis.document,IntersectionObserver:globalThis.IntersectionObserver};
  t.after(()=>{
    for(const [key,value] of Object.entries(saved)){
      if(value===undefined)delete globalThis[key];
      else globalThis[key]=value;
    }
  });
  let intersect, scheduled;
  t.mock.method(globalThis,'setTimeout',fn=>{scheduled=fn;return 1;});
  globalThis.document={addEventListener(){},createElement(){return {};}};
  globalThis.IntersectionObserver=class {
    constructor(callback){intersect=callback;}
    observe(){}
    unobserve(){}
  };
  const element=()=>({dataset:{spark:'TEST'},isConnected:true,hasAttribute:()=>false,closest:()=>null,
    getClientRects:()=>[{}],append(){}});
  const requested=Promise.withResolvers(), response=Promise.withResolvers();
  const charts=createDayCharts({load:()=>{requested.resolve();return response.promise;},
    enabled:()=>true,details:()=>null,formatTime:()=>''});
  const old=element(), next=element();
  let card=old;
  const root={querySelectorAll:()=>[card]};
  charts.observe(root);
  intersect([{target:old,isIntersecting:true}]);
  scheduled();
  await requested.promise;
  old.isConnected=false;
  card=next;
  charts.observe(root);
  response.resolve({charts:{TEST:{points:[1,2]}}});
  await response.promise;
  assert.match(next.innerHTML,/day-line/);
});

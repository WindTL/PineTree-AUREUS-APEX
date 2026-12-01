import test from 'node:test';
import assert from 'node:assert/strict';
import {buildMarketSnapshot,snapshotFilename} from '../lib/market-snapshot.mjs';
import {marketProfile} from '../lib/market-time.mjs';

const now=Date.parse('2026-12-01T20:50:00Z'),requestStarted=now-1000;
const profile=marketProfile({symbol:'NVDA',market:'us_market',quoteType:'EQUITY',currency:'USD',exchange:'NMS'});
const p={price:151,currency:'USD',quoteTimestamp:'2026-12-01T20:49:00Z',fetchedTimestamp:'2026-12-01T20:49:30Z',tradingDate:'2026-12-01',session:'REGULAR',freshnessStatus:'RECENT',referencePrice:150,referenceType:'PREVIOUS_REGULAR_CLOSE_PROVIDER',sourceField:'regularMarketPrice',changePercent:0.6666666666667};
const regular={profile,regular:p,latest:p,exchange:'NMS',currency:'USD'};
function snapshot(symbols,quotes){return buildMarketSnapshot(symbols,{version:'2.0.0',fetchedAt:new Date(now).toISOString(),quotes},{now,requestStarted});}
test('all requested symbols including missing, in requested order, no duplicates',()=>{
 const x=snapshot(['NVDA','MISSING','NVDA'],{NVDA:regular});assert.deepEqual(x.quotes.map(r=>r.symbol),['NVDA','MISSING']);assert.equal(x.quotes[1].latest,null);assert.equal(x.coverage.without_latest,1);
});
test('actual price and provider observation time, separate fetch time and cache flag',()=>{
 const r=snapshot(['NVDA'],{NVDA:regular}).quotes[0];assert.equal(r.latest.price,151);assert.equal(r.latest.quote_timestamp,'2026-12-01T20:49:00.000Z');assert.equal(r.latest.fetch_time,'2026-12-01T20:49:30.000Z');assert.equal(r.latest.observation_fetched_before_request,true);assert.equal(r.latest.current_session_match,true);assert.equal(r.previous_close,150);
});
test('old observations downgraded even if original label is real-time',()=>{
 const old={...p,quoteTimestamp:'2026-11-27T18:00:00Z',tradingDate:'2026-11-27',freshnessStatus:'REALTIME'};const x=snapshot(['NVDA'],{NVDA:{...regular,latest:old,regular:old}});assert.equal(x.quotes[0].latest.freshness,'HISTORICAL');assert.equal(x.coverage.current_session_recent,0);
});
test('future and invalid observations rejected',()=>{
 for(const v of [{...p,quoteTimestamp:'2026-12-02T20:49:00Z'},{...p,price:0},{...p,quoteTimestamp:null}])assert.equal(snapshot(['NVDA'],{NVDA:{...regular,latest:v}}).quotes[0].latest,null);
});
test('FX direction explicit, never replaces raw observation',()=>{
 const fx={...p,price:.7,session:'FX'},x=snapshot(['CADUSD=X'],{'CADUSD=X':{profile:marketProfile({symbol:'CADUSD=X'}),latest:fx}});assert.equal(x.fx_usd_cad[0].raw_observation.price,.7);assert.equal(x.fx_usd_cad[0].usd_cad,1/.7);assert.equal(x.fx_usd_cad[0].conversion,'RECIPROCAL');
});
test('export is whitelisted, secrets and raw provider object not serialized',()=>{
 const x=snapshot(['NVDA'],{NVDA:{...regular,secret:'DO NOT EXPORT',diagnostics:{rawFields:{cookie:'SECRET COOKIE',regularMarketPreviousClose:150}},latest:{...p,apiKey:'SECRET KEY'}}});const json=JSON.stringify(x);assert.ok(!json.includes('DO NOT EXPORT')&&!json.includes('SECRET COOKIE')&&!json.includes('SECRET KEY'));assert.equal(x.quotes[0].provider_reported_previous_close,150);
});
test('timestamped Eastern filename',()=>assert.equal(snapshotFilename(now),'AUREUS_APEX_Market_Prices_2026-12-01_155000_ET.json'));

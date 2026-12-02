import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeYahooQuote,mergeQuoteSnapshots,chartFallbackCandidates} from '../lib/unified-price-engine.mjs';
const now=Date.parse('2026-12-02T05:32:00Z');
for(const [symbol,quoteType,price] of [['BTC-USD','CRYPTOCURRENCY',60000],['TAO22974-USD','CRYPTOCURRENCY',181],['CADUSD=X','CURRENCY',0.7]]){
 test(symbol+' survives repeated merge with independent provider baseline',()=>{
  const raw={symbol,quoteType,currency:'USD',regularMarketPrice:price,regularMarketTime:'2026-12-02T05:31:00Z',regularMarketPreviousClose:price*.99};
  const q=normalizeYahooQuote(raw,{now});
  const merged=mergeQuoteSnapshots(q,q,now);
  assert.equal(merged.latest.price,price);assert.ok(merged.latest.changePercent>0);assert.equal(merged.latest.referenceTimestamp,null);
 });
}
test('VIX late index calculation accepted, not overnight equity',()=>{
 const q=normalizeYahooQuote({symbol:'^VIX',quoteType:'INDEX',regularMarketPrice:23,regularMarketTime:'2026-12-01T21:15:00Z',regularMarketPreviousClose:24},{now});
 assert.equal(q.regular.price,23);assert.equal(q.latest.freshnessStatus,'HISTORICAL');assert.equal(q.usOvernightEligible,false);
});
const raw={symbol:'DIS',quoteType:'EQUITY',market:'us_market',currency:'USD',overnightMarketPrice:131.43,overnightMarketTime:'2026-12-02T05:30:00Z'};
test('recover missing regular close from completed chart bar without replacing overnight',()=>{
 const extraCandidates=chartFallbackCandidates(raw,{meta:{symbol:'DIS',currency:'USD'},quotes:[{close:132,date:'2026-12-01T20:55:00Z'},{close:133,date:'2026-12-01T22:00:00Z'}]},now);
 const q=normalizeYahooQuote(raw,{now,extraCandidates});assert.equal(q.regular.price,132);assert.equal(q.latest.price,131.43);assert.equal(q.latest.referencePrice,132);assert.equal(q.regular.timestampMeaning,'BAR_START');assert.equal(q.regular.quoteType,'BAR_CLOSE');
});
test('ignore unfinished bars, mismatched currency and symbol',()=>{
 assert.equal(chartFallbackCandidates(raw,{quotes:[{close:132,date:'2026-12-02T20:55:00Z'}]},now).length,0);
 assert.equal(chartFallbackCandidates(raw,{meta:{symbol:'OTHER'},quotes:[{close:132,date:'2026-12-01T20:55:00Z'}]},now).length,0);
});
test('restore cached regular reference without mixing trading dates',()=>{
 const prev=normalizeYahooQuote({...raw,overnightMarketPrice:undefined,overnightMarketTime:undefined,regularMarketPrice:132,regularMarketTime:'2026-12-01T21:00:00Z'},{now});
 const latest=normalizeYahooQuote(raw,{now});
 const merged=mergeQuoteSnapshots(prev,latest,now);
 assert.equal(merged.latest.referencePrice,132);assert.equal(merged.regular.price,132);
});

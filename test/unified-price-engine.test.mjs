import test from 'node:test';
import assert from 'node:assert/strict';
import {mergeQuoteSnapshots,normalizeYahooQuote} from '../lib/unified-price-engine.mjs';

const NOW=Date.parse('2026-11-30T14:41:30Z');
const base=(symbol,price,previous,providerPct,fullPct)=>({symbol,market:'us_ot_market',quoteType:'EQUITY',currency:'USD',exchange:'NGM',fullExchangeName:'NasdaqGM',marketState:'REGULAR',quoteSourceName:'Nasdaq Real Time Price',exchangeDataDelayedBy:15,regularMarketPrice:price,regularMarketTime:'2026-11-30T14:41:00Z',regularMarketPreviousClose:previous,regularMarketChangePercent:providerPct,fulldayPrice:price,fulldayChangePercent:fullPct});

test('AAOI reproduction uses previous regular close, not Yahoo fullday percent',()=>{
 const q=normalizeYahooQuote(base('AAOI',44.17,40.9,7.99511,10.318746),{now:NOW});
 assert.ok(Math.abs(q.latest.changePercent-7.99511)<0.0001);
 assert.equal(q.diagnostics.providerFullDay.changePercent,10.318746);
 assert.equal(q.diagnostics.providerFullDay.usedForUnifiedChange,false);
 assert.equal(q.latest.referencePrice,40.9);
 assert.equal(q.latest.freshnessStatus,'DELAYED');
});

test('LUNR reproduction does not mix the fullday baseline into regular change',()=>{
 const q=normalizeYahooQuote(base('LUNR',10.61,10,6.1,9.299774),{now:NOW});
 assert.ok(Math.abs(q.regular.changePercent-6.1)<1e-10);
 assert.equal(q.latest.sourceField,'regularMarketPrice');
});

test('overnight uses the most recent completed regular close and real timestamp',()=>{
 const raw={symbol:'NVDA',market:'us_ot_market',quoteType:'EQUITY',currency:'USD',exchange:'NMS',regularMarketPrice:150.49,regularMarketTime:'2026-11-27T18:00:00Z',regularMarketPreviousClose:177,overnightMarketPrice:151.58,overnightMarketTime:'2026-11-30T06:52:47Z'};
 const q=normalizeYahooQuote(raw,{now:Date.parse('2026-11-30T07:00:00Z')});
 assert.equal(q.latest.session,'OVERNIGHT');assert.equal(q.latest.referencePrice,150.49);assert.equal(q.latest.referenceType,'MOST_RECENT_REGULAR_CLOSE');
 assert.ok(Math.abs(q.latest.changePercent-(151.58/150.49-1)*100)<1e-10);
});

test('after-hours uses the same trading-day regular quote',()=>{
 const raw={symbol:'NVDA',market:'us_market',quoteType:'EQUITY',currency:'USD',exchange:'NMS',regularMarketPrice:150,regularMarketTime:'2026-11-30T20:59:00Z',regularMarketPreviousClose:148,postMarketPrice:153,postMarketTime:'2026-11-30T22:00:00Z'};
 const q=normalizeYahooQuote(raw,{now:Date.parse('2026-11-30T22:01:00Z')});
 assert.equal(q.latest.session,'AFTER_HOURS');assert.equal(q.latest.referencePrice,150);assert.ok(Math.abs(q.latest.changePercent-2)<1e-10);
});

test('missing and future timestamps are rejected instead of receiving fetch time',()=>{
 const raw={symbol:'NVDA',market:'us_market',quoteType:'EQUITY',currency:'USD',exchange:'NMS',regularMarketPrice:150,preMarketPrice:151,preMarketTime:'2026-11-30T15:00:00Z'};
 const q=normalizeYahooQuote(raw,{now:NOW});
 assert.equal(q.latest,null);assert.deepEqual(q.diagnostics.rejectedCandidates.map(x=>x.rejectionReason).sort(),['FUTURE_TIMESTAMP','MISSING_QUOTE_TIMESTAMP']);
});

test('old snapshots cannot overwrite newer valid quotes',()=>{
 const newer=normalizeYahooQuote(base('AAOI',44,40,10,10),{now:NOW});
 const older=normalizeYahooQuote({...base('AAOI',43,40,7.5,7.5),regularMarketTime:'2026-11-30T14:40:00Z'},{now:NOW});
 assert.equal(mergeQuoteSnapshots(newer,older).latest.price,44);
});

test('split or dividend baseline disagreement is explicit, never silently mixed',()=>{
 const split=normalizeYahooQuote(base('SPLT',50,100,0,0),{now:NOW});
 assert.equal(split.latest.validationStatus,'CHANGE_MISMATCH');
 assert.ok(split.diagnostics.anomalies.includes('REGULAR_PROVIDER_CHANGE_MISMATCH'));
 const dividend=normalizeYahooQuote(base('DIV',99,100,0,0),{now:NOW});
 assert.equal(dividend.latest.validationStatus,'CHANGE_MISMATCH');
});

test('unsupported Canadian overnight coverage is labelled, not synthesized',()=>{
 const raw={symbol:'VFV.TO',market:'ca_market',quoteType:'ETF',currency:'CAD',exchange:'TOR',regularMarketPrice:185,regularMarketTime:'2026-11-27T18:00:00Z',regularMarketPreviousClose:184};
 const q=normalizeYahooQuote(raw,{now:Date.parse('2026-11-30T01:00:00Z')});
 assert.equal(q.profile.supportsOvernight,false);assert.equal(q.currentSessionStatus,'SESSION_NOT_SUPPORTED');
});

test('provider regular fields remain valid for 24/7 crypto and open FX sessions',()=>{
 const crypto=normalizeYahooQuote({symbol:'BTC-USD',market:'ccc_market',quoteType:'CRYPTOCURRENCY',currency:'USD',regularMarketPrice:92000,regularMarketTime:'2026-11-28T12:00:00Z'},{now:Date.parse('2026-11-28T12:01:00Z')});
 assert.equal(crypto.latest.session,'CRYPTO_24_7');
 const fx=normalizeYahooQuote({symbol:'CADUSD=X',market:'ccy_market',quoteType:'CURRENCY',currency:'USD',regularMarketPrice:.72,regularMarketTime:'2026-11-29T23:00:00Z'},{now:Date.parse('2026-11-29T23:01:00Z')});
 assert.equal(fx.latest.session,'FX');
});

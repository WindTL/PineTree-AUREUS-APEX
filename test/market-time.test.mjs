import test from 'node:test';
import assert from 'node:assert/strict';
import {classifySession,isEarlyClose,isTradingDay,marketProfile,previousTradingDay,tradingDate,zonedDateTimeToUtc} from '../lib/market-time.mjs';

const us=marketProfile({symbol:'NVDA',quoteType:'EQUITY',market:'us_market',exchange:'NMS',currency:'USD'});
const ca=marketProfile({symbol:'VFV.TO',quoteType:'ETF',market:'ca_market',exchange:'TOR',currency:'CAD'});

test('US sessions, Sunday overnight and midnight rollover use Eastern time',()=>{
 assert.equal(classifySession('2026-11-30T01:00:00Z',us),'OVERNIGHT');
 assert.equal(tradingDate('2026-11-30T01:00:00Z',us),'2026-11-30');
 assert.equal(classifySession('2026-12-01T06:00:00Z',us),'OVERNIGHT');
 assert.equal(tradingDate('2026-12-01T06:00:00Z',us),'2026-12-01');
 assert.equal(classifySession('2026-11-30T13:00:00Z',us),'PRE_MARKET');
 assert.equal(classifySession('2026-11-30T14:41:00Z',us),'REGULAR');
 assert.equal(classifySession('2026-11-30T22:00:00Z',us),'AFTER_HOURS');
});

test('holidays, weekends and early closes do not create regular quotes',()=>{
 assert.equal(isTradingDay('2026-11-26',us),false);
 assert.equal(classifySession('2026-11-26T16:00:00Z',us),'CLOSED');
 assert.equal(classifySession('2026-11-28T16:00:00Z',us),'CLOSED');
 assert.equal(isEarlyClose('2026-11-27',us),true);
 assert.equal(classifySession('2026-11-27T18:30:00Z',us),'AFTER_HOURS');
 assert.equal(previousTradingDay('2026-11-30',us),'2026-11-27');
});

test('DST conversion keeps the 09:30 opening wall time',()=>{
 assert.equal(zonedDateTimeToUtc('2026-03-09',9,30),'2026-03-09T13:30:00.000Z');
 assert.equal(classifySession('2026-03-09T13:30:00Z',us),'REGULAR');
 assert.equal(zonedDateTimeToUtc('2026-11-30',9,30),'2026-11-30T14:30:00.000Z');
});

test('Canadian securities and indices are never classified as BOATS overnight',()=>{
 assert.equal(classifySession('2026-11-30T01:00:00Z',ca),'CLOSED');
 const index=marketProfile({symbol:'^VIX',quoteType:'INDEX',exchange:'CXI'});
 assert.equal(index.supportsOvernight,false);
 assert.equal(classifySession('2026-11-30T01:00:00Z',index),'CLOSED');
});

test('crypto is 24/7 and FX observes the weekend boundary',()=>{
 const crypto=marketProfile({symbol:'BTC-USD',quoteType:'CRYPTOCURRENCY'}),fx=marketProfile({symbol:'CADUSD=X',quoteType:'CURRENCY'});
 assert.equal(classifySession('2026-11-28T12:00:00Z',crypto),'CRYPTO_24_7');
 assert.equal(classifySession('2026-11-28T12:00:00Z',fx),'CLOSED');
 assert.equal(classifySession('2026-11-29T23:00:00Z',fx),'FX');
});

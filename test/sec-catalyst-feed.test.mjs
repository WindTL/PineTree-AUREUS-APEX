import test from 'node:test';
import assert from 'node:assert/strict';
import {SecCatalystFeed} from '../lib/sec-catalyst-feed.mjs';

const END = Date.parse('2026-12-06T23:00:00Z');
const NAME = 'AUREUS APEX test@example.com';
const makeJson = value => new Response(JSON.stringify(value), {headers:{'Content-Type':'application/json'}});
const directory = Object.fromEntries(['MOD','NVDA','AAA','AAB','AAC','AAD','AAE','AAF'].map((ticker,index)=>[index,{ticker,cik_str:index+1}]));
const filings = {
  filings:{recent:{
    form:['8-K','8-K','8-K','10-Q','8-K','8-K'],
    filingDate:['2026-12-04','2026-12-04','2026-12-02','2026-11-28','2026-11-15','2026-12-07'],
    accessionNumber:['0000000001-26-000001','0000000001-26-000001','0000000001-26-000002',
      '0000000001-26-000003','0000000001-26-000004','0000000001-26-000005'],
    items:['1.01,8.01','1.01','7.01,9.01','','2.04','2.06']
  }}
};

test('no SEC fetch without an opted-in, contact-bearing user agent', async () => {
  for (const userAgent of [undefined, 'AUREUS Bot', 'nobody@example.com', 'AUREUS\n operator@example.com']) {
    const feed = new SecCatalystFeed({userAgent,fetch:()=>assert.fail('must not send a request')});
    const result = await feed.read(['MOD']);
    assert.equal(result.status,'disabled');
    assert.deepEqual(result.events,[]);
  }
});

test('precise SEC ticker mapping, batching, filing date and material item filter', async () => {
  let now = END;
  const calls = [];
  const fetch = (url,options)=>{
    calls.push(url);
    assert.equal(options.headers['User-Agent'],NAME);
    assert.equal(options.redirect,'error');
    return makeJson(url.endsWith('company_tickers.json')?directory:filings);
  };
  const feed = new SecCatalystFeed({userAgent:NAME,fetch,now:()=>now,sleep:async()=>{}});
  const symbols = [...Object.values(directory).map(entry=>entry.ticker),'MOD.TO'];
  const result = await feed.read(symbols);
  assert.equal(result.status,'partial');
  assert.equal(calls.length,7);
  assert.deepEqual(result.coverage,{requested:9,matched:8,checked:6});
  assert.ok(calls.includes('https://data.sec.gov/submissions/CIK0000000001.json'));
  const mod = result.events.filter(event=>event.symbol==='MOD');
  assert.equal(mod.length,2);
  assert.equal(mod[0].kind,'filing');
  assert.equal(mod[0].status,'confirmed');
  assert.equal(mod[0].material,true);
  assert.match(mod[0].title,/重大協議簽訂/);
  assert.match(mod[0].sourceUrl,/\/1\/000000000126000001\/0000000001-26-000001-index\.htm$/);
  assert.equal(mod[1].material,false);
  assert.equal(result.events.some(event=>event.symbol==='MOD.TO'),false);
  await feed.read(symbols);
  assert.equal(calls.length,7);
  now += 31_000;
  const complete = await feed.read(symbols);
  assert.equal(complete.status,'ready');
  assert.deepEqual(complete.coverage,{requested:9,matched:8,checked:8});
  assert.equal(calls.length,9);
});

test('honours blocked requests and uses cached evidence with an explicit backoff state', async () => {
  let now = END, fail = false;
  const calls = [];
  const fetch = url=>{
    calls.push(url);
    if (fail) return new Response('rate-limited',{status:429,headers:{'Retry-After':'1200'}});
    return makeJson(url.endsWith('company_tickers.json')?directory:filings);
  };
  const feed = new SecCatalystFeed({userAgent:NAME,fetch,now:()=>now,sleep:async()=>{}});
  assert.equal((await feed.read(['MOD'])).status,'ready');
  assert.equal(calls.length,2);
  fail = true;
  now += 31*60_000;
  const paused = await feed.read(['MOD','NVDA']);
  assert.equal(paused.status,'backoff');
  assert.equal(paused.events.length,2);
  assert.equal(paused.coverage.checked,0);
  assert.equal(calls.length,3);
  now += 19*60_000;
  assert.equal((await feed.read(['MOD','NVDA'])).status,'backoff');
  assert.equal(calls.length,3);
  now += 2*60_000;
  fail = false;
  assert.equal((await feed.read(['MOD','NVDA'])).status,'ready');
  assert.equal(calls.length,5);
});

test('one missing submission does not block other matches or miscount coverage', async () => {
  const calls = [];
  const fetch = url=>{
    calls.push(url);
    if (url.endsWith('company_tickers.json')) return makeJson(directory);
    if (url.endsWith('CIK0000000001.json')) return new Response('',{status:404});
    return makeJson(filings);
  };
  const feed = new SecCatalystFeed({userAgent:NAME,fetch,now:()=>END,sleep:async()=>{}});
  const result = await feed.read(['MOD','^VIX','NVDA']);
  assert.equal(calls.length,3);
  assert.equal(result.status,'partial');
  assert.equal(result.events.length,2);
  assert.deepEqual(result.coverage,{requested:3,matched:2,checked:1});
  assert.ok(result.events.every(event=>event.symbol==='NVDA'));
});

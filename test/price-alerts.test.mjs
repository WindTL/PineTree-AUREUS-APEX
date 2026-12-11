import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {smtpSettings} from '../lib/alert-mail.mjs';
import {createPriceAlertMonitor, priceAlertRule, readPriceAlerts, regularGain,
  removePriceAlert, savePriceAlert} from '../lib/price-alerts.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';

const TODAY = Date.parse('2026-12-03T19:30:00Z');
const TOMORROW = Date.parse('2026-12-04T19:30:00Z');
const nvda = {symbol:'NVDA',threshold:5};
function quote(price, now=TODAY, overrides={}) {
  return normalizeYahooQuote({
    symbol:'NVDA',quoteType:'EQUITY',currency:'USD',exchange:'NMS',regularMarketPrice:price,
    regularMarketPreviousClose:100,regularMarketTime:new Date(now-1000).toISOString(),...overrides
  },{now});
}

async function testDirectory(t) {
  const directory = await mkdtemp(join(tmpdir(),'apex-reminder-test-'));
  t.after(()=>rm(directory,{recursive:true,force:true}));
  return directory;
}

test('validates symbols, decimal percentage points and an exact threshold',()=>{
  assert.deepEqual(priceAlertRule(' nvda ', '5.25'),{symbol:'NVDA',threshold:5.25});
  for (const input of ['0','-1','1e2','Infinity','5%','1000.01']) assert.throws(()=>priceAlertRule('NVDA',input));
  for (const input of ['^VIX','BTC-USD','NVDA,VOO','../NVDA','USDCAD=X']) assert.throws(()=>priceAlertRule(input,5));
  assert.equal(regularGain(quote(105),nvda,TODAY),null);
  assert.equal(regularGain(quote(104.99),nvda,TODAY),null);
  assert.equal(regularGain(quote(105.01),nvda,TODAY).price,105.01);
});

test('rejects conflicting changes, missing closes, stale quotes, after-hours and FX',()=>{
  assert.equal(regularGain(quote(110,TODAY,{regularMarketChangePercent:40}),nvda,TODAY),null);
  assert.equal(regularGain(quote(110,TODAY,{regularMarketPreviousClose:null}),nvda,TODAY),null);
  assert.equal(regularGain(quote(110,TODAY,{regularMarketTime:'2026-12-03T17:25:00Z'}),nvda,TODAY),null);
  assert.equal(regularGain(quote(110,TODAY,{regularMarketTime:'2026-12-03T19:30:15Z'}),nvda,TODAY),null);
  const afterHours=normalizeYahooQuote({
    symbol:'NVDA',quoteType:'EQUITY',currency:'USD',exchange:'NMS',regularMarketPrice:100,
    regularMarketPreviousClose:100,regularMarketTime:'2026-12-03T21:00:00Z',
    postMarketPrice:119,postMarketTime:'2026-12-03T21:41:00Z'
  },{now:Date.parse('2026-12-03T21:42:00Z')});
  assert.equal(regularGain(afterHours,nvda,Date.parse('2026-12-03T21:42:00Z')),null);
  const delayed=regularGain(quote(110,TODAY,{regularMarketTime:'2026-12-03T19:15:00Z',exchangeDataDelayedBy:15}),nvda,TODAY);
  assert.equal(delayed.freshness,'DELAYED');
  const fx=quote(110,TODAY,{symbol:'USDCAD=X',quoteType:'CURRENCY'});
  assert.equal(regularGain(fx,{symbol:'USDCAD=X',threshold:5},TODAY),null);
});

test('saves and updates private rules by ticker, preserving unrelated rules',async t=>{
  const directory = await testDirectory(t);
  assert.deepEqual(await readPriceAlerts(directory),[]);
  await Promise.all([savePriceAlert(directory,nvda),savePriceAlert(directory,{symbol:'VFV.TO',threshold:3})]);
  await savePriceAlert(directory,{symbol:'NVDA',threshold:4});
  assert.deepEqual(await readPriceAlerts(directory),[{symbol:'NVDA',threshold:4},{symbol:'VFV.TO',threshold:3}]);
  await removePriceAlert(directory,'nvda');
  assert.deepEqual(await readPriceAlerts(directory),[{symbol:'VFV.TO',threshold:3}]);
});

test('shares concurrent work and sends at most once per symbol per trade date, even across monitors',async t=>{
  const directory = await testDirectory(t);
  await savePriceAlert(directory,nvda);
  const sent=[];
  let now=TODAY, price=105;
  const transport={directory,getQuotes:async list=>{
    assert.deepEqual(list,['NVDA']);
    return {quotes:{NVDA:quote(price,now)}};
  },send:async value=>sent.push(value),clock:()=>now};
  const monitor=createPriceAlertMonitor(transport);
  await monitor.scan();
  assert.equal(sent.length,0);
  price=106;
  const other=createPriceAlertMonitor(transport);
  const scan=monitor.scan();
  assert.equal(monitor.scan(),scan);
  await Promise.all([scan,other.scan()]);
  assert.equal(sent.length,1);
  assert.equal(sent[0].referencePrice,100);
  assert.equal(sent[0].tradingDate,'2026-12-03');
  assert.equal(sent[0].quoteTime,'2026-12-03T19:29:59.000Z');
  await createPriceAlertMonitor(transport).scan();
  assert.equal(sent.length,1);
  now=TOMORROW;
  await other.scan();
  assert.equal(sent.length,2);
});

test('removing a rule during a pending quote request takes effect before dispatch',async t=>{
  const directory = await testDirectory(t);
  await savePriceAlert(directory,nvda);
  let resolvePrice;
  let requestStarted;
  const started = new Promise(resolve=>{requestStarted=resolve});
  const monitor=createPriceAlertMonitor({directory,clock:()=>TODAY,
    getQuotes:()=>new Promise(resolve=>{resolvePrice=resolve;requestStarted();}),
    send:async()=>assert.fail('A deleted rule must not dispatch')});
  const running=monitor.scan();
  await started;
  await removePriceAlert(directory,'NVDA');
  resolvePrice({quotes:{NVDA:quote(112)}});
  await running;
});

test('keeps a failed or ambiguous delivery reserved without logging credentials',async t=>{
  const directory = await testDirectory(t);
  await savePriceAlert(directory,nvda);
  let attempts=0;
  const config={directory,clock:()=>TODAY,getQuotes:async()=>({quotes:{NVDA:quote(110)}}),
    send:async()=>{attempts++;throw Error('SMTP authentication failed: fixture-private');}};
  const monitor=createPriceAlertMonitor(config);
  await monitor.scan();
  assert.equal(monitor.status().needsReview,true);
  const restarted=createPriceAlertMonitor(config);
  await restarted.scan();
  assert.equal(restarted.status().needsReview,true);
  assert.equal(attempts,1);
  assert.doesNotMatch(JSON.stringify(restarted.status()),/fixture-private|NVDA|threshold/);
});

test('regular-session schedule makes zero requests on weekends and with no mail settings',async t=>{
  const directory = await testDirectory(t);
  await savePriceAlert(directory,nvda);
  const getQuotes=async()=>assert.fail('No quote request expected');
  const weekend=createPriceAlertMonitor({directory,clock:()=>Date.parse('2026-12-05T19:30:00Z'),getQuotes,send:async()=>{}});
  await weekend.scan();
  assert.equal(weekend.status().state,'MARKET_CLOSED');
  const disabled=createPriceAlertMonitor({directory,clock:()=>TODAY,getQuotes});
  await disabled.scan();
  assert.equal(disabled.status().state,'MAIL_NOT_CONFIGURED');
});

test('SMTP settings accept one mailbox and reject URL hosts or multiple recipients',()=>{
  assert.equal(smtpSettings({}),null);
  const env = {AUREUS_ALERT_SMTP_HOST:'smtp.example.com',AUREUS_ALERT_SMTP_USER:'sender@example.com',
    AUREUS_ALERT_SMTP_PASS:'local-app-password',AUREUS_ALERT_TO:'reader@example.com'};
  assert.equal(smtpSettings(env).port,587);
  assert.throws(()=>smtpSettings({...env,AUREUS_ALERT_SMTP_HOST:'https://smtp.example.com'}));
  assert.throws(()=>smtpSettings({...env,AUREUS_ALERT_TO:'reader@example.com,other@example.com'}));
  assert.throws(()=>smtpSettings({...env,AUREUS_ALERT_TO:'reader@example.com\nBcc:other@example.com'}));
  assert.throws(()=>smtpSettings({...env,AUREUS_ALERT_SMTP_PASS:''}));
});

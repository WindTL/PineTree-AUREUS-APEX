import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {decodePricing,selectNightTick} from '../night-stream.mjs';
import {rateLimitDelayMs,requestSignal,shouldOpenCircuit} from '../lib/yahoo-provider.mjs';
import {DEFAULT_GROUPS, GROUP_SCHEMA_VERSION} from '../web/terminal-settings.mjs';

const html=await readFile(new URL('../index.html',import.meta.url),'utf8'),bat=await readFile(new URL('../OPEN_AUREUS_APEX.bat',import.meta.url),'utf8');

test('default watchlist retains exactly 90 unique symbols',()=>{
 const match=html.match(/DEFAULT='([^']+)'\.split\(' '\)/);assert.ok(match);const symbols=match[1].split(' ');
 assert.equal(symbols.length,90);assert.equal(new Set(symbols).size,90);
});

test('group schema classifies every default symbol and supports overlapping themes',()=>{
 const match=html.match(/DEFAULT='([^']+)'\.split\(' '\)/);assert.ok(match);const symbols=match[1].split(' ');
 const assignments=Object.fromEntries(symbols.map(symbol=>[symbol,DEFAULT_GROUPS.filter(group=>group.symbols.includes(symbol)).map(group=>group.id)]));
 assert.equal(GROUP_SCHEMA_VERSION,2);
 assert.deepEqual(symbols.filter(symbol=>assignments[symbol].length===0),[]);
 assert.ok(assignments.TSLA.includes('consumer')&&assignments.TSLA.includes('autonomy')&&assignments.TSLA.includes('ai-platforms'));
 assert.ok(assignments['TSLA.TO'].includes('consumer')&&assignments['NVDA.TO'].includes('semiconductors'));
 assert.ok(assignments.CEV.includes('income')&&assignments.CBRS.includes('semiconductors')&&assignments.SPCX.includes('space'));
 assert.ok(symbols.filter(symbol=>assignments[symbol].length>1).length>=20);
});

test('all 13 required columns remain sortable and missing values sort last',()=>{
 const match=html.match(/const cols=\[([\s\S]*?)\];/);assert.ok(match);assert.equal((match[1].match(/\['/g)||[]).length,13);
 assert.match(html,/data-sort/);assert.match(html,/missing\(av\).*missing\(bv\)/s);
});

test('CSV, custom symbols, refresh and auto-refresh remain present',()=>{
 for(const id of ['csv','symbols','refresh','interval'])assert.match(html,new RegExp(`id="${id}"`));
 assert.match(html,/Symbol or Ticker header/);assert.match(html,/setInterval/);
});

test('Windows launcher updates safely, prevents duplicates, health-checks and starts locally',()=>{
 assert.match(bat,/git diff --quiet -- && git diff --cached --quiet --\r?\nif errorlevel 1 \(\r?\n[^\r\n]+\r?\n\s+goto startlocal/);
 assert.match(bat,/git pull --ff-only\r?\nif errorlevel 1 echo [^\r\n]+\r?\n\r?\n:startlocal/);
 assert.match(bat,/node -e/);assert.match(bat,/npm\.cmd install/);assert.match(bat,/npm\.cmd start/);assert.match(bat,/api\/health/);assert.match(bat,/127\.0\.0\.1:8787/);
});

test('unofficial stream rejects generic extended ticks without explicit BOATS venue',()=>{
 const eligible=new Set(['NVDA']),now=Date.parse('2026-11-30T07:00:00Z'),isNight=()=>true;
 assert.equal(selectNightTick({symbol:'NVDA',price:151,time:now,marketHours:3,currency:'USD'},eligible,isNight,now),null);
 const accepted=selectNightTick({symbol:'NVDA',price:151,time:now,exchange:'BOATS',currency:'USD'},eligible,isNight,now);assert.equal(accepted.venue,'BOATS');
});

test('protobuf decoder rejects malformed frames safely',()=>{assert.throws(()=>decodePricing(Uint8Array.from([0xff])),/Truncated|Invalid/);});

test('HTTP 429 policy respects Retry-After and exponential capped backoff',()=>{
 assert.equal(rateLimitDelayMs(1,'7'),7000);
 assert.equal(rateLimitDelayMs(1,null),120000);
 assert.equal(rateLimitDelayMs(99,null),960000);
});

test('provider circuit stays closed for transient failures and opens on the third',()=>{
 assert.equal(shouldOpenCircuit(1),false);assert.equal(shouldOpenCircuit(2),false);assert.equal(shouldOpenCircuit(3),true);
});

test('provider request timeout produces an abort signal',async()=>{
 // AbortSignal.timeout uses an unreferenced timer. Keep the test alive until
 // abort, with a bounded failure if the provider ever stops timing out.
 const signal=requestSignal(null,5);
 await new Promise((resolve,reject)=>{
  const deadline=setTimeout(()=>reject(Error('Provider signal did not abort')),2000);
  signal.addEventListener('abort',()=>{clearTimeout(deadline);resolve();},{once:true});
 });
 assert.equal(signal.aborted,true);
 assert.equal(signal.reason.name,'TimeoutError');
});

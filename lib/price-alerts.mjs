import {randomUUID} from 'node:crypto';
import {mkdir, readFile, readdir, rename, rm, writeFile} from 'node:fs/promises';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {freshness, quoteChange} from './market-intelligence.mjs';
import {dateKey, expectedReferenceDay, marketProfile, sessionAtNow} from './market-time.mjs';

const MAX_RULES = 20;
const INTERVAL_MS = 60_000;
const SEVEN_DAYS = 7 * 86_400_000;
const SYMBOL = /^[A-Z0-9](?:[A-Z0-9.-]{0,18}[A-Z0-9])?$/;
const DELIVERY_FILE = /^symbol-[A-Z0-9.-]{1,20}-(\d{4}-\d{2}-\d{2})\.json$/;
const FRESH = ['RECENT', 'REALTIME', 'DELAYED'];

export function priceAlertDirectory(env = process.env) {
  return join(env.LOCALAPPDATA || homedir(), 'AUREUS APEX', 'price-alerts');
}

export function priceAlertRule(ticker, input) {
  const symbol = typeof ticker === 'string' ? ticker.trim().toUpperCase() : '';
  if (!SYMBOL.test(symbol) || symbol.endsWith('-USD')) throw Error('Use a US or Canadian equity/ETF symbol, such as NVDA or VFV.TO.');
  const value = String(input ?? '').trim();
  const threshold = Number(value);
  if (!/^\d{1,4}(?:\.\d{1,4})?$/.test(value) || threshold < .01 || threshold > 1000) {
    throw Error('Enter a percentage between 0.01 and 1000, without a % sign.');
  }
  return {symbol, threshold};
}

async function writeJson(path, value) {
  const temporary = path + '.' + randomUUID() + '.tmp';
  try {
    await writeFile(temporary, JSON.stringify(value, null, 2)+'\n', {mode:0o600, flag:'wx'});
    await rename(temporary, path);
  } finally {
    await rm(temporary, {force:true});
  }
}

async function readJson(path, fallback) {
  try {
    return JSON.parse(await readFile(path, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return fallback;
    throw error;
  }
}

export async function readPriceAlerts(directory) {
  const rulesDirectory = join(directory,'rules');
  let files;
  try {
    files = await readdir(rulesDirectory, {withFileTypes:true});
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
  const names = files.filter(file=>file.isFile() && file.name.endsWith('.json')).map(file=>file.name).sort();
  if (names.length > MAX_RULES) throw Error('The reminder limit is '+MAX_RULES+' symbols.');
  const rules = await Promise.all(names.map(async name=>{
    // Each symbol has its own atomic file, so updating one rule leaves other rules intact.
    const rule = await readJson(join(rulesDirectory,name), null);
    if (!rule) return null;
    const verified = priceAlertRule(rule.symbol,rule.threshold);
    if (name !== 'symbol-'+verified.symbol+'.json') throw Error('The reminder symbol does not match its file name.');
    return verified;
  }));
  return rules.filter(Boolean);
}

export async function savePriceAlert(directory, rule) {
  const entry = priceAlertRule(rule.symbol,rule.threshold);
  const existing = await readPriceAlerts(directory);
  if (existing.length >= MAX_RULES && !existing.some(item=>item.symbol===entry.symbol)) throw Error('The reminder limit is '+MAX_RULES+' symbols.');
  await mkdir(join(directory,'rules'),{recursive:true});
  await writeJson(join(directory,'rules','symbol-'+entry.symbol+'.json'),entry);
  return entry;
}

export async function removePriceAlert(directory, symbol) {
  const rule = priceAlertRule(symbol,1);
  await rm(join(directory,'rules','symbol-'+rule.symbol+'.json'),{force:true});
}

function marketMayBeRegular(symbol, now) {
  const canadian = /\.(TO|V)$/.test(symbol);
  const profile = marketProfile({symbol,quoteType:'EQUITY',currency:canadian?'CAD':'USD',exchange:canadian?'TOR':'NMS'});
  return sessionAtNow(profile,now)==='REGULAR';
}

export function regularGain(quote, rule, now) {
  const profile = quote?.profile;
  const point = quote?.regular;
  if (quote?.symbol !== rule.symbol || !['US_EQUITY','CA_EQUITY'].includes(profile?.kind)
    || !['EQUITY','ETF'].includes(quote.quoteType) || point?.session !== 'REGULAR'
    || point.validationStatus !== 'VALID' || point.referenceType !== 'PREVIOUS_REGULAR_CLOSE_PROVIDER'
    || !FRESH.includes(freshness(quote,point,now))) return null;
  const observedAt = Date.parse(point.quoteTimestamp);
  const referenceAt = Date.parse(point.referenceTimestamp);
  if (observedAt > now || !Number.isFinite(referenceAt)
    || dateKey(referenceAt,profile.zone) !== expectedReferenceDay(observedAt,profile,'REGULAR')) return null;
  const change = quoteChange(point);
  // Suppress rounding noise at exact thresholds, for example 105/100 at 5%.
  if (change === null || change-rule.threshold <= 1e-8) return null;
  return {symbol:rule.symbol,threshold:rule.threshold,change,price:point.price,currency:point.currency,
    session:point.session,tradingDate:point.tradingDate,quoteTime:point.quoteTimestamp,
    referencePrice:point.referencePrice,referenceTime:point.referenceTimestamp,
    freshness:freshness(quote,point,now),source:point.source};
}

async function readLog(directory, now) {
  await mkdir(directory,{recursive:true});
  const files = await readdir(directory,{withFileTypes:true});
  const current = [];
  for (const file of files) {
    const match = file.isFile() && file.name.match(DELIVERY_FILE);
    if (!match) continue;
    const path = join(directory,file.name);
    if (now-Date.parse(match[1]) > SEVEN_DAYS) {
      await rm(path,{force:true});
      continue;
    }
    // A written marker reserves the trading day even if the process stopped during SMTP delivery.
    const entry = await readJson(path,null);
    if (entry && file.name==='symbol-'+entry.symbol+'-'+entry.tradingDate+'.json' && Number.isFinite(entry.attemptedAt)) current.push(entry);
  }
  return current;
}

export function createPriceAlertMonitor({directory, getQuotes, send, unavailableState = 'MAIL_NOT_CONFIGURED', clock = Date.now}) {
  const status = {state:send?'WAITING':unavailableState,lastScan:null,lastSent:null,needsReview:false};
  let timer, started = false, active;
  const ledger = join(directory,'delivery');

  async function evaluate() {
    const rules = await readPriceAlerts(directory);
    const eligible = rules.filter(rule=>marketMayBeRegular(rule.symbol,clock()));
    if (!eligible.length) {
      status.state = rules.length?'MARKET_CLOSED':'NO_RULES';
      return;
    }
    const entries = await readLog(ledger,clock());
    status.lastSent = entries.reduce((latest,entry)=>entry.status==='sent' && entry.sentAt>latest ? entry.sentAt:latest, status.lastSent);
    status.needsReview = entries.some(entry=>entry.status==='pending'||entry.status==='uncertain');
    status.state = 'WATCHING';
    const alreadyAttempted = (rule, time)=>entries.some(entry=>entry.symbol===rule.symbol &&
      entry.tradingDate===dateKey(time,'America/New_York'));
    const waiting = eligible.filter(rule=>!alreadyAttempted(rule,clock()));
    if (!waiting.length) return;
    const symbols = waiting.map(rule=>rule.symbol);
    let quotes;
    try {
      ({quotes} = await getQuotes(symbols));
    } catch {
      status.state = 'QUOTES_UNAVAILABLE';
      return;
    }
    status.lastScan = clock();
    if (!symbols.some(symbol=>quotes?.[symbol]?.regular)) status.state = 'QUOTES_UNAVAILABLE';
    // A rule can be removed or edited while the provider request is in flight.
    const current = await readPriceAlerts(directory);
    for (const rule of current) {
      if (!symbols.includes(rule.symbol) || alreadyAttempted(rule,clock())) continue;
      const alert = regularGain(quotes?.[rule.symbol], rule, clock());
      if (!alert) continue;
      const entry = {symbol:alert.symbol,threshold:alert.threshold,tradingDate:alert.tradingDate,attemptedAt:clock(),status:'pending'};
      const marker = join(ledger,'symbol-'+entry.symbol+'-'+entry.tradingDate+'.json');
      try {
        await writeFile(marker,JSON.stringify(entry),{mode:0o600,flag:'wx'});
      } catch (error) {
        if (error.code === 'EEXIST') continue;
        throw error;
      }
      try {
        await send(alert);
        entry.status = 'sent';
        entry.sentAt = clock();
        status.lastSent = entry.sentAt;
      } catch {
        entry.status = 'uncertain';
        status.needsReview = true;
      }
      await writeJson(marker,entry);
    }
  }

  function scan() {
    if (!send) return Promise.resolve();
    if (!active) {
      active = evaluate().catch(()=>{status.state='STORAGE_ERROR';}).finally(()=>{active=null;});
    }
    return active;
  }

  function schedule() {
    if (!started) return;
    timer = setTimeout(async()=>{
      await scan();
      schedule();
    },INTERVAL_MS);
    timer.unref();
  }

  return {
    scan,
    status:()=>({...status}),
    start(){
      if (started || !send) return;
      started=true;
      void scan().then(schedule);
    },
    stop(){
      started=false;
      clearTimeout(timer);
    }
  };
}

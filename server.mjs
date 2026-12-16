import {createServer} from 'node:http';
import {createEconomicCalendar} from './lib/economic-calendar.mjs';
import {comparisonSeries} from './lib/stock-comparison.mjs';
import {volumeWindow} from './lib/anomaly-radar.mjs';
import {closedBars} from './lib/move-context.mjs';
import {createTapeReader} from './lib/trade-tape.mjs';
import {readDashboardAsset} from './lib/dashboard-assets.mjs';
import {AlpacaProvider} from './lib/alpaca-provider.mjs';
import {classifySession,marketProfile,expectedReferenceDay,dateKey,previousTradingDay} from './lib/market-time.mjs';
import {diagnosticsRow,mergeQuoteSnapshots,normalizeYahooQuote,chartFallbackCandidates} from './lib/unified-price-engine.mjs';
import {YahooProvider} from './lib/yahoo-provider.mjs';
import {createNightStream} from './night-stream.mjs';
import {buildMarketSnapshot,snapshotFilename} from './lib/market-snapshot.mjs';
import {terminalSymbols} from './lib/terminal-session.mjs';
import {createAlertMailer,smtpSettings} from './lib/alert-mail.mjs';
import {createPriceAlertMonitor,priceAlertDirectory} from './lib/price-alerts.mjs';
import {SecCatalystFeed} from './lib/sec-catalyst-feed.mjs';
import {closedDailyHistory} from './lib/watchlist-pullbacks.mjs';

const VERSION='3.3.0',host='127.0.0.1',requestedPort=Number(process.env.AUREUS_PORT||8787),port=Number.isInteger(requestedPort)&&requestedPort>=1024&&requestedPort<=65535?requestedPort:8787,CACHE_MS=25000,MAX_SYMBOLS=100;
const yahoo=new YahooProvider(),alpaca=new AlpacaProvider(),cache=new Map(),detailCache=new Map(),jobs=new Map(),chartAttempts=new Map();
const secCatalysts=new SecCatalystFeed({userAgent:process.env.AUREUS_SEC_USER_AGENT});
const readTape=createTapeReader(alpaca);
let refreshQueue=Promise.resolve(),chartPauseUntil=0;
function queuedRefresh(symbols){const task=refreshQueue.then(()=>refreshQuotes(symbols));refreshQueue=task.catch(()=>{});return task;}
const usProfile=marketProfile({symbol:'AAPL',quoteType:'EQUITY',market:'us_market',exchange:'NMS',currency:'USD'});
const isCurrentNight=(time,now)=>classifySession(time,usProfile)==='OVERNIGHT'&&classifySession(now,usProfile)==='OVERNIGHT';
const nightStream=createNightStream(isCurrentNight,{enabled:process.env.AUREUS_ENABLE_UNOFFICIAL_STREAM==='1'});
const number=n=>typeof n==='number'&&Number.isFinite(n);
const iso=t=>{if(t==null)return null;const d=new Date(typeof t==='number'&&t<1e12?t*1000:t);return Number.isFinite(+d)?d.toISOString():null;};

function symbolsFrom(url){return [...new Set((url.searchParams.get('symbols')||'').toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)))].slice(0,MAX_SYMBOLS);}
function once(key,fn){if(jobs.has(key))return jobs.get(key);const job=Promise.resolve().then(fn).finally(()=>jobs.delete(key));jobs.set(key,job);return job;}
function currentStreamCandidates(symbol){const p=nightStream.point(symbol);return p?[p]:[];}
function safeWarning(value){
 return String(value).replace(/https?:\/\/[^\s"']+/gi,'[provider URL]')
  .replace(/\b(crumb|cookies?|authorization|api[_-]?key|secret)\s*[:=]\s*[^\s,;]+/gi,'$1=[redacted]').slice(0,1500);
}
function pauseChartOnLimit(error){
 if(/429|too many requests/i.test(String(error.message)))chartPauseUntil=Math.max(chartPauseUntil,Date.now()+30*60000);
}

async function refreshQuotes(symbols){
 const now=Date.now(),missing=symbols.filter(s=>!cache.has(s)||now-cache.get(s).fetchedAt>CACHE_MS),warnings=[];
 if(missing.length){
  const collected=await yahoo.collect(missing);warnings.push(...collected.errors);
  const rawMap=collected.quotes,eligible=[...rawMap].filter(([,raw])=>marketProfile(raw).supportsOvernight).map(([s])=>s);
  nightStream.watch(eligible);
  const optional=await alpaca.collect(missing,rawMap);if(optional.warning)warnings.push(optional.warning);
  const fallback=new Map(),needsRecovery=[];
  for(const symbol of missing){
   const raw=rawMap.get(symbol);if(!raw)continue;
   const q=normalizeYahooQuote(raw,{now:Date.now()}),old=cache.get(symbol)?.quote;
   const merged=mergeQuoteSnapshots(old,q,Date.now()),p=merged.profile;
   const refDay=merged.latest?expectedReferenceDay(merged.latest.quoteTimestamp,p,merged.latest.session):null;
   const missingRegular=['US_EQUITY','CA_EQUITY','INDEX'].includes(p.kind)&&(!merged.regular||(refDay&&['PRE_MARKET','AFTER_HOURS','OVERNIGHT'].includes(merged.latest?.session)&&dateKey(merged.regular.quoteTimestamp,p.zone)!==refDay));
   if(!merged.latest||missingRegular)needsRecovery.push(symbol);
  }
  // Limit repair requests, honour the Yahoo circuit/rate-limit, and rotate fairly.
  const chosen=needsRecovery.filter(s=>!chartAttempts.has(s)||Date.now()-chartAttempts.get(s)>300000).sort((a,b)=>(chartAttempts.get(a)||0)-(chartAttempts.get(b)||0)).slice(0,6);
  for(const symbol of chosen){
   if(!yahoo.available()||Date.now()<chartPauseUntil)break;
   chartAttempts.set(symbol,Date.now());
   try{
    const chart=await yahoo.chart(symbol,{period1:new Date(Date.now()-7*86400000),interval:'5m',includePrePost:false});
    const candidates=chartFallbackCandidates(rawMap.get(symbol),chart,Date.now());
    fallback.set(symbol,candidates);
   }catch(e){const message=String(e.message).slice(0,120);warnings.push('Chart recovery '+symbol+': '+message);if(/429|too many requests/i.test(message)){chartPauseUntil=Date.now()+30*60000;break;}}
  }
  for(const [s,t] of chartAttempts)if(Date.now()-t>86400000)chartAttempts.delete(s);
  for(const symbol of missing){
   const raw=rawMap.get(symbol);if(!raw)continue;
   const extra=[...(optional.candidates.get(symbol)||[]),...currentStreamCandidates(symbol),...(fallback.get(symbol)||[])];
   const observedAt=Date.now(),quote=normalizeYahooQuote(raw,{now:observedAt,fetchedTimestamp:observedAt,extraCandidates:extra}),old=cache.get(symbol)?.quote;
   cache.set(symbol,{quote:mergeQuoteSnapshots(old,quote,observedAt),fetchedAt:observedAt});
  }
  for(const symbol of missing.filter(s=>!rawMap.has(s)))if(!cache.has(symbol)){const quote=normalizeYahooQuote({symbol},{now,fetchedTimestamp:now,providerUnavailable:true});cache.set(symbol,{quote,fetchedAt:now});}
 }
 const quotes=Object.fromEntries(symbols.map(s=>{const q=cache.get(s)?.quote;return [s,q?mergeQuoteSnapshots(null,q,Date.now()):null]}).filter(([,q])=>q));
 for(const [symbol,entry] of cache)if(now-entry.fetchedAt>7*86400000)cache.delete(symbol);
 if(cache.size>300)for(const [symbol] of [...cache].sort((a,b)=>a[1].fetchedAt-b[1].fetchedAt).slice(0,cache.size-300))cache.delete(symbol);
 const rows=Object.values(quotes),latest=rows.filter(q=>q.latest),current=rows.filter(q=>q.latest&&['RECENT','REALTIME','DELAYED'].includes(q.currentSessionStatus));
 const health=yahoo.status();
 return {version:VERSION,fetchedAt:new Date().toISOString(),displayTimestamp:new Date().toISOString(),quotes,warning:[...new Set(warnings.filter(Boolean).map(safeWarning))].join(' · '),coverage:{requested:symbols.length,returned:latest.length,currentSession:current.length},provider:{status:health.status,paused:Boolean(health.pauseUntil),chartPaused:Date.now()<chartPauseUntil,averageResponseTimeMs:health.averageResponseTimeMs},priceAlerts:priceAlerts.status(),stream:nightStream.status(),overnight:{active:classifySession(now,usProfile)==='OVERNIGHT',eligible:rows.filter(q=>q.usOvernightEligible).length,observed:rows.filter(q=>q.currentSession==='OVERNIGHT'&&q.latest?.session==='OVERNIGHT'&&['RECENT','REALTIME','DELAYED'].includes(q.currentSessionStatus)).length}};
}

function chartSeries(result,symbol){
 const currency=cache.get(symbol)?.quote?.latest?.currency;
 if((result.meta?.symbol && result.meta.symbol!==symbol) ||
    (currency && result.meta?.currency && result.meta.currency!==currency))return null;
 const rows=(result.quotes||[]).map(q=>({time:iso(q.date),price:q.close})).filter(q=>q.time&&Date.parse(q.time)<=Date.now()&&number(q.price)&&q.price>0).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));if(!rows.length)return null;
 let zone=result.meta?.exchangeTimezoneName||'America/New_York',df;try{df=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});}catch{df=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});}
 const day=df.format(new Date(rows.at(-1).time)),last=rows.filter(q=>df.format(new Date(q.time))===day);if(last.length<2)return null;
 return {sessions:closedBars(result,symbol,Date.now()),tapeConfigured:alpaca.status().configured,
  volumeWindow:volumeWindow(result,cache.get(symbol)?.quote,Date.now()),points:last.map(q=>q.price),start:last[0].time,end:last.at(-1).time,trend:(last.at(-1).price/last[0].price-1)*100};
}

async function getDetail(symbol,chartOnly=false){
 if(!chartOnly && jobs.has('spark:'+symbol))await jobs.get('spark:'+symbol);
 const old=detailCache.get(symbol),now=Date.now();let value=old?.value||{},chartAt=old?.chartAt||0,divAt=old?.divAt||0;
 if(!yahoo.available(now)||now<chartPauseUntil)return {...value,chartError:'Chart service is paused'};
 if(now-chartAt>300000){
  try{
   const stock=['US_EQUITY','CA_EQUITY'].includes(cache.get(symbol)?.quote?.profile?.kind);
   const chart=await yahoo.chart(symbol,{period1:new Date(now-(stock?16:7)*86400000),interval:'5m',includePrePost:false,events:'split'});
   value={...value,chart:chartSeries(chart,symbol),chartError:null};
  }catch(error){pauseChartOnLimit(error);value={...value,chartError:'Chart unavailable'};}
  chartAt=now;
 }
 if(!chartOnly&&now-divAt>86400000&&Date.now()>=chartPauseUntil&&yahoo.available()){
  try{const q=cache.get(symbol)?.quote;if(q?.currency==='PTS'||symbol.endsWith('=X')||symbol.endsWith('-USD'))value={...value,divShare:null,divExDate:null};
   else{const d=await yahoo.chart(symbol,{period1:new Date(now-366*86400000),interval:'1d',includePrePost:false,events:'div'}),raw=d.events?.dividends||[],divs=(Array.isArray(raw)?raw:Object.values(raw)).map(x=>({amount:x.amount,time:iso(x.date)})).filter(x=>number(x.amount)&&x.amount>=0&&x.time&&Date.parse(x.time)<=now).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));value={...value,divShare:divs[0]?.amount??null,divExDate:divs[0]?.time??null,divError:null};}
  }catch(error){pauseChartOnLimit(error);value={...value,divError:'Distribution unavailable'};}divAt=now;
 }
 detailCache.delete(symbol);
 detailCache.set(symbol,{value,chartAt,divAt});
 if(detailCache.size>240)detailCache.delete(detailCache.keys().next().value);
 return value;
}

async function getDetails(symbols){const details={};for(let i=0;i<symbols.length;i+=2)await Promise.all(symbols.slice(i,i+2).map(async s=>{details[s]=await once('detail:'+s,()=>getDetail(s));}));return {details};}

const chartRanges = {COMPARE:[1855,'1d'],'5D':[7,'30m'],'1M':[31,'1d'],'3M':[93,'1d'],'6M':[186,'1d'],'1Y':[366,'1d'],'5Y':[null,'1wk']};
const calendar=createEconomicCalendar();
const fundamentalsCache=new Map();
function fundamentals(symbol){
 return once('fundamentals:'+symbol,async()=>{
  const now=Date.now(),entry=fundamentalsCache.get(symbol);
  if(entry && now<entry.until)return entry.value;
  if(!yahoo.available(now) || now<chartPauseUntil)return {data:null,reason:'行情服務暫停'};
  let value;
  try{
   const data=await yahoo.comparisonFundamentals(symbol);
   value={data,reason:data?null:'供應商未提供可核對的個股基本面'};
  }catch(error){
   pauseChartOnLimit(error);
   value={data:null,reason:Date.now()<chartPauseUntil?'行情服務暫停':'基本面暫時無法取得'};
  }
  fundamentalsCache.delete(symbol);
  fundamentalsCache.set(symbol,{value,until:now+(value.data?1800000:60000)});
  if(fundamentalsCache.size>120)fundamentalsCache.delete(fundamentalsCache.keys().next().value);
  return value;
 });
}
const historyCache = new Map();
let historyBusy = false;

function yearToDateChart(rows,splitTimes,profile,now,currency) {
 const yearStart = dateKey(now,profile.zone).slice(0,4)+'-01-01';
 const priorClose = previousTradingDay(yearStart,profile);
 const dated = rows.map(row=>({...row,date:dateKey(row.time,profile.zone)}));
 const currentYear = dated.filter(row=>row.date>=yearStart);
 if(!currentYear.length) return null;
 const baseline = dated.findLast(row=>row.date===priorClose);
 const series = baseline ? [baseline,...currentYear] : currentYear;
 if(series.length<2) return null;
 const last = series.at(-1);
 const splitInPeriod = splitTimes.some(time=>{
  const date = dateKey(time,profile.zone);
  return date>=yearStart && date<=last.date;
 });
 const trendReason = !baseline?'MISSING_YEAR_BASE':splitInPeriod?'SPLIT_IN_PERIOD':null;
 return {points:series.map(row=>row.price),start:series[0].time,end:last.time,currency,
  trend:trendReason?null:(last.price/baseline.price-1)*100,trendReason};
}

function rememberHistory(key,time,chart){
 historyCache.delete(key);
 historyCache.set(key,{time,chart});
 if(historyCache.size>120)historyCache.delete(historyCache.keys().next().value);
}

async function getHistory(symbol, range) {
 const key = symbol+':'+range, now = Date.now(), cached = historyCache.get(key);
 if(cached && now-cached.time < 300000) return cached.chart;
 if(!yahoo.available(now) || now < chartPauseUntil) throw Error('Chart service paused. Retry later.');
 if(historyBusy) throw Error('Chart service busy. Retry later.');
 historyBusy = true;
 try {
  const [days,interval] = chartRanges[range];
  const period1 = new Date(now);
  if (range==='5Y') period1.setUTCFullYear(period1.getUTCFullYear()-5);
  else period1.setTime(now-(days+(range==='1Y'?14:0))*86400000);
  const value = await yahoo.chart(symbol,{period1,interval,includePrePost:false,
   ...(range==='1Y'?{events:'split'}:{})});
  if(range==='COMPARE'){
   const series=comparisonSeries(symbol,value,now);
   if(value.meta.instrumentType==='EQUITY'){
    const result=await fundamentals(symbol);
    series.fundamentals=result.data;
    series.fundamentalsReason=result.reason;
   }
   rememberHistory(key,now,series);
   return series;
  }
  const quote = cache.get(symbol)?.quote?.latest;
  if(value.meta?.symbol && value.meta.symbol!==symbol || quote?.currency && value.meta?.currency && quote.currency!==value.meta.currency) throw Error('Chart identity mismatch.');
  let rows = (value.quotes || []).map(q=>({time:iso(q.date),price:q.close,
   volume:Number.isSafeInteger(q.volume)&&q.volume>=0?q.volume:null,
   low:number(q.low)&&q.low>0&&q.low<=q.close?q.low:null,high:number(q.high)&&q.high>=q.close?q.high:null}))
   .filter(q=>q.time && Date.parse(q.time)<=now && number(q.price) && q.price>0).sort((a,b)=>a.time.localeCompare(b.time));
  if(range==='5D') {
   const zone=cache.get(symbol)?.quote?.profile?.zone || 'America/New_York';
   const dates=[...new Set(rows.map(q=>dateKey(q.time,zone)))].slice(-5);
   rows=rows.filter(q=>dates.includes(dateKey(q.time,zone)));
  }
  const visible = range==='1Y' ? rows.filter(row=>Date.parse(row.time)>=now-days*86400000) : rows;
  const chart = visible.length>=2 ? {points:visible.map(q=>q.price),start:visible[0].time,end:visible.at(-1).time,
   trend:(visible.at(-1).price/visible[0].price-1)*100, currency:value.meta?.currency ?? null} : null;
  if(chart && range==='1Y'){
   const profile=cache.get(symbol)?.quote?.profile || marketProfile({...value.meta,symbol});
   const splitTimes=Object.values(value.events?.splits || {}).map(split=>iso(split.date)).filter(Boolean);
   Object.assign(chart,closedDailyHistory(rows,splitTimes,profile.zone,now),{
    symbol:value.meta?.symbol??null,
    volumeHistoryVerified:Boolean(value.meta?.symbol===symbol && value.meta.currency &&
      splitTimes.length===Object.values(value.events?.splits||{}).length),
    ytd:yearToDateChart(rows,splitTimes,profile,now,chart.currency)
   });
  }
  rememberHistory(key,now,chart);
  return chart;
 } catch(error) {
  pauseChartOnLimit(error);
  throw error;
 } finally { historyBusy = false; }
}

function diagnostics(symbols){
 const quotes=Object.fromEntries(symbols.map(s=>[s,cache.get(s)?.quote]).filter(([,q])=>q)),rows=Object.values(quotes),stream=nightStream.status(),yh=yahoo.status(),ah=alpaca.status();
 const rejected=rows.reduce((n,q)=>n+(q.diagnostics?.rejectedCandidates?.length||0),0),mismatches=rows.filter(q=>(q.diagnostics?.anomalies||[]).some(x=>x.includes('MISMATCH'))).length;
 return {version:VERSION,generatedAt:new Date().toISOString(),summary:{apiConnectivity:yh.status,providerStatus:{yahoo:yh.status,alpaca:ah.status},lastSuccessfulRequest:yh.lastSuccessfulRequest,lastActualQuoteTimestamp:yh.lastActualQuoteTimestamp,symbolsRequested:symbols.length,symbolsReturned:rows.filter(q=>q.latest).length,currentSessionQuotes:rows.filter(q=>q.latest?.session===q.currentSession).length,regularSessionCoverage:rows.filter(q=>q.regular).length,extendedHoursCoverage:rows.filter(q=>q.pre||q.post).length,overnightCoverage:rows.filter(q=>q.overnight).length,staleQuotes:rows.filter(q=>q.latest?.freshnessStatus==='STALE').length,missingQuotes:rows.filter(q=>!q.latest).length,rateLimitStatus:yh.pauseUntil?'PAUSED':'OK',webSocketStatus:stream.state,webSocketReceivedMessages:stream.frames,webSocketAcceptedQuotes:stream.accepted,rejectedQuotes:rejected,averageResponseTimeMs:yh.averageResponseTimeMs,referencePriceMismatches:mismatches},providers:{yahoo:yh,alpaca:ah,yahooStream:stream},symbols:Object.fromEntries(Object.entries(quotes).map(([s,q])=>[s,{selected:diagnosticsRow(q),...q.diagnostics,currentSession:q.currentSession,currentSessionStatus:q.currentSessionStatus}]))};
}

function csv(value){
 const rows=Object.values(value.symbols).map(x=>x.selected),headers=['symbol','price','changePercent','regularPrice','regularChangePercent','previousClose','referencePrice','quoteTimestamp','session','source','sourceField','freshnessStatus','validationStatus','anomalies'];
 const cell=v=>{let s=v==null?'':String(v);if(/^[=+@-]/.test(s))s=`'${s}`;return `"${s.replaceAll('"','""')}"`;};return [headers.join(','),...rows.map(r=>headers.map(h=>cell(r[h])).join(','))].join('\r\n');
}

function sendJson(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value,null,status>=400?0:2));}

let mailer, unavailableState;
try {
 const smtp=smtpSettings(process.env);
 if(smtp)mailer=await createAlertMailer(smtp);
} catch {
 unavailableState='MAIL_CONFIG_INVALID';
}
const priceAlerts=createPriceAlertMonitor({
 directory:priceAlertDirectory(),
 getQuotes:list=>once('/api/quotes:'+list.join(','),()=>queuedRefresh(list)),
 send:mailer?.send,
 unavailableState
});

const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
 if(req.method!=='GET'||!req.headers.host||![`${host}:${port}`,`localhost:${port}`].includes(req.headers.host)){res.writeHead(403);return res.end('Forbidden');}
 const u=new URL(req.url,`http://${host}:${port}`);
 if(!u.pathname.startsWith('/api/')){
  try{
   const asset=await readDashboardAsset(u.pathname);
   if(!asset){res.writeHead(404);return res.end('Not found');}
   res.writeHead(200,asset.headers);
   return res.end(asset.body);
  }catch{
   res.writeHead(503);return res.end('Dashboard file unavailable. Reload to retry.');
  }
 }
 if(u.pathname==='/api/health')return sendJson(res,200,{status:'ok',version:VERSION,providers:{yahoo:yahoo.status(),alpaca:alpaca.status()},cacheEntries:cache.size});
 if(u.pathname==='/api/sparklines'){
  const list=symbolsFrom(u);
  if(!list.length||list.length>3)return sendJson(res,400,{error:'Supply 1–3 symbols'});
  const charts={};
  for(const symbol of list){
   const detail=await (jobs.get('detail:'+symbol) || once('spark:'+symbol,()=>getDetail(symbol,true)));
   charts[symbol]=detail.chartError?null:detail.chart??null;
  }
  return sendJson(res,200,{charts,paused:!yahoo.available()||Date.now()<chartPauseUntil});
 }
 if(u.pathname==='/api/economic-calendar')return sendJson(res,200,await once('economic-calendar',calendar));
 if(u.pathname==='/api/trade-tape'){
  const list=symbolsFrom(u);
  if(req.headers['sec-fetch-site']!=='same-origin' || list.length!==1)return sendJson(res,403,{error:'Local dashboard only'});
  const symbol=list[0],start=Number(u.searchParams.get('start'));
  return sendJson(res,200,await readTape(symbol,cache.get(symbol)?.quote,start));
 }
 if(u.pathname==='/api/fundamentals'){
  const list=symbolsFrom(u);
  if(list.length!==1 || !/^[A-Z0-9][A-Z0-9.-]*$/.test(list[0]) || list[0].endsWith('-USD'))
   return sendJson(res,400,{error:'Supply one equity symbol'});
  const symbol=list[0];
  if(cache.get(symbol)?.quote?.quoteType==='ETF')return sendJson(res,200,{data:null,reason:'ETF 不適用個股指標'});
  return sendJson(res,200,await fundamentals(symbol));
 }
 if(u.pathname==='/api/catalysts'){
  const result=await secCatalysts.read(symbolsFrom(u));
  return sendJson(res,200,result);
 }
 if(u.pathname==='/api/price-alerts/status')return sendJson(res,200,priceAlerts.status());
 const allowed=['/api/quotes','/api/details','/api/history','/api/diagnostics','/api/diagnostics.csv','/api/export/market-prices.json'];if(!allowed.includes(u.pathname)){res.writeHead(404);return res.end('Not found');}
 let symbols=symbolsFrom(u);if(!symbols.length)return sendJson(res,400,{error:'No valid symbols'});
 if (u.searchParams.get('references')==='1' && ['/api/quotes','/api/export/market-prices.json'].includes(u.pathname)) symbols=terminalSymbols(symbols);
 try{
  if (u.pathname==='/api/history') {
   const range=u.searchParams.get('range'), symbol=symbols[0];
   if (symbols.length!==1 || !Object.hasOwn(chartRanges,range)) return sendJson(res,400,{error:'One symbol and a supported chart range are required'});
   const chart=await once('history:'+symbol+':'+range,()=>getHistory(symbol,range));
   return sendJson(res,200,{symbol,range,chart});
  }
  if(u.pathname==='/api/export/market-prices.json'){
   const requestStarted=Date.now();
   const result=await once('/api/quotes:'+symbols.join(','),()=>queuedRefresh(symbols));
   const now=Date.now(),snapshot=buildMarketSnapshot(symbols,result,{requestStarted,now});
   res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Content-Disposition':'attachment; filename="'+snapshotFilename(now)+'"'});
   return res.end(JSON.stringify(snapshot,null,2));
  }
  if(u.pathname==='/api/diagnostics'||u.pathname==='/api/diagnostics.csv'){
   const value=diagnostics(symbols);if(u.pathname.endsWith('.csv')){res.writeHead(200,{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="aureus-diagnostics.csv"'});return res.end(csv(value));}return sendJson(res,200,value);
  }
  const key=`${u.pathname}:${symbols.join(',')}`,result=await once(key,()=>u.pathname==='/api/details'?getDetails(symbols.slice(0,12)):queuedRefresh(symbols));return sendJson(res,200,result);
 }catch(error){return sendJson(res,502,{error:'Quote service unavailable',detail:safeWarning(error.message).slice(0,180)});}
});

server.once('close',()=>priceAlerts.stop());
server.listen(port,host,()=>{
 console.log(`AUREUS APEX v${VERSION}: http://${host}:${port}`);
 priceAlerts.start();
});

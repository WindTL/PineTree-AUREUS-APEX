import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import YahooFinance from 'yahoo-finance2';
import {createNightStream} from './night-stream.mjs';
// Yahoo's own quote page requests overnightPrice=true. Keep the library's existing
// authentication/cookie handling and change only the quote URL, never other hosts.
const rawExtended=new Map(),rawSummary=new Map(),quoteDiagnostics=new Map();
let quoteRequests=0,summaryRequests=0,summaryCursor=0,summaryPauseUntil=0,batchPauseUntil=0,lastQuoteStatus=null,lastQuoteFields=null;
const summaryAttempts=new Map();
const extendedFields=['overnightMarketPrice','overnightMarketTime','overnightMarketChangePercent','postMarketPrice','postMarketTime','postMarketChangePercent','preMarketPrice','preMarketTime','preMarketChangePercent','extendedMarketPrice','extendedMarketTime','extendedMarketChangePercent','fulldayPrice','fulldayChangePercent','fulldayTime','marketState','quoteSourceName'];
const baseFields=['symbol','market','quoteType','currency','marketState','quoteSourceName','regularMarketPrice','regularMarketTime','regularMarketChangePercent','regularMarketDayLow','regularMarketDayHigh','fiftyTwoWeekLow','fiftyTwoWeekHigh','dividendDate','earningsTimestamp','earningsTimestampStart','earningsTimestampEnd','isEarningsDateEstimate'];
const unwrap=v=>v&&typeof v==='object'&&'raw' in v?v.raw:v;
function quoteUrl(input){
 const u=new URL(typeof input==='string'||input instanceof URL?input:input.url);
 if(!['query1.finance.yahoo.com','query2.finance.yahoo.com'].includes(u.hostname)||!(u.pathname==='/v7/finance/quote'||u.pathname.startsWith('/v10/finance/quoteSummary/'))||u.protocol!=='https:')return null;
 u.searchParams.set('overnightPrice','true');
 if(u.pathname==='/v7/finance/quote'&&overnightWindow(Date.now()))u.searchParams.set('fields',[...new Set([...baseFields,...extendedFields,...(u.searchParams.get('fields')||'').split(',').filter(Boolean)])].join(','));
 return u;
}
async function quoteFetch(input,init){
 const u=quoteUrl(input);
 if(u){if(u.pathname==='/v7/finance/quote'){quoteRequests++;lastQuoteFields=(u.searchParams.get('fields')||'').split(',').filter(Boolean);}else summaryRequests++;}
 const response=await globalThis.fetch(u?(input instanceof Request?new Request(u,input):u):input,init);
 if(u&&u.pathname==='/v7/finance/quote')lastQuoteStatus=response.status;
 if(response.status===429){batchPauseUntil=Date.now()+30*60000;summaryPauseUntil=batchPauseUntil;}
 if(u&&response.ok){
  // Retain only price/time fields before library validation; no cookies, crumb, or secrets.
  try{const body=await response.clone().json();
  const isSummary=u.pathname.startsWith('/v10/finance/quoteSummary/');
  const records=isSummary?(body.quoteSummary?.result||[]).map(r=>r.price).filter(Boolean):body.quoteResponse?.result||[];
  for(const q of records){const symbol=q.symbol|| (isSummary?decodeURIComponent(u.pathname.split('/').at(-1)):null);if(typeof symbol!=='string')continue;const fields={};for(const k of extendedFields)if(q[k]!=null)fields[k]=unwrap(q[k]);(isSummary?rawSummary:rawExtended).set(symbol,fields);}
 }catch{}
 }
 return response;
}
function mergeRaw(q,raw){
 if(!raw)return q;
 const out={...q};
 if(typeof raw.marketState==='string')out.marketState=raw.marketState;
 for(const prefix of ['overnight','post','pre','extended']){
  const pk=prefix+'MarketPrice',tk=prefix+'MarketTime',ck=prefix+'MarketChangePercent';
  const p=quotePoint(raw[pk],raw[tk],'Yahoo raw');
  if(p&&(!quotePoint(q[pk],q[tk],'Yahoo')||Date.parse(p.time)>=Date.parse(iso(q[tk])))){
   out[pk]=raw[pk];out[tk]=raw[tk];if(number(raw[ck]))out[ck]=raw[ck];
  }
 }
 return out;
}
const yahoo=new YahooFinance({fetch:quoteFetch});
const host='127.0.0.1',port=8787;
const cache=new Map();
let queue=Promise.resolve();
const fmt=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
const parts=t=>Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));
const iso=t=>{if(t==null)return null;const d=new Date(typeof t==='number'&&t<1e12?t*1000:t);return Number.isFinite(+d)?d.toISOString():null};
const date=t=>{const p=parts(t);return p.year+'-'+p.month+'-'+p.day};
const minutes=t=>{const p=parts(t);return +p.hour*60 + +p.minute};
const number=n=>typeof n==='number'&&Number.isFinite(n);
function overnightWindow(t){const p=parts(t),m=minutes(t);return (m>=1200&&['Sun','Mon','Tue','Wed','Thu'].includes(p.weekday))||(m<240&&['Mon','Tue','Wed','Thu','Fri'].includes(p.weekday))}
function quotePoint(price,time,source,pct=null){const t=iso(time);return number(price)&&price>0&&t&&Date.parse(t)<=Date.now()+60000?{price,time:t,source,pct:number(pct)?pct:null}:null}
function previousCalendar(t){const p=parts(t),d=new Date(Date.UTC(+p.year,+p.month-1,+p.day)-86400000);return d.toISOString().slice(0,10)}
function pctAgainst(point,baseline){return baseline&&number(baseline.price)&&baseline.price>0?(point.price/baseline.price-1)*100:null}
function normalise(q){
 const regular=quotePoint(q.regularMarketPrice,q.regularMarketTime,'Yahoo Finance',q.regularMarketChangePercent);
 const us=q.market==='us_market'&&['EQUITY','ETF'].includes(q.quoteType);
 const positive=n=>number(n)&&n>0?n:null;
 const low=positive(q.regularMarketDayLow),high=positive(q.regularMarketDayHigh);
 const result={dayLow:low,dayHigh:high,weekLow:positive(q.fiftyTwoWeekLow),weekHigh:positive(q.fiftyTwoWeekHigh),divPayment:iso(q.dividendDate),earnings:iso(q.earningsTimestamp??q.earningsTimestampStart),earningsEnd:iso(q.earningsTimestampEnd),earningsEstimated:q.isEarningsDateEstimate===true,currency:q.symbol.endsWith('=X')?'FX':q.quoteType==='INDEX'?'PTS':q.currency||'',state:q.marketState||'UNKNOWN',usOvernightEligible:us,regular,pre:null,post:null,overnight:null,extended:null};
 const candidates=[
  ['pre',quotePoint(q.preMarketPrice,q.preMarketTime,'Yahoo pre-market')],
  ['post',quotePoint(q.postMarketPrice,q.postMarketTime,'Yahoo post-market')],
  ['extended',quotePoint(q.extendedMarketPrice,q.extendedMarketTime,'Yahoo extended')],
  ['overnight',quotePoint(q.overnightMarketPrice,q.overnightMarketTime,'Yahoo overnight')]
 ];
 // Keep a timestamped provider extended quote even when its exact session is unclear.
 // This is separate from confirmed pre/post/overnight classification.
 for(const [field,p] of candidates){
  if(!p||field==='overnight'&&!us)continue;
  if(!result.extended||Date.parse(p.time)>Date.parse(result.extended.time))result.extended={...p,source:'Yahoo extended (provider '+field+' field)',pct:null};
 }
 for(const [field,p] of candidates){
  if(!p)continue;
  const m=minutes(p.time),d=parts(p.time).weekday,same=regular&&date(p.time)===date(regular.time);
  let kind=null;
  if(us&&overnightWindow(p.time)&&(field==='overnight'||q.marketState==='PREPRE'&&['post','extended'].includes(field))){
   kind='overnight';p.source=field==='overnight'?'Yahoo overnight':'Yahoo PREPRE · inferred';
   const day=minutes(p.time)>=1200?date(p.time):previousCalendar(p.time);
   // Sunday uses Friday close; if a holiday makes the match uncertain, omit the percentage.
   const expected=parts(p.time).weekday==='Sun'||parts(p.time).weekday==='Mon'&&m<240
    ?new Date(Date.parse(day+'T00:00:00Z')-2*86400000).toISOString().slice(0,10):day;
   if(regular&&date(regular.time)===expected&&Date.parse(regular.time)<Date.parse(p.time))p.pct=pctAgainst(p,regular);
  }else if(field==='pre'||field==='extended'&&q.marketState==='PRE'){
   if(us&&(m<240||m>=570||!['Mon','Tue','Wed','Thu','Fri'].includes(d)))continue;
   kind='pre';
   if(field==='pre'&&number(q.preMarketChangePercent))p.pct=q.preMarketChangePercent;
   else if(regular&&Date.parse(p.time)>Date.parse(regular.time))p.pct=pctAgainst(p,regular);
  }else if(field==='post'||field==='extended'&&['POST','POSTPOST','CLOSED'].includes(q.marketState)){
   // Use the actual regular quote time, including early closes. Never call a night quote post-market.
   if(us&&(!same||m>=1200||Date.parse(p.time)<=Date.parse(regular.time)))continue;
   kind='post';
   if(same&&Date.parse(p.time)>Date.parse(regular.time))p.pct=pctAgainst(p,regular);
   else if(!us&&field==='post'&&number(q.postMarketChangePercent))p.pct=q.postMarketChangePercent;
  }
  if(kind&&(!result[kind]||Date.parse(p.time)>Date.parse(result[kind].time)))result[kind]=p;
 }
 return result;
}

function newestPoint(q){return [q?.regular,q?.pre,q?.post,q?.overnight,q?.extended].filter(p=>p&&number(p.price)&&p.time).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time))[0]}
function currentNight(p,now=Date.now()){
 if(!p||!overnightWindow(now)||!overnightWindow(p.time))return false;
 const t=Date.parse(p.time),m=minutes(now),elapsed=(m>=1200?m-1200:m+240)*60000+(now%60000);
 return t<=now+60000&&t>=now-elapsed-60000;
}
function mergeSummary(q,summary,raw,symbol,now=Date.now()){
 const r=normalise({...mergeRaw(summary,raw),symbol,market:'us_market',quoteType:summary.quoteType||'EQUITY'});
 const p=newestPoint(r),prior=newestPoint(q);
 if(!currentNight(p,now)||prior&&Date.parse(prior.time)>=Date.parse(p.time))return false;
 q.extended={...p,source:'Yahoo quoteSummary · '+p.source.replace(/^Yahoo\s*/,'')};
 if(r.overnight&&Date.parse(r.overnight.time)===Date.parse(p.time))q.overnight={...r.overnight,source:'Yahoo quoteSummary · overnight'};
 return true;
}
async function supplementNight(symbols,quotes){
 if(!overnightWindow(Date.now()))return '';
 if(Date.now()<Math.max(summaryPauseUntil,batchPauseUntil))return 'Alternate Yahoo feed paused after rate limit';
 const eligible=symbols.filter(s=>quotes[s]?.usOvernightEligible&&!currentNight(newestPoint(quotes[s]))&&!currentNight(nightStream.point(s)));
 if(!eligible.length)return '';
 // Least recently tried first, bounded to six per refresh across the entire watchlist.
 const chosen=eligible.sort((a,b)=>(summaryAttempts.get(a)||0)-(summaryAttempts.get(b)||0)).slice(0,6);
 let improved=0,attempted=0,failed=0;
 for(let i=0;i<chosen.length&&Date.now()>=summaryPauseUntil;i+=2){
  await Promise.all(chosen.slice(i,i+2).map(async symbol=>{
   summaryAttempts.set(symbol,Date.now());attempted++;rawSummary.delete(symbol);
   const d=quoteDiagnostics.get(symbol)||{};
   try{const result=await yahoo.quoteSummary(symbol,{modules:['price']},{fetch:quoteFetch,validateResult:false});const p=result?.price;
    const fields=rawSummary.get(symbol)||{};
    if(p&&mergeSummary(quotes[symbol],p,fields,symbol))improved++;
    quoteDiagnostics.set(symbol,{...d,summaryCheckedAt:new Date().toISOString(),summaryFields:fields,summaryLatest:p?newestPoint(normalise({...mergeRaw(p,fields),symbol,market:'us_market',quoteType:p.quoteType||'EQUITY'}))||null:null});
   }catch(e){failed++;const msg=String(e.message).slice(0,120);if(/\b429\b|too many requests/i.test(msg))summaryPauseUntil=Date.now()+30*60000;quoteDiagnostics.set(symbol,{...d,summaryCheckedAt:new Date().toISOString(),summaryError:msg});}
  }));
 }
 return 'Alternate Yahoo quoteSummary: '+improved+'/'+attempted+' newer night quotes'+(failed?' · '+failed+' errors':'')+' · '+eligible.length+' missing at start (rotating checks)';
}

async function alpaca(symbols,quotes){
 const key=process.env.APCA_API_KEY_ID,secret=process.env.APCA_API_SECRET_KEY;
 if(!key||!secret||!overnightWindow(Date.now()))return '';
 const feed=process.env.ALPACA_OVERNIGHT_FEED==='boats'?'boats':'overnight';
 const us=symbols.filter(s=>/^[A-Z][A-Z0-9-]*$/.test(s)&&quotes[s]?.currency==='USD');
 if(!us.length)return '';
 try{
  const u=new URL('https://data.alpaca.markets/v2/stocks/trades/latest');u.searchParams.set('symbols',us.join(','));u.searchParams.set('feed',feed);
  const r=await fetch(u,{headers:{'APCA-API-KEY-ID':key,'APCA-API-SECRET-KEY':secret},signal:AbortSignal.timeout(10000)});
  if(!r.ok)throw Error('HTTP '+r.status);
  const b=await r.json();
  for(const [s,t] of Object.entries(b.trades||{})){
   if(!quotes[s])continue;
   const p=quotePoint(t.p,t.t,feed==='boats'?'Alpaca BOATS':'Alpaca overnight · 15m delayed');
   if(!p||!overnightWindow(p.time)||Date.now()-Date.parse(p.time)>12*3600000)continue;
   const regular=quotes[s].regular;
   if(regular&&Date.parse(regular.time)<Date.parse(p.time)&&Date.parse(p.time)-Date.parse(regular.time)<96*3600000)p.pct=pctAgainst(p,regular);
   if(!quotes[s].overnight||Date.parse(p.time)>=Date.parse(quotes[s].overnight.time))quotes[s].overnight=p;
  }
  return '';
 }catch(e){return 'Optional overnight feed unavailable: '+e.message}
}
const nightStream=createNightStream((time,now)=>currentNight({time:new Date(time).toISOString()},now));
function mergeStream(q,p,now=Date.now()){
 if(!q?.usOvernightEligible||!p||!currentNight(p,now))return q;
 const prior=newestPoint(q);
 if(prior&&Date.parse(prior.time)>=Date.parse(p.time))return q;
 return {...q,overnight:p};
}
async function getQuotes(symbols){
 const missing=symbols.filter(s=>!cache.has(s)||Date.now()-cache.get(s).at>25000);
 if(overnightWindow(Date.now()))nightStream.watch(symbols.filter(s=>cache.get(s)?.quote?.usOvernightEligible));else nightStream.watch([]);
 let warning='';
 if(missing.length){
  try{
   const quotes={},errors=[];
   for(let i=0;i<missing.length&&Date.now()>=batchPauseUntil;i+=25){
    try{const batch=missing.slice(i,i+25);rawExtended.clear();const result=await yahoo.quote(batch,undefined,{fetch:quoteFetch,validateResult:false});
    for(const q of Array.isArray(result)?result:[result])if(q?.symbol&&batch.includes(q.symbol)){const raw=rawExtended.get(q.symbol);quotes[q.symbol]=normalise(mergeRaw(q,raw));quoteDiagnostics.set(q.symbol,{...quoteDiagnostics.get(q.symbol),batchCheckedAt:new Date().toISOString(),batchFields:raw||{},batchLatest:newestPoint(quotes[q.symbol])||null});}
    }catch(e){const msg=String(e.message).slice(0,150);errors.push(msg);if(/\b429\b|too many requests/i.test(msg)){batchPauseUntil=Date.now()+30*60000;summaryPauseUntil=batchPauseUntil;}}
   }
   if(errors.length)warning='Some quote batches failed: '+errors[0];
   if(Date.now()<batchPauseUntil)warning+=(warning?' · ':'')+'Yahoo paused after rate limit; cached data only for blocked symbols';
   const ow=await alpaca(missing,quotes);if(ow)warning+=(warning?' · ':'')+ow;
   const alternate=await supplementNight(missing,quotes);if(alternate)warning+=(warning?' · ':'')+alternate;
   for(const [s,q] of Object.entries(quotes)){
    const old=cache.get(s)?.quote;
    for(const kind of ['regular','pre','post','overnight','extended'])if(old?.[kind]&&(!q[kind]||Date.parse(old[kind].time)>Date.parse(q[kind].time)))q[kind]=old[kind];
    cache.set(s,{at:Date.now(),quote:q});
   }
   const absent=missing.filter(s=>!quotes[s]);if(absent.length)warning+=(warning?' · ':'')+'No fresh provider result: '+absent.join(', ');
  }catch(e){warning='Yahoo request failed; any retained quotes are historical. '+String(e.message).slice(0,180)}
 }
 const quotes=Object.fromEntries(symbols.filter(s=>cache.has(s)).map(s=>[s,cache.get(s).quote]));
 const now=Date.now();
 const activeSymbols=symbols.filter(s=>quotes[s]?.usOvernightEligible);
 nightStream.watch(overnightWindow(now)?activeSymbols:[]);
 for(const sym of activeSymbols){const q=mergeStream(quotes[sym],nightStream.point(sym),now);if(q!==quotes[sym]){quotes[sym]=q;const entry=cache.get(sym);if(entry)entry.quote=q;}}
 const stream=nightStream.status();
 const eligible=Object.values(quotes).filter(q=>q.usOvernightEligible);
 const activeNight=overnightWindow(now);
 const nightObserved=eligible.filter(q=>currentNight(newestPoint(q),now)).length;
 if(activeNight&&eligible.length)warning+=(warning?' · ':'')+'Current overnight observations: '+nightObserved+'/'+eligible.length+' eligible US symbols · Stream '+stream.state+' · '+stream.accepted+' accepted updates · '+stream.frames+' messages · missing night prices are historical';
 return {fetchedAt:new Date().toISOString(),quotes,warning,version:'1.2.4',stream,overnight:{active:activeNight,eligible:eligible.length,observed:nightObserved}};
}
const detailCache=new Map();
function chartSeries(result){
 const rows=(result.quotes||[]).map(q=>({time:iso(q.date),price:q.close})).filter(q=>q.time&&number(q.price)&&q.price>0).sort((a,b)=>Date.parse(a.time)-Date.parse(b.time));
 if(!rows.length)return null;
 let zone=result.meta?.exchangeTimezoneName||'America/New_York';
 let df;try{df=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit'});}catch{df=new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'});}
 const day=df.format(new Date(rows.at(-1).time)),last=rows.filter(q=>df.format(new Date(q.time))===day);
 if(last.length<2)return null;
 return {points:last.map(q=>q.price),start:last[0].time,end:last.at(-1).time,trend:(last.at(-1).price/last[0].price-1)*100};
}
async function getDetail(symbol){
 const old=detailCache.get(symbol),now=Date.now();
 let value=old?.value||{};
 if(!old||now-old.chartAt>300000){
  try{const chart=await yahoo.chart(symbol,{period1:new Date(now-7*86400000),interval:'5m',includePrePost:false});value={...value,chart:chartSeries(chart),chartError:null};}
  catch(e){value={...value,chartError:'Chart unavailable'};}
 }
 if(!old||now-old.divAt>86400000){
  try{if(cache.get(symbol)?.quote?.currency==='PTS'||symbol.endsWith('=X')||symbol.endsWith('-USD')){value={...value,divShare:null,divExDate:null};}
   else{const d=await yahoo.chart(symbol,{period1:new Date(now-366*86400000),interval:'1d',includePrePost:false,events:'div'});
    const raw=d.events?.dividends||[],divs=(Array.isArray(raw)?raw:Object.values(raw)).map(x=>({amount:x.amount,time:iso(x.date)})).filter(x=>number(x.amount)&&x.amount>=0&&x.time&&Date.parse(x.time)<=now).sort((a,b)=>Date.parse(b.time)-Date.parse(a.time));
    value={...value,divShare:divs[0]?.amount??null,divExDate:divs[0]?.time??null,divError:null};
   }
  }catch(e){value={...value,divError:'Distribution unavailable'};}
 }
 detailCache.set(symbol,{value,chartAt:!old||now-old.chartAt>300000?now:old.chartAt,divAt:!old||now-old.divAt>86400000?now:old.divAt});
 return value;
}
async function getDetails(symbols){
 const details={};for(let i=0;i<symbols.length;i+=2){await Promise.all(symbols.slice(i,i+2).map(async s=>{details[s]=await getDetail(s)}))}
 return {details};
}
const html=await readFile(fileURLToPath(new URL('./index.html',import.meta.url)));
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 // Loopback-only, no cross-origin access. Never expose API secrets or open the server to the internet.
 if(req.method!=='GET'||req.headers.host!==host+':'+port&&req.headers.host!=='localhost:'+port){res.writeHead(403);return res.end('Forbidden')}
 const u=new URL(req.url,'http://'+host+':'+port);
 if(u.pathname==='/'||u.pathname==='/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
 if(!['/api/quotes','/api/details','/api/diagnostics'].includes(u.pathname)){res.writeHead(404);return res.end('Not found')}
 const symbols=[...new Set((u.searchParams.get('symbols')||'').toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)))].slice(0,100);
 if(!symbols.length){res.writeHead(400);return res.end('No symbols')}
 if(u.pathname==='/api/diagnostics'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({version:'1.2.4',stream:nightStream.status(),quoteRequests,summaryRequests,lastQuoteStatus,lastQuoteFields,batchPauseUntil:batchPauseUntil?new Date(batchPauseUntil).toISOString():null,night:overnightWindow(Date.now()),summaryPauseUntil:summaryPauseUntil?new Date(summaryPauseUntil).toISOString():null,symbols:Object.fromEntries(symbols.map(s=>[s,{...(quoteDiagnostics.get(s)||{}),streamLatest:nightStream.point(s)||null}]))},null,2))}
 try{
  const job=queue.then(()=>u.pathname==='/api/details'?getDetails(symbols.slice(0,6)):getQuotes(symbols));queue=job.catch(()=>{});
  const result=await job;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
 }catch(e){res.writeHead(502);res.end('Quote service unavailable')}
});
server.listen(port,host,()=>console.log('AUREUS APEX: http://'+host+':'+port));

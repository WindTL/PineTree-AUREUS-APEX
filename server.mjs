import {createServer} from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import YahooFinance from 'yahoo-finance2';
const yahoo=new YahooFinance();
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
 const result={currency:q.symbol.endsWith('=X')?'FX':q.quoteType==='INDEX'?'PTS':q.currency||'',state:q.marketState||'UNKNOWN',regular,pre:null,post:null,overnight:null};
 const candidates=[
  ['pre',quotePoint(q.preMarketPrice,q.preMarketTime,'Yahoo pre-market')],
  ['post',quotePoint(q.postMarketPrice,q.postMarketTime,'Yahoo post-market')],
  ['extended',quotePoint(q.extendedMarketPrice,q.extendedMarketTime,'Yahoo extended')],
  ['overnight',quotePoint(q.overnightMarketPrice,q.overnightMarketTime,'Yahoo overnight')]
 ];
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
async function getQuotes(symbols){
 const missing=symbols.filter(s=>!cache.has(s)||Date.now()-cache.get(s).at>25000);
 let warning='';
 if(missing.length){
  try{
   const result=await yahoo.quote(missing);
   const arr=Array.isArray(result)?result:[result],quotes={};
   for(const q of arr)if(q?.symbol&&missing.includes(q.symbol))quotes[q.symbol]=normalise(q);
   warning=await alpaca(missing,quotes);
   for(const [s,q] of Object.entries(quotes)){
    const old=cache.get(s)?.quote;
    for(const kind of ['pre','post','overnight'])if(old?.[kind]&&(!q[kind]||Date.parse(old[kind].time)>Date.parse(q[kind].time)))q[kind]=old[kind];
    cache.set(s,{at:Date.now(),quote:q});
   }
   const absent=missing.filter(s=>!quotes[s]);if(absent.length)warning+=(warning?' · ':'')+'No fresh provider result: '+absent.join(', ');
  }catch(e){warning='Yahoo request failed; any retained quotes are historical. '+String(e.message).slice(0,180)}
 }
 const quotes=Object.fromEntries(symbols.filter(s=>cache.has(s)).map(s=>[s,cache.get(s).quote]));
 return {fetchedAt:new Date().toISOString(),quotes,warning};
}
const html=await readFile(fileURLToPath(new URL('./index.html',import.meta.url)));
const server=createServer(async(req,res)=>{
 res.setHeader('Cache-Control','no-store');
 res.setHeader('X-Content-Type-Options','nosniff');
 // Loopback-only, no cross-origin access. Never expose API secrets or open the server to the internet.
 if(req.method!=='GET'||req.headers.host!==host+':'+port&&req.headers.host!=='localhost:'+port){res.writeHead(403);return res.end('Forbidden')}
 const u=new URL(req.url,'http://'+host+':'+port);
 if(u.pathname==='/'||u.pathname==='/index.html'){res.setHeader('Content-Type','text/html; charset=utf-8');return res.end(html)}
 if(u.pathname!=='/api/quotes'){res.writeHead(404);return res.end('Not found')}
 const symbols=[...new Set((u.searchParams.get('symbols')||'').toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)))].slice(0,100);
 if(!symbols.length){res.writeHead(400);return res.end('No symbols')}
 try{
  const job=queue.then(()=>getQuotes(symbols));queue=job.catch(()=>{});
  const result=await job;res.setHeader('Content-Type','application/json');res.end(JSON.stringify(result));
 }catch(e){res.writeHead(502);res.end('Quote service unavailable')}
});
server.listen(port,host,()=>console.log('AUREUS APEX: http://'+host+':'+port));

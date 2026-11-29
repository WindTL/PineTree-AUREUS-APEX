import HTML from './index.html';
const ORIGIN='https://windtl.github.io',MAX=8,TTL=300000,RETRY=120000;
const num=n=>typeof n==='number'&&Number.isFinite(n);
const pos=n=>num(n)&&n>0?n:null;
const iso=t=>num(t)&&t>0&&t*1000<=Date.now()+60000?new Date(t*1000).toISOString():null;
function point(price,t,source,pct=null){const time=iso(t);return pos(price)&&time?{price,time,source,pct:num(pct)?pct:null}:null}
function parseChart(result,symbol){
 const m=result.meta||{},t=result.timestamp||[],c=result.indicators?.quote?.[0]?.close||[];
 const bars=t.map((time,i)=>({time,price:c[i]})).filter(x=>iso(x.time)&&pos(x.price)).sort((a,b)=>a.time-b.time);
 const period=m.currentTradingPeriod||{},reg=period.regular;
 const inside=(x,p)=>num(p?.start)&&num(p?.end)&&x.time>=p.start&&x.time<p.end;
 const regular=point(m.regularMarketPrice,m.regularMarketTime,'Yahoo regular quote',m.regularMarketChangePercent);
 if(regular&&regular.pct===null&&reg&&m.regularMarketTime>=reg.start&&m.regularMarketTime<=reg.end+60&&pos(m.chartPreviousClose))regular.pct=(regular.price/m.chartPreviousClose-1)*100;
 const q={currency:symbol.endsWith('=X')?'FX':m.instrumentType==='INDEX'?'PTS':m.currency||'',state:'CHART FEED',regular,pre:null,post:null,overnight:null,extended:null,dayLow:pos(m.regularMarketDayLow),dayHigh:pos(m.regularMarketDayHigh),weekLow:pos(m.fiftyTwoWeekLow),weekHigh:pos(m.fiftyTwoWeekHigh),divPayment:null,earnings:null};
 const last=bars.at(-1);
 // Bar time denotes start of interval, not the exact trade time. Never infer overnight solely from clock.
 if(last&&(!regular||last.time*1000>Date.parse(regular.time))){
  const p=point(last.price,last.time,'Yahoo 1m bar (session unconfirmed)');
  if(p){q.extended=p;if(inside(last,period.pre))q.pre={...p,source:'Yahoo pre-market 1m bar'};else if(inside(last,period.post))q.post={...p,source:'Yahoo after-hours 1m bar'};else if(inside(last,reg))q.extended={...p,source:'Yahoo regular 1m bar'};}
 }
 const day=bars.filter(x=>inside(x,reg));
 const chart=day.length>=2?{points:day.filter((_,i)=>i%5===0||i===day.length-1).map(x=>x.price),start:iso(day[0].time),end:iso(day.at(-1).time),trend:(day.at(-1).price/day[0].price-1)*100}:null;
 if(!regular&&!q.extended)throw Error('No valid price');
 return {quote:q,detail:{chart,chartError:chart?null:'Regular-session bars unavailable'}};
}
async function yahooChart(symbol,range,interval,extended){
 const u=new URL('https://query1.finance.yahoo.com/v8/finance/chart/'+encodeURIComponent(symbol));u.searchParams.set('range',range);u.searchParams.set('interval',interval);u.searchParams.set('includePrePost',String(extended));u.searchParams.set('events','div');
 const r=await fetch(u,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(12000),redirect:'manual'});
 if(r.status>=300&&r.status<400)throw Error('Yahoo redirect HTTP '+r.status+' (not followed)');
 if(!r.ok)throw Error('Yahoo HTTP '+r.status);
 const j=await r.json(),result=j.chart?.result?.[0];if(!result)throw Error('Yahoo chart missing');return result;
}
const cacheKey=(url,s,kind)=>new Request(url.origin+'/_internal-cache/v13/'+kind+'/'+encodeURIComponent(s));
async function readCache(key){try{const r=await caches.default.match(key);return r?await r.json():null}catch{return null}}
async function saveCache(key,v,seconds){try{await caches.default.put(key,new Response(JSON.stringify(v),{headers:{'Cache-Control':'public, max-age='+seconds,'Content-Type':'application/json'}}))}catch{}}
async function quoteFor(url,s){
 const key=cacheKey(url,s,'quote'),old=await readCache(key),now=Date.now();
 if(old&&(!old.error||old.revision==='1.3.1')&&now-old.checkedAt<(old.error?RETRY:TTL))return old;
 try{const r=parseChart(await yahooChart(s,'1d','1m',true),s);
  for(const k of ['regular','pre','post','overnight','extended']){const a=old?.quote?.[k],b=r.quote[k];if(a&&(!b||Date.parse(a.time)>Date.parse(b.time)))r.quote[k]=a;}
  const v={...r,checkedAt:now,dataAt:now,error:null,revision:'1.3.1'};await saveCache(key,v,86400);return v;
 }catch(e){const v={quote:old?.quote||null,detail:old?.detail||null,checkedAt:now,dataAt:old?.dataAt||null,error:String(e.message).slice(0,100),revision:'1.3.1'};await saveCache(key,v,v.quote?86400:120);return v;}
}
async function detailFor(url,s){
 const q=await quoteFor(url,s),detail={...q.detail};if(!q.quote)return {...detail,chartError:q.error||'Quote unavailable'};
 if(q.quote.currency==='PTS'||q.quote.currency==='FX'||s.endsWith('-USD'))return {...detail,divShare:null};
 const key=cacheKey(url,s,'div'),old=await readCache(key);
 if(old&&Date.now()-old.checkedAt<(old.error?RETRY:86400000))return {...detail,...old.value};
 try{const d=await yahooChart(s,'1y','1d',false),events=Object.values(d.events?.dividends||{}).filter(x=>num(x.amount)&&x.amount>=0&&iso(x.date)).sort((a,b)=>b.date-a.date);
 const value={divShare:events[0]?.amount??null,divExDate:iso(events[0]?.date),divError:null};await saveCache(key,{checkedAt:Date.now(),value},86400);return {...detail,...value};
 }catch(e){const value={...old?.value,divError:'Dividend history unavailable'};await saveCache(key,{checkedAt:Date.now(),value,error:true},120);return {...detail,...value};}
}
function json(data,status=200,origin=null){const h={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};if(origin===ORIGIN)h['Access-Control-Allow-Origin']=origin;return new Response(JSON.stringify(data),{status,headers:h})}
export default {async fetch(request){
 const url=new URL(request.url),origin=request.headers.get('Origin');
 if(request.method==='OPTIONS'&&origin===ORIGIN)return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, OPTIONS','Vary':'Origin'}});
 if(request.method!=='GET')return json({error:'Method not allowed'},405,origin);
 if(url.pathname==='/'||url.pathname==='/index.html')return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 if(origin&&origin!==url.origin&&origin!==ORIGIN)return json({error:'Origin not allowed'},403);
 if(url.pathname==='/api/health')return json({ok:true,version:'1.3.1',mode:'cloud-free',maxBatch:MAX,cacheSeconds:TTL/1000,provider:'Yahoo chart (unofficial)',overnightGuaranteed:false},200,origin);
 if(!['/api/quotes','/api/details'].includes(url.pathname))return json({error:'Not found'},404,origin);
 const symbols=[...new Set((url.searchParams.get('symbols')||'').toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)))];
 if(!symbols.length||symbols.length>MAX)return json({error:'Provide 1–8 valid symbols per request'},400,origin);
 if(url.pathname==='/api/details'){const details={};for(let i=0;i<symbols.length;i+=2)await Promise.all(symbols.slice(i,i+2).map(async s=>{details[s]=await detailFor(url,s)}));return json({details},200,origin)}
 const quotes={},errors=[],cached=[];
 for(let i=0;i<symbols.length;i+=4)await Promise.all(symbols.slice(i,i+4).map(async s=>{const v=await quoteFor(url,s);if(v.quote)quotes[s]=v.quote;if(v.error)errors.push(s+': '+v.error);if(v.error&&v.quote)cached.push(s);}));
 const warning=['Yahoo chart feed · 1m bars, not trade ticks · cache up to 5m',errors.length?errors.length+' provider error(s): '+errors.slice(0,2).join('; '):'',cached.length?'Historical cache: '+cached.join(', '):''].filter(Boolean).join(' · ');
 return json({fetchedAt:new Date().toISOString(),quotes,warning,cloud:true,errors},Object.keys(quotes).length?200:503,origin);
}};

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
 if(!r.ok){const e=Error('Yahoo HTTP '+r.status);e.status=r.status;throw e;}
 const j=await r.json(),result=j.chart?.result?.[0];if(!result)throw Error('Yahoo chart missing');return result;
}
const cacheKey=(url,s,kind)=>new Request(url.origin+'/_internal-cache/v13/'+kind+'/'+encodeURIComponent(s));
async function readCache(key){try{const r=await caches.default.match(key);return r?await r.json():null}catch{return null}}
async function saveCache(key,v,seconds){try{await caches.default.put(key,new Response(JSON.stringify(v),{headers:{'Cache-Control':'public, max-age='+seconds,'Content-Type':'application/json'}}))}catch{}}
const pauseKey=url=>new Request(url.origin+'/_internal-cache/v13/yahoo-pause');
let yahooPausedUntil=0;
async function yahooPaused(url){const p=await readCache(pauseKey(url));return Math.max(yahooPausedUntil,p?.until||0)>Date.now()}
async function pauseYahoo(url){yahooPausedUntil=Date.now()+30*60000;await saveCache(pauseKey(url),{until:yahooPausedUntil},1800)}
async function quoteFor(url,s){
 const key=cacheKey(url,s,'quote'),old=await readCache(key),now=Date.now();
 if(old&&(!old.error||old.revision==='1.3.1')&&now-old.checkedAt<(old.error?RETRY:TTL))return old;
 if(await yahooPaused(url))return {...old,quote:old?.quote||null,error:'Yahoo rate limited; paused 30 min' };
 try{const r=parseChart(await yahooChart(s,'1d','1m',true),s);
  for(const k of ['regular','pre','post','overnight','extended']){const a=old?.quote?.[k],b=r.quote[k];if(a&&(!b||Date.parse(a.time)>Date.parse(b.time)))r.quote[k]=a;}
  const v={...r,checkedAt:now,dataAt:now,error:null,revision:'1.3.1'};await saveCache(key,v,86400);return v;
 }catch(e){if(e.status===429)await pauseYahoo(url);const v={quote:old?.quote||null,detail:old?.detail||null,checkedAt:now,dataAt:old?.dataAt||null,error:String(e.message).slice(0,100),revision:'1.3.1'};await saveCache(key,v,v.quote?86400:120);return v;}
}
async function detailFor(url,s){
 const q=await quoteFor(url,s),detail={...q.detail};if(!q.quote)return {...detail,chartError:q.error||'Quote unavailable'};if(await yahooPaused(url))return {...detail,divError:'Yahoo paused'};
 if(q.quote.currency==='PTS'||q.quote.currency==='FX'||s.endsWith('-USD'))return {...detail,divShare:null};
 const key=cacheKey(url,s,'div'),old=await readCache(key);
 if(old&&Date.now()-old.checkedAt<(old.error?RETRY:86400000))return {...detail,...old.value};
 try{const d=await yahooChart(s,'1y','1d',false),events=Object.values(d.events?.dividends||{}).filter(x=>num(x.amount)&&x.amount>=0&&iso(x.date)).sort((a,b)=>b.date-a.date);
 const value={divShare:events[0]?.amount??null,divExDate:iso(events[0]?.date),divError:null};await saveCache(key,{checkedAt:Date.now(),value},86400);return {...detail,...value};
 }catch(e){if(e.status===429)await pauseYahoo(url);const value={...old?.value,divError:'Dividend history unavailable'};await saveCache(key,{checkedAt:Date.now(),value,error:true},120);return {...detail,...value};}
}

// Official optional US market-data provider. Secrets are never returned to clients.
const et=new Intl.DateTimeFormat('en-US',{timeZone:'America/New_York',weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
function parts(t){return Object.fromEntries(et.formatToParts(new Date(t)).map(p=>[p.type,p.value]))}
function overnight(t){const p=parts(t),m=+p.hour*60 + +p.minute;return (m>=1200&&['Sun','Mon','Tue','Wed','Thu'].includes(p.weekday))||(m<240&&['Mon','Tue','Wed','Thu','Fri'].includes(p.weekday))}
function alpacaPoint(price,t,source,pct=null){const d=Date.parse(t);return pos(price)&&Number.isFinite(d)&&d<=Date.now()+60000?{price,time:new Date(d).toISOString(),source,pct:num(pct)?pct:null}:null}
function normalizeSnapshot(s){
 const trade=s.latestTrade,bar=s.dailyBar,prev=s.prevDailyBar;
 // Daily bar timestamp denotes session start, not close. Do not invent a close timestamp.
 // Use latest actual trade as an unclassified observation; day change only when prior day bar exists.
 const p=alpacaPoint(trade?.p,trade?.t,'Alpaca IEX · latest trade');
 const dayPct=pos(prev?.c)&&pos(bar?.c)?(bar.c/prev.c-1)*100:null;
 const q={currency:'USD',state:'ALPACA IEX',regular:null,extended:p,pre:null,post:null,overnight:null,dayLow:pos(bar?.l),dayHigh:pos(bar?.h),weekLow:null,weekHigh:null};
 if(p&&pos(prev?.c)&&bar?.t&&Date.parse(p.time)>=Date.parse(bar.t)&&!overnight(p.time))p.pct=(p.price/prev.c-1)*100;
 if(p&&num(dayPct))q.snapshotDayPct=dayPct;
 return q;
}
function newest(a,b){return !a?b:!b?a:Date.parse(a.time)>=Date.parse(b.time)?a:b}
async function alpacaFetch(env,path,symbols,feed){
 const u=new URL('https://data.alpaca.markets/v2/stocks/'+path);u.searchParams.set('symbols',symbols.join(','));u.searchParams.set('feed',feed);
 const r=await fetch(u,{headers:{'APCA-API-KEY-ID':env.APCA_API_KEY_ID,'APCA-API-SECRET-KEY':env.APCA_API_SECRET_KEY,Accept:'application/json'},redirect:'manual',signal:AbortSignal.timeout(10000)});
 if(!r.ok)throw Error('Alpaca '+feed+' HTTP '+r.status);return r.json();
}
async function alpacaQuotes(env,symbols,quotes){
 const us=symbols.filter(s=>/^[A-Z][A-Z0-9-]{0,9}$/.test(s)&&s!=='CEV');if(!us.length)return [];
 const errors=[];
 try{const snapshots=await alpacaFetch(env,'snapshots',us,'iex');
 for(const s of us){if(!snapshots[s])continue;const a=normalizeSnapshot(snapshots[s]);if(!a.extended)continue;const old=quotes[s]||{};quotes[s]={...a,...old,currency:old.currency||'USD',state:old.regular?'MULTI SOURCE':a.state,extended:newest(old.extended,a.extended),dayLow:old.dayLow??a.dayLow,dayHigh:old.dayHigh??a.dayHigh};}
 }catch(e){errors.push(e.message)}
 if(overnight(Date.now()))try{const {trades}=await alpacaFetch(env,'trades/latest',us,'overnight');
 for(const s of us){const t=trades?.[s],p=alpacaPoint(t?.p,t?.t,'Alpaca overnight · 15m delayed');if(!p||!overnight(p.time)||Date.now()-Date.parse(p.time)>12*3600000)continue;const q=quotes[s]||{currency:'USD',state:'ALPACA OVERNIGHT'};q.overnight=newest(q.overnight,p);quotes[s]=q;}
 }catch(e){errors.push(e.message)}
 return errors;
}

function json(data,status=200,origin=null){const h={'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Vary':'Origin'};if(origin===ORIGIN)h['Access-Control-Allow-Origin']=origin;return new Response(JSON.stringify(data),{status,headers:h})}
export default {async fetch(request,env={}){
 const url=new URL(request.url),origin=request.headers.get('Origin');
 if(request.method==='OPTIONS'&&origin===ORIGIN)return new Response(null,{status:204,headers:{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Methods':'GET, OPTIONS','Access-Control-Allow-Headers':'X-Apex-Pass','Vary':'Origin'}});
 if(request.method!=='GET')return json({error:'Method not allowed'},405,origin);
 if(url.pathname==='/'||url.pathname==='/index.html')return new Response(HTML,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'}});
 if(origin&&origin!==url.origin&&origin!==ORIGIN)return json({error:'Origin not allowed'},403);
 if(url.pathname==='/api/health')return json({ok:true,version:'1.3.2',mode:'cloud-free',maxBatch:MAX,cacheSeconds:TTL/1000,provider:'Yahoo chart (unofficial)',overnightGuaranteed:false,alpacaConfigured:!!(env.APCA_API_KEY_ID&&env.APCA_API_SECRET_KEY&&env.APEX_ACCESS_PASS)},200,origin);
 if(!['/api/quotes','/api/details'].includes(url.pathname))return json({error:'Not found'},404,origin);
 const symbols=[...new Set((url.searchParams.get('symbols')||'').toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)))];
 if(!symbols.length||symbols.length>MAX)return json({error:'Provide 1–8 valid symbols per request'},400,origin);
 if(url.pathname==='/api/details'){const details={};for(let i=0;i<symbols.length;i+=2)await Promise.all(symbols.slice(i,i+2).map(async s=>{details[s]=await detailFor(url,s)}));return json({details},200,origin)}
 const quotes={},errors=[],cached=[];
 const alpacaReady=!!(env.APCA_API_KEY_ID&&env.APCA_API_SECRET_KEY&&env.APEX_ACCESS_PASS);
 const authorized=alpacaReady&&request.headers.get('X-Apex-Pass')===env.APEX_ACCESS_PASS;
 // Sequential Yahoo requests stop immediately after a rate-limit response, including subsequent batches in this location.
 for(const s of symbols){const v=await quoteFor(url,s);if(v.quote)quotes[s]=v.quote;if(v.error)errors.push(s+': '+v.error);if(v.error&&v.quote)cached.push(s);}
 if(authorized)errors.push(...await alpacaQuotes(env,symbols,quotes));
 const warning=['Yahoo chart feed · 1m bars · cache up to 5m',authorized?'Alpaca IEX / delayed overnight where available':alpacaReady?'Alpaca: enter personal access password':'Alpaca not configured',errors.length?errors.length+' provider error(s): '+errors.slice(0,2).join('; '):'',cached.length?'Historical cache: '+cached.join(', '):''].filter(Boolean).join(' · ');
 return json({fetchedAt:new Date().toISOString(),quotes,warning,cloud:true,errors},Object.keys(quotes).length?200:503,origin);
}};

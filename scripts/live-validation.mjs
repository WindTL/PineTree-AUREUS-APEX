import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {YahooProvider} from '../lib/yahoo-provider.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';
import {classifySession, marketProfile} from '../lib/market-time.mjs';
import {freshness} from '../lib/market-intelligence.mjs';

const PRIORITY=['NVDA','TSLA','AAOI','LUNR','MU','COHR','IONQ','VRT','CEG','TSM','ASML','VOO','QQQ','SPMO','VFV.TO','TEC.TO','MU.TO','^VIX'];
const arg=name=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:null;};
const symbols=(arg('--symbols')||PRIORITY.join(',')).toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)).slice(0,100),provider=new YahooProvider({timeoutMs:15000});
const priceTolerance=Number(arg('--price-tolerance')||0.10),percentTolerance=Number(arg('--percent-tolerance')||0.10),startedAt=new Date().toISOString(),collected=await provider.collect(symbols),rows=[];
const session=classifySession(startedAt,marketProfile({symbol:'AAPL',quoteType:'EQUITY',currency:'USD'}));
const extended=['PRE_MARKET','AFTER_HOURS'].includes(session),overnight=session==='OVERNIGHT';
const sessionField={REGULAR:'regular',PRE_MARKET:'pre',AFTER_HOURS:'post',OVERNIGHT:'overnight'}[session];

for(const symbol of symbols){
 const raw=collected.quotes.get(symbol);if(!raw){rows.push({symbol,status:'NO_QUOTE'});continue;}
 const now=Date.now(),unified=normalizeYahooQuote(raw,{now}),quote=unified[sessionField];let chartMeta=null,chartRows=[],chartError=null;
 if(!sessionField || (extended || overnight) && !unified.profile.supportsExtended){rows.push({symbol,status:'UNSUPPORTED_SESSION',session});continue;}
 try{
  const chart=await provider.chart(symbol,{period1:new Date(now-(extended||overnight?86400000:7*86400000)),interval:extended||overnight?'1m':'5m',includePrePost:true});
  chartMeta=chart.meta||null;chartRows=chart.quotes||[];
 }catch(error){chartError=String(error.message).replace(/https?:\/\/[^\s"']+/gi,'[provider URL]').slice(0,160);}
 if(extended||overnight){
  const stamp=Date.parse(quote?.quoteTimestamp),match=chartRows.find(row=>{
   const start=+new Date(row.date);
   return Number.isFinite(start)&&start<=stamp&&stamp<start+60000
    &&classifySession(start,unified.profile)===session&&Number.isFinite(row.low)&&Number.isFinite(row.high)&&row.low>0&&row.high>=row.low;
  });
  const recent=quote?.session===session&&['REALTIME','RECENT','DELAYED'].includes(freshness(unified,quote,now));
  const comparable=recent&&Boolean(match)&&(!chartMeta?.symbol||chartMeta.symbol===symbol)&&(!chartMeta?.currency||chartMeta.currency===quote.currency);
  const within=comparable&&quote.price>=match.low*(1-priceTolerance/100)&&quote.price<=match.high*(1+priceTolerance/100);
  rows.push({symbol,session,status:comparable?(within?'PASS':'MISMATCH'):recent?'INCOMPARABLE':'NO_CURRENT_SESSION_QUOTE',
   quote:quote?{price:quote.price,timestamp:quote.quoteTimestamp,sourceField:quote.sourceField,referencePrice:quote.referencePrice,
    freshnessStatus:quote.freshnessStatus,changePercent:quote.changePercent,validationStatus:quote.validationStatus}:null,
   chartBar:match?{start:new Date(match.date).toISOString(),low:match.low,high:match.high}:null,chartError});
  continue;
 }
 const chartPrice=chartMeta?.regularMarketPrice,quotePrice=quote?.price,quoteTime=quote?.quoteTimestamp,chartTime=chartMeta?.regularMarketTime?new Date(chartMeta.regularMarketTime).toISOString():null;
 const timeDifferenceSeconds=quoteTime&&chartTime?Math.abs(Date.parse(quoteTime)-Date.parse(chartTime))/1000:null,comparable=Number.isFinite(timeDifferenceSeconds)&&timeDifferenceSeconds<=120&&typeof quotePrice==='number'&&typeof chartPrice==='number'&&['REALTIME','RECENT','DELAYED'].includes(freshness(unified,quote,now));
 const priceRelativeDifferencePercent=comparable?Math.abs(quotePrice-chartPrice)/Math.abs(chartPrice)*100:null,chartPct=chartMeta?.regularMarketChangePercent,changePercentDifference=comparable&&typeof chartPct==='number'&&typeof quote.changePercent==='number'?Math.abs(quote.changePercent-chartPct):null;
 rows.push({symbol,status:comparable&&(priceRelativeDifferencePercent<=priceTolerance)&&(changePercentDifference==null||changePercentDifference<=percentTolerance)?'PASS':comparable?'MISMATCH':'INCOMPARABLE',quote:{price:quotePrice,changePercent:quote?.changePercent,previousClose:quote?.referencePrice,timestamp:quoteTime,sourceField:quote?.sourceField,freshnessStatus:quote?.freshnessStatus},chart:{price:chartPrice,changePercent:chartPct,previousClose:chartMeta?.previousClose,timestamp:chartTime},providerFullDay:unified.diagnostics.providerFullDay,timeDifferenceSeconds,priceRelativeDifferencePercent,changePercentDifference,anomalies:unified.diagnostics.anomalies,chartError});
}

const status=rows.some(r=>r.status==='PASS')&&!rows.some(r=>r.status==='MISMATCH')?'PASS':'FAIL';
const health=provider.status();
const result={version:'3.0.0',startedAt,finishedAt:new Date().toISOString(),session,
 definition:'Yahoo endpoint consistency. Regular uses quote and Chart metadata within 120 seconds. Extended and overnight require the matching one-minute Chart bar and use its high/low range, not its start time as a trade time. This is not independent exchange validation.',
 tolerances:{priceRelativePercent:priceTolerance,changePercentagePoints:percentTolerance},
 provider:{status:health.status,lastStatus:health.lastStatus,successfulRequests:health.successfulRequests,
  failedRequests:health.failedRequests,averageResponseTimeMs:health.averageResponseTimeMs},
 rows,gates:{SOURCE_AUDIT_PASS:collected.quotes.size>0,LIVE_REGULAR_DATA_PASS:session==='REGULAR'?status:'PENDING',
  LIVE_EXTENDED_DATA_PASS:extended?status:'PENDING',LIVE_OVERNIGHT_DATA_PASS:overnight?status:'PENDING'}};
const output=resolve(arg('--out')||`artifacts/live-validation-${new Date().toISOString().replaceAll(':','-')}.json`);await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,JSON.stringify(result,null,2));console.log(JSON.stringify({output,rows:rows.length,statusCounts:Object.fromEntries([...new Set(rows.map(r=>r.status))].map(s=>[s,rows.filter(r=>r.status===s).length])),gates:result.gates},null,2));

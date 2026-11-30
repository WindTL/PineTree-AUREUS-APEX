import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {YahooProvider} from '../lib/yahoo-provider.mjs';
import {normalizeYahooQuote} from '../lib/unified-price-engine.mjs';

const PRIORITY=['NVDA','TSLA','AAOI','LUNR','MU','COHR','IONQ','VRT','CEG','TSM','ASML','VOO','QQQ','SPMO','VFV.TO','TEC.TO','MU.TO','^VIX'];
const arg=name=>{const i=process.argv.indexOf(name);return i>=0?process.argv[i+1]:null;};
const symbols=(arg('--symbols')||PRIORITY.join(',')).toUpperCase().split(',').filter(s=>/^[A-Z0-9^=.-]{1,20}$/.test(s)).slice(0,100),provider=new YahooProvider({timeoutMs:15000});
const priceTolerance=Number(arg('--price-tolerance')||0.10),percentTolerance=Number(arg('--percent-tolerance')||0.10),startedAt=new Date().toISOString(),collected=await provider.collect(symbols),rows=[];

for(const symbol of symbols){
 const raw=collected.quotes.get(symbol);if(!raw){rows.push({symbol,status:'NO_QUOTE'});continue;}
 const unified=normalizeYahooQuote(raw),quote=unified.regular;let chartMeta=null,chartError=null;
 try{const chart=await provider.chart(symbol,{period1:new Date(Date.now()-7*86400000),interval:'5m',includePrePost:true});chartMeta=chart.meta||null;}catch(error){chartError=String(error.message).slice(0,160);}
 const chartPrice=chartMeta?.regularMarketPrice,quotePrice=quote?.price,quoteTime=quote?.quoteTimestamp,chartTime=chartMeta?.regularMarketTime?new Date(chartMeta.regularMarketTime).toISOString():null;
 const timeDifferenceSeconds=quoteTime&&chartTime?Math.abs(Date.parse(quoteTime)-Date.parse(chartTime))/1000:null,comparable=Number.isFinite(timeDifferenceSeconds)&&timeDifferenceSeconds<=120&&typeof quotePrice==='number'&&typeof chartPrice==='number';
 const priceRelativeDifferencePercent=comparable?Math.abs(quotePrice-chartPrice)/Math.abs(chartPrice)*100:null,chartPct=chartMeta?.regularMarketChangePercent,changePercentDifference=comparable&&typeof chartPct==='number'&&typeof quote.changePercent==='number'?Math.abs(quote.changePercent-chartPct):null;
 rows.push({symbol,status:comparable&&(priceRelativeDifferencePercent<=priceTolerance)&&(changePercentDifference==null||changePercentDifference<=percentTolerance)?'PASS':comparable?'MISMATCH':'INCOMPARABLE',quote:{price:quotePrice,changePercent:quote?.changePercent,previousClose:quote?.referencePrice,timestamp:quoteTime,sourceField:quote?.sourceField,freshnessStatus:quote?.freshnessStatus},chart:{price:chartPrice,changePercent:chartPct,previousClose:chartMeta?.previousClose,timestamp:chartTime},providerFullDay:unified.diagnostics.providerFullDay,timeDifferenceSeconds,priceRelativeDifferencePercent,changePercentDifference,anomalies:unified.diagnostics.anomalies,chartError});
}

const currentSessions=rows.map(r=>collected.quotes.get(r.symbol)).filter(Boolean).map(r=>normalizeYahooQuote(r).currentSession),regularActive=currentSessions.includes('REGULAR'),extendedActive=currentSessions.some(s=>['PRE_MARKET','AFTER_HOURS'].includes(s)),overnightActive=currentSessions.includes('OVERNIGHT');
const result={version:'2.0.0',startedAt,finishedAt:new Date().toISOString(),definition:'Yahoo Quote endpoint cross-validated against Yahoo Chart endpoint only when timestamps are within 120 seconds. This is endpoint consistency evidence, not an independent exchange feed.',tolerances:{priceRelativePercent:priceTolerance,changePercentagePoints:percentTolerance},provider:provider.status(),rows,gates:{SOURCE_AUDIT_PASS:collected.quotes.size>0,LIVE_REGULAR_DATA_PASS:regularActive?(rows.some(r=>r.status==='PASS')?'PASS':'FAIL'):'PENDING',LIVE_EXTENDED_DATA_PASS:extendedActive?(rows.some(r=>r.status==='PASS')?'PASS':'FAIL'):'PENDING',LIVE_OVERNIGHT_DATA_PASS:overnightActive&&rows.some(r=>r.quote?.freshnessStatus&&r.quote?.sourceField==='latestTrade.p')?'PASS':'PENDING'}};
const output=resolve(arg('--out')||`artifacts/live-validation-${new Date().toISOString().replaceAll(':','-')}.json`);await mkdir(resolve(output,'..'),{recursive:true});await writeFile(output,JSON.stringify(result,null,2));console.log(JSON.stringify({output,rows:rows.length,statusCounts:Object.fromEntries([...new Set(rows.map(r=>r.status))].map(s=>[s,rows.filter(r=>r.status===s).length])),gates:result.gates},null,2));

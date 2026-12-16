import YahooFinance from 'yahoo-finance2';
import {normalizeFundamentals} from './fundamentals.mjs';

const HOSTS=new Set(['query1.finance.yahoo.com','query2.finance.yahoo.com']);
const QUOTE_FIELDS=[
 'regularMarketVolume','averageDailyVolume3Month',
 'symbol','market','quoteType','currency','marketState','quoteSourceName','exchange','fullExchangeName','exchangeDataDelayedBy','sourceInterval','hasPrePostMarketData',
 'regularMarketPrice','regularMarketTime','regularMarketPreviousClose','regularMarketChange','regularMarketChangePercent',
 'preMarketPrice','preMarketTime','preMarketChange','preMarketChangePercent','preMarketSource',
 'postMarketPrice','postMarketTime','postMarketChange','postMarketChangePercent',
 'overnightMarketPrice','overnightMarketTime','overnightMarketChangePercent',
 'extendedMarketPrice','extendedMarketTime','extendedMarketChange','extendedMarketChangePercent',
 'fulldayPrice','fulldayChange','fulldayChangePercent','fulldayTime',
 'regularMarketDayLow','regularMarketDayHigh','fiftyTwoWeekLow','fiftyTwoWeekHigh','dividendDate','earningsTimestamp','earningsTimestampStart','earningsTimestampEnd','isEarningsDateEstimate'
];
const unwrap=v=>v&&typeof v==='object'&&'raw' in v?v.raw:v;

export function rateLimitDelayMs(count,retryAfter){
 const seconds=Number(retryAfter);
 return Number.isFinite(seconds)&&seconds>0?seconds*1000:Math.min(30*60000,60000*2**Math.min(Math.max(0,count),4));
}

export function shouldOpenCircuit(consecutiveFailures){return consecutiveFailures>=3;}
export function requestSignal(signal,timeoutMs){const timeout=AbortSignal.timeout(timeoutMs);return signal?AbortSignal.any([signal,timeout]):timeout;}

function requestUrl(input){return new URL(typeof input==='string'||input instanceof URL?input:input.url);}

export class YahooProvider{
 constructor({timeoutMs=12000,batchSize=25}={}){
  this.timeoutMs=timeoutMs;this.batchSize=batchSize;this.raw=new Map();this.consecutiveFailures=0;this.pauseUntil=0;this.circuitUntil=0;
  this.health={name:'Yahoo Finance (unofficial)',status:'IDLE',totalRequests:0,successfulRequests:0,failedRequests:0,rateLimitCount:0,lastStatus:null,lastSuccessfulRequest:null,lastActualQuoteTimestamp:null,lastError:null,responseTimesMs:[]};
  this.yahoo=new YahooFinance({suppressNotices:['yahooSurvey'],fetch:this.#fetch.bind(this)});
 }

 async #fetch(input,init={}){
  let url=requestUrl(input),tracked=HOSTS.has(url.hostname)&&url.pathname==='/v7/finance/quote';
  if(tracked){
   url.searchParams.set('overnightPrice','true');url.searchParams.set('fields',QUOTE_FIELDS.join(','));
   input=input instanceof Request?new Request(url,input):url;
  }
  const started=Date.now();if(tracked)this.health.totalRequests++;
  try{
   const signal=requestSignal(init.signal,this.timeoutMs);
   const response=await globalThis.fetch(input,{...init,signal});
   if(tracked){
    const elapsed=Date.now()-started;this.health.responseTimesMs.push(elapsed);if(this.health.responseTimesMs.length>100)this.health.responseTimesMs.shift();
    this.health.lastStatus=response.status;
    if(response.status===429){
     this.health.rateLimitCount++;this.pauseUntil=Date.now()+rateLimitDelayMs(this.health.rateLimitCount,response.headers.get('retry-after'));
    }
    if(response.ok){
     const body=await response.clone().json();
     for(const q of body.quoteResponse?.result||[]){
      if(typeof q.symbol!=='string')continue;const clean={};for(const [k,v] of Object.entries(q))if(QUOTE_FIELDS.includes(k)||['language','region','typeDisp','triggerable','tradeable','cryptoTradeable','exchangeTimezoneName','exchangeTimezoneShortName','gmtOffSetMilliseconds','priceHint','isCMEFuture'].includes(k))clean[k]=unwrap(v);
      this.raw.set(q.symbol,clean);
      const t=clean.regularMarketTime||clean.postMarketTime||clean.preMarketTime||clean.overnightMarketTime||clean.extendedMarketTime;
      if(t){const ms=typeof t==='number'&&t<1e12?t*1000:Date.parse(t);if(Number.isFinite(ms)&&(!this.health.lastActualQuoteTimestamp||ms>Date.parse(this.health.lastActualQuoteTimestamp)))this.health.lastActualQuoteTimestamp=new Date(ms).toISOString();}
     }
    }
   }
   return response;
  }catch(error){if(tracked)this.health.lastError=String(error.message).slice(0,180);throw error;}
 }

 available(now=Date.now()){return now>=Math.max(this.pauseUntil,this.circuitUntil);}

 async collect(symbols){
  const result=new Map(),errors=[];
  if(!this.available())return {quotes:result,errors:[`Yahoo paused until ${new Date(Math.max(this.pauseUntil,this.circuitUntil)).toISOString()}`],providerUnavailable:true};
  for(let i=0;i<symbols.length;i+=this.batchSize){
   if(!this.available())break;
   const batch=symbols.slice(i,i+this.batchSize);this.raw.clear();const started=Date.now();
   try{
    await this.yahoo.quote(batch,undefined,{validateResult:false});
    for(const symbol of batch){const raw=this.raw.get(symbol);if(raw)result.set(symbol,raw);}
    this.consecutiveFailures=0;this.health.successfulRequests++;this.health.lastSuccessfulRequest=new Date().toISOString();this.health.lastError=null;this.health.status='AVAILABLE';
   }catch(error){
    const message=String(error.message).slice(0,180);errors.push(message);this.consecutiveFailures++;this.health.failedRequests++;this.health.lastError=message;
    if(/\b429\b|too many requests/i.test(message)){this.health.rateLimitCount++;this.pauseUntil=Math.max(this.pauseUntil,Date.now()+30*60000);this.health.status='RATE_LIMITED';}
    else if(shouldOpenCircuit(this.consecutiveFailures)){this.circuitUntil=Date.now()+60000;this.health.status='CIRCUIT_OPEN';}
    else this.health.status='DEGRADED';
   }
   this.health.lastBatchLatencyMs=Date.now()-started;
  }
  const absent=symbols.filter(s=>!result.has(s));if(absent.length)errors.push(`No fresh Yahoo result: ${absent.join(', ')}`);
  return {quotes:result,errors,providerUnavailable:result.size===0};
 }

 async comparisonFundamentals(symbol){
  const data=await this.yahoo.quoteSummary(symbol,{
   modules:['summaryDetail','defaultKeyStatistics','price','financialData']
  },{validateResult:false});
  return normalizeFundamentals(symbol,data);
 }

 async chart(symbol,options){return this.yahoo.chart(symbol,options);}

 status(){
  const times=this.health.responseTimesMs,averageResponseTimeMs=times.length?Math.round(times.reduce((a,b)=>a+b,0)/times.length):null;
  return {...this.health,averageResponseTimeMs,responseTimesMs:undefined,pauseUntil:this.pauseUntil>Date.now()?new Date(this.pauseUntil).toISOString():null,circuitUntil:this.circuitUntil>Date.now()?new Date(this.circuitUntil).toISOString():null,requestedFields:QUOTE_FIELDS};
 }
}

export {QUOTE_FIELDS};

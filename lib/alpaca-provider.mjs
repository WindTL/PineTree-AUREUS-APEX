import {marketProfile,sessionAtNow} from './market-time.mjs';

export class AlpacaProvider{
 constructor({timeoutMs=10000}={}){
  this.timeoutMs=timeoutMs;this.key=process.env.APCA_API_KEY_ID||'';this.secret=process.env.APCA_API_SECRET_KEY||'';this.assets=null;this.assetsAt=0;
  this.health={name:'Alpaca Basic overnight',configured:Boolean(this.key&&this.secret),status:this.key&&this.secret?'IDLE':'NOT_CONFIGURED',totalRequests:0,successfulRequests:0,failedRequests:0,lastSuccessfulRequest:null,lastActualQuoteTimestamp:null,lastError:null,feed:'overnight',documentedDelaySeconds:900};
 }

 headers(){return {'APCA-API-KEY-ID':this.key,'APCA-API-SECRET-KEY':this.secret};}

 async request(url){
  this.health.totalRequests++;const started=Date.now();
  try{
   const response=await fetch(url,{headers:this.headers(),signal:AbortSignal.timeout(this.timeoutMs)});this.health.lastStatus=response.status;this.health.lastResponseTimeMs=Date.now()-started;
   if(!response.ok)throw Error(`HTTP ${response.status}`);
   this.health.successfulRequests++;this.health.lastSuccessfulRequest=new Date().toISOString();this.health.lastError=null;return response.json();
  }catch(error){this.health.failedRequests++;this.health.lastError=String(error.message).slice(0,160);throw error;}
 }

 async eligibleAssets(){
  if(this.assets&&Date.now()-this.assetsAt<12*3600000)return this.assets;
  const rows=await this.request('https://paper-api.alpaca.markets/v2/assets?status=active&asset_class=us_equity');
  this.assets=new Set((Array.isArray(rows)?rows:[]).filter(a=>a.overnight_tradable===true).map(a=>a.symbol));this.assetsAt=Date.now();return this.assets;
 }

 async collect(symbols,yahooRaw){
  const candidates=new Map();if(!this.health.configured)return {candidates,warning:null};
  const eligibleByType=symbols.filter(s=>{const raw=yahooRaw.get(s)||{symbol:s};const p=marketProfile(raw);return p.kind==='US_EQUITY'&&sessionAtNow(p)==='OVERNIGHT';});
  if(!eligibleByType.length){this.health.status='IDLE_OUTSIDE_OVERNIGHT';return {candidates,warning:null};}
  try{
   const assets=await this.eligibleAssets(),eligible=eligibleByType.filter(s=>assets.has(s));
   if(!eligible.length){this.health.status='AVAILABLE_NO_ELIGIBLE_SYMBOLS';return {candidates,warning:'Alpaca returned no verified overnight_tradable assets for this request'};}
   const url=new URL('https://data.alpaca.markets/v2/stocks/trades/latest');url.searchParams.set('symbols',eligible.join(','));url.searchParams.set('feed','overnight');
   const body=await this.request(url);const fetchedTimestamp=new Date().toISOString();
   for(const [symbol,trade] of Object.entries(body.trades||{})){
    if(!assets.has(symbol)||typeof trade?.p!=='number'||!trade.t)continue;
    const c={price:trade.p,quoteTimestamp:trade.t,fetchedTimestamp,session:'OVERNIGHT',source:'Alpaca Basic overnight · 15m delayed',sourceField:'latestTrade.p',venue:'DERIVED_OVERNIGHT',delaySeconds:900,providerChange:null,providerChangePercent:null,realtimeEvidence:false,sourceEvidence:'Alpaca Free Plan latest trades are documented as 15-minute delayed'};
    candidates.set(symbol,[c]);
    if(!this.health.lastActualQuoteTimestamp||Date.parse(trade.t)>Date.parse(this.health.lastActualQuoteTimestamp))this.health.lastActualQuoteTimestamp=new Date(trade.t).toISOString();
   }
   this.health.status='AVAILABLE';return {candidates,warning:null};
  }catch(error){this.health.status='UNAVAILABLE';return {candidates,warning:`Optional Alpaca feed unavailable: ${String(error.message).slice(0,120)}`};}
 }

 status(){return {...this.health,credentialsPresent:this.health.configured};}
}

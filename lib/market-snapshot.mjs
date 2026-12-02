import {sessionAtNow,tradingDate} from './market-time.mjs';

// AUREUS APEX V10.1 market-data input. Whitelist fields; never serialize provider credentials.
const positive=v=>typeof v==='number'&&Number.isFinite(v)&&v>0;
const finite=v=>typeof v==='number'&&Number.isFinite(v)?v:null;
const str=v=>typeof v==='string'?v:null;
function time(v){if(typeof v!=='string')return null;const n=Date.parse(v);return Number.isFinite(n)?new Date(n).toISOString():null;}
function point(p,profile,now,requestStarted){
 if(!positive(p?.price))return null;
 const ts=time(p.quoteTimestamp),fetch=time(p.fetchedTimestamp);
 if(!ts||Date.parse(ts)>now+60000)return null;
 const age=Math.max(0,Math.floor((now-Date.parse(ts))/1000));
 const current=profile?sessionAtNow(profile,now):'UNKNOWN';
 const trade=profile?tradingDate(now,profile,current):null;
 const same=current===p.session&&trade!=null&&trade===p.tradingDate;
 // Re-evaluate age/session at export; never promote an old provider label.
 let freshness=p.freshnessStatus||'UNVERIFIED';
 if(age>7*86400)freshness='STALE';
 else if(!same)freshness='HISTORICAL';
 else if(age>600)freshness='STALE';
 const type=p.quoteType||(['regularMarketPrice','preMarketPrice','postMarketPrice','overnightMarketPrice','extendedMarketPrice'].includes(p.sourceField)?'PROVIDER_PRICE_OBSERVATION':'UNVERIFIED_PRICE_TYPE');
 return {price:p.price,currency:str(p.currency),quote_timestamp:ts,fetch_time:fetch,trading_date:str(p.tradingDate),session:str(p.session),source:str(p.source),source_field:str(p.sourceField),venue:str(p.venue),quote_type:type,quote_timestamp_meaning:str(p.timestampMeaning),provider_source_evidence:str(p.sourceEvidence),delay_seconds:finite(p.delaySeconds),age_seconds:age,freshness,original_freshness:str(p.freshnessStatus),validation_status:str(p.validationStatus),current_session_match:same,observation_fetched_before_request:fetch?Date.parse(fetch)<requestStarted:null,reference_price:finite(p.referencePrice),reference_timestamp:time(p.referenceTimestamp),reference_type:str(p.referenceType),reference_timestamp_status:str(p.referenceTimestampStatus),change:finite(p.change),change_percent:finite(p.changePercent),provider_change_percent:finite(p.providerChangePercent),change_percent_difference:finite(p.changePercentDifference)};
}
export function buildMarketSnapshot(symbols,result,{requestStarted=Date.now(),now=Date.now()}={}){
 const rows=[...new Set(symbols)].map(symbol=>{
  const q=result.quotes?.[symbol],profile=q?.profile;
  const p=x=>point(x,profile,now,requestStarted);
  const latest=p(q?.latest),regular=p(q?.regular),pre=p(q?.pre),post=p(q?.post),overnight=p(q?.overnight),extended=p(q?.extended);
  const current=profile?sessionAtNow(profile,now):'UNKNOWN';
  const raw=q?.diagnostics?.rawFields;
  return {symbol,currency:str(raw?.currency)||str(latest?.currency)||str(q?.currency)||null,exchange:str(q?.exchange),mic:null,market:str(q?.market),asset_type:str(q?.quoteType),venue:str(q?.venue),current_session:current,provider_session_status:str(q?.currentSessionStatus)||'NO_QUOTE',export_status:latest?.freshness||'NO_QUOTE',latest,regular,pre_market:pre,after_hours:post,overnight,extended,closed:current==='CLOSED'?latest:null,previous_close:regular?.reference_type==='PREVIOUS_REGULAR_CLOSE_PROVIDER'?regular.reference_price:null,previous_close_timestamp:regular?.reference_type==='PREVIOUS_REGULAR_CLOSE_PROVIDER'?regular.reference_timestamp:null,previous_close_timestamp_status:regular?.reference_type==='PREVIOUS_REGULAR_CLOSE_PROVIDER'?regular.reference_timestamp_status:null,provider_reported_previous_close:finite(raw?.regularMarketPreviousClose),day_low:finite(q?.dayLow),day_high:finite(q?.dayHigh),week_52_low:finite(q?.weekLow),week_52_high:finite(q?.weekHigh),dividend_payment_date:time(q?.divPayment),earnings_date:time(q?.earnings),overnight_eligible:q?.usOvernightEligible===true,anomalies:Array.isArray(q?.diagnostics?.anomalies)?q.diagnostics.anomalies.filter(v=>typeof v==='string'):[]};
 });
 const fxRows=rows.filter(r=>['CADUSD=X','USDCAD=X'].includes(r.symbol)).map(r=>({symbol:r.symbol,raw_pair:r.symbol==='CADUSD=X'?'CAD/USD':'USD/CAD',raw_observation:r.latest,usd_cad:positive(r.latest?.price)?(r.symbol==='CADUSD=X'?1/r.latest.price:r.latest.price):null,conversion:r.symbol==='CADUSD=X'?'RECIPROCAL':'DIRECT',freshness:r.latest?.freshness||'NO_QUOTE'}));
 return {schema:'aureus_apex_market_snapshot',schema_version:'1.0',target_project:'AUREUS APEX v10.1',dashboard_version:result.version||null,exported_at:new Date(now).toISOString(),requested_at:new Date(requestStarted).toISOString(),request_completed_at:time(result.fetchedAt),timezone:'America/Toronto',source:'PineTree AUREUS APEX local market data service',scope:'Requested watchlist and supplemental market symbols only; no portfolio or orders',notes:['Quote timestamps are provider observation times; export/request times are not trade times.','The server may reuse recent cache entries or older retained observations; see observation_fetched_before_request and age_seconds.','Use verified regular-session references for valuation and limit analysis; extended quotes are separate, not regular executable prices.','MIC is null when not available; do not infer exchange identity from ticker alone.','Freshness is a conservative export-time age/session check, not a guarantee of real-time data or independent validation.','Null means unknown or unavailable; no missing value is converted to zero.','FX USD/CAD is CAD per 1 USD; source observation is preserved.'],coverage:{requested:rows.length,with_latest:rows.filter(r=>r.latest).length,without_latest:rows.filter(r=>!r.latest).length,current_session_recent:rows.filter(r=>r.latest?.current_session_match&&['RECENT','REALTIME','DELAYED'].includes(r.latest.freshness)).length,historical_or_stale:rows.filter(r=>['HISTORICAL','STALE'].includes(r.latest?.freshness)).length,overnight_with_observation:rows.filter(r=>r.overnight).length,overnight_current_session:rows.filter(r=>r.overnight?.current_session_match&&['RECENT','REALTIME','DELAYED'].includes(r.overnight.freshness)).length},provider_warning:str(result.warning),fx_usd_cad:fxRows,quotes:rows};
}
export function snapshotFilename(now=Date.now()){
 const f=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Toronto',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 const p=Object.fromEntries(f.formatToParts(new Date(now)).map(x=>[x.type,x.value]));
 return 'AUREUS_APEX_Market_Prices_'+p.year+'-'+p.month+'-'+p.day+'_'+p.hour+p.minute+p.second+'_ET.json';
}

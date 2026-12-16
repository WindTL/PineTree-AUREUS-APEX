import {classifySession,closeTimestamp,dateKey,expectedReferenceDay,marketProfile,sessionAtNow,tradingDate,regularCloseMinute,minutesOfDay} from './market-time.mjs';

export const FRESHNESS=['REALTIME','DELAYED','RECENT','HISTORICAL','STALE','SESSION_NOT_SUPPORTED','PROVIDER_UNAVAILABLE','NO_QUOTE','UNVERIFIED'];
const CANDIDATE_FIELDS=[
 ['regularMarketPrice','regularMarketTime','regularMarketChange','regularMarketChangePercent','REGULAR'],
 ['preMarketPrice','preMarketTime','preMarketChange','preMarketChangePercent','PRE_MARKET'],
 ['postMarketPrice','postMarketTime','postMarketChange','postMarketChangePercent','AFTER_HOURS'],
 ['overnightMarketPrice','overnightMarketTime',null,'overnightMarketChangePercent','OVERNIGHT'],
 ['extendedMarketPrice','extendedMarketTime','extendedMarketChange','extendedMarketChangePercent',null]
];
const RAW_FIELDS=[
 'regularMarketVolume','averageDailyVolume3Month',
 'symbol','market','quoteType','currency','marketState','exchange','fullExchangeName','exchangeDataDelayedBy','sourceInterval','quoteSourceName','hasPrePostMarketData',
 'regularMarketPrice','regularMarketTime','regularMarketPreviousClose','regularMarketChange','regularMarketChangePercent',
 'preMarketPrice','preMarketTime','preMarketChange','preMarketChangePercent','preMarketSource',
 'postMarketPrice','postMarketTime','postMarketChange','postMarketChangePercent',
 'overnightMarketPrice','overnightMarketTime','overnightMarketChangePercent',
 'extendedMarketPrice','extendedMarketTime','extendedMarketChange','extendedMarketChangePercent',
 'fulldayPrice','fulldayChange','fulldayChangePercent','fulldayTime',
 'regularMarketDayLow','regularMarketDayHigh','fiftyTwoWeekLow','fiftyTwoWeekHigh','dividendDate','earningsTimestamp','earningsTimestampStart','earningsTimestampEnd','isEarningsDateEstimate'
];
const US_CLOCK_PROFILE=marketProfile({symbol:'AAPL',quoteType:'EQUITY',market:'us_market',exchange:'NMS',currency:'USD'});

const finite=v=>typeof v==='number'&&Number.isFinite(v);
const positive=v=>finite(v)&&v>0;
const iso=value=>{if(value==null)return null;const d=value instanceof Date?value:new Date(typeof value==='number'&&value<1e12?value*1000:value);return Number.isFinite(+d)?d.toISOString():null;};
const pct=(price,reference)=>positive(price)&&positive(reference)?(price/reference-1)*100:null;
const pointTime=p=>Date.parse(p?.quoteTimestamp||p?.time||0);
const aliasPoint=p=>p?{...p,time:p.quoteTimestamp,pct:p.changePercent}:null;

export function sanitizeRawQuote(raw={}){
 return Object.fromEntries(RAW_FIELDS.filter(k=>raw[k]!=null).map(k=>[k,raw[k] instanceof Date?raw[k].toISOString():raw[k]]));
}

function rawCandidate(raw,def,fetchedTimestamp){
 const [priceField,timeField,changeField,pctField,declaredSession]=def;
 return {
  price:raw[priceField],quoteTimestamp:iso(raw[timeField]),fetchedTimestamp,declaredSession,source:'Yahoo Finance',sourceField:priceField,
  venue:raw.fullExchangeName||raw.exchange||null,delaySeconds:finite(raw.exchangeDataDelayedBy)?raw.exchangeDataDelayedBy*60:null,
  providerChange:changeField&&finite(raw[changeField])?raw[changeField]:null,providerChangePercent:pctField&&finite(raw[pctField])?raw[pctField]:null,
  sourceEvidence:raw.quoteSourceName||null
 };
}

function candidateFailure(c,profile,now){
 if(!positive(c.price))return 'INVALID_PRICE';
 if(!c.quoteTimestamp)return 'MISSING_QUOTE_TIMESTAMP';
 const t=Date.parse(c.quoteTimestamp);if(!Number.isFinite(t))return 'INVALID_QUOTE_TIMESTAMP';
 if(t>now+60000)return 'FUTURE_TIMESTAMP';
 if(t<0)return 'INVALID_QUOTE_TIMESTAMP';
 const actual=classifySession(t,profile);
 const continuousRegular=c.declaredSession==='REGULAR'&&((profile.kind==='CRYPTO'&&actual==='CRYPTO_24_7')||(profile.kind==='FX'&&actual==='FX'));
 if(c.declaredSession&&actual!==c.declaredSession&&!continuousRegular)return `FIELD_SESSION_MISMATCH_${c.declaredSession}_VS_${actual}`;
 if(actual==='OVERNIGHT'&&!profile.supportsOvernight)return 'SESSION_NOT_SUPPORTED';
 if(['PRE_MARKET','AFTER_HOURS'].includes(actual)&&!profile.supportsExtended)return 'SESSION_NOT_SUPPORTED';
 if(['UNKNOWN','CLOSED'].includes(actual))return `TIMESTAMP_${actual}`;
 return null;
}

function freshness(c,profile,now){
 const age=now-Date.parse(c.quoteTimestamp),current=sessionAtNow(profile,now),sameDate=tradingDate(c.quoteTimestamp,profile,c.session)===tradingDate(now,profile,current);
 if(age>7*86400000)return 'STALE';
 if(current!==c.session||!sameDate)return 'HISTORICAL';
 if(finite(c.delaySeconds)&&c.delaySeconds>0)return 'DELAYED';
 if(c.realtimeEvidence===true||/real[ -]?time/i.test(c.sourceEvidence||''))return age<=10*60000?'REALTIME':'STALE';
 return age<=10*60000?'RECENT':age<=24*3600000?'HISTORICAL':'STALE';
}

function findRegularForDay(candidates,day,profile){
 return candidates.filter(c=>c.session==='REGULAR'&&dateKey(c.quoteTimestamp,profile.zone)===day).sort((a,b)=>pointTime(b)-pointTime(a))[0]||null;
}

function attachReference(c,raw,candidates,profile,now){
 const referenceDay=expectedReferenceDay(c.quoteTimestamp,profile,c.session);
 let referencePrice=null,referenceTimestamp=null,referenceType=null,referenceTimestampStatus=null;
 if(['FX','CRYPTO_24_7'].includes(c.session)&&c.sourceField==='regularMarketPrice'&&positive(raw.regularMarketPreviousClose)){
  referencePrice=raw.regularMarketPreviousClose;referenceType='CONTINUOUS_PROVIDER_PREVIOUS_CLOSE';referenceTimestampStatus='UNKNOWN_PROVIDER_BASELINE_TIME';
 }else if(c.session==='REGULAR'&&c.sourceField==='regularMarketPrice'&&positive(raw.regularMarketPreviousClose)&&referenceDay){
  referencePrice=raw.regularMarketPreviousClose;referenceTimestamp=closeTimestamp(referenceDay,profile);referenceType='PREVIOUS_REGULAR_CLOSE_PROVIDER';referenceTimestampStatus='CALENDAR_DERIVED';
 }else if(referenceDay){
  const regular=findRegularForDay(candidates,referenceDay,profile);
  if(regular&&regular.completedRegularBar!==false){referencePrice=regular.price;referenceTimestamp=regular.quoteTimestamp;referenceType=c.session==='AFTER_HOURS'?'SAME_DAY_REGULAR_CLOSE':'MOST_RECENT_REGULAR_CLOSE';referenceTimestampStatus=regular.timestampMeaning||'OBSERVED_QUOTE';}
 }
 const change=positive(referencePrice)?c.price-referencePrice:null,changePercent=pct(c.price,referencePrice);
 const mismatch=finite(changePercent)&&finite(c.providerChangePercent)?Math.abs(changePercent-c.providerChangePercent):null;
 let validationStatus='VALID';
 if(!positive(referencePrice))validationStatus='REFERENCE_UNVERIFIED';
 else if(mismatch!=null&&mismatch>0.10)validationStatus='CHANGE_MISMATCH';
 return aliasPoint({
  symbol:raw.symbol||null,price:c.price,currency:raw.currency||null,quoteType:c.quoteType||'PROVIDER_PRICE_OBSERVATION',timestampMeaning:c.timestampMeaning||'PROVIDER_OBSERVATION',completedRegularBar:c.completedRegularBar??null,quoteTimestamp:c.quoteTimestamp,fetchedTimestamp:c.fetchedTimestamp,
  tradingDate:tradingDate(c.quoteTimestamp,profile,c.session),session:c.session,source:c.source,sourceField:c.sourceField,venue:c.venue||null,
  delaySeconds:finite(c.delaySeconds)?c.delaySeconds:null,referencePrice,referenceTimestamp,referenceType,referenceTimestampStatus,
  change,changePercent,providerChange:c.providerChange??null,providerChangePercent:c.providerChangePercent??null,changePercentDifference:mismatch,
  validationStatus,freshnessStatus:freshness(c,profile,now),sourceEvidence:c.sourceEvidence||null
 });
}

function currentCoverageStatus(profile,latest,now){
 if(!profile.supportsOvernight&&['CA_EQUITY','INDEX'].includes(profile.kind)&&sessionAtNow(US_CLOCK_PROFILE,now)==='OVERNIGHT')return 'SESSION_NOT_SUPPORTED';
 const current=sessionAtNow(profile,now);
 if(current==='OVERNIGHT'&&!profile.supportsOvernight)return 'SESSION_NOT_SUPPORTED';
 if(['CLOSED','UNKNOWN'].includes(current))return latest?'HISTORICAL':'NO_QUOTE';
 if(!latest)return 'NO_QUOTE';
 const same=latest.session===current&&tradingDate(latest.quoteTimestamp,profile,latest.session)===tradingDate(now,profile,current);
 return same?latest.freshnessStatus:'NO_QUOTE';
}

function chooseLatest(points){
 const priority={OVERNIGHT:5,AFTER_HOURS:4,REGULAR:3,PRE_MARKET:2,CRYPTO_24_7:1,FX:1};
 return [...points].sort((a,b)=>pointTime(b)-pointTime(a)||(priority[b.session]||0)-(priority[a.session]||0))[0]||null;
}

export function normalizeYahooQuote(raw={},options={}){
 const now=Number(options.now??Date.now()),fetchedTimestamp=iso(options.fetchedTimestamp??now),profile=marketProfile(raw),rejected=[],base=[];
 for(const def of CANDIDATE_FIELDS){
  if(raw[def[0]]==null&&raw[def[1]]==null)continue;
  const c=rawCandidate(raw,def,fetchedTimestamp),failure=candidateFailure(c,profile,now);
  if(failure){rejected.push({...c,rejectionReason:failure});continue;}
  c.session=classifySession(c.quoteTimestamp,profile);base.push(c);
 }
 for(const value of options.extraCandidates||[]){
  const c={...value,quoteTimestamp:iso(value.quoteTimestamp||value.time),fetchedTimestamp:iso(value.fetchedTimestamp||fetchedTimestamp),declaredSession:value.session||value.declaredSession||null};
  const failure=candidateFailure(c,profile,now);
  if(failure){rejected.push({...c,rejectionReason:failure});continue;}
  c.session=classifySession(c.quoteTimestamp,profile);base.push(c);
 }
 const deduped=[];
 for(const c of base.sort((a,b)=>pointTime(a)-pointTime(b))){
  const i=deduped.findIndex(x=>x.source===c.source&&x.sourceField===c.sourceField&&x.quoteTimestamp===c.quoteTimestamp);
  if(i>=0)deduped[i]=c;else deduped.push(c);
 }
 const accepted=deduped.map(c=>attachReference(c,raw,deduped,profile,now));
 const latest=chooseLatest(accepted),regular=chooseLatest(accepted.filter(c=>c.session==='REGULAR'));
 const bySession=session=>chooseLatest(accepted.filter(c=>c.session===session));
 const fullDayPct=finite(raw.fulldayChangePercent)?raw.fulldayChangePercent:null,fullDayImpliedReference=positive(raw.fulldayPrice)&&finite(fullDayPct)?raw.fulldayPrice/(1+fullDayPct/100):null;
 const providerUnavailable=options.providerUnavailable===true;
 const dayLow=positive(raw.regularMarketDayLow)?raw.regularMarketDayLow:null,dayHigh=positive(raw.regularMarketDayHigh)?raw.regularMarketDayHigh:null;
 const rangePoint=accepted.find(p=>p.sourceField==='regularMarketPrice'&&p.session==='REGULAR'&&p.validationStatus==='VALID');
 const regularRange=rangePoint&&rangePoint.currency&&dayLow!==null&&dayHigh!==null&&
  dayLow<=rangePoint.price&&rangePoint.price<=dayHigh?{low:dayLow,high:dayHigh,currency:rangePoint.currency,
   tradingDate:rangePoint.tradingDate,quoteTimestamp:rangePoint.quoteTimestamp,source:rangePoint.source}:null;
 const output={
  symbol:raw.symbol||null,currency:raw.symbol?.endsWith('=X')?'FX':raw.quoteType==='INDEX'?'PTS':raw.currency||'',quoteType:raw.quoteType||null,market:raw.market||null,
  state:raw.marketState||'UNKNOWN',venue:raw.fullExchangeName||raw.exchange||null,exchange:raw.exchange||null,quoteSourceName:raw.quoteSourceName||null,
  delaySeconds:finite(raw.exchangeDataDelayedBy)?raw.exchangeDataDelayedBy*60:null,profile,usOvernightEligible:profile.supportsOvernight,
  latest,regular,pre:bySession('PRE_MARKET'),post:bySession('AFTER_HOURS'),overnight:bySession('OVERNIGHT'),extended:chooseLatest(accepted.filter(c=>['PRE_MARKET','AFTER_HOURS','OVERNIGHT'].includes(c.session))),
  dayLow,dayHigh,regularRange,
  weekLow:positive(raw.fiftyTwoWeekLow)?raw.fiftyTwoWeekLow:null,weekHigh:positive(raw.fiftyTwoWeekHigh)?raw.fiftyTwoWeekHigh:null,
  divPayment:iso(raw.dividendDate),earnings:iso(raw.earningsTimestamp??raw.earningsTimestampStart),earningsEnd:iso(raw.earningsTimestampEnd),earningsEstimated:raw.isEarningsDateEstimate===true,
  fetchedTimestamp,currentSession:sessionAtNow(profile,now),currentSessionStatus:providerUnavailable?'PROVIDER_UNAVAILABLE':currentCoverageStatus(profile,latest,now),
  diagnostics:{rawFields:sanitizeRawQuote(raw),acceptedCandidates:accepted,rejectedCandidates:rejected,selectedSourceField:latest?.sourceField||null,selectionReason:latest?'Newest timestamped candidate that passed price, timestamp, asset and session validation':'No candidate passed validation',providerFullDay:{price:positive(raw.fulldayPrice)?raw.fulldayPrice:null,change:finite(raw.fulldayChange)?raw.fulldayChange:null,changePercent:fullDayPct,impliedReferencePrice:fullDayImpliedReference,timestamp:iso(raw.fulldayTime),usedForUnifiedChange:false},anomalies:[]}
 };
 if(positive(raw.fulldayPrice)&&!iso(raw.fulldayTime))output.diagnostics.anomalies.push('FULLDAY_PRICE_HAS_NO_INDEPENDENT_TIMESTAMP');
 if(positive(raw.fulldayPrice)&&finite(raw.fulldayChange)&&Math.abs((raw.fulldayPrice-raw.fulldayChange)-(fullDayImpliedReference??raw.fulldayPrice-raw.fulldayChange))>0.01)output.diagnostics.anomalies.push('FULLDAY_CHANGE_AND_PERCENT_IMPLY_DIFFERENT_REFERENCES');
 if(regular?.changePercentDifference>0.10)output.diagnostics.anomalies.push('REGULAR_PROVIDER_CHANGE_MISMATCH');
 if(finite(raw.exchangeDataDelayedBy)&&raw.exchangeDataDelayedBy>0&&/real[ -]?time/i.test(raw.quoteSourceName||''))output.diagnostics.anomalies.push('PROVIDER_DELAY_FLAG_CONFLICTS_WITH_SOURCE_LABEL');
 return output;
}

export function mergeQuoteSnapshots(oldQuote,newQuote,now=Date.parse(newQuote?.fetchedTimestamp)||Date.now()){
 if(!newQuote)return oldQuote;
 const out={...oldQuote,...newQuote},profile=out.profile;
 for(const field of ['regular','pre','post','overnight','extended','latest']){
  const old=oldQuote?.[field],fresh=newQuote[field];
  if(old&&(!fresh||pointTime(old)>pointTime(fresh)))out[field]=old;
 }
 // Latest may be FX or CRYPTO_24_7, neither of which occupies an equity session slot.
 out.latest=chooseLatest([out.latest,out.regular,out.pre,out.post,out.overnight,out.extended].filter(Boolean));
 if(profile){
  for(const field of ['regular','pre','post','overnight','extended','latest']){
   const p=out[field];if(!p)continue;
   out[field]={...p,freshnessStatus:freshness({...p,realtimeEvidence:p.freshnessStatus==='REALTIME'},profile,now)};
   // Recover the reference only from a retained regular quote on the expected day.
   const r=out.regular,day=expectedReferenceDay(p.quoteTimestamp,profile,p.session);
   if(['PRE_MARKET','AFTER_HOURS','OVERNIGHT'].includes(p.session)&&!positive(p.referencePrice)&&r&&day&&dateKey(r.quoteTimestamp,profile.zone)===day&&r.completedRegularBar!==false){
    const changePercent=pct(p.price,r.price),diff=finite(p.providerChangePercent)?Math.abs(changePercent-p.providerChangePercent):null;
    out[field]={...out[field],referencePrice:r.price,referenceTimestamp:r.quoteTimestamp,referenceType:p.session==='AFTER_HOURS'?'SAME_DAY_REGULAR_CLOSE':'MOST_RECENT_REGULAR_CLOSE',referenceTimestampStatus:r.timestampMeaning||'OBSERVED_QUOTE',change:p.price-r.price,changePercent,pct:changePercent,changePercentDifference:diff,validationStatus:diff!=null&&diff>0.10?'CHANGE_MISMATCH':'VALID'};
   }
  }
  out.currentSession=sessionAtNow(profile,now);
  out.currentSessionStatus=newQuote.currentSessionStatus==='PROVIDER_UNAVAILABLE'?'PROVIDER_UNAVAILABLE':currentCoverageStatus(profile,out.latest,now);
 }
 return out;
}

// Chart fallback is based on explicit provider quote time or a completed 5-minute
// regular bar. Never assign a fetch timestamp to a price.
export function chartFallbackCandidates(raw,chart,now=Date.now()){
 const profile=marketProfile(raw),meta=chart?.meta||{},candidates=[];
 if(meta.symbol&&meta.symbol!==raw.symbol||meta.currency&&raw.currency&&meta.currency!==raw.currency)return candidates;
 const ts=iso(meta.regularMarketTime),p=meta.regularMarketPrice;
 if(positive(p)&&ts&&['REGULAR','FX','CRYPTO_24_7'].includes(classifySession(ts,profile))){
  candidates.push({price:p,quoteTimestamp:ts,source:'Yahoo Chart',sourceField:'chart.meta.regularMarketPrice',session:classifySession(ts,profile),quoteType:'PROVIDER_PRICE_OBSERVATION',delaySeconds:null});
 }
 if(['US_EQUITY','CA_EQUITY','INDEX'].includes(profile.kind)){
  const last=(chart?.quotes||[]).map(b=>({price:b.close,quoteTimestamp:iso(b.date)})).filter(b=>positive(b.price)&&b.quoteTimestamp&&Date.parse(b.quoteTimestamp)+300000<=now&&classifySession(b.quoteTimestamp,profile)==='REGULAR'&&minutesOfDay(b.quoteTimestamp,profile.zone)+5===regularCloseMinute(dateKey(b.quoteTimestamp,profile.zone),profile)).sort((a,b)=>pointTime(b)-pointTime(a))[0];
  if(last)candidates.push({...last,source:'Yahoo Chart · completed 5m closing bar',sourceField:'chart.quotes.close',session:'REGULAR',quoteType:'BAR_CLOSE',timestampMeaning:'BAR_START',completedRegularBar:true,delaySeconds:null});
 }
 return candidates;
}

export function diagnosticsRow(quote){
 const p=quote?.latest||{};return {symbol:quote?.symbol||null,price:p.price??null,changePercent:p.changePercent??null,regularPrice:quote?.regular?.price??null,regularChangePercent:quote?.regular?.changePercent??null,previousClose:quote?.regular?.referencePrice??null,referencePrice:p.referencePrice??null,quoteTimestamp:p.quoteTimestamp??null,session:p.session??null,source:p.source??null,sourceField:p.sourceField??null,freshnessStatus:p.freshnessStatus??quote?.currentSessionStatus??'NO_QUOTE',validationStatus:p.validationStatus??null,anomalies:(quote?.diagnostics?.anomalies||[]).join('|')};
}

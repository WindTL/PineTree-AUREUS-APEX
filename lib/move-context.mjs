import {dateKey,minutesOfDay,isTradingDay,regularCloseMinute,marketProfile} from './market-time.mjs';

export const BAR=300000;
export const THRESHOLDS=[100000,500000,1000000];
const positive=x=>Number.isFinite(x)&&x>0;
export const benchmarks=q=>q?.profile?.kind==='CA_EQUITY'?['^GSPTSE']:q?.profile?.kind==='US_EQUITY'?['^GSPC','^IXIC']:[];
export const names={'^GSPC':'S&P 500','^IXIC':'Nasdaq','^GSPTSE':'TSX'};
export function inSession(start,profile){
  if(!Number.isSafeInteger(start)||start<0||start>8e15||start%BAR)return false;
  const day=dateKey(start,profile.zone), slot=minutesOfDay(start,profile.zone);
  return isTradingDay(day,profile)&&slot>=570&&slot+5<=regularCloseMinute(day,profile);
}

// Require a later provider observation. A partial last bar is never evidence.
export function closedBars(raw,symbol,now){
  if(raw?.meta?.symbol!==symbol || !Array.isArray(raw.quotes))return null;
  const profile=symbol==='^GSPTSE'?{kind:'CA_EQUITY',zone:'America/Toronto',calendar:'CA'}:
    marketProfile({...raw.meta,symbol});
  const currency=profile.kind==='CA_EQUITY'?'CAD':'USD';
  if(raw.meta.currency!==currency)return null;
  const rows=raw.quotes.filter(r=>r?.date && positive(r.close)).map(r=>({t:+new Date(r.date),open:r.open,close:r.close}))
    .filter(r=>Number.isFinite(r.t)&&r.t<=now).sort((a,b)=>a.t-b.t);
  const last=rows.at(-1)?.t;
  if(!last)return null;
  const day=dateKey(last,profile.zone), bars=[], seen=new Set();
  for(const {t,open,close} of rows){
    if(t+BAR>last || t%BAR || !positive(open) || dateKey(t,profile.zone)!==day || !inSession(t,profile))continue;
    if(seen.has(t))return null;
    seen.add(t);
    bars.push({start:t,move:(close/open-1)*100});
  }
  return bars.length?{symbol,currency,day,bars}:null;
}

const validatedBars=new WeakMap();
export function windows(q,chart,now){
  const r=q?.regular, series=chart?.sessions;
  if(!benchmarks(q).length || !series || series.symbol!==q.symbol || r?.symbol!==q.symbol ||
     r.session!=='REGULAR'||r.validationStatus!=='VALID'||r.currency!==series.currency||
     series.day!==r.tradingDate || !Array.isArray(series.bars) || Date.parse(r.quoteTimestamp)>now)return [];
  let checked=validatedBars.get(series);
  if(!checked){
    checked=series.bars.filter(b=>Number.isFinite(b.move)&&inSession(b.start,q.profile)&&dateKey(b.start,q.profile.zone)===series.day);
    validatedBars.set(series,checked);
  }
  const asOf=Math.min(now,Date.parse(r.quoteTimestamp));
  return checked.filter(b=>b.start+BAR<=asOf);
}

export function compareWindow(q,bar,chart){
  const peers=benchmarks(q).map(symbol=>{
    const s=chart(symbol)?.sessions;
    const b=s?.symbol===symbol && s.currency===q.regular.currency && s.day===q.regular.tradingDate?
      s.bars.find(x=>x.start===bar.start):null;
    return {symbol,move:Number.isFinite(b?.move)?b.move:null};
  });
  const available=peers.filter(p=>p.move!==null);
  const main=available[0], gap=main?bar.move-main.move:null;
  const sign=v=>Math.abs(v)<.05?0:Math.sign(v);
  const direction=sign(bar.move), directions=available.map(p=>sign(p.move));
  let label='大盤資料不足';
  if(main){
    if(!direction)label='個股持平';
    else if(directions.every(d=>!d))label='大盤持平，個股異動';
    else if(directions.includes(1)&&directions.includes(-1))label='指數分歧';
    else if(!directions.includes(direction))label='逆大盤';
    else if(Math.abs(bar.move)-Math.max(...available.map(p=>Math.abs(p.move)))>=.5)label='同向，個股波動較大';
    else label=direction>0?'與大盤同漲':'與大盤同跌';
  }
  return {peers,main,gap,label};
}

// Classify only prints at a valid preceding best quote. Ambiguous prints
// remain in the denominator, never silently attributed to either side.
export function tradeSide(price,bid,ask,ageMs){
  if(!positive(bid)||!positive(ask)||ask<=bid||!(ageMs>0 && ageMs<=2000))return 'unknown';
  return price===ask?'buy':price===bid?'sell':'unknown';
}
// Require observations close to both targets. Do not extend a window or
// infer post-trade behaviour from the close of an unfinished interval.
function responseAround(prints,event,start){
  const at=target=>{
    if(target<start||target>=start+BAR)return null;
    let best=null;
    for(const p of prints){
      if(p.regular===false || p.time>target || target-p.time>5000)continue;
      if(!best || best.time<p.time)best=p;
    }
    return best?.price;
  };
  const before=at(event.time-30000),after=at(event.time+30000);
  return {...event,before:before?(event.price/before-1)*100:null,after:after?(after/event.price-1)*100:null};
}

export function summarize(prints,start,minimum){
  if(!Array.isArray(prints)||!prints.length||!THRESHOLDS.includes(minimum))return null;
  const totals={buy:0,sell:0,unknown:0};
  const large=[];
  for(const p of prints){
    if(!positive(p.price)||!Number.isSafeInteger(p.size)||p.size<=0||!Object.hasOwn(totals,p.side)||
        !Number.isFinite(p.time)||p.time<start||p.time>=start+BAR)return null;
    const amount=p.price*p.size;
    if(!Number.isFinite(amount))return null;
    if(amount<minimum)continue;
    totals[p.side]+=amount;
    large.push({...p,amount});
  }
  const total=totals.buy+totals.sell+totals.unknown;
  const side=!total?'none':totals.buy>=total*.6?'buy':totals.sell>=total*.6?'sell':totals.unknown>=total*.4?'unknown':'mixed';
  const minutes=new Set(large.filter(p=>p.side===side).map(p=>Math.floor((p.time-start)/60000)));
  const consecutive=['buy','sell'].includes(side) && [...minutes].some(m=>minutes.has(m+1));
  const largest=large.sort((a,b)=>b.amount-a.amount).slice(0,3).map(p=>responseAround(prints,p,start));
  return {totals,side,consecutive,count:large.length,largest};
}

export const CSV_HEADER='symbol,currency,id,time,price,size,quoteTime,bid,ask';
export function readTapeCSV(text,symbol,currency,start){
  const rows=text.trim().split(/\r?\n/);
  if(rows.shift()!==CSV_HEADER || rows.length>100000)throw Error('欄位格式錯誤或超過十萬筆');
  const seen=new Set(), prints=[];
  const timestamp=s=>/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(s)?Date.parse(s):NaN;
  for(const line of rows){
    const fields=line.split(','), [s,c,id,t,p,n,qt,bid,ask]=fields;
    const time=timestamp(t),price=Number(p),size=Number(n);
    if(fields.length!==9 || s!==symbol || c!==currency || !id || seen.has(id) ||
       !Number.isFinite(time)||!positive(price)||!Number.isSafeInteger(size)||size<=0)
      throw Error('請核對代號、幣別、成交編號、時間和量價');
    seen.add(id);
    if(time>=start&&time<start+BAR)prints.push({time,price,size,side:tradeSide(price,+bid,+ask,time-timestamp(qt))});
  }
  if(!prints.length)throw Error('所選時段沒有成交紀錄');
  return prints;
}

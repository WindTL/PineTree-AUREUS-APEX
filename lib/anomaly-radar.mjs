import {dateKey, minutesOfDay, isTradingDay, regularCloseMinute, expectedReferenceDay, tradingDate} from './market-time.mjs';
import {freshness, momentum, validPoint} from './market-intelligence.mjs';

export const SIGNALS={surge:'急升',drop:'急跌',volume:'異常放量',high:'52 週突破',pullback:'大幅回調',reversal:'日內反轉'};
const minute=60000;
const change=(v,b)=>(v/b-1)*100;
const tradable=q=>['US_EQUITY','CA_EQUITY'].includes(q?.profile?.kind);
const fresh=(q,p,now)=>validPoint(p,now) && p.symbol===q.symbol && p.validationStatus==='VALID' && p.currency &&
  ['REALTIME','RECENT'].includes(freshness(q,p,now)) && !(p.delaySeconds>0) &&
  p.timestampMeaning==='PROVIDER_OBSERVATION' && Date.parse(p.quoteTimestamp)<=now &&
  now-Date.parse(p.quoteTimestamp)<=5*minute && p.tradingDate===tradingDate(p.quoteTimestamp,q.profile,p.session) &&
  Number.isFinite(p.referencePrice) && p.referencePrice>0 && p.referenceTimestamp &&
  dateKey(p.referenceTimestamp,q.profile.zone)===expectedReferenceDay(p.quoteTimestamp,q.profile,p.session);

// Compare a completed 5-minute bar with the same exchange-local slot, never a full day.
export function volumeWindow(result, q, now) {
  const p=q?.regular, profile=q?.profile;
  if(!tradable(q) || !fresh(q,p,now) || p.session!=='REGULAR' ||
      result?.meta?.symbol!==q.symbol || result.meta.currency!==p.currency) return null;
  const asOf=Date.parse(p.quoteTimestamp);
  const end=Math.floor(asOf/(5*minute))*5*minute, start=end-5*minute;
  const slot=minutesOfDay(start,profile.zone), day=dateKey(start,profile.zone);
  if(slot<570 || slot>=regularCloseMinute(day,profile) || day!==p.tradingDate) return null;
  const splitDays=Object.values(result.events?.splits||{}).map(s=>s?.date && dateKey(s.date,profile.zone));
  if(splitDays.some(d=>!d))return null;
  const byDate=new Map();
  for(const bar of result.quotes||[]){
    const t=+new Date(bar.date);
    if(!bar.date || !Number.isFinite(t) || t>start || (start-t)%(60*minute)!==0)continue;
    if(minutesOfDay(t,profile.zone)!==slot)continue;
    const d=dateKey(t,profile.zone);
    if(!isTradingDay(d,profile) || slot>=regularCloseMinute(d,profile) ||
        splitDays.some(s=>s>d && s<=day))continue;
    if(byDate.has(d))return null;
    if(Number.isFinite(bar.volume) && bar.volume>=0)byDate.set(d,bar.volume);
  }
  const volume=byDate.get(day);
  if(!Number.isFinite(volume))return null;
  byDate.delete(day);
  const prior=[...byDate].sort(([a],[b])=>b.localeCompare(a)).slice(0,10);
  if(prior.length<5)return null;
  const mean=prior.reduce((acc,[,v])=>acc+v,0)/prior.length;
  return mean>0?{day,slot,end,volume,mean,count:prior.length,ratio:volume/mean}:null;
}

export function currentVolumeRatio(q,volume,now) {
  const r=q?.regular;
  if(!tradable(q) || !fresh(q,r,now) || r.session!=='REGULAR' ||
     r.referenceType!=='PREVIOUS_REGULAR_CLOSE_PROVIDER')return null;
  const time=Date.parse(r.quoteTimestamp);
  return volume?.day===r.tradingDate && volume.end<=time && time-volume.end<10*minute &&
    volume.count>=5 && Number.isFinite(volume.ratio) && volume.ratio>=0?volume.ratio:null;
}

export function scanAnomaly(symbol,q,samples,analysis,volume,now) {
  const signals=[], coverage={};
  const push=(type,p,value,detail,time=p.quoteTimestamp)=>signals.push({type,symbol,session:p.session,time,
    source:p.source,status:freshness(q,p,now),value,detail});
  const p=q?.latest, r=q?.regular;
  if(!tradable(q) || q.symbol!==symbol)return {signals,coverage};
  if(fresh(q,p,now) && p.source){
    const moves=momentum((samples||[]).filter(x=>x.validated===true),p,now);
    for(const [minutes,limit] of [[5,3],[15,4]]){
      const value=moves[minutes];
      if(value===null)continue;
      coverage.move=true;
      if(Math.abs(value)+1e-8>=limit)push(value>0?'surge':'drop',p,value,minutes+' 分鐘');
    }
  }
  if(!fresh(q,r,now) || r.session!=='REGULAR' || r.referenceType!=='PREVIOUS_REGULAR_CLOSE_PROVIDER')return {signals,coverage};
  coverage.regular=true;
  if(currentVolumeRatio(q,volume,now)!==null){
    coverage.volume=true;
    if(volume.ratio>=3)push('volume',r,volume.ratio,'5 分鐘量 ÷ 過去 '+volume.count+' 日同期均量',new Date(volume.end).toISOString());
  }
  const range=q.regularRange;
  if(range?.currency===r.currency && range.tradingDate===r.tradingDate &&
     range.quoteTimestamp===r.quoteTimestamp && range.source===r.source && Number.isFinite(range.high) &&
     Number.isFinite(range.low) && range.low>0 && range.low<=r.price && r.price<=range.high){
    coverage.reversal=true;
    const low=change(range.low,r.referencePrice), high=change(range.high,r.referencePrice);
    const last=change(r.price,r.referencePrice);
    if((low<=-3+1e-8 && last>=1-1e-8) || (high>=3-1e-8 && last<=-1+1e-8))
      push('reversal',r,last,'盤中 '+(last>0?low:high).toFixed(2)+'% → 目前');
  }
  const peak=analysis?.high52?.price;
  if(analysis?.comparable && analysis.regular?.timestamp===r.quoteTimestamp && analysis.regular.currency===r.currency &&
      Number.isFinite(peak) && peak>0){
    coverage.year=true;
    const distance=change(r.price,peak);
    if(r.price>peak)push('high',r,distance,'超越前 52 週高點');
    if(distance<=-20+1e-8)push('pullback',r,distance,'距前 52 週高點');
  }
  return {signals,coverage};
}

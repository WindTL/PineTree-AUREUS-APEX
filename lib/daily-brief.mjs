import {addDays,dateKey,expectedReferenceDay} from './market-time.mjs';
import {freshness} from './market-intelligence.mjs';

function riskMove(q,now){
  const point=q?.latest, status=freshness(q,point,now);
  if(point?.symbol!=='^VIX' || point.session!=='REGULAR' || point.validationStatus!=='VALID' ||
     !['REALTIME','RECENT','DELAYED'].includes(status) || Date.parse(point.quoteTimestamp)>now ||
     point.referenceType!=='PREVIOUS_REGULAR_CLOSE_PROVIDER' || !point.referenceTimestamp ||
     !Number.isFinite(point.referencePrice) || point.referencePrice<=0 ||
     dateKey(point.referenceTimestamp)!==expectedReferenceDay(point.quoteTimestamp,q.profile,point.session))return null;
  return {value:point.price,change:(point.price/point.referencePrice-1)*100,status,
    time:point.quoteTimestamp,source:point.source};
}

export function dailyBrief({model,observed,radar,signals,counts,vix,calendar,now}){
  const date=dateKey(now), end=addDays(date,7), recent=addDays(date,-6);
  const groups=observed?model.groups.filter(g=>g.count>=2 && Number.isFinite(g.average))
    .sort((a,b)=>b.average-a.average || b.count-a.count):[];
  const comparison=groups.length>=2 && groups[0].average!==groups.at(-1).average;
  const eligible=observed && (counts.move || counts.year || counts.reversal || counts.volume);
  const seen=new Set();
  const highlights=eligible?signals.filter(row=>{
    if(seen.has(row.symbol))return false;
    seen.add(row.symbol);return true;
  }):[];
  const dated=calendar?.date===date;
  const risk=observed?riskMove(vix,now):null;
  const tone=observed && (model.tone!=='Elevated Risk' || risk)?model.tone:'Insufficient Data';
  return {date,end,risk,tone,
    live:observed?model.live:null,window:model.breadth.window,
    leading:comparison?groups[0]:null,trailing:comparison?groups.at(-1):null,
    highlights,signalCount:eligible?signals.length:null,
    earnings:(radar?.upcoming||[]).filter(e=>e.kind==='earnings' && e.date>=date && e.date<=end),
    news:(radar?.recent||[]).filter(e=>e.kind!=='price-move' && e.date>=recent && e.date<=date && e.sourceUrl),
    macro:dated?calendar.events.filter(e=>e.date>=date && e.date<=end):[],
    calendarStatus:dated?calendar.status:'pending'};
}

import {validPoint, validDate, rangeDistance, upcomingEvents} from '../lib/market-intelligence.mjs';
import {dateKey} from '../lib/market-time.mjs';

const positive = x => Number.isFinite(x) && x > 0;
const valid = (p, now) => validPoint(p, now) && p.validationStatus === 'VALID';
const supported = q => ['US_EQUITY','CA_EQUITY','INDEX'].includes(q?.profile?.kind);
export const percentLabel = n => Number.isFinite(n) ? (n>0?'+':'')+n.toFixed(2)+'%' : 'N/A';

export function sinceOpen(p, previous, now) {
  if (!valid(p,now) || !valid(previous,now) || !p.currency || p.currency!==previous.currency ||
      !p.session || p.session!==previous.session || Date.parse(p.quoteTimestamp)<Date.parse(previous.quoteTimestamp)) return null;
  return (p.price/previous.price-1)*100;
}

// Provider ranges are indicative only. Scoring and alerts continue to use verified ranges.
export function yearPosition(q, evidence, now) {
  const p = supported(q) ? q.regular : q?.latest;
  if (!valid(p,now) || !p.currency || !validDate(p.tradingDate)) return null;
  const verified = Boolean(rangeDistance(p,evidence,now));
  const low = verified ? evidence.low : q.weekLow, high = verified ? evidence.high : q.weekHigh;
  if (!positive(low) || !positive(high) || high<=low || p.price<low || p.price>high) return null;
  const raw=q.diagnostics?.rawFields;
  if (!verified && (p.sourceField!=='regularMarketPrice' || (raw?.currency && raw.currency!==p.currency) ||
      (raw?.regularMarketTime!=null && !sameObservation(raw,p)))) return null;
  return {low,high,position:(p.price-low)/(high-low)*100,fromLow:(p.price/low-1)*100,
    fromHigh:(p.price/high-1)*100,verified,date:p.tradingDate};
}

function sameObservation(raw,p) {
  const stamp=raw?.regularMarketTime;
  const ms=typeof stamp==='number' ? (stamp<1e12?stamp*1000:stamp) : Date.parse(stamp);
  return Date.parse(p.quoteTimestamp)===ms;
}

export function volumeRatio(q, now) {
  const raw=q?.diagnostics?.rawFields, p=q?.regular;
  if (!valid(p,now) || p.session!=='REGULAR' || p.sourceField!=='regularMarketPrice' ||
      !sameObservation(raw,p) || !positive(raw.averageDailyVolume3Month) ||
      !Number.isFinite(raw.regularMarketVolume) || raw.regularMarketVolume<0) return null;
  return raw.regularMarketVolume/raw.averageDailyVolume3Month;
}

// Reuse the scanner's session, close and currency checks. These observations
// are descriptive only and never feed the live signal / briefing pipeline.
export function radarReference(symbol,q,analysis,now) {
  const r=analysis?.regular, p=q?.regular;
  if (!r || !valid(p,now) || !p.source || p.symbol!==symbol || q.symbol!==symbol ||
      p.timestampMeaning!=='PROVIDER_OBSERVATION' || Date.parse(p.quoteTimestamp)>now ||
      p.quoteTimestamp!==r.timestamp || p.currency!==r.currency || p.session!=='REGULAR' ||
      (q.currency && q.currency!==r.currency)) return null;
  const status=r.status==='HISTORICAL'?'歷史':r.status==='DELAYED'||p.delaySeconds>0?'延遲':r.status==='REALTIME'?'即時':'近期';
  const daily=analysis.comparable && Number.isFinite(analysis.high52?.value);
  const band=daily?null:yearPosition(q,null,now);
  const range=r.range;
  const span=range?.quoteTimestamp===r.timestamp && range.source===p.source && range.low<=p.price &&
    range.high>=p.price && positive(r.previous)?(range.high-range.low)/r.previous*100:null;
  return {symbol,status,time:r.timestamp,date:r.date,source:p.source,move:analysis.today,
    distance:daily?analysis.high52.value:band?.fromHigh??null,daily,volume:volumeRatio(q,now),span};
}

export function referenceLeaders(references,filter) {
  const field=({pullback:'distance',high:'distance',volume:'volume',reversal:'span'})[filter]||'move';
  const score=v=>filter==='all'?Math.abs(v):['pullback','drop'].includes(filter)?-v:v;
  const eligible=references.filter(r=>Number.isFinite(r[field]) &&
    (filter!=='surge'||r.move>0) && (filter!=='drop'||r.move<0) && (filter!=='pullback'||r.distance<0));
  const last=eligible.map(r=>r.date).sort().at(-1);
  return eligible.filter(r=>r.date===last).sort((a,b)=>score(b[field])-score(a[field]) ||
    a.symbol.localeCompare(b.symbol)).slice(0,5).map(r=>({...r,value:r[field]}));
}

export function previewStats(q, symbol, settings, now) {
  const range=yearPosition(q,settings.ranges[symbol],now), volume=volumeRatio(q,now);
  const earnings=upcomingEvents({[symbol]:q},[symbol],settings.events,now,366).find(e=>e.kind==='earnings');
  const eta=earnings ? (earnings.days?earnings.days+' 天':'今天')+
    (earnings.confidence==='Confirmed'?'':earnings.confidence==='Estimated'?' · 預估':' · 待核') : 'N/A';
  const origin=range ? (range.verified?'已核對':'供應商參考')+' · '+(supported(q)?'正常盤 ':'')+range.date : '區間資料不足';
  return '<div class="preview-stats">'+
    '<div title="'+origin+'"><small>距 52 週高</small><b>'+percentLabel(range?.fromHigh)+'</b></div>'+
    '<div title="'+origin+'"><small>距 52 週低</small><b>'+percentLabel(range?.fromLow)+'</b></div>'+
    '<div title="正常盤累計量 ÷ 過去三個月日均量 · '+(volume===null?'資料不足':dateKey(q.regular.quoteTimestamp,q.profile?.zone))+'"><small>量 / 3 個月日均</small><b>'+(volume===null?'N/A':volume.toFixed(2)+'×')+'</b></div>'+
    '<div title="'+(earnings?earnings.date+(earnings.end?' 至 '+earnings.end:''):'未有日期')+'"><small>下次財報</small><b>'+eta+'</b></div></div>';
}

let sparkId=0;
export function sparkGraphic(chart,inverse=false) {
  if (!Array.isArray(chart?.points) || chart.points.length<2 || !chart.points.every(positive)) return '';
  const points=inverse?chart.points.map(p=>1/p):chart.points;
  const low=Math.min(...points), high=Math.max(...points), change=points.at(-1)-points[0];
  const line=points.map((v,i)=>(2+i/(points.length-1)*116).toFixed(1)+','+
    (high===low?16:29-(v-low)/(high-low)*26).toFixed(1)).join(' ');
  const label=percentLabel(change/points[0]*100),id='sparkFill'+(++sparkId);
  return '<svg class="day-line '+(change>0?'up':change<0?'down':'muted')+'" viewBox="0 0 120 32" preserveAspectRatio="none" role="img" aria-label="日內首末變動 '+label+'">'+
    '<defs><linearGradient id="'+id+'" x2="0" y2="1"><stop stop-color="currentColor" stop-opacity=".29"/><stop offset="1" stop-color="currentColor" stop-opacity="0"/></linearGradient></defs>'+
    '<polygon points="2,32 '+line+' 118,32" fill="url(#'+id+')"/>'+
    '<polyline points="'+line+'" fill="none" stroke="currentColor" stroke-linejoin="round" stroke-width="1.65" vector-effect="non-scaling-stroke"/>'+
    '<circle cx="118" cy="'+line.slice(line.lastIndexOf(',')+1)+'" r="1.9" fill="currentColor"/></svg>';
}

// Keep one small batch in flight. Re-rendering a table never queues invisible symbols.
export function createDayCharts({load,enabled,details,formatTime,onBatch}) {
  const visible=new Set(), cache=new Map(), observed=new Map();
  let running=false, timer, pausedUntil=0, queued=[];
  const observer=new IntersectionObserver(entries=>{
    for(const {target,isIntersecting} of entries){
      if(isIntersecting && target.isConnected) visible.add(target);
      else visible.delete(target);
    }
    schedule();
  });
  function schedule(delay=120) {
    if(!running && !timer) timer=setTimeout(()=>{timer=null;void run();},delay);
  }
  function draw(el) {
    const key=el.dataset.spark, entry=cache.get(key), detail=details(key);
    const chart=detail?.loadedAt>=(entry?.at||0) && detail.chart ? detail.chart : entry?.chart;
    const graphic=sparkGraphic(chart,el.hasAttribute('data-inverse'));
    const stamp=graphic?formatTime(chart.end)+' ET':'';
    const label=entry || !enabled() || Date.now()<pausedUntil?'N/A':'…';
    el.title=graphic?'最近交易日 · '+stamp:'日內走勢尚未取得';
    el.innerHTML=graphic;
    if(!graphic || el.closest('td')){
      const caption=document.createElement('small');
      caption.textContent=graphic?stamp:label;
      el.append(caption);
    }
  }
  async function run(){
    if(document.hidden || !enabled() || Date.now()<pausedUntil){
      if(queued.length){queued=[];onBatch?.();}
      return;
    }
    const list=[];
    for(const el of visible){
      const key=el.dataset.spark;
      if(!el.isConnected || !el.getClientRects().length || list.includes(key)) continue;
      if(Date.now()-Math.max(cache.get(key)?.at||0,details(key)?.loadedAt||0)<300000) continue;
      list.push(key);
      if(list.length===3) break;
    }
    const queuedCount=queued.length;
    while(list.length<3 && queued.length){
      const key=queued.shift();
      if(!list.includes(key) && Date.now()-Math.max(cache.get(key)?.at||0,details(key)?.loadedAt||0)>=300000)list.push(key);
    }
    if(!list.length){if(queuedCount)onBatch?.();return;}
    running=true;
    try{
      const result=await load(list);
      if(result.paused) pausedUntil=Date.now()+300000;
      for(const key of list) cache.set(key,{at:Date.now(),chart:result.charts?.[key]});
    } catch {
      pausedUntil=Date.now()+60000;
      for(const key of list) cache.set(key,{at:Date.now(),chart:null});
    } finally {
      while(cache.size>240) cache.delete(cache.keys().next().value);
      // A refresh may replace a card while its request is in flight, before
      // IntersectionObserver has delivered the next set of visible elements.
      for(const targets of observed.values()){
        for(const el of targets) if(el.isConnected && (list.includes(el.dataset.spark) || Date.now()<pausedUntil)) draw(el);
      }
      running=false;
      onBatch?.();
      schedule(450);
    }
  }
  document.addEventListener('visibilitychange',()=>schedule());
  return {
    queueVolume(keys){queued=[...new Set(keys)];schedule();},
    remaining:()=>queued.length,
    paused:()=>Date.now()<pausedUntil,
    observe(root){
      for(const el of observed.get(root)||[]){
        observer.unobserve(el);
        visible.delete(el);
      }
      const targets=root.querySelectorAll('[data-spark]');
      observed.set(root,targets);
      for(const el of targets){
        draw(el);
        observer.observe(el);
      }
      schedule();
    },
    chart(key){
      const entry=cache.get(key);
      return entry && Date.now()-entry.at<300000 ? entry.chart : null;
    }
  };
}

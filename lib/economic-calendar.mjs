import {addDays,dateKey} from './market-time.mjs';
import {validDate} from './market-intelligence.mjs';

const months='January February March April May June July August September October November December'.split(' ');
const names=new Map([
  ['consumer price index','消費者物價指數 CPI'],['producer price index','生產者物價指數 PPI'],
  ['employment situation','就業報告'],['initial claims','初領失業救濟金人數'],
  ['jolts','職位空缺與勞動力流動'],['adp national employment report','ADP 就業報告'],
  ['advance retail sales','零售銷售初值'],['personal income and outlays','個人所得與支出'],
  ['personal income and consumption','個人所得與消費'],['gdp','國內生產毛額 GDP'],
  ['personal income and the pce deflator','個人所得與 PCE 物價指數'],
  ['gross domestic product 1st release','GDP 初值'],['gross domestic product 2nd release','GDP 第二次估計'],
  ['gross domestic product 3rd release','GDP 第三次估計'],['new residential sales','新屋銷售'],
  ['industrial production and capacity utilization','工業生產與產能利用率'],
  ['new residential construction','新屋開工'],['advance durable goods','耐久財訂單初值'],
  ['ism manufacturing','ISM 製造業指數'],['ism non-manufacturing','ISM 非製造業指數'],
  ['consumer confidence','消費者信心指數'],['empire state manufacturing survey','紐約聯儲製造業調查'],
  ['philadelphia fed manufacturing survey','費城聯儲製造業調查'],['trade balance','貿易差額']
]);
function monthParts(month){
  if(!validDate(month+'-01'))throw Error('Invalid calendar month');
  const label=months[Number(month.slice(5))-1];
  const source='https://www.newyorkfed.org/research/calendars/i-'+label.slice(0,3).toLowerCase()+month.slice(2,4)+'.html';
  return {source,heading:label+' '+month.slice(0,4)};
}
const clean=text=>text.replace(/<[^>]*>/g,' ').replace(/&nbsp;|\s+/gi,' ').trim();

// Read only the dated cells and named US indicators. Never forward HTML or remote links.
export function parseCalendar(html,month){
  const {source,heading}=monthParts(month);
  const cells=[...html.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)];
  if(!cells.some(c=>clean(c[1])===heading))throw Error('Calendar month mismatch');
  const rows=new Map();
  let events=0;
  for(const [,cell] of cells){
    const d=cell.match(/^\s*<div>\s*(\d{1,2})\s*<br/i)?.[1];
    if(!d || !cell.includes('ts-accordion-content'))continue;
    const date=month+'-'+d.padStart(2,'0');
    if(!validDate(date))continue;
    const entries=cell.split(/<br\s*\/?>\s*<br\s*\/?>/i);
    for(const entry of entries){
      const text=clean(entry).replace(/\s+/g,' ');
      const match=text.match(/^(.{1,110}?)\s*\((\d{2}:\d{2})\)$/);
      // A few afternoon entries use an ambiguous 12-hour clock. Only use morning releases.
      if(!match || !/^(0[7-9]|1[01]):[0-5]\d$/.test(match[2]))continue;
      events++;
      const name=match[1].trim().replace(/\s*\([^()]*\)$/,'').trim().toLowerCase();
      const title=names.get(name);
      if(title)rows.set(date+title,{date,time:match[2],title,source});
    }
  }
  if(!events || !rows.size)throw Error('Calendar format unavailable');
  return [...rows.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.time.localeCompare(b.time));
}

export function createEconomicCalendar(request=fetch){
  const cache=new Map();
  async function readMonth(month,now){
    const entry=cache.get(month);
    if(entry?.until>now)return entry.rows;
    let rows=null;
    try{
      const response=await request(monthParts(month).source,{signal:AbortSignal.timeout(6500),redirect:'error'});
      if(!response.ok || Number(response.headers.get('content-length'))>600000)throw Error('Calendar unavailable');
      let html='';
      const decoder=new TextDecoder();
      for await(const chunk of response.body){
        html+=decoder.decode(chunk,{stream:true});
        if(html.length>600000)throw Error('Oversize calendar');
      }
      rows=parseCalendar(html+decoder.decode(),month);
    }catch{ /* A missing calendar must not be reported as an empty event list. */ }
    cache.set(month,{rows,until:now+(rows?3600000:900000)});
    if(cache.size>4)cache.delete(cache.keys().next().value);
    return rows;
  }
  return async function calendar(now=Date.now()){
    const date=dateKey(now),through=addDays(date,7);
    const periods=[...new Set([date.slice(0,7),through.slice(0,7)])];
    const results=await Promise.all(periods.map(period=>readMonth(period,now)));
    const missing=periods.filter((_,i)=>!results[i]);
    const events=results.flatMap(r=>r||[]).filter(e=>e.date>=date && e.date<=through);
    return {date,through,events,missing,status:!missing.length?'ready':missing.length===periods.length?'unavailable':'partial'};
  };
}

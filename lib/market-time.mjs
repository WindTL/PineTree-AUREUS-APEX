const DAY=86400000;
const ZONE='America/New_York';
const fmtCache=new Map();

function formatter(zone=ZONE){
 if(!fmtCache.has(zone))fmtCache.set(zone,new Intl.DateTimeFormat('en-CA',{timeZone:zone,weekday:'short',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'}));
 return fmtCache.get(zone);
}

export function zonedParts(value,zone=ZONE){
 const d=value instanceof Date?value:new Date(value);
 if(!Number.isFinite(+d))return null;
 return Object.fromEntries(formatter(zone).formatToParts(d).filter(x=>x.type!=='literal').map(x=>[x.type,x.value]));
}

export function dateKey(value,zone=ZONE){
 const p=zonedParts(value,zone);return p?`${p.year}-${p.month}-${p.day}`:null;
}

export function minutesOfDay(value,zone=ZONE){
 const p=zonedParts(value,zone);return p?Number(p.hour)*60+Number(p.minute):null;
}

export function addDays(key,days){
 const [y,m,d]=key.split('-').map(Number);
 return new Date(Date.UTC(y,m-1,d+days)).toISOString().slice(0,10);
}

function nthWeekday(year,month,weekday,n){
 const first=new Date(Date.UTC(year,month-1,1));
 const day=1+(7+weekday-first.getUTCDay())%7+(n-1)*7;
 return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}

function lastWeekday(year,month,weekday){
 const last=new Date(Date.UTC(year,month,0));
 const day=last.getUTCDate()-(7+last.getUTCDay()-weekday)%7;
 return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}

function observed(year,month,day){
 const d=new Date(Date.UTC(year,month-1,day)),w=d.getUTCDay();
 if(w===6)d.setUTCDate(d.getUTCDate()-1);else if(w===0)d.setUTCDate(d.getUTCDate()+1);
 return d.toISOString().slice(0,10);
}

function easterSunday(year){
 const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31),day=(h+l-7*m+114)%31+1;
 return `${year}-${String(month).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
}

export function usHolidays(year){
 const easter=easterSunday(year);
 return new Set([
  observed(year,1,1),nthWeekday(year,1,1,3),nthWeekday(year,2,1,3),addDays(easter,-2),lastWeekday(year,5,1),observed(year,6,19),observed(year,7,4),nthWeekday(year,9,1,1),nthWeekday(year,11,4,4),observed(year,12,25)
 ]);
}

export function caHolidays(year){
 const easter=easterSunday(year),victoria=new Date(Date.UTC(year,4,24));
 while(victoria.getUTCDay()!==1)victoria.setUTCDate(victoria.getUTCDate()-1);
 return new Set([
  observed(year,1,1),nthWeekday(year,2,1,3),addDays(easter,-2),victoria.toISOString().slice(0,10),observed(year,7,1),nthWeekday(year,8,1,1),nthWeekday(year,9,1,1),nthWeekday(year,10,1,2),observed(year,12,25),observed(year,12,26)
 ]);
}

export function marketProfile(raw={}){
 const symbol=String(raw.symbol||'').toUpperCase(),type=String(raw.quoteType||raw.instrumentType||'').toUpperCase(),market=String(raw.market||'').toLowerCase(),exchange=String(raw.exchange||raw.exchangeName||'').toUpperCase();
 if(type==='CRYPTOCURRENCY'||/-USD$/.test(symbol))return {kind:'CRYPTO',zone:'UTC',calendar:'24/7',supportsOvernight:false,supportsExtended:false};
 if(type==='CURRENCY'||/=X$/.test(symbol))return {kind:'FX',zone:ZONE,calendar:'FX',supportsOvernight:false,supportsExtended:false};
 if(type==='INDEX'||symbol.startsWith('^'))return {kind:'INDEX',zone:ZONE,calendar:'INDEX',supportsOvernight:false,supportsExtended:false,volatilityIndex:['^VIX','^VXN'].includes(symbol),symbol};
 if(symbol.endsWith('.TO')||market.includes('ca_')||exchange==='TOR')return {kind:'CA_EQUITY',zone:'America/Toronto',calendar:'CA',supportsOvernight:false,supportsExtended:false};
 if(market.includes('us_')||['NMS','NGM','NYQ','ASE','PCX','BTS'].includes(exchange)||['EQUITY','ETF'].includes(type)&&raw.currency==='USD')return {kind:'US_EQUITY',zone:ZONE,calendar:'US',supportsOvernight:true,supportsExtended:true};
 return {kind:'OTHER',zone:raw.exchangeTimezoneName||ZONE,calendar:'WEEKDAY',supportsOvernight:false,supportsExtended:false};
}

export function isTradingDay(key,profile){
 if(profile.calendar==='24/7')return true;
 const d=new Date(`${key}T12:00:00Z`),w=d.getUTCDay();
 if(w===0||w===6)return false;
 const y=d.getUTCFullYear();
 if(profile.calendar==='US'||profile.calendar==='INDEX')return !usHolidays(y).has(key);
 if(profile.calendar==='CA')return !caHolidays(y).has(key);
 return true;
}

export function previousTradingDay(key,profile){
 let d=key;for(let i=0;i<10;i++){d=addDays(d,-1);if(isTradingDay(d,profile))return d;}return null;
}

export function nextTradingDay(key,profile){
 let d=key;for(let i=0;i<10;i++){d=addDays(d,1);if(isTradingDay(d,profile))return d;}return null;
}

export function isEarlyClose(key,profile){
 if(profile.calendar==='US'||profile.calendar==='INDEX'){
  const y=Number(key.slice(0,4)),thanksgiving=nthWeekday(y,11,4,4);
  if(key===addDays(thanksgiving,1))return true;
  const [,,day]=key.split('-').map(Number),month=Number(key.slice(5,7));
  return (month===7&&day===3&&isTradingDay(key,profile))||(month===12&&day===24&&isTradingDay(key,profile));
 }
 if(profile.calendar==='CA'){const month=Number(key.slice(5,7)),day=Number(key.slice(8,10));return month===12&&day===24&&isTradingDay(key,profile);}
 return false;
}

export function regularCloseMinute(key,profile){return (isEarlyClose(key,profile)?780:960)+(profile.volatilityIndex?15:0);}

export function zonedDateTimeToUtc(key,hour,minute=0,second=0,zone=ZONE){
 const [y,m,d]=key.split('-').map(Number),wall=Date.UTC(y,m-1,d,hour,minute,second);
 let guess=wall;
 for(let i=0;i<3;i++){
  const p=zonedParts(guess,zone),asUtc=Date.UTC(Number(p.year),Number(p.month)-1,Number(p.day),Number(p.hour),Number(p.minute),Number(p.second));
  guess=wall-(asUtc-guess);
 }
 return new Date(guess).toISOString();
}

export function closeTimestamp(key,profile){
 const min=regularCloseMinute(key,profile);return zonedDateTimeToUtc(key,Math.floor(min/60),min%60,0,profile.zone);
}

export function classifySession(value,profile){
 const t=new Date(value);if(!Number.isFinite(+t))return 'UNKNOWN';
 if(profile.kind==='CRYPTO')return 'CRYPTO_24_7';
 const p=zonedParts(t,profile.zone),key=`${p.year}-${p.month}-${p.day}`,m=Number(p.hour)*60+Number(p.minute),w=new Date(`${key}T12:00:00Z`).getUTCDay();
 if(profile.kind==='FX')return (w===0&&m>=1020)||(w>0&&w<5)||(w===5&&m<1020)?'FX':'CLOSED';
 if(profile.kind==='US_EQUITY'){
  if(m>=1200&&w>=0&&w<=4&&isTradingDay(addDays(key,1),profile))return 'OVERNIGHT';
  if(m<240&&w>=1&&w<=5&&isTradingDay(key,profile))return 'OVERNIGHT';
 }
 if(!isTradingDay(key,profile))return 'CLOSED';
 if(m>=240&&m<570&&profile.supportsExtended)return 'PRE_MARKET';
 const close=regularCloseMinute(key,profile);
 if(m>=570&&m<=close)return 'REGULAR';
 if(m>close&&m<1200&&profile.supportsExtended)return 'AFTER_HOURS';
 return 'CLOSED';
}

export function tradingDate(value,profile,session=classifySession(value,profile)){
 const key=dateKey(value,profile.zone);if(!key)return null;
 if(session==='OVERNIGHT'&&minutesOfDay(value,profile.zone)>=1200)return nextTradingDay(key,profile);
 return key;
}

export function expectedReferenceDay(value,profile,session=classifySession(value,profile)){
 const trade=tradingDate(value,profile,session);if(!trade)return null;
 if(session==='AFTER_HOURS')return trade;
 if(['REGULAR','PRE_MARKET','OVERNIGHT'].includes(session))return previousTradingDay(trade,profile);
 return null;
}

export function sessionAtNow(profile,now=Date.now()){return classifySession(now,profile);}

export {ZONE,DAY};

import test from 'node:test';
import assert from 'node:assert/strict';
import {BAR,closedBars,compareWindow,windows,readTapeCSV,CSV_HEADER,summarize} from '../lib/move-context.mjs';
import {matchTrades,createTapeReader} from '../lib/trade-tape.mjs';
import {marketProfile} from '../lib/market-time.mjs';

const start=Date.parse('2026-12-03T18:00:00Z'), now=start+6*BAR, day='2026-12-03';
const iso=t=>new Date(t).toISOString();
const symbol='NVDA', currency='USD', profile=marketProfile({symbol,currency,quoteType:'EQUITY'});
const q={symbol,currency,profile,regular:{symbol,currency,session:'REGULAR',validationStatus:'VALID',
  tradingDate:day,quoteTimestamp:iso(now)}};
const raw={meta:{symbol,currency,instrumentType:'EQUITY'},quotes:[
  {date:iso(start),open:100,close:101},{date:iso(start+BAR),open:101,close:106}]};
const index=(symbol,move,t=start)=>({sessions:{symbol,currency,day,bars:[{start:t,move}]}});
test('only closed, unique, matching normal-session bars are eligible for context',()=>{
  const sessions=closedBars(raw,symbol,now);
  assert.equal(sessions.bars.length,1);
  assert.equal(windows(q,{sessions},now).length,1);
  for(const change of [{day:'2026-11-29'},{currency:'CAD'},{symbol:'VOO'}])
    assert.deepEqual(windows(q,{sessions:{...sessions,...change}},now),[]);
  assert.ok(!closedBars(raw,'X',now));
  assert.ok(!closedBars({...raw,quotes:[...raw.quotes,raw.quotes[0]]},symbol,now));
  assert.ok(!closedBars(raw,symbol,start+30000));
  const earlyClose=Date.parse('2026-11-27T18:00:00Z');
  assert.ok(!closedBars({...raw,quotes:raw.quotes.map((r,i)=>({...r,date:iso(earlyClose+BAR*i)}))},symbol,now));
});
test('benchmarks require the same five minutes and respect mixed, opposite and outsized moves',()=>{
  const compare=(move,a,b)=>compareWindow(q,{start,move},s=>index(s,s==='^IXIC'?b:a));
  assert.equal(compare(.4,.3,.4).label,'與大盤同漲');
  assert.equal(compare(-.4,-.3,-.4).label,'與大盤同跌');
  assert.equal(compare(1,.3,.4).label,'同向，個股波動較大');
  assert.equal(compare(-.4,.3,.4).label,'逆大盤');
  assert.equal(compare(.4,.3,-.4).label,'指數分歧');
  assert.equal(compareWindow(q,{start,move:1},s=>index(s,1,start-BAR)).gap,null);
  const ca={profile:{kind:'CA_EQUITY'},regular:{currency:'CAD',tradingDate:day}};
  const tsx=index('^GSPTSE',1);tsx.sessions.currency='CAD';
  assert.equal(compareWindow(ca,{start,move:2},()=>tsx).main.symbol,'^GSPTSE');
});
const trade={i:1,x:'Q',s:2000,p:100,t:'2026-12-03T18:00:01.000000002Z',c:['@']};
const book={bp:99,ap:100,bs:1,as:1,t:'2026-12-03T18:00:01.000000001Z'};
test('quote test uses preceding quotes at nanosecond precision and keeps unclassifiable trades',()=>{
  const side=(t={},b={})=>matchTrades([{...trade,...t}],[{...book,...b}],start)[0].side;
  assert.equal(side(),'buy');
  assert.equal(side({p:99}),'sell');
  assert.equal(side({p:99.5}),'unknown');
  assert.equal(side({c:['Z']}),'unknown');
  for(const b of [{t:trade.t},{t:iso(start+2000)},{t:iso(start-2000)},{bp:100},{as:0}])assert.equal(side({},b),'unknown');
  assert.throws(()=>matchTrades([trade,trade],[book],start));
});
test('local tape isolates the selected symbol, currency, window and threshold including ambiguous amounts',()=>{
  const row=(id,n=2000,ask=100)=>[symbol,currency,id,iso(start+id*60000+1000),100,n,iso(start+id*60000),99,ask].join(',');
  const csv=[CSV_HEADER,row(1),row(2),row(5)].join('\n');
  const parse=text=>readTapeCSV(text,symbol,currency,start);
  const prints=parse(csv);
  assert.equal(prints.length,2);
  assert.equal(summarize(prints,start,100000).side,'buy');
  assert.ok(summarize(prints,start,100000).consecutive);
  assert.equal(summarize(prints,start,500000).side,'none');
  assert.equal(summarize(parse(csv+'\n'+row(3,8000,101)),start,100000).side,'unknown');
  for(const bad of [csv.replace('NVDA','AMD'),csv.replace('USD','CAD'),csv+'\n'+row(1),csv.replace('2000','-3')])
    assert.throws(()=>parse(bad));
});
test('large-print timing distinguishes a prior move from a later move and rejects sparse data',()=>{
  const p=(seconds,price,size=1)=>({time:start+seconds*1000,price,size,side:'buy'});
  const rows=[p(29,100),p(60,101,5000),p(89,99)];
  const [event]=summarize(rows,start,100000).largest;
  assert.equal(event.before.toFixed(2),'1.00');
  assert.equal(event.after.toFixed(2),'-1.98');
  assert.equal(summarize(rows.slice(0,2),start,100000).largest[0].after,null);
});
test('optional SIP reads only market data, waits for delay, follows pages and caches aggregated results',async()=>{
  const calls=[];
  const provider={status:()=>({configured:true}),headers:()=>({})};
  const reader=createTapeReader(provider,async(url,options)=>{
    const u=new URL(url);
    assert.equal(u.origin,'https://data.alpaca.markets');
    assert.equal(options.redirect,'error');
    assert.equal(u.searchParams.get('feed'),'sip');
    const field=u.pathname.split('/').at(-1);
    assert.ok(['trades','quotes'].includes(field));
    calls.push(field);
    const more=field==='quotes'&&!u.searchParams.has('page_token');
    return {ok:true,json:async()=>({[field]:{NVDA:field==='trades'?[trade]:more?[]:[book]},next_page_token:more?'next':null})};
  });
  assert.equal((await reader(symbol,q,start,start+BAR*3)).data,null);
  assert.equal((await reader(symbol,q,start+1,now)).data,null);
  assert.equal((await reader('AMD',q,start,now)).data,null);
  assert.equal((await createTapeReader({status:()=>({configured:false})})(symbol,q,start,now)).data,null);
  assert.equal(calls.length,0);
  const result=await reader(symbol,q,start,now);
  assert.equal(result.data.levels[100000].side,'buy');
  assert.equal(result.data.levels[500000].side,'none');
  assert.deepEqual(await reader(symbol,q,start,now),result);
  assert.deepEqual(calls,['trades','quotes','quotes']);
  assert.equal((await createTapeReader(provider,async()=>({ok:false,status:403}))(symbol,q,start,now)).data,null);
});

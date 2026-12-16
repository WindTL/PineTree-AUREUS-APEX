import {BAR,THRESHOLDS,inSession,summarize,tradeSide} from './move-context.mjs';
import {dateKey} from './market-time.mjs';

const unavailable=reason=>({data:null,reason});
function timestamp(t){
  const match=typeof t==='string' && /^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,9}))?Z$/.exec(t);
  if(!match)throw Error('timestamp');
  return BigInt(Date.parse(match[1]+'Z'))*1000000n+BigInt((match[2]||'').padEnd(9,'0'));
}
export function matchTrades(trades,quotes,start){
  const ordered=list=>list.map(row=>({...row,ns:timestamp(row.t)})).sort((a,b)=>a.ns<b.ns?-1:a.ns>b.ns?1:0);
  const book=ordered(quotes), prints=[], seen=new Set();
  let i=0;
  for(const trade of ordered(trades)){
    const time=Number(trade.ns/1000000n);
    if(time<start||time>=start+BAR)continue;
    if(!trade.x || !Number.isSafeInteger(trade.i) || !Number.isSafeInteger(trade.s) ||
       trade.s<=0 || !Number.isFinite(trade.p)||trade.p<=0)throw Error('trade');
    const key=trade.x+':'+trade.i;
    if(seen.has(key))throw Error('duplicate print');
    seen.add(key);
    while(i<book.length && book[i].ns<trade.ns)i++;
    const q=book[i-1];
    // Only use regular-sale conditions. Auctions, late/out-of-sequence prints,
    // crossed books and simultaneous quote changes have no inferred direction.
    const regular=trade.c?.length && trade.c.every(c=>['@',' ','I','F'].includes(c));
    const known=q && book[i]?.ns!==trade.ns && book[i-2]?.ns!==q.ns && q.bs>0 && q.as>0;
    const side=regular && known?tradeSide(trade.p,q.bp,q.ap,Number(trade.ns-q.ns)/1e6):'unknown';
    prints.push({price:trade.p,size:trade.s,time,side,regular:Boolean(regular)});
  }
  return prints;
}

// Read only the two SIP market data endpoints, never account or order APIs.
export function createTapeReader(provider,request=fetch){
  let busy=false, retryAt=0;
  const cache=new Map();
  async function read(kind,symbol,start,signal){
    const url=new URL('https://data.alpaca.markets/v2/stocks/'+kind);
    url.search=new URLSearchParams({symbols:symbol,feed:'sip',sort:'asc',limit:'10000',asof:'-',
      start:new Date(start-(kind==='quotes'?2000:0)).toISOString(),end:new Date(start+BAR-1).toISOString().replace('.999Z','.999999999Z')});
    const rows=[];
    for(let page=0;page<10;page++){
      const response=await request(url.href,{headers:provider.headers(),redirect:'error',signal});
      if(response.status===429)retryAt=Date.now()+60000;
      if(!response.ok)throw Error(String(response.status));
      const body=await response.json(), values=body[kind]?.[symbol];
      if(!Array.isArray(values))throw Error('missing');
      rows.push(...values);
      if(!body.next_page_token)return rows;
      url.searchParams.set('page_token',body.next_page_token);
    }
    throw Error('incomplete');
  }
  return async (symbol,q,start,now=Date.now())=>{
    if(!/^[A-Z][A-Z0-9.-]{0,14}$/.test(symbol) || q?.symbol!==symbol || q.profile?.kind!=='US_EQUITY' ||
       q.currency!=='USD' || !inSession(start,q.profile) || dateKey(start)!==q.regular?.tradingDate ||
       !(start+BAR<=Date.parse(q.regular.quoteTimestamp)) || q.regular.validationStatus!=='VALID' ||
       now-start>7*86400000)return unavailable('僅支援已驗證的美股正常盤五分鐘區間');
    if(!provider.status().configured)return unavailable('尚未設定 Alpaca 行情金鑰，可匯入本機逐筆檔');
    if(start+BAR>now-16*60000)return unavailable('延遲行情需等區間結束 16 分鐘，請改選較早的時段');
    const key=symbol+':'+start;
    if(cache.has(key))return cache.get(key);
    if(busy||Date.now()<retryAt)return unavailable('逐筆行情忙碌或限流，請稍後重試');
    busy=true;
    try{
      const signal=AbortSignal.timeout(24000);
      const trades=await read('trades',symbol,start,signal);
      if(!trades.length)return unavailable('區間內沒有可核實的逐筆成交');
      const quotes=await read('quotes',symbol,start,signal);
      const prints=matchTrades(trades,quotes,start);
      if(!prints.length)return unavailable('區間內沒有可核實的逐筆成交');
      const levels=Object.fromEntries(THRESHOLDS.map(n=>[n,summarize(prints,start,n)]));
      const result={data:{symbol,start,currency:'USD',levels},reason:null};
      cache.set(key,result);
      if(cache.size>100)cache.delete(cache.keys().next().value);
      return result;
    }catch(error){
      return unavailable(error.message==='incomplete'?'逐筆資料分頁不完整，已停止判定':
        ['401','403'].includes(error.message)?'無法驗證 Alpaca SIP 行情權限':
        error.message==='429'?'行情服務限流，請稍後重試':'逐筆資料缺漏或讀取失敗，無法判定');
    }finally{busy=false;}
  };
}
